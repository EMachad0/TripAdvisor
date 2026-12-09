// `./atr answers publish`: ship answer files to the hosted site without touching the working tree.
// validate → temp worktree from fresh origin/main → copy (or remove) only those files → commit → push a branch →
// PR with gh → merge (merge commit) → clean up → wait until /healthz reports the merge commit several times in a row.
// That, not Coolify's deploy status, is what proves the deploy landed (site.js has the site). Then the card's own pages
// are opened as the read-only guest (site-session.js) to see the card on them; without a guest login that step is
// skipped, and said so. During a rollout the old and new containers answer side by side for a while, so one /healthz
// reply with the new commit does not mean every page comes from it: both steps allow for that (DEPLOY_CONFIRMATIONS,
// PAGE_RETRIES).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { ROOT } from './paths.js';
import { parseAnswer, checkAnswers, resolveAbout, FILE_RE } from './answers.js';
import { loadPlaces, loadAreas } from './load.js';
import { SITE, answerLink, answerPageLink } from './site.js';
import { openSiteSession, answerPageProblem, SiteSessionError, GUEST_SETUP } from './site-session.js';

const MIN = 60e3;
/** /healthz replies in a row that must report the merge commit before the deploy counts as landed. */
export const DEPLOY_CONFIRMATIONS = 3;
/** Extra looks at a page that does not show the card yet, PAGE_RETRY_MS apart, before it is reported as a PROBLEM. */
export const PAGE_RETRIES = 3;
export const PAGE_RETRY_MS = 15e3;

export const COMMIT_TRAILER = 'Co-Authored-By: Claude <noreply@anthropic.com>';
export const PR_FOOTER = '🤖 Generated with [Claude Code](https://claude.com/claude-code)';

/** Run a command; never throws. → { code, stdout, stderr } */
export function sh(cmd, args, { cwd, input } = {}) {
  const r = spawnSync(cmd, args, { cwd, input, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 });
  if (r.error) return { code: 127, stdout: '', stderr: r.error.code === 'ENOENT' ? `${cmd}: command not found` : r.error.message };
  return { code: r.status ?? 1, stdout: (r.stdout || '').trim(), stderr: (r.stderr || '').trim() };
}

export class PublishError extends Error {}
const clip = (s, n) => (s.length > n ? s.slice(0, n - 1).trimEnd() + '…' : s);

/** The name an answer has in the repo (answers/<name>.md) from a path, a file name or an id. */
export const answerName = (ref) => { const b = path.basename(String(ref)); return b.endsWith('.md') ? b : `${b}.md`; };

/** Commit title, body and PR title for a set of changes [{ status: added|updated|removed, name, question }]. */
export function describeChanges(changes) {
  const n = (s) => changes.filter((c) => c.status === s).length;
  const title = changes.length === 1
    ? `${{ added: 'Add', updated: 'Update', removed: 'Remove' }[changes[0].status]} answer card: ${clip(changes[0].question || changes[0].name.replace(/\.md$/, ''), 60)}`
    : `Answer cards: ${[['added', 'add'], ['updated', 'update'], ['removed', 'remove']].filter(([s]) => n(s)).map(([s, w]) => `${w} ${n(s)}`).join(', ')}`;
  const lines = changes.map((c) => `- ${c.status}: answers/${c.name}${c.question ? ` (${clip(c.question, 80)})` : ''}`);
  return {
    title,
    commit: `${title}\n\n${lines.join('\n')}\n\nPublished with ./atr answers publish.\n\n${COMMIT_TRAILER}\n`,
    prBody: `Answer cards for the trip site, published with \`./atr answers publish\` (only files under \`answers/\`).\n\n${lines.join('\n')}\n\nMerging deploys them: they show on the place/area pages, on Places › Answers and on Today.\n\n${PR_FOOTER}\n`,
  };
}

/** Errors in the given answer files on their own and against a data root (places, areas, the other answers). */
function precheck(files, dataOpts) {
  const places = loadPlaces(dataOpts).filter((p) => p?.id), areas = loadAreas(dataOpts).filter((a) => a?.id);
  const errs = [], parsed = [];
  for (const f of files) {
    const a = parseAnswer(fs.readFileSync(f, 'utf8'), f);
    for (const e of a.errors) errs.push(`${path.basename(f)}: ${e}`);
    if (a.about) {
      const t = resolveAbout(a.about, { places, areas });
      if (!t || t.ambiguous) errs.push(`${path.basename(f)}: about "${a.about}" ${t?.ambiguous ? 'is ambiguous (write place:<id> or area:<id>)' : 'is not a place, area or country id, nor "trip"'}`);
      else a.target = t;
    }
    parsed.push(a);
  }
  return { errs, parsed };
}

