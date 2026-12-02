import { View, div, svg, image } from "gpui-kit";
import { h_flex, v_flex, Scrollbar, InputState, Input } from "gpui-base";
import { agents, spaces, run, openOverlay, setAgentOrder, knownAgents, checking, theme, shared, setShared } from "herdr";

// "Agents" tool window, after IntelliJ IDEA's AI Assistant panel:
// a status summary, one card per running agent, and an ask box at the bottom
// that starts an installed agent with the typed prompt as its first task.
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
const status = () => ({
  working: { label: "Working", color: D.working },
  blocked: { label: "Needs you", color: D.blocked },
  done: { label: "Done", color: D.done },
  idle: { label: "Idle", color: D.idle },
});
const RANK = { blocked: 0, done: 1, working: 2, idle: 3 };
const clean = (s) => (s ?? "").replace(/^[^\p{L}\p{N}\p{Ps}\p{Pi}]+/u, "").replace(/^\[ [!.] \] /, "").trim();

export default class StudioAgents extends View {
  init(_props, cx) {
    this.known = [];
    // The chosen agent, by its program key, remembered across starts.
    try { this.pickKey = localStorage.getItem("pick"); } catch { this.pickKey = null; }
    // Machine groups folded shut, remembered across starts ("" is this Mac).
    try { this.folded = new Set(JSON.parse(localStorage.getItem("folded") ?? "[]")); } catch { this.folded = new Set(); }
    this.focusedInput = false;
    this.hover = null;
    this.input = InputState.new({ placeholder: "Ask an agent… (Enter to start)" });
    this.input.on("submit", (_e, cx) => this.ask(cx));
    this.input.on("focus", (_e, cx) => { this.focusedInput = true; cx.notify(); });
    this.input.on("blur", (_e, cx) => { this.focusedInput = false; cx.notify(); });
    if (checking()) return;
    cx.spawn(async (cx) => {
      try { this.known = (await knownAgents()).filter((a) => a.installed); } catch { this.known = []; }
      cx.notify();
    });
  }

  async close() { this.input?.release(); }

  toggleMachine(m, cx) {
    if (this.folded.has(m)) this.folded.delete(m); else this.folded.add(m);
    try { localStorage.setItem("folded", JSON.stringify([...this.folded])); } catch {}
    cx.notify();
  }

  // Pinning moves the agent to the left rail, under Spaces (studio-rail).
  // Herdr keeps the pin on the terminal; "studio.pinOrder" only orders the rail.
  pin(a) {
    const still = new Set(agents().filter((g) => g.pinned).map((g) => g.address));
    const order = (shared("studio.pinOrder") ?? []).filter((x) => x !== a.address && still.has(x));
    setShared("studio.pinOrder", [...order, a.address]);
    run("terminal.pin", { terminal: a.address, pinned: true });
  }

  picked() { return this.known.find((a) => a.key === this.pickKey) ?? this.known[0] ?? null; }

  choose(agent, cx) {
    this.pickKey = agent.key;
    try { localStorage.setItem("pick", agent.key); } catch {}
    cx.notify();
  }

  ask(cx) {
    const text = this.input.value().trim(), agent = this.picked();
    if (!text || !agent) return;
    run("tab.new", { argv: agent.run, task: text });
    this.input.set_value("");
    cx.notify();
  }

