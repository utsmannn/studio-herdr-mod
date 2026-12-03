import { spaces, panes, terminals, exec, hc, run, notify, shared, setShared } from "herdr";

// Neovim in Studio: one per space. Studio's own is a herdr-core terminal
// labelled studio.nvim=<space key> in a tab of that space (or a pane it was sent
// to), listening on ~/.cache/studio-nvim/<key>.sock on the space's machine. It
// runs without a shell around it: quitting Neovim closes its tab. A Neovim the
// person started in a shell of that space counts too, so there is never a
// second one: files go to its own server socket (every Neovim has one), found by
// asking each socket for the HC_TERMINAL_ID it runs in.
//
// Other mods ask for it through shared state, handled here by studio-tabs:
//   "studio.nvim.req" = { at, path?, line?, col?, root?, space?, on? }   open / focus
//   "studio.send.req" = { at, tab, space }                               send a tab to the right pane
//   "studio.unpane.req" = { at, terminal }                               give a sent one its tab back
// "studio.sent" remembers which terminal went into which tab, and the name and
// place of the tab it came from, so it gets them back when it returns to a tab.
// The tab bar keeps a header for each one while it is a pane (main.js).

// hc run --bg opens the pty at 200x120; Herdr sets the pane's size only once the
// tab is shown. A resize while nvim is still starting leaves a garbled screen
// (rows cut at the top, statuslines stacked), so wait for it (3 s at most).
// Studio's own Neovim config (install.sh: ~/.config/herdr-studio) when the machine has it.
const START = [
  'd="$HOME/.cache/studio-nvim"; mkdir -p "$d"; s="$d/$1.sock"; shift; rm -f "$s"',
  '[ -f "${XDG_CONFIG_HOME:-$HOME/.config}/herdr-studio/init.lua" ] && export NVIM_APPNAME=herdr-studio',
  'z=$(stty size 2>/dev/null); i=0',
  'while [ -n "$z" ] && [ $i -lt 60 ] && [ "$(stty size 2>/dev/null)" = "$z" ]; do sleep 0.05; i=$((i+1)); done',
  '[ $i -lt 60 ] && [ -n "$z" ] && sleep 0.15',
  'exec nvim --listen "$s" "$@"',
].join("\n");
// $1 terminal (local address), $2 Studio key or "", $3 expression.
const REMOTE = [
  'want="$1"; sock=""; [ -n "$2" ] && sock="$HOME/.cache/studio-nvim/$2.sock"',
  'if [ ! -S "$sock" ]; then sock=""',
  '  for s in "${XDG_RUNTIME_DIR:-/nonexistent}"/*.*.0 "${TMPDIR:-/tmp}"/nvim.*/*/*.*.0 /tmp/nvim.*/*/*.*.0 "$HOME"/.cache/studio-nvim/*.sock; do',
  '    [ -S "$s" ] || continue',
  '    [ "$(nvim --server "$s" --remote-expr \'getenv("HC_TERMINAL_ID")\' 2>/dev/null)" = "$want" ] && { sock="$s"; break; }',
  '  done',
  'fi',
  '[ -n "$sock" ] || { echo "No Neovim server found in $want" >&2; exit 3; }',
  'exec nvim --server "$sock" --remote-expr "$3"',
].join("\n");
// The file a fresh Neovim shows in the project root: the README, else AGENTS.md
// or CLAUDE.md, else another readme, else any text file there.
const PICK = [
  'for f in README.md Readme.md readme.md AGENTS.md CLAUDE.md README.markdown README README.txt readme.txt README.rst; do',
  '  [ -f "$f" ] && { printf %s "$f"; exit 0; }; done',
  'for f in *.md *.markdown *.txt *.rst *.adoc; do [ -f "$f" ] && { printf %s "$f"; exit 0; }; done',
  'for f in * .*; do [ -f "$f" ] && [ -s "$f" ] && LC_ALL=C grep -Iq . "$f" 2>/dev/null && { printf %s "$f"; exit 0; }; done',
].join("\n");

const localId = (id) => String(id).split("/").pop();
export const keyOf = (space) => localId(space.id).replace(/[^A-Za-z0-9_-]/g, "");
const vimStr = (s) => `'${String(s).replace(/'/g, "''")}'`;
const hex = (n) => Array.from({ length: n }, () => Math.floor(Math.random() * 16).toString(16)).join("");

async function until(cx, test, ms = 3000) {
  for (let waited = 0; waited <= ms; waited += 80) {
    const v = test();
    if (v) return v;
    await cx.sleep(80);
  }
  return null;
}

// The space a request is for: the one named, else the shown one when it is on
// the request's machine, else the first space there.
function spaceFor(req) {
  const all = spaces();
  if (req.space) return all.find((s) => s.id === req.space) ?? null;
  const on = req.on ?? null, shown = all.find((s) => s.active);
  if (req.on === undefined || (shown && (shown.machine ?? null) === on)) return shown ?? null;
  return all.find((s) => (s.machine ?? null) === on) ?? null;
}

