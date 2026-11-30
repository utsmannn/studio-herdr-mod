import { View, div, svg, image } from "gpui-kit";
import { h_flex, v_flex, VirtualListScrollHandle, v_virtual_list, Scrollbar, InputState, Input } from "gpui-base";
import { theme, settings, agents, panes, focused, shared, setShared, watchFolder, pickFiles, run, nextCommand, checking, layout, machines, window as appWindow } from "herdr";
import { cleanLine, plainOf, parseAnsi, levelOf, markLevel, markMatches, rowsOf, chunkRuns } from "./lines.js";
import { dir, readRegistry, tick, remoteTick, stopRun, addFile, removeEntry } from "./registry.js";

// Tail tool window: log files shown live as they grow. Agents register a file
// with `studio-tail add <file>` or run a command with `studio-tail run -- <cmd>`
// (bin/studio-tail); the person can add one with +. One log shows at a time,
// read from where it left off; the others are watched for size only.
// It follows focus: switching agent or space shows that agent's logs, and when
// it has none the drawer goes back to the panel shown before (Agents or Code
// Editor), coming back to Tail for the next agent that has some.
// Other machines' logs (agents there run studio-tail too) are asked for through
// herdr-core: their ids and agents carry a `machine/` prefix, as Herdr's do.
let D = {};
function palette() {
  const t = theme();
  return {
    bg: t.background, chrome: t.chrome, canvas: t.canvas, hover: t.hover, line: t.border, border: t.border, sel: t.selected,
    fg: t.foreground, muted: t.muted, accent: t.accent, ink: t.accent_foreground,
    red: t.ansi1, green: t.ansi2, yellow: t.ansi3, blue: t.ansi4, pink: t.ansi5, cyan: t.ansi6, orange: t.blocked,
    working: t.working, blocked: t.blocked, done: t.done, idle: t.idle,
    ansi: Array.from({ length: 16 }, (_, i) => t[`ansi${i}`] ?? t.foreground),
  };
}
const alpha = (color, a) => `${String(color ?? "#000000").slice(0, 7)}${a}`;
const icon = (name) => `mods/studio-rail/icons/${name}.svg`;

const MAX_LINES = 10000, CAP = 512 * 1024, LIVE_MS = 4000, BUSY_MS = 10000, MAX_PARTIAL = 65536;
const BUSY_FRAMES = ["", "•", "• •", "• • •"]; // the dots under the last line while it's still going

