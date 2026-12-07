import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { MemoryAiTaskRatingStore } from './memoryAiTaskRatingStore.ts';
import {
  AI_SCORE_EXAMPLES,
  AI_SCORE_MAX,
  TASK_POINTS_SCALE,
  AI_SCORE_MIN,
  FINGERPRINT_MAX,
  INSTRUCTION_VERSION_MAX,
  MODEL_MAX,
  RATING_TOOL_MAX,
  TASK_FACTOR_KEYS,
  TASK_FACTOR_MAX,
  TASK_FACTOR_MIN,
  TASK_FACTOR_TESTS,
  TASK_REASON_MAX,
  aiScore,
  aiScoreWorking,
  averageFactors,
  checkAiTaskRating,
  checkTaskFactorReasons,
  checkTaskFactors,
  currentAiTaskRating,
  modelsDisagreeOn,
  recordAiTaskRating,
  type AiTaskRatingInput,
  type TaskFactors,
} from './taskFactors.ts';

const TOOL = 'ai-rating';
const typical: TaskFactors = { scope: 3, difficulty: 3, relevance: 3, demand: 3 };
const reasons = {
  scope: 'A new feature on one screen.',
  difficulty: 'Needs real thought.',
  relevance: 'Adds something members use.',
  demand: 'Members would notice it soon.',
};
const opus = { model: 'claude-opus-5-5', factors: typical, reasons };
const sonnet = { model: 'claude-sonnet-5-5', factors: { scope: 3, difficulty: 2, relevance: 4, demand: 3 }, reasons };
const input = (over: Partial<AiTaskRatingInput> = {}): AiTaskRatingInput => ({
  taskId: 'task-1', models: [opus, sonnet], instructionVersion: 'v1', fingerprint: 'sha256:abc123', tool: TOOL, ...over,
});

test('the four factors are scope, difficulty, relevance and demand, each with a test for every level 1 to 5', () => {
  assert.deepEqual(TASK_FACTOR_KEYS, ['scope', 'difficulty', 'relevance', 'demand']);
  assert.equal(TASK_FACTOR_MIN, 1);
  assert.equal(TASK_FACTOR_MAX, 5);
  assert.deepEqual(TASK_FACTOR_KEYS.map((k) => TASK_FACTOR_TESTS[k].letter), ['S', 'D', 'R', 'M']);
  for (const k of TASK_FACTOR_KEYS) {
    const t = TASK_FACTOR_TESTS[k];
    assert.equal(t.levels.length, 5, `${k} has a test for each of the five levels`);
    for (const level of t.levels) assert.ok(level.trim().length > 0, `${k} has no blank level`);
    assert.ok(t.name && t.measures);
  }
});

test('the level tests are the design document’s, word for word', () => {
  const doc = readFileSync(new URL('../docs/GLOBULAR_SCORING_ALGORITHM.md', import.meta.url), 'utf8');
  for (const k of TASK_FACTOR_KEYS) {
    const t = TASK_FACTOR_TESTS[k];
    t.levels.forEach((level, i) => assert.ok(doc.includes(`| ${i + 1} | ${level} |`), `${t.name} ${i + 1}: "${level}" is in the design`));
  }
});

test('every whole number from 1 to 5 is accepted on every factor', () => {
  for (const k of TASK_FACTOR_KEYS) {
    for (let level = 1; level <= 5; level += 1) {
      assert.equal(checkTaskFactors({ ...typical, [k]: level })[k], level);
    }
  }
  assert.deepEqual(checkTaskFactors({ scope: '2', difficulty: ' 3 ', relevance: 4, demand: 5 }), { scope: 2, difficulty: 3, relevance: 4, demand: 5 });
});

test('a rating outside the scale, or not a whole number, is refused in plain words', () => {
  for (const bad of [0, 6, -1, 2.5, 'three', true]) {
    assert.throws(() => checkTaskFactors({ ...typical, difficulty: bad }), /Difficulty must be a whole number from 1 to 5\. Nothing was saved\./, String(bad));
  }
});

