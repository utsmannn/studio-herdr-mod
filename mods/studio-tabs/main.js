import { View, div, svg, image } from "gpui-kit";
import { h_flex, ScrollHandle } from "gpui-base";
import { spaces, panes, run, openOverlay, theme, shared, nextCommand, checking } from "herdr";
import { openInNvim, sendToPane, unpane, nvimOf } from "./nvim.js";

// JetBrains-style editor tabs for the shown space: flat, the active one lifted
// onto the editor background with a purple underline. Also Studio's Neovim:
// the button beside + opens this space's Neovim or goes to it, and requests
// from other mods ("studio.nvim.req", "studio.send.req") are handled here
// (nvim.js). Commands: studio-tabs.nvim, studio-tabs.find-files, studio-tabs.find-text.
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

// Drop a leading status glyph from a terminal title, keep brackets and quotes.
const clean = (s) => (s ?? "").replace(/^[^\p{L}\p{N}\p{Ps}\p{Pi}]+/u, "").replace(/^\[ [!.] \] /, "").trim();

function label(tab, lead) {
  const prog = lead?.program?.name;
  const base = tab.named ? tab.name : prog ?? "Terminal";
  if (!lead?.program?.agent) return base;
  const live = clean(lead.title);
  const path = /^[~/]|^[A-Za-z]:\\/.test((lead.title ?? "").replace(/^[^\p{L}\p{N}~/]+/u, ""));
  const telling = live && live !== lead.terminal && live !== prog && !path && !live.includes("@") && live.toLowerCase() !== lead.program.key;
  return (tab.name === prog || !tab.named) && telling ? live : base;
}

// Find file / find text (studio-find), on the shown space.
export function openFind(mode) {
  openOverlay({ mod: "studio-find", kind: "dialog", width: 760, height: 500, props: { mode } });
}

export default class StudioTabs extends View {
  init(_props, cx) {
    this.scroll = ScrollHandle.new();
    this.pressed = null;
    // Requests made before this copy started are old news.
    this.nvimAt = shared("studio.nvim.req")?.at ?? 0;
    this.sendAt = shared("studio.send.req")?.at ?? 0;
    this.unpaneAt = shared("studio.unpane.req")?.at ?? 0;
    if (checking()) return;
    // Requests also checked off the render path: no frame is drawn while the
    // window counts as not visible (shown on another screen), so render alone
    // would leave a request waiting for the next redraw. Reads only, no redraw.
    cx.timer.every(300, (cx) => this.pump(cx));
    cx.spawn(async (cx) => {
      for (;;) {
        const c = await nextCommand();
        if (c === "nvim") cx.spawn(async (cx) => openInNvim({}, cx));
        else if (c === "find-files" || c === "find-text") openFind(c === "find-text" ? "text" : "files");
      }
    });
  }

  // Run new "studio.nvim.req" / "studio.send.req" requests (see nvim.js).
  // One older than 10 s is dropped: the person has moved on.
  pump(cx) {
    const fresh = (at) => Date.now() - at < 10000;
    const nreq = shared("studio.nvim.req");
    if (nreq?.at && nreq.at > this.nvimAt) { this.nvimAt = nreq.at; if (fresh(nreq.at)) cx.spawn(async (cx) => openInNvim(nreq, cx)); }
    const sreq = shared("studio.send.req");
    if (sreq?.at && sreq.at > this.sendAt) { this.sendAt = sreq.at; if (fresh(sreq.at)) cx.spawn(async (cx) => sendToPane(sreq, cx)); }
    const ureq = shared("studio.unpane.req");
    if (ureq?.at && ureq.at > this.unpaneAt) { this.unpaneAt = ureq.at; if (fresh(ureq.at)) cx.spawn(async (cx) => unpane(ureq, cx)); }
  }

