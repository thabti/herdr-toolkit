// The gcloud project switcher: a popup of this mod (props.view "gcloud"), opened
// from the tab bar's gcloud chip or cmd-alt-p.
//
// - Configurations: shown when there are several; a click runs
//   `gcloud config configurations activate <name>`.
// - Projects: `gcloud projects list`, kept in shared "sab.gcloud.projects" for
//   10 min (it takes about 2 s), recently used ones first ("sab.gcloud.recent").
//   Not localStorage: each overlay gets its own, so the next popup wouldn't see it. A click or Enter runs
//   `gcloud config set project <id>`. Enter on text that matches nothing sets
//   it as typed, for a project the account can use but not list.
// Both change the active configuration, which is global: every terminal sees it.
// The tab bar is told to check again (sab-tabs.gcloud-refresh) after a switch.
import { div, svg } from "gpui-kit";
import { v_flex, h_flex, Input, InputState } from "gpui-base";
import { exec, run, props, closeOverlay, openOverlay, theme, shared, setShared } from "herdr";

const ICON = "mods/sab-panel/icons/";
const LIST_KEY = "sab.gcloud.projects", RECENT_KEY = "sab.gcloud.recent";
const LIST_TTL = 10 * 60000, RECENTS = 5;
const close = () => closeOverlay(props()?.overlay);

const load = (k, fallback) => shared(k) ?? fallback;
const save = (k, v) => setShared(k, v);
const firstLine = (r, fallback) => (r?.stderr || "").trim().split("\n").filter((l) => !/^(WARNING|Updated property)/.test(l))[0] || fallback;

// Opens the switcher. `at`: where (default: the pointer).
export function openProjects(state = {}, at) {
  openOverlay({ mod: "sab-tabs", kind: "popup", width: 360, height: 440, ...(at ? { at } : {}),
    props: { view: "gcloud", project: state.project ?? null, account: state.active ?? state.account ?? null } });
}

export class ProjectPicker {
  init(cx, p) {
    this.project = p.project ?? null;
    this.account = p.account ?? null;
    this.configs = [];
    this.cache = load(LIST_KEY, null);
    this.projects = this.cache?.list ?? null; // null: not read yet
    this.recent = load(RECENT_KEY, []);
    this.loading = false;
    this.busy = null;   // the id being switched to
    this.error = "";
    this.text = "";
    this.at = 0;
    this.input = InputState.new({ placeholder: "filter projects, or type a project id" });
    this.input.on("change", (_e, cx) => { this.text = this.input.value(); this.at = 0; this.error = ""; cx.notify(); });
    this.input.on("submit", (_e, cx) => this.submit(cx));
    this.input.focus();
    cx.timer.after(400, () => this.input.focus());
    cx.spawn(async (cx) => {
      await this.readState();
      cx.notify();
      const stale = !this.cache || Date.now() - (this.cache.at ?? 0) > LIST_TTL || this.cache.account !== this.account;
      if (stale) await this.readProjects(cx);
    });
  }

  // The active project and account, and every configuration.
  async readState() {
    const r = await exec("gcloud", ["config", "configurations", "list", "--format=json(name,is_active,properties.core.account,properties.core.project)"]).catch(() => null);
    if (r?.code !== 0) return;
    try {
      this.configs = JSON.parse(r.stdout || "[]").map((c) => ({ name: c.name, active: c.is_active, account: c.properties?.core?.account ?? null, project: c.properties?.core?.project ?? null }));
      const on = this.configs.find((c) => c.active);
      if (on) { this.project = on.project; this.account = on.account ?? this.account; }
    } catch {}
  }

  async readProjects(cx) {
    if (this.loading) return;
    this.loading = true;
    cx.notify();
    try {
      const r = await exec("gcloud", ["projects", "list", "--format=json(projectId,name)", "--sort-by=projectId"]).catch(() => null);
      if (!r) throw new Error("gcloud could not run");
      if (r.code !== 0) throw new Error(firstLine(r, "gcloud projects list failed"));
      this.projects = JSON.parse(r.stdout || "[]").map((x) => ({ id: x.projectId, name: x.name ?? "" }));
      this.cache = { at: Date.now(), account: this.account, list: this.projects };
      save(LIST_KEY, this.cache);
    } catch (e) {
      this.error = String(e?.message ?? e);
      this.projects ??= [];
    } finally { this.loading = false; cx.notify(); }
  }

  // Configurations (when there are several), then projects: recent first.
  rows() {
    const f = this.text.trim().toLowerCase();
    const hit = (...s) => !f || s.some((x) => String(x ?? "").toLowerCase().includes(f));
    const configs = this.configs.length > 1
      ? this.configs.filter((c) => hit(c.name, c.account, c.project)).map((c) => ({ kind: "config", ...c }))
      : [];
    const all = this.projects ?? [];
    const rank = (p) => { const i = this.recent.indexOf(p.id); return i < 0 ? RECENTS : i; };
    const projects = all.filter((p) => hit(p.id, p.name)).sort((a, b) => rank(a) - rank(b) || a.id.localeCompare(b.id)).map((p) => ({ kind: "project", ...p }));
    return [...configs, ...projects];
  }

