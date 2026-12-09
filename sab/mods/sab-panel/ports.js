// herdr-toolkit: the TCP ports listening on the focused pane's machine.
//
// "This folder" lists the ports whose process was started in the pane's folder,
// inside it, or in a parent of it short of ~ (see belongs() in portscan.js: Herdr
// gives mods no process ids, so this goes by folder). "Other folders" and
// "System" (processes started in /, such as AirPlay) follow settings
// ports.others and ports.system. Commands in ports.ignore are never listed.
//
// Each row opens http://localhost:<port>, copies the URL, or stops the process
// (kill, a second press confirms). Reads every ports.refreshSeconds while shown.
import { div, svg } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { exec, theme, home, notify, settings } from "herdr";
import { location, key, isShown, ICON, cfg, openUrl } from "./lib.js";
import { readPorts, belongs, isSystem, isIgnored, portUrl, uptimeText } from "./portscan.js";

const short = (p) => { const h = home(); return !p ? "" : p === h ? "~" : p.startsWith(h + "/") ? "~" + p.slice(h.length) : p; };

export class Ports {
  init(cx) {
    this.rows = []; this.error = null; this.at = 0; this.armed = null;
    this.refresh(cx);
    cx.timer.every(1000, (cx) => {
      const every = Math.max(2, Number(cfg().ports?.refreshSeconds) || 5) * 1000;
      if (Date.now() - this.at >= every) this.refresh(cx);
      else if (this.armed && Date.now() - this.armed.at > 4000) { this.armed = null; cx.notify(); }
    });
  }

  refresh(cx) {
    if (!isShown(this.id)) { this.stale = true; return; }
    this.stale = false;
    if (this.loading) return;
    const { cwd, on } = location(), context = key();
    if (context !== this.context) { this.context = context; this.rows = []; this.error = null; this.armed = null; this.loaded = false; }
    this.loading = true; this.at = Date.now();
    cx.spawn(async (cx) => {
      try {
        const rows = await readPorts(on);
        if (key() !== context) return;
        this.rows = rows; this.cwd = cwd; this.on = on; this.error = null; this.loaded = true;
      } catch (e) {
        if (key() === context) this.error = /ENOENT|not found/i.test(String(e?.message ?? e)) ? `lsof is not installed${on ? ` on ${on}` : ""}` : String(e?.message ?? e);
      } finally { this.loading = false; this.at = Date.now(); cx.notify(); }
    });
  }

  // The rows split into this folder, other folders and system.
  groups() {
    const o = cfg().ports ?? {}, ignore = o.ignore ?? [];
    const homeDir = this.on ? null : home();
    const mine = [], others = [], system = [];
    for (const r of this.rows) {
      if (isIgnored(r, ignore)) continue;
      if (belongs(r.cwd, this.cwd, homeDir)) mine.push(r);
      else if (isSystem(r)) system.push(r);
      else others.push(r);
    }
    return [
      { id: "mine", title: "This folder", about: short(this.cwd), rows: mine, empty: "Nothing listening from this folder" },
      ...(o.others !== false ? [{ id: "others", title: "Other folders", rows: others, empty: "None" }] : []),
      ...(o.system ? [{ id: "system", title: "System", about: "started in /", rows: system, empty: "None" }] : []),
    ];
  }

  stop(row, cx) {
    const id = `${row.pid}:${row.port}`;
    if (this.armed?.id !== id || Date.now() - this.armed.at > 4000) { this.armed = { id, at: Date.now() }; cx.notify(); return; }
    this.armed = null;
    const { cwd, on } = location();
    cx.spawn(async (cx) => {
      const r = await exec("kill", [String(row.pid)], { cwd, on }).catch((e) => ({ code: -1, stderr: String(e?.message ?? e) }));
      if (r.code !== 0) notify({ title: `Could not stop ${row.name} (${row.pid})`, body: r.stderr?.trim() || "kill failed", level: "error" });
      else notify({ title: `Stopped ${row.name}`, body: `Port ${row.port}, process ${row.pid}`, level: "success" });
      this.at = 0; this.refresh(cx);
    });
  }

