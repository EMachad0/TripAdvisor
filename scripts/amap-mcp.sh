#!/usr/bin/env bash
# Launcher for the official Amap MCP server (@amap/amap-maps-mcp-server), used by .mcp.json.
# Key: $AMAP_MAPS_API_KEY, else $AMAP_KEY (the same Web Service key ./atr amap uses), else the line AMAP_MAPS_API_KEY=... in .env.amap (gitignored) at the
# root of the main checkout, found through the git common dir so worktrees share it.
# Never prints the key: stdout is the MCP stdio channel.
set -euo pipefail

if [ -z "${AMAP_MAPS_API_KEY:-}" ] && [ -n "${AMAP_KEY:-}" ]; then
  AMAP_MAPS_API_KEY="$AMAP_KEY"
fi

if [ -z "${AMAP_MAPS_API_KEY:-}" ]; then
  here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
  common="$(git -C "$here" rev-parse --path-format=absolute --git-common-dir 2>/dev/null || true)"
  if [ -n "$common" ]; then
    envfile="$(dirname "$common")/.env.amap"
  else
    envfile="$here/../.env.amap"
  fi
  if [ -f "$envfile" ]; then
    line="$(grep -E '^[[:space:]]*(export[[:space:]]+)?AMAP_MAPS_API_KEY=' "$envfile" | tail -n 1 || true)"
    val="${line#*=}"
    val="${val%$'\r'}"
    val="${val#\"}"; val="${val%\"}"
    val="${val#\'}"; val="${val%\'}"
    AMAP_MAPS_API_KEY="$val"
  fi
fi

if [ -z "${AMAP_MAPS_API_KEY:-}" ]; then
  echo "amap MCP: no key. Set AMAP_MAPS_API_KEY, or put the line AMAP_MAPS_API_KEY=<key> in .env.amap at the root of the main checkout (gitignored)." >&2
  exit 1
fi

export AMAP_MAPS_API_KEY
exec npx -y @amap/amap-maps-mcp-server@0.0.8
