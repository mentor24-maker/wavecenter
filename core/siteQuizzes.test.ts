import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  SITE_QUIZ_QUESTIONS_MAX, firstUnansweredQuestion, markSiteQuiz, newSiteQuizSettings, openSiteQuizKeys, sealSiteQuizKeys,
  siteQuizProblem, siteQuizSettings, type SiteQuizKey, type SiteQuizKeyStore, type SiteQuizQuestion,
} from './siteQuizzes.ts';
import { newSiteModule, newSiteSection, normalizeSiteSections, siteModulesProblem } from './website.ts';

const sky: SiteQuizQuestion = { id: 'q1', kind: 'truefalse', text: 'The sky is blue', answers: [], correct: 'true' };
const sum: SiteQuizQuestion = {
  id: 'q2', kind: 'choice', text: '2 + 2 = ?', correct: 'b',
  answers: [{ id: 'a', text: '3' }, { id: 'b', text: '4' }, { id: 'c', text: '5' }],
};
const settings = { title: 'Sums', questions: [sky, sum] };
const key = { q1: 'true', q2: 'b' };

function keyStore() {
  const rows: Record<string, SiteQuizKey> = {};
  let n = 0;
  const store: SiteQuizKeyStore = {
    read: async (ids) => Object.fromEntries(ids.filter((id) => rows[id]).map((id) => [id, rows[id]])),
    insert: async (k) => {
      const id = `00000000-0000-0000-0000-${String(++n).padStart(12, '0')}`;
      rows[id] = k;
      return id;
    },
  };
  return { rows, store };
}

const page = (s: unknown) => normalizeSiteSections([{ ...newSiteSection(), modules: [{ ...newSiteModule('quiz', 'main'), settings: s }] }]);

test('a quiz is marked: right and wrong by question, and the score out of the total', () => {
  const got = markSiteQuiz([sky, sum], key, { q1: 'true', q2: 'c' });
  assert.equal(got.score, 1);
  assert.equal(got.total, 2);
  assert.deepEqual(got.marks.map((m) => [m.isRight, m.right]), [[true, 'true'], [false, 'b']]);
});

test('a question added after an attempt is marked neither way', () => {
  const [, added] = markSiteQuiz([sky, sum], { q1: 'true' }, { q1: 'true' }).marks;
  assert.deepEqual([added.right, added.isRight], [null, false]);
});

test('the first unanswered question is named', () => {
  assert.equal(firstUnansweredQuestion([sky, sum], { q1: 'false' }), 2);
  assert.equal(firstUnansweredQuestion([sky, sum], key), null);
});

test('a new quiz can be saved as it starts', () => {
  assert.equal(siteQuizProblem({ ...newSiteQuizSettings() }), null);
});

test('a quiz that cannot be saved is refused in plain words', () => {
  const bad: [unknown, RegExp][] = [
    [{ ...settings, title: ' ' }, /title/],
    [{ ...settings, questions: [{ ...sky, text: '' }] }, /Question 1 .* blank/],
    [{ ...settings, questions: [{ ...sky, correct: undefined }] }, /True or False/],
    [{ ...settings, questions: [{ ...sum, correct: undefined }] }, /marked correct/],
    [{ ...settings, questions: [{ ...sum, answers: [sum.answers[1]] }] }, /at least 2 answers/],
    [{ ...settings, questions: [{ ...sum, answers: [...sum.answers, { id: 'd', text: ' ' }] }] }, /answer 4 is blank/],
    [{ ...settings, questions: [{ ...sum, answers: Array.from({ length: 11 }, (_, i) => ({ id: `x${i}`, text: 'x' })), correct: 'x0' }] }, /at most 10/],
    [{ ...settings, questions: Array.from({ length: SITE_QUIZ_QUESTIONS_MAX + 1 }, (_, i) => ({ ...sky, id: `q${i}` })) }, /at most 20 questions/],
  ];
  for (const [s, words] of bad) assert.match(siteQuizProblem(s as Record<string, unknown>) ?? '', words);
  assert.match(siteModulesProblem([{ modules: [{ type: 'quiz', settings: { title: '' } }] }]) ?? '', /needs a title/);
});

test('reading a quiz keeps every id, and drops a right answer the question does not have', () => {
  assert.deepEqual(siteQuizSettings({ ...settings }), settings);
  assert.equal(siteQuizSettings({ title: 'x', questions: [{ ...sum, correct: 'zz' }] }).questions[0].correct, undefined);
});

