// Lightweight, zero-dependency syntax tokenizer; colors come from the theme.

export function isLightColor(hex) {
  const m = /^#([0-9a-f]{6})/i.exec(hex ?? "");
  if (!m) return false;
  const n = parseInt(m[1], 16);
  const r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
  return (0.299 * r + 0.587 * g + 0.114 * b) > 140;
}

// Token colors for diff lines, from the shown theme (Dracula's in themes/dracula.json),
// matching the Code Editor.
export function syntaxColors(t) {
  return {
    keyword: t.ansi5, string: t.ansi3, comment: t.muted, function: t.ansi2,
    type: t.ansi6, number: t.ansi4, constant: t.ansi4, boolean: t.ansi4,
    property: t.ansi6, tag: t.ansi5, attr: t.ansi2, operator: t.ansi5,
    heading: t.ansi4, code: t.ansi2, link: t.ansi6,
  };
}

const EXT_LANG = {
  rs: "rust",
  js: "js", jsx: "js", mjs: "js", cjs: "js",
  ts: "ts", tsx: "ts", mts: "ts", cts: "ts",
  py: "python", pyi: "python",
  go: "go",
  kt: "kotlin", kts: "kotlin",
  java: "java",
  swift: "swift",
  c: "c", h: "c", cpp: "c", cc: "c", cxx: "c", hpp: "c",
  cs: "java",
  rb: "ruby",
  php: "js",
  sql: "sql",
  json: "json", jsonc: "json",
  yml: "yaml", yaml: "yaml",
  toml: "toml",
  ini: "toml", env: "sh",
  sh: "sh", bash: "sh", zsh: "sh", fish: "sh",
  html: "html", htm: "html", xml: "html", svg: "html", svelte: "html", vue: "html",
  css: "css", scss: "css", less: "css",
  md: "md", markdown: "md", mdx: "md",
};

export function langForPath(path) {
  if (!path) return "plain";
  const base = path.split(/[\\/]/).pop() ?? "";
  const lower = base.toLowerCase();
  if (lower === "dockerfile" || lower.startsWith("dockerfile.")) return "sh";
  if (lower === "makefile" || lower === "gnumakefile") return "sh";
  if (lower.startsWith(".env")) return "sh";
  const dot = lower.lastIndexOf(".");
  if (dot < 0) return "plain";
  return EXT_LANG[lower.slice(dot + 1)] ?? "plain";
}

