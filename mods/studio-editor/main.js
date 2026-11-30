import { View, div, svg } from "gpui-kit";
import { h_flex, v_flex, Editor, EditorState, VirtualListScrollHandle, v_virtual_list, Scrollbar } from "gpui-base";
import { syntaxColors, langForPath } from "./syntax.js";
import { metrics, layoutText, lineRow } from "./agentview.js";
import { readTextFile, writeTextFile, shared, setShared, agents, settings, run, nextCommand, checking, props, theme } from "herdr";

// "Code Editor" tool window: edits the file the Project tool window opened
// (shared "studio.open") with Dracula syntax colors. Save with the button or ⌘S.
// Every color comes from the shown theme, so the theme picker recolors this mod.
// Dracula's values live in themes/dracula.json.
let D = {};
function palette() {
  const t = theme();
  return {
    bg: t.background, chrome: t.chrome, canvas: t.canvas, hover: t.hover, line: t.border, border: t.border, sel: t.selected,
    fg: t.foreground, muted: t.muted, accent: t.accent, ink: t.accent_foreground,
    red: t.ansi1, green: t.ansi2, yellow: t.ansi3, blue: t.ansi4, pink: t.ansi5, cyan: t.ansi6, orange: t.blocked,
    working: t.working, blocked: t.blocked, done: t.done, idle: t.idle,
  };
}
const alpha = (color, a) => `${String(color ?? "#000000").slice(0, 7)}${a}`;
const icon = (name) => `mods/studio-rail/icons/${name}.svg`;
const MAX_EDIT_BYTES = 400000;
const LANG = {
  ts: "js", tsx: "js", mts: "js", cts: "js", jsx: "js", mjs: "js", cjs: "js",
  rs: "rust", py: "python", pyi: "python", go: "go",
  sh: "bash", zsh: "bash", bash: "bash",
  yml: "yaml", yaml: "yaml", toml: "yaml",
  jsonc: "json", md: "markdown", mdx: "markdown",
  svelte: "html", vue: "html", xml: "html", svg: "html",
  scss: "css", less: "css",
  kt: "java", kts: "java", h: "c", hpp: "cpp", cc: "cpp",
};
// Dracula's own token colors.
const syntaxFor = (D) => ({
  keyword: D.pink, operator: D.pink, string: D.yellow, "string.escape": D.pink,
  comment: D.muted, function: D.green, type: D.cyan, number: D.accent,
  constant: D.accent, boolean: D.accent, variable: D.fg, punctuation: D.fg,
  heading: D.accent, strong: D.orange, emphasis: D.yellow, code: D.green,
  quote: D.yellow, list: D.cyan, link: D.cyan,
});
// The lines an edit changed in the new text (1-based, inclusive).
function changeSpan(before, after) {
  const a = before.split("\n"), b = after.split("\n");
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i++;
  let j = 0;
  while (j < a.length - i && j < b.length - i && a[a.length - 1 - j] === b[b.length - 1 - j]) j++;
  const line = Math.min(i + 1, b.length);
  return { line, endLine: Math.max(line, b.length - j) };
}
// UTF-16 offset where each line starts (index 0 is line 1).
function lineStarts(text) {
  const out = [0];
  for (let i = 0; i < text.length; i++) if (text.charCodeAt(i) === 10) out.push(i + 1);
  return out;
}
const countLines = (text) => text ? Math.max(1, text.split("\n").length - Number(text.endsWith("\n"))) : 1;

