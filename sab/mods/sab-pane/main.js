// Derived from Herdr's shipped pane mod (Apache-2.0), version 0.1.21.
// Modified for herdr-toolkit: a ports button (ports.enabled) opens the ports
// listening from this pane's folder, as a popup of sab-panel (props.panel
// "ports"); while the pane has some it stays shown with their numbers
// (":3000"), read from shared "sab.ports", which sab-tabs publishes.
// Modified for herdr-toolkit: AI session controls (sessions.enabled) beside
// Ports: a 1-click Copy Session button (copies the reference snippet for
// Antigravity, Claude Code, or Codex) and a Sessions button opening the
// previous-sessions popup (sab-panel, props.panel "sessions").
//
// A pane's header, for layouts that frame their panes:
//   { "tab": "active", "pane": { "header": { "content": { "mod": "pane" } } } }
// Shows the program's icon (the app's program table), the agent's name or
// the terminal's title, the folder, and the agent's status; buttons split, zoom and close
// this pane. Props from the app: { pane, terminal }. Click: focus the pane.

import { View, div, svg, image } from "gpui-kit";
import { h_flex } from "gpui-base";
import { panes, props, run, theme, home, layout, spaces, shared, openOverlay, exec } from "herdr";
import { cfg } from "./config.js";
import { PORTS_KEY, belongs, isIgnored } from "./portscan.js";
import { BRANCH_PRS_KEY } from "./gh.js";
import { SESSIONS_KEY, agentLabel, shortId, sessionRef } from "./sessiondata.js";

// Match the first visible tab frame, including the active child of a stack.
function paneFrame(node) {
  if (!node || node.hidden) return null;
  if (node.content?.tab && node.content.pane) return node.content.pane;
  let children = node.children ?? [];
  if (node.type === "stack") {
    const visible = children.filter(child => !child.hidden);
    children = [visible.find(child => child.id === node.active) ?? visible[0]];
  }
  for (const child of children) {
    const frame = paneFrame(child);
    if (frame) return frame;
  }
  return null;
}

function icon(p, size, color) {
  if (!p?.icon) return null;
  return p.tint ? svg(p.icon).size(size).flex_none().text_color(color) : image(p.icon).w(size).h(size).flex_none();
}

function folder(cwd) {
  if (!cwd) return "";
  const h = home();
  return cwd === h ? "~" : cwd.startsWith(h + "/") ? "~" + cwd.slice(h.length) : cwd;
}

// herdr-toolkit: the machine a pane's tab lives on (null: this computer).
const machineOf = (p) => spaces().find((s) => s.tabs?.some((t) => t.id === p.tab))?.machine ?? null;

// herdr-toolkit: this pane's listening ports, from sab-tabs' last scan of this
// computer; null for a pane on another machine (the popup reads it there).
function panePorts(p) {
  const scan = shared(PORTS_KEY);
  if (!scan?.rows || !p.cwd || machineOf(p)) return null;
  const ignore = cfg().ports.ignore ?? [];
  return scan.rows.filter((r) => !isIgnored(r, ignore) && belongs(r.cwd, p.cwd)).map((r) => r.port);
}

// herdr-toolkit: this pane's active AI session, from sab-tabs' last scan.
function paneSession(p) {
  if (!p?.terminal || machineOf(p)) return null;
  return shared(SESSIONS_KEY)?.active?.[p.terminal] ?? null;
}

// herdr-toolkit: open PR for this pane's (cwd, branch), from sab-tabs' scan.
function panePr(p) {
  if (!p?.terminal || !p.cwd || !p.branch || machineOf(p)) return null;
  return shared(BRANCH_PRS_KEY)?.[`${p.cwd}|${p.branch}`] ?? null;
}

export default class Pane extends View {
  init() { this.hovered = false; this.copied = false; this.copiedBranch = false; }

  me() {
    return panes().find((p) => p.pane === props()?.pane);
  }

  button(t, id, icon, command, args) {
    return div()
      .id(id)
      .p(3)
      .rounded(4)
      .text_color(t.dim)
      .hover((s) => s.bg(t.hover).text_color(t.foreground))
      .on_click((_e, cx) => {
        cx.stop_propagation();
        run(command, args);
      })
      .child(svg(`mods/sab-pane/${icon}.svg`).size(14));
  }

