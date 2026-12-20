// herdr-toolkit: the TCP ports listening on a machine, and which belong to a pane.
//
// Herdr does not tell mods which process a pane runs, so a port belongs to a
// pane by folder: the listening process's working folder is the pane's folder,
// inside it, or (for a server started at the repository root) one of its
// parents, never ~ or /. Three calls, ~50 ms each on macOS:
//   lsof -iTCP -sTCP:LISTEN   ports, process ids and commands
//   lsof -d cwd               each process's folder
//   ps -o etime,command       how long it has run and its full command line
// sab-tabs reads this computer's every ports.refreshSeconds and publishes them as
// shared PORTS_KEY ({ at, rows }) for the pane headers' ports button (sab-pane);
// the ports popup reads its own while open.
//
// Herdr does not let a mod import another mod's files, so this file is copied
// into each mod by scripts/sync-shared.sh. Edit sab/shared/portscan.js only.
import { exec, home } from "herdr";

export const PORTS_KEY = "sab.ports";

// lsof -F output: one field per line, a letter then its value.
function fields(text) {
  const out = [];
  let cur = null;
  for (const line of String(text ?? "").split("\n")) {
    const k = line[0], v = line.slice(1);
    if (k === "p") { cur = { pid: Number(v) }; out.push(cur); }
    else if (cur && k === "c") cur.command = v;
    else if (cur && k === "L") cur.user = v;
    else if (cur && k === "n") (cur.names ??= []).push(v);
  }
  return out;
}

// "*:3000", "127.0.0.1:5173", "[::1]:8080" → { host, port }
function address(name) {
  const m = /^(.*):(\d+)$/.exec(name);
  return m ? { host: m[1].replace(/^\[|\]$/g, ""), port: Number(m[2]) } : null;
}

// ps etime: [[dd-]hh:]mm:ss → seconds
function seconds(etime) {
  const m = /^(?:(\d+)-)?(?:(\d+):)?(\d+):(\d+)$/.exec(String(etime ?? "").trim());
  return m ? ((+(m[1] ?? 0) * 24 + +(m[2] ?? 0)) * 60 + +m[3]) * 60 + +m[4] : null;
}

// A short name for a command line: "node …/vite/bin/vite.js --port 5173" → "node vite".
export function shortCommand(command, fallback) {
  const words = String(command ?? "").trim().split(/\s+/).filter(Boolean);
  if (!words.length) return fallback ?? "";
  const base = (w) => w.replace(/\/+$/, "").split("/").pop();
  const first = base(words[0]);
  const runtimes = /^(node|bun|deno|python[\d.]*|ruby|java|php|npm|npx|pnpm|yarn|uv|go)$/;
  if (!runtimes.test(first.toLowerCase())) return first;
  // python -m http.server → python http.server
  const mod = words.indexOf("-m");
  if (mod > 0 && words[mod + 1]) return `${first.toLowerCase().replace(/[\d.]+$/, "")} ${words[mod + 1]}`;
  // java: the jar after -jar, else the main class (org.gradle…GradleDaemon → GradleDaemon).
  if (first === "java") {
    const jar = words[words.indexOf("-jar") + 1];
    if (words.includes("-jar") && jar) return `java ${base(jar)}`;
    const valued = new Set(["-cp", "-classpath", "--class-path", "-p", "--module-path", "-m", "--module"]);
    const main = words.slice(1).find((w, i) => !w.startsWith("-") && !valued.has(words[i]) && /^[A-Za-z_][\w$]*(\.[\w$]+)+$/.test(w) && !/\.jar$/.test(w));
    return main ? `java ${main.split(".").pop()}` : first;
  }
  const arg = words.slice(1).find((w) => !w.startsWith("-"));
  if (!arg) return first;
  const parts = arg.split("/").filter(Boolean);
  // …/vite/bin/vite.js → vite; manage.py → manage.py; run dev → run dev
  const name = parts.length > 2 && parts.at(-2) === "bin" ? parts.at(-3) : base(arg);
  const next = words.slice(words.indexOf(arg) + 1).find((w) => !w.startsWith("-"));
  return `${first} ${name.replace(/\.(m?js|cjs|ts)$/, "")}${["run", "exec"].includes(arg) && next ? ` ${next}` : ""}`;
}