  row(r, t) {
    const id = `${r.pid}:${r.port}`, url = portUrl(r);
    const arming = this.armed?.id === id && Date.now() - this.armed.at <= 4000;
    const icon = (key, name, tip, action, enabled = true) => div().id(`port-${key}-${id}`).p(4).rounded(6).flex_none()
      .text_color(enabled ? t.muted : t.dim).tooltip(tip)
      .when(enabled, (el) => el.cursor_pointer().hover((s) => s.bg(t.hover).text_color(t.foreground)).on_click((_e, cx) => { cx.stop_propagation(); action(cx); }))
      .child(svg(`${ICON}${name}.svg`).size(13));
    const where = [short(r.cwd), r.hosts.filter((h) => h !== "*").join(", ")].filter(Boolean).join(" · ");
    return h_flex().id(`port-${id}`).min_h(34).flex_none().px(8).py(5).gap(8).items_center().rounded(6)
      .hover((s) => s.bg(t.hover)).tooltip(`${r.args}\nprocess ${r.pid}${r.user ? ` · ${r.user}` : ""}`)
      .child(div().flex_none().min_w(52).font_family(settings().font_family ?? "JetBrains Mono").font_semibold().child(`:${r.port}`))
      .child(v_flex().flex_1().min_w(0).gap(1)
        .child(h_flex().gap(6).items_center().min_w(0)
          .child(div().min_w(0).truncate().child(r.name || r.command))
          .when(r.uptime != null, (el) => el.child(div().flex_none().text_size(11).text_color(t.dim).child(uptimeText(r.uptime)))))
        .when(Boolean(where), (el) => el.child(div().text_size(11.5).text_color(t.dim).truncate().child(where))))
      .child(icon("open", "external", this.on ? `Open in the browser: the port is on ${this.on}` : `Open ${url}`, () => openUrl(url), !this.on))
      .child(icon("copy", "copy", `Copy ${url}`, (cx) => { cx.write_to_clipboard(url); notify({ title: "Copied", body: url }); }))
      .child(arming
        ? div().id(`port-stop-${id}`).px(6).py(2).rounded(6).flex_none().cursor_pointer().text_size(11.5).font_semibold()
          .bg(t.ansi1).text_color("#fff").tooltip(`Press again to stop process ${r.pid}`)
          .on_click((_e, cx) => { cx.stop_propagation(); this.stop(r, cx); }).child("Stop?")
        : icon("stop", "close", `Stop ${r.name} (process ${r.pid})`, (cx) => this.stop(r, cx)));
  }

  section(g, t) {
    return v_flex().flex_none().gap(1).pb(8)
      .child(h_flex().h(30).flex_none().px(8).gap(8).items_center().text_size(11.5).text_color(t.dim)
        .child(div().font_semibold().text_color(t.muted).child(g.title))
        .child(div().flex_1().min_w(0).truncate().child(g.about ?? ""))
        .when(g.rows.length > 0, (el) => el.child(div().flex_none().child(String(g.rows.length)))))
      .children(g.rows.length ? g.rows.map((r) => this.row(r, t)) : [div().px(8).py(4).text_size(12).text_color(t.dim).child(g.empty)]);
  }

  render(cx) {
    if (isShown(this.id) && (this.stale || key() !== this.context)) this.refresh(cx);
    const t = theme();
    const header = h_flex().h(42).flex_none().px(14).gap(8).items_center().border_b(1).border_color(t.border)
      .child(div().font_semibold().child("Ports"))
      .child(div().flex_1().min_w(0).truncate().text_right().text_size(12).text_color(t.dim).child(this.on ? `on ${this.on}` : ""))
      .child(div().id("ports-refresh").p(4).rounded(6).cursor_pointer().text_color(t.muted).tooltip("Read again")
        .hover((s) => s.bg(t.hover).text_color(t.foreground)).on_click((_e, cx) => { this.at = 0; this.refresh(cx); })
        .child(svg(`${ICON}refresh.svg`).size(14)));
    const body = this.error ? [div().p(8).text_size(12).text_color(t.dim).child(this.error)]
      : !this.loaded ? [div().p(8).text_size(12).text_color(t.dim).child(location().cwd ? "Reading…" : "No folder")]
      : this.groups().map((g) => this.section(g, t));
    return v_flex().id("ports").size_full().min_h(0).bg(t.background).text_color(t.foreground).text_size(13)
      .child(header)
      .child(v_flex().id("ports-list").flex_1().min_h(0).p(6).overflow_y_scrollbar().children(body));
  }
}