const KEYWORDS = {
  rust: new Set(["as", "async", "await", "break", "const", "continue", "crate", "dyn", "else", "enum", "extern", "fn", "for", "if", "impl", "in", "let", "loop", "match", "mod", "move", "mut", "pub", "ref", "return", "self", "Self", "static", "struct", "super", "trait", "type", "unsafe", "use", "where", "while", "macro_rules"]),
  js: new Set(["async", "await", "break", "case", "catch", "class", "const", "continue", "debugger", "default", "delete", "do", "else", "export", "extends", "finally", "for", "from", "function", "if", "import", "in", "instanceof", "let", "new", "of", "return", "static", "super", "switch", "this", "throw", "try", "typeof", "var", "void", "while", "with", "yield"]),
  ts: new Set(["abstract", "as", "asserts", "async", "await", "break", "case", "catch", "class", "const", "continue", "declare", "default", "delete", "do", "else", "enum", "export", "extends", "finally", "for", "from", "function", "if", "implements", "import", "in", "infer", "instanceof", "interface", "is", "keyof", "let", "module", "namespace", "new", "of", "override", "private", "protected", "public", "readonly", "return", "satisfies", "static", "super", "switch", "this", "throw", "try", "type", "typeof", "var", "void", "while", "yield"]),
  python: new Set(["and", "as", "assert", "async", "await", "break", "class", "continue", "def", "del", "elif", "else", "except", "finally", "for", "from", "global", "if", "import", "in", "is", "lambda", "nonlocal", "not", "or", "pass", "raise", "return", "try", "while", "with", "yield", "match", "case"]),
  go: new Set(["break", "case", "chan", "const", "continue", "default", "defer", "else", "fallthrough", "for", "func", "go", "goto", "if", "import", "interface", "map", "package", "range", "return", "select", "struct", "switch", "type", "var"]),
  kotlin: new Set(["abstract", "actual", "annotation", "as", "break", "by", "catch", "class", "companion", "const", "constructor", "continue", "crossinline", "data", "do", "else", "enum", "expect", "external", "final", "finally", "for", "fun", "if", "import", "in", "infix", "init", "inline", "inner", "interface", "internal", "is", "lateinit", "noinline", "object", "open", "operator", "out", "override", "package", "private", "protected", "public", "reified", "return", "sealed", "super", "suspend", "tailrec", "this", "throw", "try", "typealias", "val", "var", "vararg", "when", "where", "while"]),
  java: new Set(["abstract", "assert", "break", "case", "catch", "class", "continue", "default", "do", "else", "enum", "extends", "final", "finally", "for", "if", "implements", "import", "instanceof", "interface", "native", "new", "package", "private", "protected", "public", "record", "return", "sealed", "static", "super", "switch", "synchronized", "this", "throw", "throws", "transient", "try", "var", "void", "volatile", "while"]),
  swift: new Set(["actor", "as", "async", "await", "break", "case", "catch", "class", "continue", "default", "defer", "do", "else", "enum", "extension", "fallthrough", "fileprivate", "for", "func", "guard", "if", "import", "in", "init", "inout", "internal", "is", "let", "mutating", "open", "operator", "override", "private", "protocol", "public", "repeat", "rethrows", "return", "self", "Self", "static", "struct", "subscript", "super", "switch", "throw", "throws", "try", "typealias", "var", "where", "while"]),
  c: new Set(["auto", "break", "case", "class", "const", "constexpr", "continue", "default", "delete", "do", "else", "enum", "extern", "for", "goto", "if", "inline", "namespace", "new", "nullptr", "operator", "private", "protected", "public", "return", "sizeof", "static", "struct", "switch", "template", "this", "throw", "try", "typedef", "typename", "union", "unsigned", "using", "virtual", "void", "volatile", "while"]),
  ruby: new Set(["alias", "and", "begin", "break", "case", "class", "def", "do", "else", "elsif", "end", "ensure", "for", "if", "in", "module", "next", "not", "or", "redo", "rescue", "retry", "return", "self", "super", "then", "undef", "unless", "until", "when", "while", "yield", "require", "require_relative"]),
  sh: new Set(["if", "then", "else", "elif", "fi", "for", "in", "do", "done", "while", "until", "case", "esac", "function", "return", "exit", "export", "local", "readonly", "set", "unset", "shift", "source", "trap", "exec", "FROM", "RUN", "CMD", "COPY", "ADD", "ENV", "WORKDIR", "EXPOSE", "ENTRYPOINT", "ARG"]),
  sql: new Set(["select", "from", "where", "join", "left", "right", "inner", "outer", "full", "cross", "on", "as", "and", "or", "not", "in", "is", "null", "insert", "into", "values", "update", "set", "delete", "create", "alter", "drop", "table", "index", "view", "trigger", "function", "returns", "begin", "end", "if", "then", "else", "case", "when", "group", "by", "order", "having", "limit", "offset", "distinct", "union", "all", "with", "recursive", "returning", "constraint", "primary", "key", "foreign", "references", "unique", "default", "check", "not", "exists", "cascade", "commit", "rollback", "transaction", "add", "column"]),
};

const BOOLS = new Set(["true", "false", "null", "nil", "none", "None", "True", "False", "undefined", "NaN", "Infinity", "Some", "Ok", "Err"]);
const BUILTIN_TYPES = new Set([
  "bool", "char", "str", "u8", "u16", "u32", "u64", "u128", "usize", "i8", "i16", "i32", "i64", "i128", "isize", "f32", "f64",
  "string", "number", "boolean", "any", "unknown", "never", "object", "bigint", "symbol",
  "int", "int8", "int16", "int32", "int64", "uint", "uint8", "uint16", "uint32", "uint64", "float", "float32", "float64", "double", "long", "short", "byte", "rune", "error",
  "varchar", "text", "integer", "bigint", "boolean", "timestamptz", "timestamp", "uuid", "jsonb", "numeric", "serial",
]);

function pushSpan(out, start, end, kind) {
  if (end <= start) return;
  const prev = out[out.length - 1];
  if (prev && prev.kind === kind && prev.end === start) prev.end = end;
  else out.push({ start, end, kind });
}

