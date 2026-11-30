import { View, div, svg, image } from "gpui-kit";
import { h_flex, v_flex, Scrollbar, ScrollHandle } from "gpui-base";
import { fileIcon, folderIcon } from "./icons.js";
import { spaces, panes, focused, agents, exec, watchFolder, run, shared, setShared, window, checking, theme, nextCommand, home } from "herdr";

// "Project" tool window: the repo (or the focused folder) as a tree. Files and
// the folders above them are colored by Git status, JetBrains style. Clicking a
// file opens it in the Code Editor tool window (shared "studio.open").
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
// Agent edits come from the tracker in studio-status (shared "studio.activity").
const isLive = (entry, now = Date.now()) => Boolean(entry) && now - entry.at < 120000
  && agents().some((a) => entry.agents?.includes(a.address) && a.status === "working");
function ago(at, now = Date.now()) {
  const s = Math.max(0, Math.round((now - at) / 1000));
  return s < 60 ? `${s}s ago` : s < 3600 ? `${Math.round(s / 60)}m ago` : `${Math.round(s / 3600)}h ago`;
}
const SHOW_EDITS_MS = 30 * 60000;
const vcs = () => ({ M: D.cyan, A: D.green, N: D.orange, D: D.red, U: D.pink });
const VCS_LABEL = { M: "Modified", A: "Added", N: "Untracked", D: "Deleted", U: "Conflict" };
const RANK = { U: 5, M: 4, D: 3, A: 2, N: 1 };
const PER_FOLDER = 500, TOTAL = 4000;
const same = (a, b) => (a ?? null) === (b ?? null);
// Shared "studio.follow" as {root, on}: older builds kept the root alone.
function followScope(value) {
  if (typeof value === "string" && value) return { root: value, on: null };
  if (value && typeof value === "object" && typeof value.root === "string") return { root: value.root, on: value.on ?? null };
  return null;
}

function location() {
  const space = spaces().find((s) => s.active), f = focused();
  const pane = f?.pane ? panes().find((p) => p.pane === f.pane) : null;
  const on = f?.pane === null ? (f.terminal?.includes("/") ? f.terminal.split("/")[0] : null) : space?.machine ?? null;
  return { cwd: pane?.cwd || f?.cwd || space?.folder || null, on };
}

async function listDir(path, on) {
  const script = 'n=0; for p in "$1"/* "$1"/.[!.]* "$1"/..?*; do [ -e "$p" ] || [ -L "$p" ] || continue; name=${p##*/}; [ "$name" = .git ] && continue; if [ -d "$p" ]; then kind=d; else kind=f; fi; printf "%s\\0%s\\0" "$kind" "$name"; n=$((n+1)); [ "$n" -gt 500 ] && break; done; test -d "$1"';
  const r = await exec("sh", ["-c", script, "project", path], { on });
  if (r.code !== 0) throw new Error(r.stderr || "Cannot list this folder");
  const fields = r.stdout.split("\0"), out = [];
  for (let i = 0; i + 1 < fields.length; i += 2) out.push({ name: fields[i + 1], dir: fields[i] === "d" });
  return out.sort((a, b) => Number(b.dir) - Number(a.dir) || a.name.localeCompare(b.name));
}

export default class StudioProject extends View {
  init(_props, cx) {
    this.entries = new Map();
    this.folders = new Set();
    this.marks = {};
    this.dirMarks = {};
    this.memory = new Map();
    this.homes = new Map();    // another machine -> its home folder
    this.scroll = ScrollHandle.new();
    // An open request from before this start is not a reason to jump.
    this.revealSeen = shared("studio.open")?.at;
    this.refresh(cx);
    if (checking()) return;
    // "studio-project.follow" (palette, keys.json, herdr-app do) toggles auto follow.
    cx.spawn(async (cx) => {
      for (;;) {
        const command = await nextCommand();
        if (command === "follow") this.toggleFollow();
        cx.notify();
      }
    });
    cx.timer.every(1000, (cx) => {
      if (window()?.active === false || this.loading) return;
      if (Date.now() >= (this.pollAt ?? 0) || (this.dirtyAt && Date.now() >= this.dirtyAt)) this.refresh(cx);
    });
  }