test('a missing factor is refused, naming it', () => {
  assert.throws(() => checkTaskFactors({ scope: 1, difficulty: 2, relevance: 3 }), /demand is missing/);
  assert.throws(() => checkTaskFactors({ scope: 1, difficulty: '', relevance: 3 }), /difficulty and demand are missing/);
  assert.throws(() => checkTaskFactors(null), /none was given/);
});

test('every rating needs its reason: blank, missing or too long is refused, and each is trimmed', () => {
  assert.deepEqual(checkTaskFactorReasons({ ...reasons, scope: '  A new feature on one screen.  ' }), reasons);
  assert.throws(() => checkTaskFactorReasons({ ...reasons, relevance: '   ' }), /Relevance needs a reason/);
  assert.throws(() => checkTaskFactorReasons({ scope: 'x', difficulty: 'x', relevance: 'x' }), /Demand needs a reason/);
  assert.throws(() => checkTaskFactorReasons({ ...reasons, demand: 'x'.repeat(TASK_REASON_MAX + 1) }), /the most is 300/);
  assert.equal(checkTaskFactorReasons({ ...reasons, demand: 'x'.repeat(TASK_REASON_MAX) }).demand.length, TASK_REASON_MAX);
  assert.throws(() => checkTaskFactorReasons(undefined), /none was given/);
});

test('the formula is S × D × (R + M) × 4, a half rounding up, never less than 1', () => {
  assert.equal(TASK_POINTS_SCALE, 20);
  assert.equal(aiScore({ scope: 1, difficulty: 1, relevance: 1, demand: 1 }), 8);
  assert.equal(aiScore(typical), 216);
  assert.equal(aiScore({ scope: 5, difficulty: 5, relevance: 5, demand: 5 }), 1000);
  assert.equal(AI_SCORE_MIN, 1);
  assert.equal(AI_SCORE_MAX, 1000);
});

test('the formula gives the design’s worked examples', () => {
  for (const ex of AI_SCORE_EXAMPLES) assert.equal(aiScore(ex.factors), ex.aiScore, ex.task);
  assert.deepEqual(AI_SCORE_EXAMPLES.map((ex) => ex.aiScore), [720, 252, 336, 12]);
  assert.equal(aiScoreWorking(AI_SCORE_EXAMPLES[1].factors), '3 × 3 × (3 + 4) × 4 = 252');
  assert.equal(aiScoreWorking(AI_SCORE_EXAMPLES[0].factors), '5 × 4 × (5 + 4) × 4 = 720');
});

test('every possible rating scores from 8 to 1,000', () => {
  const levels = [1, 2, 3, 4, 5];
  for (const scope of levels) for (const difficulty of levels) for (const relevance of levels) for (const demand of levels) {
    const s = aiScore({ scope, difficulty, relevance, demand });
    assert.ok(Number.isInteger(s) && s >= 8 && s <= 1000);
  }
});

test('two models’ ratings are averaged unrounded, and only the AI score is rounded', () => {
  // Scope 2 and 3 average to 2.5: 2.5 × 2 × (2 + 2) × 4 = 80 exactly. Rounding the factor first would give 3 × 2 × 4 × 4 = 96.
  assert.equal(aiScore([{ scope: 2, difficulty: 2, relevance: 2, demand: 2 }, { scope: 3, difficulty: 2, relevance: 2, demand: 2 }]), 80);
  // A half rounds up: 2.5 × 2.5 × 3.5 × 4 = 87.5, so 88.
  assert.equal(aiScore([{ scope: 2, difficulty: 2, relevance: 1, demand: 2 }, { scope: 3, difficulty: 3, relevance: 2, demand: 2 }]), 88);
  assert.equal(aiScore([typical]), aiScore(typical));
  assert.throws(() => aiScore([]), /no rating/);
  assert.throws(() => aiScore([typical, { ...typical, demand: 9 }]), /Demand must be/);
});