/** owner/repo from a remote URL (git@github.com:o/r.git, https://github.com/o/r, a proxy URL ending in /o/r). */
export function repoSlug(url) {
  const m = String(url).trim().match(/[:/]([^/:]+)\/([^/]+?)(?:\.git)?\/?$/);
  if (!m) throw new PublishError(`cannot tell the GitHub repository from the remote URL ${url}`);
  return `${m[1]}/${m[2]}`;
}

function ghJson(r) {
  try { return JSON.parse(r.stdout); } catch { throw new PublishError(`gh api did not answer with JSON: ${String(r.stdout).slice(0, 200)}`); }
}

/**
 * Publish answer files. opts: { files, remove, merge = true, dryRun, root = ROOT, run = sh, log, fetchImpl, sleep,
 * remote = 'origin', base = SITE.branch, deployTimeoutMs, dataOpts, site = SITE, guestLogin } → result object.
 * `guestLogin`: { username, password } to open the published pages with (the CLI passes readGuestLogin()); null when
 * there is none (said in the log); left out, the pages are not opened at all.
 * Throws PublishError with a clear message when something is wrong (nothing half-done is left behind locally).
 */
export async function publishAnswers(opts = {}) {
  const site = opts.site || SITE;
  const { files = [], remove = [], merge = true, dryRun = false, root = ROOT, run = sh, log = console.log, remote = 'origin', base = site.branch } = opts;
  const fetchImpl = opts.fetchImpl || fetch;
  const sleep = opts.sleep || ((ms) => new Promise((r) => setTimeout(r, ms)));
  const dataOpts = opts.dataOpts || {};
  const git = (args, cwd = root) => run('git', ['-C', cwd, ...args]);
  const must = (r, what) => { if (r.code !== 0) throw new PublishError(`${what} failed: ${(r.stderr || r.stdout || `exit ${r.code}`).split('\n').slice(0, 4).join(' | ')}`); return r; };

  if (!files.length && !remove.length) throw new PublishError('nothing to publish: give answer files (answers/<date>-<slug>.md) and/or --remove <file>');
  const abs = files.map((f) => path.resolve(f));
  for (const f of abs) {
    if (!fs.existsSync(f) || !fs.statSync(f).isFile()) throw new PublishError(`${f} does not exist`);
    if (!FILE_RE.test(path.basename(f))) throw new PublishError(`${path.basename(f)}: answer files are named <asked>-<short-slug>.md, e.g. 2026-11-21-yu-garden-passport.md`);
  }
  const removeNames = remove.map(answerName);
  for (const n of removeNames) if (!FILE_RE.test(n)) throw new PublishError(`--remove ${n}: not an answer file name (<asked>-<short-slug>.md)`);
  const dup = [...abs.map((f) => path.basename(f)), ...removeNames].find((n, i, xs) => xs.indexOf(n) !== i);
  if (dup) throw new PublishError(`${dup} is given twice`);

  // 1. the files on their own, against this checkout's places and areas
  const pre = precheck(abs, { ...dataOpts, root });
  if (pre.errs.length) throw new PublishError(`invalid answer file${pre.errs.length === 1 ? '' : 's'}:\n  ${pre.errs.join('\n  ')}\nFix them and run ./atr answers --check.`);

  const slug = (abs[0] ? path.basename(abs[0]) : removeNames[0]).replace(/\.md$/, '');
  const branch = `answers/${slug}${abs.length + removeNames.length > 1 ? `-and-${abs.length + removeNames.length - 1}-more` : ''}-${Date.now().toString(36).slice(-5)}`;

  // gh must be there and logged in (checked in a dry run too, as a warning)
  // In a Claude Code cloud session gh has no login of its own: a proxy signs its REST calls, so only check it is there.
  const cloud = (opts.env || process.env).CLAUDE_CODE_REMOTE === 'true';
  const gh = run('gh', cloud ? ['--version'] : ['auth', 'status']);
  const ghProblem = gh.code === 127 ? 'the GitHub CLI (gh) is not installed' : gh.code !== 0 ? (cloud ? 'gh does not run' : 'gh is not logged in (run `gh auth login`)') : null;

  if (dryRun) {
    const onMain = (n) => git(['cat-file', '-e', `${remote}/${base}:answers/${n}`]).code === 0;
    const changes = [...pre.parsed.map((a) => ({ status: onMain(path.basename(a.file)) ? 'updated' : 'added', name: path.basename(a.file), question: a.question })), ...removeNames.map((n) => ({ status: onMain(n) ? 'removed' : 'missing', name: n }))];
    const d = describeChanges(changes.filter((c) => c.status !== 'missing'));
    const plan = [
      `dry run: nothing fetched, written or pushed. Compared with the local ${remote}/${base} (as of your last fetch).`,
      ...changes.map((c) => `  ${c.status.padEnd(8)} answers/${c.name}${c.status === 'missing' ? `  ← not on ${remote}/${base}: --remove would fail` : ''}`),
      `would: fetch ${remote}/${base}, make a temp worktree, branch ${branch}, commit "${d.title}", push, open a PR to ${base}${merge ? `, merge it (merge commit), wait until /healthz reports the merge commit` : ' and stop (--no-merge)'}.`,
      ...(ghProblem ? [`warning: ${ghProblem}; a real publish would stop there.`] : []),
      ...pre.parsed.map((a) => `card: ${answerLink(a.id, site)}`),
    ];
    for (const l of plan) log(l);
    return { ok: !changes.some((c) => c.status === 'missing'), dryRun: true, branch, changes, title: d.title, ghProblem };
  }
  if (ghProblem) throw new PublishError(`${ghProblem}. Nothing was changed.`);

  // 2. a temp worktree from fresh origin/main
  must(git(['fetch', '-q', remote, base]), `git fetch ${remote} ${base}`);
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'atr-answers-'));
  const result = { ok: false, branch, pr: null, merged: false, sha: null, links: [] };
  let worktree = false;
  try {
    must(git(['worktree', 'add', '-q', '-b', branch, tmp, `${remote}/${base}`]), 'git worktree add');
    worktree = true;
    fs.mkdirSync(path.join(tmp, 'answers'), { recursive: true });
    for (const f of abs) fs.copyFileSync(f, path.join(tmp, 'answers', path.basename(f)));
    for (const n of removeNames) {
      if (!fs.existsSync(path.join(tmp, 'answers', n))) throw new PublishError(`--remove ${n}: there is no answers/${n} on ${remote}/${base}`);
      must(git(['rm', '-q', '--', `answers/${n}`], tmp), `git rm answers/${n}`);
    }
    // 3. the whole set as it will be on main: ids exist there, slugs are unique
    const chk = checkAnswers({ ...dataOpts, root: tmp });
    if (chk.errors.length) throw new PublishError(`the answers would not be valid on ${base}:\n  ${chk.errors.map((e) => `${path.basename(e.file)}: ${e.message}`).join('\n  ')}${chk.errors.some((e) => /is not a place/.test(e.message)) ? `\n(an id that exists here but not on ${base} means its place or area is not merged yet)` : ''}`);
    must(git(['add', '-A', '--', 'answers'], tmp), 'git add');
    const st = must(git(['status', '--porcelain', '--', 'answers'], tmp), 'git status').stdout;
    if (!st) {
      log(`nothing to publish: ${remote}/${base} already has these exact files.`);
      for (const a of pre.parsed) result.links.push(answerLink(a.id, site));
      return Object.assign(result, { ok: true, unchanged: true });
    }
    const byName = new Map(pre.parsed.map((a) => [path.basename(a.file), a]));
    const changes = st.split('\n').map((l) => ({ code: l.slice(0, 2).trim(), name: path.basename(l.slice(3).trim()) })).map(({ code, name }) => ({ status: code.startsWith('D') ? 'removed' : code.startsWith('A') ? 'added' : 'updated', name, question: byName.get(name)?.question }));
    const d = describeChanges(changes);
    result.changes = changes;
    // 4. commit, push, PR
    must(run('git', ['-C', tmp, 'commit', '-q', '-F', '-'], { input: d.commit }), 'git commit');
    log(`committed: ${d.title}`);
    must(git(['push', '-q', '-u', remote, branch], tmp), `git push ${branch}`);
    // gh's REST API, not `gh pr` (GraphQL): Claude Code cloud sessions only let REST through, and it works the same on a laptop.
    const repo = opts.repo || repoSlug(must(git(['remote', 'get-url', remote], tmp), `git remote get-url ${remote}`).stdout);
    const created = ghJson(must(run('gh', ['api', '-X', 'POST', `repos/${repo}/pulls`, '-f', `base=${base}`, '-f', `head=${branch}`, '-f', `title=${d.title}`, '-f', `body=${d.prBody}`], { cwd: tmp }), 'creating the pull request (gh api)'));
    result.pr = created.html_url;
    result.prNumber = created.number;
    log(`pull request: ${result.pr}`);
    for (const a of pre.parsed) result.links.push(answerLink(a.id, site), ...(answerPageLink(a.target, a.id, site) ? [answerPageLink(a.target, a.id, site)] : []));
    if (!merge) {
      log('stopped before merging (--no-merge): merge the pull request to put the card live.');
      for (const l of result.links) log(`card (after the merge and deploy): ${l}`);
      return Object.assign(result, { ok: true });
    }
    // 5. merge (a merge commit), then drop the remote branch
    const merged = ghJson(must(run('gh', ['api', '-X', 'PUT', `repos/${repo}/pulls/${result.prNumber}/merge`, '-f', 'merge_method=merge'], { cwd: tmp }), `merging (gh api; the pull request stays open: ${result.pr})`));
    if (merged.merged !== true) throw new PublishError(`the pull request is not merged (${merged.message || 'no reason given'}): ${result.pr}`);
    result.merged = true;
    result.sha = merged.sha || null;
    log(`merged into ${base}${result.sha ? ` as ${result.sha.slice(0, 7)}` : ''}`);
    git(['push', '-q', remote, '--delete', branch], tmp);
  } finally {
    if (worktree) git(['worktree', 'remove', '--force', tmp]);
    else fs.rmSync(tmp, { recursive: true, force: true });
    git(['branch', '-q', '-D', branch]);
    git(['worktree', 'prune']);
  }

  // 6. wait until the site serves that merge commit
  const deployTimeoutMs = opts.deployTimeoutMs ?? 15 * MIN;
  const every = 10e3;
  const tries = result.sha ? Math.max(3, Math.ceil(deployTimeoutMs / every)) : 3;
  if (result.sha) log(`waiting until ${site.url}/healthz reports ${result.sha.slice(0, 7)}…`);
  const health = await healthz({ fetchImpl, sleep, tries, every, expectSha: result.sha, confirm: result.sha ? DEPLOY_CONFIRMATIONS : 1, site });
  result.health = health;
  const live = health.ok && health.shaMatched;
  if (live) log(`the site serves ${result.sha.slice(0, 7)} (/healthz ${health.status}): the card is live.`);
  else log(`deploy not confirmed: /healthz ${healthSummary(health, result.sha)}. Check again in a few minutes.`);
  result.live = live;
  // 7. open each published card's pages as the guest: the deploy landing does not prove the page shows the card
  let pagesOk = true;
  if (live && pre.parsed.length) {
    const checked = await checkPages({ answers: pre.parsed, site, fetchImpl, login: opts.guestLogin, sleep, retries: opts.pageRetries ?? PAGE_RETRIES, every: PAGE_RETRY_MS });
    result.pages = checked.pages;
    result.pagesSkipped = checked.skipped || null;
    if (opts.guestLogin === undefined) result.pagesSkipped = null;
    else if (checked.skipped) log(`pages not opened: ${checked.skipped}`);
    for (const p of checked.pages) {
      log(p.ok ? `opened as guest, the card is on it: ${p.url}` : `PROBLEM on ${p.url}: ${p.problem}${p.attempts > 1 ? ` (looked ${p.attempts} times)` : ''}`);
      if (p.ok && p.attempts > 1) log(`  (not on the first look: the old version of the site was probably still answering; it showed on look ${p.attempts})`);
    }
    pagesOk = checked.pages.every((p) => p.ok);
    if (!pagesOk) log('the card is merged and deployed but a page does not show it: look into it before telling anyone it is live.');
  }
  // Your copy of a published file is now also on main: a later `git pull` refuses to overwrite a local copy, so say how to drop it.
  result.tidy = [];
  for (const f of abs) {
    const rel = path.relative(root, f);
    if (rel.startsWith('..') || path.isAbsolute(rel)) continue;
    const tracked = git(['ls-files', '--error-unmatch', '--', rel]).code === 0;
    result.tidy.push(tracked ? `git restore -- ${rel}` : `rm ${rel}`);
  }
  if (result.tidy.length) log(`your local copy is on ${base} now; drop it so the next pull brings the merged one: ${result.tidy.join(' && ')}`);
  for (const l of result.links) log(`card: ${l}`);
  result.ok = pagesOk;
  return result;
}

