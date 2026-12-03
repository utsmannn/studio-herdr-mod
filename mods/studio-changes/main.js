import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex, InputState, Input, Scrollbar } from "gpui-base";
import { spaces, panes, focused, exec, run, layout, checking, theme, setShared, notify } from "herdr";
import { fileIcon, folderIcon } from "./fileicons.js";

// "Changes" tool window (right drawer), drawn like the Git tool window's
// Changes column: the uncommitted files of the focused folder's repo as a
// folder tree (or a flat list) with status colors and +/− counts, and a commit
// box (git add -A + git commit, as in Git). Clicking a file opens it in the
// space's Neovim at its first changed line (shared "studio.nvim.req", handled by
// studio-tabs); the side-by-side diff and the Log stay in the Git tool window.
// Light on purpose: it reads git only while it is shown (every 4 s, and when
// the focused folder changes), and redraws only when the result changes.
let D = {};
function palette() {
  const t = theme();
  return {
    bg: t.background, chrome: t.chrome, hover: t.hover, line: t.border, sel: t.selected,
    fg: t.foreground, muted: t.muted, dim: t.dim, accent: t.accent, ink: t.accent_foreground,
    red: t.ansi1, green: t.ansi2, yellow: t.ansi3, blue: t.ansi4, pink: t.ansi5, cyan: t.ansi6, orange: t.blocked,
  };
}
const icon = (name) => `mods/studio-rail/icons/${name}.svg`;
const READ = ["--no-optional-locks", "-c", "core.fsmonitor=false", "-c", "diff.autoRefreshIndex=false"];
const status = () => ({
  M: { label: "Modified", color: D.cyan, mark: "M" },
  A: { label: "Added", color: D.green, mark: "A" },
  D: { label: "Deleted", color: D.red, mark: "D" },
  U: { label: "Conflict", color: D.pink, mark: "U" },
  N: { label: "Untracked", color: D.orange, mark: "?" },
});

function location() {
  const space = spaces().find((s) => s.active), f = focused();
  const pane = f?.pane ? panes().find((p) => p.pane === f.pane) : null;
  const on = f?.pane === null ? (f.terminal?.includes("/") ? f.terminal.split("/")[0] : null) : space?.machine ?? null;
  return { cwd: pane?.cwd || f?.cwd || space?.folder || null, on, space: space?.id ?? null };
}

function find(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) {
    const found = find(child, id);
    if (found) return found;
  }
  return null;
}

// Shown: the right drawer is open on this tool window. Not gated on window()
// visibility: it reads false while the person watches this layout on another screen.
function shown() {
  const drawer = find(layout(), "right-drawer");
  return Boolean(drawer && !drawer.hidden && drawer.active === "changes-tw");
}

export default class StudioChanges extends View {
  init(_props, cx) {
    this.files = [];
    this.root = null;
    this.branch = null;
    this.error = null;
    this.loading = false;
    this.collapsed = new Set();
    this.listMode = localStorage.getItem("listMode") === "list" ? "list" : "tree";
    this.selected = null;
    this.message = ""; this.busy = false; this.note = null; this.typing = false;
    this.input = InputState.new({ placeholder: "Commit message" });
    this.input.on("change", (_e, cx) => {
      const had = Boolean(this.message.trim());
      this.message = this.input.value();
      if (had !== Boolean(this.message.trim())) cx.notify();
    });
    this.input.on("submit", (_e, cx) => this.commit(cx));
    this.input.on("focus", (_e, cx) => { this.typing = true; cx.notify(); });
    this.input.on("blur", (_e, cx) => { this.typing = false; cx.notify(); });
    if (checking()) return;
    // Also once before it was ever read, in case the first render came before the layout settled.
    cx.timer.every(4000, (cx) => { if (shown() || this.ctx === undefined) this.refresh(cx); });
  }

