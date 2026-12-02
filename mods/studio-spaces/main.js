import { View, div, svg, image } from "gpui-kit";
import { h_flex, v_flex, Scrollbar } from "gpui-base";
import { spaces, panes, agents, run, openOverlay, theme, shared, setShared } from "herdr";

// "Spaces" tool window: spaces grouped by machine, each one folding open to its tabs.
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

function tileColor(name) {
  let h = 0;
  for (const ch of name || "") h = (h * 31 + ch.codePointAt(0)) >>> 0;
  const tiles = [D.accent, D.pink, D.cyan, D.green, D.orange, D.yellow];
  return tiles[h % tiles.length];
}
function initials(name) {
  const words = (name || "?").replace(/[^\p{L}\p{N}]+/gu, " ").trim().split(/\s+/).filter(Boolean);
  if (!words.length) return "~";
  return (words.length > 1 ? words[0][0] + words[1][0] : words[0].slice(0, 2)).toUpperCase();
}
const statusMark = (status) => status === "working"
  ? svg(icon("spinner")).size(11).flex_none().text_color(D.working).spin(900)
  : status === "blocked" || status === "done" ? div().size(7).rounded(4).flex_none().bg(status === "blocked" ? D.blocked : D.done) : null;

// Same pin as the Agents panel: Herdr's terminal.pin moves the agent to the left
// rail (studio-rail); "studio.pinOrder" keeps the rail in pin order.
function togglePin(a) {
  if (a.pinned) { run("terminal.pin", { terminal: a.address, pinned: false }); return; }
  const still = new Set(agents().filter((g) => g.pinned).map((g) => g.address));
  const order = (shared("studio.pinOrder") ?? []).filter((x) => x !== a.address && still.has(x));
  setShared("studio.pinOrder", [...order, a.address]);
  run("terminal.pin", { terminal: a.address, pinned: true });
}

export function toolHeader(title, subtitle, actions, hideId) {
  return h_flex().h(34).flex_none().pl(12).pr(6).gap(4).items_center().border_b(1).border_color(D.line)
    .child(div().text_size(12.5).font_semibold().text_color(D.fg).child(title))
    .when(Boolean(subtitle), (el) => el.child(div().min_w(0).truncate().text_size(11.5).text_color(D.muted).child(subtitle)))
    .child(div().flex_1())
    .children(actions)
    .child(div().id(`${hideId}-hide`).size(22).flex_none().flex().items_center().justify_center().rounded(5).cursor_pointer()
      .text_color(D.muted).hover((s) => s.bg(D.hover).text_color(D.fg)).tooltip("Hide")
      .on_click(() => run("layout.hide", { id: hideId }))
      .child(svg(icon("minus")).size(14)));
}

export function headerAction(id, name, tip, action) {
  return div().id(id).size(22).flex_none().flex().items_center().justify_center().rounded(5).cursor_pointer()
    .text_color(D.muted).hover((s) => s.bg(D.hover).text_color(D.fg)).tooltip(tip)
    .on_click(action).child(svg(icon(name)).size(14));
}

export default class StudioSpaces extends View {
  init() {
    try { this.open = new Set(JSON.parse(localStorage.getItem("open") ?? "[]")); } catch { this.open = new Set(); }
    try { this.closed = new Set(JSON.parse(localStorage.getItem("closed") ?? "[]")); } catch { this.closed = new Set(); }
  }

  toggle(space, cx) {
    const expanded = this.isOpen(space);
    if (expanded) { this.open.delete(space.id); this.closed.add(space.id); }
    else { this.closed.delete(space.id); this.open.add(space.id); }
    localStorage.setItem("open", JSON.stringify([...this.open]));
    localStorage.setItem("closed", JSON.stringify([...this.closed]));
    cx.notify();
  }

  isOpen(space) {
    return this.open.has(space.id) || (space.active && !this.closed.has(space.id));
  }

