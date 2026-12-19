// herdr-toolkit: AI sessions popup (current session + previous sessions with summaries).
//
// Opened from a pane's header (sab-pane) with props:
//   { panel: "sessions", popup: true, cwd, on, terminal, active }
// Shows the pane's active session at the top (when running an AI), then previous
// sessions from this folder, and an expandable "Other folders" section. Each row
// shows its cached LLM summary (or instant local preview until summarized) and
// lets you copy the full reference snippet, copy the raw session ID, or trigger
// summarization on demand.
import { div, svg } from "gpui-kit";
import { v_flex, h_flex, Scrollbar } from "gpui-base";
import { theme, home, notify, settings, shared, setShared, terminals } from "herdr";
import { location, ICON } from "./lib.js";
import { belongs } from "./portscan.js";
import {
  SESSIONS_KEY,
  agentBadge,
  agentLabel,
  shortId,
  shortPath,
  sessionRef,
  ageText,
  resolveActiveSessions,
  readAllSessions,
  loadSummaries,
  summarizeSession,
  statFile,
  needsSummary,
} from "./sessiondata.js";

// The popup's size; sab-pane opens it with the same numbers.
export const SESSIONS_POPUP = { width: 430, height: 480 };
// Fixed heights so the scrolling list gets an exact height (popups ignore flex_1/max_h).
const SIZE = { header: 30, row: 46, label: 22, note: 26, pad: 4 };

export class Sessions {
  init(cx, p = {}) {
    const here = p.popup ? { cwd: p.cwd ?? null, on: p.on ?? null } : location();
    this.cwd = here.cwd;
    this.on = here.on;
    this.terminal = p.terminal ?? null;
    this.active = p.active ?? (this.terminal ? shared(SESSIONS_KEY)?.active?.[this.terminal] ?? null : null);
    this.rows = [];
    this.summaries = shared(SESSIONS_KEY)?.summaries ?? {};
    this.loaded = false;
    this.error = null;
    this.more = false;
    this.hot = null;
    this.copied = null; // { key, at }
    this.busy = new Set(); // session IDs currently summarizing
    this.refresh(cx);
    cx.timer.every(1000, (cx) => {
      if (this.copied && Date.now() - this.copied.at > 1500) { this.copied = null; cx.notify(); }
    });
  }

  refresh(cx) {
    if (this.loading) return;
    this.loading = true;
    cx.spawn(async (cx) => {
      try {
        const [rows, summaries, activeMap] = await Promise.all([
          readAllSessions({ limit: 80 }),
          loadSummaries(),
          this.terminal ? resolveActiveSessions(terminals()) : Promise.resolve(null),
        ]);
        this.rows = rows;
        this.summaries = summaries;
        if (this.terminal && activeMap?.[this.terminal]) this.active = activeMap[this.terminal];
        this.error = null;
        this.loaded = true;
      } catch (e) {
        this.error = String(e?.message ?? e);
      } finally {
        this.loading = false;
        cx.notify();
      }
    });
  }

  copy(key, text, cx) {
    if (!text) return;
    cx.write_to_clipboard(text);
    this.copied = { key, at: Date.now() };
    cx.notify();
  }