  // herdr-toolkit: the ports button; with ports, the numbers beside the plug.
  portsButton(t, p, ports) {
    const text = ports?.length ? (ports.length === 1 ? `:${ports[0]}` : ports.length === 2 ? `:${ports[0]} :${ports[1]}` : `:${ports[0]} +${ports.length - 1}`) : null;
    return h_flex().id(`ph-p-${p.pane}`).flex_none().h(20).px(4).gap(4).items_center().rounded(4)
      .text_color(text ? t.muted : t.dim).text_size(11.5)
      .hover((s) => s.bg(t.hover).text_color(t.foreground))
      .tooltip(text ? `Listening from this folder: ${ports.map((n) => `:${n}`).join(" ")}` : "Ports")
      .on_click((_e, cx) => {
        cx.stop_propagation();
        openOverlay({ mod: "sab-panel", kind: "popup", width: 360, height: 400,
          props: { panel: "ports", popup: true, cwd: p.cwd, on: machineOf(p) } });
      })
      .child(svg("mods/sab-panel/icons/plug.svg").size(13))
      .when(Boolean(text), (el) => el.child(text));
  }

  // herdr-toolkit: git branch chip; click copies the branch name.
  branchButton(t, p) {
    const done = this.copiedBranch;
    return h_flex().id(`ph-br-${p.pane}`).flex_none().h(20).px(4).gap(4).items_center().rounded(4)
      .text_color(done ? t.ansi2 : t.muted).text_size(11.5)
      .hover((s) => s.bg(t.hover).text_color(done ? t.ansi2 : t.foreground))
      .tooltip(`Copy branch: ${p.branch}`)
      .on_click((_e, cx) => {
        cx.stop_propagation();
        cx.write_to_clipboard(p.branch);
        this.copiedBranch = true;
        cx.notify();
        cx.spawn(async (cx) => {
          await cx.sleep(1500);
          this.copiedBranch = false;
          cx.notify();
        });
      })
      .child(svg(`mods/sab-panel/icons/${done ? "check" : "branch"}.svg`).size(12).flex_none())
      .child(div().max_w(160).truncate().child(p.branch));
  }

  // herdr-toolkit: open PR chip beside the branch; click opens the PR in the browser.
  prButton(t, p, pr) {
    const tip = [`#${pr.number}${pr.isDraft ? " (draft)" : ""}${pr.title ? ` · ${pr.title}` : ""}`, "Click to open PR in browser"].join("\n");
    return h_flex().id(`ph-pr-${p.pane}`).flex_none().h(20).px(5).gap(3).items_center().rounded(4)
      .text_color(pr.isDraft ? t.muted : t.accent).text_size(11.5).font_medium()
      .hover((s) => s.bg(t.hover).text_color(t.foreground))
      .tooltip(tip)
      .on_click((_e, cx) => {
        cx.stop_propagation();
        exec("open", [pr.url]).catch(() => exec("xdg-open", [pr.url])).catch(() => {});
      })
      .child(svg("mods/sab-panel/icons/pull-request.svg").size(12).flex_none())
      .child(`#${pr.number}`);
  }

  // herdr-toolkit: 1-click copy of this pane's active AI session reference.
  copySessionButton(t, p, active) {
    const ref = sessionRef(active);
    const done = this.copied;
    return h_flex().id(`ph-sc-${p.pane}`).flex_none().h(20).px(4).gap(4).items_center().rounded(4)
      .text_color(done ? t.ansi2 : t.muted).text_size(11)
      .hover((s) => s.bg(t.hover).text_color(done ? t.ansi2 : t.foreground))
      .tooltip(`Copy ${agentLabel(active.agent)} session reference:\n${ref}`)
      .on_click((_e, cx) => {
        cx.stop_propagation();
        cx.write_to_clipboard(ref);
        this.copied = true;
        cx.notify();
        cx.spawn(async (cx) => {
          await cx.sleep(1500);
          this.copied = false;
          cx.notify();
        });
      })
      .child(svg(`mods/sab-panel/icons/${done ? "check" : "copy"}.svg`).size(12))
      .child(shortId(active.id));
  }