// This space's Neovim: Studio's own (by label), else one running in a pane of
// the space (the focused one first). { address, key, studio, pane }.
export function nvimOf(space) {
  if (!space) return null;
  const key = keyOf(space), prefix = space.machine ? `${space.machine}/` : null;
  const term = terminals().find((t) => t.labels?.["studio.nvim"] === key
    && (!t.state || t.state === "live")
    && (prefix ? String(t.address).startsWith(prefix) : !String(t.address).includes("/")));
  if (term) return { address: term.address, key, studio: true, pane: panes().find((p) => p.terminal === term.address) ?? null };
  const tabs = new Set(space.tabs.map((t) => t.id));
  const mine = panes().filter((p) => tabs.has(p.tab) && p.terminal && p.program?.key === "nvim");
  const p = mine.find((x) => x.focused) ?? mine[0];
  return p ? { address: p.terminal, key, studio: false, pane: p } : null;
}

// Focus by terminal: a new tab's pane id can still change while it settles.
function show(pane) {
  run("tab.select", { id: pane.tab });
  run("pane.focus", pane.terminal ? { terminal: pane.terminal } : { pane: pane.pane });
}

// Where new terminals of a space start: its focused pane's folder, else its first pane's.
function folderOf(space) {
  const tabs = new Set(space.tabs.map((t) => t.id));
  const mine = panes().filter((p) => tabs.has(p.tab) && p.cwd);
  return (mine.find((p) => p.focused) ?? mine[0])?.cwd || space.folder || null;
}

// Spaces whose Neovim is starting (key → ms): a second click meanwhile waits
// for that one instead of starting another. Shared by copies (module scope).
const starting = new Map();

export async function openInNvim(req, cx) {
  const space = spaceFor(req);
  if (!space) { notify({ title: "Neovim", body: "No space on that machine to open it in", level: "warning" }); return; }
  const on = space.machine ?? null;
  const line = req.line === "$" ? "$" : Math.max(1, Number(req.line) || 1);
  const col = Math.max(1, Number(req.col) || 1);
  let n = nvimOf(space);
  const since = starting.get(keyOf(space));
  if (!n && since && Date.now() - since < 8000) {
    await until(cx, () => nvimOf(space)?.pane, 8000);
    n = nvimOf(space);
    if (!n) return;
  }

  if (n) {
    if (req.path) {
      const at = line === "$" ? "'normal! G'" : `'call cursor(${line}, ${col})'`;
      const expr = `execute(['drop ' . fnameescape(${vimStr(req.path)}), ${at}, 'normal! zz', 'redraw'])`;
      const r = await exec("sh", ["-c", REMOTE, "studio-nvim", localId(n.address), n.studio ? n.key : "", expr], { on, timeout: 8000 }).catch((e) => ({ code: 1, stderr: String(e) }));
      if (r.code !== 0) notify({ title: "Neovim", body: (r.stderr || r.stdout || "Could not open the file").trim().slice(0, 240), level: "error" });
    }
    if (n.pane) show(n.pane);
    else {
      // Parked (no pane): give it a tab again.
      run("terminal.keep", { terminal: n.address, place: "tab" });
      const p = await until(cx, () => panes().find((x) => x.terminal === n.address));
      if (p) show(p);
    }
    return;
  }

  const key = keyOf(space);
  starting.set(key, Date.now());
  try { await startNvim(space, req, line, col, cx); } finally { starting.delete(key); }
}

// Like `nvim .` in the project: the git root of the space's folder (else the
// folder itself). With no file asked for, it opens the project's README (see
// PICK) beside the file explorer, or the explorer alone when there is none.
async function startNvim(space, req, line, col, cx) {
  const on = space.machine ?? null, key = keyOf(space);
  let folder = req.root || folderOf(space);
  if (folder && !req.root) {
    const top = await exec("git", ["rev-parse", "--show-toplevel"], { cwd: folder, on, timeout: 4000 }).catch(() => null);
    if (top?.code === 0 && top.stdout.trim()) folder = top.stdout.trim();
  }
  let args;
  if (req.path) args = [line === "$" ? "+normal! G" : `+call cursor(${line}, ${col})`, req.path];
  else {
    const pick = folder ? await exec("sh", ["-c", PICK], { cwd: folder, on, timeout: 4000 }).catch(() => null) : null;
    const file = pick?.code === 0 ? pick.stdout.trim() : "";
    args = file ? ["+silent! Neotree show", file] : ["."];
  }
  const r = await hc(["run", "--json", "--bg", "--keep", "--outlive-parent", "--no-notify",
    ...(on ? ["--on", on] : []),
    "--label", `herdr.space=${localId(space.id)}`, "--label", `herdr.tab=tb${hex(32)}`, "--label", `studio.nvim=${key}`,
    ...(folder ? ["--cwd", folder] : []),
    "--", "sh", "-c", START, "studio-nvim", key, ...args]).catch((e) => ({ code: 1, stderr: String(e) }));
  if (r.code !== 0) { notify({ title: "Neovim", body: (r.stderr || r.stdout || "Could not start Neovim").trim().slice(0, 240), level: "error" }); return; }
  let address = null;
  try { address = JSON.parse(r.stdout).address; } catch { /* found below by label */ }
  const p = await until(cx, () => {
    const found = address ? panes().find((x) => x.terminal === address) : nvimOf(space)?.pane;
    return found ?? null;
  }, 5000);
  if (p) show(p);
}