  summarizeOne(session, cx) {
    if (!session?.id || this.busy.has(session.id)) return;
    this.busy.add(session.id);
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        const entry = await summarizeSession(session);
        if (entry) {
          this.summaries = { ...this.summaries, [session.id]: entry };
          const cur = shared(SESSIONS_KEY);
          if (cur) setShared(SESSIONS_KEY, { ...cur, summaries: { ...(cur.summaries ?? {}), [session.id]: entry } });
        } else {
          notify({ title: "Nothing to summarize", body: `Session ${shortId(session.id)} has no readable transcript yet.` });
        }
      } catch (e) {
        notify({ title: "Could not summarize session", body: String(e?.message ?? e), level: "error" });
      } finally {
        this.busy.delete(session.id);
        cx.notify();
      }
    });
  }

  summarizeMissing(list, cx) {
    if (this.batchBusy) return;
    this.batchBusy = true;
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        let count = 0;
        for (const s of list) {
          if (count >= 3) break;
          if (this.busy.has(s.id)) continue;
          const st = await statFile(s.transcript);
          if (!needsSummary(this.summaries[s.id], st)) continue;
          this.busy.add(s.id);
          cx.notify();
          try {
            const entry = await summarizeSession(s);
            if (entry) {
              this.summaries = { ...this.summaries, [s.id]: entry };
              const cur = shared(SESSIONS_KEY);
              if (cur) setShared(SESSIONS_KEY, { ...cur, summaries: { ...(cur.summaries ?? {}), [s.id]: entry } });
              count++;
            }
          } catch (e) {
            notify({ title: "Summarization failed", body: String(e?.message ?? e), level: "error" });
            break;
          } finally {
            this.busy.delete(s.id);
            cx.notify();
          }
        }
        if (count === 0) notify({ title: "All caught up", body: "Recent sessions in this folder already have up-to-date summaries." });
      } finally {
        this.batchBusy = false;
        cx.notify();
      }
    });
  }

  split() {
    const homeDir = this.on ? null : home();
    const activeId = this.active?.id ?? null;
    // Enrich active session with any DB metadata we found.
    const activeRow = activeId
      ? (this.rows.find((r) => r.id === activeId) ?? {
          id: activeId,
          agent: this.active.agent,
          title: this.active.title || shortId(activeId),
          preview: "",
          cwd: this.active.cwd || this.cwd,
          updatedAt: Date.now(),
          transcript: this.active.transcript || null,
        })
      : null;

    const mine = [], others = [];
    for (const r of this.rows) {
      if (r.id === activeId) continue;
      if (belongs(r.cwd, this.cwd, homeDir)) mine.push(r);
      else others.push(r);
    }
    return { activeRow, mine, others };
  }

  badgeColor(agent, t) {
    if (agent === "antigravity") return t.accent;
    if (agent === "claude") return t.ansi3 ?? t.accent;
    if (agent === "codex") return t.ansi2 ?? t.accent;
    return t.muted;
  }

  row(s, t, { showFolder = false, isCurrent = false } = {}) {
    const id = s.id;
    const hot = this.hot === id;
    const sum = this.summaries[id];
    const isBusy = this.busy.has(id);
    const ref = sessionRef(s);
    const summaryLine = isBusy
      ? "Summarizing…"
      : sum?.text || s.preview || (showFolder && s.cwd ? shortPath(s.cwd) : "No summary yet");
    const subColor = isBusy ? t.accent : sum?.text ? t.muted : t.dim;
    const bc = this.badgeColor(s.agent, t);

    const iconBtn = (key, iconName, tip, action, enabled = true) => {
      const done = this.copied?.key === `${key}:${id}`;
      return div().id(`sess-${key}-${id}`).size(20).flex().items_center().justify_center()
        .rounded(4).flex_none().text_color(done ? t.ansi2 : enabled ? t.muted : t.dim).tooltip(tip)
        .when(enabled, (el) => el.cursor_pointer().hover((st) => st.bg(t.hover).text_color(t.foreground))
          .on_click((_e, cx) => { cx.stop_propagation(); action(cx); }))
        .child(svg(`${ICON}${done ? "check" : iconName}.svg`).size(12));
    };

    const right = hot || isCurrent
      ? h_flex().flex_none().gap(1)
          .child(iconBtn("ref", "copy", `Copy reference:\n${ref}`, (cx) => this.copy(`ref:${id}`, ref, cx)))
          .child(iconBtn("id", "tag", `Copy raw ID: ${id}`, (cx) => this.copy(`id:${id}`, id, cx)))
          .child(iconBtn("sum", "refresh", sum?.text ? "Re-summarize session" : "Summarize session", (cx) => this.summarizeOne(s, cx), !isBusy))
      : div().flex_none().text_size(10.5).text_color(t.dim).child(ageText(s.updatedAt));

    const tip = [
      `${agentLabel(s.agent)} · ${id}`,
      s.title && s.title !== shortId(id) ? s.title : null,
      sum?.text ? `Summary: ${sum.text}` : s.preview ? `Preview: ${s.preview}` : null,
      s.cwd ? `Folder: ${shortPath(s.cwd)}` : null,
      s.transcript ? `Transcript: ${shortPath(s.transcript)}` : null,
      s.updatedAt ? `Updated ${ageText(s.updatedAt)}` : null,
      "Click row to copy reference",
    ].filter(Boolean).join("\n");

    return v_flex().id(`sess-${id}`).h(SIZE.row).flex_none().px(6).py(4).gap(2).justify_center().rounded(5)
      .cursor_pointer()
      .when(hot, (el) => el.bg(t.hover))
      .when(isCurrent && !hot, (el) => el.bg(t.raised))
      .on_hover((h, cx) => { if (h) this.hot = id; else if (this.hot === id) this.hot = null; cx.notify(); })
      .on_click((_e, cx) => { cx.stop_propagation(); this.copy(`ref:${id}`, ref, cx); })
      .tooltip(tip)
      .child(h_flex().w_full().gap(6).items_center()
        .child(div().flex_none().px(4).h(15).flex().items_center().rounded(3).bg(bc + "22")
          .text_size(9.5).font_semibold().text_color(bc).child(agentBadge(s.agent)))
        .child(div().flex_none().font_family(settings().font_family ?? "JetBrains Mono").text_size(10.5).text_color(t.dim).child(shortId(id)))
        .child(div().flex_1().min_w(0).truncate().text_size(12).font_medium().text_color(t.foreground).child(s.title || shortId(id)))
        .child(right))
      .child(h_flex().w_full().gap(6).items_center()
        .child(div().flex_1().min_w(0).truncate().text_size(11).text_color(subColor).child(summaryLine))
        .when(showFolder && Boolean(s.cwd) && Boolean(sum?.text || s.preview), (el) =>
          el.child(div().flex_none().max_w(120).truncate().text_size(10).text_color(t.dim).child(shortPath(s.cwd)))));
  }

  render(cx) {
    const t = theme();
    const { activeRow, mine, others } = this.split();
    const folderSessions = activeRow ? [activeRow, ...mine] : mine;
    const note = (text) => div().h(SIZE.note).flex_none().flex().items_center().px(6).text_size(11.5).text_color(t.dim).child(text);
    const label = (text) => div().h(SIZE.label).flex_none().flex().items_center().px(6).text_size(10).font_semibold().text_color(t.dim).child(text.toUpperCase());

    const header = h_flex().h(SIZE.header).flex_none().px(10).gap(6).items_center().border_b(1).border_color(t.border).text_size(12)
      .child(svg(`${ICON}agent.svg`).size(12).flex_none().text_color(t.muted))
      .child(div().flex_none().font_semibold().child("Sessions"))
      .child(div().flex_1().min_w(0).truncate().text_size(11).text_color(t.dim).child(`${shortPath(this.cwd)}${this.on ? ` on ${this.on}` : ""}`))
      .when(folderSessions.length > 0 && !this.on, (el) =>
        el.child(div().id("sess-summarize-all").h(20).px(6).flex().items_center().flex_none().rounded(4)
          .text_size(10.5).text_color(this.batchBusy ? t.accent : t.muted)
          .tooltip("Summarize up to 3 unsummarized sessions in this folder")
          .when(!this.batchBusy, (b) => b.cursor_pointer().hover((s) => s.bg(t.hover).text_color(t.foreground))
            .on_click((_e, cx) => this.summarizeMissing(folderSessions, cx)))
          .child(this.batchBusy ? "Summarizing…" : "Summarize")))
      .child(div().id("sess-refresh").size(20).flex().items_center().justify_center().flex_none().rounded(4).cursor_pointer()
        .text_color(t.muted).tooltip("Refresh sessions").hover((s) => s.bg(t.hover).text_color(t.foreground))
        .on_click((_e, cx) => this.refresh(cx))
        .child(svg(`${ICON}refresh.svg`).size(12)));

    let body, height;
    if (this.on) {
      body = [note(`Local sessions only (pane is on ${this.on})`)];
      height = SIZE.note;
    } else if (this.error || !this.loaded) {
      body = [note(this.error ?? "Reading sessions…")];
      height = SIZE.note;
    } else {
      body = [];
      height = 0;
      if (activeRow) {
        body.push(label("Current pane"), this.row(activeRow, t, { isCurrent: true }));
        height += SIZE.label + SIZE.row;
      }
      body.push(label(`This folder${mine.length ? ` · ${mine.length}` : ""}`));
      height += SIZE.label;
      if (mine.length) {
        for (const r of mine) body.push(this.row(r, t));
        height += mine.length * SIZE.row;
      } else {
        body.push(note(activeRow ? "No earlier sessions in this folder" : "No sessions found for this folder"));
        height += SIZE.note;
      }
      if (others.length) {
        body.push(h_flex().id("sess-more").h(SIZE.label).flex_none().px(6).gap(4).items_center().rounded(5).cursor_pointer()
          .text_size(10).font_semibold().text_color(t.dim).hover((s) => s.bg(t.hover).text_color(t.foreground))
          .on_click((_e, cx) => { this.more = !this.more; cx.notify(); })
          .child(svg(`${ICON}chevron-${this.more ? "down" : "right"}.svg`).size(10))
          .child(`OTHER FOLDERS · ${others.length}`));
        height += SIZE.label;
        if (this.more) {
          for (const r of others) body.push(this.row(r, t, { showFolder: true }));
          height += others.length * SIZE.row;
        }
      }
    }

    const h = Math.min(height + 2 * SIZE.pad, SESSIONS_POPUP.height - SIZE.header - 8);
    return v_flex().id("sessions").w(SESSIONS_POPUP.width - 2).overflow_hidden().bg(t.background).text_color(t.foreground)
      .child(header)
      .child(div().relative().w_full().h(h).flex_none()
        .child(v_flex().id("sessions-list").size_full().px(4).py(SIZE.pad).overflow_y_scroll().children(body))
        .child(Scrollbar.vertical("sessions-list").absolute().inset_0()));
  }
}