  // The folder to show: the focused terminal's, or a repo pinned by an open
  // request (auto follow into another repo) until focus moves elsewhere.
  target() {
    const loc = location(), lk = JSON.stringify(loc);
    if (lk !== this.locKey) { this.locKey = lk; this.pinned = null; }
    return this.pinned ? { cwd: this.pinned.root, on: this.pinned.on } : loc;
  }

  key() { return JSON.stringify(this.target()); }

  watch(root, cx) {
    if (this.on || this.watching === root) return;
    this.watchHandle?.cancel();
    this.watching = root;
    cx.spawn(async (cx) => {
      try {
        while (this.watching === root) {
          this.watchHandle = watchFolder(root);
          const paths = await this.watchHandle;
          if (paths.length && this.watching === root) { this.dirtyAt = Date.now() + 400; cx.notify(); }
        }
      } catch { if (this.watching === root) this.watching = null; }
    });
  }

  async close() { this.watchHandle?.cancel(); }

  refresh(cx, force = false) {
    const loc = this.target(), key = JSON.stringify(loc);
    const visiting = key !== this.ctxKey;
    if (visiting) {
      if (this.ctxKey) this.memory.set(this.ctxKey, this.folders);
      this.ctxKey = key;
      this.folders = new Set(this.memory.get(key) ?? []);
      this.entries = new Map(); this.marks = {}; this.dirMarks = {};
      this.root = null; this.error = null; this.loading = false;
    } else if (this.loading && !force) return;
    this.on = loc.on;
    this.dirtyAt = 0;
    this.pollAt = Date.now() + 10000;
    if (!loc.cwd) { this.root = null; cx.notify(); return; }
    this.loading = true;
    const ctx = key;
    cx.spawn(async (cx) => {
      try {
        const top = await exec("git", ["rev-parse", "--show-toplevel"], { cwd: loc.cwd, on: loc.on }).catch(() => null);
        if (ctx !== this.ctxKey) return;
        const gitRoot = top?.code === 0 ? top.stdout.trim() : null;
        const root = gitRoot ?? loc.cwd;
        this.root = root; this.git = Boolean(gitRoot);
        // Auto follow there needs that machine's home (never follow the home folder).
        if (loc.on && !this.homes.has(loc.on)) {
          const h = await exec("sh", ["-c", 'printf %s "$HOME"'], { on: loc.on }).catch(() => null);
          if (h?.code === 0 && h.stdout) this.homes.set(loc.on, h.stdout);
        }
        this.watch(root, cx);
        const entries = new Map();
        let total = 0;
        this.limited = false;
        for (const path of ["", ...[...this.folders].sort()]) {
          if (path && !entries.has(path.split("/").slice(0, -1).join("/"))) continue;
          try {
            const list = await listDir(path ? `${root}/${path}` : root, loc.on);
            if (list.length > PER_FOLDER || total + list.length > TOTAL) this.limited = true;
            const kept = list.slice(0, Math.max(0, Math.min(PER_FOLDER, TOTAL - total)));
            total += kept.length;
            entries.set(path, kept);
          } catch { if (path) this.folders.delete(path); }
          if (ctx !== this.ctxKey) return;
        }
        const marks = {}, dirMarks = {};
        if (gitRoot) {
          const st = await exec("git", ["--no-optional-locks", "-c", "core.fsmonitor=false", "status", "--porcelain=v1", "-z", "--no-renames", "--untracked-files=all"], { cwd: gitRoot, on: loc.on }).catch(() => null);
          if (ctx !== this.ctxKey) return;
          if (st?.code === 0) for (const entry of st.stdout.split("\0").filter(Boolean).slice(0, 5000)) {
            const xy = entry.slice(0, 2), rel = entry.slice(3).replace(/\/$/, "");
            const m = xy === "??" ? "N" : xy.includes("U") || xy === "AA" || xy === "DD" ? "U" : xy.includes("A") ? "A" : xy.includes("D") ? "D" : "M";
            marks[rel] = m;
            const parts = rel.split("/");
            for (let i = 1; i < parts.length; i++) {
              const dir = parts.slice(0, i).join("/");
              if ((RANK[m] ?? 0) > (RANK[dirMarks[dir]] ?? 0)) dirMarks[dir] = m;
            }
          }
        }
        this.entries = entries; this.marks = marks; this.dirMarks = dirMarks; this.error = null;
      } catch (e) { if (ctx === this.ctxKey) this.error = String(e); }
      finally { if (ctx === this.ctxKey) this.loading = false; cx.notify(); }
    });
  }