export default class StudioEditor extends View {
  init(_props, cx) {
    this.handle = cx.focus_handle();
    this.wrap = localStorage.getItem("wrap") === "true";
    this.vscroll = VirtualListScrollHandle.new();
    this.view = "edit";
    this.reset();
    // As a pane: pane.split {direction, mod: "studio-editor", props: { file }} opens that file.
    const file = props()?.file;
    if (typeof file === "string" && file.startsWith("/")) {
      this.paneMode = true;
      this.open({ path: file, on: props()?.on ?? null, root: file.split("/").slice(0, -1).join("/") }, cx);
    }
    if (checking()) return;
    cx.spawn(async (cx) => {
      for (;;) {
        const command = await nextCommand();
        if (command === "save") this.save(cx);
        if (command === "close" && !this.dirty) this.open(null, cx);
        if (command === "toggle-wrap") this.toggleWrap(cx);
        // Open the file an agent edited last, at the lines it changed (a key or the palette).
        if (command === "open-latest") {
          const e = shared("studio.activity")?.files?.[0];
          if (e) {
            setShared("studio.follow", false);
            setShared("studio.open", { path: e.path, root: e.root, on: e.on ?? null, at: Date.now(), line: e.line, agent: e.name });
          }
        }
        cx.notify();
      }
    });
  }

  async close() { this.code?.release(); this.vscroll?.release(); }

  // Show an agent's edit in the agent view, centered on the changed lines.
  showAgent(line, endLine) {
    this.highlight = { line, endLine, at: Date.now() };
    this.view = "agent";
    this.centerOn = Math.floor((line + endLine) / 2);
  }

  // Back to the editor, cursor on the lines the agent changed.
  toEdit(cx) {
    if (this.agentLock || this.view !== "agent") return;
    this.view = "edit";
    const h = this.highlight;
    if (h) this.reveal(h.line, h.endLine, cx);
    this.code?.focus();
    cx.notify();
  }

  reset() {
    this.savedText = null; this.dirty = false; this.saving = false; this.saveError = null;
    this.conflict = false; this.savedFlash = false; this.readonly = false; this.readonlyReason = null;
    this.lines = 1; this.fileError = null; this.agentLock = null;
  }

  // A new request: from the Project tool window (by hand), or auto follow.
  // Unsaved edits ask first; auto follow never takes the keyboard or drops edits.
  take(request, cx) {
    this.seen = request.at;
    this.followed = request.auto ? request.agent ?? "agent" : null;
    if (request.path === this.file && (request.on ?? null) === (this.on ?? null)) {
      // Same file: jump to an agent's edit (open-latest); auto follow is handled by the live reload.
      if (!request.auto && request.agent && request.line && this.code) this.showAgent(request.line, request.line);
      else if (!request.auto) this.code?.focus();
      return;
    }
    if (this.dirty) {
      if (request.auto) this.missed = request;
      else this.pending = request;
      return;
    }
    this.open(request, cx);
  }

  // Put the editor's cursor on changed lines, near the middle.
  // The editor has no scroll call: it scrolls only as far as the cursor needs
  // (a line below the view lands on the bottom edge), with rows of font size ×
  // 1.618 (both measured on Herdr 0.1.18). So the
  // cursor goes to line 1 (scroll is then 0), then to the line that puts the
  // target mid-screen, then onto the target. (The exact mark lives in the agent view.)
  reveal(line, endLine, cx, delay = 40) {
    const code = this.code;
    if (!code) return;
    // Until the editor has been measured the arithmetic would be off: wait for it.
    if (!this.editorH) { this.pendingReveal = { line, endLine }; return; }
    const text = code.value(), starts = lineStarts(text), total = starts.length;
    line = Math.max(1, Math.min(total, line)); endLine = Math.max(line, Math.min(total, endLine));
    const LH = (Number(settings().font_size) || 13) * 1.618, H = this.editorH || 520;
    const maxTop = Math.max(0, total * LH - H);
    const desired = Math.max(0, Math.min(maxTop, ((line - 1) + (endLine - line + 1) / 2) * LH - H / 2));
    const steps = [1];
    if (desired > 0) steps.push(Math.max(1, Math.min(total, Math.round((desired + H) / LH))));
    steps.push(line);
    const token = this.revealToken = (this.revealToken ?? 0) + 1;
    const step = (i, cx) => {
      if (this.code !== code || this.revealToken !== token) return;
      const at = starts[steps[i] - 1];
      code.set_selected_range({ start: at, end: at });
      // A frame between steps: the editor scrolls when it is drawn.
      cx.notify();
      if (i + 1 < steps.length) { cx.timer.after(50, (cx) => step(i + 1, cx)); return; }
      this.cursorLine = line;
      cx.notify();
    };
    cx.timer.after(delay, (cx) => step(0, cx));
  }

