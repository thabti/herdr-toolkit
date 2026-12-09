// herdr-toolkit: the TCP ports listening on a pane's machine, as a popup.
//
// Opened by the ports button in a pane's header (sab-pane) with props
// { panel: "ports", popup: true, cwd, on }: the pane's folder and machine.
// "This folder" lists the ports whose process was started in that folder,
// inside it, or in a parent of it short of ~ (belongs() in portscan.js: Herdr
// gives mods no process ids, so this goes by folder). The rest are one click
// away under "Other folders"; processes started in / (system and app daemons)
// only with ports.system. Commands in ports.ignore are never listed.
//
// Each row opens http://localhost:<port>, copies the URL, or stops the process
// (kill, a second press confirms). Reads every ports.refreshSeconds while open;
// Esc or a click beside it closes it.
import { div, svg } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { exec, theme, home, notify, settings } from "herdr";
import { location, ICON, cfg, openUrl } from "./lib.js";
import { readPorts, belongs, isSystem, isIgnored, portUrl, uptimeText } from "./portscan.js";

// The popup's size; sab-pane opens it with the same numbers.
export const POPUP = { width: 380, height: 440 };
const short = (p) => { const h = home(); return !p ? "" : p === h ? "~" : p.startsWith(h + "/") ? "~" + p.slice(h.length) : p; };

export class Ports {
  init(cx, p = {}) {
    // The pane it was opened for; without one, the focused pane.
    const here = p.popup ? { cwd: p.cwd ?? null, on: p.on ?? null } : location();
    this.cwd = here.cwd; this.on = here.on;
    this.rows = []; this.error = null; this.at = 0; this.armed = null; this.more = false;
    this.refresh(cx);
    cx.timer.every(1000, (cx) => {
      const every = Math.max(2, Number(cfg().ports?.refreshSeconds) || 5) * 1000;
      if (Date.now() - this.at >= every) this.refresh(cx);
      else if (this.armed && Date.now() - this.armed.at > 4000) { this.armed = null; cx.notify(); }
    });
  }

  refresh(cx) {
    if (this.loading) return;
    this.loading = true; this.at = Date.now();
    cx.spawn(async (cx) => {
      try { this.rows = await readPorts(this.on); this.error = null; this.loaded = true; }
      catch (e) { this.error = /ENOENT|not found/i.test(String(e?.message ?? e)) ? `lsof is not installed${this.on ? ` on ${this.on}` : ""}` : String(e?.message ?? e); }
      finally { this.loading = false; this.at = Date.now(); cx.notify(); }
    });
  }

  // This folder's ports, and the others (system ones only with ports.system).
  split() {
    const o = cfg().ports ?? {}, ignore = o.ignore ?? [], homeDir = this.on ? null : home();
    const mine = [], others = [];
    for (const r of this.rows) {
      if (isIgnored(r, ignore)) continue;
      if (belongs(r.cwd, this.cwd, homeDir)) mine.push(r);
      else if (o.system || !isSystem(r)) others.push(r);
    }
    return { mine, others };
  }

  stop(row, cx) {
    const id = `${row.pid}:${row.port}`;
    if (this.armed?.id !== id || Date.now() - this.armed.at > 4000) { this.armed = { id, at: Date.now() }; cx.notify(); return; }
    this.armed = null;
    cx.spawn(async (cx) => {
      const r = await exec("kill", [String(row.pid)], { cwd: this.cwd, on: this.on }).catch((e) => ({ code: -1, stderr: String(e?.message ?? e) }));
      if (r.code !== 0) notify({ title: `Could not stop ${row.name} (${row.pid})`, body: r.stderr?.trim() || "kill failed", level: "error" });
      this.at = 0; this.refresh(cx);
    });
  }

