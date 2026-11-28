import { agents, terminals, panes, exec, readTextFile, watchFolder, shared, setShared, run, home } from "herdr";

// Which files are agents editing right now?
//
// Herdr knows each agent's status and folder but not what it touches, so this
// watches the repos where agents are working (native file events, no polling)
// and credits each changed file to the working agent whose folder is closest.
// Results go to shared "studio.activity" (newest first, at most 80, 6 hours),
// which the Project tree, Agents cards, Code Editor and status bar read.
// Shared "studio.follow" holds the repo the Project tool window shows while auto
// follow is on: the newest edit inside it is opened in the editor.

// Build output, caches and editor droppings: never an agent's edit.
const IGNORE = /(^|\/)(\.git|node_modules|target|dist|build|out|coverage|\.next|\.nuxt|\.svelte-kit|\.turbo|\.cache|\.parcel-cache|__pycache__|\.pytest_cache|\.venv|venv|\.gradle|\.idea|DerivedData|Pods)(\/|$)|\.(swp|swo|swx|tmp|lock|log|pyc)$|~$|(^|\/)\.DS_Store$|(^|\/)4913$/;
const TAIL_MS = 20000;   // keep crediting an agent this long after it stops working
const KEEP_MS = 6 * 3600 * 1000;
const MAX = 80;
const MAX_TEXT = 400000, MAX_TEXTS = 60;

// The first line that differs (1-based).
function firstChangedLine(before, after) {
  const a = before.split("\n"), b = after.split("\n");
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i++;
  return i + 1;
}

export class EditTracker {
  constructor() {
    this.recent = new Map();   // agent address -> { at, cwd, name, icon, tint }
    this.rootOf = new Map();   // folder -> repo root (null: don't watch, undefined: resolving)
    this.roots = new Map();    // root -> { handle }
    this.pending = new Map();  // path -> entry, waiting for the next flush
    this.flushedAt = 0;
    this.texts = new Map();    // path -> last seen text, to find the line an edit touched
  }

  stop() {
    for (const w of this.roots.values()) w.handle?.cancel();
    this.roots.clear();
  }

  tick(cx) {
    const now = Date.now();
    const cwdOf = new Map(terminals().map((t) => [t.address, t.cwd]));
    for (const a of agents()) {
      // Remote agents can't be watched from here: watchFolder is local only.
      if (a.status !== "working" || a.address.includes("/")) continue;
      const cwd = cwdOf.get(a.address) || panes().find((p) => p.pane === a.pane)?.cwd;
      if (!cwd) continue;
      this.recent.set(a.address, {
        at: now, cwd,
        name: a.pane_name || a.program?.name || a.app || "Agent",
        icon: a.program?.icon ?? null, tint: Boolean(a.program?.tint),
      });
    }
    for (const [address, r] of this.recent) if (now - r.at > TAIL_MS) this.recent.delete(address);

    const want = new Set();
    for (const r of this.recent.values()) {
      if (!this.rootOf.has(r.cwd)) { this.resolve(r.cwd, cx); continue; }
      const root = this.rootOf.get(r.cwd);
      if (root) want.add(root);
    }
    for (const root of want) if (!this.roots.has(root)) this.watch(root, cx);
    for (const [root, w] of this.roots) if (!want.has(root)) { w.handle?.cancel(); this.roots.delete(root); }
    this.flush();
  }

  // The repo an agent works in; never the home folder or anything above it.
  resolve(cwd, cx) {
    this.rootOf.set(cwd, undefined);
    cx.spawn(async () => {
      const top = await exec("git", ["rev-parse", "--show-toplevel"], { cwd }).catch(() => null);
      const root = top?.code === 0 ? top.stdout.trim() : cwd;
      const h = home();
      this.rootOf.set(cwd, root === "/" || root === h || h.startsWith(`${root}/`) ? null : root);
    });
  }

  watch(root, cx) {
    const w = {};
    this.roots.set(root, w);
    cx.spawn(async () => {
      try {
        while (this.roots.get(root) === w) {
          w.handle = watchFolder(root);
          const paths = await w.handle;
          if (this.roots.get(root) !== w) break;
          if (paths.length) await this.credit(root, paths);
        }
      } catch {
        if (this.roots.get(root) === w) this.roots.delete(root);
      }
    });
  }

