#!/usr/bin/env bash
# SessionStart hook (.claude/settings.json). Runs only in Claude Code cloud sessions (claude.ai/code, the mobile app),
# where CLAUDE_CODE_REMOTE=true; on a laptop it exits at once. It installs the dependencies and says which of the
# environment's secrets are set, by NAME only: nothing here prints a value. See docs/CLOUD.md.
set -uo pipefail
set +x
[[ "${CLAUDE_CODE_REMOTE:-}" == true ]] || exit 0

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT" || exit 0

# The project needs Node 24 (package.json engines; pnpm refuses to install on 22), but the cloud image puts
# /opt/node22/bin on PATH. ~/.local/bin comes before it on PATH, so link Node 24's binaries there: that fixes this
# hook and every later shell of the session. A no-op once the image defaults to Node 24.
node_major="$(node -p 'process.versions.node.split(".")[0]' 2>/dev/null || echo 0)"
if (( node_major < 24 )); then
	n24="$(ls -d /opt/node24/bin /opt/node2[5-9]/bin 2>/dev/null | head -1)"
	if [[ -n "$n24" ]]; then
		mkdir -p "$HOME/.local/bin"
		for b in node npm npx corepack; do ln -sf "$n24/$b" "$HOME/.local/bin/$b"; done
		export PATH="$HOME/.local/bin:$PATH"
		hash -r
	else
		echo "cloud session: Node $node_major is too old (needs 24) and no /opt/node24 was found; ./atr will not run."
	fi
fi

if ! corepack pnpm install --frozen-lockfile --silent >/tmp/atr-install.log 2>&1; then
	echo "cloud session: corepack pnpm install failed (log in /tmp/atr-install.log); ./atr may not run."
fi

have() { [[ -n "${!1:-}" ]]; }
missing=()
for v in ATR_EXPORT_TOKEN ATR_GUEST_USERNAME ATR_GUEST_PASSWORD; do have "$v" || missing+=("$v"); done
gh_ok=no
# `gh auth status` fails in the cloud even though the GitHub proxy signs `gh api` (REST) calls, so test a real call.
gh api repos/EMachad0/TripAdvisor --jq .full_name >/dev/null 2>&1 && gh_ok=yes

cat <<MSG
cloud session (no laptop, no VPS access):
- read the live trip data: ./atr trip pull$(have ATR_EXPORT_TOKEN || echo '  [NOT AVAILABLE: ATR_EXPORT_TOKEN is not set]')
- check a published card as the guest: ./atr site get$( { have ATR_GUEST_USERNAME && have ATR_GUEST_PASSWORD; } || echo '  [NOT AVAILABLE: guest login not set]')
- publish answer cards with ./atr answers publish: gh is $( [[ $gh_ok == yes ]] && echo 'reachable (gh api)' || echo 'NOT reachable, so publish cannot open or merge the PR; say so instead of retrying')
- Amap POI search (the amap MCP, for amap_poiid): $(have AMAP_MAPS_API_KEY && echo 'key set' || echo '[NOT AVAILABLE: AMAP_MAPS_API_KEY is not set, optional]')
- NOT available here, by design: ./atr trip set|update|delete|book, scripts/convex-prod.sh, anything on the VPS.
  Tell the user it needs the laptop instead of trying.
MSG
[[ ${#missing[@]} -eq 0 ]] || echo "missing environment variables: ${missing[*]} (set them in the cloud environment's settings, docs/CLOUD.md)"
exit 0