  // herdr-toolkit: opens the previous sessions & summaries popup for this pane.
  sessionsButton(t, p, active) {
    return h_flex().id(`ph-sl-${p.pane}`).flex_none().h(20).px(4).gap(4).items_center().rounded(4)
      .text_color(t.dim).text_size(11.5)
      .hover((s) => s.bg(t.hover).text_color(t.foreground))
      .tooltip("AI sessions & summaries")
      .on_click((_e, cx) => {
        cx.stop_propagation();
        openOverlay({ mod: "sab-panel", kind: "popup", width: 430, height: 480,
          props: { panel: "sessions", popup: true, cwd: p.cwd, on: machineOf(p), terminal: p.terminal, active } });
      })
      .child(svg("mods/sab-panel/icons/agent.svg").size(13));
  }

  render(cx) {
    const t = theme();
    const p = this.me();
    if (!p) return div();
    const name = p.name || ((p.program?.agent || p.program?.shell) && p.program.name) || p.title || p.program?.name || "shell";
    const pic = icon(p.program, 14, t.dim);
    const st = p.status;
    const pane = p.pane;
    const bottom = paneFrame(layout())?.header?.position === "bottom";
    const portsOn = Boolean(p.terminal) && cfg().ports?.enabled, ports = portsOn ? panePorts(p) : null;
    const sessionsOn = Boolean(p.terminal) && !machineOf(p) && cfg().sessions?.enabled;
    const activeSession = sessionsOn ? paneSession(p) : null;
    const branchOn = Boolean(p.terminal) && Boolean(p.branch) && cfg().pane?.branch !== false;
    const openPr = branchOn && cfg().pane?.pr !== false ? panePr(p) : null;
    return h_flex()
      .id(`pane-head-${pane}`)
      .size_full()
      .px(10)
      .gap(8)
      .items_center()
      .bg(t.background)
      .when(bottom, el => el.border_t(1))
      .when(!bottom, el => el.border_b(1))
      .border_color(t.border)
      .text_size(12)
      .on_hover((hovered, cx) => { this.hovered = hovered; cx.notify(); })
      .on_click(() => run("pane.focus", { pane }))
      .when(Boolean(pic), (el) => el.child(pic))
      .child(div().flex_none().truncate().max_w(260).font_medium().text_color(t.foreground).child(name))
      .child(div().flex_1().truncate().text_color(t.dim).child(folder(p.cwd)))
      .when(st === "working", el => el.child(svg("mods/workspace-chrome/spinner.svg").size(12).flex_none().text_color(t.working).spin(900)))
      .when(st === "blocked", el => el.child(div().flex_none().px(6).h(18).flex().items_center().rounded(5).bg(t.blocked + "26").text_size(10.5).font_semibold().text_color(t.blocked).child("Needs you")))
      .when(st === "done", el => el.child(div().size(7).flex_none().rounded(4).bg(t.done)))
      .when(branchOn, el => el.child(this.branchButton(t, p)))
      .when(Boolean(openPr), el => el.child(this.prButton(t, p, openPr)))
      .when(sessionsOn && Boolean(activeSession), el => el.child(this.copySessionButton(t, p, activeSession)))
      .when(sessionsOn && (this.hovered || Boolean(activeSession)), el => el.child(this.sessionsButton(t, p, activeSession)))
      .when(portsOn && (this.hovered || Boolean(ports?.length)), el => el.child(this.portsButton(t, p, ports)))
      .when(this.hovered, el => el
        .child(this.button(t, `ph-r-${pane}`, "split-right", "pane.split", { direction: "right", pane }))
        .child(this.button(t, `ph-d-${pane}`, "split-down", "pane.split", { direction: "down", pane }))
        .child(this.button(t, `ph-z-${pane}`, p.zoomed ? "unzoom" : "zoom", "pane.zoom", { pane }))
        .child(this.button(t, `ph-x-${pane}`, "close", "pane.close", { pane })));
  }
}
