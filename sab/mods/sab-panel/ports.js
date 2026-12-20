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
import { v_flex, h_flex, Scrollbar } from "gpui-base";
import { exec, theme, home, notify, settings } from "herdr";
import { location, ICON, cfg, openUrl } from "./lib.js";
import { readPorts, belongs, isSystem, isIgnored, portUrl, uptimeText } from "./portscan.js";

// The popup's size; sab-pane opens it with the same numbers.
export const POPUP = { width: 360, height: 400 };
// Fixed heights, so the list's height is known (see render).
const SIZE = { header: 30, row: 24, label: 22, note: 26, pad: 4 };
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
    const icon = (key, name, tip, action, enabled = true) => div().id(`port-${key}-${id}`).size(20).flex().items_center().justify_center()
      .rounded(4).flex_none().text_color(enabled ? t.muted : t.dim).tooltip(tip)
      .when(enabled, (el) => el.cursor_pointer().hover((s) => s.bg(t.hover).text_color(t.foreground)).on_click((_e, cx) => { cx.stop_propagation(); action(cx); }))
      .child(svg(`${ICON}${name}.svg`).size(12));
    const right = arming
      ? div().id(`port-stop-${id}`).h(20).px(6).flex().items_center().rounded(4).flex_none().cursor_pointer().text_size(11).font_semibold()
        .bg(t.ansi1).text_color(t.background).tooltip(`Press again to stop process ${r.pid}`)
        .on_click((_e, cx) => { cx.stop_propagation(); this.stop(r, cx); }).child("Stop?")
      : hot
        ? h_flex().flex_none()
          .child(icon("copy", "copy", `Copy ${url}`, (cx) => cx.write_to_clipboard(url)))
          .child(icon("stop", "close", `Stop ${r.name} (process ${r.pid})`, (cx) => this.stop(r, cx)))
        : div().flex_none().text_size(10.5).text_color(t.dim).child(uptimeText(r.uptime));
    return h_flex().id(`port-${id}`).h(SIZE.row).flex_none().px(6).gap(8).items_center().rounded(5).text_size(12)
      .when(!this.on, (el) => el.cursor_pointer().on_click((_e, cx) => { cx.stop_propagation(); openUrl(url); }))
      .when(hot, (el) => el.bg(t.hover))
      .on_hover((h, cx) => { if (h) this.hot = id; else if (this.hot === id) this.hot = null; cx.notify(); })
      .tooltip(`${!this.on ? `Click to open ${url}\n` : ""}${r.args}\nprocess ${r.pid} · ${r.hosts.join(", ")}`)
      .child(div().flex_none().w(50).text_color(t.accent)
        .font_family(settings().font_family ?? "JetBrains Mono").text_size(11.5).font_semibold().child(`:${r.port}`))
      .child(div().flex_none().max_w(showFolder ? 140 : 240).truncate().child(r.name || r.command))
      .child(div().flex_1().min_w(0).truncate().text_size(11).text_color(t.dim).child(showFolder && r.cwd ? short(r.cwd) : ""))
      .child(right);
  }

  render(cx) {
    const t = theme();
    const { mine, others } = this.split();
    const note = (text) => div().h(SIZE.note).flex_none().flex().items_center().px(6).text_size(11.5).text_color(t.dim).child(text);
    const label = (text) => div().h(SIZE.label).flex_none().flex().items_center().px(6).text_size(10).font_semibold().text_color(t.dim).child(text.toUpperCase());
    const header = h_flex().h(SIZE.header).flex_none().px(10).gap(6).items_center().border_b(1).border_color(t.border).text_size(12)
      .child(svg(`${ICON}plug.svg`).size(12).flex_none().text_color(t.muted))
      .child(div().flex_none().font_semibold().child("Ports"))
      .child(div().flex_1().min_w(0).truncate().text_size(11).text_color(t.dim).child(`${short(this.cwd)}${this.on ? ` on ${this.on}` : ""}`))
      .child(div().id("ports-refresh").size(20).flex().items_center().justify_center().flex_none().rounded(4).cursor_pointer()
        .text_color(t.muted).tooltip("Read again").hover((s) => s.bg(t.hover).text_color(t.foreground))
        .on_click((_e, cx) => { this.at = 0; this.refresh(cx); })
        .child(svg(`${ICON}refresh.svg`).size(12)));
    let body, height;
    if (this.error || !this.loaded) { body = [note(this.error ?? "Reading…")]; height = SIZE.note; }
    else {
      body = [
        label(`This folder${mine.length ? ` · ${mine.length}` : ""}`),
        ...(mine.length ? mine.map((r) => this.row(r, t, false)) : [note("Nothing listening from this folder")]),
        ...(others.length ? [h_flex().id("ports-more").h(SIZE.label).flex_none().px(6).gap(4).items_center().rounded(5).cursor_pointer()
          .text_size(10).font_semibold().text_color(t.dim).hover((s) => s.bg(t.hover).text_color(t.foreground))
          .on_click((_e, cx) => { this.more = !this.more; cx.notify(); })
          .child(svg(`${ICON}chevron-${this.more ? "down" : "right"}.svg`).size(10))
          .child(`OTHER FOLDERS · ${others.length}`)] : []),
        ...(this.more ? others.map((r) => this.row(r, t, true)) : []),
      ];
      height = SIZE.label + (mine.length ? mine.length * SIZE.row : SIZE.note)
        + (others.length ? SIZE.label + (this.more ? others.length * SIZE.row : 0) : 0);
    }
    // A popup only sizes to its content, and a max_h list there does not scroll:
    // the list gets its exact height (rows are fixed), capped, and scrolls inside it.
    const h = Math.min(height + 2 * SIZE.pad, POPUP.height - SIZE.header - 8);
    return v_flex().id("ports").w(POPUP.width - 2).overflow_hidden().bg(t.background).text_color(t.foreground)
      .child(header)
      .child(div().relative().w_full().h(h).flex_none()
        .child(v_flex().id("ports-list").size_full().px(4).py(SIZE.pad).overflow_y_scroll().children(body))
        .child(Scrollbar.vertical("ports-list").absolute().inset_0()));
  }
}
