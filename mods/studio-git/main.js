import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex, InputState, Input, Scrollbar, v_virtual_list } from "gpui-base";
import { spaces, panes, focused, exec, readTextFile, watchFolder, settings, window, run, checking, theme, nextCommand } from "herdr";
import { syntaxColors, langForPath, buildStyledRuns } from "./syntax.js";
import { fileIcon, folderIcon } from "./fileicons.js";
import { LOG_ARGS, ROW_H, parseLog, layoutGraph, graphCell, refLabels } from "./graph.js";

// "Git" bottom tool window: changed files and a commit box on the left, the
// selected file's diff (Unified or Split, Dracula colors, syntax highlighted)
// on the right.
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
let GH = {};
const diffPalette = () => ({
  addBg: alpha(D.green, "14"), addGutterBg: alpha(D.green, "24"), addWordBg: alpha(D.green, "45"), addSign: D.green, addNum: alpha(D.green, "aa"),
  delBg: alpha(D.red, "16"), delGutterBg: alpha(D.red, "26"), delWordBg: alpha(D.red, "50"), delSign: D.red, delNum: alpha(D.red, "aa"),
  hunkBg: alpha(D.accent, "14"), hunkGutterBg: alpha(D.accent, "26"), hunkText: D.muted, hunkAccent: D.accent,
  emptyBg: D.chrome, headerBg: D.chrome, statAdd: D.green, statDel: D.red, statNil: D.sel,
});
const status = () => ({
  M: { label: "Modified", color: D.cyan },
  A: { label: "Added", color: D.green },
  D: { label: "Deleted", color: D.red },
  U: { label: "Conflict", color: D.pink },
  N: { label: "Untracked", color: D.orange },
});
let STATUS = {};

function location() {
  const space = spaces().find((s) => s.active), f = focused();
  const pane = f?.pane ? panes().find(p => p.pane === f.pane) : null;
  const on = f?.pane === null ? (f.terminal?.includes("/") ? f.terminal.split("/")[0] : null) : space?.machine ?? null;
  return { cwd: pane?.cwd || f?.cwd || space?.folder, on };
}
const key = () => JSON.stringify(location());
const READ = ["--no-optional-locks", "-c", "core.fsmonitor=false", "-c", "diff.autoRefreshIndex=false"];
const countLines = (text) => text ? text.split("\n").length - Number(text.endsWith("\n")) : 0;
const wideGlyph = /[\p{Ideographic}\p{Emoji_Presentation}\p{Extended_Pictographic}\u1100-\u115f\u2e80-\ua4cf\uac00-\ud7a3\ufe10-\ufe19\ufe30-\ufe6f\uff01-\uff60\uffe0-\uffe6]/gu;

function displayColumns(text) {
  let columns = text.length;
  for (const glyph of text.match(wideGlyph) ?? []) {
    if (glyph.length === 1) columns++;
  }
  return columns;
}



const diffFontSize = () => Math.max(11, Math.min(13, (Number(settings().font_size) || 13) - 1));
const rowHeight = (size) => Math.ceil(size * 1.67);
const charWidth = (size) => size * 0.62;
const untab = (text) => text.replace(/[^\t]*\t/g, (s) => s.slice(0, -1).padEnd((s.length - 1) - (s.length - 1) % 4 + 4));