  render() {
    D = palette();
    const list = spaces();
    const groups = [];
    for (const s of list) {
      const name = s.machine ?? "This Mac";
      let g = groups.find((x) => x.name === name);
      if (!g) groups.push(g = { name, items: [] });
      g.items.push(s);
    }
    const allAgents = agents();
    const tabRow = (s, tab) => {
      const lead = panes().find((p) => p.tab === tab.id && p.program?.agent) ?? panes().find((p) => p.tab === tab.id);
      const program = lead?.program;
      const on = s.active && tab.active;
      // The tab's agent (its lead pane's, else any in the tab): right-click pins or unpins it.
      const agent = (lead && allAgents.find((a) => a.pane === lead.pane)) ?? allAgents.find((a) => a.tab === tab.id) ?? null;
      return h_flex().id(`tab-${tab.id}`).h(24).flex_none().pl(44).pr(10).gap(7).items_center().cursor_pointer().text_size(12)
        .when(on, (el) => el.bg(D.sel)).hover((st) => st.bg(D.hover))
        .on_click(() => { run("space.select", { id: s.id }); run("tab.select", { id: tab.id }); })
        .when(Boolean(agent), (el) => el
          .tooltip(agent.pinned ? "Pinned to the left rail · right-click to unpin" : "Right-click to pin to the left rail")
          .on_mouse_down("right", (_e, cx) => { cx.stop_propagation(); togglePin(agent); }))
        .child(program?.icon ? (program.tint ? svg(program.icon).size(13).text_color(D.muted) : image(program.icon).size(13)) : svg(icon("terminal")).size(13).text_color(D.muted))
        .child(div().flex_1().min_w(0).truncate().text_color(on ? D.fg : D.muted).child(tab.named ? tab.name : program?.name ?? `Tab ${tab.index}`))
        .when(Boolean(agent?.pinned), (el) => el.child(svg(icon("pin")).size(11).flex_none().text_color(D.muted)))
        .when(Boolean(statusMark(tab.status)), (el) => el.child(statusMark(tab.status)));
    };
    const spaceRow = (s) => {
      const expanded = this.isOpen(s);
      return v_flex().flex_none()
        .child(h_flex().id(`space-${s.id}`).h(28).flex_none().pl(8).pr(10).gap(6).items_center().cursor_pointer()
          .when(s.active, (el) => el.bg(D.sel)).hover((st) => st.bg(D.hover))
          .on_click(() => run("space.select", { id: s.id }))
          .on_mouse_down("right", (_e, cx) => { cx.stop_propagation(); openOverlay({ mod: "menu", kind: "popup", width: 200, props: { tab: "space", target: { id: s.id } } }); })
          .child(div().id(`fold-${s.id}`).size(14).flex_none().flex().items_center().justify_center().text_color(D.muted)
            .on_click((_e, cx) => { cx.stop_propagation(); this.toggle(s, cx); })
            .child(svg(icon(expanded ? "chevron-down" : "chevron-right")).size(11)))
          .child(div().size(18).flex_none().flex().items_center().justify_center().rounded(4).bg(tileColor(s.name)).text_color(D.bg).text_size(8.5).font_bold().child(initials(s.name)))
          .child(div().min_w(0).truncate().text_size(12.5).text_color(D.fg).when(s.active, (el) => el.font_semibold()).child(s.name))
          .when(Boolean(s.branch), (el) => el.child(h_flex().min_w(0).gap(3).items_center().text_color(D.muted)
            .child(svg(icon("git-branch")).size(11).flex_none())
            .child(div().min_w(0).truncate().text_size(11).child(s.branch))))
          .child(div().flex_1())
          .when(Boolean(statusMark(s.status)), (el) => el.child(statusMark(s.status)))
          .child(div().text_size(10.5).text_color(D.muted).child(String(s.tabs.length))))
        .when(expanded, (el) => el.children(s.tabs.map((tab) => tabRow(s, tab))));
    };
    return v_flex().id("studio-spaces").size_full().min_h(0).bg(D.chrome).text_color(D.fg)
      .child(toolHeader("Spaces", `${list.length}`, [
        headerAction("spaces-new", "plus", "New space", () => run("space.new", {})),
      ], "left-drawer"))
      .child(div().flex_1().min_h(0).relative()
        .child(v_flex().id("spaces-list").absolute().inset_0().overflow_y_scroll().py(4)
          .children(groups.map((g) => v_flex().flex_none()
            .child(h_flex().h(24).flex_none().px(12).gap(6).items_center().text_size(10.5).font_semibold().text_color(D.muted)
              .child(svg(icon(g.name === "This Mac" ? "monitor" : "server")).size(11))
              .child(g.name.toUpperCase()))
            .children(g.items.map(spaceRow))))
          .when(!list.length, (el) => el.child(div().p(12).text_size(12).text_color(D.muted).child("No spaces yet"))))
        .child(Scrollbar.vertical("spaces-list").absolute().inset_0()));
  }
}
