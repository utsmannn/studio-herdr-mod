#!/usr/bin/env bash
# Install the Studio layout for the Herdr app into ~/.config/herdr-app.
#   ./install.sh               layout, theme, mods, and the editor's ⌘S key
#   ./install.sh --statusline  also add the quota sidecar to Claude Code's and agy's status line scripts
set -euo pipefail
cd "$(dirname "$0")"
H="${HERDR_APP_HOME:-$HOME/.config/herdr-app}"
STAMP="$(date +%Y%m%d-%H%M%S)"
[ -d "$H" ] || { echo "Herdr app folder not found: $H (start Herdr once first)"; exit 1; }

mkdir -p "$H/layouts" "$H/themes" "$H/mods"
cp layouts/Studio.json layouts/studio.svg "$H/layouts/"
cp themes/dracula.json "$H/themes/"
for m in mods/studio-*; do
  d="$H/mods/$(basename "$m")"
  # mod.json first: a folder Herdr sees without one gets docked into the shown layout.
  mkdir -p "$d" && cp "$m/mod.json" "$d/mod.json"
  # Herdr writes gpui-kit.d.ts and jsconfig.json into mod folders itself.
  rsync -a --delete --exclude gpui-kit.d.ts --exclude jsconfig.json "$m/" "$d/"
done
echo "✓ layout Studio, theme dracula, $(ls -d mods/studio-* | wc -l | tr -d ' ') mods"

# studio-tail: the command agents use to show a log in the Tail panel
mkdir -p "$HOME/.local/bin"
chmod +x "$H/mods/studio-tail/bin/studio-tail"
ln -sf "$H/mods/studio-tail/bin/studio-tail" "$HOME/.local/bin/studio-tail"
case ":$PATH:" in
  *":$HOME/.local/bin:"*) echo "✓ studio-tail in ~/.local/bin" ;;
  *) echo "✓ studio-tail in ~/.local/bin (add ~/.local/bin to PATH)" ;;
esac

# ⌘S in the Code Editor
python3 - "$H/keys.json" "$STAMP" <<'PY'
import json, os, shutil, sys
path, stamp = sys.argv[1], sys.argv[2]
keys = json.load(open(path)) if os.path.exists(path) else {}
if keys.get("mod:studio-editor", {}).get("cmd-s") == "studio-editor.save":
    print("✓ keys.json already has the editor's ⌘S")
else:
    if os.path.exists(path): shutil.copy(path, f"{path}.bak-{stamp}")
    keys.setdefault("mod:studio-editor", {})["cmd-s"] = "studio-editor.save"
    json.dump(keys, open(path, "w"), indent=2, ensure_ascii=False)
    print("✓ keys.json: added mod:studio-editor cmd-s (backup kept)")
PY

if [ "${1:-}" = "--statusline" ]; then
  add() { # $1 script, $2 snippet, $3 where (before-exit | end)
    local f="$1"
    [ -f "$f" ] || { echo "· skip $f (not found)"; return; }
    if grep -q "Herdr quota tracker (studio-toolbar)" "$f"; then echo "✓ $f already writes the quota sidecar"; return; fi
    cp "$f" "$f.bak-$STAMP"
    if [ "$3" = "before-exit" ] && [ "$(tail -n 1 "$f")" = "exit 0" ]; then
      python3 - "$f" "$2" <<'PY'
import sys
f, snip = sys.argv[1], open(sys.argv[2]).read()
s = open(f).read().rstrip("\n")
assert s.endswith("exit 0")
open(f, "w").write(s[: -len("exit 0")] + snip + "\nexit 0\n")
PY
    else
      printf '\n%s\n' "$(cat "$2")" >> "$f"
    fi
    echo "✓ $f now writes the quota sidecar (backup kept)"
  }
  add "$HOME/.claude/status-line.sh" statusline/claude-quota-sidecar.sh before-exit
  add "$HOME/.gemini/antigravity-cli/statusline.sh" statusline/agy-quota-sidecar.sh end
fi

if command -v herdr-app >/dev/null 2>&1; then
  for m in mods/studio-*; do herdr-app check "$H/mods/$(basename "$m")" >/dev/null || echo "! check failed: $(basename "$m")"; done
  echo "Switch to it: herdr-app do layout.switch --name Studio   (or ⌘⇧L, or Settings › Look)"
fi