// Fast word-level inline diff for paired deleted/added lines.
function inlineDiff(oldText, newText) {
  if (!oldText || !newText || oldText === newText) return null;
  if (oldText.length > 400 || newText.length > 400) return null;
  const a = oldText.match(/\w+|\s+|[^\w\s]+/g) ?? [];
  const b = newText.match(/\w+|\s+|[^\w\s]+/g) ?? [];
  if (!a.length || !b.length) return null;

  let start = 0;
  const minLen = Math.min(a.length, b.length);
  while (start < minLen && a[start] === b[start]) start++;
  let endA = a.length - 1, endB = b.length - 1;
  while (endA >= start && endB >= start && a[endA] === b[endB]) { endA--; endB--; }

  const midA = a.slice(start, endA + 1);
  const midB = b.slice(start, endB + 1);
  const segA = [], segB = [];
  const push = (arr, text, hl) => {
    if (!text) return;
    const prev = arr[arr.length - 1];
    if (prev && prev.hl === hl) prev.text += text;
    else arr.push({ text, hl });
  };

  const prefix = a.slice(0, start).join("");
  const suffix = a.slice(endA + 1).join("");
  push(segA, prefix, false);
  push(segB, prefix, false);

  if (midA.length <= 70 && midB.length <= 70 && midA.length > 0 && midB.length > 0) {
    const m = midA.length, n = midB.length;
    const dp = Array.from({ length: m + 1 }, () => new Uint16Array(n + 1));
    for (let i = m - 1; i >= 0; i--) {
      for (let j = n - 1; j >= 0; j--) {
        dp[i][j] = midA[i] === midB[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
      }
    }
    let i = 0, j = 0;
    while (i < m && j < n) {
      if (midA[i] === midB[j]) {
        push(segA, midA[i], false);
        push(segB, midB[j], false);
        i++; j++;
      } else if (dp[i + 1][j] >= dp[i][j + 1]) {
        push(segA, midA[i++], true);
      } else {
        push(segB, midB[j++], true);
      }
    }
    while (i < m) push(segA, midA[i++], true);
    while (j < n) push(segB, midB[j++], true);
  } else {
    push(segA, midA.join(""), true);
    push(segB, midB.join(""), true);
  }

  push(segA, suffix, false);
  push(segB, suffix, false);

  // Skip inline highlight when the whole line is effectively rewritten (GitHub behavior).
  const hlA = segA.reduce((s, x) => s + (x.hl ? x.text.length : 0), 0);
  const hlB = segB.reduce((s, x) => s + (x.hl ? x.text.length : 0), 0);
  if (hlA > oldText.length * 0.75 && hlB > newText.length * 0.75) return null;
  if (hlA === 0 && hlB === 0) return null;
  return { a: segA, b: segB };
}

// Parse unified diff lines into dual-numbered rows with inline word diffs, syntax runs, plus split rows.
function parseDiff(lines, lang = "plain") {
  let oldNum = 0, newNum = 0;
  const unified = [];

  for (const line of lines) {
    const match = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@(.*)$/.exec(line);
    if (match) {
      oldNum = +match[1];
      newNum = +match[2];
      const rangeEnd = line.indexOf("@@", 2);
      const header = rangeEnd > 0 ? line.slice(0, rangeEnd + 2) : line;
      const ctx = match[3] ?? "";
      unified.push({ kind: "@", text: line, header, ctx });
      continue;
    }
    const kind = line[0];
    if (kind === "-") {
      unified.push({ kind: "-", oldNum: oldNum++, newNum: null, text: untab(line.slice(1)) });
    } else if (kind === "+") {
      unified.push({ kind: "+", oldNum: null, newNum: newNum++, text: untab(line.slice(1)) });
    } else if (kind === " ") {
      unified.push({ kind: " ", oldNum: oldNum++, newNum: newNum++, text: untab(line.slice(1)) });
    } else if (line.startsWith("\\ No newline")) {
      unified.push({ kind: "\\", oldNum: null, newNum: null, text: line });
    } else {
      unified.push({ kind: "", oldNum: null, newNum: null, text: line });
    }
  }

  // Pair consecutive '-' and '+' runs for word-level highlights and split alignment.
  const split = [];
  let i = 0;
  while (i < unified.length) {
    const row = unified[i];
    if (row.kind === "-") {
      const dels = [], adds = [];
      while (i < unified.length && unified[i].kind === "-") dels.push(unified[i++]);
      while (i < unified.length && unified[i].kind === "+") adds.push(unified[i++]);
      const pairs = dels.length <= 25 && adds.length <= 25 ? Math.min(dels.length, adds.length) : 0;
      for (let p = 0; p < pairs; p++) {
        const d = inlineDiff(dels[p].text, adds[p].text);
        if (d) {
          dels[p].segs = d.a;
          adds[p].segs = d.b;
        }
      }
      const maxLen = Math.max(dels.length, adds.length);
      for (let k = 0; k < maxLen; k++) {
        split.push({ kind: "pair", left: dels[k] ?? null, right: adds[k] ?? null });
      }
    } else if (row.kind === "+") {
      split.push({ kind: "pair", left: null, right: row });
      i++;
    } else if (row.kind === "@") {
      split.push(row);
      i++;
    } else {
      split.push({ kind: "pair", left: row, right: row });
      i++;
    }
  }

  // Precompute syntax-highlighted runs (merged with word-diff highlights) once per load.
  for (const row of unified) {
    if (row.kind === "+" || row.kind === "-" || row.kind === " ") {
      row.runs = buildStyledRuns(row.text, lang, row.segs);
    }
  }

  return { unified, split };
}


function statBlocks(add, del) {
  const total = add + del, squares = 5;
  let green = 0, red = 0;
  if (total > 0) {
    if (add > 0 && del === 0) green = Math.min(squares, Math.max(1, add));
    else if (del > 0 && add === 0) red = Math.min(squares, Math.max(1, del));
    else { green = Math.max(1, Math.min(squares - 1, Math.round((add / total) * squares))); red = Math.max(1, squares - green); }
  }
  const blocks = [];
  for (let i = 0; i < squares; i++) blocks.push(i < green ? GH.statAdd : i < green + red ? GH.statDel : GH.statNil);
  return h_flex().gap(2).items_center().flex_none().children(blocks.map((c) => div().size(7).rounded(1.5).bg(c)));
}

export default class StudioGit extends View {
  init(_props, cx) {
    this.files = []; this.unified = []; this.split = []; this.longest = 0; this.gutterChars = 3;
    this.message = ""; this.branch = null;
    this.mode = localStorage.getItem("diffMode") === "split" ? "split" : "unified";
    this.listMode = localStorage.getItem("listMode") === "tree" ? "tree" : "list";
    this.collapsed = new Set();
    this.scrollX = 0;
    // The Log view: commit graph of every branch.
    this.view = localStorage.getItem("gitView") === "log" ? "log" : "changes";
    this.log = { rows: [], maxLanes: 1, root: null, at: 0 };
    this.branches = []; this.remotes = [];
    this.input = InputState.new({ placeholder: "Commit message" });
    this.input.on("change", (_e, cx) => {
      const had = Boolean(this.message.trim());
      this.message = this.input.value();
      if (had !== Boolean(this.message.trim())) cx.notify();
    });
    this.input.on("submit", (_e, cx) => this.commit(cx));
    this.input.on("focus", (_e, cx) => { this.typing = true; cx.notify(); });
    this.input.on("blur", (_e, cx) => { this.typing = false; cx.notify(); });
    this.refresh(cx);
    if (checking()) return;
    // Keys and the palette: studio-git.split / unified / tree / list / scroll-left / scroll-right.
    cx.spawn(async (cx) => {
      for (;;) {
        const c = await nextCommand();
        if (c === "split" || c === "unified") this.setMode(c, cx);
        else if (c === "tree" || c === "list") this.setListMode(c, cx);
        else if (c === "scroll-right") this.scrollBy(200, cx);
        else if (c === "scroll-left") this.scrollBy(-200, cx);
        else if (c === "log" || c === "changes") this.setView(c, cx);
        cx.notify();
      }
    });
    cx.timer.every(1000, (cx) => {
      if (window()?.active === false || this.loading || this.busy) return;
      if (Date.now() >= (this.pollAt ?? 0) || (this.dirtyAt && Date.now() >= this.dirtyAt)) this.refresh(cx);
    });
  }

  async close() { this.watchHandle?.cancel(); this.input?.release(); }

  watch(root, cx) {
    if (this.on || this.watching === root) return;
    this.watchHandle?.cancel();
    this.watching = root;
    cx.spawn(async (cx) => {
      try {
        while (this.watching === root) {
          this.watchHandle = watchFolder(root);
          const paths = await this.watchHandle;
          if (paths.length && this.watching === root) { this.dirtyAt = Date.now() + 500; cx.notify(); }
        }
      } catch { if (this.watching === root) this.watching = null; }
    });
  }

  refresh(cx, force = false) {
    const { cwd, on } = location(), next = key();
    if (next !== this.ctxKey) {
      this.ctxKey = next; this.root = null; this.files = []; this.open = null; this.closed = false; this.branch = null;
      this.setLines([]); this.error = null; this.note = null; this.loading = false;
    } else if ((this.loading || this.busy) && !force) return;
    this.dirtyAt = 0;
    this.pollAt = Date.now() + 10000;
    if (!cwd) { cx.notify(); return; }
    this.loading = true;
    const ctx = next;
    cx.spawn(async (cx) => {
      try {
        const top = await exec("git", ["rev-parse", "--show-toplevel"], { cwd, on });
        if (ctx !== this.ctxKey) return;
        if (top.code !== 0) { this.root = null; this.branch = null; this.files = []; this.setLines([]); this.open = null; this.error = "Not a git repository"; return; }
        const root = top.stdout.trim(), git = (args) => exec("git", [...READ, ...args], { cwd: root, on });
        this.watch(root, cx);
        const [status, head, branch] = await Promise.all([
          git(["status", "--porcelain=v1", "-z", "--no-renames", "--untracked-files=all"]),
          git(["rev-parse", "--verify", "HEAD"]),
          git(["rev-parse", "--abbrev-ref", "HEAD"]),
        ]);
        if (ctx !== this.ctxKey) return;
        if (status.code !== 0) throw new Error(status.stderr);
        const hasHead = head.code === 0;
        const entries = status.stdout.split("\0").filter(Boolean), shown = entries.slice(0, 1000);
        const tracked = shown.some((entry) => !entry.startsWith("??"));
        const stats = {};
        const results = !tracked ? [] : hasHead ? [await git(["diff", "HEAD", "--numstat", "-z", "--no-renames"])] : [await git(["diff", "--cached", "--numstat", "-z", "--no-renames"]), await git(["diff", "--numstat", "-z", "--no-renames"])];
        for (const result of results) {
          if (result.code !== 0) throw new Error(result.stderr);
          for (const entry of result.stdout.split("\0")) {
            const [a, d, ...parts] = entry.split("\t");
            if (!parts.length) continue;
            const path = parts.join("\t"), old = stats[path] ?? { add: 0, del: 0 };
            stats[path] = { add: old.add + (Number(a) || 0), del: old.del + (Number(d) || 0), binary: a === "-" };
          }
        }
        const files = shown.map((entry) => {
          const xy = entry.slice(0, 2), path = entry.slice(3), fresh = xy === "??";
          const s = xy.includes("U") || xy === "AA" || xy === "DD" ? "U" : fresh ? "N" : xy.includes("D") ? "D" : xy.includes("A") ? "A" : "M";
          return { path, status: s, fresh, ...(stats[path] ?? { add: 0, del: 0 }) };
        });
        if (ctx !== this.ctxKey) return;
        this.root = root; this.on = on; this.hasHead = hasHead; this.files = files; this.limited = entries.length > 1000; this.error = null;
        this.branch = branch.code === 0 ? branch.stdout.trim() : null;
        if (this.open && !files.some((f) => f.path === this.open)) { this.open = null; this.setLines([]); }
        if (!this.open && !this.closed && files.length) this.open = files[0].path;
        if (this.open) {
          try { await this.load(this.open, ctx); }
          catch { if (ctx === this.ctxKey) this.setLines(["Cannot preview this diff (too large or unreadable)"]); }
        }
      } catch (e) { if (ctx === this.ctxKey) this.error = String(e); }
      finally { if (ctx === this.ctxKey) this.loading = false; cx.notify(); }
    });
  }

  async load(path, ctx) {
    const file = this.files.find((f) => f.path === path), root = this.root, on = this.on;
    if (!file) return;
    let lines;
    if (file.fresh || (!this.hasHead && file.status === "A")) {
      const text = await readTextFile(`${root}/${path}`, { on }).catch(() => null);
      if (text === null) lines = ["Cannot preview this file (binary, too large, or unreadable)"];
      else if (text.includes("\0")) lines = ["Binary file · no text diff"];
      else {
        file.add = countLines(text);
        lines = [`@@ -0,0 +1,${file.add} @@`, ...text.slice(0, 400000).replace(/\n$/, "").split("\n").slice(0, 1500).map((l) => `+${l}`)];
      }
    } else {
      const r = await exec("git", [...READ, "diff", ...(this.hasHead ? ["HEAD"] : []), "--no-ext-diff", "--no-textconv", "--no-color", "--", path], { cwd: root, on });
      if (r.code !== 0) throw new Error(r.stderr);
      const all = r.stdout.replace(/\n$/, "").split("\n"), first = all.findIndex((l) => l.startsWith("@@"));
      lines = first < 0 ? [file.binary ? "Binary file changed" : "No text diff available"] : all.slice(first);
    }
    if (ctx === this.ctxKey && this.open === path) this.setLines(lines.slice(0, 1500).map((line) => line.length > 4000 ? line.slice(0, 4000) + "… (line truncated)" : line), path);
  }

  setLines(lines, path = this.open) {
    const { unified, split } = parseDiff(lines, langForPath(path));
    this.unified = unified; this.split = split;
    this.longest = Math.max(0, ...unified.map((row) => displayColumns(row.text)));
    const maxLine = Math.max(0, ...unified.map((r) => Math.max(r.oldNum ?? 0, r.newNum ?? 0)));
    this.gutterChars = Math.max(3, String(maxLine).length);
  }

  pick(path, cx) {
    this.open = this.open === path ? null : path;
    this.scrollX = 0;
    this.closed = !this.open;
    this.note = null;
    this.setLines([]);
    const ctx = this.ctxKey;
    if (this.open) cx.spawn(async (cx) => {
      try { await this.load(path, ctx); }
      catch (e) { if (ctx === this.ctxKey && this.open === path) this.note = `Cannot preview this diff: ${e}`; }
      cx.notify();
    });
    cx.notify();
  }

  setMode(mode, cx) {
    if (this.mode === mode) return;
    this.mode = mode;
    this.scrollX = 0;
    localStorage.setItem("diffMode", mode);
    cx.notify();
  }

  commit(cx) {
    if (!this.message.trim() || !this.root || this.busy || this.loading || this.ctxKey !== key() || !this.files.length) return;
    const root = this.root, on = this.on, ctx = this.ctxKey, message = this.message.trim();
    this.busy = true; this.note = null;
    cx.spawn(async (cx) => {
      try {
        for (const args of [["add", "-A"], ["commit", "-m", message]]) {
          const r = await exec("git", args, { cwd: root, on });
          if (r.code !== 0) throw new Error((r.stderr || r.stdout).trim());
        }
        if (ctx === this.ctxKey) { this.message = ""; this.input.set_value(""); this.closed = false; this.note = "Committed"; }
      } catch (e) { if (ctx === this.ctxKey) this.note = `Commit failed: ${e}`; }
      finally { this.busy = false; this.refresh(cx, true); cx.notify(); }
    });
    cx.notify();
  }

  colWidth(size) { return Math.ceil(this.gutterChars * charWidth(size)) + 12; }

  // The code of a line, moved by the shared horizontal scroll inside its own
  // clipped cell, so line numbers stay put and both split sides move together.
  code(row, hl, syn) {
    const inner = row.runs
      ? h_flex().absolute().top(0).bottom(0).left(-this.scrollX).items_center().whitespace_nowrap()
        .children(row.runs.map((r) => div().flex_none()
          .when(Boolean(r.kind && syn[r.kind]), (e) => e.text_color(syn[r.kind]))
          .when(r.hl && Boolean(hl), (e) => e.bg(hl).rounded(2))
          .child(r.text)))
      : div().absolute().top(0).bottom(0).left(-this.scrollX).flex().items_center().whitespace_nowrap().child(row.text || " ");
    return div().flex_1().min_w(0).h_full().relative().overflow_hidden().child(inner);
  }

  // Width of the code area beside the gutters, and how far it can scroll.
  codeGeometry(size) {
    const colW = this.colWidth(size), w = this.diffW || 0;
    const codeW = this.mode === "split" ? Math.max(40, w / 2 - colW - 16 - 8 - 1) : Math.max(40, w - colW * 2 - 18 - 10);
    const contentW = this.longest * charWidth(size) + 24;
    return { codeW, contentW, maxX: Math.max(0, contentW - codeW) };
  }

  scrollBy(dx, cx) {
    const { maxX } = this.codeGeometry(diffFontSize());
    const next = Math.max(0, Math.min(maxX, this.scrollX + dx));
    if (next !== this.scrollX) { this.scrollX = next; cx.notify(); }
  }

  // A thin horizontal scrollbar under one code area; drag the thumb or click the track.
  hbar(id, left, width, geo) {
    const thumbW = Math.max(24, width * (geo.codeW / geo.contentW));
    const travel = Math.max(1, width - thumbW);
    const thumbX = geo.maxX ? (this.scrollX / geo.maxX) * travel : 0;
    return div().id(`hbar-${id}`).absolute().bottom(1).left(left).w(width).h(8)
      .on_mouse_down("left", (e, cx) => {
        cx.stop_propagation();
        const zoom = Number(settings().zoom) || 1, x = (e.local_position?.x ?? 0) / zoom;
        if (x < thumbX || x > thumbX + thumbW) this.scrollX = Math.max(0, Math.min(geo.maxX, ((x - thumbW / 2) / travel) * geo.maxX));
        this.drag = { from: e.position.x / zoom, start: this.scrollX, ratio: geo.maxX / travel };
        cx.notify();
      })
      .child(div().absolute().top(2).left(thumbX).w(thumbW).h(4).rounded(2).bg(alpha(D.fg, "40")).hover((s) => s.bg(alpha(D.fg, "70"))));
  }

  hunkRow(row, gutterW, size) {
    return h_flex().w_full().h(rowHeight(size)).flex_none().items_center().bg(GH.hunkBg)
      .child(div().w(gutterW).h_full().flex_none().flex().items_center().justify_center().bg(GH.hunkGutterBg).border_r(1).border_color(D.line).text_color(GH.hunkAccent).child("⋯"))
      .child(h_flex().flex_1().min_w(0).px(10).gap(6).items_center()
        .child(div().flex_none().text_color(GH.hunkAccent).child(row.header ?? row.text))
        .when(Boolean(row.ctx?.trim()), (e) => e.child(div().flex_1().min_w(0).truncate().text_color(GH.hunkText).child(row.ctx))));
  }

  look(row) {
    const add = row?.kind === "+", del = row?.kind === "-";
    return {
      bg: add ? GH.addBg : del ? GH.delBg : null,
      gutter: add ? GH.addGutterBg : del ? GH.delGutterBg : D.bg,
      num: add ? GH.addNum : del ? GH.delNum : D.muted,
      sign: add ? GH.addSign : del ? GH.delSign : D.muted,
      hl: add ? GH.addWordBg : del ? GH.delWordBg : null,
      mark: add ? "+" : del ? "-" : " ",
    };
  }

  unifiedRow(row, syn, size) {
    const colW = this.colWidth(size);
    if (row.kind === "@") return this.hunkRow(row, colW * 2, size);
    const l = this.look(row);
    return h_flex().w_full().h(rowHeight(size)).flex_none().items_center().when(Boolean(l.bg), (e) => e.bg(l.bg))
      .child(div().w(colW).h_full().flex_none().flex().items_center().justify_end().pr(6).bg(l.gutter).text_color(l.num).text_size(size - 1).child(row.oldNum != null ? String(row.oldNum) : ""))
      .child(div().w(colW).h_full().flex_none().flex().items_center().justify_end().pr(6).bg(l.gutter).border_r(1).border_color(D.line).text_color(l.num).text_size(size - 1).child(row.newNum != null ? String(row.newNum) : ""))
      .child(div().w(18).h_full().flex_none().flex().items_center().justify_center().text_color(l.sign).child(l.mark))
      .child(div().flex_1().min_w(0).h_full().flex().items_center().pr(10).when(row.kind === "\\", (e) => e.text_color(D.muted)).child(this.code(row, l.hl, syn)));
  }

  splitCell(row, side, syn, size, colW) {
    if (!row) return h_flex().flex_1().min_w(0).h_full().bg(GH.emptyBg).child(div().w(colW).h_full().flex_none().border_r(1).border_color(D.line));
    const l = this.look(row), num = side === "left" ? row.oldNum : row.newNum;
    return h_flex().flex_1().min_w(0).h_full().items_center().overflow_hidden().when(Boolean(l.bg), (e) => e.bg(l.bg))
      .child(div().w(colW).h_full().flex_none().flex().items_center().justify_end().pr(6).bg(l.gutter).border_r(1).border_color(D.line).text_color(l.num).text_size(size - 1).child(num != null ? String(num) : ""))
      .child(div().w(16).h_full().flex_none().flex().items_center().justify_center().text_color(l.sign).child(l.mark))
      .child(div().flex_1().min_w(0).h_full().flex().items_center().pr(8).child(this.code(row, l.hl, syn)));
  }

  splitRow(row, syn, size) {
    const colW = this.colWidth(size);
    if (row.kind === "@") return this.hunkRow(row, colW, size);
    return h_flex().w_full().h(rowHeight(size)).flex_none().items_center()
      .child(this.splitCell(row.left, "left", syn, size, colW).border_r(1).border_color(D.line))
      .child(this.splitCell(row.right, "right", syn, size, colW));
  }

  fileRow(f, depth, showDir) {
    const parts = f.path.split("/"), name = parts.pop(), on = this.open === f.path, st = STATUS[f.status] ?? STATUS.M;
    return h_flex().id(`file-${f.path}`).h(24).flex_none().pl(8 + depth * 14).pr(8).gap(6).items_center().rounded(5).cursor_pointer()
      .when(on, (e) => e.bg(D.sel)).hover((s) => s.bg(D.hover)).tooltip(`${st.label}: ${f.path}`)
      .on_click((_e, cx) => this.pick(f.path, cx))
      .child(fileIcon(name))
      .child(h_flex().flex_1().min_w(0).gap(5).items_center().text_size(12)
        .child(div().flex_none().text_color(st.color).when(on, (e) => e.font_semibold()).child(name))
        .when(showDir && parts.length > 0, (e) => e.child(div().min_w(0).truncate().text_size(11).text_color(D.muted).child(parts.join("/")))))
      .when(f.add > 0, (e) => e.child(div().flex_none().text_size(10.5).text_color(GH.statAdd).child(`+${f.add}`)))
      .when(f.del > 0, (e) => e.child(div().flex_none().text_size(10.5).text_color(GH.statDel).child(`−${f.del}`)));
  }

  // Changed files grouped by folder; a folder holding only one folder joins it
  // ("crates/server/src"), as IntelliJ compacts middle packages.
  treeRows() {
    const root = { dirs: new Map(), files: [] };
    for (const f of this.files) {
      const parts = f.path.split("/");
      parts.pop();
      let node = root, at = "";
      for (const part of parts) {
        at = at ? `${at}/${part}` : part;
        if (!node.dirs.has(part)) node.dirs.set(part, { name: part, path: at, dirs: new Map(), files: [] });
        node = node.dirs.get(part);
      }
      node.files.push(f);
    }
    const compact = (d) => {
      while (!d.files.length && d.dirs.size === 1) {
        const child = [...d.dirs.values()][0];
        d = { name: `${d.name}/${child.name}`, path: child.path, dirs: child.dirs, files: child.files };
      }
      return d;
    };
    const count = (d) => d.files.length + [...d.dirs.values()].reduce((n, c) => n + count(c), 0);
    const out = [];
    const walk = (node, depth) => {
      for (const raw of [...node.dirs.values()].sort((a, b) => a.name.localeCompare(b.name))) {
        const d = compact(raw), open = !this.collapsed.has(d.path);
        out.push(h_flex().id(`dir-${d.path}`).h(24).flex_none().pl(8 + depth * 14).pr(8).gap(5).items_center().rounded(5).cursor_pointer()
          .hover((s) => s.bg(D.hover))
          .on_click((_e, cx) => { if (open) this.collapsed.add(d.path); else this.collapsed.delete(d.path); cx.notify(); })
          .child(svg(icon(open ? "chevron-down" : "chevron-right")).size(11).flex_none().text_color(D.muted))
          .child(folderIcon(d.name.split("/").pop(), open))
          .child(div().flex_1().min_w(0).truncate().text_size(12).text_color(D.fg).child(d.name))
          .child(div().flex_none().text_size(10.5).text_color(D.muted).child(String(count(d)))));
        if (open) walk(d, depth + 1);
      }
      for (const f of [...node.files].sort((a, b) => a.path.localeCompare(b.path))) out.push(this.fileRow(f, depth, false));
    };
    walk(root, 0);
    return out;
  }

  setListMode(mode, cx) {
    this.listMode = mode;
    localStorage.setItem("listMode", mode);
    cx.notify();
  }

  setView(view, cx) {
    this.view = view;
    localStorage.setItem("gitView", view);
    if (view === "log") this.refreshLog(cx);
    cx.notify();
  }

  // Git in the Log view's repo (found on its own, so the graph doesn't wait for the Changes scan).
  git(args, timeout) { return exec("git", args, { cwd: this.logRoot ?? this.root, on: this.logOn ?? this.on, timeout }); }

  // Load the graph (optionally fetching every remote first).
  // From render, no notify before the task: a notify there swallows the spawn.
  refreshLog(cx, fetchFirst = false, fromRender = false) {
    if (this.logLoading) return;
    const { cwd, on } = location(), ctx = key();
    if (!cwd) return;
    this.logLoading = true;
    this.logCtx = ctx;
    if (fetchFirst) this.logNote = "Fetching…";
    if (!fromRender) cx.notify();
    cx.spawn(async (cx) => {
      let root = null;
      try {
        const top = await exec("git", ["rev-parse", "--show-toplevel"], { cwd, on }).catch(() => null);
        if (top?.code !== 0) { this.logRoot = null; this.branches = []; this.remotes = []; this.selected = null; this.detail = null; this.log = { rows: [], maxLanes: 1, root: null, at: Date.now() }; this.logError = "Not a git repository"; return; }
        root = top.stdout.trim();
        if (root !== this.logRoot) { this.selected = null; this.detail = null; this.branchMenu = false; }
        this.logRoot = root; this.logOn = on;
        if (fetchFirst) {
          const f = await this.git(["fetch", "--all", "--prune"], 120000);
          this.logNote = f.code === 0 ? "Fetched" : `Fetch failed: ${(f.stderr || f.stdout).trim().split("\n").pop()}`;
        }
        const [remotes, heads, log] = await Promise.all([
          this.git(["remote"]),
          this.git(["for-each-ref", "--format=%(refname:short)%09%(HEAD)", "refs/heads"]),
          this.git(LOG_ARGS, 60000),
        ]);
        if (root !== this.logRoot) return;
        this.remotes = remotes.stdout.split("\n").map((r) => r.trim()).filter(Boolean);
        this.branches = heads.stdout.split("\n").filter(Boolean).map((l) => { const [name, head] = l.split("\t"); return { name, current: head === "*" }; });
        if (log.code !== 0) throw new Error(log.stderr.trim() || "git log failed");
        const rows = layoutGraph(parseLog(log.stdout, this.remotes));
        this.log = { rows, maxLanes: Math.min(14, Math.max(1, ...rows.map((r) => r.width))), root, at: Date.now() };
        this.logError = null;
      } catch (e) { this.logError = String(e); }
      finally { this.logLoading = false; cx.notify(); }
    });
  }

  selectCommit(row, cx) {
    const hash = row.commit.hash;
    this.selected = this.selected === hash ? null : hash;
    this.detail = null;
    cx.notify();
    if (!this.selected) return;
    cx.spawn(async (cx) => {
      const [info, files] = await Promise.all([
        this.git(["show", "-s", "--format=%an <%ae>%x1f%ad%x1f%B", "--date=format:%Y-%m-%d %H:%M", hash]),
        this.git(["show", "-m", "--first-parent", "--name-status", "--format=", hash]),
      ]).catch(() => [null, null]);
      if (this.selected !== hash || !info) return;
      const [author, date, body] = info.stdout.split("\x1f");
      this.detail = {
        hash, author, date, body: (body ?? "").trim(),
        files: (files?.stdout ?? "").split("\n").filter(Boolean).map((l) => { const [st, ...rest] = l.split("\t"); return { status: st[0], path: rest[rest.length - 1] }; }),
      };
      cx.notify();
    });
  }

  // Pull, push, checkout: run, say how it went, reload.
  logAction(label, args, cx) {
    if (this.logBusy || !this.logRoot) return;
    this.logBusy = label; this.logNote = `${label}…`;
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        const r = await this.git(args, 180000);
        const said = (r.stderr || r.stdout).trim().split("\n").filter(Boolean).pop() ?? "";
        this.logNote = r.code === 0 ? `${label} done${said ? ` · ${said}` : ""}` : `${label} failed: ${said}`;
      } catch (e) { this.logNote = `${label} failed: ${e}`; }
      finally { this.logBusy = null; this.refresh(cx, true); this.refreshLog(cx); cx.notify(); }
    });
  }

  openRemote(cx) {
    const remote = this.remotes.includes("origin") ? "origin" : this.remotes[0];
    if (!remote) return;
    cx.spawn(async () => {
      const r = await this.git(["remote", "get-url", remote]).catch(() => null);
      let url = r?.stdout?.trim() ?? "";
      url = url.replace(/^git@([^:]+):/, "https://$1/").replace(/^ssh:\/\/git@([^/]+)\//, "https://$1/").replace(/\.git$/, "");
      if (/^https?:\/\//.test(url)) await exec("open", [url]).catch(() => null);
    });
  }

  logView(cx) {
    const palette = [D.cyan, D.green, D.orange, D.accent, D.pink, D.yellow, D.red, D.blue];
    // Reload when the focused folder moves, and every 30 s while shown.
    if (!this.logLoading && (this.logCtx !== key() || Date.now() - (this.log.at || 0) > 30000)) this.refreshLog(cx, false, true);
    const rows = this.log.root && this.log.root === this.logRoot ? this.log.rows : [];
    const current = this.branches.find((b) => b.current)?.name ?? this.branch ?? "";
    const remote = this.remotes.includes("origin") ? "origin" : this.remotes[0] ?? "";
    const tool = (id, name, tip, fn) => div().id(id).size(24).flex_none().flex().items_center().justify_center().rounded(5).cursor_pointer()
      .text_color(this.logBusy ? D.muted : D.fg).hover((s) => s.bg(D.hover)).tooltip(tip).on_click(fn).child(svg(icon(name)).size(14));
    const row = (r) => {
      const c = r.commit, on = this.selected === c.hash;
      return h_flex().id(`commit-${c.hash}`).w_full().h(ROW_H).flex_none().pr(10).gap(8).items_center().cursor_pointer()
        .when(on, (e) => e.bg(D.sel)).hover((s) => s.bg(on ? D.sel : D.hover))
        .child(graphCell(r, palette, this.log.maxLanes, on ? D.sel : D.bg))
        .children(refLabels(c.refs, D, alpha, icon))
        .child(div().flex_1().min_w(0).truncate().text_size(12).text_color(D.fg).child(c.subject))
        .child(div().flex_none().max_w(140).truncate().text_size(11).text_color(D.muted).child(c.author))
        .child(div().flex_none().w(84).truncate().text_right().text_size(11).text_color(D.muted).child(c.when));
    };
    const d = this.detail;
    return v_flex().flex_1().min_h(0).relative()
      // Log toolbar: branch, remote, pull, push, open, fetch
      .child(h_flex().h(30).flex_none().px(8).gap(4).items_center().border_b(1).border_color(D.line).text_size(12)
        .child(h_flex().id("branch-menu").h(24).px(7).gap(5).flex_none().items_center().rounded(5).cursor_pointer().hover((s) => s.bg(D.hover))
          .tooltip("Switch branch").on_click((_e, cx) => { this.branchMenu = !this.branchMenu; cx.notify(); })
          .child(svg(icon("git-branch")).size(12).text_color(D.accent))
          .child(div().max_w(220).truncate().font_semibold().child(current || "detached"))
          .child(svg(icon("chevron-small")).size(10).text_color(D.muted)))
        .when(Boolean(remote), (el) => el.child(h_flex().h(24).px(7).gap(5).flex_none().items_center().text_color(D.muted)
          .child(svg(icon("globe")).size(12)).child(div().child(remote))))
        .child(div().flex_1().min_w(0).truncate().px(6).text_size(11)
          .text_color(/failed/.test(this.logNote ?? "") ? D.red : D.muted).child(this.logNote ?? (this.logError ? this.logError : `${rows.length} commits`)))
        .child(tool("log-pull", "pull", "Pull (fast-forward only)", (_e, cx) => this.logAction("Pull", ["pull", "--ff-only"], cx)))
        .child(tool("log-push", "push", "Push", (_e, cx) => this.logAction("Push", ["push"], cx)))
        .child(tool("log-open", "globe", `Open ${remote || "remote"} in the browser`, (_e, cx) => this.openRemote(cx)))
        .child(tool("log-fetch", "refresh", "Fetch all remotes and reload", (_e, cx) => this.refreshLog(cx, true))))
      .child(h_flex().flex_1().min_h(0)
        // The graph
        .child(div().flex_1().min_w(0).h_full().relative().bg(D.bg)
          // Clicks go through the list (handlers inside its rows aren't allowed).
          .child(v_virtual_list("git-log", rows.length, ROW_H, (i) => rows[i].commit.hash, (range) => rows.slice(range.start, range.end).map(row))
            .on_item_click((hash, cx) => { const r = rows.find((x) => x.commit.hash === hash); if (r) this.selectCommit(r, cx); })
            .size_full())
          .child(Scrollbar.vertical("git-log").viewport_from_layout().absolute().inset_0())
          .when(!rows.length, (el) => el.child(div().absolute().top(12).left(12).text_size(12).text_color(D.muted)
            .child(this.logLoading ? "Loading history…" : this.logError ?? "No commits"))))
        // Details of the selected commit
        .when(Boolean(this.selected), (el) => el.child(v_flex().w(360).h_full().flex_none().border_l(1).border_color(D.line)
          .child(h_flex().h(28).flex_none().px(10).gap(6).items_center().border_b(1).border_color(D.line)
            .child(div().flex_1().text_size(11).font_semibold().text_color(D.muted).child("COMMIT"))
            .child(div().font_family(settings().font_family ?? "JetBrains Mono").text_size(11).text_color(D.accent).child((this.selected ?? "").slice(0, 10)))
            .child(div().id("detail-close").size(20).flex().items_center().justify_center().rounded(4).cursor_pointer().text_color(D.muted)
              .hover((s) => s.bg(D.hover)).on_click((_e, cx) => { this.selected = null; this.detail = null; cx.notify(); }).child(svg(icon("x")).size(11))))
          .child(div().flex_1().min_h(0).relative()
            .child(v_flex().id("commit-detail").absolute().inset_0().overflow_y_scroll().p(10).gap(8)
              .when(!d, (e) => e.child(div().text_size(12).text_color(D.muted).child("Loading…")))
              .when(Boolean(d), (e) => e
                .child(div().text_size(12.5).font_semibold().text_color(D.fg).child(d.body.split("\n")[0]))
                .when(d.body.includes("\n"), (x) => x.child(div().text_size(11.5).text_color(D.muted).child(d.body.split("\n").slice(1).join("\n").trim())))
                .child(div().text_size(11).text_color(D.muted).child(`${d.author} · ${d.date}`))
                .child(div().text_size(10.5).font_semibold().text_color(D.muted).child(`${d.files.length} FILES`))
                .children(d.files.slice(0, 300).map((f) => {
                  const st = STATUS[f.status === "R" || f.status === "C" ? "M" : f.status] ?? STATUS.M;
                  const parts = (f.path ?? "").split("/"), name = parts.pop();
                  return h_flex().h(20).flex_none().gap(6).items_center().text_size(11.5)
                    .child(fileIcon(name ?? ""))
                    .child(div().flex_none().text_color(st.color).child(name))
                    .child(div().flex_1().min_w(0).truncate().text_size(10.5).text_color(D.muted).child(parts.join("/")));
                }))))
            .child(Scrollbar.vertical("commit-detail").absolute().inset_0())))))
      // Branch menu
      .when(Boolean(this.branchMenu), (el) => el.child(v_flex().id("branch-list").absolute().top(30).left(8).w(260).max_h(260).overflow_y_scroll()
        .p(4).rounded(6).bg(D.chrome).border_1().border_color(D.line).shadow_lg()
        .children(this.branches.map((b) => h_flex().id(`br-${b.name}`).h(24).flex_none().px(8).gap(6).items_center().rounded(4).cursor_pointer().text_size(12)
          .hover((s) => s.bg(D.hover))
          .on_click((_e, cx) => { this.branchMenu = false; if (!b.current) this.logAction(`Checkout ${b.name}`, ["checkout", b.name], cx); cx.notify(); })
          .child(div().w(12).flex_none().text_color(D.accent).child(b.current ? "✓" : ""))
          .child(svg(icon("git-branch")).size(11).text_color(D.muted))
          .child(div().flex_1().min_w(0).truncate().child(b.name))))));
  }

  badge(status) {
    const st = STATUS[status] ?? STATUS.M;
    return div().size(18).flex_none().flex().items_center().justify_center().rounded(4).bg(alpha(st.color, "22")).text_size(10).font_semibold().text_color(st.color).child(status === "N" ? "U" : status);
  }

  render(cx) {
    D = palette(); GH = diffPalette(); STATUS = status();
    if (key() !== this.ctxKey) this.refresh(cx);
    const syn = syntaxColors(theme()), size = diffFontSize(), font = settings().font_family ?? "JetBrains Mono";
    const add = this.files.reduce((n, f) => n + f.add, 0), del = this.files.reduce((n, f) => n + f.del, 0);
    const canCommit = Boolean(this.message.trim() && this.root && this.files.length && !this.busy && !this.loading);
    const active = this.open ? this.files.find((f) => f.path === this.open) : null;
    const rows = this.mode === "split" ? this.split : this.unified;
    const colW = this.colWidth(size);
    const geo = this.codeGeometry(size);
    if (this.scrollX > geo.maxX) this.scrollX = geo.maxX;
    const listBtn = (id, name, tip) => div().id(`listmode-${id}`).size(20).flex_none().flex().items_center().justify_center().rounded(4).cursor_pointer()
      .bg(this.listMode === id ? D.sel : D.chrome).text_color(this.listMode === id ? D.fg : D.muted).hover((s) => s.text_color(D.fg)).tooltip(tip)
      .on_click((_e, cx) => this.setListMode(id, cx)).child(svg(icon(name)).size(12));
    const action = (id, name, tip, fn) => div().id(id).size(22).flex_none().flex().items_center().justify_center().rounded(5).cursor_pointer()
      .text_color(D.muted).hover((s) => s.bg(D.hover).text_color(D.fg)).tooltip(tip).on_click(fn).child(svg(icon(name)).size(14));
    const viewBtn = (id, label) => {
      const on = this.view === id;
      return div().id(`view-${id}`).h(20).px(8).flex().items_center().rounded(4).cursor_pointer().text_size(11)
        .bg(on ? D.sel : D.bg).text_color(on ? D.fg : D.muted).hover((s) => s.text_color(D.fg))
        .on_click((_e, cx) => this.setView(id, cx)).child(label);
    };
    const modeBtn = (id, label) => {
      const on = this.mode === id;
      return div().id(`mode-${id}`).h(20).px(8).flex().items_center().rounded(4).cursor_pointer().text_size(11)
        .bg(on ? D.sel : D.bg).text_color(on ? D.fg : D.muted).hover((s) => s.text_color(D.fg))
        .on_click((_e, cx) => this.setMode(id, cx)).child(label);
    };

    return v_flex().id("studio-git").size_full().min_h(0).bg(D.chrome).text_color(D.fg).text_size(12.5)
      // Tool window header
      .child(h_flex().h(34).flex_none().pl(12).pr(6).gap(8).items_center().border_b(1).border_color(D.line)
        .child(svg(icon("git-compare")).size(14).text_color(D.accent))
        .child(div().font_semibold().child("Git"))
        .child(h_flex().p(2).gap(1).rounded(6).bg(D.bg).border_1().border_color(D.line)
          .child(viewBtn("changes", "Changes"))
          .child(viewBtn("log", "Log")))
        .when(Boolean(this.branch), (el) => el.child(h_flex().h(20).px(7).gap(5).items_center().rounded(10).bg(D.bg).border_1().border_color(D.line).text_size(11)
          .child(svg(icon("git-branch")).size(11).text_color(D.accent))
          .child(div().max_w(220).truncate().child(this.branch))))
        .child(div().text_size(11.5).text_color(D.muted).child(`${this.files.length} changed`))
        .when(add > 0, (el) => el.child(div().text_size(11.5).font_semibold().text_color(GH.statAdd).child(`+${add}`)))
        .when(del > 0, (el) => el.child(div().text_size(11.5).font_semibold().text_color(GH.statDel).child(`−${del}`)))
        .child(div().flex_1())
        .when(this.view === "changes", (el) => el.child(h_flex().p(2).gap(1).rounded(6).bg(D.bg).border_1().border_color(D.line)
          .child(modeBtn("unified", "Unified"))
          .child(modeBtn("split", "Split"))))
        .when(this.view === "changes", (el) => el.child(action("git-refresh", "refresh", "Refresh", (_e, cx) => this.refresh(cx, true))))
        .child(action("git-hide", "minus", "Hide", () => run("layout.hide", { id: "bottom-drawer" }))))
      .child(this.view === "log" ? this.logView(cx) : h_flex().flex_1().min_h(0)
        // Left: changes + commit
        .child(v_flex().w(320).h_full().flex_none().border_r(1).border_color(D.line)
          .child(h_flex().h(26).flex_none().pl(12).pr(6).gap(2).items_center()
            .child(div().flex_1().text_size(10.5).font_semibold().text_color(D.muted).child("CHANGES"))
            .child(listBtn("list", "list", "Flat list"))
            .child(listBtn("tree", "list-tree", "Tree by folder")))
          .child(div().flex_1().min_h(0).relative()
            .child(v_flex().id("git-files").absolute().inset_0().overflow_y_scroll().px(4).pb(6).gap(1)
              .children(this.listMode === "tree" ? this.treeRows() : this.files.map((f) => this.fileRow(f, 0, true)))
              .when(!this.files.length, (e) => e.child(div().p(8).text_size(12).text_color(D.muted).child(this.error || (this.loading ? "Loading changes…" : this.root ? "No uncommitted changes" : "No folder")))))
            .child(Scrollbar.vertical("git-files").absolute().inset_0()))
          .when(Boolean(this.limited), (e) => e.child(div().px(12).py(4).text_size(11).text_color(D.muted).child("Showing the first 1,000 changed files")))
          // Commit box
          .child(v_flex().flex_none().p(8).gap(6).border_t(1).border_color(D.line)
            .child(div().id("commit-message").h(32).px(10).flex().items_center().rounded(6).bg(D.bg).border_1().border_color(this.typing ? D.accent : D.line).cursor_text()
              .child(Input.new(this.input).h_full().text_size(12).text_color(D.fg)))
            .child(h_flex().gap(6).items_center()
              .child(div().flex_1().min_w(0).truncate().text_size(11).text_color(this.note?.startsWith("Commit failed") ? D.red : this.note ? D.green : D.muted).child(this.note ?? "Stages everything (git add -A)"))
              .child(h_flex().id("commit").h(28).px(12).gap(6).flex_none().items_center().rounded(6).text_size(12).font_semibold()
                .bg(canCommit ? D.accent : D.sel).text_color(canCommit ? D.ink : D.muted).when(canCommit, (e) => e.cursor_pointer())
                .tooltip("Commit all changes")
                .on_click((_e, cx) => this.commit(cx))
                .child(svg(icon("git-commit")).size(13))
                .child(this.busy ? "Committing…" : "Commit")))))
        // Right: diff
        .child(v_flex().flex_1().min_w(0).h_full().bg(D.bg)
          .when(Boolean(active), (el) => {
            const parts = active.path.split("/"), name = parts.pop(), st = STATUS[active.status] ?? STATUS.M;
            return el.child(h_flex().h(30).flex_none().px(10).gap(8).items_center().bg(D.chrome).border_b(1).border_color(D.line)
              .child(div().px(6).py(1).rounded(4).bg(alpha(st.color, "22")).text_size(10).font_semibold().text_color(st.color).child(st.label))
              .child(h_flex().flex_1().min_w(0).font_family(font).text_size(11.5)
                .when(parts.length > 0, (e) => e.child(div().text_color(D.muted).truncate().child(parts.join("/") + "/")))
                .child(div().min_w(0).truncate().font_semibold().child(name)))
              .when(active.add > 0, (e) => e.child(div().text_size(11).font_semibold().text_color(GH.statAdd).child(`+${active.add}`)))
              .when(active.del > 0, (e) => e.child(div().text_size(11).font_semibold().text_color(GH.statDel).child(`−${active.del}`)))
              .when(active.add + active.del > 0, (e) => e.child(statBlocks(active.add, active.del))));
          })
          .child(div().id("git-diff").flex_1().min_h(0).relative().font_family(font).text_size(size)
            .on_size_change((sz, cx) => { const w = sz.width / (Number(settings().zoom) || 1); if (Math.abs(w - (this.diffW ?? 0)) > 2) { this.diffW = w; cx.notify(); } })
            // Sideways: a trackpad swipe, or Shift + wheel. Up and down stay with the list.
            .on_scroll_wheel((e, cx) => {
              const zoom = Number(settings().zoom) || 1;
              const dx = Math.abs(e.delta.x) > Math.abs(e.delta.y) ? e.delta.x : e.modifiers?.shift ? e.delta.y : 0;
              if (dx) this.scrollBy(-dx / zoom, cx);
            })
            .on_window_mouse_move((e, cx) => {
              if (!this.drag) return;
              if (e.pressed_button !== "left") { this.drag = null; return; }
              const zoom = Number(settings().zoom) || 1, geoNow = this.codeGeometry(diffFontSize());
              this.scrollX = Math.max(0, Math.min(geoNow.maxX, this.drag.start + (e.position.x / zoom - this.drag.from) * this.drag.ratio));
              cx.notify();
            })
            .on_window_mouse_up("left", () => { this.drag = null; })
            .child(v_virtual_list(`git-diff-${this.mode}`, rows.length, rowHeight(size), (i) => `${this.mode}-${i}`,
              (range) => rows.slice(range.start, range.end).map((row) => this.mode === "split" ? this.splitRow(row, syn, size) : this.unifiedRow(row, syn, size))).size_full())
            .child(Scrollbar.vertical(`git-diff-${this.mode}`).viewport_from_layout().absolute().inset_0())
            // One horizontal scrollbar per code area, sharing one position.
            .when(geo.maxX > 0 && rows.length > 0, (el) => this.mode === "split"
              ? el.child(this.hbar("left", colW + 16, geo.codeW, geo)).child(this.hbar("right", (this.diffW || 0) / 2 + colW + 16, geo.codeW, geo))
              : el.child(this.hbar("unified", colW * 2 + 18, geo.codeW, geo)))
            .when(!this.open, (e) => e.child(div().absolute().top(12).left(12).text_size(12).text_color(D.muted).child(this.files.length ? "Select a file to see its diff" : "Nothing to show"))))));
  }
}
