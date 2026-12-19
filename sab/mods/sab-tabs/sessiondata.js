// herdr-toolkit: AI session discovery, reference formatting, and periodic summarization.
//
// Supports Antigravity, Claude Code, and Codex. Active sessions are resolved per
// live terminal via `terminals()` foreground PIDs (Claude's ~/.claude/sessions/<pid>.json,
// Antigravity's lsof lock/db handle, Codex's argv / state_5.sqlite). Previous sessions
// come from each tool's local store. Summaries are generated periodically via a
// configurable CLI (default: `claude -p --model haiku --no-session-persistence`) and
// cached by session ID + transcript mtime/size so unchanged sessions are not re-summarized.
//
// Herdr does not let a mod import another mod's files, so this file is copied
// into each mod by scripts/sync-shared.sh. Edit sab/shared/sessiondata.js only.
import { exec, home, appHome, readTextFile, writeTextFile } from "herdr";
import { cfg } from "./config.js";

export const SESSIONS_KEY = "sab.sessions";
export const SUMMARY_FILE = () => `${appHome()}/data/sab-sessions-summaries.json`;

const UUID_RE = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;
const AGY_FILE_RE = /\.gemini\/antigravity-cli\/(?:presence|conversations|brain)\/([0-9a-f-]{36})(?:\.lock|\.db)?(?:$|\/)/i;
const KEEP_SUMMARIES = 200;

export function shortPath(p) {
  if (!p) return "";
  const h = home();
  return p === h ? "~" : p.startsWith(h + "/") ? "~" + p.slice(h.length) : p;
}

export const shortId = (id) => String(id ?? "").slice(0, 8);

export function encodeClaudeCwd(cwd) {
  return String(cwd ?? "").replace(/[^A-Za-z0-9]/g, "-");
}

// Identify which AI tool a pane or terminal is running, or null.
export function agentKind(p) {
  if (!p) return null;
  const app = String(p.app ?? p.status?.app ?? "").toLowerCase();
  const key = String(p.program?.key ?? "").toLowerCase();
  const fg = String(p.foreground?.name ?? "").toLowerCase();
  if (app === "antigravity" || key === "antigravity" || key === "agy" || fg === "antigravity" || fg === "agy") return "antigravity";
  if (app === "claude-code" || key === "claude" || fg === "claude") return "claude";
  if (app === "codex" || key === "codex" || fg === "codex") return "codex";
  return null;
}

export function agentLabel(kind) {
  if (kind === "antigravity") return "Antigravity";
  if (kind === "claude") return "Claude Code";
  if (kind === "codex") return "Codex";
  return kind || "AI";
}

export function agentBadge(kind) {
  if (kind === "antigravity") return "AGY";
  if (kind === "claude") return "Claude";
  if (kind === "codex") return "Codex";
  return kind || "AI";
}

// Reference snippet copied by the 1-click Copy button so another AI or chat can
// immediately locate and read this session.
export function sessionRef(s) {
  if (!s?.id) return "";
  const label = agentLabel(s.agent);
  if (s.transcript) return `${label} session ${s.id} (transcript: ${shortPath(s.transcript)})`;
  if (s.cwd) return `${label} session ${s.id} (folder: ${shortPath(s.cwd)})`;
  return `${label} session ${s.id}`;
}

export function ageText(ms) {
  if (!ms) return "";
  const s = Math.max(0, (Date.now() - ms) / 1000);
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return `${Math.floor(s / 86400)}d ago`;
}

// ---- Active session resolution (per live terminal) --------------------------------

function argvResumeId(argv) {
  if (!Array.isArray(argv)) return null;
  for (let i = 0; i < argv.length - 1; i++) {
    if (argv[i] === "--resume" || argv[i] === "-r" || argv[i] === "resume") {
      const m = UUID_RE.exec(String(argv[i + 1] ?? ""));
      if (m) return m[0];
    }
  }
  return null;
}

function parseLsofNames(stdout) {
  const byPid = new Map();
  let pid = null;
  for (const line of String(stdout ?? "").split("\n")) {
    if (line[0] === "p") { pid = Number(line.slice(1)); if (!byPid.has(pid)) byPid.set(pid, []); }
    else if (line[0] === "n" && pid !== null) byPid.get(pid).push(line.slice(1));
  }
  return byPid;
}

