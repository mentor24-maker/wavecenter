#!/usr/bin/env node
/**
 * The AI sets the points of Dane's own tasks (WC-266). A one-off, safe to
 * run again, on the Mac Mini (it rates through Claude Code signed in with
 * Dane's plan, like the AI rating lane):
 *
 *   npm run ai-rating:backfill -- --dry-run   say what it would do; rate nothing, write nothing
 *   npm run ai-rating:backfill                do it
 *
 * Dane, 2026-11-28: "Apply the task scoring algorithm to all of my tasks and
 * set my points accordingly. ... I'll leave it to AI to set the value of my
 * tasks algorithmically." His answer "A": AI only, his own owner's score
 * left out. So:
 *
 *   1. The AI rates every one of his tasks that needs it, done ones
 *      included, in batches of 10 (core/aiTaskRater.ts `rateTasks` with
 *      `includeDone` and `ownerId`): both models, every reason kept, the
 *      server's formula. The ratings carry the tool `ai-rating-backfill`.
 *   2. One call to ai_rating_backfill_points (service key only,
 *      20261128180000_ai_rating_backfill.sql) with the ids of his tasks whose
 *      newest rating is up to date (it matches the task as it stands and
 *      today's instructions). On each, it clears his owner's score and sets
 *      the points to the AI score, averaged with other members' votes
 *      (core/aiRatingBackfill.ts), done tasks included. Nothing is scored
 *      and no date moves.
 *   3. A plain report: tasks rated, tasks whose points changed (each with
 *      its points before and after, and the owner's score it had), and his
 *      finished-task total before and after (the number Game > My Points
 *      shows), plus the all-task total, read back from the database.
 *
 * A task whose rating fails, or that the --max-batches limit did not reach,
 * keeps its points and owner's score, even if it has an older rating from
 * before; running the script again rates and sets it then. A second run with nothing left does nothing
 * and says so. Other members' tasks are never touched.
 *
 * Exit 0 = done (the report says if any task still needs a rating), 1 =
 * something failed (the report says what), 2 = bad option.
 */
import { RATING_ANSWER_SCHEMA, RATING_RUN_MAX_TASKS, rateTasks } from '../core/aiTaskRater.ts';
import { AI_RATING_BACKFILL_TOOL, backfillPlan, backfillSummary } from '../core/aiRatingBackfill.ts';
import { claudeCodeRater, claudeSignIn, refuseApiKey } from './lib/claudeCodeRater.mjs';
import { readRatingInputs, restAiTaskRatingStore } from './lib/aiRatingRest.mjs';

// Dane's member account, the earliest one (20261029120000_member_roles.sql makes it the first admin).
const DANE_ID = '3cb23781-b16b-4fae-93e0-85e51915641c';

function options(args) {
  const out = { dryRun: false, maxBatches: 30, owner: DANE_ID };
  for (let i = 0; i < args.length; i += 1) {
    const a = args[i];
    if (a === '--dry-run') out.dryRun = true;
    else if (a === '--max-batches') out.maxBatches = Number(args[(i += 1)]);
    // Only for a walk on the private test database, which has no account of Dane's.
    else if (a === '--owner') out.owner = String(args[(i += 1)] ?? '');
    else throw new Error(`unknown option ${a}; the options are --dry-run, --max-batches <n> and --owner <member id>.`);
  }
  if (!Number.isInteger(out.maxBatches) || out.maxBatches < 1 || out.maxBatches > 100) throw new Error('--max-batches must be a whole number from 1 to 100.');
  if (!/^[0-9a-f-]{36}$/i.test(out.owner)) throw new Error('--owner must be a member id.');
  return out;
}

let opts;
try {
  opts = options(process.argv.slice(2));
} catch (err) {
  console.error(`ai-rating:backfill: ${err.message}`);
  process.exit(2);
}

const url = process.env.SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) {
  console.error('ai-rating:backfill: SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are not set; run it as `npm run ai-rating:backfill` so Doppler supplies them.');
  process.exit(1);
}
const db = { url, key };