  // One line per port: the port, the command (and its folder under Other), and
  // its age; on hover the age gives way to open, copy and stop.
  row(r, t, showFolder) {
    const id = `${r.pid}:${r.port}`, url = portUrl(r), hot = this.hot === id;
    const arming = this.armed?.id === id && Date.now() - this.armed.at <= 4000;
    const icon = (key, name, tip, action, enabled = true) => div().id(`port-${key}-${id}`).size(22).flex().items_center().justify_center()
      .rounded(5).flex_none().text_color(enabled ? t.muted : t.dim).tooltip(tip)
      .when(enabled, (el) => el.cursor_pointer().hover((s) => s.bg(t.hover).text_color(t.foreground)).on_click((_e, cx) => { cx.stop_propagation(); action(cx); }))
      .child(svg(`${ICON}${name}.svg`).size(13));
    const right = arming
      ? div().id(`port-stop-${id}`).h(22).px(8).flex().items_center().rounded(5).flex_none().cursor_pointer().text_size(11.5).font_semibold()
        .bg(t.ansi1).text_color(t.background).tooltip(`Press again to stop process ${r.pid}`)
        .on_click((_e, cx) => { cx.stop_propagation(); this.stop(r, cx); }).child("Stop?")
      : hot
        ? h_flex().flex_none().gap(1)
          .child(icon("open", "external", this.on ? `On ${this.on}: open it there` : `Open ${url}`, () => openUrl(url), !this.on))
          .child(icon("copy", "copy", `Copy ${url}`, (cx) => cx.write_to_clipboard(url)))
          .child(icon("stop", "close", `Stop ${r.name} (process ${r.pid})`, (cx) => this.stop(r, cx)))
        : div().flex_none().text_size(11).text_color(t.dim).child(uptimeText(r.uptime));
    return h_flex().id(`port-${id}`).h(32).flex_none().px(8).gap(10).items_center().rounded(6)
      .when(hot, (el) => el.bg(t.hover))
      .on_hover((h, cx) => { if (h) this.hot = id; else if (this.hot === id) this.hot = null; cx.notify(); })
      .tooltip(`${r.args}\nprocess ${r.pid} · ${r.hosts.join(", ")}`)
      .child(div().flex_none().w(58).px(6).py(1).rounded(4).bg(t.accent + "1f").text_color(t.accent)
        .font_family(settings().font_family ?? "JetBrains Mono").text_size(12).font_semibold().child(`:${r.port}`))
      .child(h_flex().flex_1().min_w(0).gap(6).items_center()
        .child(div().flex_none().max_w(150).truncate().child(r.name || r.command))
        .when(showFolder && Boolean(r.cwd), (el) => el.child(div().flex_1().min_w(0).truncate().text_size(11).text_color(t.dim).child(short(r.cwd)))))
      .child(right);
  }

  render(cx) {
    const t = theme();
    const { mine, others } = this.split();
    const note = (text) => div().px(10).py(10).text_size(12).text_color(t.dim).child(text);
    const label = (text) => div().flex_none().px(10).pt(8).pb(4).text_size(10.5).font_semibold().text_color(t.dim).child(text.toUpperCase());
    const header = h_flex().h(40).flex_none().px(12).gap(8).items_center().border_b(1).border_color(t.border)
      .child(svg(`${ICON}plug.svg`).size(14).flex_none().text_color(t.muted))
      .child(v_flex().flex_1().min_w(0)
        .child(div().font_semibold().child("Ports"))
        .child(div().truncate().text_size(11).text_color(t.dim).child(`${short(this.cwd)}${this.on ? ` on ${this.on}` : ""}`)))
      .child(div().id("ports-refresh").size(24).flex().items_center().justify_center().flex_none().rounded(5).cursor_pointer()
        .text_color(t.muted).tooltip("Read again").hover((s) => s.bg(t.hover).text_color(t.foreground))
        .on_click((_e, cx) => { this.at = 0; this.refresh(cx); })
        .child(svg(`${ICON}refresh.svg`).size(13)));
    const body = this.error ? [note(this.error)]
      : !this.loaded ? [note("Reading…")]
      : [
        label(`This folder${mine.length ? ` · ${mine.length}` : ""}`),
        ...(mine.length ? mine.map((r) => this.row(r, t, false)) : [note("Nothing listening from this folder")]),
        ...(others.length ? [h_flex().id("ports-more").h(28).flex_none().mt(6).px(10).gap(6).items_center().rounded(6).cursor_pointer()
          .text_size(10.5).font_semibold().text_color(t.dim).hover((s) => s.bg(t.hover).text_color(t.foreground))
          .on_click((_e, cx) => { this.more = !this.more; cx.notify(); })
          .child(svg(`${ICON}chevron-${this.more ? "down" : "right"}.svg`).size(11))
          .child(`OTHER FOLDERS · ${others.length}`)] : []),
        ...(this.more ? others.map((r) => this.row(r, t, true)) : []),
      ];
    // A popup sizes to its content: a fixed width, and the list scrolls inside its own max height.
    return v_flex().id("ports").w(POPUP.width - 2).overflow_hidden().bg(t.background).text_color(t.foreground).text_size(13)
      .child(header)
      .child(v_flex().id("ports-list").w_full().max_h(POPUP.height - 48).px(4).pb(6).overflow_y_scrollbar().children(body));
  }
}