async function querySqliteJson(dbPath, sql) {
  const r = await exec("sqlite3", ["-readonly", "-json", dbPath, sql], { timeout: 5000 }).catch(() => null);
  if (!r || r.code !== 0 || !r.stdout?.trim()) return [];
  try { return JSON.parse(r.stdout); } catch { return []; }
}

// Maps each live local AI terminal address (`t2g`, `t13`, …) to its active session:
// { [address]: { id, agent, cwd, title, transcript } }.
export async function resolveActiveSessions(terms) {
  const local = (Array.isArray(terms) ? terms : []).filter((t) => t?.address && !String(t.address).includes("/") && t.state !== "finished");
  const out = {};
  const agyTerms = [];
  const claudeTerms = [];
  const codexTerms = [];

  for (const t of local) {
    const kind = agentKind(t);
    if (kind === "antigravity") agyTerms.push(t);
    else if (kind === "claude") claudeTerms.push(t);
    else if (kind === "codex") codexTerms.push(t);
  }

  const h = home();

  // 1. Claude Code: ~/.claude/sessions/<pid>.json (exact 1-to-1 PID mapping) or --resume argv.
  const claudeTask = Promise.all(claudeTerms.map(async (t) => {
    const pid = t.foreground?.pid;
    const cwd = t.foreground?.cwd || t.cwd || null;
    let id = null, name = null, sessCwd = cwd;
    if (pid) {
      const text = await readTextFile(`${h}/.claude/sessions/${pid}.json`).catch(() => null);
      if (text) {
        try {
          const d = JSON.parse(text);
          if (d?.sessionId) { id = d.sessionId; name = d.name ?? null; sessCwd = d.cwd || sessCwd; }
        } catch {}
      }
    }
    if (!id) id = argvResumeId(t.foreground?.argv);
    if (!id) return;
    const transcript = sessCwd ? `${h}/.claude/projects/${encodeClaudeCwd(sessCwd)}/${id}.jsonl` : null;
    out[t.address] = { id, agent: "claude", cwd: sessCwd, title: t.title || name || null, transcript };
  }));

  // 2. Antigravity: one batched lsof call for all foreground PIDs.
  const agyTask = (async () => {
    const pids = agyTerms.map((t) => t.foreground?.pid).filter(Boolean);
    if (!pids.length) return;
    const r = await exec("lsof", ["-Fn", "-p", [...new Set(pids)].join(",")], { timeout: 5000 }).catch(() => null);
    if (!r?.stdout) return;
    const byPid = parseLsofNames(r.stdout);
    for (const t of agyTerms) {
      const pid = t.foreground?.pid;
      const names = byPid.get(pid) ?? [];
      let id = null;
      // Prefer presence/<uuid>.lock, then conversations/<uuid>.db, then brain/<uuid>.
      const lock = names.find((n) => n.includes("/presence/") && AGY_FILE_RE.test(n));
      const match = lock ? AGY_FILE_RE.exec(lock) : names.map((n) => AGY_FILE_RE.exec(n)).find(Boolean);
      if (match) id = match[1];
      if (!id) continue;
      const cwd = t.foreground?.cwd || t.cwd || null;
      const transcript = `${h}/.gemini/antigravity-cli/brain/${id}/.system_generated/logs/transcript.jsonl`;
      out[t.address] = { id, agent: "antigravity", cwd, title: t.title || null, transcript };
    }
  })();

  // 3. Codex: resume argv, else latest non-archived thread in state_5.sqlite for that folder.
  const codexTask = (async () => {
    if (!codexTerms.length) return;
    const unresolved = [];
    for (const t of codexTerms) {
      const id = argvResumeId(t.foreground?.argv);
      const cwd = t.foreground?.cwd || t.cwd || null;
      if (id) out[t.address] = { id, agent: "codex", cwd, title: t.title || null, transcript: null };
      else unresolved.push(t);
    }
    if (!unresolved.length && !Object.values(out).some((s) => s.agent === "codex" && !s.transcript)) return;
    const rows = await querySqliteJson(`${h}/.codex/state_5.sqlite`,
      "SELECT id, title, cwd, updated_at, rollout_path FROM threads WHERE archived = 0 ORDER BY updated_at DESC LIMIT 40;");
    for (const s of Object.values(out)) {
      if (s.agent === "codex" && !s.transcript) {
        const hit = rows.find((r) => r.id === s.id);
        if (hit?.rollout_path) s.transcript = hit.rollout_path;
      }
    }
    for (const t of unresolved) {
      const cwd = t.foreground?.cwd || t.cwd || null;
      const hit = rows.find((r) => cwd && r.cwd === cwd) ?? null;
      if (hit) out[t.address] = { id: hit.id, agent: "codex", cwd: hit.cwd || cwd, title: hit.title || t.title || null, transcript: hit.rollout_path || null };
    }
  })();

  await Promise.all([claudeTask, agyTask, codexTask]);
  return out;
}