function tokenizeMarkdown(line) {
  const out = [], len = line.length;
  if (/^\s*#{1,6}\s/.test(line)) {
    pushSpan(out, 0, len, "heading");
    return out;
  }
  if (/^\s*```/.test(line)) {
    pushSpan(out, 0, len, "comment");
    return out;
  }
  if (/^\s*>/.test(line)) {
    pushSpan(out, 0, len, "comment");
    return out;
  }
  let i = 0;
  const listMatch = /^(\s*(?:[-*+]|\d+\.)\s)/.exec(line);
  if (listMatch) {
    pushSpan(out, 0, listMatch[1].length, "keyword");
    i = listMatch[1].length;
  }
  while (i < len) {
    if (line[i] === "`") {
      const end = line.indexOf("`", i + 1);
      if (end > i) { pushSpan(out, i, end + 1, "code"); i = end + 1; continue; }
    }
    if (line.startsWith("http://", i) || line.startsWith("https://", i)) {
      let j = i;
      while (j < len && !/[\s)>\]]/.test(line[j])) j++;
      pushSpan(out, i, j, "link");
      i = j;
      continue;
    }
    if (line[i] === "*" && line[i + 1] === "*") {
      const end = line.indexOf("**", i + 2);
      if (end > i) { pushSpan(out, i, end + 2, "type"); i = end + 2; continue; }
    }
    pushSpan(out, i, i + 1, null);
    i++;
  }
  return out;
}

function tokenizeJson(line) {
  const out = [], len = line.length;
  let i = 0;
  while (i < len) {
    const ch = line[i];
    if (ch === "/" && line[i + 1] === "/") { pushSpan(out, i, len, "comment"); break; }
    if (ch === '"') {
      let j = i + 1;
      while (j < len && line[j] !== '"') { if (line[j] === "\\") j++; j++; }
      j = Math.min(len, j + 1);
      // Key if followed by optional whitespace and ':'
      let k = j;
      while (k < len && line[k] === " ") k++;
      pushSpan(out, i, j, line[k] === ":" ? "property" : "string");
      i = j;
      continue;
    }
    if (/[0-9-]/.test(ch) && (ch !== "-" || /[0-9]/.test(line[i + 1] ?? ""))) {
      const m = /^-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/.exec(line.slice(i));
      if (m) { pushSpan(out, i, i + m[0].length, "number"); i += m[0].length; continue; }
    }
    if (/[a-z]/.test(ch)) {
      const m = /^(?:true|false|null)\b/.exec(line.slice(i));
      if (m) { pushSpan(out, i, i + m[0].length, "boolean"); i += m[0].length; continue; }
    }
    pushSpan(out, i, i + 1, null);
    i++;
  }
  return out;
}

