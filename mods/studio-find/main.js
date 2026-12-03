import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex, InputState, Input, ScrollHandle } from "gpui-base";
import { spaces, panes, focused, exec, props, closeOverlay, theme, setShared, checking } from "herdr";
import { fileIcon } from "./fileicons.js";

// Find, IntelliJ style: one dialog with two modes, toggled by its header or Tab.
//   Files: every file of the shown space's repo (rg --files, else git ls-files),
//          fuzzy matched on the path, the file name counting most.
//   Text:  text in those files (rg, else git grep), fixed string, smart case.
// Enter (or a click) opens the result in the space's Neovim at that line,
// through shared "studio.nvim.req" (studio-tabs starts or reuses it).
// Opened by studio-tabs.find-files / find-text (⇧⇧ and ⌘⇧F) with props { mode }.
const icon = (name) => `mods/studio-rail/icons/${name}.svg`;
const MAX_FILES = 60000, SHOWN = 150, TEXT_MAX = 400;

const LIST = `cd "$1" || exit 3
depth=""; [ "$2" = repo ] || depth="--max-depth 5"
if command -v rg >/dev/null 2>&1; then rg --files --hidden --glob '!.git' $depth 2>/dev/null
elif [ "$2" = repo ]; then git ls-files -co --exclude-standard
else find . -maxdepth 5 -type f -not -path '*/.git/*' -not -path '*/node_modules/*' | sed 's|^\\./||'; fi | head -n ${MAX_FILES}`;

const GREP = `cd "$1" || exit 3
depth=""; [ "$2" = repo ] || depth="--max-depth 5"
if command -v rg >/dev/null 2>&1; then rg --line-number --column --no-heading --color never --smart-case --fixed-strings --hidden --glob '!.git' --max-count 30 --max-columns 300 --max-columns-preview $depth -- "$3" 2>/dev/null
elif [ "$2" = repo ]; then git grep -n --column -I -i -F -- "$3" 2>/dev/null
else grep -rnI -i -F -- "$3" . 2>/dev/null; fi | head -n ${TEXT_MAX}`;

function context() {
  const space = spaces().find((s) => s.active) ?? null, f = focused();
  const pane = f?.pane ? panes().find((p) => p.pane === f.pane) : null;
  return { space, cwd: pane?.cwd || f?.cwd || space?.folder || null, on: space?.machine ?? null };
}

// Subsequence match over the path; consecutive letters, word starts and the
// file name score higher. Returns { score, pos } or null.
function fuzzy(query, path) {
  const q = query.toLowerCase().replace(/\s+/g, ""), s = path.toLowerCase();
  if (!q) return { score: 0, pos: [] };
  const base = s.lastIndexOf("/") + 1;
  // Prefer a match that starts in the file name when the name holds all of it.
  const tryFrom = (start) => {
    let at = start, prev = -2, score = 0;
    const pos = [];
    for (const ch of q) {
      const i = s.indexOf(ch, at);
      if (i < 0) return null;
      let b = 1;
      if (i === prev + 1) b += 5;
      if (i === 0 || "/_-. ".includes(s[i - 1])) b += 3;
      if (i >= base) b += 2;
      score += b; pos.push(i); prev = i; at = i + 1;
    }
    return { score, pos };
  };
  const m = tryFrom(base) ?? tryFrom(0);
  if (!m) return null;
  if (s.slice(base).includes(q)) m.score += 12;
  if (s.slice(base).startsWith(q)) m.score += 6;
  m.score -= path.length * 0.03;
  return m;
}

// Text in runs, with the characters at `marks` (indexes) in `hi`.
function runs(text, marks, color, hi) {
  if (!marks.length) return [div().text_color(color).child(text)];
  const set = new Set(marks), out = [];
  let i = 0;
  while (i < text.length) {
    const on = set.has(i);
    let j = i;
    while (j < text.length && set.has(j) === on) j++;
    out.push(div().flex_none().text_color(on ? hi : color).when(on, (d) => d.font_semibold()).child(text.slice(i, j)));
    i = j;
  }
  return out;
}

export default class StudioFind extends View {
  init(p, cx) {
    this.mode = p?.mode === "text" ? "text" : "files";
    this.query = "";
    this.at = 0;
    this.files = null;      // repo-relative paths
    this.hits = [];         // text mode: { path, line, col, text }
    this.loading = false;
    this.error = null;
    this.seq = 0;
    this.scroll = ScrollHandle.new();
    this.handle = cx.focus_handle();
    this.input = InputState.new({ placeholder: this.placeholder() });
    this.input.on("change", (_e, cx) => { this.query = this.input.value(); this.at = 0; this.search(cx); cx.notify(); });
    this.input.on("submit", (_e, cx) => this.open(this.at));
    this.input.focus();
    cx.timer.after(400, () => this.input.focus());
    if (checking()) return;
    const ctx = context();
    this.space = ctx.space; this.on = ctx.on;
    cx.spawn(async (cx) => {
      if (!ctx.cwd) { this.error = "No folder in this space"; cx.notify(); return; }
      const top = await exec("git", ["rev-parse", "--show-toplevel"], { cwd: ctx.cwd, on: ctx.on }).catch(() => null);
      this.repo = top?.code === 0;
      this.root = this.repo ? top.stdout.trim() : ctx.cwd;
      cx.notify();
      await this.loadFiles(cx);
      if (this.mode === "text" && this.query) this.search(cx);
    });
  }

