import { View, div, svg, image } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { spaces, panes, terminals, exec, home, run, openOverlay, closeOverlay, props, layout, window, settings, theme, checking } from "herdr";
import { visibleAgents, loadQuota } from "./quota.js";

// IntelliJ IDEA (New UI) main toolbar: project switcher and VCS widget on the
// left, Run / Search / Settings on the right. Also draws its own space menu
// when opened as a popup with props { menu: "spaces" }.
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
const stop = (_e, cx) => cx.stop_propagation();

function find(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) {
    const found = find(child, id);
    if (found) return found;
  }
  return null;
}

export function initials(name) {
  const words = (name || "?").replace(/[^\p{L}\p{N}]+/gu, " ").trim().split(/\s+/).filter(Boolean);
  if (!words.length) return "~";
  return (words.length > 1 ? words[0][0] + words[1][0] : words[0].slice(0, 2)).toUpperCase();
}

export function tileColor(name) {
  let h = 0;
  for (const ch of name || "") h = (h * 31 + ch.codePointAt(0)) >>> 0;
  const tiles = [D.accent, D.pink, D.cyan, D.green, D.orange, D.yellow];
  return tiles[h % tiles.length];
}

const tile = (name, size = 20) => div().size(size).flex_none().flex().items_center().justify_center().rounded(4)
  .bg(tileColor(name)).text_color(D.bg).text_size(size * 0.46).font_bold().child(initials(name));

export default class StudioToolbar extends View {
  init(_props, cx) {
    this.quota = new Map();
    if (props()?.menu || checking()) return;
    cx.timer.every(5000, (cx) => { if (window()?.visible !== false) this.refreshQuota(cx); });
    cx.timer.every(600000, (cx) => this.pruneQuota(cx));
  }

