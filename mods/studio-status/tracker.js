import { agents, terminals, panes, exec, readTextFile, watchFolder, shared, setShared, run, home } from "herdr";

// Which files are agents editing right now?
//
// Herdr knows each agent's status and folder but not what it touches, so this
// watches the repos where agents are working and credits each changed file to
// the working agent whose folder is closest. Repos here are watched with native
// file events; repos on another machine (an agent at `machine/tN`) are polled
// there every tick through herdr-core. Results go to shared "studio.activity"
// (newest first, at most 80, 6 hours; `on` is the machine, null for this one),
// which the Project tree, Agents cards, Code Editor and status bar read.
// Shared "studio.follow" is {root, on}, the repo the Project tool window shows
// while auto follow is on: the newest edit inside it is opened in the editor.

// Build output, caches and editor droppings: never an agent's edit.
const IGNORE = /(^|\/)(\.git|node_modules|target|dist|build|out|coverage|\.next|\.nuxt|\.svelte-kit|\.turbo|\.cache|\.parcel-cache|__pycache__|\.pytest_cache|\.venv|venv|\.gradle|\.idea|DerivedData|Pods)(\/|$)|\.(swp|swo|swx|tmp|lock|log|pyc)$|~$|(^|\/)\.DS_Store$|(^|\/)4913$/;
const PRUNE = [".git", "node_modules", "target", "dist", "build", "out", "coverage", ".next", ".nuxt", ".svelte-kit", ".turbo", ".cache", ".parcel-cache", "__pycache__", ".pytest_cache", ".venv", "venv", ".gradle", ".idea", "DerivedData", "Pods"];
const TAIL_MS = 20000;   // keep crediting an agent this long after it stops working
const KEEP_MS = 6 * 3600 * 1000;
const MAX = 80;
const MAX_TEXT = 400000, MAX_TEXTS = 60;

// The repo an agent works in, and that machine's home.
const RESOLVE = 'top=$(git rev-parse --show-toplevel 2>/dev/null) || top=$PWD; printf "%s\\n%s\\n" "$top" "$HOME"';

// Files changed under $1 since the last call with the same $2 (this tracker),
// by a marker file's time on that machine. The first call only sets the marker.
// A file written while it runs shows again next time; the text check drops it.
const CHANGED = `root=$1; m=\${TMPDIR:-/tmp}/studio-track-$2-$(printf %s "$root" | cksum | cut -d' ' -f1)
[ -d "$root" ] || exit 3
touch "$m.n" || exit 4
if [ -f "$m" ]; then
  find "$root" -type d \\( ${PRUNE.map((n) => `-name ${n}`).join(" -o ")} \\) -prune -o -type f -newer "$m" -print0 2>/dev/null | head -c 200000
else
  find "\${TMPDIR:-/tmp}" -maxdepth 1 -name 'studio-track-*' -mtime +1 -exec rm -f {} + 2>/dev/null
fi
mv -f "$m.n" "$m"`;

// One key for a path on a machine (null: this one).
const at = (on, path) => `${on ?? ""}\u0000${path}`;
const machineOf = (address) => (address.includes("/") ? address.split("/")[0] : null);

// "studio.follow" as {root, on}: older builds kept the root alone.
export function followScope(value) {
  if (typeof value === "string" && value) return { root: value, on: null };
  if (value && typeof value === "object" && typeof value.root === "string") return { root: value.root, on: value.on ?? null };
  return null;
}

// The first line that differs (1-based).
function firstChangedLine(before, after) {
  const a = before.split("\n"), b = after.split("\n");
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i++;
  return i + 1;
}

export class EditTracker {
  constructor() {
    this.recent = new Map();   // agent address -> { at, cwd, on, name, icon, tint }
    this.rootOf = new Map();   // at(on, folder) -> repo root (null: don't watch, undefined: resolving)
    this.roots = new Map();    // at(on, root) -> { on, root, handle | busy }
    this.pending = new Map();  // at(on, path) -> entry, waiting for the next flush
    this.flushedAt = 0;
    this.texts = new Map();    // at(on, path) -> last seen text, to find the line an edit touched
    this.retryAt = new Map();  // at(on, folder) -> when to ask again about a folder that failed
    this.nonce = Math.random().toString(36).slice(2, 10);
  }

  stop() {
    for (const w of this.roots.values()) w.handle?.cancel();
    this.roots.clear();
  }

  tick(cx) {
    const now = Date.now();
    const cwdOf = new Map(terminals().map((t) => [t.address, t.cwd]));
    for (const a of agents()) {
      if (a.status !== "working") continue;
      const cwd = cwdOf.get(a.address) || panes().find((p) => p.pane === a.pane)?.cwd;
      if (!cwd) continue;
      this.recent.set(a.address, {
        at: now, cwd, on: machineOf(a.address),
        name: a.pane_name || a.program?.name || a.app || "Agent",
        icon: a.program?.icon ?? null, tint: Boolean(a.program?.tint),
      });
    }
    for (const [address, r] of this.recent) if (now - r.at > TAIL_MS) this.recent.delete(address);

    for (const [key, t] of this.retryAt) if (now >= t) { this.retryAt.delete(key); this.rootOf.delete(key); }
    const want = new Map();
    for (const r of this.recent.values()) {
      const key = at(r.on, r.cwd);
      if (!this.rootOf.has(key)) { this.resolve(r.cwd, r.on, cx); continue; }
      const root = this.rootOf.get(key);
      if (root) want.set(at(r.on, root), { on: r.on, root });
    }
    for (const [key, w] of want) if (!this.roots.has(key)) this.watch(key, w.root, w.on, cx);
    for (const [key, w] of this.roots) if (!want.has(key)) { w.handle?.cancel(); this.roots.delete(key); }
    // Another machine: ask what changed there, one request per repo at a time.
    for (const [key, w] of this.roots) if (w.on && !w.busy) this.poll(key, w, cx);
    this.flush();
  }

