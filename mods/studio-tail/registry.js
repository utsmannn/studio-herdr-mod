import { exec, home, appHome } from "herdr";

// The registered logs (one JSON line each in ~/.cache/studio-tail, written by
// bin/studio-tail) and reading the files as they grow. Here the folder is
// watched; another machine (`on`, where agents run studio-tail too) is asked
// through herdr-core, its list and its logs in one request.

export const dir = () => `${home()}/.cache/studio-tail`;
export const helper = () => `${appHome()}/mods/studio-tail/bin/studio-tail`;

const FS = "\x1f", RS = "\x1e", GS = "\x1d";

// Every *.json and *.exit, and .show (the log the helper asked to show), in $d.
const LIST = `for f in "$d"/*.json "$d"/*.exit "$d"/.show; do [ -f "$f" ] || continue; printf '%s\\037' "\${f##*/}"; cat "$f"; printf '\\036'; done`;

// Every probe's size (or for pid:N, 1/0: alive), then the new bytes of $sel
// from $off (from the last $cap bytes when it is new, was truncated, or fell
// further behind than that).
const TICK = `for a; do
  case $a in
    pid:*) p=\${a#pid:}; if kill -0 "$p" 2>/dev/null; then echo 1; else echo 0; fi ;;
    *) if [ -f "$a" ]; then wc -c < "$a" | tr -d ' '; else echo -1; fi ;;
  esac
done
printf '\\036'
[ -n "$sel" ] || exit 0
if [ ! -f "$sel" ]; then echo "-1 0"; exit 0; fi
sz=$(wc -c < "$sel" | tr -d ' ')
start=$off
if [ "$start" -lt 0 ] || [ "$sz" -lt "$start" ] || [ $((sz - start)) -gt "$cap" ]; then
  if [ "$sz" -gt "$cap" ]; then start=$((sz - cap)); else start=0; fi
fi
echo "$sz $start"
if [ "$sz" -gt "$start" ]; then tail -c +$((start + 1)) "$sel" | head -c $((sz - start)); fi`;

const LOCAL_LIST = `d=$1; mkdir -p "$d"; ${LIST}`;
const LOCAL_TICK = `sel=$1; off=$2; cap=$3; shift 3\n${TICK}`;
// Another machine: its own home's folder, left alone if it has none.
const REMOTE = `d=$HOME/.cache/studio-tail; sel=$1; off=$2; cap=$3; shift 3\n${LIST}\nprintf '\\035'\n${TICK}`;

// Entries from another machine carry it: `on`, and ids and agent addresses
// with a `machine/` prefix, as Herdr names that machine's terminals.
const qualify = (on, id) => (on ? `${on}/${id}` : id);

function parseList(text, on) {
  const entries = [], exits = {};
  let show = null;
  for (const rec of text.split(RS)) {
    const at = rec.indexOf(FS);
    if (at < 0) continue;
    const name = rec.slice(0, at), body = rec.slice(at + 1).trim();
    if (name === ".show") {
      const [id, ms] = body.split(/\s+/);
      if (id) show = { id: qualify(on, id), at: Number(ms) || 0 };
    } else if (name.endsWith(".exit")) {
      const [code, ms] = body.split(/\s+/);
      exits[qualify(on, name.slice(0, -5))] = { code: Number(code), at: Number(ms) || 0 };
    } else if (name.endsWith(".json")) {
      try {
        const e = JSON.parse(body);
        if (!e?.id || !e?.path) continue;
        entries.push(on
          ? { ...e, id: qualify(on, e.id), rid: e.id, on, agent: e.agent && !e.agent.includes("/") ? `${on}/${e.agent}` : e.agent || "" }
          : { ...e, rid: e.id, on: null });
      } catch {}
    }
  }
  entries.sort((a, b) => (a.at ?? 0) - (b.at ?? 0));
  return { entries, exits, show };
}

function parseTick(text, sel) {
  const cut = text.indexOf(RS);
  const head = (cut < 0 ? text : text.slice(0, cut)).split("\n").filter((l) => l !== "");
  let chunk = null;
  if (sel && cut >= 0) {
    const rest = text.slice(cut + 1), nl = rest.indexOf("\n");
    const [size, start] = (nl < 0 ? rest : rest.slice(0, nl)).split(" ").map(Number);
    chunk = size < 0 ? { missing: true } : { size, start, text: nl < 0 ? "" : rest.slice(nl + 1) };
  }
  return { answers: head, chunk };
}

export async function readRegistry() {
  const r = await exec("sh", ["-c", LOCAL_LIST, "sh", dir()]).catch(() => null);
  if (r?.code !== 0) return { entries: [], exits: {}, show: null, ok: false };
  return { ...parseList(r.stdout, null), ok: true };
}

// probes: paths and "pid:<n>"; returns their answers in order and the shown log's chunk.
export async function tick(probes, sel, offset, cap) {
  const r = await exec("sh", ["-c", LOCAL_TICK, "sh", sel ?? "", String(offset ?? -1), String(cap), ...probes], { timeout: 10000 }).catch(() => null);
  if (r?.code !== 0) return null;
  return parseTick(r.stdout, sel);
}

// Another machine's list, plus the probes and chunk as in tick(); null when it can't be reached.
export async function remoteTick(on, probes, sel, offset, cap) {
  const r = await exec("sh", ["-c", REMOTE, "sh", sel ?? "", String(offset ?? -1), String(cap), ...probes], { on, timeout: 15000 }).catch(() => null);
  if (r?.code !== 0) return null;
  const cut = r.stdout.indexOf(GS);
  if (cut < 0) return null;
  return { ...parseList(r.stdout.slice(0, cut), on), ...parseTick(r.stdout.slice(cut + 1), sel) };
}

export async function stopRun(pid, on = null) {
  // The helper starts each run in its own process group.
  await exec("sh", ["-c", `kill -TERM -- -"$1" 2>/dev/null || kill -TERM "$1"`, "sh", String(pid)], { on }).catch(() => null);
}

// Registers a file for the focused terminal (`agent` in the entry), as an agent there would.
export async function addFile(path, terminal) {
  return exec("env", [`HC_TERMINAL_ID=${terminal ?? ""}`, "bash", helper(), "add", "--quiet", path]).catch(() => null);
}

export async function removeEntry(e) {
  if (e.on) {
    await exec("sh", ["-c", 'd=$HOME/.cache/studio-tail; rm -f "$d/$1.json" "$d/$1.exit"', "sh", e.rid], { on: e.on }).catch(() => null);
    return;
  }
  await exec("rm", ["-f", `${dir()}/${e.rid ?? e.id}.json`, `${dir()}/${e.rid ?? e.id}.exit`]).catch(() => null);
}
