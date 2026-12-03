#!/usr/bin/env bash
# Copy this machine's Studio layout, theme and mods back into the repo, then review and commit.
set -euo pipefail
cd "$(dirname "$0")"
H="${HERDR_APP_HOME:-$HOME/.config/herdr-app}"
cp "$H/layouts/Studio.json" "$H/layouts/studio.svg" layouts/
cp "$H/themes/dracula.json" themes/
for m in "$H"/mods/studio-*; do
  rsync -a --delete --exclude gpui-kit.d.ts --exclude jsconfig.json "$m/" "mods/$(basename "$m")/"
done
# Neovim for Studio (NVIM_APPNAME=herdr-studio), as edited on this machine
NVIM_CFG="${XDG_CONFIG_HOME:-$HOME/.config}/herdr-studio"
[ -d "$NVIM_CFG" ] && rsync -a --delete "$NVIM_CFG/" nvim/config/
for m in mods/studio-*; do
  [ -d "$H/$m" ] || echo "· $m is not in $H/mods any more: delete it here if it is retired"
done
git status --short
