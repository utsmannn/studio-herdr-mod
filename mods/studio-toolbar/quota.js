import { hc, exec, readTextFile, home } from "herdr";

// Quota and account for the agents on screen.
//
// Claude Code's and agy's status line scripts write a summary per terminal to
// ~/.cache/agent-quota/<terminal>.json (only when it changes). Agents without
// one (another agent, another machine) are read off their screen's status line.

// The agent panes the shown tab puts on screen (just the zoomed one if zoomed).
export function visibleAgents(spaces, panes) {
  const tab = spaces.find((s) => s.active)?.tabs.find((t) => t.active);
  if (!tab) return [];
  const mine = panes.filter((p) => p.tab === tab.id && p.terminal && (p.program?.agent || p.app));
  const zoomed = mine.filter((p) => p.zoomed);
  return zoomed.length ? zoomed : mine;
}

// A reset time as Claude Code's status line writes it: "22:50" today, else "02/12 07:00".
function clock(epoch) {
  const at = new Date(epoch * 1000), now = new Date(), pad = (n) => String(n).padStart(2, "0");
  const time = `${pad(at.getHours())}:${pad(at.getMinutes())}`;
  return at.toDateString() === now.toDateString() ? time : `${pad(at.getDate())}/${pad(at.getMonth() + 1)} ${time}`;
}

// "5d13h" / "3h35m" / "12m" (agy's countdown) in seconds.
function seconds(text) {
  const m = /^(?:(\d+)d)?(?:(\d+)h)?(?:(\d+)m)?$/.exec(text ?? "");
  return m ? (Number(m[1] ?? 0) * 86400 + Number(m[2] ?? 0) * 3600 + Number(m[3] ?? 0) * 60) : null;
}

// "gemini 5h" -> "5h": the chip's icon already says which agent it is.
const short = (label) => (label ?? "").trim().split(/\s+/).slice(-1)[0] || label;

// Every window as { label, left (percent remaining), reset }.
function fromSidecar(j) {
  const windows = (j.windows ?? []).map((w) => ({
    label: short(w.label),
    left: w.left != null ? Math.round(w.left) : w.used != null ? 100 - Math.round(w.used) : null,
    used: w.used != null ? Math.round(w.used) : w.left != null ? 100 - Math.round(w.left) : null,
    reset: w.reset ?? (w.reset_at ? clock(w.reset_at) : ""),
  })).filter((w) => w.left != null);
  return { email: j.email || "", plan: j.plan || "", model: j.model || "", windows, source: "status line" };
}

// The same facts read from the status line on screen.
export function fromScreen(text, kind) {
  const email = text.match(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/)?.[0] ?? "";
  const plan = text.match(/Quota \(([^)]+)\)/)?.[1] ?? "";
  const windows = [];
  if (kind === "claude") {
    // "5h 28% reset 22:50 • 7d 53% reset 02/12 07:00" (percent used)
    for (const m of text.matchAll(/\b(5h|7d)\s+(\d+)%(?:\s+reset\s+([0-9][0-9:/ ]*[0-9]))?/g)) {
      windows.push({ label: m[1], left: 100 - Number(m[2]), used: Number(m[2]), reset: m[3] ?? "" });
    }
  }
  // "gemini 5h ████░░ 72% ↻3h35m" (percent remaining, agy and bar styles)
  for (const m of text.matchAll(/([A-Za-z][\w .-]*?)\s+[█░▓▒■□]+\s+(\d+)%(?:\s+↻(\S+))?/g)) {
    const secs = seconds(m[3]);
    windows.push({ label: short(m[1]), left: Number(m[2]), used: 100 - Number(m[2]), reset: secs != null ? clock(Date.now() / 1000 + secs) : m[3] ?? "" });
  }
  return { email, plan, model: "", windows, source: "screen" };
}

const kindOf = (pane) => {
  const k = `${pane.app ?? ""} ${pane.program?.key ?? ""}`.toLowerCase();
  return k.includes("claude") ? "claude" : k.includes("antigravity") || k.includes("agy") || k.includes("gemini") ? "agy" : "other";
};

// The Claude account logged in now (what Claude Code's status line shows), checked once a minute.
let claudeAccount = { at: 0, email: "" };
async function claudeEmail() {
  if (Date.now() - claudeAccount.at < 60000) return claudeAccount.email;
  const r = await exec("jq", ["-r", ".oauthAccount.emailAddress // empty", `${home()}/.claude.json`]).catch(() => null);
  claudeAccount = { at: Date.now(), email: r?.code === 0 ? r.stdout.trim() : "" };
  return claudeAccount.email;
}

export async function loadQuota(pane) {
  const address = pane.terminal;
  if (!address.includes("/")) {
    const text = await readTextFile(`${home()}/.cache/agent-quota/${address}.json`).catch(() => null);
    if (text) {
      try {
        const q = fromSidecar(JSON.parse(text));
        if (q.windows.length || q.email) return q;
      } catch {}
    }
  }
  const kind = kindOf(pane);
  const screen = await hc(["read", address, "--lines", "8"]).catch(() => null);
  const q = screen?.code === 0 ? fromScreen(screen.stdout, kind) : { email: "", plan: "", model: "", windows: [], source: "screen" };
  // A new Claude Code session has no status line yet: its account is the one logged in.
  if (kind === "claude" && !q.email && !address.includes("/")) q.email = await claudeEmail();
  return q;
}
