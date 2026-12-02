import { View, div, svg, image } from "gpui-kit";
import { v_flex } from "gpui-base";
import { props, layout, run, theme, shared, agents } from "herdr";

// IntelliJ IDEA (New UI) tool-window strip: a 34px rail of icon buttons.
// Each button shows or hides one tool window; the shown one gets a purple pill.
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

const TOOLS = {
  left: {
    top: [
      { id: "project-tw", drawer: "left-drawer", icon: "folder", title: "Project" },
      { id: "spaces-tw", drawer: "left-drawer", icon: "layers", title: "Spaces" },
    ],
    bottom: [
      { id: "bottom-drawer", drawer: "bottom-drawer", icon: "git-compare", title: "Git" },
    ],
  },
  right: {
    top: [
      { id: "agents-tw", drawer: "right-drawer", icon: "sparkles", title: "Agents" },
      { id: "editor-tw", drawer: "right-drawer", icon: "file-code", title: "Code Editor" },
      { id: "tail-tw", drawer: "right-drawer", icon: "scroll-text", title: "Tail", badge: "studio.tail" },
    ],
    bottom: [],
  },
};

function find(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) {
    const found = find(child, id);
    if (found) return found;
  }
  return null;
}

export function toolShown(root, tool) {
  const drawer = find(root, tool.drawer);
  if (!drawer || drawer.hidden) return false;
  return tool.id === tool.drawer || drawer.active === tool.id;
}

export function toggleTool(root, tool) {
  if (toolShown(root, tool)) { run("layout.hide", { id: tool.drawer }); return; }
  if (tool.id !== tool.drawer) run("layout.select", { stack: tool.drawer, child: tool.id });
  run("layout.show", { id: tool.drawer });
}

// Pinned agents (Herdr's own terminal.pin), in the order they were pinned from
// the Agents panel (shared "studio.pinOrder"); pins made elsewhere go last.
export function pinnedAgents() {
  const order = shared("studio.pinOrder") ?? [];
  const at = (a) => { const i = order.indexOf(a.address); return i < 0 ? 1e9 : i; };
  return agents().filter((a) => a.pinned).sort((x, y) => at(x) - at(y) || x.address.localeCompare(y.address));
}

const STATUS_LABEL = { working: "Working", blocked: "Needs you", done: "Done", idle: "Idle" };

// A pinned agent: its program icon over a short label (pane name, else space),
// a status dot, a tinted background while it has focus. Click focuses it,
// right-click unpins it (it goes back to the Agents panel).
function pinButton(a) {
  const p = a.program;
  const name = a.pane_name || p?.name || a.app || "Agent";
  const label = a.pane_name || a.space_name || name;
  const title = (a.title ?? "").replace(/^[^\p{L}\p{N}\p{Ps}\p{Pi}]+/u, "").trim();
  const dot = a.status === "blocked" ? D.blocked : a.status === "done" ? D.done : a.status === "working" ? D.working : null;
  const tip = [`${name} · ${a.space_name} › ${a.tab_name}`, title && title !== name ? title : null,
    STATUS_LABEL[a.status] ?? a.status, "right-click to unpin"].filter(Boolean).join(" · ");
  return v_flex().id(`pin-${a.address}`).w(30).flex_none().relative().items_center().gap(2).pt(5).pb(3).rounded(6).cursor_pointer()
    .bg(a.focused ? alpha(D.accent, "2e") : D.chrome)
    .when(!a.focused, (el) => el.hover((s) => s.bg(D.hover)))
    .tooltip(tip)
    .on_click(() => run("agent.focus", { terminal: a.address }))
    .on_mouse_down("right", (_e, cx) => { cx.stop_propagation(); run("terminal.pin", { terminal: a.address, pinned: false }); })
    .child(p?.icon ? (p.tint ? svg(p.icon).size(15).text_color(p.color ?? D.fg) : image(p.icon).size(15)) : svg(icon("sparkles")).size(14).text_color(D.accent))
    .child(div().w(28).text_center().truncate().text_size(8.5).text_color(a.focused ? D.fg : D.muted).child(label))
    .when(Boolean(dot), (el) => el.child(div().absolute().top(2).right(3).size(6).rounded(3).bg(dot).border_1().border_color(D.chrome)
      .when(a.status === "working", (d) => d.loop("opacity", { from: 0.3, to: 1, period: 1000 }))));
}

export default class StudioRail extends View {
  render() {
    D = palette();
    const side = props()?.side === "right" ? "right" : "left";
    const tools = TOOLS[side], root = layout();
    const pins = side === "left" ? pinnedAgents() : [];
    const button = (tool) => {
      const on = toolShown(root, tool);
      // Tail: a dot while a log is being written or a command runs (red after a failed run).
      const info = tool.badge ? shared(tool.badge) : null;
      const badge = info?.failed ? D.red : info?.live ? D.working : null;
      return div().id(`rail-${tool.id}`).size(26).flex_none().relative().flex().items_center().justify_center().rounded(6).cursor_pointer()
        .bg(on ? D.accent : D.chrome)
        .text_color(on ? D.ink : D.muted)
        .when(!on, (el) => el.hover((s) => s.bg(D.hover).text_color(D.fg)))
        .tooltip(tool.title)
        .on_click(() => toggleTool(layout(), tool))
        .child(svg(icon(tool.icon)).size(15))
        .when(Boolean(badge), (el) => el.child(div().absolute().top(3).right(3).size(6).rounded(3).bg(badge).border_1().border_color(D.chrome)));
    };
    return v_flex().id("rail").size_full().items_center().py(6).gap(4).bg(D.chrome)
      .children(tools.top.map(button))
      .when(pins.length > 0, (el) => el
        .child(div().w(16).h(1).my(2).flex_none().bg(D.border))
        .child(v_flex().id("rail-pins").w_full().min_h(0).flex_shrink(1).items_center().gap(4).overflow_y_scroll()
          .children(pins.map(pinButton))))
      .child(div().flex_1())
      .when(tools.bottom.length > 0, (el) => el
        .child(div().w(16).h(1).flex_none().bg(D.border))
        .children(tools.bottom.map(button)));
  }
}