  toggle(path, cx) {
    if (this.folders.has(path)) {
      for (const f of [...this.folders]) if (f === path || f.startsWith(`${path}/`)) { this.folders.delete(f); this.entries.delete(f); }
      cx.notify();
      return;
    }
    this.folders.add(path);
    const root = this.root, on = this.on, ctx = this.ctxKey;
    cx.spawn(async (cx) => {
      try {
        const list = await listDir(`${root}/${path}`, on);
        if (ctx === this.ctxKey && this.folders.has(path)) this.entries.set(path, list.slice(0, PER_FOLDER));
      } catch (e) { this.error = String(e); }
      cx.notify();
    });
    cx.notify();
  }

  // A file opened by hand: auto follow stops.
  openFile(path) {
    setShared("studio.follow", false);
    setShared("studio.open", { path: `${this.root}/${path}`, root: this.root, on: this.on ?? null, at: Date.now() });
    run("layout.select", { stack: "right-drawer", child: "editor-tw" });
    run("layout.show", { id: "right-drawer" });
  }

  // Auto follow needs a repo folder the tracker watches: not the home folder (or
  // above it), here or on another machine (whose home is known once listed).
  canFollow() {
    const h = this.on ? this.homes.get(this.on) : home(), root = this.root;
    return Boolean(root && h) && root !== "/" && root !== h && !h.startsWith(`${root}/`);
  }

  // An edit in the repo shown here (path and machine).
  mine(e) { return Boolean(this.root) && same(e.on, this.on) && e.path.startsWith(`${this.root}/`); }

  // Auto follow covers the repo shown here: shared "studio.follow" is {root, on}.
  toggleFollow() {
    const on = Boolean(followScope(shared("studio.follow")));
    if (!on && !this.canFollow()) return;
    setShared("studio.follow", on ? false : { root: this.root, on: this.on ?? null });
    if (on) return;
    const latest = (shared("studio.activity")?.files ?? []).find((e) => this.mine(e));
    if (latest && Date.now() - latest.at < 10 * 60000) {
      setShared("studio.open", { path: latest.path, root: latest.root, on: latest.on ?? null, at: Date.now(), auto: true, agent: latest.name, line: latest.line ?? 1 });
      run("layout.select", { stack: "right-drawer", child: "editor-tw" });
      run("layout.show", { id: "right-drawer" });
    }
  }

  // Open the folders down to `rel` and scroll it into view.
  revealPath(rel, cx) {
    const parts = rel.split("/");
    parts.pop();
    const ctx = this.ctxKey, root = this.root, on = this.on;
    cx.spawn(async (cx) => {
      let acc = "";
      for (const part of parts) {
        acc = acc ? `${acc}/${part}` : part;
        this.folders.add(acc);
        if (!this.entries.has(acc)) {
          try {
            const list = await listDir(`${root}/${acc}`, on);
            if (ctx !== this.ctxKey) return;
            this.entries.set(acc, list.slice(0, PER_FOLDER));
          } catch { return; }
        }
      }
      this.scrollTarget = rel;
      cx.notify();
    });
  }

  rows(prefix, depth, out) {
    for (const e of this.entries.get(prefix) ?? []) {
      if (out.length >= TOTAL) break;
      const path = prefix ? `${prefix}/${e.name}` : e.name;
      const open = this.folders.has(path);
      out.push({ path, name: e.name, dir: e.dir, depth, open, mark: e.dir ? this.dirMarks[path] : this.marks[path] });
      if (e.dir && open) this.rows(path, depth + 1, out);
    }
    return out;
  }