/**
 * Open the Answers page of each answer, and its place or area page, as the guest. A page with a problem is opened
 * again up to `retries` more times, `every` ms apart (a rollout can still route some requests to the old container);
 * being sent back to the sign-in page is not retried.
 * → { pages: [{ id, url, ok, status, problem, attempts }], skipped: reason or undefined }
 */
export async function checkPages({ answers, site = SITE, fetchImpl = fetch, login, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), retries = 0, every = PAGE_RETRY_MS }) {
  if (!login) return { pages: [], skipped: `no guest login (${GUEST_SETUP})` };
  let session;
  try { session = await openSiteSession({ login, site, fetchImpl }); } catch (e) {
    if (e instanceof SiteSessionError) return { pages: [], skipped: e.message };
    throw e;
  }
  const pages = [];
  try {
    for (const a of answers) {
      const paths = [site.answerPath(a.id), ...(a.target && (a.target.kind === 'place' || a.target.kind === 'area') ? [`/${a.target.kind}/${encodeURIComponent(a.target.id)}`] : [])];
      for (const p of paths) {
        let page, problem, attempts = 0;
        for (;;) {
          attempts++;
          page = undefined;
          try { page = await session.get(p); problem = answerPageProblem(page, a.id); } catch (e) {
            if (!(e instanceof SiteSessionError)) throw e;
            problem = e.message;
          }
          if (!problem || page?.signedOut || attempts > retries) break;
          await sleep(every);
        }
        pages.push({ id: a.id, url: `${site.url}${p}`, ok: !problem, status: page?.status ?? null, problem: problem || null, attempts });
      }
    }
  } finally { await session.close(); }
  return { pages };
}