  refresh(cx, force = false) {
    const loc = location(), ctx = JSON.stringify([loc.cwd, loc.on]);
    if (this.loading && !force) return;
    if (ctx !== this.ctx) { this.ctx = ctx; this.files = []; this.root = null; this.branch = null; this.error = null; this.seen = null; this.note = null; }
    if (!loc.cwd) { this.error = "No folder"; cx.notify(); return; }
    this.loading = true;
    cx.spawn(async (cx) => {
      let next;
      try {
        const top = await exec("git", ["rev-parse", "--show-toplevel"], { cwd: loc.cwd, on: loc.on });
        if (top.code !== 0) next = { root: null, branch: null, files: [], error: "Not a git repository" };
        else {
          const root = top.stdout.trim(), git = (args) => exec("git", [...READ, ...args], { cwd: root, on: loc.on });
          const [st, head, branch] = await Promise.all([
            git(["status", "--porcelain=v1", "-z", "--no-renames", "--untracked-files=all"]),
            git(["rev-parse", "--verify", "-q", "HEAD"]),
            git(["rev-parse", "--abbrev-ref", "HEAD"]),
          ]);
          if (st.code !== 0) throw new Error(st.stderr);
          const entries = st.stdout.split("\0").filter(Boolean).slice(0, 2000);
          const stats = {};
          if (entries.some((e) => !e.startsWith("??"))) {
            const num = await git(head.code === 0 ? ["diff", "HEAD", "--numstat", "-z", "--no-renames"] : ["diff", "--cached", "--numstat", "-z", "--no-renames"]);
            for (const entry of num.stdout.split("\0")) {
              const [a, d, ...parts] = entry.split("\t");
              if (parts.length) stats[parts.join("\t")] = { add: Number(a) || 0, del: Number(d) || 0 };
            }
          }
          const files = entries.map((entry) => {
            const xy = entry.slice(0, 2), path = entry.slice(3);
            const s = xy.includes("U") || xy === "AA" || xy === "DD" ? "U" : xy === "??" ? "N" : xy.includes("D") ? "D" : xy.includes("A") ? "A" : "M";
            return { path, status: s, ...(stats[path] ?? { add: 0, del: 0 }) };
          });
          next = { root, branch: branch.code === 0 ? branch.stdout.trim() : null, files, error: null, hasHead: head.code === 0, on: loc.on, space: loc.space };
        }
      } catch (e) { next = { root: this.root, branch: this.branch, files: this.files, error: String(e).slice(0, 200) }; }
      finally { this.loading = false; }
      if (this.ctx !== ctx) return;   // the focused folder moved meanwhile
      const key = JSON.stringify(next);
      if (key === this.seen) return;   // nothing changed: no redraw
      this.seen = key;
      Object.assign(this, next);
      this.redraw(cx);
    });
  }

  // Redraw, then once more shortly after: an icon drawn for the first time is
  // still loading on the first frame, and nothing else redraws this panel.
  redraw(cx) {
    cx.notify();
    cx.spawn(async (cx) => { await cx.sleep(350); cx.notify(); });
  }

  // Commit everything, as the Git tool window does: git add -A, git commit -m.
  commit(cx) {
    if (!this.message.trim() || !this.root || this.busy || !this.files.length) return;
    const root = this.root, on = this.on ?? null, ctx = this.ctx, message = this.message.trim();
    this.busy = true; this.note = null;
    cx.spawn(async (cx) => {
      try {
        for (const args of [["add", "-A"], ["commit", "-m", message]]) {
          const r = await exec("git", args, { cwd: root, on });
          if (r.code !== 0) throw new Error((r.stderr || r.stdout).trim());
        }
        if (ctx === this.ctx) { this.message = ""; this.input.set_value(""); this.note = "Committed"; }
      } catch (e) { if (ctx === this.ctx) this.note = `Commit failed: ${String(e?.message ?? e).slice(0, 200)}`; }
      finally { this.busy = false; this.refresh(cx, true); cx.notify(); }
    });
    cx.notify();
  }