async function read(path) {
  const res = await fetch(`${url}/rest/v1/${path}`, { headers: { apikey: key, Authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(20_000) })
    .catch((err) => { throw new Error(`could not reach the database (${path.split('?')[0]}): ${err.message}`); });
  const text = await res.text();
  if (!res.ok) throw new Error(`the database refused ${path.split('?')[0]}: HTTP ${res.status} ${text.slice(0, 300)}`);
  return JSON.parse(text);
}

/**
 * The owner's tasks, the newest AI score of each one whose newest rating is
 * up to date (`upToDate`, task ids; a task outside it counts as unrated), and
 * every vote on them. Ratings and votes are read for the owner's tasks only,
 * a few at a time, so the database's 1000-row cap never cuts the read short.
 */
async function scoreInputs(owner, upToDate) {
  const tasks = await read(`tasks?owner_id=eq.${owner}&select=id,title,status,owner_id,points,owner_points&limit=1000`);
  if (tasks.length >= 1000) throw new Error('the owner has 1000 tasks or more, past what one read returns; nothing was set.');
  const ratings = [];
  const votes = [];
  for (let i = 0; i < tasks.length; i += 50) {
    const ids = tasks.slice(i, i + 50).map((t) => t.id).join(',');
    const [r, v] = await Promise.all([
      read(`ai_task_ratings?task_id=in.(${ids})&select=task_id,ai_score&order=created_at.desc,seq.desc`),
      read(`task_votes?task_id=in.(${ids})&select=task_id,member_id,points`),
    ]);
    ratings.push(...r);
    votes.push(...v);
  }
  const aiScores = new Map();
  for (const r of ratings) if (upToDate.has(r.task_id) && !aiScores.has(r.task_id)) aiScores.set(r.task_id, r.ai_score);
  const byTask = new Map();
  for (const v of votes) byTask.set(v.task_id, [...(byTask.get(v.task_id) ?? []), { memberId: v.member_id, points: v.points }]);
  return {
    tasks: tasks.map((t) => ({ id: t.id, title: t.title, status: t.status, ownerId: t.owner_id, points: t.points, ownerPoints: t.owner_points })),
    aiScores,
    votes: byTask,
  };
}

const ownerLabel = opts.owner === DANE_ID ? "Dane's" : `member ${opts.owner}'s`;

/** The ids of the owner's tasks whose newest AI rating is up to date, read fresh. */
async function upToDateIds() {
  const inputs = await readRatingInputs(db);
  const count = await rateTasks({
    ...inputs, store: restAiTaskRatingStore(db), rater: { rate: async () => { throw new Error('this read rates nothing'); } },
    tool: AI_RATING_BACKFILL_TOOL, includeDone: true, ownerId: opts.owner, limit: 0,
  });
  return { ids: new Set(count.upToDateIds), remaining: count.remaining, upToDate: count.upToDate };
}
const ownerShown = (p) => (p === null ? 'not set' : String(p));

async function main() {
  const start = await scoreInputs(opts.owner, new Set());
  const startPlan = backfillPlan(start.tasks, opts.owner, new Map(), new Map());
  console.log(`ai-rating:backfill: ${opts.dryRun ? 'DRY RUN, nothing is rated or written. ' : ''}Database: ${new URL(url).host}. Owner ${opts.owner}: ${start.tasks.length} task(s); ${startPlan.finishedBefore} points on finished tasks, ${startPlan.totalBefore} on all.`);

  // 1. Rate every task of the owner's that needs it, done ones included.
  let rated = 0;
  const failed = new Map();
  let remaining = 0;
  if (opts.dryRun) {
    const count = await upToDateIds();
    remaining = count.remaining;
    console.log(`ai-rating:backfill: would have the AI rate ${remaining} task(s) (${count.upToDate} already up to date), in batches of ${RATING_RUN_MAX_TASKS}.`);
  } else {
    refuseApiKey(process.env);
    const signedInWith = await claudeSignIn({ claudeBin: process.env.CLAUDE_BIN || 'claude' });
    console.log(`ai-rating:backfill: Claude sign-in: ${signedInWith}.`);
    const rater = claudeCodeRater({ claudeBin: process.env.CLAUDE_BIN || 'claude', schema: RATING_ANSWER_SCHEMA });
    for (let batch = 1; batch <= opts.maxBatches; batch += 1) {
      const inputs = await readRatingInputs(db);
      // A task that failed this run is not asked again until the next run;
      // it stays in the task list, so its sub-tasks still see its title.
      const result = await rateTasks({
        ...inputs, skip: new Set(failed.keys()),
        store: restAiTaskRatingStore(db), rater, tool: AI_RATING_BACKFILL_TOOL, includeDone: true, ownerId: opts.owner,
      });
      rated += result.rated.length;
      remaining = result.remaining;
      for (const t of result.rated) console.log(`  rated  ${t.taskId}  AI score ${t.aiScore}${t.disagreeOn.length ? `  (models disagree on ${t.disagreeOn.join(', ')})` : ''}  ${t.title}`);
      for (const f of result.failed) {
        failed.set(f.taskId, f);
        console.log(`  FAILED ${f.taskId}  ${f.title}: ${f.reason}`);
      }
      console.log(`ai-rating:backfill: batch ${batch}: rated ${result.rated.length}, could not rate ${result.failed.length}, still to rate ${result.remaining}.`);
      if (result.remaining === 0 || result.rated.length + result.failed.length === 0) break;
    }
  }

  // 2. Set the points of every task of the owner's whose newest rating is
  // up to date. One that failed or was not reached keeps what it has.
  const current = await upToDateIds();
  const now = await scoreInputs(opts.owner, current.ids);
  const plan = backfillPlan(now.tasks, opts.owner, now.aiScores, now.votes);
  let changes = plan.changes;
  let totalAfter = plan.totalAfter;
  let finishedAfter = plan.finishedAfter;
  if (!opts.dryRun) {
    const res = await fetch(`${url}/rest/v1/rpc/ai_rating_backfill_points`, {
      method: 'POST',
      headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ p_owner: opts.owner, p_task_ids: [...current.ids] }),
      signal: AbortSignal.timeout(60_000),
    }).catch((err) => { throw new Error(`could not reach the database to set the points: ${err.message}. No points were set.`); });
    const text = await res.text();
    if (!res.ok) throw new Error(`the database refused to set the points: HTTP ${res.status} ${text.slice(0, 300)}. No points were set.`);
    const rows = JSON.parse(text);
    changes = rows.map((r) => ({ taskId: r.task_id, title: r.title, status: r.status, before: r.before_points, after: r.after_points, ownerPointsBefore: r.owner_points_before }));
    // Read back: the total is what the database now holds, not what was asked for.
    const after = await scoreInputs(opts.owner, current.ids);
    const afterPlan = backfillPlan(after.tasks, opts.owner, after.aiScores, after.votes);
    totalAfter = afterPlan.totalBefore;
    finishedAfter = afterPlan.finishedBefore;
    const stillOff = afterPlan.changes;
    if (stillOff.length) {
      for (const c of stillOff) console.error(`  NOT SET ${c.taskId}  holds ${c.before}, the rule gives ${c.after}  ${c.title}`);
      throw new Error(`${stillOff.length} task(s) do not hold the points the rule gives them after the save; see the lines above.`);
    }
  }

  // 3. The report.
  for (const c of changes) {
    console.log(`  ${opts.dryRun ? 'would set' : 'set'}  ${c.taskId}  ${c.status}  ${c.before} -> ${c.after} points (owner's score was ${ownerShown(c.ownerPointsBefore)})  ${c.title}`);
  }
  console.log(`ai-rating:backfill: ${plan.alreadySet} task(s) already set; ${plan.unrated} task(s) with no up-to-date AI rating, left as they are.`);
  if (failed.size) console.log(`ai-rating:backfill: ${failed.size} task(s) could not be rated this run; run it again to rate them.`);
  if (!opts.dryRun && remaining > 0) console.log(`ai-rating:backfill: ${remaining} task(s) still need a rating (the --max-batches limit); run it again.`);
  console.log(`ai-rating:backfill: ${backfillSummary({
    rated, changed: changes.length, owner: ownerLabel,
    finishedBefore: startPlan.finishedBefore, finishedAfter, totalBefore: startPlan.totalBefore, totalAfter,
  }, opts.dryRun)}`);
  if (opts.dryRun && remaining > 0) console.log('ai-rating:backfill: (the dry run\'s new total counts only tasks the AI has rated already.)');
}

main().catch((err) => {
  console.error(`ai-rating:backfill FAILED: ${err.message}`);
  process.exit(1);
});
