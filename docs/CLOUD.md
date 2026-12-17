# Cloud sessions (phone, no laptop)

Claude Code on the web (claude.ai/code, or the Code tab of the Claude mobile app) runs in a cloud sandbox that
clones this repo from GitHub. It is meant for **asking trip questions and publishing answer cards** when the laptop
is off. `scripts/cloud-session.sh` runs at session start (a `SessionStart` hook in `.claude/settings.json`, only when
`CLAUDE_CODE_REMOTE=true`): it switches the session to Node 24 (the cloud image defaults to Node 22, which pnpm refuses: it links `/opt/node24/bin` into `~/.local/bin`, which comes first on PATH), installs the dependencies and prints what the session can and cannot do. `gh auth status` reports "not signed in" there even though `gh api` works, so the hook tests a real `gh api` call instead.

## What works there

| | Needs |
|---|---|
| Answering from the repo (`places/`, `areas/`, `answers/`, `docs/`) | nothing |
| Live trip data: `./atr trip pull` (bookings, legs, tasks, budget) | `ATR_EXPORT_TOKEN` |
| Publishing a card: `./atr answers publish` | nothing: it uses `gh api` (REST), which the cloud's GitHub proxy signs |
| Checking the card on the site as the guest: `./atr site get` | `ATR_GUEST_USERNAME`, `ATR_GUEST_PASSWORD` |
| Amap POI search with the `amap` MCP tools (`.mcp.json`) | `AMAP_MAPS_API_KEY`, and `restapi.amap.com` on the network allow-list; without the key the server just fails to start |

Not available, on purpose: `./atr trip set|update|delete|book` and `scripts/convex-prod.sh` (the Convex admin key
stays off the cloud), and anything on the VPS. Do those from the laptop.

## Setting up the environment (once, in the claude.ai UI)

1. claude.ai/code → new environment for this repo.
2. Network access: allow the site's domain (`*.187.53.115.237.sslip.io`) and `restapi.amap.com` (the amap MCP's API)
   besides the defaults. The defaults already cover npm, which `npx` needs to fetch the MCP server.
3. Environment variables: `ATR_EXPORT_TOKEN`, `ATR_GUEST_USERNAME`, `ATR_GUEST_PASSWORD`, `AMAP_MAPS_API_KEY`, copied by the owner from
   the password manager straight into the environment dialog, never into a chat. Plain environment variables can be
   read by anyone who uses the environment, so keep it a personal (not shared) environment. They are read-only
   credentials: the export (it can read all the trip data and feedback) and the read-only guest. Never put the
   Convex admin key (`CONVEX_SELF_HOSTED_ADMIN_KEY`) or a `GH_TOKEN` there.

## Agents in a cloud session

- `gh pr …` and `gh issue …` are refused there (the GitHub proxy blocks GraphQL). For a card's pull request use REST:
  `gh api -X POST repos/<owner>/<repo>/pulls -f base=main -f head=<branch> -f title=… -f body=…`, then
  `gh api -X PUT repos/<owner>/<repo>/pulls/<n>/merge -f merge_method=merge`. `./atr answers publish` already does.
- Deleting a remote branch is refused by the proxy; leave it.
- Your user memory and personal plugins are not there; only what is in this repo.