  // An agent changed the open file on disk: show it, centered on what changed.
  reload(entry, cx) {
    if (this.reloading) return;
    this.reloading = true;
    const path = this.file;
    cx.spawn(async (cx) => {
      try {
        const text = await readTextFile(path, { on: this.on });
        if (this.file !== path || !this.code || text === null || text.includes("\0")) return;
        this.loadedAt = entry.at;
        if (text === this.savedText) return;
        if (this.dirty) { this.external = entry; return; }
        const change = changeSpan(this.savedText ?? "", text);
        this.savedText = text;
        this.lines = countLines(text);
        this.code.set_value(text);
        this.viewText = text; this.viewVersion = (this.viewVersion ?? 0) + 1;
        this.showAgent(change.line, change.endLine);
        this.changedBy = { name: entry.name, line: change.line, endLine: change.endLine, at: Date.now() };
      } catch {} finally { this.reloading = false; cx.notify(); }
    });
  }

  open(request, cx) {
    this.code?.release();
    this.code = null;
    this.pending = null;
    this.reset();
    this.file = request?.path ?? null;
    this.on = request?.on ?? null;
    this.root = request?.root ?? null;
    this.missed = null; this.external = null; this.changedBy = null; this.highlight = null; this.pendingReveal = null; this.cursorLine = 1;
    this.view = "edit"; this.centerOn = null; this.viewText = null; this.viewVersion = (this.viewVersion ?? 0) + 1;
    this.loadedAt = Date.now();
    if (!this.file) return;
    const path = this.file, on = this.on;
    cx.spawn(async (cx) => {
      try {
        const text = await readTextFile(path, { on });
        if (this.file !== path) return;
        if (text === null) { this.fileError = "This file is no longer available"; return; }
        if (text.includes("\0")) { this.fileError = "Binary file · no text preview"; return; }
        const truncated = text.length > MAX_EDIT_BYTES;
        this.readonly = Boolean(on || truncated);
        this.readonlyReason = on ? "Remote · read-only" : truncated ? "Large file · read-only" : null;
        this.savedText = text;
        this.lines = countLines(text);
        const ext = path.includes(".") ? path.split(".").pop().toLowerCase() : "txt";
        this.lang = LANG[ext] ?? ext;
        this.viewText = truncated ? text.slice(0, MAX_EDIT_BYTES) + "\n… (file truncated)" : text;
        this.code = this.makeState(this.viewText);
        // Opened at an agent's edit (auto follow, open-latest): show it in the agent view.
        if (request.line >= 1 && request.agent) {
          this.showAgent(request.line, request.line);
          this.changedBy = { name: request.agent, line: request.line, endLine: request.line, at: Date.now() };
        }
      } catch {
        if (this.file === path) this.fileError = "Cannot open this file (binary, too large, or unreadable)";
      } finally { cx.notify(); }
    });
  }

  // Syntax colors are fixed when the state is made: a theme change makes a new one
  // with the same text (and the same unsaved edits).
  // Read-only for remote or truncated files, and while an agent edits this one.
  stateKey(syntax) { return JSON.stringify([syntax, Boolean(this.readonly || this.agentLock)]); }