  // The repo an agent works in; never its machine's home folder or anything above it.
  resolve(cwd, on, cx) {
    const key = at(on, cwd);
    this.rootOf.set(key, undefined);
    cx.spawn(async () => {
      const r = await exec("sh", ["-c", RESOLVE], { cwd, on }).catch(() => null);
      if (r?.code !== 0) {
        // Unreachable or gone: not watched; asked again in half a minute.
        this.rootOf.set(key, null);
        this.retryAt.set(key, Date.now() + 30000);
        return;
      }
      const [root, remoteHome] = r.stdout.split("\n");
      const h = on ? remoteHome : home();
      this.rootOf.set(key, !root || root === "/" || root === h || h.startsWith(`${root}/`) ? null : root);
    });
  }

  watch(key, root, on, cx) {
    const w = { on, root };
    this.roots.set(key, w);
    if (on) return;
    cx.spawn(async () => {
      try {
        while (this.roots.get(key) === w) {
          w.handle = watchFolder(root);
          const paths = await w.handle;
          if (this.roots.get(key) !== w) break;
          if (paths.length) await this.credit(root, null, paths);
        }
      } catch {
        if (this.roots.get(key) === w) this.roots.delete(key);
      }
    });
  }

  poll(key, w, cx) {
    w.busy = true;
    cx.spawn(async () => {
      try {
        const r = await exec("sh", ["-c", CHANGED, "studio", w.root, this.nonce], { on: w.on, timeout: 20000 }).catch(() => null);
        if (this.roots.get(key) !== w) return;
        if (r?.code === 3) { this.roots.delete(key); return; }
        const paths = r?.code === 0 ? r.stdout.split("\0").filter(Boolean) : [];
        if (paths.length) await this.credit(w.root, w.on, paths);
      } finally { w.busy = false; }
    });
  }

  async credit(root, on, paths) {
    const rel = [...new Set(paths)]
      .filter((p) => p.startsWith(`${root}/`))
      .map((p) => p.slice(root.length + 1))
      .filter((p) => p && !IGNORE.test(p))
      .slice(0, 200);
    if (!rel.length) return;
    let files = rel;
    // Here: files that still exist (a folder event or a deleted temp file is not
    // an edit). Another machine's list holds only files already.
    if (!on) {
      const listed = await exec("sh", ["-c", 'cd "$1" || exit 1; shift; for p; do [ -f "$p" ] && printf "%s\\0" "$p"; done; exit 0', "studio", root, ...rel]).catch(() => null);
      files = listed?.code === 0 ? listed.stdout.split("\0").filter(Boolean) : [];
    }
    if (!files.length) return;
    const ignored = await exec("git", ["check-ignore", "-z", "--", ...files], { cwd: root, on }).catch(() => null);
    if (ignored?.code === 0) {
      const skip = new Set(ignored.stdout.split("\0").filter(Boolean));
      files = files.filter((f) => !skip.has(f));
    }
    const now = Date.now(), self = shared("studio.selfWrite");
    const candidates = [...this.recent.entries()].filter(([, a]) => a.on === on && this.rootOf.get(at(a.on, a.cwd)) === root);
    if (!candidates.length) return;
    for (const f of files) {
      const path = `${root}/${f}`;
      // The person's own save from the Code Editor.
      if (!on && self?.path === path && now - self.at < 4000) continue;
      const inside = candidates.filter(([, a]) => path.startsWith(`${a.cwd}/`));
      const pool = inside.length ? inside : candidates;
      const depth = Math.max(...pool.map(([, a]) => a.cwd.length));
      const who = pool.filter(([, a]) => a.cwd.length === depth);
      const one = who.length === 1 ? who[0][1] : null;
      const line = await this.changedLine(root, f, path, on);
      if (line === null) continue;
      this.pending.set(at(on, path), {
        path, root, on, at: now, line,
        agents: who.map(([address]) => address),
        name: one ? one.name : `${who.length} agents`,
        icon: one?.icon ?? null, tint: one?.tint ?? false,
      });
    }
    this.flush();
  }

  // Where in the file the edit is: against the copy seen last time, or for a
  // first edit, the last hunk of `git diff HEAD` (line 1 for a new file).
  async changedLine(root, rel, path, on) {
    const text = await readTextFile(path, { on }).catch(() => null);
    if (text === null || text.length > MAX_TEXT || text.includes("\0")) return 1;
    const key = at(on, path), before = this.texts.get(key);
    this.texts.delete(key);
    this.texts.set(key, text);
    while (this.texts.size > MAX_TEXTS) this.texts.delete(this.texts.keys().next().value);
    if (before !== undefined) return before === text ? null : firstChangedLine(before, text);
    const diff = await exec("git", ["--no-optional-locks", "diff", "-U0", "--no-color", "--no-ext-diff", "HEAD", "--", rel], { cwd: root, on }).catch(() => null);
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
    const same = (x, e) => x.path === e.path && (x.on ?? null) === (e.on ?? null);
    const kept = (shared("studio.activity")?.files ?? []).filter((e) => now - e.at < KEEP_MS && !fresh.some((x) => same(x, e)));
    setShared("studio.activity", { at: now, files: [...fresh, ...kept].slice(0, MAX) });
    const scope = followScope(shared("studio.follow"));
    const top = scope ? fresh.find((e) => (e.on ?? null) === scope.on && e.path.startsWith(`${scope.root}/`)) : null;
    if (top) {
      setShared("studio.open", { path: top.path, root: top.root, on: top.on ?? null, at: now, auto: true, agent: top.name, line: top.line ?? 1 });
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