  submit(cx) {
    const row = this.rows()[this.at];
    if (row) return this.choose(row, cx);
    const typed = this.text.trim();
    if (/^[a-z][a-z0-9-]{4,29}$/.test(typed)) this.choose({ kind: "project", id: typed }, cx);
  }

  choose(row, cx) {
    if (this.busy) return;
    if (row.kind === "config" ? row.active : row.id === this.project) return close();
    this.busy = row.kind === "config" ? row.name : row.id;
    this.error = "";
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        const args = row.kind === "config"
          ? ["config", "configurations", "activate", row.name, "--quiet"]
          : ["config", "set", "project", row.id, "--quiet"];
        const r = await exec("gcloud", args).catch(() => null);
        if (r?.code !== 0) throw new Error(firstLine(r, "gcloud failed"));
        if (row.kind === "project") save(RECENT_KEY, [row.id, ...this.recent.filter((x) => x !== row.id)].slice(0, RECENTS));
        run("sab-tabs.gcloud-refresh");
        close();
      } catch (e) { this.error = String(e?.message ?? e); }
      finally { this.busy = null; cx.notify(); }
    });
  }

  render() {
    const t = theme();
    const rows = this.rows();
    const firstProject = rows.findIndex((r) => r.kind === "project");
    const recentCount = rows.filter((r) => r.kind === "project" && this.recent.includes(r.id)).length;
    const label = (text) => div().px(10).pt(6).pb(3).text_size(10.5).text_color(t.dim).child(text);
    const row = (r, i) => {
      const id = r.kind === "config" ? r.name : r.id;
      const current = r.kind === "config" ? r.active : r.id === this.project;
      const sub = r.kind === "config" ? [r.account, r.project].filter(Boolean).join(" · ") || "empty" : r.name && r.name !== r.id ? r.name : null;
      return h_flex().id(`gp-${i}`).flex_none().h(sub ? 40 : 30).px(10).gap(8).rounded(7).items_center().cursor_pointer()
        .when(i === this.at, (el) => el.bg(t.selected)).when(i !== this.at, (el) => el.hover((s) => s.bg(t.hover)))
        .on_click((_e, cx) => this.choose(r, cx))
        .child(v_flex().flex_1().min_w(0).justify_center()
          .child(div().truncate().text_color(t.foreground).child(id))
          .when(Boolean(sub), (el) => el.child(div().truncate().text_size(11).text_color(t.dim).child(sub))))
        .when(this.busy === id, (el) => el.child(div().text_size(11).text_color(t.muted).loop("opacity", { from: 0.3, to: 1, period: 1400 }).child("switching")))
        .when(current && this.busy !== id, (el) => el.child(svg(`${ICON}check.svg`).size(13).flex_none().text_color(t.accent)));
    };
    const items = [];
    rows.forEach((r, i) => {
      if (i === 0 && r.kind === "config") items.push(label("CONFIGURATIONS"));
      if (i === firstProject) items.push(label(recentCount ? "RECENT" : "PROJECTS"));
      if (recentCount && i === firstProject + recentCount && i < rows.length) items.push(label("PROJECTS"));
      items.push(row(r, i));
    });
    const empty = this.projects === null ? "Reading projects…"
      : rows.length ? null
      : this.text.trim() ? "No match. Enter sets the typed id as the project."
      : "No projects this account can list.";
    return v_flex().id("sab-gcloud").w_full().p(10).gap(8).bg(t.popover).text_size(12.8)
      .on_key_down((e, cx) => {
        const n = rows.length;
        if (e.key === "escape") return close();
        if ((e.key === "down" || e.key === "up") && n) this.at = (this.at + (e.key === "down" ? 1 : n - 1)) % n;
        else return;
        cx.stop_propagation();
        cx.notify();
      })
      .child(v_flex().px(2).gap(1)
        .child(div().font_semibold().text_color(t.foreground).child("Google Cloud project"))
        .child(div().truncate().text_size(11.5).text_color(t.dim).child(this.account ? `as ${this.account}` : "not logged in")))
      .child(Input.new(this.input).h(30).px(10).items_center().rounded(6).border(1).border_color(t.accent).bg(t.background).text_color(t.foreground))
      // A popup is as tall as its content (height is only a cap): the list sets its own.
      .child(v_flex().id("gp-list").max_h(300).overflow_y_scrollbar()
        .when(Boolean(empty), (el) => el.child(div().p(10).text_color(t.dim).child(empty)))
        .children(items))
      .when(Boolean(this.error), (el) => el.child(div().px(2).text_size(11.5).text_color(t.blocked).child(this.error)))
      .child(h_flex().px(2).gap(8).items_center().text_size(11).text_color(t.dim)
        .child(div().flex_1().truncate().child(this.loading ? "reading projects…" : this.cache?.at ? "↵ switch · esc close" : ""))
        .child(div().id("gp-reload").h(22).px(6).flex().items_center().gap(4).rounded(5).cursor_pointer()
          .when(this.loading, (el) => el.opacity(0.5))
          .hover((s) => s.bg(t.hover).text_color(t.foreground)).tooltip("Read the project list again")
          .on_click((_e, cx) => this.readProjects(cx))
          .child(svg(`${ICON}refresh.svg`).size(12)).child("Reload")));
  }
}
