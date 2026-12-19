// gh's logged-in accounts: listing them, switching the active one, adding one,
// and lightweight open-PR lookup per (folder, branch) for pane headers.
// Shared across mods (scripts/sync-shared.sh copies it in).
import { exec, run, shared, setShared } from "herdr";
import { cfg } from "./config.js";

export const ACCOUNTS = "sab.gh.accounts"; // "<machine>|owner/repo" -> account ("" = gh's active one)
export const BRANCH_PRS_KEY = "sab.branch.prs"; // "<cwd>|<branch>" -> { number, url, title, isDraft } | null

const AS = 'u=$1; shift; t=$(gh auth token -u "$u" 2>/dev/null) || { echo "gh has no login for $u (gh auth login)" >&2; exit 97; }; GH_TOKEN=$t exec gh "$@"';
export function runGhAs(account, args, opts) {
  return account ? exec("sh", ["-c", AS, "sh", account, ...args], opts) : exec("gh", args, opts);
}

const repoCache = new Map();
async function repoOf(cwd, on = null) {
  const k = `${on ?? ""}|${cwd}`;
  const hit = repoCache.get(k);
  if (hit && Date.now() - hit.at < 300000) return hit.repo;
  const r = await exec("git", ["remote", "get-url", "origin"], { cwd, on, timeout: 4000 }).catch(() => null);
  const m = /github\.com[:/]([^/\s]+)\/([^/\s]+?)(?:\.git)?\/?\s*$/.exec(r?.stdout ?? "");
  const repo = m ? { owner: m[1], name: m[2] } : null;
  repoCache.set(k, { at: Date.now(), repo });
  return repo;
}

function accountForRepo(repo, on = null) {
  const gh = cfg().github ?? {}, low = (s) => String(s).toLowerCase();
  const find = (map, k) => Object.entries(map ?? {}).find(([x]) => low(x) === low(k))?.[1];
  const pin = find(gh.repos, `${repo.owner}/${repo.name}`) ?? find(gh.accounts, repo.owner);
  if (pin) return pin;
  const k = `${on ?? ""}|${repo.owner}/${repo.name}`.toLowerCase();
  return (shared(ACCOUNTS) ?? {})[k] ?? "";
}

// The open pull request for `branch` in `cwd`, or null. Uses the repository's
// pinned or discovered gh account (falls back to gh's active account).
export async function readOpenPrForBranch(cwd, branch, on = null) {
  if (!cwd || !branch) return null;
  const repo = await repoOf(cwd, on);
  if (!repo) return null;
  const account = accountForRepo(repo, on);
  const r = await runGhAs(account, [
    "pr", "list",
    "--repo", `${repo.owner}/${repo.name}`,
    "--head", branch,
    "--state", "open",
    "--json", "number,url,title,isDraft",
    "--limit", "1",
  ], { cwd, on, timeout: 10000 }).catch(() => null);
  if (!r || r.code !== 0 || !r.stdout?.trim()) return null;
  try {
    const list = JSON.parse(r.stdout);
    const pr = Array.isArray(list) ? list[0] : null;
    return pr?.number && pr?.url ? { number: pr.number, url: pr.url, title: pr.title ?? "", isDraft: Boolean(pr.isDraft) } : null;
  } catch { return null; }
}

// The accounts gh is logged in to, from `gh auth status`: [{ host, login, active, ok }].
// Read at most once a minute per machine; `fresh` reads again.
const logins = new Map();
export function ghLogins(on, fresh = false) {
  const k = on ?? "", hit = logins.get(k);
  if (hit && !fresh && Date.now() - hit.at < 60000) return hit.list;
  const list = exec("gh", ["auth", "status"], { on }).then((r) => parseLogins(`${r.stdout ?? ""}\n${r.stderr ?? ""}`)).catch(() => []);
  logins.set(k, { at: Date.now(), list });
  return list;
}
export function parseLogins(text) {
  const out = [];
  for (const line of text.split("\n")) {
    const m = /(✓|X|×|!)\s.*?\b(?:to|in to)\s+(\S+)\s+account\s+(\S+)/.exec(line);
    if (m) { out.push({ host: m[2], login: m[3], ok: m[1] === "✓", active: false }); continue; }
    const a = /Active account:\s*(true|false)/.exec(line);
    if (a && out.length) out[out.length - 1].active = a[1] === "true";
  }
  return out;
}

// Makes `login` gh's active account (for every gh you run too) and forgets
// what "the active account" could see.
export async function switchGhAccount(login, host = "github.com", on = null) {
  const r = await exec("gh", ["auth", "switch", "--hostname", host, "--user", login], { on });
  if (r.code !== 0) throw new Error((r.stderr || r.stdout).trim().split("\n")[0] || "gh auth switch failed");
  logins.delete(on ?? "");
  setShared(ACCOUNTS, {});
}

// Logs in to one more account, in a new tab (gh adds it and makes it active).
export function addGhAccount(space) {
  logins.clear();
  setShared(ACCOUNTS, {});
  run("tab.new", { name: "gh login", space, argv: ["gh", "auth", "login"] });
}