  render() {
    D = palette();
    const all = agents();
    // Pinned agents live in the left rail (studio-rail), in pin order, not in this list.
    const order = shared("studio.pinOrder") ?? [];
    const at = (a) => { const i = order.indexOf(a.address); return i < 0 ? 1e9 : i; };
    const pinned = all.filter((a) => a.pinned).sort((x, y) => at(x) - at(y) || x.address.localeCompare(y.address));
    const sorted = all.filter((a) => !a.pinned).sort((a, b) => RANK[a.status] - RANK[b.status] || b.seq - a.seq);
    // Grouped by machine: this Mac first, then the others by name.
    const machineOf = (a) => (a.address.includes("/") ? a.address.split("/")[0] : spaces().find((s) => s.id === a.space)?.machine ?? null);
    const groups = new Map();
    for (const a of sorted) {
      const m = machineOf(a) ?? "";
      if (!groups.has(m)) groups.set(m, []);
      groups.get(m).push(a);
    }
    const machines = [...groups.keys()].sort((x, y) => (x === "" ? -1 : y === "" ? 1 : x.localeCompare(y)));
    const list = machines.flatMap((m) => groups.get(m));
    // Navigation (agent.next/prev/select) goes through the rail's pins first.
    setAgentOrder([...pinned, ...list].map((a) => a.address));
    const STATUS = status();
    const now = Date.now();
    const activity = shared("studio.activity")?.files ?? [];
    const editsOf = (a) => activity.filter((e) => e.agents?.includes(a.address) && now - e.at < 30 * 60000);
    // Opening a file from a card is opening it by hand: auto follow stops.
    const openEdit = (e) => {
      setShared("studio.follow", false);
      setShared("studio.open", { path: e.path, root: e.root, on: e.on ?? null, at: Date.now() });
      run("layout.select", { stack: "right-drawer", child: "editor-tw" });
      run("layout.show", { id: "right-drawer" });
    };
    const counts = { working: 0, blocked: 0, done: 0, idle: 0 };
    for (const a of all) counts[a.status] = (counts[a.status] ?? 0) + 1;
    const agent = this.picked();

    // A compact count per status, for the header.
    const tally = (status) => h_flex().gap(4).flex_none().items_center().text_size(11).tooltip(STATUS[status].label)
      .child(div().size(6).rounded(3).bg(STATUS[status].color))
      .child(div().text_color(D.muted).child(String(counts[status])));

    // One agent per compact row: icon, name, where it runs and its status on
    // the first line; its title and what it's editing on the second.
    const row = (a) => {
      const st = STATUS[a.status] ?? STATUS.idle;
      const p = a.program;
      const title = clean(a.title);
      const name = a.pane_name || p?.name || a.app || "Agent";
      const edits = editsOf(a);
      const latest = edits[0];
      const live = latest && a.status === "working" && now - latest.at < 120000;
      const second = (Boolean(title) && title !== name) || edits.length > 0;
      const hovered = this.hover === a.address;
      return h_flex().id(`agent-${a.address}`).flex_none().relative().pl(12).pr(10).py(5).gap(8).items_start().cursor_pointer()
        .when(a.focused, (el) => el.bg(D.sel)).hover((s) => s.bg(a.focused ? D.sel : D.hover))
        .on_hover((h, cx) => {
          if (h) this.hover = a.address; else if (this.hover === a.address) this.hover = null;
          cx.notify();
        })
        .on_click(() => run("agent.focus", { terminal: a.address }))
        .on_mouse_down("right", (_e, cx) => { cx.stop_propagation(); this.pin(a); })
        .when(a.focused, (el) => el.child(div().absolute().left(0).top(0).bottom(0).w(2).bg(D.accent)))
        .child(div().size(16).mt(2).flex_none().flex().items_center().justify_center()
          .child(p?.icon ? (p.tint ? svg(p.icon).size(15).text_color(p.color ?? D.fg) : image(p.icon).size(15)) : svg(icon("sparkles")).size(14).text_color(D.accent)))
        .child(v_flex().flex_1().min_w(0).gap(1)
          .child(h_flex().h(20).gap(6).items_center()
            .child(div().flex_none().max_w(160).truncate().text_size(12.5).font_semibold().text_color(D.fg).child(name))
            .child(div().flex_1().min_w(0).truncate().text_size(11).text_color(D.muted).child(`${a.space_name} › ${a.tab_name}`))
            // Pin button, shown while the row is hovered.
            .when(hovered, (el) => el.child(div().id(`pin-${a.address}`).size(18).flex_none().flex().items_center().justify_center().rounded(4)
              .text_color(D.muted).hover((s) => s.bg(D.sel).text_color(D.fg)).tooltip("Pin to the left rail")
              .on_click((_e, cx) => { cx.stop_propagation(); this.pin(a); })
              .child(svg(icon("pin")).size(12))))
            .child(h_flex().flex_none().gap(4).items_center().text_size(10.5).text_color(st.color)
              .when(a.status === "working", (el) => el.child(svg(icon("spinner")).size(10).spin(900)))
              .when(a.status !== "working", (el) => el.child(div().size(6).rounded(3).bg(st.color)))
              .child(st.label)))
          .when(second, (el) => el.child(h_flex().h(16).gap(6).items_center()
            .child(div().flex_1().min_w(0).truncate().text_size(11).text_color(a.status === "idle" ? D.muted : D.fg).child(title && title !== name ? title : ""))
            .when(Boolean(latest), (x) => x.child(h_flex().id(`edit-${a.address}`).flex_none().max_w(170).h(16).px(5).gap(4).items_center().rounded(4)
              .bg(alpha(D.accent, "1a")).hover((s) => s.bg(alpha(D.accent, "33"))).cursor_pointer()
              .tooltip(`${a.status === "working" ? "Editing" : "Edited"} ${latest.path}${edits.length > 1 ? ` and ${edits.length - 1} more` : ""} · open in Code Editor`)
              .on_click((_e, cx) => { cx.stop_propagation(); openEdit(latest); })
              .child(div().size(5).rounded(3).flex_none().bg(D.accent).when(live, (d) => d.loop("opacity", { from: 0.25, to: 1, period: 1000 })))
              .child(div().min_w(0).truncate().text_size(10.5).text_color(D.accent).child(latest.path.split("/").pop()))
              .when(edits.length > 1, (d) => d.child(div().flex_none().text_size(10).text_color(D.muted).child(`+${edits.length - 1}`))))))));
    };

    return v_flex().id("studio-agents").size_full().min_h(0).bg(D.chrome).text_color(D.fg)
      // Tool window header
      .child(h_flex().h(34).flex_none().pl(12).pr(6).gap(6).items_center().border_b(1).border_color(D.line)
        .child(svg(icon("sparkles")).size(14).text_color(D.accent))
        .child(div().text_size(12.5).font_semibold().child("Agents"))
        .child(div().text_size(11.5).text_color(D.muted).child(String(all.length)))
        .when(pinned.length > 0, (el) => el.child(h_flex().id("agents-pinned").flex_none().gap(3).items_center().text_size(11).text_color(D.muted)
          .tooltip(`${pinned.length} pinned in the left rail · right-click one there to unpin`)
          .child(svg(icon("pin")).size(11)).child(String(pinned.length))))
        .child(div().flex_1())
        .child(h_flex().gap(8).mr(4).items_center().children(["working", "blocked", "done", "idle"].filter((s) => counts[s] > 0).map(tally)))
        .child(div().id("agents-new").size(22).flex_none().flex().items_center().justify_center().rounded(5).cursor_pointer()
          .text_color(D.muted).hover((s) => s.bg(D.hover).text_color(D.fg)).tooltip("New agent")
          .on_click(() => openOverlay({ mod: "new-menu", kind: "popup", width: 250, height: 512 }))
          .child(svg(icon("plus")).size(14)))
        .child(div().id("agents-hide").size(22).flex_none().flex().items_center().justify_center().rounded(5).cursor_pointer()
          .text_color(D.muted).hover((s) => s.bg(D.hover).text_color(D.fg)).tooltip("Hide")
          .on_click(() => run("layout.hide", { id: "right-drawer" }))
          .child(svg(icon("minus")).size(14))))
      // Agents
      .child(div().flex_1().min_h(0).relative()
        .child(v_flex().id("agents-list").absolute().inset_0().overflow_y_scroll().py(4)
          .children(machines.flatMap((m, gi) => {
            const members = groups.get(m), open = !this.folded.has(m);
            const busy = (st) => members.filter((a) => a.status === st).length;
            return [
              // Click to fold the machine's agents away (a folded group still shows who's busy).
              h_flex().id(`machine-${m || "local"}`).h(26).flex_none().pl(8).pr(12).gap(6).items_center().cursor_pointer()
                .hover((st) => st.bg(D.hover))
                .when(gi > 0, (el) => el.mt(4).border_t(1).border_color(D.line))
                .on_click((_e, cx) => this.toggleMachine(m, cx))
                .child(svg(icon(open ? "chevron-down" : "chevron-right")).size(11).flex_none().text_color(D.muted))
                .child(svg(icon(m ? "server" : "monitor")).size(11).flex_none().text_color(D.muted))
                .child(div().flex_1().min_w(0).truncate().text_size(10.5).font_semibold().text_color(D.muted).child((m || "This Mac").toUpperCase()))
                .when(!open, (el) => el.children(["blocked", "working", "done"].filter((st) => busy(st) > 0).map((st) =>
                  h_flex().flex_none().gap(3).items_center().text_size(10.5).text_color(STATUS[st].color)
                    .child(div().size(6).rounded(3).bg(STATUS[st].color)).child(String(busy(st))))))
                .child(div().flex_none().text_size(10.5).text_color(D.muted).child(String(members.length))),
              ...(open ? members.map(row) : []),
            ];
          }))
          .when(!list.length && pinned.length > 0, (el) => el.child(div().px(20).pt(24).text_size(11.5).text_color(D.muted).text_center()
            .child("Every agent is pinned in the left rail. Right-click one there to bring it back here.")))
          .when(!all.length, (el) => el.child(v_flex().px(20).pt(40).gap(10).items_center()
            .child(div().size(44).flex().items_center().justify_center().rounded(12).bg(alpha(D.accent, "22"))
              .child(svg(icon("sparkles")).size(22).text_color(D.accent)))
            .child(div().text_size(13).font_semibold().child("No agents running"))
            .child(div().text_size(11.5).text_color(D.muted).text_center().child("Start one from the ask box below or with ▶ New agent in the toolbar.")))))
        .child(Scrollbar.vertical("agents-list").absolute().inset_0()))
      // Ask box
      .child(v_flex().flex_none().p(10).gap(6).border_t(1).border_color(D.line)
        // Installed agents as icons: click one to start with it.
        .child(h_flex().gap(4).items_center().flex_wrap().text_size(11)
          .child(div().mr(2).text_color(D.muted).child("Start with"))
          .children(this.known.map((a) => {
            const on = a.key === agent?.key;
            return div().id(`pick-${a.key}`).size(26).flex_none().flex().items_center().justify_center().rounded(6).cursor_pointer()
              .bg(on ? alpha(D.accent, "2e") : D.chrome).border_1().border_color(on ? D.accent : "#00000000")
              .when(!on, (el) => el.opacity(0.6).hover((st) => st.opacity(1).bg(D.hover)))
              .tooltip(a.name)
              .on_click((_e, cx) => this.choose(a, cx))
              .child(a.icon
                ? (a.tint ? svg(a.icon).size(15).text_color(a.color ?? D.fg) : image(a.icon).size(15))
                : div().text_size(10).font_semibold().text_color(D.fg).child((a.name ?? "?").slice(0, 2)));
          }))
          .child(div().ml(4).min_w(0).truncate().text_color(agent ? D.fg : D.muted).child(agent?.name ?? "no agent installed")))
        .child(h_flex().gap(6).items_center()
          .child(div().id("ask").flex_1().min_w(0).h(32).px(10).flex().items_center().rounded(8).bg(D.bg).border_1()
            .border_color(this.focusedInput ? D.accent : D.line).cursor_text()
            .child(Input.new(this.input).h_full().text_size(12).text_color(D.fg)))
          .child(div().id("ask-send").size(32).flex_none().flex().items_center().justify_center().rounded(8).cursor_pointer()
            .bg(agent ? D.accent : D.sel).text_color(agent ? D.ink : D.muted).tooltip(agent ? `Start ${agent.name}` : "No agent installed")
            .on_click((_e, cx) => this.ask(cx))
            .child(svg(icon("play")).size(13)))));
  }
}