/** One phrase for the deploy-not-confirmed line. */
function healthSummary(h, sha) {
  if (h.error) return `did not answer (${h.error})`;
  if (!h.ok && !h.status) return 'did not answer';
  if (h.sha && sha && h.sha !== sha) return `still reports ${h.sha.slice(0, 7)}, not ${sha.slice(0, 7)}`;
  if (h.status === 200 && h.shaMissing) return 'answers 200 but reports no commit sha';
  return `answers ${h.status}`;
}

/**
 * GET <site>/healthz until it is up: HTTP 200 and, when `expectSha` is given, that sha in the body ({ok, sha}).
 * `confirm`: how many up replies in a row it takes (a reply that is not up starts the count again), so an old
 * container still answering mid-rollout is noticed. If the tries run out while the count is going, the sha was being
 * served and that counts as up.
 * → { ok, status, sha, shaMatched, shaMissing, confirmations } or { ok: false, error }
 */
export async function healthz({ fetchImpl = fetch, sleep, tries = 3, every = 10e3, expectSha = null, confirm = 1, site = SITE } = {}) {
  let last = {};
  let streak = 0;
  for (let i = 0; i < tries; i++) {
    try {
      const r = await fetchImpl(`${site.url}/healthz`, { signal: AbortSignal.timeout(10e3), headers: { accept: 'application/json' } });
      let sha = null;
      if (typeof r.json === 'function') {
        try { const body = await r.json(); if (body && typeof body.sha === 'string' && body.sha) sha = body.sha; } catch { /* not JSON: no sha */ }
      }
      const shaMatched = !!(expectSha && sha && sha === expectSha);
      const shaMissing = !sha;
      last = { ok: false, status: r.status, sha, shaMatched, shaMissing };
      const up = r.ok && (!expectSha || shaMatched);
      streak = up ? streak + 1 : 0;
      if (streak >= confirm) return { ...last, ok: true, confirmations: streak };
    } catch (e) { last = { ok: false, error: e.cause?.code || e.message }; streak = 0; }
    if (i < tries - 1) await sleep(every);
  }
  return streak ? { ...last, ok: true, confirmations: streak } : last;
}
