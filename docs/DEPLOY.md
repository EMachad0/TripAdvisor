# Deploying the trip site

The site is `trip-web` (the SvelteKit app in `apps/web`, built from `apps/web/Dockerfile`) with its self-hosted Convex
backend `convex`, both on a VPS under Coolify. The Coolify resources, env names, build settings and the backup job are
in [`deploy/coolify/README.md`](../deploy/coolify/README.md).

- Site: https://trip.187.53.115.237.sslip.io (owner and guest logins)
- Convex: `https://api.<site>` (backend) and `https://cvx.<site>` (HTTP actions, `GET /ops/export`); the dashboard
  is bound to `127.0.0.1:6791` on the VPS (SSH tunnel only)
- Coolify dashboard: http://187.53.115.237:8000 (project "Asia Trip")
- Server: `ssh root@187.53.115.237`

The old app (`trip-site`, `game/server.js`) was retired after the cutover of 2026-11-16; its code is gone from the
repo (git history has it) and rolling back to it is no longer possible. `docs/migration/cutover.md` is the record of
the cutover.

## What lives where

| Data | Lives in | Changes by |
|---|---|---|
| Code, `places/`, `areas/`, `answers/`, `config/` | Git, baked into the `trip-web` image | A merge to `main`, which Coolify deploys |
| Swipes, duels, notes, route and the trip collections (legs, days, tasks, bag, budget, spend…) | Convex (`convex-data` volume) | The site, as the traveler uses it; `./atr trip set\|update\|delete` |
| Map tiles and rendered maps | `web-cache` volume (`/data/cache`) | The site |

`feedback/` and `trip/` in git are a historical snapshot (see their README). Curators read the live data with
`./atr feedback pull` and `./atr trip pull`, which write `.cache/feedback-live/` and `.cache/trip-live/`.

Production Convex commands go through `scripts/convex-prod.sh` (it prints the host and asks first); its `deploy` is
the manual path, for when the deploy job is off or a change has to land before the app. Backups: the
nightly `atr-backup.timer` on the VPS (`deploy/backup/`), checked by the `restore-test` and `backup-freshness`
workflows; restoring is `docs/migration/runbook-restore.md`.

## How an agent ships a change

1. Work on a branch; run `corepack pnpm verify` (format, lint, typecheck, tests, e2e; see `docs/migration/DEV.md`).
2. Open a pull request against `main`. CI runs `verify` and `e2e` (both skip content-only PRs). Never push to `main`.
3. A merge to `main` makes Coolify build and deploy `trip-web`; the running container serves until the new one is
   healthy. Within about a minute after that, `atr-convex-deploy.timer` on the VPS deploys the Convex functions
   (`apps/web/src/convex`) from that same image; nobody runs a command. For that minute the new app talks to the
   previous functions, so a breaking schema or API change still needs a person (ship it in steps, or
   `scripts/convex-prod.sh deploy` by hand). Details: the "Convex functions deploy job" section of
   [`deploy/coolify/README.md`](../deploy/coolify/README.md).
4. Check it: `curl -s https://trip.187.53.115.237.sslip.io/healthz` reports `{"ok":true,"sha":"<deployed commit>"}`;
   on the VPS, `/var/lib/atr-convex-deploy/deployed-sha` holds the same sha once the functions are deployed
   (`journalctl -u atr-convex-deploy.service` shows the deploy). `"sha":null` with a `shaError` means the container
   got no commit from Coolify (`GIT_SHA`, else `SOURCE_COMMIT`, both set at run time); the site itself still works.

Three different values say what is live:

| Value | Where | Changes when |
|---|---|---|
| Commit | `/healthz` | Every deploy |
| App version, `src-<hash>` | `/_app/version.json`, the service worker | The client's sources, static files, bundled packages, lockfile or patches change (`apps/web/scripts/build-version.ts`) |
| Content version | `content.version` in the app's data | The contents of a file in `places/`, `areas/`, `answers/` or `config/` change (`contentFingerprint` in `apps/web/src/lib/server/content.ts`) |

So a deploy that only adds a card leaves the app version, every hashed file and the service worker as they were: open
tabs do not reload and the worker does not reinstall. A change only in `platform/` moves neither version, because the
server runs the platform and the client never loads it: pages opened online show it at once, and an offline copy fetches
the pages that look different within an hour of use (DECISIONS.md, "Offline copy").

Answer cards (`answers/*.md`) ship with `./atr answers publish <file>`: it opens a pull request from a temporary
worktree, merges it and waits until `/healthz` reports the merge commit. The site URL it uses is in
`platform/lib/site.js`.

Pages need a sign-in, so `curl` only ever gets the login form. Agents read a page with `./atr site get <path>` (for example `./atr site get /place/yu-garden`): it signs in as the read-only guest, prints the status, title and text of the page, and signs out. App screens (`/today`, `/trip`, …) are drawn in the browser and answer 203: for them it only says that they open, except an answer card (`/places/answers/<id>`), which it reads from the content the app loads. A publish uses the same sign-in to open each new card's pages. The guest login comes from `ATR_GUEST_USERNAME` / `ATR_GUEST_PASSWORD` or the macOS keychain, stored once with `security add-generic-password -s atr-guest-login -a <guest username> -w` (it prompts for the password; add `-U` to replace it). Without it a publish still works and says the pages were not opened.

## Try the image locally

```bash
docker build -f apps/web/Dockerfile --build-arg GIT_SHA="$(git rev-parse HEAD)" -t trip-web .
```

`GIT_SHA` is the last thing in the Dockerfile and only feeds `/healthz`; the build itself never reads the commit.

The image needs a Convex backend and its env (`deploy/coolify/env/trip-web.env.template`); for local work use the dev
setup in `docs/migration/DEV.md` instead.