// ---- Previous sessions list (across Antigravity, Claude Code, Codex) --------------

function parseWorkspaceUri(raw) {
  try {
    const arr = JSON.parse(raw || "[]");
    const first = Array.isArray(arr) ? arr.find((u) => typeof u === "string" && u.startsWith("file://")) : null;
    if (!first) return null;
    return decodeURIComponent(first.replace(/^file:\/\//, ""));
  } catch { return null; }
}

function parseIsoMs(s) {
  if (!s) return 0;
  const ms = Date.parse(String(s).replace(" ", "T"));
  return Number.isFinite(ms) ? ms : 0;
}

const cleanOneLine = (s, max = 140) => String(s ?? "").replace(/\s+/g, " ").trim().slice(0, max);

async function readAntigravitySessions(limit = 50) {
  const h = home();
  const rows = await querySqliteJson(
    `${h}/.gemini/antigravity-cli/conversation_summaries.db`,
    `SELECT conversation_id, title, preview, step_count, last_modified_time, workspace_uris
     FROM conversation_summaries
     WHERE parent_conversation_id = ''
     ORDER BY last_modified_time DESC
     LIMIT ${Number(limit) || 50};`,
  );
  return rows.map((r) => ({
    id: r.conversation_id,
    agent: "antigravity",
    title: cleanOneLine(r.title, 90) || shortId(r.conversation_id),
    preview: cleanOneLine(r.preview, 160),
    cwd: parseWorkspaceUri(r.workspace_uris),
    updatedAt: parseIsoMs(r.last_modified_time),
    transcript: `${h}/.gemini/antigravity-cli/brain/${r.conversation_id}/.system_generated/logs/transcript.jsonl`,
  }));
}

async function readClaudeSessions(limit = 50) {
  const h = home();
  let text = await readTextFile(`${h}/.claude/history.jsonl`).catch(() => null);
  if (!text) {
    const r = await exec("tail", ["-n", "2000", `${h}/.claude/history.jsonl`], { timeout: 4000 }).catch(() => null);
    text = r?.code === 0 ? r.stdout : null;
  }
  if (!text) return [];
  const byId = new Map();
  for (const line of text.split("\n")) {
    if (!line.trim()) continue;
    let d;
    try { d = JSON.parse(line); } catch { continue; }
    const id = d?.sessionId;
    if (!id) continue;
    const ts = Number(d.timestamp) || 0;
    const disp = cleanOneLine(d.display, 160);
    const cur = byId.get(id);
    if (!cur) {
      byId.set(id, {
        id,
        agent: "claude",
        title: disp.slice(0, 90) || shortId(id),
        preview: disp,
        cwd: d.project || null,
        updatedAt: ts,
        transcript: d.project ? `${h}/.claude/projects/${encodeClaudeCwd(d.project)}/${id}.jsonl` : null,
      });
    } else {
      if (ts >= cur.updatedAt) {
        cur.updatedAt = ts;
        if (disp) cur.preview = disp;
        if (d.project && !cur.cwd) {
          cur.cwd = d.project;
          cur.transcript = `${h}/.claude/projects/${encodeClaudeCwd(d.project)}/${id}.jsonl`;
        }
      }
      if ((!cur.title || cur.title === shortId(id)) && disp) cur.title = disp.slice(0, 90);
    }
  }
  return [...byId.values()].sort((a, b) => b.updatedAt - a.updatedAt).slice(0, limit);
}

async function readCodexSessions(limit = 40) {
  const h = home();
  const rows = await querySqliteJson(
    `${h}/.codex/state_5.sqlite`,
    `SELECT id, title, preview, cwd, updated_at, rollout_path
     FROM threads
     WHERE archived = 0
     ORDER BY updated_at DESC
     LIMIT ${Number(limit) || 40};`,
  );
  return rows.map((r) => ({
    id: r.id,
    agent: "codex",
    title: cleanOneLine(r.title, 90) || shortId(r.id),
    preview: cleanOneLine(r.preview || r.title, 160),
    cwd: r.cwd || null,
    updatedAt: (Number(r.updated_at) || 0) * 1000,
    transcript: r.rollout_path || null,
  }));
}

export async function readAllSessions({ limit = 80 } = {}) {
  const [agy, claude, codex] = await Promise.all([
    readAntigravitySessions(50),
    readClaudeSessions(50),
    readCodexSessions(40),
  ]);
  const byId = new Map();
  for (const s of [...agy, ...claude, ...codex]) {
    if (!s.id) continue;
    const prev = byId.get(s.id);
    if (!prev || s.updatedAt > prev.updatedAt) byId.set(s.id, s);
  }
  return [...byId.values()].sort((a, b) => b.updatedAt - a.updatedAt).slice(0, limit);
}

// ---- Persistent summary cache & LLM summarization ---------------------------------

export async function loadSummaries() {
  const text = await readTextFile(SUMMARY_FILE()).catch(() => null);
  if (!text) return {};
  try {
    const d = JSON.parse(text);
    return d && typeof d === "object" && !Array.isArray(d) ? d : {};
  } catch { return {}; }
}

export async function saveSummaries(map) {
  const kept = Object.entries(map ?? {})
    .filter(([, v]) => v?.text)
    .sort((a, b) => (b[1].at ?? 0) - (a[1].at ?? 0))
    .slice(0, KEEP_SUMMARIES);
  const pruned = Object.fromEntries(kept);
  const payload = JSON.stringify(pruned, null, 2) + "\n";
  for (let attempt = 0; attempt < 2; attempt++) {
    const now = await readTextFile(SUMMARY_FILE()).catch(() => null);
    try {
      await writeTextFile(SUMMARY_FILE(), payload, now ?? null);
      return pruned;
    } catch (e) { if (attempt) throw e; }
  }
  return pruned;
}

export async function statFile(path) {
  if (!path) return null;
  let r = await exec("stat", ["-f", "%m %z", path], { timeout: 3000 }).catch(() => null);
  if (!r || r.code !== 0) r = await exec("stat", ["-c", "%Y %s", path], { timeout: 3000 }).catch(() => null);
  if (!r || r.code !== 0) return null;
  const parts = String(r.stdout ?? "").trim().split(/\s+/);
  const mtime = Number(parts[0]), size = Number(parts[1]);
  return Number.isFinite(mtime) && Number.isFinite(size) ? { mtime, size } : null;
}

// True when a session has no summary yet, or its transcript has meaningfully changed.
export function needsSummary(cached, st) {
  if (!cached?.text) return true;
  if (!st) return false;
  if (st.mtime > (cached.mtime ?? 0) + 60) return true;
  if (Math.abs(st.size - (cached.size ?? 0)) > 4096) return true;
  return false;
}

const EXTRACT_PY = `
import json, os, re, sys
path, agent, limit = sys.argv[1], sys.argv[2], int(sys.argv[3])
if not os.path.isfile(path): sys.exit(0)
size = os.path.getsize(path)
chunks = []
with open(path, 'rb') as f:
    if size <= 180000:
        chunks.append(f.read().decode('utf-8', 'ignore'))
    else:
        chunks.append(f.read(50000).decode('utf-8', 'ignore'))
        f.seek(max(0, size - 130000))
        tail = f.read(130000).decode('utf-8', 'ignore')
        nl = tail.find('\\n')
        chunks.append(tail[nl+1:] if nl >= 0 else tail)

def clean(s):
    s = re.sub(r'<\\/?USER_REQUEST>', '', str(s or ''))
    s = re.sub(r'<ADDITIONAL_METADATA>[\\s\\S]*?<\\/ADDITIONAL_METADATA>', '', s)
    s = re.sub(r'<USER_SETTINGS_CHANGE>[\\s\\S]*?<\\/USER_SETTINGS_CHANGE>', '', s)
    s = re.sub(r'\\s+', ' ', s).strip()
    return s[:600]

turns = []
for chunk in chunks:
    for line in chunk.splitlines():
        if not line.strip(): continue
        try: d = json.loads(line)
        except Exception: continue
        role = text = None
        if agent == 'antigravity':
            t = d.get('type')
            if t == 'USER_INPUT': role, text = 'User', d.get('content')
            elif t == 'PLANNER_RESPONSE' and d.get('content'): role, text = 'Assistant', d.get('content')
        elif agent == 'claude':
            t = d.get('type')
            if t in ('user', 'assistant'):
                msg = d.get('message') or {}
                c = msg.get('content')
                if isinstance(c, str): text = c
                elif isinstance(c, list):
                    text = ' '.join(b.get('text', '') for b in c if isinstance(b, dict) and b.get('type') == 'text')
                role = 'User' if t == 'user' else 'Assistant'
        elif agent == 'codex':
            if d.get('type') == 'response_item':
                p = d.get('payload') or {}
                r = p.get('role')
                if r in ('user', 'assistant'):
                    c = p.get('content')
                    if isinstance(c, str): text = c
                    elif isinstance(c, list):
                        text = ' '.join(b.get('text', '') for b in c if isinstance(b, dict) and b.get('text'))
                    role = 'User' if r == 'user' else 'Assistant'
        if role and text:
            c = clean(text)
            if c and (not turns or turns[-1] != f'{role}: {c}'):
                turns.append(f'{role}: {c}')

if len(turns) > 16:
    turns = turns[:6] + ['...'] + turns[-10:]
out = '\\n'.join(turns)
print(out[:limit])
`;

export async function extractTranscriptExcerpt(session, maxChars = 5000) {
  if (session?.transcript) {
    const r = await exec("python3", ["-c", EXTRACT_PY, session.transcript, session.agent || "", String(maxChars)], { timeout: 6000 }).catch(() => null);
    const text = r?.code === 0 ? String(r.stdout ?? "").trim() : "";
    if (text.length >= 20) return text;
  }
  return [session?.title, session?.preview].filter(Boolean).join("\n").trim();
}

function splitCmd(cmd) {
  const parts = String(cmd ?? "").match(/(?:[^\s"']+|"[^"]*"|'[^']*')+/g) ?? [];
  return parts.map((p) => p.replace(/^["']|["']$/g, ""));
}

export async function summarizeSession(session, { command } = {}) {
  if (!session?.id) return null;
  const st = await statFile(session.transcript);
  const excerpt = await extractTranscriptExcerpt(session);
  if (!excerpt || excerpt.length < 15) return null;

  const cmd = splitCmd(command || cfg().sessions?.summarizeCommand || "claude -p --model haiku --no-session-persistence");
  if (!cmd.length) throw new Error("sessions.summarizeCommand is empty");

  const prompt = [
    "Summarize this AI coding session in 1-2 concise sentences (max 180 characters) describing what was worked on, decided, or built.",
    "Plain text only. No markdown, quotes, or preamble.",
    "",
    `Agent: ${agentLabel(session.agent)}`,
    session.cwd ? `Folder: ${shortPath(session.cwd)}` : null,
    "",
    excerpt,
  ].filter((x) => x !== null).join("\n");

  const r = await exec(cmd[0], [...cmd.slice(1), prompt], { timeout: 60000 });
  if (r.code !== 0) throw new Error((r.stderr || r.stdout || "summarizer failed").trim().split("\n")[0]);
  const text = cleanOneLine(r.stdout, 240);
  if (!text) return null;

  const entry = { text, at: Date.now(), mtime: st?.mtime ?? 0, size: st?.size ?? 0 };
  const all = await loadSummaries();
  all[session.id] = entry;
  await saveSummaries(all);
  return entry;
}
