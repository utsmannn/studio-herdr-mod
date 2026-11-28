import { View, div, svg } from "gpui-kit";
import { v_flex } from "gpui-base";
import { props, layout, run, theme, shared } from "herdr";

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

export default class StudioRail extends View {
  render() {
    D = palette();
    const side = props()?.side === "right" ? "right" : "left";
    const tools = TOOLS[side], root = layout();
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
      .child(div().flex_1())
      .when(tools.bottom.length > 0, (el) => el
        .child(div().w(16).h(1).flex_none().bg(D.border))
        .children(tools.bottom.map(button)));
  }
}