  async credit(root, paths) {
    const rel = [...new Set(paths)]
      .filter((p) => p.startsWith(`${root}/`))
      .map((p) => p.slice(root.length + 1))
      .filter((p) => p && !IGNORE.test(p))
      .slice(0, 200);
    if (!rel.length) return;
    // Files that still exist (a folder event or a deleted temp file is not an edit).
    const listed = await exec("sh", ["-c", 'cd "$1" || exit 1; shift; for p; do [ -f "$p" ] && printf "%s\\0" "$p"; done; exit 0', "studio", root, ...rel]).catch(() => null);
    let files = listed?.code === 0 ? listed.stdout.split("\0").filter(Boolean) : [];
    if (!files.length) return;
    const ignored = await exec("git", ["check-ignore", "-z", "--", ...files], { cwd: root }).catch(() => null);
    if (ignored?.code === 0) {
      const skip = new Set(ignored.stdout.split("\0").filter(Boolean));
      files = files.filter((f) => !skip.has(f));
    }
    const now = Date.now(), self = shared("studio.selfWrite");
    const candidates = [...this.recent.entries()].filter(([, a]) => this.rootOf.get(a.cwd) === root);
    if (!candidates.length) return;
    for (const f of files) {
      const path = `${root}/${f}`;
      // The person's own save from the Code Editor.
      if (self?.path === path && now - self.at < 4000) continue;
      const inside = candidates.filter(([, a]) => path.startsWith(`${a.cwd}/`));
      const pool = inside.length ? inside : candidates;
      const depth = Math.max(...pool.map(([, a]) => a.cwd.length));
      const who = pool.filter(([, a]) => a.cwd.length === depth);
      const one = who.length === 1 ? who[0][1] : null;
      const line = await this.changedLine(root, f, path);
      if (line === null) continue;
      this.pending.set(path, {
        path, root, at: now, line,
        agents: who.map(([address]) => address),
        name: one ? one.name : `${who.length} agents`,
        icon: one?.icon ?? null, tint: one?.tint ?? false,
      });
    }
    this.flush();
  }

  // Where in the file the edit is: against the copy seen last time, or for a
  // first edit, the last hunk of `git diff HEAD` (line 1 for a new file).
  async changedLine(root, rel, path) {
    const text = await readTextFile(path).catch(() => null);
    if (text === null || text.length > MAX_TEXT || text.includes("\0")) return 1;
    const before = this.texts.get(path);
    this.texts.delete(path);
    this.texts.set(path, text);
    while (this.texts.size > MAX_TEXTS) this.texts.delete(this.texts.keys().next().value);
    if (before !== undefined) return before === text ? null : firstChangedLine(before, text);
    const diff = await exec("git", ["--no-optional-locks", "diff", "-U0", "--no-color", "--no-ext-diff", "HEAD", "--", rel], { cwd: root }).catch(() => null);
    const hunks = [...(diff?.stdout ?? "").matchAll(/^@@ -\d+(?:,\d+)? \+(\d+)(?:,\d+)? @@/gm)];
    return hunks.length ? Math.max(1, Number(hunks[hunks.length - 1][1])) : 1;
  }

  // At most about once a second: every setShared redraws every mod.
  flush() {
    if (!this.pending.size) return;
    const now = Date.now();
    if (now - this.flushedAt < 900) return;
    this.flushedAt = now;
    const fresh = [...this.pending.values()].sort((a, b) => b.at - a.at);
    this.pending.clear();
    const kept = (shared("studio.activity")?.files ?? []).filter((e) => now - e.at < KEEP_MS && !fresh.some((x) => x.path === e.path));
    setShared("studio.activity", { at: now, files: [...fresh, ...kept].slice(0, MAX) });
    const scope = shared("studio.follow");
    const top = typeof scope === "string" ? fresh.find((e) => e.path.startsWith(`${scope}/`)) : null;
    if (top) {
      setShared("studio.open", { path: top.path, root: top.root, on: null, at: now, auto: true, agent: top.name, line: top.line ?? 1 });
      run("layout.select", { stack: "right-drawer", child: "editor-tw" });
      run("layout.show", { id: "right-drawer" });
    }
  }
}

// Shared helpers for the views.
export const isLive = (entry, now = Date.now()) => Boolean(entry) && now - entry.at < 120000
  && agents().some((a) => entry.agents?.includes(a.address) && a.status === "working");

export function ago(at, now = Date.now()) {
  const s = Math.max(0, Math.round((now - at) / 1000));
  return s < 60 ? `${s}s ago` : s < 3600 ? `${Math.round(s / 60)}m ago` : `${Math.round(s / 3600)}h ago`;
}