  render(cx) {
    D = palette();
    if (!checking()) this.pump(cx);
    const space = spaces().find((s) => s.active);
    const tabs = space?.tabs ?? [];
    const nvim = nvimOf(space);
    // Terminals sent to a pane ("studio.sent") that are still a second pane of a tab.
    const sent = shared("studio.sent") ?? {};
    const all = panes();
    const paned = (tab) => {
      const mine = all.filter((p) => p.tab === tab.id);
      return mine.slice(1).filter((p) => p.terminal && sent[p.terminal]);
    };
    const active = tabs.findIndex((t) => t.active);
    if (tabs[active]?.id !== this.selected) {
      this.selected = tabs[active]?.id;
      // Strip children: each tab, then the headers of its panes.
      if (active >= 0) this.scroll.scroll_to_item(active + tabs.slice(0, active).reduce((n, t) => n + paned(t).length, 0));
    }
    const item = (tab, i) => {
      const lead = panes().find((p) => p.tab === tab.id && p.program?.agent) ?? panes().find((p) => p.tab === tab.id);
      const program = lead?.program;
      const on = tab.active;
      return h_flex().id(`tab-${tab.id}`).relative().h_full().px(12).gap(7).flex_none().items_center().cursor_pointer().text_size(12.5)
        .bg(on ? D.bg : D.chrome).text_color(on ? D.fg : D.muted)
        .when(!on, (el) => el.hover((s) => s.bg(D.hover).text_color(D.fg)))
        .on_mouse_down("left", (e) => { this.pressed = i; if (e.click_count === 2) run("tab.rename", { id: tab.id }); })
        .on_mouse_up("left", () => {
          const from = this.pressed; this.pressed = null;
          if (from !== null && from !== i) run("tab.move", { id: tabs[from].id, index: i + 1 });
          else run("tab.select", { id: tab.id });
        })
        .on_mouse_down("middle", (_e, cx) => { cx.stop_propagation(); run("tab.close", { id: tab.id }); })
        .on_mouse_down("right", (_e, cx) => { cx.stop_propagation(); openOverlay({ mod: "studio-menu", kind: "popup", width: 200, props: { tab: "tab", target: { id: tab.id, space: space.id, active: tab.active } } }); })
        .when(Boolean(program?.icon), (el) => el.child(program.tint ? svg(program.icon).size(14).text_color(on ? D.accent : D.muted) : image(program.icon).size(14)))
        .when(!program?.icon, (el) => el.child(svg(icon("terminal")).size(14).text_color(on ? D.accent : D.muted)))
        .child(div().max_w(200).truncate().child(tab.zoomed ? `${label(tab, lead)} ⤢` : label(tab, lead)))
        .when(tab.panes - paned(tab).length > 1, (el) => el.child(div().text_size(10.5).text_color(D.muted).child(String(tab.panes - paned(tab).length))))
        .when(tab.status === "working", (el) => el.child(svg(icon("spinner")).size(11).flex_none().text_color(D.working).spin(900)))
        .when(tab.status === "blocked" || tab.status === "done", (el) => el.child(div().size(6).rounded(3).flex_none().bg(tab.status === "blocked" ? D.blocked : D.done)))
        .child(div().id(`close-${tab.id}`).size(16).flex_none().flex().items_center().justify_center().rounded(4)
          .text_color(on ? D.muted : D.chrome).hover((s) => s.bg(D.line).text_color(D.fg)).tooltip("Close tab")
          .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
          .on_click((_e, cx) => { cx.stop_propagation(); run("tab.close", { id: tab.id }); })
          .child(svg(icon("x")).size(11)))
        .when(on, (el) => el.child(div().absolute().left(0).right(0).bottom(0).h(2).bg(D.accent)));
    };
    // A tab sent to a pane keeps a header, right after the tab it is in: click
    // = go to that pane, its button (or middle click) = back to its own tab.
    const ghost = (p) => {
      const host = tabs.find((t) => t.id === p.tab), on = Boolean(host?.active && p.focused);
      const name = sent[p.terminal]?.name || p.name || label({ named: false }, p);
      const back = (cx) => cx.spawn(async (cx) => unpane({ terminal: p.terminal }, cx));
      return h_flex().id(`paned-${p.terminal}`).relative().h_full().pl(9).pr(8).gap(6).flex_none().items_center().cursor_pointer().text_size(12)
        .border_l(1).border_color(D.line).bg(on ? D.bg : D.chrome).text_color(on ? D.fg : D.muted)
        .when(!on, (el) => el.hover((s) => s.bg(D.hover).text_color(D.fg)))
        .tooltip(`In a pane of this tab: ${name}`)
        .on_click(() => { run("tab.select", { id: p.tab }); run("pane.focus", { terminal: p.terminal }); })
        .on_mouse_down("middle", (_e, cx) => { cx.stop_propagation(); back(cx); })
        .on_mouse_down("right", (_e, cx) => { cx.stop_propagation(); openOverlay({ mod: "studio-menu", kind: "popup", width: 200, props: { tab: "paned", target: { terminal: p.terminal, pane: p.pane, tab: p.tab } } }); })
        .child(svg(icon("panel-right")).size(13).flex_none().text_color(on ? D.accent : D.muted))
        .when(Boolean(p.program?.icon), (el) => el.child(p.program.tint ? svg(p.program.icon).size(13).text_color(on ? D.accent : D.muted) : image(p.program.icon).size(13)))
        .child(div().max_w(160).truncate().child(name))
        .when(p.status === "working", (el) => el.child(svg(icon("spinner")).size(11).flex_none().text_color(D.working).spin(900)))
        .when(p.status === "blocked" || p.status === "done", (el) => el.child(div().size(6).rounded(3).flex_none().bg(p.status === "blocked" ? D.blocked : D.done)))
        .child(div().id(`unpane-${p.terminal}`).size(16).flex_none().flex().items_center().justify_center().rounded(4)
          .text_color(D.muted).hover((s) => s.bg(D.line).text_color(D.fg)).tooltip("Back to its own tab")
          .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
          .on_click((_e, cx) => { cx.stop_propagation(); back(cx); })
          .child(svg(icon("unpane")).size(11)))
        .when(on, (el) => el.child(div().absolute().left(0).right(0).bottom(0).h(2).bg(D.accent)));
    };
    return h_flex().id("studio-tabs").size_full().min_w(0).bg(D.chrome).border_b(1).border_color(D.line)
      .on_mouse_up("left", () => { this.pressed = null; })
      .child(h_flex().id("tab-strip").flex_1().min_w(0).h_full().overflow_x_scrollbar().track_scroll(this.scroll)
        .children(tabs.flatMap((t, i) => [item(t, i), ...paned(t).map(ghost)])))
      .child(div().id("tab-new").size(26).mx(4).flex_none().flex().items_center().justify_center().rounded(6).cursor_pointer()
        .text_color(D.muted).hover((s) => s.bg(D.hover).text_color(D.fg)).tooltip("New tab")
        .on_click(() => openOverlay({ mod: "new-menu", kind: "popup", width: 250, height: 512 }))
        .child(svg(icon("plus")).size(14)))
      .child(div().id("tab-nvim").relative().size(26).mr(4).flex_none().flex().items_center().justify_center().rounded(6).cursor_pointer()
        .text_color(nvim ? D.green : D.muted).hover((s) => s.bg(D.hover).text_color(nvim ? D.green : D.fg))
        .tooltip(nvim ? "Go to Neovim" : "Open the project in Neovim")
        .on_click((_e, cx) => cx.spawn(async (cx) => openInNvim({}, cx)))
        .child(svg("icons/nvim.svg").size(15))
        .when(Boolean(nvim), (el) => el.child(div().absolute().right(3).bottom(3).size(5).rounded(3).bg(D.green))))
      .child(div().id("tab-split").size(26).mr(6).flex_none().flex().items_center().justify_center().rounded(6).cursor_pointer()
        .text_color(D.muted).hover((s) => s.bg(D.hover).text_color(D.fg)).tooltip("Split right")
        .on_click(() => run("pane.split", { direction: "right" }))
        .child(div().text_size(14).child("◫")));
  }
}
