/**
 * WaveCenter's three account emails on the live Supabase project (WC-271).
 *
 * WC-257 merged new designs for the confirm-your-email, confirm-a-new-address
 * and reset-your-password emails, but the live project only ever had what was
 * pasted into its dashboard by hand, so members kept getting Supabase's plain
 * defaults (Dane saw one on 2026-11-27). This module reads the designs, their
 * subjects and the sender name from the repository and sends them to the live
 * project through Supabase's Management API, then reads them back field by
 * field. The relay runs it just before it merges a pull request that changes
 * one of them (scripts/pre_merge.mjs), and `npm run emails:push` /
 * `npm run emails:check` run it by hand.
 *
 * The Management API is Supabase's own control panel as an address:
 * `PATCH /v1/projects/<ref>/config/auth` changes the project's sign-in
 * settings and `GET` on the same address reads them. It needs a personal
 * access token (Doppler `SUPABASE_ACCESS_TOKEN`), which can change any project
 * on Dane's account, so it never appears in a line this module returns.
 * Field names checked against Supabase's published API description
 * (https://api.supabase.com/api/v1-json, `UpdateAuthConfigBody`, 2026-11-28).
 *
 * Only these seven fields are ever sent. SMTP host, password, rate limits and
 * every other sign-in setting stay as set by hand (docs/EMAIL_SETUP.md, step 4).
 */

import { spawnSync } from 'node:child_process';

/** The live Supabase project (docs/INFRASTRUCTURE.md). */
export const LIVE_PROJECT_REF = 'dewzjgnydxwwblfuvyhb';
export const API_BASE = 'https://api.supabase.com';
export const TOKEN_SECRET = 'SUPABASE_ACCESS_TOKEN';
export const CONFIG_PATH = 'supabase/config.toml';
export const TEMPLATES_DIR = 'supabase/templates';

/** The three emails, in the order every report lists them. */
export const EMAIL_KINDS = ['confirmation', 'email_change', 'recovery'];

/**
 * The step's own time limit. The migration step before it may take up to 5
 * minutes (STEP_BUDGET_MS in migrations.mjs) and the relay pass is stopped at
 * 480 seconds, so this one gets one minute: a push and a read-back normally
 * take a second or two.
 */
export const EMAIL_STEP_BUDGET_MS = 60 * 1000;

/**
 * The values of a small TOML file, as { "<section>": { key: value } }, for
 * the shapes config.toml uses: `[a.b.c]` headers and `key = "string"` lines.
 * Anything else (numbers, arrays, comments) is skipped, never guessed at.
 */
export function tomlStrings(text) {
  const out = {};
  let section = '';
  for (const raw of String(text || '').split('\n')) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const header = line.match(/^\[([A-Za-z0-9_.-]+)\]$/);
    if (header) { section = header[1]; continue; }
    const kv = line.match(/^([A-Za-z0-9_-]+)\s*=\s*"((?:[^"\\]|\\.)*)"\s*(?:#.*)?$/);
    if (!kv) continue;
    let value;
    try { value = JSON.parse(`"${kv[2]}"`); } catch { continue; }
    (out[section] ||= {})[kv[1]] = value;
  }
  return out;
}

/**
 * What config.toml says about the emails: each kind's subject and design file,
 * and the sender name. The sender lives under [local_smtp] because that is the
 * one place config.toml names it (the local mail viewer shows the same sender
 * as the live project, WC-257). Returns { ok: true, subjects, paths, senderName }
 * or { ok: false, error } naming what is missing.
 */
