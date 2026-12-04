import { agents, terminals, shared, setShared } from "herdr";

// Agents pinned to Studio's left rail, on this machine only: shared state
// "studio.pins" lives in this app's shared.json. Herdr's own terminal.pin is kept
// on the terminal, so every Herdr client connected to it would show the pin.
// Entries are "<address>@<created_ms>" in pin order, so a terminal that later gets
// the same address is not pinned. Same file in studio-rail, studio-agents,
// studio-spaces and studio-menu (a mod cannot import from another mod's folder).
const KEY = "studio.pins";

function idOf(address) {
  const born = terminals().find((t) => t.address === address)?.created_ms;
  return born == null ? address : `${address}@${born}`;
}

export function pinList() { return shared(KEY) ?? []; }

export function isPinned(agent, list = pinList()) { return list.includes(idOf(agent.address)); }

export function pinnedAgents() {
  const list = pinList();
  const at = (a) => list.indexOf(idOf(a.address));
  return agents().filter((a) => at(a) >= 0).sort((x, y) => at(x) - at(y));
}

export function setPinned(agent, on) {
  const id = idOf(agent.address);
  // Drop entries whose address now belongs to another terminal: theirs ended.
  const born = new Map(terminals().map((t) => [t.address, t.created_ms]));
  const list = pinList().filter((x) => {
    if (x === id) return false;
    const at = x.lastIndexOf("@");
    if (at < 0) return true;
    const address = x.slice(0, at);
    return !born.has(address) || born.get(address) == null || String(born.get(address)) === x.slice(at + 1);
  });
  setShared(KEY, on ? [...list, id] : list);
}