function tokenizeYamlToml(line, isToml) {
  const out = [], len = line.length;
  const trimmed = line.trimStart();
  const lead = len - trimmed.length;
  if (trimmed.startsWith("#")) { pushSpan(out, 0, len, "comment"); return out; }
  if (isToml && trimmed.startsWith("[")) { pushSpan(out, lead, len, "heading"); return out; }
  const kv = isToml ? /^(\s*)([A-Za-z0-9_.-]+)(\s*=)/.exec(line) : /^(\s*(?:-\s+)?)([A-Za-z0-9_.-]+)(:)(?=\s|$)/.exec(line);
  let i = 0;
  if (kv) {
    if (kv[1].length) pushSpan(out, 0, kv[1].length, null);
    pushSpan(out, kv[1].length, kv[1].length + kv[2].length, "property");
    pushSpan(out, kv[1].length + kv[2].length, kv[0].length, null);
    i = kv[0].length;
  }
  while (i < len) {
    const ch = line[i];
    if (ch === "#" && (i === 0 || /\s/.test(line[i - 1]))) { pushSpan(out, i, len, "comment"); break; }
    if (ch === '"' || ch === "'") {
      let j = i + 1;
      while (j < len && line[j] !== ch) { if (ch === '"' && line[j] === "\\") j++; j++; }
      j = Math.min(len, j + 1);
      pushSpan(out, i, j, "string");
      i = j;
      continue;
    }
    if (/[0-9]/.test(ch) && (i === 0 || /[\s,:[{=(-]/.test(line[i - 1]))) {
      const m = /^\d+(?:\.\d+)?\b/.exec(line.slice(i));
      if (m) { pushSpan(out, i, i + m[0].length, "number"); i += m[0].length; continue; }
    }
    if (/[A-Za-z]/.test(ch) && (i === 0 || /[\s,:[{=(]/.test(line[i - 1]))) {
      const m = /^(?:true|false|null|yes|no)\b/i.exec(line.slice(i));
      if (m) { pushSpan(out, i, i + m[0].length, "boolean"); i += m[0].length; continue; }
    }
    pushSpan(out, i, i + 1, null);
    i++;
  }
  return out;
}

function tokenizeHtml(line) {
  const out = [], len = line.length;
  let i = 0;
  while (i < len) {
    if (line.startsWith("<!--", i)) {
      const end = line.indexOf("-->", i + 4);
      const j = end >= 0 ? end + 3 : len;
      pushSpan(out, i, j, "comment");
      i = j;
      continue;
    }
    if (line[i] === "<" && /[A-Za-z/!]/.test(line[i + 1] ?? "")) {
      const m = /^<\/?([A-Za-z][A-Za-z0-9:_-]*)/.exec(line.slice(i));
      if (m) {
        pushSpan(out, i, i + (line[i + 1] === "/" ? 2 : 1), null);
        pushSpan(out, i + (line[i + 1] === "/" ? 2 : 1), i + m[0].length, "tag");
        i += m[0].length;
        // Scan attributes inside tag until '>'
        while (i < len && line[i] !== ">") {
          if (line[i] === '"' || line[i] === "'") {
            const q = line[i];
            let j = i + 1;
            while (j < len && line[j] !== q) j++;
            j = Math.min(len, j + 1);
            pushSpan(out, i, j, "string");
            i = j;
          } else if (/[A-Za-z_:@-]/.test(line[i])) {
            let j = i;
            while (j < len && /[A-Za-z0-9_:@.-]/.test(line[j])) j++;
            pushSpan(out, i, j, "property");
            i = j;
          } else {
            pushSpan(out, i, i + 1, null);
            i++;
          }
        }
        continue;
      }
    }
    pushSpan(out, i, i + 1, null);
    i++;
  }
  return out;
}

function tokenizeCode(line, lang) {
  const out = [], len = line.length;
  const kw = KEYWORDS[lang] ?? KEYWORDS.js;
  const hashComment = lang === "python" || lang === "ruby" || lang === "sh";
  const dashComment = lang === "sql";
  const slashComment = !hashComment && !dashComment;
  const isSql = lang === "sql";
  const isRust = lang === "rust";
  const isJsTs = lang === "js" || lang === "ts";

  let i = 0;
  // Leading block-comment continuation lines like ` * ...` or ` */`
  if (slashComment && /^\s*\*(?:\/|\s|$)/.test(line)) {
    pushSpan(out, 0, len, "comment");
    return out;
  }

  while (i < len) {
    const ch = line[i];

    // Comments
    if (slashComment && ch === "/" && line[i + 1] === "/") { pushSpan(out, i, len, "comment"); break; }
    if (slashComment && ch === "/" && line[i + 1] === "*") {
      const end = line.indexOf("*/", i + 2);
      const j = end >= 0 ? end + 2 : len;
      pushSpan(out, i, j, "comment");
      i = j;
      continue;
    }
    if (hashComment && ch === "#") { pushSpan(out, i, len, "comment"); break; }
    if (dashComment && ch === "-" && line[i + 1] === "-") { pushSpan(out, i, len, "comment"); break; }

    // Rust attributes #[...] / #![...] or C preprocessor #include
    if (isRust && ch === "#" && (line[i + 1] === "[" || (line[i + 1] === "!" && line[i + 2] === "["))) {
      const end = line.indexOf("]", i);
      const j = end >= 0 ? end + 1 : len;
      pushSpan(out, i, j, "attr");
      i = j;
      continue;
    }
    if (lang === "c" && ch === "#" && /^\s*#\w+/.test(line.slice(0, i + 2))) {
      const m = /^#[a-zA-Z_]+/.exec(line.slice(i));
      if (m) { pushSpan(out, i, i + m[0].length, "keyword"); i += m[0].length; continue; }
    }
    // Decorators / annotations @foo
    if (ch === "@" && /[A-Za-z_]/.test(line[i + 1] ?? "")) {
      const m = /^@[A-Za-z_][A-Za-z0-9_.]*/.exec(line.slice(i));
      if (m) { pushSpan(out, i, i + m[0].length, "attr"); i += m[0].length; continue; }
    }

    // Strings (single, double, backtick; skip Rust lifetime 'a)
    if (ch === '"' || ch === "`" || (ch === "'" && (!isRust || line[i + 2] === "'" || line[i + 1] === "\\"))) {
      let j = i + 1;
      while (j < len && line[j] !== ch) {
        if (line[j] === "\\") j++;
        j++;
      }
      j = Math.min(len, j + 1);
      pushSpan(out, i, j, "string");
      i = j;
      continue;
    }
    // Rust lifetime 'a / 'static
    if (isRust && ch === "'" && /[a-zA-Z_]/.test(line[i + 1] ?? "")) {
      const m = /^'[a-zA-Z_][a-zA-Z0-9_]*/.exec(line.slice(i));
      if (m) { pushSpan(out, i, i + m[0].length, "type"); i += m[0].length; continue; }
    }

    // Shell variables $FOO / ${FOO}
    if (lang === "sh" && ch === "$") {
      const m = /^\$(?:\{[^}]+\}|[A-Za-z_][A-Za-z0-9_]*|[0-9@#?*!$])/.exec(line.slice(i));
      if (m) { pushSpan(out, i, i + m[0].length, "property"); i += m[0].length; continue; }
    }

    // Numbers (hex, binary, float, int)
    if (/[0-9]/.test(ch) && (i === 0 || !/[A-Za-z0-9_$]/.test(line[i - 1]))) {
      const m = /^(?:0[xX][0-9a-fA-F_]+|0[bB][01_]+|\d[\d_]*(?:\.\d[\d_]*)?(?:[eE][+-]?\d+)?(?:[uif](?:8|16|32|64|128|size)|n)?)/.exec(line.slice(i));
      if (m) { pushSpan(out, i, i + m[0].length, "number"); i += m[0].length; continue; }
    }

    // JSX tags like <Component or </div
    if (isJsTs && ch === "<" && /[A-Za-z/]/.test(line[i + 1] ?? "")) {
      const m = /^<\/?([A-Za-z][A-Za-z0-9_.-]*)/.exec(line.slice(i));
      if (m && (m[0][1] === "/" || /[\s/>]/.test(line[i + m[0].length] ?? ""))) {
        const off = m[0][1] === "/" ? 2 : 1;
        pushSpan(out, i, i + off, null);
        pushSpan(out, i + off, i + m[0].length, /^[A-Z]/.test(m[1]) ? "type" : "tag");
        i += m[0].length;
        continue;
      }
    }

    // Identifiers, keywords, types, functions, macros
    if (/[A-Za-z_$]/.test(ch)) {
      let j = i + 1;
      while (j < len && /[A-Za-z0-9_$]/.test(line[j])) j++;
      const word = line.slice(i, j);
      const lookup = isSql ? word.toLowerCase() : word;

      if (kw.has(lookup)) {
        pushSpan(out, i, j, "keyword");
      } else if (BOOLS.has(word)) {
        pushSpan(out, i, j, "boolean");
      } else if (BUILTIN_TYPES.has(lookup)) {
        pushSpan(out, i, j, "type");
      } else if (isRust && line[j] === "!") {
        pushSpan(out, i, j + 1, "function");
        j++;
      } else if (line[j] === "(") {
        pushSpan(out, i, j, "function");
      } else if (/^[A-Z][A-Z0-9_]{2,}$/.test(word)) {
        pushSpan(out, i, j, "constant");
      } else if (/^[A-Z][A-Za-z0-9_]*$/.test(word)) {
        pushSpan(out, i, j, "type");
      } else {
        pushSpan(out, i, j, null);
      }
      i = j;
      continue;
    }

    pushSpan(out, i, i + 1, null);
    i++;
  }
  return out;
}

export function tokenizeLine(line, lang) {
  if (!line || lang === "plain" || line.length > 600) return [{ start: 0, end: line.length, kind: null }];
  if (lang === "md") return tokenizeMarkdown(line);
  if (lang === "json") return tokenizeJson(line);
  if (lang === "yaml" || lang === "toml") return tokenizeYamlToml(line, lang === "toml");
  if (lang === "html") return tokenizeHtml(line);
  return tokenizeCode(line, lang);
}

// Merge syntax color spans with optional inline word-diff segments into minimal styled runs.
export function buildStyledRuns(text, lang, diffSegs = null) {
  if (!text) return [{ text: " ", kind: null, hl: false }];
  const syn = tokenizeLine(text, lang);
  if (!diffSegs) {
    return syn.map((s) => ({ text: text.slice(s.start, s.end), kind: s.kind, hl: false }));
  }

  // Convert diffSegs ({text, hl}) to offset spans.
  const hlSpans = [];
  let pos = 0;
  for (const s of diffSegs) {
    const end = pos + s.text.length;
    hlSpans.push({ start: pos, end, hl: s.hl });
    pos = end;
  }

  // Intersect syn spans and hlSpans.
  const out = [];
  let si = 0, hi = 0, cur = 0;
  while (cur < text.length && si < syn.length && hi < hlSpans.length) {
    const s = syn[si], h = hlSpans[hi];
    const next = Math.min(s.end, h.end);
    if (next > cur) {
      const piece = text.slice(cur, next);
      const prev = out[out.length - 1];
      if (prev && prev.kind === s.kind && prev.hl === h.hl) prev.text += piece;
      else out.push({ text: piece, kind: s.kind, hl: h.hl });
      cur = next;
    }
    if (s.end <= cur) si++;
    if (h.end <= cur) hi++;
  }
  if (cur < text.length) out.push({ text: text.slice(cur), kind: null, hl: false });
  return out.length ? out : [{ text: " ", kind: null, hl: false }];
}