  render(cx) {
    D = palette();
    const request = shared("studio.open");
    if (request?.at && request.at !== this.revealSeen) { this.revealSeen = request.at; this.wantReveal = request; }
    if (this.wantReveal) {
      const want = this.wantReveal;
      if (want.root && (want.root !== this.root || !same(want.on, this.on))) {
        if (this.pinned?.root !== want.root || !same(this.pinned?.on, want.on)) this.pinned = { root: want.root, on: want.on ?? null };
      } else if (want.root === this.root && !this.loading && this.entries.has("")) {
        this.wantReveal = null;
        if (want.path?.startsWith(`${this.root}/`)) this.revealPath(want.path.slice(this.root.length + 1), cx);
      }
    }
    if (this.key() !== this.ctxKey) this.refresh(cx);
    const VCS = vcs();
    const rows = this.rows("", 0, []);
    if (this.scrollTarget) {
      const index = rows.findIndex((r) => r.path === this.scrollTarget);
      if (index >= 0) this.scroll.scroll_to_item(index, "center");
      this.scrollTarget = null;
    }
    const canFollow = this.canFollow(), scope = followScope(shared("studio.follow"));
    // A home folder: auto follow switches off. Another repo (or machine): it moves along.
    if (scope && this.root && !this.loading) {
      if (!canFollow) { if (!this.on || this.homes.has(this.on)) setShared("studio.follow", false); }
      else if (scope.root !== this.root || !same(scope.on, this.on)) setShared("studio.follow", { root: this.root, on: this.on ?? null });
    }
    const now = Date.now(), following = canFollow && Boolean(scope);
    const edits = new Map(), liveDirs = new Set();
    for (const e of shared("studio.activity")?.files ?? []) {
      if (!this.mine(e) || now - e.at > SHOW_EDITS_MS) continue;
      const rel = e.path.slice(this.root.length + 1);
      if (!edits.has(rel)) edits.set(rel, e);
      if (isLive(e, now)) {
        const parts = rel.split("/");
        for (let i = 1; i < parts.length; i++) liveDirs.add(parts.slice(0, i).join("/"));
      }
    }
    const latest = (shared("studio.activity")?.files ?? []).find((e) => this.mine(e));
    // Another machine has no file events here: an agent's edit there refreshes the tree.
    if (this.on && latest && latest.at > (this.editSeen ?? 0)) {
      if (this.editSeen !== undefined) this.dirtyAt = Date.now() + 400;
      this.editSeen = latest.at;
    }
    const latestLive = isLive(latest, now);
    const pulse = (el) => el.loop("opacity", { from: 0.25, to: 1, period: 1000 });
    const current = shared("studio.open");
    const currentRel = current?.root === this.root && same(current?.on, this.on) && current?.path?.startsWith(`${this.root}/`) ? current.path.slice(this.root.length + 1) : null;
    const rootName = this.root?.split("/").filter(Boolean).pop() ?? "";
    const changed = Object.keys(this.marks).length;
    const action = (id, name, tip, fn) => div().id(id).size(22).flex_none().flex().items_center().justify_center().rounded(5).cursor_pointer()
      .text_color(D.muted).hover((s) => s.bg(D.hover).text_color(D.fg)).tooltip(tip).on_click(fn).child(svg(icon(name)).size(14));

    return v_flex().id("studio-project").size_full().min_h(0).bg(D.chrome).text_color(D.fg)
      .child(h_flex().h(34).flex_none().pl(12).pr(6).gap(4).items_center().border_b(1).border_color(D.line)
        .child(div().text_size(12.5).font_semibold().child("Project"))
        .child(svg(icon("chevron-small")).size(11).text_color(D.muted))
        .child(div().flex_1())
        .child(div().id("project-follow").size(22).flex_none().flex().items_center().justify_center().rounded(5)
          .bg(following ? alpha(D.accent, "2e") : D.chrome).text_color(following ? D.accent : D.muted)
          .when(canFollow, (el) => el.cursor_pointer()
            .hover((s) => s.bg(following ? alpha(D.accent, "40") : D.hover).text_color(following ? D.accent : D.fg))
            .on_click(() => this.toggleFollow()))
          .when(!canFollow, (el) => el.opacity(0.35))
          .tooltip(!canFollow ? "Auto follow is off in the home folder: open a project folder" : following ? "Auto follow on: files open as agents edit them. Opening a file yourself turns it off." : "Follow agent edits")
          .child(svg(icon("crosshair")).size(14)))
        .child(action("project-refresh", "refresh", "Refresh", (_e, cx) => this.refresh(cx, true)))
        .child(action("project-collapse", "collapse", "Collapse all", (_e, cx) => { this.folders.clear(); for (const k of [...this.entries.keys()]) if (k) this.entries.delete(k); cx.notify(); }))
        .child(action("project-hide", "minus", "Hide", () => run("layout.hide", { id: "left-drawer" }))))
      // Auto follow strip
      .when(following, (el) => el.child(h_flex().id("follow-strip").h(24).flex_none().px(12).gap(6).items_center().bg(alpha(D.accent, "14")).border_b(1).border_color(D.line).text_size(11)
        .child(div().size(6).rounded(3).flex_none().bg(D.accent).when(latestLive, pulse))
        .child(div().flex_none().text_color(D.accent).child("Following agents here"))
        .child(div().flex_1().min_w(0).truncate().text_color(D.muted).child(latestLive ? `${latest.name} · ${latest.path.split("/").pop()}` : "waiting for the next edit"))
        .child(div().id("follow-off").flex_none().text_color(D.muted).cursor_pointer().hover((s) => s.text_color(D.fg)).tooltip("Stop following")
          .on_click(() => setShared("studio.follow", false)).child(svg(icon("x")).size(11)))))
      // Root row
      .when(Boolean(this.root), (el) => el.child(h_flex().h(28).flex_none().px(10).gap(7).items_center().text_size(12.5)
        .child(svg(icon("folder")).size(14).text_color(D.accent))
        .child(div().font_semibold().child(rootName || "/"))
        .child(div().flex_1().min_w(0).truncate().text_size(11).text_color(D.muted).child(this.root.replace(/^\/Users\/[^/]+/, "~")))
        .when(changed > 0, (e) => e.child(div().id("root-changed").flex_none().text_size(10.5).text_color(D.cyan).tooltip("Changed files").child(`${changed}△`)))))
      .child(div().flex_1().min_h(0).relative()
        .child(v_flex().id("project-tree").absolute().inset_0().overflow_y_scroll().track_scroll(this.scroll).pb(8)
          .children(rows.map((r) => {
            const isOpen = !r.dir && r.path === currentRel;
            const vcs = r.mark ? VCS[r.mark] : null;
            const edit = r.dir ? null : edits.get(r.path);
            const live = edit ? isLive(edit, now) : r.dir && liveDirs.has(r.path);
            return h_flex().id(`node-${r.path}`).h(24).flex_none().pl(12 + r.depth * 16).pr(10).gap(6).items_center().cursor_pointer().text_size(12.5)
              .when(isOpen, (e) => e.bg(D.sel)).hover((s) => s.bg(D.hover))
              .drag_paths([`${this.root}/${r.path}`], { on: this.on ?? null })
              .on_click((_e, cx) => r.dir ? this.toggle(r.path, cx) : this.openFile(r.path))
              .child(r.dir ? svg(icon(r.open ? "chevron-down" : "chevron-right")).size(11).flex_none().text_color(D.muted) : div().w(11).flex_none())
              .child(r.dir ? folderIcon(r.name, r.open) : fileIcon(r.name))
              .child(div().flex_none().whitespace_nowrap().text_color(vcs ?? D.fg).when(isOpen, (e) => e.font_semibold()).child(r.name))
              .child(div().flex_1())
              .when(Boolean(edit), (e) => e.child(h_flex().id(`edit-${r.path}`).flex_none().gap(4).items_center().tooltip(`Edited by ${edit.name} · ${ago(edit.at, now)}`)
                .child(edit.icon ? (edit.tint ? svg(edit.icon).size(12).text_color(D.fg) : image(edit.icon).size(12)) : svg(icon("sparkles")).size(12).text_color(D.accent))
                .when(live, (x) => x.child(pulse(div().size(6).rounded(3).bg(D.accent))))))
              .when(r.dir && live, (e) => e.child(pulse(div().id(`live-${r.path}`).size(6).rounded(3).flex_none().bg(D.accent)).tooltip("An agent is editing in here")))
              .when(Boolean(r.mark) && !r.dir, (e) => e.child(div().flex_none().text_size(10.5).font_semibold().text_color(vcs).tooltip(VCS_LABEL[r.mark]).child(r.mark === "N" ? "U" : r.mark)))
              .when(Boolean(r.mark) && r.dir, (e) => e.child(div().size(5).rounded(3).flex_none().bg(vcs)));
          }))
          .when(!rows.length, (el) => el.child(div().p(12).text_size(12).text_color(D.muted).child(this.error || (this.loading ? "Loading…" : this.root ? "Empty folder" : "No folder: focus a terminal"))))
          .when(Boolean(this.limited), (el) => el.child(div().p(10).text_size(11).text_color(D.muted).child("Showing the first 500 entries per folder"))))
        .child(Scrollbar.vertical("project-tree").absolute().inset_0()));
  }
}