test('a whole pass is checked: each model’s part, the averaged ratings and the AI score from the formula', () => {
  const row = checkAiTaskRating(input({ models: [{ ...opus, model: ' claude-opus-5-5 ' }, sonnet], instructionVersion: ' v1 ' }));
  assert.deepEqual(row, {
    taskId: 'task-1',
    models: [opus, sonnet],
    factors: { scope: 3, difficulty: 2.5, relevance: 3.5, demand: 3 },
    // 3 × 2.5 × (3.5 + 3) ÷ 5 = 3 × 2.5 × 6.5 × 4 = 195.
    aiScore: 195,
    instructionVersion: 'v1',
    fingerprint: 'sha256:abc123',
    tool: TOOL,
  });
  assert.equal(row.aiScore, aiScore([opus.factors, sonnet.factors]));
  assert.deepEqual(averageFactors([opus.factors, sonnet.factors]), row.factors);
  assert.equal(checkAiTaskRating(input({ models: [opus] })).aiScore, 216, 'one model is a pass too');
});

test('a pass without a model, or with the same model twice, is refused', () => {
  assert.throws(() => checkAiTaskRating(input({ models: [] })), /at least one model/);
  assert.throws(() => checkAiTaskRating(input({ models: undefined })), /at least one model/);
  assert.throws(() => checkAiTaskRating(input({ models: [opus, { ...sonnet, model: 'claude-opus-5-5' }] })), /claude-opus-5-5 rated this task twice/);
});

test('a pass without its model ids, instruction version, fingerprint, reasons, task or tool is refused', () => {
  const withOpus = (over: object) => input({ models: [{ ...opus, ...over }, sonnet] });
  assert.throws(() => checkAiTaskRating(withOpus({ model: '' })), /which model made it/);
  assert.throws(() => checkAiTaskRating(withOpus({ model: undefined })), /which model made it/);
  assert.throws(() => checkAiTaskRating(withOpus({ model: 'm'.repeat(MODEL_MAX + 1) })), /the most is 100/);
  assert.throws(() => checkAiTaskRating(withOpus({ reasons: undefined })), /needs its reason/);
  assert.throws(() => checkAiTaskRating(withOpus({ reasons: { ...reasons, scope: '\n\t' } })), /Scope needs a reason/);
  assert.throws(() => checkAiTaskRating(withOpus({ factors: { ...typical, scope: 0 } })), /Scope must be/);
  assert.throws(() => checkAiTaskRating(input({ instructionVersion: '  ' })), /which version of the instructions/);
  assert.throws(() => checkAiTaskRating(input({ instructionVersion: 'v'.repeat(INSTRUCTION_VERSION_MAX + 1) })), /the most is 40/);
  assert.throws(() => checkAiTaskRating(input({ fingerprint: '\n\t' })), /fingerprint of what the AI read/);
  assert.throws(() => checkAiTaskRating(input({ fingerprint: 'f'.repeat(FINGERPRINT_MAX + 1) })), /the most is 128/);
  assert.throws(() => checkAiTaskRating(input({ taskId: '' })), /name its task/);
  assert.throws(() => checkAiTaskRating(input({ tool: '' })), /must name the tool/);
  assert.throws(() => checkAiTaskRating(input({ tool: 't'.repeat(RATING_TOOL_MAX + 1) })), /the most is 100/);
});

test('the AI cannot hand in its own AI score or averaged ratings', () => {
  assert.throws(() => checkAiTaskRating({ ...input(), aiScore: 50 } as AiTaskRatingInput), /cannot be handed in/);
  assert.throws(() => checkAiTaskRating({ ...input(), factors: typical } as AiTaskRatingInput), /cannot be handed in/);
});

test('models 2 or more levels apart on a factor are named, so a human knows to look', () => {
  assert.deepEqual(modelsDisagreeOn([opus, sonnet]), []);
  assert.deepEqual(modelsDisagreeOn([opus, { ...sonnet, factors: { scope: 5, difficulty: 3, relevance: 1, demand: 4 } }]), ['scope', 'relevance']);
  assert.deepEqual(modelsDisagreeOn([opus]), []);
});

