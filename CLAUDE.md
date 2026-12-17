# Asia Trip Ranker

A Node trip-planner site and curator platform for a solo backpacking trip through China, Korea, Japan, Hong Kong and Thailand (Dec 2026 to Feb 2027). Start with `README.md` and the `docs/` folder.

When the user asks a question about the trip, answer it here, then publish the answer as a card on the site with the `trip-answers` skill (`.claude/skills/trip-answers/SKILL.md`). The answer comes first and must not wait on the card: reply with the correct, sourced answer straight away, then hand the card to a background subagent and report the card link when it finishes. The site can lag; the answer cannot.

**Amap links are the most important thing in any answer about a place in mainland China.** They are how the traveler knows where things are. Every place in China that an answer names (a shop, restaurant, station exit, hostel, meeting point) gets an Amap link that opens that place's own listing: `https://uri.amap.com/poidetail?poiid=<POIID>&src=atr&callnative=1`. When the Amap POI id is not known yet, find it before answering with the `amap` MCP tools (`mcp__amap__maps_text_search` or `maps_around_search`, then `maps_search_detail` to confirm). "Search X in Amap", a keyword-search link or a bare coordinate pin is never the answer on its own; if the id truly cannot be found, say so plainly, give the best pin, and ask for the listing's Share link. When a place card lacks `location.amap_poiid`, add it (see `docs/CURATOR-GUIDE.md`).

Run `./atr` in a background subagent, never in the main conversation, so it never blocks the chat: a Claude Code `Agent` with `run_in_background: true` (in T3 Code, `delegate_task`). Give the subagent the exact commands and files, and relay what it reports. This covers every `./atr` command (`answers --check`, `answers publish`, `fx`, `validate`, `site get`, `trip pull` and the rest), including card shipping below.

When the user asks for a new card (a place, stay or area page under `places/` or `areas/`), ship it without asking: once the curator's page passes `./atr validate`, put it on a branch from `origin/main` (a worktree, only that card's files plus its `reviews/<id>.yaml`), open a pull request, merge it, and check `/healthz` reports the merge commit. The user never reviews cards locally, so a card is not done until it is live. Never push to `main` directly.

Before changing anything a person sees in `apps/web`, read `docs/DESIGN.md`: the four target screens (Galaxy Z Fold 8 Ultra inner and cover, MacBook Pro 14, 27 inch 1440p monitor), the breakpoints and the visual language. Never add tests that pin design or one device's layout.

Never wait for the user's approval on a pull request, and deploy without asking. Once a PR's checks are green and you have verified the change yourself, merge it, let the deploy run, and check `/healthz` reports the merge commit. The user does not review PRs. This standing go-ahead covers merging and the deploy that follows; destructive actions (deleting data, dropping tables, revoking access) still need a yes each time. Never push to `main` directly.

In a Claude Code cloud session (the phone, no laptop), read `docs/CLOUD.md` first: what works there, and why `gh pr` must be replaced by `gh api`.