  makeState(value) {
    const syntax = syntaxFor(palette());
    this.syntaxKey = this.stateKey(syntax);
    const editor = EditorState.new({ language: this.lang, readonly: Boolean(this.readonly || this.agentLock), soft_wrap: this.wrap, value, syntax });
    editor.on("change", (_e, cx) => {
      if (this.code !== editor || this.readonly || this.agentLock) return;
      const value = editor.value(), dirty = value !== this.savedText, lines = countLines(value);
      if (dirty !== this.dirty || lines !== this.lines || this.savedFlash || this.saveError) {
        this.dirty = dirty; this.lines = lines; this.savedFlash = false; this.saveError = null; this.conflict = false;
        cx.notify();
      }
    });
    return editor;
  }

  save(cx, { force = false, then = null } = {}) {
    if (!this.file || !this.code || this.readonly || this.agentLock || this.saving) return;
    if (!this.dirty && !force) { if (then) then(); return; }
    const path = this.file, next = this.code.value();
    this.saving = true; this.saveError = null; this.conflict = false;
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        const expected = force ? await readTextFile(path) : this.savedText;
        // Tell the edit tracker this write is the person's, not an agent's.
        setShared("studio.selfWrite", { path, at: Date.now() });
        await writeTextFile(path, next, expected);
        this.loadedAt = Date.now();
        if (this.file !== path) return;
        this.savedText = next;
        this.dirty = this.code ? this.code.value() !== next : false;
        if (then && !this.dirty) then();
        else if (!this.dirty) {
          this.savedFlash = true;
          cx.timer.after(1500, (cx) => { if (this.savedFlash) { this.savedFlash = false; cx.notify(); } });
        }
      } catch (e) {
        if (this.file !== path) return;
        const msg = String(e);
        if (!force && /stale|changed|mismatch|expected|modified/i.test(msg)) { this.conflict = true; this.saveError = "The file changed on disk"; }
        else this.saveError = `Save failed: ${msg}`;
      } finally {
        if (this.file === path) this.saving = false;
        cx.notify();
      }
    });
  }

  revert(cx) {
    if (!this.code || this.savedText === null) return;
    this.code.set_value(this.savedText);
    this.dirty = false; this.saveError = null; this.conflict = false; this.lines = countLines(this.savedText);
    cx.notify();
  }

  toggleWrap(cx) {
    this.wrap = !this.wrap;
    localStorage.setItem("wrap", String(this.wrap));
    this.code?.set_soft_wrap(this.wrap);
    cx.notify();
  }

  // Overview strip: where in the file the last agent edit is.
  ruler(live, layout = null) {
    const h = this.editorH || 0, mark = this.highlight && Date.now() - this.highlight.at < 10 * 60000 ? this.highlight : null;
    return div().id("edit-ruler").w(10).h_full().flex_none().relative().bg(D.chrome).border_l(1).border_color(D.line)
      .when(Boolean(mark) && h > 0, (el) => {
        // In rows when the agent view wraps lines, else in lines.
        const rows = layout?.rows ?? null;
        const total = rows ? Math.max(1, rows.reduce((a, b) => a + b, 0)) : Math.max(1, this.lines);
        let before = mark.line - 1, span = mark.endLine - mark.line + 1;
        if (rows) {
          before = 0; span = 0;
          for (let i = 0; i < rows.length && i < mark.endLine; i++) { if (i < mark.line - 1) before += rows[i]; else span += rows[i]; }
        }
        const top = Math.min(h - 3, (before / total) * h);
        const size = Math.max(6, (span / total) * h);
        return el.child(div().id("edit-mark").absolute().left(2).w(6).top(Math.min(h - size, top)).h(size).rounded(2).bg(D.accent)
          .tooltip(`Agent edit · line ${mark.line}${mark.endLine > mark.line ? `–${mark.endLine}` : ""}`)
          .when(live, (x) => x.loop("opacity", { from: 0.35, to: 1, period: 1000 })));
      });
  }

  // The agent view: our own read-only rows (see agentview.js).
  agentArea(s, live, cx) {
    const fontSize = Number(s.font_size) || 13, font = s.font_family ?? "JetBrains Mono", zoom = Number(s.zoom) || 1;
    const { lh, cw } = metrics(fontSize);
    const gutterW = Math.ceil(String(Math.max(1, this.lines)).length * cw) + 22;
    const w = this.viewW || 0;
    const cols = this.wrap ? Math.max(20, Math.floor((w - gutterW - 10 - 14) / cw)) : Infinity;
    const key = `${this.wrap}|${cols}|${this.viewVersion}`;
    const changed = key !== this.layoutKey;
    if (changed) { this.agentLayout = layoutText(this.viewText ?? this.savedText ?? "", cols); this.layoutKey = key; }
    const layout = this.agentLayout, count = layout.lines.length;
    if (this.centerOn != null && (w > 0 || !this.wrap) && count) {
      // New row sizes reach the list with this frame: center on the next one.
      if (changed) cx.timer.after(40, (cx) => cx.notify());
      else {
        this.vscroll.scroll_to_item(Math.max(0, Math.min(count - 1, this.centerOn - 1)), "center");
        this.centerOn = null;
      }
    }
    const ctx = { layout, cols, lh, gutterW, lang: langForPath(this.file), syn: syntaxColors(theme()), hl: this.highlight, D, alpha };
    const list = v_virtual_list("agent-view", count, layout.rows.map((r) => r * lh), (i) => `L${i}`, (range) => {
      const out = [];
      for (let i = range.start; i < range.end; i++) out.push(lineRow(i, ctx));
      return out;
    }).track_scroll(this.vscroll).size_full();
    const locked = Boolean(this.agentLock);
    return div().id("agent-wrap").flex_1().min_h(0).min_w(0).relative().bg(D.bg).font_family(font).text_size(fontSize).text_color(D.fg)
      .on_size_change((size, cx) => {
        const nw = size.width / zoom, nh = size.height / zoom;
        if (Math.abs(nw - (this.viewW ?? 0)) > 2 || Math.abs(nh - (this.editorH ?? 0)) > 4) { this.viewW = nw; this.editorH = nh; cx.notify(); }
      })
      .when(locked, (el) => el.cursor_not_allowed())
      .when(!locked, (el) => el.cursor_pointer().on_click((_e, cx) => this.toEdit(cx)))
      .child(h_flex().size_full().min_h(0)
        .child(div().flex_1().min_w(0).h_full().relative()
          .child(this.wrap ? list : div().id("agent-x").size_full().overflow_x_scrollbar()
            .child(div().w_full().min_w(gutterW + layout.widest * cw + 24).h_full().child(list)))
          .child(Scrollbar.vertical("agent-view").viewport_from_layout().absolute().inset_0()))
        .child(this.ruler(live, layout)));
  }

  render(cx) {
    D = palette();
    const request = this.paneMode ? null : shared("studio.open");
    if (request?.path && request.at !== this.seen) this.take(request, cx);
    const edit = this.file ? (shared("studio.activity")?.files ?? []).find((e) => e.path === this.file && (e.on ?? null) === (this.on ?? null)) : null;
    if (edit && this.code && edit.at > (this.loadedAt ?? 0) && !this.reloading) this.reload(edit, cx);
    const editingNow = edit && Date.now() - edit.at < 120000 && agents().some((a) => edit.agents?.includes(a.address) && a.status === "working");
    // Locked while an agent is working on this file (an edit in the last minute).
    const lock = edit && Date.now() - edit.at < 60000 && agents().some((a) => edit.agents?.includes(a.address) && a.status === "working") ? edit.name : null;
    if (lock !== this.agentLock) { this.agentLock = lock; if (lock) this.code?.blur(); }
    // While an agent edits it, the file shows in the agent view (unless you have unsaved edits).
    if (lock && !this.dirty && this.code && this.view !== "agent") this.view = "agent";
    // A new theme or a lock change needs a new state, with the same text and cursor.
    if (this.code && !this.rebuilding && this.stateKey(syntaxFor(D)) !== this.syntaxKey) {
      this.rebuilding = true;
      cx.spawn(async (cx) => {
        const old = this.code;
        if (old) {
          const range = old.selected_range();
          this.code = this.makeState(old.value());
          this.code.set_selected_range(range);
          old.release();
        }
        this.rebuilding = false;
        cx.notify();
      });
    }
    const s = settings();
    const parts = this.file ? this.file.split("/") : [];
    const name = parts.pop() ?? "";
    const dir = (this.root && this.file?.startsWith(`${this.root}/`) ? this.file.slice(this.root.length + 1) : this.file ?? "").split("/").slice(0, -1).join("/");
    const button = (id, label, tip, fn, opts = {}) => h_flex().id(id).h(24).px(8).gap(5).flex_none().items_center().rounded(6).cursor_pointer().text_size(11.5)
      .bg(opts.bg ?? D.chrome).text_color(opts.color ?? D.muted)
      .hover((st) => st.bg(opts.hoverBg ?? D.hover).text_color(opts.hoverColor ?? D.fg)).tooltip(tip)
      .on_click(fn)
      .when(Boolean(opts.icon), (el) => el.child(svg(icon(opts.icon)).size(12)))
      .child(label);
    const bar = (text, color, actions) => h_flex().min_h(32).flex_none().px(10).py(4).gap(6).items_center().bg(D.bg).border_b(1).border_color(D.line).text_size(11.5)
      .child(div().flex_1().min_w(0).truncate().text_color(color).child(text))
      .children(actions);

    return v_flex().id("studio-editor").size_full().min_h(0).bg(D.chrome).text_color(D.fg).track_focus(this.handle)
      .on_key_down((e, cx) => {
        if ((e.meta || e.ctrl) && e.key?.toLowerCase() === "s" && this.code && !this.readonly) { this.save(cx); cx.stop_propagation(); }
      })
      // Tool window header
      .child(h_flex().h(34).flex_none().pl(12).pr(6).gap(6).items_center().border_b(1).border_color(D.line)
        .child(svg(icon("file-code")).size(14).text_color(D.accent))
        .child(div().text_size(12.5).font_semibold().child("Code Editor"))
        .child(div().flex_1())
        .when(Boolean(this.file), (el) => el.child(div().id("editor-close").size(22).flex_none().flex().items_center().justify_center().rounded(5).cursor_pointer()
          .text_color(D.muted).hover((st) => st.bg(D.hover).text_color(D.fg)).tooltip("Close file")
          .on_click((_e, cx) => { if (this.dirty) this.pending = { path: null, at: this.seen }; else this.open(null, cx); cx.notify(); })
          .child(svg(icon("x")).size(13))))
        .when(!this.paneMode, (el) => el.child(div().id("editor-hide").size(22).flex_none().flex().items_center().justify_center().rounded(5).cursor_pointer()
          .text_color(D.muted).hover((st) => st.bg(D.hover).text_color(D.fg)).tooltip("Hide")
          .on_click(() => run("layout.hide", { id: "right-drawer" }))
          .child(svg(icon("minus")).size(14)))))
      .when(!this.file, (el) => el.child(v_flex().flex_1().items_center().justify_center().gap(8).px(24)
        .child(svg(icon("file-code")).size(28).text_color(D.sel))
        .child(div().text_size(12.5).text_color(D.fg).child("No file open"))
        .child(div().text_size(11.5).text_color(D.muted).text_center().child("Pick a file in the Project tool window to edit it here."))))
      .when(Boolean(this.file), (el) => el
        // File tab: name, folder, dirty dot, actions
        .child(h_flex().h(34).flex_none().px(10).gap(6).items_center().bg(D.bg).border_b(1).border_color(D.line)
          .child(h_flex().flex_1().min_w(0).gap(6).items_center()
            .child(div().min_w(0).truncate().text_size(12.5).font_semibold().text_color(this.dirty ? D.yellow : D.fg).child(name))
            .when(this.dirty, (e) => e.child(div().size(7).rounded(4).flex_none().bg(D.orange).tooltip("Unsaved changes")))
            .when(Boolean(dir), (e) => e.child(div().min_w(0).truncate().text_size(11).text_color(D.muted).child(dir))))
          .when(Boolean(this.followed), (e) => e.child(h_flex().id("followed").h(20).px(7).gap(5).flex_none().items_center().rounded(10)
            .bg(alpha(D.accent, "22")).text_size(10.5).text_color(D.accent).tooltip("Opened by auto follow")
            .child(div().size(6).rounded(3).bg(D.accent).when(Boolean(editingNow), (x) => x.loop("opacity", { from: 0.25, to: 1, period: 1000 })))
            .child(div().max_w(140).truncate().child(this.followed))))
          .when(Boolean(this.agentLock), (e) => e.child(h_flex().id("agent-lock").h(20).px(7).gap(5).flex_none().items_center().rounded(10)
            .bg(alpha(D.orange, "22")).text_size(10.5).text_color(D.orange).tooltip("Read-only while the agent edits this file; it unlocks when the agent stops")
            .child(div().size(6).rounded(3).bg(D.orange).loop("opacity", { from: 0.25, to: 1, period: 1000 }))
            .child(div().max_w(160).truncate().child(`${this.agentLock} is editing · read-only`))))
          .when(this.view === "agent" && Boolean(this.code) && !this.agentLock, (e) => e.child(h_flex().id("agent-view-pill").h(20).px(7).gap(5).flex_none().items_center().rounded(10).cursor_pointer()
            .border_1().border_color(alpha(D.accent, "66")).text_size(10.5).text_color(D.accent).tooltip("You're looking at the agent's changes. Click the code to edit.")
            .on_click((_e, cx) => this.toEdit(cx))
            .child(svg(icon("sparkles")).size(10))
            .child("Agent view · click to edit")))
          .when(Boolean(this.readonlyReason), (e) => e.child(div().px(6).py(1).flex_none().rounded(4).bg(D.sel).text_size(10.5).text_color(D.muted).child(this.readonlyReason)))
          .when(Boolean(this.code), (e) => e.child(button("editor-wrap", "Wrap", "Soft wrap", (_e, cx) => this.toggleWrap(cx), this.wrap ? { bg: D.sel, color: D.fg } : {})))
          .when(this.dirty && !this.readonly && !this.agentLock, (e) => e.child(button("editor-revert", "Revert", "Discard edits", (_e, cx) => this.revert(cx))))
          .when(Boolean(this.code) && !this.readonly && !this.agentLock, (e) => e.child(button("editor-save",
            this.saving ? "Saving…" : this.savedFlash ? "Saved" : "Save", "Save (⌘S)", (_e, cx) => this.save(cx),
            this.dirty ? { bg: D.accent, color: D.ink, hoverBg: D.accent, hoverColor: D.ink, icon: "save" }
              : { color: this.savedFlash ? D.green : D.muted, icon: this.savedFlash ? "check" : "save" }))))
        // An agent edited this file: where
        .when(Boolean(this.changedBy) && !this.external, (e) => e.child(bar(`${this.changedBy.name} changed this file · ${this.changedBy.endLine > this.changedBy.line ? `lines ${this.changedBy.line}–${this.changedBy.endLine}` : `line ${this.changedBy.line}`}`, D.accent, [
          button("changed-ok", "OK", "Dismiss", (_e, cx) => { this.changedBy = null; cx.notify(); }),
        ])))
        // An agent edited it while you have unsaved edits
        .when(Boolean(this.external), (e) => e.child(bar(`${this.external.name} changed this file on disk while you were editing`, D.orange, [
          button("external-reload", "Load theirs", "Drop your edits and load the file on disk", (_e, cx) => { const x = this.external; this.external = null; this.dirty = false; this.savedText = null; this.reload(x, cx); }, { color: D.red }),
          button("external-keep", "Keep mine", "Keep editing; saving will ask before overwriting", (_e, cx) => { this.external = null; cx.notify(); }),
        ])))
        // Auto follow skipped a file because of unsaved edits here
        .when(Boolean(this.missed), (e) => e.child(bar(`${this.missed.agent ?? "An agent"} is editing ${this.missed.path.split("/").pop()} · follow waits for your unsaved edits`, D.orange, [
          button("missed-save", "Save & follow", "Save this file, then open theirs", (_e, cx) => { const m = this.missed; this.missed = null; this.save(cx, { then: () => this.open(m, cx) }); }, { bg: D.accent, color: D.ink, hoverBg: D.accent, hoverColor: D.ink }),
          button("missed-dismiss", "Dismiss", "Stay here", (_e, cx) => { this.missed = null; cx.notify(); }),
        ])))
        // Unsaved prompt before switching or closing
        .when(Boolean(this.pending), (e) => e.child(bar("Unsaved changes in this file", D.orange, [
          button("pending-save", "Save", "Save, then continue", (_e, cx) => this.save(cx, { then: () => this.open(this.pending?.path ? this.pending : null, cx) }), { bg: D.accent, color: D.ink, hoverBg: D.accent, hoverColor: D.ink }),
          button("pending-discard", "Discard", "Drop the edits", (_e, cx) => { this.open(this.pending?.path ? this.pending : null, cx); cx.notify(); }, { color: D.red }),
          button("pending-cancel", "Cancel", "Keep editing", (_e, cx) => { this.pending = null; cx.notify(); }),
        ])))
        .when(Boolean(this.saveError), (e) => e.child(bar(this.saveError, D.red, this.conflict ? [
          button("conflict-reload", "Reload", "Load the version on disk", (_e, cx) => this.open({ path: this.file, on: this.on, root: this.root }, cx)),
          button("conflict-overwrite", "Overwrite", "Replace the file on disk", (_e, cx) => this.save(cx, { force: true }), { color: D.red }),
        ] : [])))
        .child(this.code && this.view === "agent" ? this.agentArea(s, Boolean(editingNow), cx) : this.code
          ? div().id("editor-wrap").flex_1().min_h(0).min_w(0).relative()
            .on_size_change((size, cx) => {
              const h = size.height / (Number(s.zoom) || 1);
              if (Math.abs(h - (this.editorH ?? 0)) > 4) { this.editorH = h; cx.notify(); }
              if (this.pendingReveal && this.editorH) { const r = this.pendingReveal; this.pendingReveal = null; this.reveal(r.line, r.endLine, cx); }
            })
            .child(h_flex().size_full().min_h(0)
              .child(Editor.new(this.code).font_family(s.font_family ?? "JetBrains Mono").text_size(Number(s.font_size) || 13).flex_1().min_h(0).min_w(0))
              .child(this.ruler(Boolean(editingNow))))
            // Locked while an agent edits: a veil that shows the forbidden cursor.
            .when(Boolean(this.agentLock), (el) => el.child(div().id("lock-veil").absolute().inset_0().cursor_not_allowed()))
          : div().flex_1().p(12).text_size(12).text_color(D.muted).child(this.fileError || "Opening…"))
        // Footer: lines and language
        .child(h_flex().h(22).flex_none().px(10).gap(10).items_center().border_t(1).border_color(D.line).text_size(10.5).text_color(D.muted)
          .child(div().child(`${this.lines} lines`))
          .child(div().child((name.includes(".") ? name.split(".").pop() : "text").toUpperCase()))
          .child(div().flex_1())
          .child(div().child(this.agentLock ? `Read-only while ${this.agentLock} edits` : this.view === "agent" ? "Agent view · click the code to edit" : this.readonly ? "Read-only" : "UTF-8 · ⌘S to save"))));
  }
}