// Send a tab's terminal to the right of the shown tab's first pane, so the tab
// ends with two panes: its first and the one sent. Every other pane goes: a
// terminal back to a tab of its own, still running; a mod pane is closed. The
// right drawer closes to give the two panes the room.
export async function sendToPane(req, cx) {
  // terminal.park / terminal.keep act on the SHOWN tab, so this only runs while
  // the request's space is shown, and checks again before each move.
  const space = spaces().find((s) => s.id === req.space && s.active);
  const target = space?.tabs.find((t) => t.active);
  const src = space?.tabs.find((t) => t.id === req.tab);
  if (!space || !target || !src || src.id === target.id) return;
  const showing = () => spaces().find((s) => s.active)?.tabs.find((t) => t.active)?.id === target.id;
  const fromPanes = panes().filter((p) => p.tab === src.id && p.terminal);
  const moving = fromPanes.find((p) => p.focused) ?? fromPanes[0];
  if (!moving) { notify({ title: "Send to pane", body: "Only terminals can move to a pane", level: "warning" }); return; }

  const sent = { ...(shared("studio.sent") ?? {}) };
  for (const t of Object.keys(sent)) if (!terminals().some((x) => x.address === t)) delete sent[t];
  const here = panes().filter((p) => p.tab === target.id);
  const main = here[0];
  for (const old of here.slice(1)) {
    if (!old.terminal) { run("pane.close", { pane: old.pane }); continue; }
    run("terminal.park", { terminal: old.terminal });
    await until(cx, () => !panes().some((p) => p.terminal === old.terminal));
    run("terminal.keep", { terminal: old.terminal, place: "tab" });
    const back = await until(cx, () => panes().find((p) => p.terminal === old.terminal));
    if (back) run("tab.rename", { id: back.tab, name: sent[old.terminal]?.name ?? "" });
    delete sent[old.terminal];
    // keep {place:"tab"} shows the new tab: come back before the next move.
    run("tab.select", { id: target.id });
    await until(cx, showing);
  }

  run("tab.select", { id: target.id });
  if (main) run("pane.focus", { pane: main.pane });
  if (!await until(cx, showing)) { setShared("studio.sent", sent); return; }
  run("terminal.park", { terminal: moving.terminal });
  await until(cx, () => !panes().some((p) => p.terminal === moving.terminal));
  if (!showing()) {
    // The person moved elsewhere meanwhile: give it its tab back instead.
    run("terminal.keep", { terminal: moving.terminal, place: "tab" });
    setShared("studio.sent", sent);
    return;
  }
  run("terminal.keep", { terminal: moving.terminal, place: "right" });
  await until(cx, () => panes().find((p) => p.terminal === moving.terminal));
  sent[moving.terminal] = { name: src.named ? src.name : null, into: target.id, index: space.tabs.findIndex((t) => t.id === src.id) + 1 };
  setShared("studio.sent", sent);
  if (main) run("pane.focus", { pane: main.pane });
  run("layout.hide", { id: "right-drawer" });
}

// Give a terminal sent to a pane its own tab again, where its tab was, with its
// name; the shown tab stays shown.
export async function unpane(req, cx) {
  const space = spaces().find((s) => s.active);
  const shown = space?.tabs.find((t) => t.active);
  if (!space || !panes().some((p) => p.terminal === req.terminal)) return;
  const sent = { ...(shared("studio.sent") ?? {}) };
  const info = sent[req.terminal];
  run("terminal.park", { terminal: req.terminal });
  await until(cx, () => !panes().some((p) => p.terminal === req.terminal));
  run("terminal.keep", { terminal: req.terminal, place: "tab" });
  const back = await until(cx, () => panes().find((p) => p.terminal === req.terminal));
  if (back) {
    run("tab.rename", { id: back.tab, name: info?.name ?? "" });
    if (info?.index) run("tab.move", { id: back.tab, index: info.index });
  }
  if (shown && spaces().some((s) => s.tabs.some((t) => t.id === shown.id))) run("tab.select", { id: shown.id });
  delete sent[req.terminal];
  setShared("studio.sent", sent);
}