test('saving takes the right answers out of the sections, and opening puts them back', async () => {
  const { rows, store } = keyStore();
  const { sealed, open } = await sealSiteQuizKeys(store, page(settings), 'wavecenter');
  assert.doesNotMatch(JSON.stringify(sealed), /correct/);
  assert.deepEqual(Object.values(rows), [key]);
  const opened = open(sealed);
  assert.deepEqual(await openSiteQuizKeys(store, sealed), opened);
  assert.match(JSON.stringify(opened), /"correct":"b"/);

  // Saved again unchanged: the same key row. A new right answer: a new row, the old one untouched.
  await sealSiteQuizKeys(store, opened, 'wavecenter');
  assert.equal(Object.keys(rows).length, 1);
  const quiz = opened[0].modules[0];
  assert.equal(quiz.type, 'quiz');
  if (quiz.type !== 'quiz') return;
  await sealSiteQuizKeys(store, page({ ...quiz.settings, questions: [sky, { ...sum, correct: 'c' }] }), 'wavecenter');
  assert.deepEqual(Object.values(rows), [key, { q1: 'true', q2: 'c' }]);
});

test('sections with a quiz are not saved when there is nowhere to keep its answers', async () => {
  await assert.rejects(sealSiteQuizKeys(undefined, page(settings), 'wavecenter'), /Nothing was saved/);
});

const colours: SiteQuizQuestion = {
  id: 'q3', kind: 'multi', text: 'Which are colours?', correct: ['r', 'b'],
  answers: [{ id: 'r', text: 'Red' }, { id: 'b', text: 'Blue' }, { id: 'c', text: 'Chair' }],
};
const capital: SiteQuizQuestion = { id: 'q4', kind: 'typed', text: 'Capital of France?', answers: [], correct: ['Paris'] };

test('choose all that apply is right only with exactly the correct answers', () => {
  const right = (chosen: string[]) => markSiteQuiz([colours], { q3: ['r', 'b'] }, { q3: chosen }).score;
  assert.equal(right(['b', 'r']), 1);
  for (const wrong of [['r'], ['r', 'b', 'c'], ['r', 'c'], ['r', 'r'], []]) assert.equal(right(wrong), 0);
});

test('a typed answer ignores capital letters and spaces at the ends', () => {
  const right = (chosen: string) => markSiteQuiz([capital], { q4: ['Paris'] }, { q4: chosen }).marks[0].isRight;
  assert.equal(right(' PARIS '), true);
  assert.equal(right('Lyon'), false);
  assert.equal(right('Par is'), false);
});

test('a question changed to another kind since the attempt is marked neither way', () => {
  assert.equal(markSiteQuiz([{ ...colours, id: 'q4' }], { q4: ['Paris'] }, { q4: 'paris' }).marks[0].right, null);
});

test('the new kinds count as unanswered until something is ticked or typed', () => {
  assert.equal(firstUnansweredQuestion([colours], { q3: [] }), 1);
  assert.equal(firstUnansweredQuestion([capital], { q4: '  ' }), 1);
  assert.equal(firstUnansweredQuestion([colours, capital], { q3: ['c'], q4: 'x' }), null);
});

test('the new kinds are refused in plain words when they cannot be saved', () => {
  const eleven = Array.from({ length: 11 }, (_, i) => `a${i}`);
  const bad: [SiteQuizQuestion, RegExp][] = [
    [{ ...colours, correct: [] }, /ticked as correct/],
    [{ ...colours, answers: [colours.answers[0]] }, /at least 2 answers/],
    [{ ...capital, correct: [] }, /at least one accepted answer/],
    [{ ...capital, correct: ['Paris', ' '] }, /accepted answer 2 is blank/],
    [{ ...capital, correct: eleven }, /at most 10 accepted/],
  ];
  for (const [q, words] of bad) assert.match(siteQuizProblem({ title: 'x', questions: [q] }) ?? '', words);
  assert.equal(siteQuizProblem({ title: 'x', questions: [colours, capital] }), null);
});

test('the new kinds keep their right answers off the page, and get them back in the editor', async () => {
  const { rows, store } = keyStore();
  const { sealed, open } = await sealSiteQuizKeys(store, page({ title: 'x', questions: [colours, capital] }), 'wavecenter');
  assert.doesNotMatch(JSON.stringify(sealed), /correct|Paris/);
  assert.deepEqual(Object.values(rows), [{ q3: ['r', 'b'], q4: ['Paris'] }]);
  await sealSiteQuizKeys(store, open(sealed), 'wavecenter');
  assert.equal(Object.keys(rows).length, 1);
});
