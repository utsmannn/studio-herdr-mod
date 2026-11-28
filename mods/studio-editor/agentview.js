import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { buildStyledRuns } from "./syntax.js";

// The agent view: a read-only copy of the file drawn by this mod, shown while an
// agent edits it (and after, until the person clicks to edit). Rows, wrapping and
// line numbers are ours, so the changed lines can be marked exactly beside their
// line numbers and scrolled to the middle by line number, wrapped or not.

const WIDE = /[\p{Ideographic}\p{Emoji_Presentation}\p{Extended_Pictographic}ᄀ-ᅟ⺀-꓏가-힣︐-︙︰-﹯！-｠￠-￦]/u;
const width = (ch) => (WIDE.test(ch) ? 2 : 1);
const untab = (text) => text.replace(/\t/g, "    ");
const PLAIN_ABOVE = 2000; // longer lines skip syntax colors

// Row height and character width for a monospace font at this size (JetBrains
// Mono: 0.6 em advance; rows match the native editor's 1.618).
export const metrics = (fontSize) => ({ lh: Math.round(fontSize * 1.618), cw: fontSize * 0.602 });

// How many rows a line takes at `cols` columns. Must break exactly as chunkRuns does.
function rowsOf(line, cols) {
  if (!Number.isFinite(cols) || line.length * 2 <= cols) return 1;
  let used = 0, rows = 1;
  for (const ch of line) {
    const w = width(ch);
    if (used + w > cols && used > 0) { rows++; used = 0; }
    used += w;
  }
  return rows;
}

function columnsOf(line) {
  let n = 0;
  for (const ch of line) n += width(ch);
  return n;
}

// Lines, their row counts, and the widest line (for sideways scrolling unwrapped).
export function layoutText(text, cols) {
  const lines = (text ?? "").split("\n");
  if (lines.length > 1 && lines[lines.length - 1] === "") lines.pop();
  const shown = lines.map(untab);
  const rows = shown.map((l) => rowsOf(l, cols));
  const widest = Number.isFinite(cols) ? 0 : shown.reduce((m, l) => Math.max(m, l.length > m ? columnsOf(l) : 0), 0);
  return { lines: shown, rows, widest };
}

// A line's styled runs cut into rows of `cols` columns.
function chunkRuns(runs, cols) {
  if (!Number.isFinite(cols)) return [runs];
  const out = [[]];
  let used = 0;
  for (const r of runs) {
    let buf = "";
    for (const ch of r.text) {
      const w = width(ch);
      if (used + w > cols && used > 0) {
        if (buf) out[out.length - 1].push({ ...r, text: buf });
        buf = ""; out.push([]); used = 0;
      }
      buf += ch; used += w;
    }
    if (buf) out[out.length - 1].push({ ...r, text: buf });
  }
  return out;
}

// One file line: its number in the gutter, its rows beside it, marked when changed.
export function lineRow(i, ctx) {
  const { layout, cols, lh, gutterW, lang, syn, hl, D, alpha } = ctx;
  const line = layout.lines[i];
  const on = Boolean(hl) && i + 1 >= hl.line && i + 1 <= hl.endLine;
  const runs = line.length > PLAIN_ABOVE ? [{ text: line }] : buildStyledRuns(line, lang);
  const chunks = chunkRuns(runs, cols);
  return h_flex().w_full().h(layout.rows[i] * lh).items_start().when(on, (e) => e.bg(alpha(D.accent, "24")))
    .child(div().w(gutterW).h(lh).flex_none().flex().items_center().justify_end().pr(12)
      .border_l(3).border_color(on ? D.accent : "#00000000").text_color(on ? D.fg : D.muted)
      .child(String(i + 1)))
    .child(v_flex().flex_1().min_w(0).children(chunks.map((c) => h_flex().h(lh).items_center().whitespace_nowrap().overflow_hidden()
      .children(c.length ? c.map((r) => div().flex_none().when(Boolean(r.kind && syn[r.kind]), (e) => e.text_color(syn[r.kind])).child(r.text)) : [div().child(" ")]))));
}
