#!/usr/bin/env bash
# Install the Studio layout for the Herdr app into ~/.config/herdr-app.
#   ./install.sh               layout, theme, mods, Studio keys, and the double-Shift Karabiner rule
#   ./install.sh --statusline  also add the quota sidecar to Claude Code's and agy's status line scripts
set -euo pipefail
cd "$(dirname "$0")"
H="${HERDR_APP_HOME:-$HOME/.config/herdr-app}"
STAMP="$(date +%Y%m%d-%H%M%S)"
[ -d "$H" ] || { echo "Herdr app folder not found: $H (start Herdr once first)"; exit 1; }

mkdir -p "$H/layouts" "$H/themes" "$H/mods"
cp layouts/Studio.json layouts/studio.svg "$H/layouts/"
cp themes/dracula.json "$H/themes/"
# Retired mods (Project, Code Editor): the layout above no longer uses them.
for m in studio-project studio-editor; do
  [ -d "$H/mods/$m" ] && rm -rf "$H/mods/$m" && echo "✓ removed retired mod $m"
done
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

# Neovim follows the Studio theme: a start package loads without touching init.lua.
# studio-status writes the shown theme to ~/.cache/studio-theme/colors.json; the
# `studio` colorscheme reads and watches it inside Herdr.
NVIM_PACK="${XDG_DATA_HOME:-$HOME/.local/share}/nvim/site/pack/studio/start/studio-theme"
mkdir -p "$NVIM_PACK"
rsync -a --delete nvim/studio-theme/ "$NVIM_PACK/"
if command -v nvim >/dev/null 2>&1; then
  echo "✓ Neovim: colorscheme studio follows the Herdr theme (opt out: vim.g.studio_theme = false; lualine: theme = 'auto')"
else
  echo "✓ Neovim colorscheme studio installed (Neovim not found yet)"
fi

# Studio keys, only while the Studio layout shows: ⌘⇧O find file, ⌘⇧F find text,
# ⌘⇧E Neovim. The retired Code Editor's ⌘S section goes.
python3 - "$H/keys.json" "$STAMP" <<'PY'
import json, os, shutil, sys
path, stamp = sys.argv[1], sys.argv[2]
keys = json.load(open(path)) if os.path.exists(path) else {}
want = {"cmd-shift-o": "studio-tabs.find-files", "cmd-shift-f": "studio-tabs.find-text", "cmd-shift-e": "studio-tabs.nvim"}
section = keys.setdefault("layout:Studio", {})
changed = False
for k, v in want.items():
    if k not in section:
        section[k] = v; changed = True
    elif section[k] != v:
        print(f"· keys.json layout:Studio {k} is {section[k]!r}, left as is")
if keys.get("mod:studio-editor") == {"cmd-s": "studio-editor.save"}:
    del keys["mod:studio-editor"]; changed = True
if changed:
    if os.path.exists(path): shutil.copy(path, f"{path}.bak-{stamp}")
    json.dump(keys, open(path, "w"), indent=2, ensure_ascii=False)
    print("✓ keys.json: Studio keys ⌘⇧O ⌘⇧F ⌘⇧E (backup kept)")
else:
    print("✓ keys.json already has the Studio keys")
PY

# Shift twice = Find File, through Karabiner-Elements (Herdr only takes single chords).
if [ -f "$HOME/.config/karabiner/karabiner.json" ]; then
  if grep -q "Herdr Studio: Shift twice" "$HOME/.config/karabiner/karabiner.json"; then
    echo "✓ Karabiner already has the double-Shift rule"
  else
    python3 karabiner/apply.py >/dev/null && echo "✓ Karabiner: Shift twice in Herdr = Find File (backup kept)"
  fi
else
  echo "· Karabiner-Elements not set up: Shift twice is off (⌘⇧O still works; later: python3 karabiner/apply.py)"
fi
command -v nvim >/dev/null 2>&1 || echo "· Neovim not found: the Neovim button, Find and Changes open files in it (brew install neovim)"
command -v rg >/dev/null 2>&1 || echo "· ripgrep not found: Find falls back to git grep / grep (brew install ripgrep)"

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
