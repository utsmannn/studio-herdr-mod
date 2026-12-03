import { View, div, svg, image } from "gpui-kit";
import { h_flex } from "gpui-base";
import { spaces, panes, focused, agents, exec, run, layout, window, checking, theme } from "herdr";
import { ThemeExport } from "./themeexport.js";

// Bottom status bar: branch, changed files, agents at work, machine, shortcut
// hints. It also writes the theme colors for Neovim (always shown).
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

function location() {
  const space = spaces().find((s) => s.active), f = focused();
  const pane = f?.pane ? panes().find((p) => p.pane === f.pane) : null;
  const on = f?.pane === null ? (f.terminal?.includes("/") ? f.terminal.split("/")[0] : null) : space?.machine ?? null;
  return { cwd: pane?.cwd || f?.cwd || space?.folder || null, on, branch: pane?.branch ?? space?.branch ?? null };
}

function find(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) {
    const found = find(child, id);
    if (found) return found;
  }
  return null;
}

export default class StudioStatus extends View {
  init(_props, cx) {
    this.changed = null;
    this.host = "this Mac";
    if (checking()) return;
    cx.spawn(async (cx) => {
      const r = await exec("scutil", ["--get", "ComputerName"]).catch(() => null);
      const h = r?.code === 0 ? r.stdout.trim() : (await exec("hostname", ["-s"]).catch(() => null))?.stdout?.trim();
      if (h) this.host = h;
      cx.notify();
    });
    this.count(cx);
    cx.timer.every(5000, (cx) => { if (window()?.active !== false) this.count(cx); });
    // Theme colors for Neovim's Studio colorscheme (themeexport.js)
    this.themeExport = new ThemeExport();
    this.themeExport.tick(cx);
    cx.timer.every(1000, (cx) => this.themeExport.tick(cx));
  }

  count(cx) {
    const { cwd, on } = location();
    const key = JSON.stringify([cwd, on]);
    if (!cwd || this.counting) return;
    this.counting = true;
    cx.spawn(async (cx) => {
      try {
        const r = await exec("git", ["--no-optional-locks", "-c", "core.fsmonitor=false", "status", "--porcelain=v1", "-z", "--untracked-files=all"], { cwd, on });
        this.changed = r.code === 0 ? r.stdout.split("\0").filter(Boolean).length : null;
        this.countKey = key;
      } catch { this.changed = null; }
      finally { this.counting = false; cx.notify(); }
    });
  }

  render(cx) {
    D = palette();
    const loc = location();
    if (JSON.stringify([loc.cwd, loc.on]) !== this.countKey && !this.counting && !checking()) this.count(cx);
    const all = agents();
    const working = all.filter((a) => a.status === "working").length;
    const blocked = all.filter((a) => a.status === "blocked").length;
    const space = spaces().find((s) => s.active);
    const git = find(layout(), "bottom-drawer");
    const item = (id, children, tip, fn) => h_flex().id(id).h_full().px(7).gap(5).flex_none().items_center()
      .when(Boolean(fn), (el) => el.cursor_pointer().hover((s) => s.bg(D.hover).text_color(D.fg)).on_click(fn))
      .when(Boolean(tip), (el) => el.tooltip(tip))
      .children(children);

    return h_flex().id("studio-status").size_full().min_w(0).px(4).items_center().bg(D.chrome).border_t(1).border_color(D.line).text_size(11).text_color(D.muted)
      .when(Boolean(loc.branch), (el) => el.child(item("st-branch", [
        svg(icon("git-branch")).size(12).text_color(D.accent),
        div().max_w(220).truncate().text_color(D.fg).child(loc.branch),
      ], "Git tool window", () => run(git && !git.hidden ? "layout.hide" : "layout.show", { id: "bottom-drawer" }))))
      .when(this.changed !== null, (el) => el.child(item("st-changes", [
        div().text_color(this.changed ? D.cyan : D.muted).child(this.changed ? `${this.changed} changed` : "clean"),
      ], "Uncommitted files (Changes tool window)", () => { run("layout.select", { stack: "right-drawer", child: "changes-tw" }); run("layout.show", { id: "right-drawer" }); })))
      .child(item("st-agents", [
        working ? svg(icon("spinner")).size(11).text_color(D.working).spin(900) : div().size(6).rounded(3).bg(all.length ? D.done : D.muted),
        div().text_color(D.fg).child(`${all.length} agent${all.length === 1 ? "" : "s"}`),
        ...(working ? [div().text_color(D.working).child(`${working} working`)] : []),
        ...(blocked ? [div().text_color(D.blocked).child(`${blocked} need you`)] : []),
      ], "Agents tool window", () => { run("layout.select", { stack: "right-drawer", child: "agents-tw" }); run("layout.show", { id: "right-drawer" }); }))
      .child(div().flex_1())
      .child(item("st-hints", [div().child("⇧⇧ find file   ⌘⇧F find text   ⌘⇧L layout   ⌘, settings")], null, null))
      .child(div().w(1).h(12).flex_none().bg(D.line))
      .child(item("st-machine", [
        svg(icon(space?.machine ? "server" : "monitor")).size(12),
        div().text_color(D.fg).child(space?.machine ?? this.host),
      ], "Machine of the shown space", null))
      .child(item("st-space", [div().child(space?.name ?? "")], "Shown space", null));
  }
}