export function emailSettings(tomlText) {
  const t = tomlStrings(tomlText);
  const subjects = {};
  const paths = {};
  for (const kind of EMAIL_KINDS) {
    const block = t[`auth.email.template.${kind}`] || {};
    if (!block.subject) return { ok: false, error: `${CONFIG_PATH} has no subject for [auth.email.template.${kind}].` };
    if (!block.content_path) return { ok: false, error: `${CONFIG_PATH} has no content_path for [auth.email.template.${kind}].` };
    const path = block.content_path.replace(/^\.\//, '');
    if (!path.startsWith(`${TEMPLATES_DIR}/`) || path.includes('..')) {
      return { ok: false, error: `${CONFIG_PATH} points [auth.email.template.${kind}] at ${block.content_path}, outside ${TEMPLATES_DIR}/.` };
    }
    subjects[kind] = block.subject;
    paths[kind] = path;
  }
  const senderName = t.local_smtp?.sender_name;
  if (!senderName) return { ok: false, error: `${CONFIG_PATH} has no sender_name under [local_smtp].` };
  return { ok: true, subjects, paths, senderName };
}

/**
 * The Management API body: three subjects, three designs, the sender name.
 * `read(path)` returns a file's text (from the working copy or from a commit),
 * or throws. Returns { ok: true, body } or { ok: false, error }.
 */
export function buildAuthBody({ read }) {
  let toml;
  try { toml = read(CONFIG_PATH); } catch (e) { return { ok: false, error: `could not read ${CONFIG_PATH}: ${e.message}` }; }
  const s = emailSettings(toml);
  if (!s.ok) return s;
  const body = {};
  for (const kind of EMAIL_KINDS) {
    let html;
    try { html = read(s.paths[kind]); } catch (e) { return { ok: false, error: `could not read ${s.paths[kind]}: ${e.message}` }; }
    if (!String(html).trim()) return { ok: false, error: `${s.paths[kind]} is empty.` };
    body[`mailer_subjects_${kind}`] = s.subjects[kind];
    body[`mailer_templates_${kind}_content`] = html;
  }
  body.smtp_sender_name = s.senderName;
  return { ok: true, body };
}

/** Plain names for the report lines. */
export function fieldLabel(field) {
  const m = field.match(/^mailer_(subjects|templates)_(.+?)(?:_content)?$/);
  if (m) return `${m[2]} ${m[1] === 'subjects' ? 'subject' : 'design'}`;
  return field === 'smtp_sender_name' ? 'sender name' : field;
}

/**
 * Field by field: does the live project hold what the repository says?
 * Returns one { field, label, matches } per field of `want`, in its order.
 */
export function compareFields(want, live) {
  return Object.keys(want).map((field) => ({
    field,
    label: fieldLabel(field),
    matches: live != null && typeof live === 'object' && live[field] === want[field],
  }));
}

/** One line per field, for the screen and the merge note. */
export function fieldLines(rows) {
  return rows.map((r) => `  ${r.label} (${r.field}): ${r.matches ? 'matches' : 'DIFFERS'}`);
}

/** Never let the token into a line: drop it, and anything shaped like one. */
export function scrubToken(text, token) {
  let s = String(text ?? '');
  if (token) s = s.split(token).join('<token>');
  return s.replace(/sbp_[A-Za-z0-9]+/g, '<token>');
}

/** The readable part of an error answer, at most 200 characters. */
function apiMessage(text) {
  try {
    const v = JSON.parse(text);
    if (v && typeof v === 'object') return String(v.message || v.error || v.msg || JSON.stringify(v)).slice(0, 200);
  } catch { /* not JSON */ }
  return String(text || '').trim().slice(0, 200);
}

/** One call to the Management API. Never throws; never returns the token. */
async function call({ method, token, body, fetch, projectRef, signal }) {
  const url = `${API_BASE}/v1/projects/${projectRef}/config/auth`;
  let res;
  try {
    res = await fetch(url, {
      method,
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', Accept: 'application/json' },
      ...(body ? { body: JSON.stringify(body) } : {}),
      ...(signal ? { signal } : {}),
    });
  } catch (e) {
    const why = e?.name === 'TimeoutError' || e?.name === 'AbortError' ? 'it took longer than the step allows' : (e?.message || 'unknown error');
    return { ok: false, error: scrubToken(`${method} ${url} could not reach Supabase: ${why}`, token) };
  }
  let text = '';
  try { text = await res.text(); } catch { /* an unreadable body is handled below */ }
  if (!res.ok) {
    const hint = res.status === 401 || res.status === 403 ? ` (the ${TOKEN_SECRET} in Doppler was refused: it may be expired or lack access to this project)` : '';
    return { ok: false, error: scrubToken(`${method} ${url} answered HTTP ${res.status}${hint}: ${apiMessage(text) || 'no message'}`, token) };
  }
  try {
    return { ok: true, json: JSON.parse(text) };
  } catch {
    return { ok: false, error: `${method} ${url} answered HTTP ${res.status} but not with JSON, so it could not be read.` };
  }
}

/**
 * Read the live project's settings and compare them with `body`.
 * Returns { ok: true, rows, allMatch } or { ok: false, error }.
 */
export async function checkLive({ token, body, fetch = globalThis.fetch, projectRef = LIVE_PROJECT_REF, signal }) {
  if (!token) return { ok: false, error: `${TOKEN_SECRET} is not set in Doppler (project wavecenter, config dev), so the live project cannot be read.` };
  const got = await call({ method: 'GET', token, fetch, projectRef, signal });
  if (!got.ok) return got;
  const rows = compareFields(body, got.json);
  return { ok: true, rows, allMatch: rows.every((r) => r.matches) };
}

/**
 * Send `body` to the live project, then read it back. A write the API
 * refuses, or a read-back that differs in any field, is a failure naming the
 * status or the field, never a success (CLAUDE.md rule 6).
 * Returns { ok: true, rows } or { ok: false, error, rows? }.
 */
export async function pushLive({ token, body, fetch = globalThis.fetch, projectRef = LIVE_PROJECT_REF, signal }) {
  if (!token) return { ok: false, error: `${TOKEN_SECRET} is not set in Doppler (project wavecenter, config dev), so the live project cannot be changed.` };
  const sent = await call({ method: 'PATCH', token, body, fetch, projectRef, signal });
  if (!sent.ok) return { ok: false, error: `the push was refused: ${sent.error}` };
  const back = await checkLive({ token, body, fetch, projectRef, signal });
  if (!back.ok) return { ok: false, error: `Supabase accepted the push, but it could not be read back: ${back.error}` };
  if (!back.allMatch) {
    const off = back.rows.filter((r) => !r.matches).map((r) => `${r.label} (${r.field})`);
    return { ok: false, rows: back.rows, error: `Supabase accepted the push, but reading it back, these do not match the repository: ${off.join(', ')}.` };
  }
  return { ok: true, rows: back.rows };
}

/** True when any changed path is an email design or config.toml. */
export function touchesEmails(paths) {
  return (paths || []).some((p) => p === CONFIG_PATH || String(p).startsWith(`${TEMPLATES_DIR}/`));
}

/**
 * The relay's pre-merge email step, in two halves so nothing reaches live
 * before every check that can fail has passed (WC-271 review):
 *
 *   prepareEmailStep  read-only: fetch, diff, token present, emails readable.
 *   pushEmailStep     the one write: send to the live project, read it back.
 *
 * scripts/pre_merge.mjs runs prepare, then the database step, then push, so a
 * PR whose emails cannot go out (no token, a missing design) never leaves its
 * migrations on live with the PR unmerged.
 *
 * The emails are read from what `main` will hold AFTER the merge: git's own
 * three-way merge of the base branch and LOOP_HEAD_SHA (`git merge-tree
 * --write-tree`), never the PR's commit alone. A branch that left `main`
 * before another email PR merged would otherwise push its own stale copy of
 * the designs it did not touch, and the read-back would "match" while live
 * went backwards. An email file the two sides both changed and git cannot
 * merge stops the merge (GitHub would refuse it too).
 */

/**
 * Read-only half. Returns either a finished result, { code, lines } (a stop,
 * or "no email change"), or { push: { token, body, name, files, tree } } for
 * pushEmailStep. Never throws, never puts the token in a line.
 */
export function prepareEmailStep({ env = process.env, repoDir, run = spawnSync, budgetMs = EMAIL_STEP_BUDGET_MS } = {}) {
  const sha = String(env.LOOP_HEAD_SHA || '').trim();
  const base = String(env.LOOP_BASE_BRANCH || '').trim();
  const pr = String(env.LOOP_PR_NUMBER || '').trim();
  const token = String(env[TOKEN_SECRET] || '').trim();
  const name = pr ? `PR #${pr}` : 'This PR';
  const stop = stopper(name, token);
  if (!/^[0-9a-f]{40}$/.test(sha)) return stop(`the relay did not give the commit about to merge (LOOP_HEAD_SHA is "${sha.slice(0, 60)}").`);
  if (!/^[A-Za-z0-9._/][A-Za-z0-9._/-]*$/.test(base) || base.includes('..')) return stop(`the relay did not give a usable branch to merge into (LOOP_BASE_BRANCH is "${base.slice(0, 60)}").`);

  const deadline = Date.now() + budgetMs;
  const left = () => Math.max(1, deadline - Date.now());
  const git = (args) => {
    const r = run('git', ['-C', repoDir, ...args], { encoding: 'utf8', cwd: repoDir, timeout: left(), maxBuffer: 16 * 1024 * 1024 });
    return { ok: r.status === 0, status: r.status, stdout: String(r.stdout || ''), err: String(r.stderr || r.error?.message || '').trim().split('\n').slice(-2).join(' ').slice(0, 300) };
  };
  const baseRef = `refs/remotes/origin/${base}`;
  const fetched = git(['fetch', '--quiet', 'origin', `+refs/heads/${base}:${baseRef}`, sha]);
  if (!fetched.ok) return stop(`could not fetch ${base} and commit ${sha.slice(0, 12)} from GitHub: ${fetched.err || 'no message'}`);
  const changed = git(['diff', '--name-only', `${baseRef}...${sha}`, '--', TEMPLATES_DIR, CONFIG_PATH]);
  if (!changed.ok) return stop(`could not tell which email files ${name} changes: ${changed.err || 'no message'}`);
  const files = changed.stdout.split('\n').map((l) => l.trim()).filter(Boolean);
  if (!touchesEmails(files)) return { code: 0, lines: ['Account emails: this PR has no email change.'] };

  if (!token) return stop(`${name} changes ${files.join(', ')}, but ${TOKEN_SECRET} is not set in Doppler (project wavecenter, config dev), so the new emails cannot be sent to the live Supabase project. Add it in the Doppler dashboard (a Supabase personal access token, supabase.com/dashboard/account/tokens).`);

  // What main will hold after the merge. Exit 1 is a conflict, with the clashing files listed after
  // the tree on the first line.
  const merged = git(['merge-tree', '--write-tree', '--name-only', '--no-messages', baseRef, sha]);
  const tree = merged.stdout.split('\n')[0].trim();
  if (merged.status === 1) {
    // Only a clash in an email file matters here: the rest of the tree is git's clean merge.
    const clash = merged.stdout.split('\n').slice(1).map((l) => l.trim()).filter(Boolean).filter((p) => touchesEmails([p]));
    if (clash.length || !merged.stdout.split('\n').slice(1).some((l) => l.trim())) {
      return stop(`${name} and ${base} both changed ${clash.join(', ') || 'a file git does not name'}, and git cannot merge them, so the emails main would hold cannot be known. Merge ${base} into the branch first.`);
    }
  }
  if ((merged.status !== 0 && merged.status !== 1) || !/^[0-9a-f]{40}$/.test(tree)) return stop(`could not work out what ${base} will hold after merging ${name}: ${merged.err || 'no message'}`);

  const built = buildAuthBody({
    read: (path) => {
      const r = git(['show', `${tree}:${path}`]);
      if (!r.ok) throw new Error(r.err || `not in ${base} after the merge`);
      return r.stdout;
    },
  });
  if (!built.ok) return stop(`${name} changes ${files.join(', ')}, and the emails ${base} would hold after the merge could not be read: ${built.error}`);
  return { push: { token, body: built.body, name, files, tree } };
}

function stopper(name, token) {
  return (why) => ({
    code: 1,
    lines: [
      scrubToken(`Account emails: ${why}`, token),
      `${name} was NOT merged. The relay tries again on its next pass and merges once this step passes.`,
    ],
  });
}

/**
 * The write half: send what prepareEmailStep built, read it back.
 * Returns { code, lines }. Never throws, never puts the token in a line.
 */
export async function pushEmailStep({ token, body, name, files }, { fetch = globalThis.fetch, budgetMs = EMAIL_STEP_BUDGET_MS } = {}) {
  const pushed = await pushLive({ token, body, fetch, signal: AbortSignal.timeout(budgetMs) });
  if (!pushed.ok) {
    return {
      code: 1,
      lines: [
        scrubToken(`Account emails: ${name} changes ${files.join(', ')}, and sending the emails to the live Supabase project failed: ${pushed.error}`, token),
        ...(pushed.rows ? fieldLines(pushed.rows) : []),
        `${name} was NOT merged. The relay tries again on its next pass; \`npm run emails:check\` shows what the live project holds now.`,
      ],
    };
  }
  return {
    code: 0,
    lines: [`Account emails: sent the three subjects, the three designs and the sender name that main will hold after merging ${name} to the live Supabase project, and read every one back.`],
  };
}

/** Both halves in a row (for a caller with no step between them). */
export async function emailPreMergeStep({ env = process.env, repoDir, run = spawnSync, fetch = globalThis.fetch, budgetMs = EMAIL_STEP_BUDGET_MS } = {}) {
  const prepared = prepareEmailStep({ env, repoDir, run, budgetMs });
  if (!prepared.push) return prepared;
  return pushEmailStep(prepared.push, { fetch, budgetMs });
}
