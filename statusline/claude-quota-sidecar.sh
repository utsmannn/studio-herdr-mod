# Herdr quota tracker (studio-toolbar): this terminal's account and quota as a
# small JSON file, written only when it changes. Never affects the line above.
if [ -n "${HC_TERMINAL_ID:-}" ] && [ "$HAS_JQ" = "1" ]; then
	(
		_q_json=$(jq -cn --arg email "${account_email:-}" --arg model "${model_alias:-}" \
			--arg h5 "${_rl_5h:-}" --arg h5r "${_rl_5h_reset:-}" --arg d7 "${_rl_7d:-}" --arg d7r "${_rl_7d_reset:-}" \
			'{agent: "claude", email: $email, model: $model, windows: [
				(if $h5 != "" then {label: "5h", used: ($h5 | tonumber), reset: $h5r} else empty end),
				(if $d7 != "" then {label: "7d", used: ($d7 | tonumber), reset: $d7r} else empty end)]}')
		_q_dir="$HOME/.cache/agent-quota"
		_q_file="$_q_dir/${HC_TERMINAL_ID//\//_}.json"
		if [ -n "$_q_json" ] && [ "$(cat "$_q_file" 2>/dev/null)" != "$_q_json" ]; then
			mkdir -p "$_q_dir" && printf '%s' "$_q_json" >"$_q_file.$$" && mv -f "$_q_file.$$" "$_q_file"
		fi
	) 2>/dev/null || true
fi