  // Open in Neovim at the first changed line (git diff -U0's first hunk).
  open(f, cx) {
    this.selected = f.path;
    cx.notify();
    if (f.status === "D") { notify({ title: "Changes", body: `${f.path} is deleted`, level: "info" }); return; }
    const root = this.root, on = this.on ?? null, space = this.space;
    cx.spawn(async () => {
      let line = 1;
      if (f.status !== "N" && f.status !== "A") {
        const r = await exec("git", [...READ, "diff", "-U0", "--no-color", ...(this.hasHead ? ["HEAD"] : []), "--", f.path], { cwd: root, on }).catch(() => null);
        const m = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,(\d+))? @@/m.exec(r?.stdout ?? "");
        if (m) line = Math.max(1, Number(m[1]));
      }
      setShared("studio.nvim.req", { at: Date.now(), path: `${root}/${f.path}`, line, root, space });
    });
  }

  fileRow(f, depth, showDir) {
    const parts = f.path.split("/"), name = parts.pop(), on = this.selected === f.path, st = this.STATUS[f.status] ?? this.STATUS.M;
    return h_flex().id(`file-${f.path}`).h(24).flex_none().pl(8 + depth * 14).pr(8).gap(6).items_center().rounded(5).cursor_pointer()
      .when(on, (e) => e.bg(D.sel)).hover((s) => s.bg(D.hover))
      .tooltip(`${st.label}: ${f.path}${f.status === "D" ? "" : " · open in Neovim"}`)
      .on_click((_e, cx) => this.open(f, cx))
      .child(fileIcon(name))
      .child(h_flex().flex_1().min_w(0).gap(5).items_center().text_size(12)
        .child(div().flex_none().text_color(st.color).when(on, (e) => e.font_semibold()).when(f.status === "D", (e) => e.line_through()).child(name))
        .when(showDir && parts.length > 0, (e) => e.child(div().min_w(0).truncate().text_size(11).text_color(D.muted).child(parts.join("/")))))
      .when(f.add > 0, (e) => e.child(div().flex_none().text_size(10.5).text_color(D.green).child(`+${f.add}`)))
      .when(f.del > 0, (e) => e.child(div().flex_none().text_size(10.5).text_color(D.red).child(`−${f.del}`)));
  }

  // Folders hold their files; a folder holding only one folder joins it ("src/app/api").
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
          .on_click((_e, cx) => { if (open) this.collapsed.add(d.path); else this.collapsed.delete(d.path); this.redraw(cx); })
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

  render(cx) {
    D = palette();
    this.STATUS = status();
    const visible = shown();
    // Refresh when it comes into view or the focused folder moves.
    if (!checking() && visible) {
      const loc = location(), ctx = JSON.stringify([loc.cwd, loc.on]);
      if (!this.wasShown || ctx !== this.askedCtx) { this.askedCtx = ctx; cx.spawn(async (cx) => this.refresh(cx, true)); }
    }
    this.wasShown = visible;
    const add = this.files.reduce((n, f) => n + f.add, 0), del = this.files.reduce((n, f) => n + f.del, 0);
    const canCommit = Boolean(this.message.trim() && this.root && this.files.length && !this.busy);
    const repo = this.root ? this.root.split("/").pop() : null;
    const tool = (id, name, tip, fn) => div().id(id).size(22).flex_none().flex().items_center().justify_center().rounded(5).cursor_pointer()
      .text_color(D.muted).hover((s) => s.bg(D.hover).text_color(D.fg)).tooltip(tip).on_click(fn).child(svg(icon(name)).size(14));
    const listBtn = (id, name, tip) => div().id(`listmode-${id}`).size(20).flex_none().flex().items_center().justify_center().rounded(4).cursor_pointer()
      .bg(this.listMode === id ? D.sel : D.chrome).text_color(this.listMode === id ? D.fg : D.muted).hover((s) => s.text_color(D.fg)).tooltip(tip)
      .on_click((_e, cx) => { this.listMode = id; localStorage.setItem("listMode", id); this.redraw(cx); }).child(svg(icon(name)).size(12));
    const empty = this.error || (this.loading ? "Loading changes…" : this.root ? "No uncommitted changes" : this.ctx === undefined ? "Loading changes…" : "No folder");

    return v_flex().id("studio-changes").size_full().min_h(0).bg(D.chrome).text_color(D.fg).text_size(12.5)
      // Header, as the Git tool window's: name, branch, changed count, +/−
      .child(h_flex().h(34).flex_none().pl(12).pr(6).gap(8).items_center().border_b(1).border_color(D.line)
        .child(svg(icon("file-diff")).size(14).flex_none().text_color(D.accent))
        .child(div().flex_none().font_semibold().child("Changes"))
        .when(Boolean(this.branch), (el) => el.child(h_flex().h(20).px(7).gap(5).min_w(0).items_center().rounded(10).bg(D.bg).border_1().border_color(D.line).text_size(11)
          .child(svg(icon("git-branch")).size(11).flex_none().text_color(D.accent))
          .child(div().min_w(0).max_w(110).truncate().child(this.branch))))
        .child(div().flex_none().text_size(11.5).text_color(D.muted).child(`${this.files.length} changed`))
        .when(add > 0, (el) => el.child(div().flex_none().text_size(11.5).font_semibold().text_color(D.green).child(`+${add}`)))
        .when(del > 0, (el) => el.child(div().flex_none().text_size(11.5).font_semibold().text_color(D.red).child(`−${del}`)))
        .child(div().flex_1())
        .child(tool("ch-refresh", "refresh", "Refresh", (_e, cx) => this.refresh(cx, true)))
        .child(tool("ch-git", "git-compare", "Diff and Log (Git tool window)", () => run("layout.show", { id: "bottom-drawer" })))
        .child(tool("ch-hide", "minus", "Hide", () => run("layout.hide", { id: "right-drawer" }))))
      // CHANGES: the repo, flat list or tree
      .child(h_flex().h(26).flex_none().pl(12).pr(6).gap(6).items_center()
        .child(div().flex_none().text_size(10.5).font_semibold().text_color(D.muted).child("CHANGES"))
        .child(div().flex_1().min_w(0).truncate().text_size(10.5).text_color(D.muted).child(repo ?? ""))
        .child(listBtn("list", "list", "Flat list"))
        .child(listBtn("tree", "list-tree", "Tree by folder")))
      .child(div().flex_1().min_h(0).relative()
        .child(v_flex().id("changes-files").absolute().inset_0().overflow_y_scroll().px(4).pb(6).gap(1)
          .children(this.listMode === "tree" ? this.treeRows() : this.files.map((f) => this.fileRow(f, 0, true)))
          .when(!this.files.length, (e) => e.child(div().p(8).text_size(12).text_color(D.muted).child(empty))))
        .child(Scrollbar.vertical("changes-files").absolute().inset_0()))
      // Commit box, as in the Git tool window
      .child(v_flex().flex_none().p(8).gap(6).border_t(1).border_color(D.line)
        .child(div().id("ch-commit-message").h(32).px(10).flex().items_center().rounded(6).bg(D.bg).border_1().border_color(this.typing ? D.accent : D.line).cursor_text()
          .child(Input.new(this.input).h_full().text_size(12).text_color(D.fg)))
        .child(h_flex().gap(6).items_center()
          .child(div().id("ch-note").flex_1().min_w(0).truncate().text_size(11).text_color(this.note?.startsWith("Commit failed") ? D.red : this.note ? D.green : D.muted)
            .when(Boolean(this.note), (e) => e.tooltip(this.note)).child(this.note ?? "Stages everything (git add -A)"))
          .child(h_flex().id("ch-commit").h(28).px(12).gap(6).flex_none().items_center().rounded(6).text_size(12).font_semibold()
            .bg(canCommit ? D.accent : D.sel).text_color(canCommit ? D.ink : D.muted).when(canCommit, (e) => e.cursor_pointer())
            .tooltip("Commit all changes")
            .on_click((_e, cx) => this.commit(cx))
            .child(svg(icon("git-commit")).size(13))
            .child(this.busy ? "Committing…" : "Commit"))));
  }
}