const fmtSize = (n) => (n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1048576).toFixed(1)} MB`);
const pad = (n) => String(n).padStart(2, "0");
const clock = (ms) => { const d = new Date(ms); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; };
function ago(ms) {
  const s = Math.max(0, Math.round((Date.now() - ms) / 1000));
  return s < 5 ? "just now" : s < 60 ? `${s}s ago` : s < 3600 ? `${Math.floor(s / 60)}m ago` : `${Math.floor(s / 3600)}h ago`;
}

function newBuffer() {
  return { offset: -1, lines: [], partial: "", dropped: 0, skipped: 0, version: 0, missing: false };
}

function lineOf(raw) {
  const text = cleanLine(raw), plain = plainOf(text);
  return { raw: text, plain, level: levelOf(plain) };
}

const note = (text) => ({ raw: text, plain: text, level: null, note: true });

export default class StudioTail extends View {
  init(_props, cx) {
    this.entries = []; this.exits = {}; this.showSeen = 0;
    this.localReg = { entries: [], exits: {} };
    this.remote = new Map();   // machine -> { entries, exits, key }, from its last answer
    this.rbusy = new Set(); this.rwait = new Map();
    this.bufs = new Map(); this.sizes = new Map(); this.alive = new Map();
    this.liveKey = "";
    try { this.sel = localStorage.getItem("sel"); } catch { this.sel = null; }
    try { this.wrap = localStorage.getItem("wrap") === "1"; } catch { this.wrap = false; }
    try { this.showSeen = Number(localStorage.getItem("showSeen") ?? 0); } catch { this.showSeen = 0; }
    try { this.all = localStorage.getItem("all") === "1"; } catch { this.all = false; }
    this.prevPanel = null; this.autoLeftTo = null;
    this.follow = true; this.newBelow = 0; this.filter = "";
    this.vscroll = VirtualListScrollHandle.new();
    this.lastY = 0;
    this.filterInput = InputState.new({ placeholder: "Filter lines" });
    this.filterInput.on("change", (_e, cx) => { this.filter = this.filterInput.value().trim(); cx.notify(); });
    if (checking()) return;
    // Only later focus changes move the panel: the first tick records where focus is.
    this.ctxKey = undefined;
    cx.spawn(async (cx) => { await this.reload(cx); });
    // The registry folder: logs added, removed, finished.
    cx.spawn(async (cx) => {
      for (;;) {
        await watchFolder(dir());
        await this.reload(cx);
      }
    });
    cx.timer.every(400, (cx) => this.onTick(cx));
    cx.spawn(async (cx) => {
      for (;;) {
        const c = await nextCommand();
        if (c === "follow") this.setFollow(!this.follow);
        else if (c === "wrap") this.toggleWrap();
        else if (c === "clear") this.clear();
        else if (c === "next" || c === "prev") this.step(c === "next" ? 1 : -1);
        cx.notify();
      }
    });
  }

  async reload(cx) {
    const reg = await readRegistry();
    if (!reg.ok) return;
    this.localReg = { entries: reg.entries, exits: reg.exits };
    this.combine();
    // `studio-tail add/run/show` asked to show this one (the helper opened the panel).
    if (reg.show && reg.show.at > this.showSeen && this.entries.some((e) => e.id === reg.show.id)) {
      this.showSeen = reg.show.at;
      try { localStorage.setItem("showSeen", String(reg.show.at)); } catch {}
      this.select(reg.show.id);
    }
    cx.notify();
  }

  // This machine's logs and the other machines', oldest first.
  combine() {
    const entries = [...this.localReg.entries], exits = { ...this.localReg.exits };
    for (const st of this.remote.values()) { entries.push(...st.entries); Object.assign(exits, st.exits); }
    entries.sort((a, b) => (a.at ?? 0) - (b.at ?? 0));
    this.entries = entries; this.exits = exits;
    const ids = new Set(entries.map((e) => e.id));
    for (const id of [...this.bufs.keys()]) if (!ids.has(id)) this.bufs.delete(id);
    // The selected log may be on a machine that hasn't answered yet.
    const selOn = this.sel?.includes("/") ? this.sel.split("/")[0] : null;
    const waiting = selOn && !this.remote.has(selOn) && machines().some((m) => m.name === selOn);
    if (!this.current() && entries.length && !waiting) this.select(this.pick(this.scoped()) ?? entries[entries.length - 1].id);
  }

  // ── following focus ──

  // The focused terminal and the terminals beside it in its tab.
  context() {
    const f = focused();
    if (!f) return null;
    const onScreen = panes().filter((p) => p.tab === f.tab && p.terminal).map((p) => p.terminal);
    return { terminal: f.terminal ?? null, tab: f.tab, space: f.space, onScreen };
  }

  contextKey(ctx) { return ctx ? `${ctx.terminal}|${ctx.tab}` : ""; }

  // Logs started from the focused terminal, else from the others on screen in its tab.
  scoped(ctx = this.context()) {
    if (!ctx) return [];
    const mine = this.entries.filter((e) => e.agent && e.agent === ctx.terminal);
    if (mine.length) return mine;
    const near = new Set(ctx.onScreen);
    return this.entries.filter((e) => e.agent && near.has(e.agent));
  }

  // The log to show among these: one being written or running, else the newest.
  pick(list) {
    if (!list.length) return null;
    const busy = [...list].reverse().find((e) => this.isLive(e) || (e.pid && !this.exits[e.id] && this.alive.get(e.id) !== false));
    return (busy ?? list[list.length - 1]).id;
  }

  // The chips: the focused agent's logs (every log in All mode or when it has
  // none), plus the selected one.
  listed() {
    const scoped = this.all ? [] : this.scoped();
    const list = scoped.length ? scoped : this.entries;
    const cur = this.current();
    return cur && !list.includes(cur) ? [...list, cur] : list;
  }

  drawer() {
    const find = (n) => (n?.id === "right-drawer" ? n : (n?.children ?? []).reduce((f, c) => f ?? find(c), null));
    return find(layout());
  }

  followFocus(cx) {
    const d = this.drawer();
    if (!d) return;
    const active = d.hidden ? null : d.active;
    if (active && active !== "tail-tw") {
      // The person picked another panel than the one we went back to: stay out of their way.
      if (this.autoLeftTo && active !== this.autoLeftTo) this.autoLeftTo = null;
      this.prevPanel = active;
    } else this.autoLeftTo = null;
    const ctx = this.context(), key = this.contextKey(ctx);
    if (this.ctxKey === undefined) { this.ctxKey = key; return; }
    if (key === this.ctxKey) return;
    this.ctxKey = key;
    if (this.all || !ctx) return;
    const scoped = this.scoped(ctx);
    if (scoped.length) {
      if (!scoped.some((e) => e.id === this.sel)) this.select(this.pick(scoped));
      if (this.autoLeftTo && active === this.autoLeftTo) {
        run("layout.select", { stack: "right-drawer", child: "tail-tw" });
        this.autoLeftTo = null;
      }
      cx.notify();
    } else if (active === "tail-tw") {
      const back = this.prevPanel ?? "agents-tw";
      run("layout.select", { stack: "right-drawer", child: back });
      this.autoLeftTo = back;
    }
  }

  toggleAll() {
    this.all = !this.all;
    try { localStorage.setItem("all", this.all ? "1" : "0"); } catch {}
    if (!this.all) {
      const scoped = this.scoped();
      if (scoped.length && !scoped.some((e) => e.id === this.sel)) this.select(this.pick(scoped));
    }
  }

  // Who the chips belong to, for the label before them.
  scopeLabel() {
    if (this.all) return { text: "All logs", tip: "Every log (not following focus)" };
    const ctx = this.context();
    const a = ctx?.terminal ? agents().find((x) => x.address === ctx.terminal) : null;
    const p = ctx?.terminal ? panes().find((x) => x.terminal === ctx.terminal) : null;
    const who = a ? a.pane_name || a.program?.name || a.app || ctx.terminal : p ? p.name || p.program?.name || ctx.terminal : "this tab";
    const scoped = this.scoped(ctx);
    if (!scoped.length) return { text: `None from ${who}`, tip: `${who} hasn't shown a log; showing every log`, none: true };
    return { text: who, tip: `Logs from ${who}${scoped.some((e) => e.agent !== ctx?.terminal) ? " and the panes beside it" : ""}`, program: a?.program ?? p?.program };
  }

  current() { return this.entries.find((e) => e.id === this.sel) ?? null; }

  buf(id) {
    let b = this.bufs.get(id);
    if (!b) { b = newBuffer(); this.bufs.set(id, b); }
    return b;
  }

  select(id) {
    if (this.sel === id) return;
    this.sel = id;
    try { localStorage.setItem("sel", id ?? ""); } catch {}
    this.follow = true; this.newBelow = 0; this.layoutKey = null; this.lastY = 0;
  }

  step(dir) {
    const list = this.listed();
    if (!list.length) return;
    const i = list.findIndex((e) => e.id === this.sel);
    this.select(list[(i + dir + list.length) % list.length].id);
  }

  setFollow(on) {
    this.follow = on;
    if (on) { this.newBelow = 0; this.vscroll.scroll_to_bottom(); }
  }

  toggleWrap() {
    this.wrap = !this.wrap;
    try { localStorage.setItem("wrap", this.wrap ? "1" : "0"); } catch {}
    this.layoutKey = null;
  }

  // Clears what is shown; new output keeps coming.
  clear() {
    const cur = this.current();
    if (!cur) return;
    const b = this.buf(cur.id);
    b.dropped += b.lines.length; b.lines = []; b.partial = ""; b.version++;
    this.newBelow = 0;
  }

  // Shown in the right drawer (the tick only reads files then).
  isShown() {
    const drawer = this.drawer();
    return Boolean(drawer && !drawer.hidden && drawer.active === "tail-tw");
  }

  onTick(cx) {
    this.followFocus(cx);
    const shown = this.isShown() && appWindow()?.visible !== false;
    // Scrolled up by the person: stop following; back at the end: follow again.
    if (shown && this.current()) {
      const y = this.vscroll.offset().y, view = this.vscroll.viewport_size().height, content = this.vscroll.content_size().height;
      const atEnd = y + view >= content - 2;
      if (this.follow && y < this.lastY - 2 && !atEnd) { this.follow = false; cx.notify(); }
      else if (!this.follow && atEnd && content > 0) { this.follow = true; this.newBelow = 0; cx.notify(); }
      this.lastY = y;
    }
    this.n = (this.n ?? 0) + 1;
    if (!this.polling && (shown || this.n % 6 === 0)) cx.spawn(async (cx) => this.poll(shown, cx));
    // Other machines: often for the shown log's, less for the rest, rarely while hidden.
    const names = machines().filter((m) => m.name && m.layout === "ready").map((m) => m.name);
    const curOn = this.current()?.on ?? null;
    for (const on of names) {
      const every = shown && curOn === on ? 2 : shown ? 5 : 15;
      if (this.rbusy.has(on) || (this.rwait.get(on) ?? 0) > this.n || this.n % every !== 0) continue;
      cx.spawn(async (cx) => this.pollRemote(on, shown, cx));
    }
    // A machine removed from Herdr: its logs go too.
    const known = new Set(machines().map((m) => m.name));
    if ([...this.remote.keys()].some((on) => !known.has(on))) {
      for (const on of [...this.remote.keys()]) if (!known.has(on)) this.remote.delete(on);
      this.combine();
      cx.notify();
    }
  }

  // Sizes and whether each run lives, from the answers to these entries' probes.
  probes(entries, exits) {
    const out = [];
    for (const e of entries) {
      out.push(e.path);
      if (e.pid && !exits[e.id]) out.push(`pid:${e.pid}`);
    }
    return out;
  }

  applySizes(entries, exits, answers) {
    let changed = false, i = 0;
    const now = Date.now();
    for (const e of entries) {
      const size = Number(answers[i++] ?? -1), s = this.sizes.get(e.id);
      if (!s || s.size !== size) {
        this.sizes.set(e.id, { size, grewAt: s && size > s.size ? now : s?.grewAt ?? 0 });
        changed = true;
      }
      if (e.pid && !exits[e.id]) {
        const alive = answers[i++] === "1";
        if (this.alive.get(e.id) !== alive) { this.alive.set(e.id, alive); changed = true; }
      }
    }
    return changed;
  }

  settle(changed, cx) {
    // Dots stop pulsing a few seconds after a log goes quiet.
    const entries = this.entries;
    const liveKey = `${entries.filter((e) => this.isLive(e)).map((e) => e.id).join(",")}|${entries.filter((e) => this.isBusy(e)).map((e) => e.id).join(",")}`;
    if (liveKey !== this.liveKey) { this.liveKey = liveKey; changed = true; }
    this.publish();
    if (changed) cx.notify();
  }

  async poll(shown, cx) {
    this.polling = true;
    const { entries, exits } = this.localReg;
    const cur = shown ? this.current() : null, mine = cur && !cur.on ? cur : null;
    const b = mine ? this.buf(mine.id) : null;
    const r = await tick(this.probes(entries, exits), mine?.path ?? null, b?.offset ?? -1, CAP);
    this.polling = false;
    if (!r) return;
    let changed = this.applySizes(entries, exits, r.answers);
    if (mine && b && this.sel === mine.id && r.chunk) changed = this.ingest(b, r.chunk) || changed;
    this.settle(changed, cx);
  }

  // Another machine: its list, sizes and the shown log's new bytes in one request.
  async pollRemote(on, shown, cx) {
    this.rbusy.add(on);
    const st = this.remote.get(on) ?? { entries: [], exits: {}, key: "" };
    const cur = shown ? this.current() : null, mine = cur?.on === on ? cur : null;
    const b = mine ? this.buf(mine.id) : null;
    let r = null;
    try { r = await remoteTick(on, this.probes(st.entries, st.exits), mine?.path ?? null, b?.offset ?? -1, CAP); }
    finally { this.rbusy.delete(on); }
    // Unreachable or broken: leave it alone for half a minute.
    if (!r) { this.rwait.set(on, this.n + 75); return; }
    let changed = this.applySizes(st.entries, st.exits, r.answers);
    const key = JSON.stringify([r.entries.map((e) => [e.id, e.at, e.pid ?? 0, e.agent]), r.exits]);
    if (key !== st.key || !this.remote.has(on)) {
      this.remote.set(on, { entries: r.entries, exits: r.exits, key });
      this.combine();
      changed = true;
    }
    // `studio-tail add/run/show` there: its helper opened that machine's window, this one opens here.
    const seenKey = `showSeen:${on}`;
    let seen = 0;
    try { seen = Number(localStorage.getItem(seenKey) ?? 0); } catch {}
    if (r.show && r.show.at > seen && this.entries.some((e) => e.id === r.show.id)) {
      try { localStorage.setItem(seenKey, String(r.show.at)); } catch {}
      if (seen && Math.abs(Date.now() - r.show.at) < 60000) {
        this.select(r.show.id);
        run("layout.select", { stack: "right-drawer", child: "tail-tw" });
        run("layout.show", { id: "right-drawer" });
        changed = true;
      }
    } else if (!seen) {
      // Nothing to show yet: the next show there is new.
      try { localStorage.setItem(seenKey, "1"); } catch {}
    }
    if (mine && b && this.sel === mine.id && r.chunk) changed = this.ingest(b, r.chunk) || changed;
    this.settle(changed, cx);
  }

  ingest(b, chunk) {
    if (chunk.missing) {
      if (b.missing) return false;
      b.missing = true; b.version++;
      return true;
    }
    let changed = b.missing;
    b.missing = false;
    const { size, start, text } = chunk;
    if (b.offset < 0 || start !== b.offset) {
      if (b.offset < 0) {
        b.skipped = start;
      } else if (size < b.offset) {
        // Rewritten from the start (`> file`): show the new content only.
        b.dropped += b.lines.length;
        b.lines = [note("── file truncated, showing it from the start ──")];
      } else {
        b.lines.push(note(`── ${fmtSize(start - b.offset)} skipped ──`));
      }
      b.partial = "";
    }
    let body = text;
    // Started mid-line: drop that first partial line.
    if (start > 0 && (b.offset < 0 || start !== b.offset)) { const nl = body.indexOf("\n"); body = nl < 0 ? "" : body.slice(nl + 1); }
    b.offset = size;
    if (!body && !changed && b.version > 0) return false;
    const before = b.lines.length;
    const parts = (b.partial + body).split("\n");
    let partial = parts.pop() ?? "";
    for (const raw of parts) b.lines.push(lineOf(raw));
    // A progress bar redraws one line with \r: keep the last drawing.
    const cr = partial.lastIndexOf("\r", partial.length - 2);
    if (cr >= 0) partial = partial.slice(cr + 1);
    b.partial = partial.length > MAX_PARTIAL ? partial.slice(-MAX_PARTIAL) : partial;
    if (b.lines.length > MAX_LINES) { const cut = b.lines.length - MAX_LINES; b.lines.splice(0, cut); b.dropped += cut; }
    if (!this.follow) this.newBelow += Math.max(0, b.lines.length - before);
    b.version++;
    return true;
  }

  isLive(e) {
    const s = this.sizes.get(e.id);
    return Boolean(s && s.size >= 0 && Date.now() - s.grewAt < LIVE_MS);
  }

  // Still going: a `run` until it exits, a plain log while it was written in the last few seconds.
  isBusy(e) {
    const s = this.sizes.get(e.id);
    if (s?.size === -1) return false;
    if (e.pid) return !this.exits[e.id] && this.alive.get(e.id) !== false;
    return Boolean(s && s.grewAt && Date.now() - s.grewAt < BUSY_MS);
  }

  status(e) {
    const s = this.sizes.get(e.id), ex = this.exits[e.id], live = this.isLive(e);
    if (s?.size === -1) return { kind: "missing", color: D.red, label: "file missing" };
    if (e.pid) {
      if (ex) return ex.code === 0
        ? { kind: "ok", color: D.done, label: `exited 0 at ${clock(ex.at)}` }
        : { kind: "fail", color: D.red, label: `exited ${ex.code} at ${clock(ex.at)}` };
      if (this.alive.get(e.id) === false) return { kind: "stopped", color: D.muted, label: "stopped" };
      return { kind: "running", color: D.working, label: live ? "running · writing" : "running", pulse: live };
    }
    if (live) return { kind: "live", color: D.working, label: "writing", pulse: true };
    return { kind: "quiet", color: D.muted, label: s && s.grewAt ? `quiet · last write ${ago(s.grewAt)}` : "quiet" };
  }

  // A small summary for the rail's badge, set only when it changes.
  publish() {
    const live = this.entries.filter((e) => this.isLive(e) || (e.pid && !this.exits[e.id] && this.alive.get(e.id) !== false)).length;
    const failed = this.entries.filter((e) => e.pid && this.exits[e.id] && this.exits[e.id].code !== 0).length;
    const next = { live, failed, total: this.entries.length };
    const prev = shared("studio.tail");
    if (!prev || prev.live !== next.live || prev.failed !== next.failed || prev.total !== next.total) setShared("studio.tail", next);
  }

  async addFromPicker(cx) {
    const files = await pickFiles({ prompt: "Tail a file", multiple: false });
    if (!files?.length) return;
    // It belongs to the focused terminal, like a log an agent there showed.
    await addFile(files[0], focused()?.terminal ?? null);
    await this.reload(cx);
    const added = this.entries.find((e) => !e.on && e.path === files[0]) ?? this.entries[this.entries.length - 1];
    if (added) this.select(added.id);
    cx.notify();
  }

  async remove(e, cx) {
    await removeEntry(e);
    if (this.sel === e.id) {
      const rest = this.listed().filter((x) => x.id !== e.id);
      this.select(rest.length ? rest[rest.length - 1].id : null);
    }
    if (!e.on) { await this.reload(cx); return; }
    const st = this.remote.get(e.on);
    if (st) this.remote.set(e.on, { ...st, entries: st.entries.filter((x) => x.id !== e.id), key: "" });
    this.combine();
    cx.notify();
  }

  openInEditor(e) {
    setShared("studio.open", { path: e.path, root: null, on: e.on ?? null, at: Date.now() });
    run("layout.select", { stack: "right-drawer", child: "editor-tw" });
  }

  agentOf(e) {
    return e.agent ? agents().find((a) => a.address === e.agent) ?? null : null;
  }

  // ── view ──

  button(id, name, title, onClick, opts = {}) {
    const on = Boolean(opts.on), off = Boolean(opts.disabled);
    return div().id(id).size(24).flex_none().flex().items_center().justify_center().rounded(5)
      .text_color(off ? alpha(D.muted, "66") : on ? D.accent : D.muted)
      .when(on, (el) => el.bg(alpha(D.accent, "22")))
      .when(!off, (el) => el.cursor_pointer().hover((s) => s.bg(on ? alpha(D.accent, "33") : D.hover).text_color(on ? D.accent : D.fg))
        .on_click((_e, cx) => { onClick(cx); cx.notify(); }))
      .tooltip(title)
      .child(svg(icon(name)).size(14));
  }

  dot(st, size = 7) {
    if (st.kind === "ok") return svg(icon("circle-check")).size(size + 4).flex_none().text_color(st.color);
    if (st.kind === "fail") return svg(icon("circle-x")).size(size + 4).flex_none().text_color(st.color);
    return div().size(size).flex_none().rounded(size)
      .when(st.kind === "missing", (el) => el.border_1().border_color(st.color))
      .when(st.kind !== "missing", (el) => el.bg(st.color))
      .when(Boolean(st.pulse), (el) => el.loop("opacity", { from: 0.25, to: 1, period: 900 }));
  }

  chip(e) {
    const on = e.id === this.sel, st = this.status(e), a = this.agentOf(e), p = a?.program;
    return h_flex().id(`tail-${e.id}`).h(26).pl(8).pr(4).gap(6).flex_none().items_center().rounded(6).cursor_pointer()
      .bg(on ? D.sel : D.chrome).hover((s) => s.bg(on ? D.sel : D.hover))
      .tooltip(`${e.on ? `${e.on}:` : ""}${e.path}\n${st.label}${a ? ` · ${a.pane_name || p?.name || a.app || e.agent}` : e.agent ? ` · ${e.agent}` : ""}`)
      .on_click((_e, cx) => { this.select(e.id); cx.notify(); })
      .child(this.dot(st))
      .when(Boolean(p?.icon), (el) => el.child(p.tint ? svg(p.icon).size(12).flex_none().text_color(p.color ?? D.fg) : image(p.icon).size(12).flex_none()))
      .child(div().max_w(170).truncate().text_size(11.5).text_color(on ? D.fg : D.muted).child(e.name))
      .child(div().id(`tail-x-${e.id}`).size(16).flex_none().flex().items_center().justify_center().rounded(4).text_color(D.muted)
        .hover((s) => s.bg(D.hover).text_color(D.fg)).tooltip("Stop showing (the file stays)")
        .on_click((_e, cx) => { cx.stop_propagation(); cx.spawn(async (cx) => this.remove(e, cx)); })
        .child(svg(icon("x")).size(11)));
  }

  empty() {
    const code = (text) => div().px(8).py(4).rounded(5).bg(D.chrome).border_1().border_color(D.border).text_size(11.5).text_color(D.fg).font_family(settings().font_family ?? "JetBrains Mono").child(text);
    return v_flex().flex_1().items_center().justify_center().gap(10).p(24)
      .child(svg(icon("scroll-text")).size(26).text_color(D.accent))
      .child(div().text_size(13).text_color(D.fg).child("No logs yet"))
      .child(div().max_w(380).text_size(11.5).text_color(D.muted).text_center()
        .child("Agents show a log here while they work in the background:"))
      .child(code("studio-tail add <file>"))
      .child(code("studio-tail run -- <command>"))
      .child(h_flex().id("tail-add-empty").mt(4).h(28).px(12).gap(6).items_center().rounded(6).cursor_pointer()
        .bg(D.accent).text_color(D.ink).text_size(12).hover((s) => s.opacity(0.9))
        .on_click((_e, cx) => cx.spawn(async (cx) => this.addFromPicker(cx)))
        .child(svg(icon("plus")).size(13)).child("Add file…"));
  }

  // The shown lines, their row heights, and how wide the widest is.
  layoutFor(cur, b, cols, busy) {
    const key = `${cur.id}|${b.version}|${cols}|${this.filter}|${b.partial.length}|${busy}`;
    if (key === this.layoutKey) return this.layout;
    const all = b.partial ? [...b.lines, { ...lineOf(b.partial), live: true }] : b.lines;
    const q = this.filter.toLowerCase();
    const shown = [];
    for (let i = 0; i < all.length; i++) {
      const l = all[i];
      if (!q || l.note || l.plain.toLowerCase().includes(q)) shown.push({ ...l, n: b.dropped + i + 1 });
    }
    const matches = q ? shown.filter((l) => !l.note).length : 0;
    const last = shown.length ? shown[shown.length - 1].n : b.dropped;
    if (busy) shown.push({ busy: true, raw: "", plain: "", level: null, n: last + 1 });
    const rows = shown.map((l) => rowsOf(l.plain, cols));
    const widest = Number.isFinite(cols) ? 0 : shown.reduce((m, l) => Math.max(m, l.plain.length), 0);
    this.layoutKey = key;
    this.layout = { shown, rows, widest, matches, last };
    return this.layout;
  }

  row(l, ctx) {
    const { cols, lh, gutterW } = ctx;
    if (l.busy) return h_flex().w_full().h(lh).items_center()
      .child(div().w(gutterW).h(lh).flex_none())
      .child(div().text_size(Math.round(lh * 0.9)).line_height(1).text_color(D.working).frames(BUSY_FRAMES, 320));
    const tint = l.level === "error" ? alpha(D.red, "16") : l.level === "warn" ? alpha(D.yellow, "10") : null;
    let runs = l.note ? [{ text: l.plain, color: D.muted }] : markLevel(parseAnsi(l.raw, D.ansi), l.level, D);
    runs = markMatches(runs, this.filter);
    const chunks = chunkRuns(runs, cols);
    return h_flex().w_full().h(rowsOf(l.plain, cols) * lh).items_start().when(Boolean(tint), (e) => e.bg(tint))
      .child(div().w(gutterW).h(lh).flex_none().flex().items_center().justify_end().pr(10)
        .border_l(2).border_color(l.level === "error" ? D.red : l.level === "warn" ? D.yellow : "#00000000")
        .text_color(alpha(D.muted, "bb")).child(l.note ? "" : String(l.n)))
      .child(v_flex().flex_1().min_w(0).children(chunks.map((c) => h_flex().h(lh).items_center().whitespace_nowrap().overflow_hidden()
        .children(c.length ? c.map((r) => div().flex_none()
          .when(Boolean(r.color), (e) => e.text_color(r.color))
          .when(Boolean(r.bold), (e) => e.font_weight(700))
          .when(Boolean(r.dim), (e) => e.opacity(0.6))
          .when(Boolean(r.match), (e) => e.bg(alpha(D.accent, "55")).text_color(D.fg).rounded(2))
          .child(r.text)) : [div().child(" ")]))));
  }

  logArea(cur, b, cx) {
    const s = settings();
    const fontSize = Math.max(10, (Number(s.font_size) || 13) - 1), font = s.font_family ?? "JetBrains Mono", zoom = Number(s.zoom) || 1;
    const lh = Math.round(fontSize * 1.5), cw = fontSize * 0.602;
    const total = b.dropped + b.lines.length + (b.partial ? 1 : 0);
    const gutterW = Math.ceil(String(Math.max(1, total)).length * cw) + 18;
    const w = this.viewW || 0;
    const cols = this.wrap ? Math.max(20, Math.floor((w - gutterW - 24) / cw)) : Infinity;
    const prevKey = this.layoutKey;
    const lay = this.layoutFor(cur, b, cols, this.isBusy(cur) && !b.missing && b.offset >= 0);
    if (this.layoutKey !== prevKey && this.follow && lay.shown.length) this.vscroll.scroll_to_bottom();
    const ctx = { cols, lh, gutterW };
    const list = v_virtual_list("tail-lines", lay.shown.length, lay.rows.map((r) => r * lh), (i) => (lay.shown[i].busy ? "busy" : `L${lay.shown[i].n}${lay.shown[i].live ? "p" : ""}`), (range) => {
      const out = [];
      for (let i = range.start; i < range.end; i++) out.push(this.row(lay.shown[i], ctx));
      return out;
    }).track_scroll(this.vscroll).size_full();
    return div().id("tail-wrap").flex_1().min_h(0).min_w(0).relative().bg(D.bg).font_family(font).text_size(fontSize).text_color(D.fg)
      .on_size_change((size, cx) => {
        const nw = size.width / zoom;
        if (Math.abs(nw - (this.viewW ?? 0)) > 2) { this.viewW = nw; cx.notify(); }
      })
      .child(this.wrap ? list : div().id("tail-x").size_full().overflow_x_scrollbar()
        .child(div().w_full().min_w(gutterW + lay.widest * cw + 24).h_full().child(list)))
      .child(Scrollbar.vertical("tail-lines").viewport_from_layout().absolute().inset_0())
      .when(!lay.shown.some((l) => !l.busy), (el) => el.child(div().absolute().inset_0().flex().items_center().justify_center().text_size(11.5).text_color(D.muted)
        .child(b.missing ? "The file doesn't exist (yet)." : this.filter ? "No line matches the filter." : b.offset < 0 ? "Reading…" : "Empty so far. New lines show here as they're written.")))
      // Scrolled up while lines keep coming: a way back to the end.
      .when(!this.follow && this.newBelow > 0, (el) => el.child(h_flex().absolute().bottom(12).left(0).right(0).justify_center()
        .child(h_flex().id("tail-jump").h(26).px(10).gap(6).items_center().rounded(13).cursor_pointer().bg(D.accent).text_color(D.ink).text_size(11.5)
          .shadow_md().hover((s) => s.opacity(0.9))
          .on_click((_e, cx) => { this.setFollow(true); cx.notify(); })
          .child(svg(icon("arrow-down-to-line")).size(12))
          .child(`${this.newBelow} new line${this.newBelow === 1 ? "" : "s"}`))));
  }

  render(cx) {
    D = palette();
    const cur = this.current();
    const b = cur ? this.buf(cur.id) : null;
    const st = cur ? this.status(cur) : null;
    const running = cur?.pid && st?.kind === "running";
    const a = cur ? this.agentOf(cur) : null;
    const size = cur ? this.sizes.get(cur.id)?.size : null;
    // The log first: the header shows its filter match count.
    const body = cur && b ? this.logArea(cur, b, cx) : this.empty();

    const header = h_flex().h(34).flex_none().pl(12).pr(6).gap(8).items_center().border_b(1).border_color(D.line)
      .child(svg(icon("scroll-text")).size(14).flex_none().text_color(D.muted))
      .child(div().flex_none().text_size(12).font_weight(600).text_color(D.fg).child("Tail"))
      .when(this.entries.length > 0, (el) => el.child(div().flex_none().px(5).h(16).flex().items_center().rounded(8).bg(D.chrome).text_size(10).text_color(D.muted).child(String(this.entries.length))))
      .child(h_flex().id("tail-filter").flex_1().min_w(60).max_w(260).h(24).px(8).gap(6).items_center().rounded(6).bg(D.bg).border_1()
        .border_color(this.filter ? D.accent : D.border)
        .child(svg(icon("filter")).size(11).flex_none().text_color(D.muted))
        .child(Input.new(this.filterInput).flex_1().min_w(0).h_full().text_size(11.5).text_color(D.fg))
        .when(Boolean(this.filter) && Boolean(this.layout), (el) => el.child(div().flex_none().text_size(10.5).text_color(D.muted).child(String(this.layout?.matches ?? 0)))))
      .child(div().flex_1())
      .child(this.button("tail-all", "list", this.all ? "Showing every log (click to follow the focused agent)" : "Following the focused agent (click to show every log)", () => this.toggleAll(), { on: this.all }))
      .child(this.button("tail-follow", "arrow-down-to-line", this.follow ? "Following the end (scroll up to pause)" : "Follow the end", () => this.setFollow(!this.follow), { on: this.follow, disabled: !cur }))
      .child(this.button("tail-wrap-btn", "wrap-text", this.wrap ? "Wrap lines: on" : "Wrap lines: off", () => this.toggleWrap(), { on: this.wrap, disabled: !cur }))
      .child(this.button("tail-clear", "eraser", "Clear the view (new lines keep coming)", () => this.clear(), { disabled: !cur }))
      .when(Boolean(running), (el) => el.child(this.button("tail-stop", "square", "Stop the command", (cx) => cx.spawn(async () => stopRun(cur.pid, cur.on)))))
      .child(this.button("tail-open", "file-text", "Open in Code Editor", () => this.openInEditor(cur), { disabled: !cur }))
      .child(this.button("tail-add", "plus", "Tail a file…", (cx) => cx.spawn(async (cx) => this.addFromPicker(cx))));

    const scope = this.scopeLabel();
    const tabs = this.entries.length > 0
      ? h_flex().h(34).flex_none().items_center().border_b(1).border_color(D.line).bg(D.chrome)
        .child(h_flex().id("tail-scope").flex_none().max_w(150).h_full().pl(10).pr(8).gap(5).items_center().border_r(1).border_color(D.line)
          .tooltip(scope.tip)
          .when(Boolean(scope.program?.icon), (el) => el.child(scope.program.tint ? svg(scope.program.icon).size(12).flex_none().text_color(scope.program.color ?? D.fg) : image(scope.program.icon).size(12).flex_none()))
          .when(!scope.program?.icon, (el) => el.child(svg(icon(this.all ? "list" : "crosshair")).size(11).flex_none().text_color(D.muted)))
          .child(div().truncate().text_size(10.5).text_color(scope.none ? alpha(D.muted, "aa") : D.muted).child(scope.text)))
        .child(h_flex().id("tail-tabs").flex_1().min_w(0).h_full().px(6).gap(4).items_center().overflow_x_scroll()
          .children([...this.listed()].reverse().map((e) => this.chip(e))))
      : null;

    const footer = cur
      ? h_flex().h(22).flex_none().px(10).gap(10).items_center().border_t(1).border_color(D.line).text_size(10.5).text_color(D.muted)
        .child(this.dot(st, 6))
        .child(div().flex_none().text_color(st.kind === "fail" ? D.red : st.kind === "running" || st.kind === "live" ? D.working : D.muted).child(st.label))
        .child(div().flex_1().min_w(0).truncate().child(cur.on ? `${cur.on}:${cur.path}` : cur.path))
        .when(size != null && size >= 0, (el) => el.child(div().flex_none().child(fmtSize(size))))
        .when(Boolean(b?.skipped), (el) => el.child(div().flex_none().tooltip("Older output wasn't loaded").child(`last ${fmtSize(CAP)}`)))
        .child(div().flex_none().child(a ? `${a.pane_name || a.program?.name || a.app} · ${cur.agent}` : cur.agent ? cur.agent : `added ${clock(cur.at)}`))
      : null;

    return v_flex().id("tail-root").size_full().bg(D.chrome).text_color(D.fg)
      .child(header)
      .when(Boolean(tabs), (el) => el.child(tabs))
      .child(body)
      .when(Boolean(footer), (el) => el.child(footer));
  }
}
