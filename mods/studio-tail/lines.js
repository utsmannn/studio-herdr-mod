// Log lines: terminal colors (ANSI SGR) into styled runs, error/warning levels
// for uncolored logs, filter matches, and wrapping rows by columns.

const ESC_OTHER = /\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)|\x1b[PX^_][^\x1b]*\x1b\\|\x1b[@-Z\\-_]/g; // OSC, DCS…, two-byte escapes
const CSI = /\x1b\[([0-9;:?]*)[ -\/]*([@-~])/g;
const CONTROL = /[\x00-\x08\x0b-\x1f\x7f]/g;

// What a terminal would leave of the line: the text after the last carriage return
// (progress bars), tabs as spaces.
export function cleanLine(raw) {
  let s = raw.endsWith("\r") ? raw.slice(0, -1) : raw;
  const cr = s.lastIndexOf("\r");
  if (cr >= 0) s = s.slice(cr + 1);
  return s.replace(/\t/g, "    ");
}

export function plainOf(line) {
  if (!line.includes("\x1b")) return line.replace(CONTROL, "");
  return line.replace(ESC_OTHER, "").replace(CSI, "").replace(CONTROL, "");
}

// xterm's 256-color cube and gray ramp as hex.
function xterm(n, ansi) {
  if (n < 16) return ansi[n];
  if (n >= 232) { const v = 8 + (n - 232) * 10; return hex(v, v, v); }
  const i = n - 16, steps = [0, 95, 135, 175, 215, 255];
  return hex(steps[Math.floor(i / 36)], steps[Math.floor(i / 6) % 6], steps[i % 6]);
}
const hex = (r, g, b) => `#${[r, g, b].map((v) => Math.max(0, Math.min(255, v | 0)).toString(16).padStart(2, "0")).join("")}`;

// [{text, color?, bold?, dim?}] from one line with SGR codes. `ansi` is the
// theme's 16 terminal colors (index 0–15).
export function parseAnsi(line, ansi) {
  const src = line.replace(ESC_OTHER, "");
  if (!src.includes("\x1b")) return [{ text: src.replace(CONTROL, "") }];
  const runs = [];
  let style = {}, last = 0;
  const push = (text) => { text = text.replace(CONTROL, ""); if (text) runs.push({ text, ...style }); };
  CSI.lastIndex = 0;
  for (let m; (m = CSI.exec(src));) {
    push(src.slice(last, m.index));
    last = CSI.lastIndex;
    if (m[2] !== "m") continue;
    const codes = (m[1] || "0").split(/[;:]/).map((c) => Number(c || 0));
    for (let i = 0; i < codes.length; i++) {
      const c = codes[i];
      if (c === 0) style = {};
      else if (c === 1) style = { ...style, bold: true };
      else if (c === 2) style = { ...style, dim: true };
      else if (c === 22) style = { ...style, bold: false, dim: false };
      else if (c >= 30 && c <= 37) style = { ...style, color: ansi[c - 30] };
      else if (c >= 90 && c <= 97) style = { ...style, color: ansi[c - 90 + 8] };
      else if (c === 39) style = { ...style, color: undefined };
      else if (c === 38 && codes[i + 1] === 5) { style = { ...style, color: xterm(codes[i + 2] ?? 7, ansi) }; i += 2; }
      else if (c === 38 && codes[i + 1] === 2) { style = { ...style, color: hex(codes[i + 2], codes[i + 3], codes[i + 4]) }; i += 4; }
      else if (c === 48 && (codes[i + 1] === 5 || codes[i + 1] === 2)) i += codes[i + 1] === 5 ? 2 : 4; // backgrounds: ignored
    }
  }
  push(src.slice(last));
  return runs.length ? runs : [{ text: "" }];
}

// "error" / "warn" for lines that say so (whole words, as loggers print them).
const ERROR = /\b(ERROR|ERR!?|FATAL|CRITICAL|PANIC|FAIL(?:ED|URE)?|Traceback|Exception|panicked|error(?:\[E\d+\])?:)/;
const WARN = /\b(WARN(?:ING)?|DEPRECATED|warning:)/;
export function levelOf(plain) {
  if (ERROR.test(plain)) return "error";
  if (WARN.test(plain)) return "warn";
  return null;
}

// Colors the level word of an uncolored line.
export function markLevel(runs, level, D) {
  if (!level || runs.length !== 1 || runs[0].color) return runs;
  const re = level === "error" ? ERROR : WARN, text = runs[0].text, m = re.exec(text);
  if (!m) return runs;
  const color = level === "error" ? D.red : D.yellow;
  return [{ text: text.slice(0, m.index) }, { text: m[0], color, bold: true }, { text: text.slice(m.index + m[0].length) }].filter((r) => r.text);
}

// Splits runs where the filter matches (case-insensitive), marking the matches.
export function markMatches(runs, query) {
  if (!query) return runs;
  const q = query.toLowerCase(), out = [];
  for (const r of runs) {
    const lower = r.text.toLowerCase();
    let from = 0;
    for (let at = lower.indexOf(q); at >= 0; at = lower.indexOf(q, at + q.length)) {
      if (at > from) out.push({ ...r, text: r.text.slice(from, at) });
      out.push({ ...r, text: r.text.slice(at, at + q.length), match: true });
      from = at + q.length;
    }
    if (from < r.text.length) out.push({ ...r, text: r.text.slice(from) });
  }
  return out;
}

const WIDE = /[\p{Ideographic}\p{Emoji_Presentation}\p{Extended_Pictographic}ᄀ-ᅟ⺀-꓏가-힣︐-︙︰-﹯！-｠￠-￦]/u;
const width = (ch) => (WIDE.test(ch) ? 2 : 1);

// How many rows a line takes at `cols` columns; must break exactly as chunkRuns.
export function rowsOf(line, cols) {
  if (!Number.isFinite(cols) || line.length * 2 <= cols) return 1;
  let used = 0, rows = 1;
  for (const ch of line) {
    const w = width(ch);
    if (used + w > cols && used > 0) { rows++; used = 0; }
    used += w;
  }
  return rows;
}

export function chunkRuns(runs, cols) {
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
