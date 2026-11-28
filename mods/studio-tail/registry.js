import { exec, home, appHome } from "herdr";

// The registered logs (one JSON line each in ~/.cache/studio-tail, written by
// bin/studio-tail) and reading the files as they grow.

export const dir = () => `${home()}/.cache/studio-tail`;
export const helper = () => `${appHome()}/mods/studio-tail/bin/studio-tail`;

const FS = "\x1f", RS = "\x1e";

// Every *.json and *.exit, and .show (the log the helper asked to show), in one exec.
const LIST = `d=$1; mkdir -p "$d"; for f in "$d"/*.json "$d"/*.exit "$d"/.show; do [ -f "$f" ] || continue; printf '%s\\037' "\${f##*/}"; cat "$f"; printf '\\036'; done`;

export async function readRegistry() {
  const r = await exec("sh", ["-c", LIST, "sh", dir()]).catch(() => null);
  const entries = [], exits = {};
  let show = null;
  if (r?.code !== 0) return { entries, exits, show, ok: false };
  for (const rec of r.stdout.split(RS)) {
    const at = rec.indexOf(FS);
    if (at < 0) continue;
    const name = rec.slice(0, at), body = rec.slice(at + 1).trim();
    if (name === ".show") {
      const [id, ms] = body.split(/\s+/);
      if (id) show = { id, at: Number(ms) || 0 };
    } else if (name.endsWith(".exit")) {
      const [code, ms] = body.split(/\s+/);
      exits[name.slice(0, -5)] = { code: Number(code), at: Number(ms) || 0 };
    } else if (name.endsWith(".json")) {
      try {
        const e = JSON.parse(body);
        if (e?.id && e?.path) entries.push(e);
      } catch {}
    }
  }
  entries.sort((a, b) => (a.at ?? 0) - (b.at ?? 0));
  return { entries, exits, show, ok: true };
}

// One tick: every log's size and whether each `run` process lives, then the
// new bytes of the shown log from `offset` (from the last `cap` bytes when it is
// new, was truncated, or fell further behind than that).
const TICK = `sel=$1; off=$2; cap=$3; shift 3
for a; do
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

// probes: paths and "pid:<n>"; returns their answers in order and the shown log's chunk.
export async function tick(probes, sel, offset, cap) {
  const r = await exec("sh", ["-c", TICK, "sh", sel ?? "", String(offset ?? -1), String(cap), ...probes], { timeout: 10000 }).catch(() => null);
  if (r?.code !== 0) return null;
  const cut = r.stdout.indexOf(RS);
  const head = (cut < 0 ? r.stdout : r.stdout.slice(0, cut)).split("\n").filter((l) => l !== "");
  let chunk = null;
  if (sel && cut >= 0) {
    const rest = r.stdout.slice(cut + 1), nl = rest.indexOf("\n");
    const [size, start] = (nl < 0 ? rest : rest.slice(0, nl)).split(" ").map(Number);
    chunk = size < 0 ? { missing: true } : { size, start, text: nl < 0 ? "" : rest.slice(nl + 1) };
  }
  return { answers: head, chunk };
}

export async function stopRun(pid) {
  // The helper starts each run in its own process group.
  await exec("sh", ["-c", `kill -TERM -- -"$1" 2>/dev/null || kill -TERM "$1"`, "sh", String(pid)]).catch(() => null);
}

// Registers a file for the focused terminal (`agent` in the entry), as an agent there would.
export async function addFile(path, terminal) {
  return exec("env", [`HC_TERMINAL_ID=${terminal ?? ""}`, "bash", helper(), "add", "--quiet", path]).catch(() => null);
}

export async function removeEntry(id) {
  await exec("rm", ["-f", `${dir()}/${id}.json`, `${dir()}/${id}.exit`]).catch(() => null);
}