test('each pass adds a record, the newest pass is current even when two are saved at one moment, and a refused one saves nothing', async () => {
  const store = new MemoryAiTaskRatingStore();
  assert.equal(await currentAiTaskRating(store, 'task-1'), null);
  const first = await recordAiTaskRating(store, input());
  const big = { scope: 5, difficulty: 4, relevance: 5, demand: 4 };
  const second = await recordAiTaskRating(store, input({ models: [{ ...opus, factors: big }, { ...sonnet, factors: big }], fingerprint: 'sha256:def456' }));
  await assert.rejects(recordAiTaskRating(store, input({ models: [opus, { ...sonnet, factors: { ...typical, demand: 6 } }] })), /Demand must be/);
  assert.equal(store.rows.length, 2);
  assert.equal(first.createdAt, second.createdAt, 'saved at the same moment');
  const history = await store.forTask('task-1');
  assert.deepEqual(history.map((r) => r.id), [second.id, first.id]);
  const current = await currentAiTaskRating(store, 'task-1');
  assert.equal(current?.aiScore, 720);
  assert.deepEqual(current?.models.map((m) => m.model), ['claude-opus-5-5', 'claude-sonnet-5-5'], 'the current pass holds both models');
  assert.equal(first.aiScore, 195, 'the older pass is kept as it was');
  assert.deepEqual(await store.forTask('task-2'), []);
});

test('the migration checks the same scale, limits and formula as core', () => {
  const sql = readFileSync(new URL('../supabase/migrations/20261104120000_ai_task_factor_ratings.sql', import.meta.url), 'utf8');
  // The scale moved by 20 in WC-328: its migration replaces the AI score's limits and formula.
  const scaled = readFileSync(new URL('../supabase/migrations/20261206200000_task_points_scale.sql', import.meta.url), 'utf8');
  const notBlank = (col: string, max: number) => new RegExp(`${col}\\s+text\\s+not null check \\(${col} ~ '\\\\S' and char_length\\(${col}\\) <= ${max}\\)`);
  for (const k of TASK_FACTOR_KEYS) {
    // A model's own rating is a whole number on the scale; the pass's average need not be whole.
    assert.match(sql, new RegExp(`${k}\\s+integer\\s+not null check \\(${k} between ${TASK_FACTOR_MIN} and ${TASK_FACTOR_MAX}\\)`));
    assert.match(sql, new RegExp(`${k}\\s+numeric\\s+not null check \\(${k} between ${TASK_FACTOR_MIN} and ${TASK_FACTOR_MAX}\\)`));
    assert.match(sql, notBlank(`${k}_reason`, TASK_REASON_MAX));
  }
  assert.match(scaled, new RegExp(`check \\(ai_score between ${AI_SCORE_MIN} and ${AI_SCORE_MAX}\\)`));
  const times = TASK_POINTS_SCALE / 5;
  assert.match(scaled, new RegExp(`check \\(ai_score = greatest\\(1, round\\(scope \\* difficulty \\* \\(relevance \\+ demand\\) \\* ${times}\\)::integer\\)\\)`));
  assert.match(scaled, new RegExp(`greatest\\(1, round\\(a\\.s \\* a\\.d \\* \\(a\\.r \\+ a\\.m\\) \\* ${times}\\)::integer\\)`), 'the save works out the same formula from the averages');
  assert.match(scaled, new RegExp(`points = points \\* ${TASK_POINTS_SCALE}`), 'votes and tasks are rescaled by the same number as core');
  assert.match(sql, notBlank('model', MODEL_MAX));
  assert.match(sql, notBlank('instruction_version', INSTRUCTION_VERSION_MAX));
  assert.match(sql, notBlank('fingerprint', FINGERPRINT_MAX));
  assert.match(sql, notBlank('tool', RATING_TOOL_MAX));
  assert.match(sql, /constraint ai_task_model_ratings_one_per_model unique \(rating_id, model\)/);
  for (const table of ['ai_task_ratings', 'ai_task_model_ratings']) {
    assert.match(sql, new RegExp(`alter table public\\.${table} enable row level security;`));
    assert.match(sql, new RegExp(`revoke all on public\\.${table} from anon, authenticated, service_role;`));
    assert.match(sql, new RegExp(`grant select on public\\.${table} to authenticated, service_role;`));
    assert.match(sql, new RegExp(`before update on public\\.${table}`));
  }
  assert.match(sql, /grant execute on function public\.record_ai_task_rating\(uuid, text, text, text, jsonb\) to service_role;/);
});
