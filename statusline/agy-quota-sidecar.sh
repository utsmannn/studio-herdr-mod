# Herdr quota tracker (studio-toolbar): this terminal's plan, quota and account
# as a small JSON file, written only when it changes. Never affects the line above.
if [ -n "${HC_TERMINAL_ID:-}" ]; then
  (
    EMAIL="$(grep -m1 -o 'email=[^,[:space:]]*' "$HOME/.gemini/antigravity-cli/cli.log" 2>/dev/null | head -1 | cut -d= -f2 || true)"
    Q_JSON="$(printf '%s' "$INPUT" | jq -c --arg email "$EMAIL" '{agent: "agy", plan: (.plan_tier // ""), email: $email,
      windows: [ (.quota // {}) | to_entries[]
        | select(((.value.disabled // false) | not) and (.key | test("gemini"; "i")))
        | { label: (.key | gsub("[-_]weekly$"; " wk") | gsub("[-_]daily$"; " 1d") | gsub("[-_]"; " ")),
            left: (if .value.remaining_fraction != null then ((.value.remaining_fraction * 100) | round) else null end),
            reset_at: (if (.value.reset_in_seconds // 0) > 0 then (((now + .value.reset_in_seconds) / 60 | floor) * 60) else null end) } ]
      | sort_by(.label) }')"
    Q_DIR="$HOME/.cache/agent-quota"
    Q_FILE="$Q_DIR/${HC_TERMINAL_ID//\//_}.json"
    if [ -n "$Q_JSON" ] && [ "$(cat "$Q_FILE" 2>/dev/null)" != "$Q_JSON" ]; then
      mkdir -p "$Q_DIR" && printf '%s' "$Q_JSON" > "$Q_FILE.$$" && mv -f "$Q_FILE.$$" "$Q_FILE"
    fi
  ) 2>/dev/null || true
fi
