#!/usr/bin/env python3
"""Add (or refresh) the Herdr Studio double-Shift rule in Karabiner-Elements.

Usage: apply.py [path/to/karabiner.json]   (default ~/.config/karabiner/karabiner.json)
Puts the rule from double-shift.json into the selected profile, replacing an
older copy with the same description. Karabiner reloads the file by itself.
"""
import json, os, shutil, sys, time

here = os.path.dirname(os.path.abspath(__file__))
path = sys.argv[1] if len(sys.argv) > 1 else os.path.expanduser("~/.config/karabiner/karabiner.json")
if not os.path.exists(path):
    sys.exit(f"no {path}: open Karabiner-Elements once first")

rule = json.load(open(os.path.join(here, "double-shift.json")))["rules"][0]
data = json.load(open(path))
profiles = data.get("profiles") or []
if not profiles:
    sys.exit(f"{path} has no profile")
profile = next((p for p in profiles if p.get("selected")), profiles[0])
rules = profile.setdefault("complex_modifications", {}).setdefault("rules", [])
rules[:] = [r for r in rules if not str(r.get("description", "")).startswith("Herdr Studio: Shift twice")]
rules.append(rule)

shutil.copy2(path, f"{path}.bak-{time.strftime('%Y%m%d-%H%M%S')}")
tmp = f"{path}.tmp"
with open(tmp, "w") as f:
    json.dump(data, f, indent=4, ensure_ascii=False)
shutil.copymode(path, tmp)
os.replace(tmp, path)
print(f"double-Shift rule set in profile '{profile.get('name')}' of {path}")