  // Status line summaries of terminals that are gone.
  pruneQuota(cx) {
    const live = new Set(terminals().filter((t) => t.state !== "finished").map((t) => String(t.address).replace(/\//g, "_")));
    if (!live.size) return;
    cx.spawn(async () => {
      const dir = `${home()}/.cache/agent-quota`;
      const r = await exec("ls", [dir]).catch(() => null);
      const stale = (r?.stdout ?? "").split("\n").filter((f) => f.endsWith(".json") && !live.has(f.slice(0, -5)));
      if (stale.length) await exec("rm", ["-f", ...stale.map((f) => `${dir}/${f}`)]).catch(() => null);
    });
  }

  // Quota and account of the agents on screen (see quota.js).
  refreshQuota(cx) {
    const shown = visibleAgents(spaces(), panes());
    if (!shown.length || this.loadingQuota) return;
    this.loadingQuota = true;
    cx.spawn(async (cx) => {
      try {
        for (const p of shown) {
          const q = await loadQuota(p);
          if (q) this.quota.set(p.terminal, q);
        }
      } finally { this.loadingQuota = false; cx.notify(); }
    });
  }

  // One chip per agent on screen: its icon, account and what's left of each quota window.
  quotaChip(p) {
    const q = this.quota.get(p.terminal);
    const prog = p.program;
    const name = p.name || prog?.name || p.app || "Agent";
    const tone = (left) => (left < 20 ? D.red : left < 50 ? D.yellow : D.green);
    const windows = q?.windows ?? [];
    const tip = [
      `${name} (${p.terminal})`,
      q?.email ? `account ${q.email}` : "account unknown",
      q?.plan ? `plan ${q.plan}` : null,
      ...windows.map((w) => `${w.label}: ${w.left}% left (${w.used}% used)${w.reset ? `, resets ${w.reset}` : ""}`),
      q ? `from its ${q.source}` : "reading…",
    ].filter(Boolean).join(" · ");
    return h_flex().id(`quota-${p.terminal}`).h(26).px(6).gap(7).flex_none().items_center().rounded(6).cursor_pointer()
      .hover((s) => s.bg(D.hover)).tooltip(tip)
      .on_mouse_down("left", stop)
      .on_click(() => run("agent.focus", { terminal: p.terminal }))
      .child(prog?.icon ? (prog.tint ? svg(prog.icon).size(14).text_color(D.fg) : image(prog.icon).size(14)) : svg(icon("sparkles")).size(13).text_color(D.accent))
      // The focused agent's account in full color, the others dimmed.
      .child(div().max_w(170).truncate().text_size(11.5).text_color(p.focused ? D.fg : D.muted).child(q?.email || name))
      .children(windows.map((w) => h_flex().gap(4).flex_none().items_center()
        .child(div().text_size(10.5).text_color(D.muted).child(w.label))
        .child(div().w(26).h(5).rounded(3).bg(D.sel).child(div().h_full().w(Math.max(1, Math.round(26 * w.left / 100))).rounded(3).bg(tone(w.left))))
        .child(div().text_size(11).text_color(tone(w.left)).child(`${w.left}%`))
        // When it resets, as the agent's own status line says it (a time, or a countdown).
        .when(Boolean(w.reset), (el) => el.child(div().text_size(10.5).text_color(D.muted).child(`↻${w.reset}`)))))
      .when(Boolean(q) && !windows.length, (el) => el.child(div().text_size(10.5).text_color(D.muted).child("no quota yet")));
  }

  render(cx) {
    D = palette();
    return props()?.menu === "spaces" ? this.renderMenu() : this.renderBar(cx);
  }

  renderMenu() {
    const overlay = props()?.overlay;
    const list = spaces();
    const row = (s) => h_flex().id(`menu-${s.id}`).h(34).flex_none().px(8).gap(9).items_center().rounded(6).cursor_pointer()
      .when(s.active, (el) => el.bg(D.sel)).hover((st) => st.bg(D.hover))
      .on_click(() => { closeOverlay(overlay); run("space.select", { id: s.id }); })
      .child(tile(s.name, 22))
      .child(v_flex().flex_1().min_w(0)
        .child(div().text_size(12.5).text_color(D.fg).truncate().child(s.name))
        .child(div().text_size(10.5).text_color(D.muted).truncate().child([s.machine ?? "this Mac", s.branch].filter(Boolean).join(" · "))))
      .when(s.status === "working", (el) => el.child(svg(icon("spinner")).size(12).text_color(D.working).spin(900)))
      .when(s.status === "blocked" || s.status === "done", (el) => el.child(div().size(7).rounded(4).bg(s.status === "blocked" ? D.blocked : D.done)))
      .when(s.active, (el) => el.child(svg(icon("check")).size(13).text_color(D.accent)));
    return v_flex().id("space-menu").size_full().p(6).gap(2).bg(D.chrome).text_color(D.fg)
      .child(div().px(8).pt(2).pb(4).text_size(10.5).font_semibold().text_color(D.muted).child("SPACES"))
      .child(v_flex().id("space-menu-list").flex_1().min_h(0).overflow_y_scroll().gap(1).children(list.map(row)))
      .child(div().h(1).my(4).flex_none().bg(D.line))
      .child(h_flex().id("menu-new-space").h(30).flex_none().px(8).gap(9).items_center().rounded(6).cursor_pointer().text_size(12.5)
        .hover((st) => st.bg(D.hover))
        .on_click(() => { closeOverlay(overlay); run("space.new", {}); })
        .child(svg(icon("plus")).size(14).text_color(D.green))
        .child("New space"));
  }

  renderBar(cx) {
    const space = spaces().find((s) => s.active);
    const shown = visibleAgents(spaces(), panes());
    const shownKey = shown.map((p) => p.terminal).join(",");
    if (shownKey !== this.shownKey && !checking()) { this.shownKey = shownKey; this.refreshQuota(cx); }
    const root = layout(), w = window();
    const zoom = Number(settings().zoom) || 1;
    const lights = w?.platform === "macos" && w.titlebar === "none" && !w.fullscreen && root?.traffic_lights
      ? (root.traffic_lights[0] + 66) / zoom : 10;
    const git = find(root, "bottom-drawer");
    const gitOn = Boolean(git && !git.hidden);
    const iconButton = (id, name, tip, action, color) => div().id(id).h(26).min_w(28).px(6).flex_none().flex().items_center().justify_center().gap(5).rounded(6).cursor_pointer()
      .text_color(color ?? D.fg).hover((s) => s.bg(D.hover)).tooltip(tip)
      .on_mouse_down("left", stop).on_click(action)
      .child(svg(icon(name)).size(15));
    const name = space?.name ?? "No space";

    return h_flex().id("toolbar").size_full().min_w(0).pl(lights).pr(8).gap(4).items_center().bg(D.chrome).border_b(1).border_color(D.line).text_size(12.5).text_color(D.fg)
      // Project / space switcher
      .child(h_flex().id("project-switcher").h(28).px(6).gap(7).flex_none().items_center().rounded(6).cursor_pointer()
        .hover((s) => s.bg(D.hover)).tooltip("Switch space")
        .on_mouse_down("left", stop)
        .on_click(() => openOverlay({ mod: "studio-toolbar", props: { menu: "spaces" }, kind: "popup", width: 320, height: 380 }))
        .child(tile(name))
        .child(div().max_w(220).truncate().font_semibold().child(name))
        .child(svg(icon("chevron-small")).size(12).text_color(D.muted)))
      // VCS widget: branch, toggles the Git tool window
      .when(Boolean(space?.branch), (el) => el.child(h_flex().id("vcs-widget").h(28).px(7).gap(6).flex_none().items_center().rounded(6).cursor_pointer()
        .when(gitOn, (e) => e.bg(D.sel)).hover((s) => s.bg(D.hover)).tooltip("Git: changes and commit")
        .on_mouse_down("left", stop)
        .on_click(() => run(gitOn ? "layout.hide" : "layout.show", { id: "bottom-drawer" }))
        .child(svg(icon("git-branch")).size(14).text_color(D.accent))
        .child(div().max_w(240).truncate().child(space.branch))
        .child(svg(icon("chevron-small")).size(12).text_color(D.muted))))
      .child(div().flex_1().h_full())
      // Quota tracker: the agents on screen
      .child(h_flex().id("quota-chips").min_w(0).gap(6).items_center().overflow_hidden().children(shown.map((p) => this.quotaChip(p))))
      .when(shown.length > 0, (el) => el.child(div().w(1).h(16).mx(4).flex_none().bg(D.line)))
      // Run / new agent
      .child(h_flex().id("run").h(26).px(8).gap(6).flex_none().items_center().rounded(6).cursor_pointer()
        .hover((s) => s.bg(D.hover)).tooltip("Run: new agent or terminal")
        .on_mouse_down("left", stop)
        .on_click(() => openOverlay({ mod: "new-menu", kind: "popup", width: 250, height: 512 }))
        .child(svg(icon("play")).size(14).text_color(D.green))
        .child(div().text_size(12).child("New agent")))
      .child(div().w(1).h(16).mx(4).flex_none().bg(D.line))
      // Find file / text (studio-find); ⌘P still jumps to a tab (Herdr's picker)
      .child(h_flex().id("search").h(26).px(7).gap(6).flex_none().items_center().rounded(6).cursor_pointer()
        .hover((s) => s.bg(D.hover)).tooltip("Find file (⇧⇧) or text (⌘⇧F)")
        .on_mouse_down("left", stop)
        .on_click(() => openOverlay({ mod: "studio-find", kind: "dialog", width: 760, height: 500, props: { mode: "files" } }))
        .child(svg(icon("search")).size(15))
        .child(div().text_size(11).text_color(D.muted).child("⇧⇧")))
      .child(iconButton("settings", "settings", "Settings (⌘,)", () => run("app.settings", {})))
      .when(Boolean(w?.buttons), (el) => el
        .child(iconButton("minimize", "minus", "Minimize", () => run("window.minimize", {})))
        .child(iconButton("maximize", "monitor", "Maximize", () => run("window.maximize", {})))
        .child(iconButton("close-window", "x", "Close", () => run("window.close", {}), D.red)));
  }
}