// Every listening TCP port on the machine (`on`: a remote machine, null here):
// [{ port, pid, command, name, args, user, hosts, cwd, uptime }], one per pid and port.
export async function readPorts(on = null) {
  const opts = { on };
  const r = await exec("lsof", ["-nP", "-iTCP", "-sTCP:LISTEN", "-FpcLn"], opts).catch((e) => ({ code: -1, stderr: String(e?.message ?? e) }));
  // lsof exits 1 when nothing matches.
  if (r.code !== 0 && !r.stdout) {
    if (r.code === 1 && !r.stderr?.trim()) return [];
    throw new Error(r.stderr?.trim() || "lsof failed");
  }
  const procs = fields(r.stdout);
  if (!procs.length) return [];
  const pids = [...new Set(procs.map((p) => p.pid))].join(",");
  const [cwds, ps] = await Promise.all([
    exec("lsof", ["-a", "-d", "cwd", "-Fpn", "-p", pids], opts).catch(() => null),
    exec("ps", ["-o", "pid=,etime=,command=", "-p", pids], opts).catch(() => null),
  ]);
  const cwdOf = new Map(fields(cwds?.stdout).map((p) => [p.pid, p.names?.[0] ?? null]));
  const psOf = new Map();
  for (const line of String(ps?.stdout ?? "").split("\n")) {
    const m = /^\s*(\d+)\s+(\S+)\s+(.*)$/.exec(line);
    if (m) psOf.set(Number(m[1]), { uptime: seconds(m[2]), args: m[3] });
  }
  const byKey = new Map();
  for (const p of procs) {
    for (const n of p.names ?? []) {
      const a = address(n);
      if (!a) continue;
      const k = `${p.pid}:${a.port}`;
      let row = byKey.get(k);
      if (!row) {
        const info = psOf.get(p.pid) ?? {};
        row = { port: a.port, pid: p.pid, command: p.command ?? "", user: p.user ?? null, hosts: [],
          args: info.args ?? p.command ?? "", uptime: info.uptime ?? null, cwd: cwdOf.get(p.pid) ?? null };
        row.name = shortCommand(row.args, row.command);
        byKey.set(k, row);
      }
      if (!row.hosts.includes(a.host)) row.hosts.push(a.host);
    }
  }
  return [...byKey.values()].sort((a, b) => a.port - b.port);
}

// Does a process started in `procCwd` belong to a pane in `paneCwd`? The same
// folder or one inside it; or a parent of it (a server at the repository root,
// the pane in a subfolder), but never ~ or / (everything is inside those).
export function belongs(procCwd, paneCwd, homeDir = home()) {
  const trim = (p) => String(p ?? "").replace(/\/+$/, "") || "/";
  if (!procCwd || !paneCwd) return false;
  const proc = trim(procCwd), pane = trim(paneCwd);
  if (proc === "/") return false;
  if (proc === pane) return true;
  if (pane !== "/" && pane !== homeDir && proc.startsWith(pane + "/")) return true;
  return proc !== homeDir && pane.startsWith(proc + "/");
}

// Ports a user would not want listed by default: a process started in /
// (system and app daemons, launched by launchd) or one in `ignore` (by command
// or short name, e.g. Claude Code's own IDE bridge).
export const isSystem = (row) => !row.cwd || row.cwd === "/";
export const isIgnored = (row, ignore = []) => {
  const cmd = String(row.command ?? "").toLowerCase();
  const name = String(row.name ?? "").toLowerCase();
  const first = name.split(" ")[0];
  return ignore.some((raw) => {
    const x = String(raw ?? "").toLowerCase();
    return x && (cmd === x || cmd.startsWith(x + " ") || name === x || first === x);
  });
};

// The URL a port opens at: localhost unless it only listens on another address.
export function portUrl(row) {
  const local = row.hosts.find((h) => h === "*" || h === "127.0.0.1" || h === "::1" || h === "localhost" || h === "0.0.0.0" || h === "::");
  const host = local || !row.hosts.length ? "localhost" : row.hosts[0].includes(":") ? `[${row.hosts[0]}]` : row.hosts[0];
  return `http://${host}:${row.port}`;
}

export function uptimeText(s) {
  if (s == null) return "";
  if (s < 60) return `${s}s`;
  if (s < 3600) return `${Math.floor(s / 60)} min`;
  if (s < 86400) return `${Math.floor(s / 3600)} h`;
  return `${Math.floor(s / 86400)} d`;
}