  placeholder() {
    return "Search this repo: a file name or path, or text (Tab switches)…";
  }

  async loadFiles(cx) {
    this.loading = true; cx.notify();
    try {
      const r = await exec("sh", ["-c", LIST, "find", this.root, this.repo ? "repo" : "folder"], { on: this.on, timeout: 20000 });
      if (r.code !== 0 && !r.stdout) throw new Error((r.stderr || `exit ${r.code}`).trim());
      this.files = r.stdout.split("\n").filter(Boolean).sort((a, b) => a.length - b.length || a.localeCompare(b));
    } catch (e) { this.error = `Could not list files: ${String(e).slice(0, 200)}`; this.files = []; }
    finally { this.loading = false; cx.notify(); }
  }

  setMode(mode, cx) {
    if (mode === this.mode) return;
    this.mode = mode; this.at = 0; this.hits = []; this.error = null;
    this.search(cx);
    this.input.focus();
    cx.notify();
  }

  // Text mode: rg after a short pause, newest query wins.
  search(cx) {
    if (this.mode !== "text") return;
    const q = this.query.trim(), seq = ++this.seq;
    if (q.length < 2 || !this.root) { this.hits = []; this.loading = false; return; }
    cx.spawn(async (cx) => {
      await cx.sleep(180);
      if (seq !== this.seq) return;
      this.loading = true; cx.notify();
      try {
        const r = await exec("sh", ["-c", GREP, "find", this.root, this.repo ? "repo" : "folder", q], { on: this.on, timeout: 20000 });
        if (seq !== this.seq) return;
        this.hits = r.stdout.split("\n").filter(Boolean).map((l) => {
          const m = /^(.*?):(\d+):(\d+):(.*)$/.exec(l) ?? /^(.*?):(\d+):()(.*)$/.exec(l);
          return m ? { path: m[1].replace(/^\.\//, ""), line: Number(m[2]), col: Number(m[3]) || 1, text: m[4] } : null;
        }).filter(Boolean);
        this.error = null;
      } catch (e) { if (seq === this.seq) this.error = String(e).slice(0, 200); }
      finally { if (seq === this.seq) { this.loading = false; cx.notify(); } }
    });
  }

  rows() {
    if (this.mode === "text") return this.hits.map((h) => ({ kind: "hit", ...h }));
    const q = this.query.trim();
    if (!this.files) return [];
    if (!q) return this.files.slice(0, SHOWN).map((path) => ({ kind: "file", path, pos: [] }));
    const out = [];
    for (const path of this.files) {
      const m = fuzzy(q, path);
      if (m) out.push({ kind: "file", path, pos: m.pos, score: m.score });
    }
    out.sort((a, b) => b.score - a.score);
    return out.slice(0, SHOWN);
  }

  open(i) {
    const r = this.list?.[i];
    if (!r || !this.root) return;
    setShared("studio.nvim.req", {
      at: Date.now(), path: `${this.root}/${r.path}`, line: r.line ?? 1, col: r.col ?? 1,
      root: this.root, space: this.space?.id,
    });
    closeOverlay(props()?.overlay);
  }

  close() { closeOverlay(props()?.overlay); }

  render(cx) {
    const t = theme();
    const list = this.list = this.rows();
    if (this.at >= list.length) this.at = Math.max(0, list.length - 1);
    const q = this.query.trim();

    const tab = (mode, label, hint) => h_flex().id(`mode-${mode}`).h(26).px(10).gap(6).items_center().rounded(6).cursor_pointer()
      .when(this.mode === mode, (el) => el.bg(t.selected).text_color(t.foreground))
      .when(this.mode !== mode, (el) => el.text_color(t.muted).hover((s) => s.bg(t.hover).text_color(t.foreground)))
      .on_click((_e, cx) => this.setMode(mode, cx))
      .child(div().text_size(12.5).font_semibold().child(label))
      .child(div().text_size(10.5).text_color(t.dim).child(hint));

    const fileRow = (r, i) => {
      const slash = r.path.lastIndexOf("/"), name = r.path.slice(slash + 1), dir = slash > 0 ? r.path.slice(0, slash) : "";
      const nameMarks = r.pos.filter((p) => p > slash).map((p) => p - slash - 1);
      const dirMarks = r.pos.filter((p) => p < slash);
      return h_flex().id(`r-${i}`).h(28).flex_none().px(10).gap(8).items_center().rounded(6).cursor_pointer()
        .when(i === this.at, (el) => el.bg(t.selected))
        .when(i !== this.at, (el) => el.hover((s) => s.bg(t.hover)))
        .on_click(() => this.open(i))
        .child(fileIcon(name))
        .child(h_flex().flex_none().text_size(13).children(runs(name, nameMarks, t.foreground, t.accent)))
        .when(Boolean(dir), (el) => el.child(h_flex().flex_1().min_w(0).overflow_hidden().text_size(11.5).children(runs(dir, dirMarks, t.dim, t.accent))));
    };

    const hitRow = (r, i) => {
      const name = r.path.split("/").pop();
      const text = r.text.replace(/\t/g, "  ");
      const shown = text.trimStart();
      const at = shown.toLowerCase().indexOf(q.toLowerCase());
      const marks = at >= 0 ? Array.from({ length: q.length }, (_, k) => at + k) : [];
      return h_flex().id(`r-${i}`).h(28).flex_none().px(10).gap(8).items_center().rounded(6).cursor_pointer()
        .when(i === this.at, (el) => el.bg(t.selected))
        .when(i !== this.at, (el) => el.hover((s) => s.bg(t.hover)))
        .on_click(() => this.open(i))
        .child(fileIcon(name))
        .child(h_flex().flex_1().min_w(0).overflow_hidden().text_size(12.5).font_family("JetBrains Mono").children(runs(shown.slice(0, 220), marks, t.foreground, t.accent)))
        .child(div().flex_none().max_w(260).truncate().text_size(11.5).text_color(t.dim).child(`${r.path}:${r.line}`));
    };

    const empty = this.error ? this.error
      : this.loading && !list.length ? (this.mode === "text" ? "Searching…" : "Listing files…")
      : this.mode === "text" ? (q.length < 2 ? "Type at least 2 characters to search text in files" : "No text found")
      : (this.files?.length ? "No file matches" : "No files");

    return v_flex().id("studio-find").track_focus(this.handle).size_full().min_h(0).bg(t.popover).text_color(t.foreground)
      .on_key_down((e, cx) => {
        const k = e.key, n = list.length;
        if (k === "escape") return this.close();
        if (k === "tab") this.setMode(this.mode === "files" ? "text" : "files", cx);
        else if (k === "down" && n) this.at = (this.at + 1) % n;
        else if (k === "up" && n) this.at = (this.at + n - 1) % n;
        else if (k === "pagedown" && n) this.at = Math.min(n - 1, this.at + 10);
        else if (k === "pageup" && n) this.at = Math.max(0, this.at - 10);
        else return;
        if (k !== "tab") this.scroll.scroll_to_item(this.at);
        cx.stop_propagation();
        cx.notify();
      })
      // Header: mode toggle and where it searches
      .child(h_flex().h(42).flex_none().px(10).gap(4).items_center().border_b(1).border_color(t.border)
        .child(h_flex().p(2).gap(2).rounded(8).bg(t.background)
          .child(tab("files", "Files", "⇧⇧"))
          .child(tab("text", "Text", "⌘⇧F")))
        .child(div().flex_1())
        .when(this.loading, (el) => el.child(svg(icon("spinner")).size(13).text_color(t.dim).spin(900)))
        .child(div().max_w(320).truncate().text_size(11).text_color(t.dim).child(this.root ? this.root.replace(/^\/Users\/[^/]+/, "~") : ""))
        .child(div().id("find-esc").ml(6).px(6).py(2).rounded(5).text_size(11).text_color(t.dim).cursor_pointer()
          .hover((s) => s.bg(t.hover).text_color(t.foreground)).on_click(() => this.close()).child("Esc")))
      // Query
      .child(h_flex().h(38).flex_none().mx(10).mt(8).px(10).gap(8).items_center().rounded(8).border_1().border_color(t.accent).bg(t.background)
        .child(svg(icon("search")).size(15).text_color(t.dim))
        .child(Input.new(this.input).flex_1().h_full().text_size(13).text_color(t.foreground)))
      // Results
      .child(div().flex_1().min_h(0).relative().mt(6)
        .child(v_flex().id("find-list").absolute().inset_0().px(6).pb(6).overflow_y_scroll().track_scroll(this.scroll)
          .children(list.map((r, i) => (r.kind === "hit" ? hitRow(r, i) : fileRow(r, i))))
          .when(!list.length, (el) => el.child(div().p(12).text_size(12.5).text_color(t.muted).child(empty)))))
      // Footer
      .child(h_flex().h(28).flex_none().px(12).gap(14).items_center().border_t(1).border_color(t.border).text_size(11).text_color(t.dim)
        .child(div().child("↑↓ move"))
        .child(div().child("Enter open in Neovim"))
        .child(div().child("Tab Files / Text"))
        .child(div().flex_1())
        .when(this.mode === "files" && Boolean(this.files), (el) => el.child(div().child(`${this.files.length.toLocaleString()} files`)))
        .when(this.mode === "text" && this.hits.length > 0, (el) => el.child(div().child(this.hits.length >= TEXT_MAX ? `first ${TEXT_MAX} matches` : `${this.hits.length} matches`))));
  }
}
