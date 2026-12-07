/**
 * The Quiz module of the website (WC-337; Dane: "Add a quiz module. Similar to
 * the poll module, except it has correct answers. Provide for the various
 * types: True|False, multiple-choice, etc."): its shape, the marking rule,
 * and keeping the right answers off the page.
 *
 * **The right answers are never saved in a page.** Published pages are read by
 * anyone. In the editor a question carries `correct`; on save it is taken out
 * (`sealSiteQuizKeys`) and written to a table only website managers can read,
 * and the module keeps just `keyId`, the name of that row. A key row is never
 * changed: new right answers make a new row, so a copy of a quiz, or a page
 * that follows a saved section, can never have its key changed from elsewhere.
 *
 * The rules: a signed-in member takes a quiz once, on a published page, every
 * question answered, and the database marks it
 * (supabase/migrations/20261207160000_site_quizzes.sql, and for Choose all
 * that apply and Type the answer, WC-338,
 * 20261207170000_site_quiz_more_types.sql), as `markSiteQuiz`
 * does here. A quiz is one module on one page.
 */
import { CoreError } from './tool.ts';
import type { SiteSection } from './website.ts';

export const SITE_QUIZ_TITLE_MAX = 200;
export const SITE_QUIZ_QUESTION_MAX = 300;
export const SITE_QUIZ_ANSWER_MAX = 120;
export const SITE_QUIZ_QUESTIONS_MAX = 20;
export const SITE_QUIZ_ANSWERS_MIN = 2;
export const SITE_QUIZ_ANSWERS_MAX = 10;

export const SITE_QUIZ_KINDS = [
  { key: 'truefalse', label: 'True or False' },
  { key: 'choice', label: 'Multiple choice' },
  { key: 'multi', label: 'Choose all that apply' },
  { key: 'typed', label: 'Type the answer' },
] as const;
export type SiteQuizKind = (typeof SITE_QUIZ_KINDS)[number]['key'];

export interface SiteQuizAnswer { id: string; text: string }
export interface SiteQuizQuestion {
  id: string;
  kind: SiteQuizKind;
  text: string;
  /** Multiple choice and Choose all that apply; the other kinds have none. */
  answers: SiteQuizAnswer[];
  /**
   * The right answer's id; for Choose all that apply, every right id; for Type
   * the answer, the accepted words. Only ever in the editor, never in a saved page.
   */
  correct?: SiteQuizValue;
}
export interface SiteQuizSettings {
  title: string;
  questions: SiteQuizQuestion[];
  /** The saved answer key this quiz is marked against. */
  keyId?: string;
}

/**
 * One question's right (or given) answer: an answer id or typed words, or a
 * list of ids (Choose all that apply) or of accepted words (Type the answer).
 */
export type SiteQuizValue = string | string[];
/** Question id → right (or chosen) answer. */
export type SiteQuizKey = Record<string, SiteQuizValue>;

/** Accepted answers a Type the answer question can list, from 1. */
export const SITE_QUIZ_ACCEPTED_MAX = SITE_QUIZ_ANSWERS_MAX;

const hasAnswerList = (kind: unknown) => kind === 'choice' || kind === 'multi';

const TRUE_FALSE: readonly SiteQuizAnswer[] = [{ id: 'true', text: 'True' }, { id: 'false', text: 'False' }];
const ID = /^[A-Za-z0-9_-]{1,64}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

const isEntry = (v: unknown): v is Record<string, unknown> => Boolean(v) && typeof v === 'object' && !Array.isArray(v);
const words = (value: unknown, max: number) => (typeof value === 'string' ? value.trim().replace(/\s+/g, ' ').slice(0, max).trim() : '');

/** What a question can be answered with, in order. */
export function siteQuizChoices(question: SiteQuizQuestion): readonly SiteQuizAnswer[] {
  return question.kind === 'truefalse' ? TRUE_FALSE : question.answers;
}

function freshId(prefix: string, taken: readonly { id: string }[]): string {
  const used = new Set(taken.map((t) => t.id));
  for (;;) {
    const id = `${prefix}-${globalThis.crypto.randomUUID().slice(0, 8)}`;
    if (!used.has(id)) return id;
  }
}
export const newSiteQuizAnswerId = (answers: readonly { id: string }[] = []) => freshId('answer', answers);

/** A new question of `kind`, unlike any in `existing`. */
export function newSiteQuizQuestion(kind: SiteQuizKind, existing: readonly { id: string }[] = []): SiteQuizQuestion {
  const id = freshId('question', existing);
  if (kind === 'truefalse') return { id, kind, text: '', answers: [], correct: 'true' };
  if (kind === 'typed') return { id, kind, text: '', answers: [], correct: [''] };
  const first = { id: newSiteQuizAnswerId(), text: '' };
  return { id, kind, text: '', answers: [first, { id: newSiteQuizAnswerId([first]), text: '' }] };
}

/** A new quiz: one placeholder True or False question. */
export function newSiteQuizSettings(): SiteQuizSettings {
  return { title: 'Quiz', questions: [{ ...newSiteQuizQuestion('truefalse'), text: 'Your statement.' }] };
}

/** Each entry's own id, or "<prefix>-<n>" when missing, badly formed or used twice: the same on every read. */
function idsOf(entries: readonly Record<string, unknown>[], prefix: string): string[] {
  const taken = new Set<string>();
  const kept = entries.map((e) => (typeof e.id === 'string' && ID.test(e.id) && !taken.has(e.id) ? (taken.add(e.id), e.id) : null));
  let n = 0;
  return kept.map((id) => {
    if (id !== null) return id;
    let made: string;
    do made = `${prefix}-${++n}`; while (taken.has(made));
    taken.add(made);
    return made;
  });
}

/** Whatever is stored as a quiz's settings, tidied: never throws. */
export function siteQuizSettings(s: Record<string, unknown>): SiteQuizSettings {
  const raw = (Array.isArray(s.questions) ? s.questions : []).filter(isEntry).slice(0, SITE_QUIZ_QUESTIONS_MAX);
  const ids = idsOf(raw, 'question');
  const questions = raw.map((q, i): SiteQuizQuestion => {
    const kind: SiteQuizKind = SITE_QUIZ_KINDS.find((k) => k.key === q.kind)?.key ?? 'truefalse';
    const entries = hasAnswerList(kind) ? (Array.isArray(q.answers) ? q.answers : []).filter(isEntry).slice(0, SITE_QUIZ_ANSWERS_MAX) : [];
    const answerIds = idsOf(entries, 'answer');
    const question: SiteQuizQuestion = {
      id: ids[i], kind, text: words(q.text, SITE_QUIZ_QUESTION_MAX),
      answers: entries.map((a, j) => ({ id: answerIds[j], text: words(a.text, SITE_QUIZ_ANSWER_MAX) })),
    };
    const listed = Array.isArray(q.correct) ? q.correct : [];
    if (kind === 'typed') {
      const accepted = listed.slice(0, SITE_QUIZ_ACCEPTED_MAX).map((a) => words(a, SITE_QUIZ_ANSWER_MAX));
      if (accepted.length) question.correct = accepted;
    } else if (kind === 'multi') {
      // In the answers' own order, so the same ticks always make the same key.
      const ticked = question.answers.map((a) => a.id).filter((id) => listed.includes(id));
      if (ticked.length) question.correct = ticked;
    } else if (siteQuizChoices(question).some((a) => a.id === q.correct)) question.correct = q.correct as string;
    return question;
  });
  const settings: SiteQuizSettings = { title: words(s.title, SITE_QUIZ_TITLE_MAX), questions };
  if (typeof s.keyId === 'string' && UUID.test(s.keyId)) settings.keyId = s.keyId;
  return settings;
}

/** What is wrong with a quiz's settings as sent, in words for a person, or null. */
export function siteQuizProblem(s: Record<string, unknown>): string | null {
  const blank = (v: unknown) => typeof v !== 'string' || !v.trim();
  if (blank(s.title)) return 'A quiz needs a title.';
  if (!Array.isArray(s.questions) || s.questions.length === 0) return 'A quiz needs at least one question.';
  if (s.questions.length > SITE_QUIZ_QUESTIONS_MAX) return `A quiz can have at most ${SITE_QUIZ_QUESTIONS_MAX} questions, and this one has ${s.questions.length}.`;
  for (const [i, q] of s.questions.entries()) {
    const n = `Question ${i + 1} of the quiz`;
    if (!isEntry(q) || blank(q.text)) return `${n} is blank. Type its words or remove it.`;
    if (!SITE_QUIZ_KINDS.some((k) => k.key === q.kind)) return `${n} is not a kind of question a quiz has.`;
    if (q.kind === 'truefalse') {
      if (q.correct !== 'true' && q.correct !== 'false') return `${n} needs the right answer marked: True or False.`;
      continue;
    }
    if (q.kind === 'typed') {
      const accepted = Array.isArray(q.correct) ? q.correct : [];
      if (accepted.length === 0) return `${n} needs at least one accepted answer.`;
      if (accepted.length > SITE_QUIZ_ACCEPTED_MAX) return `${n} can have at most ${SITE_QUIZ_ACCEPTED_MAX} accepted answers, and it has ${accepted.length}.`;
      const none = accepted.findIndex(blank);
      if (none >= 0) return `${n}: accepted answer ${none + 1} is blank. Type its words or remove it.`;
      continue;
    }
    const answers = Array.isArray(q.answers) ? q.answers : [];
    if (answers.length < SITE_QUIZ_ANSWERS_MIN) return `${n} needs at least ${SITE_QUIZ_ANSWERS_MIN} answers.`;
    if (answers.length > SITE_QUIZ_ANSWERS_MAX) return `${n} can have at most ${SITE_QUIZ_ANSWERS_MAX} answers, and it has ${answers.length}.`;
    const empty = answers.findIndex((a) => !isEntry(a) || blank(a.text));
    if (empty >= 0) return `${n}: answer ${empty + 1} is blank. Type its words or remove it.`;
    const isAnswer = (id: unknown) => answers.some((a) => isEntry(a) && a.id === id);
    if (q.kind === 'multi') {
      if (!Array.isArray(q.correct) || !q.correct.some(isAnswer)) return `${n} needs at least one answer ticked as correct.`;
    } else if (!isAnswer(q.correct)) return `${n} needs one answer marked correct.`;
  }
  return null;
}

// ── Marking ───────────────────────────────────────────────────────────────

export interface SiteQuizMark {
  question: SiteQuizQuestion;
  /** What was answered, or null when `right` is null. */
  chosen: SiteQuizValue | null;
  /** The right answer when it was marked, or null for a question added, or changed to another kind, since. */
  right: SiteQuizValue | null;
  isRight: boolean;
}

const sameWords = (a: string) => a.trim().toLowerCase();

/**
 * Whether `chosen` is right for the key's `right`. One id: the same id. A list
 * answered by a list (Choose all that apply): exactly those, no part marks. A
 * list answered by words (Type the answer): any one of them, ignoring capital
 * letters and spaces at the start and end.
 */
function isRightAnswer(right: SiteQuizValue, chosen: SiteQuizValue | undefined): boolean {
  if (typeof right === 'string') return chosen === right;
  if (Array.isArray(chosen)) return new Set(chosen).size === right.length && right.every((id) => chosen.includes(id));
  return typeof chosen === 'string' && right.some((a) => sameWords(a) === sameWords(chosen));
}

/** Whether a recorded key and choice are of the shape this kind of question takes. */
function fitsKind(kind: SiteQuizKind, right: SiteQuizValue, chosen: SiteQuizValue | undefined): boolean {
  return Array.isArray(right) === (kind === 'multi' || kind === 'typed') && Array.isArray(chosen) === (kind === 'multi');
}

/** Each question marked against `key`, and the score out of the key's total. */
export function markSiteQuiz(
  questions: readonly SiteQuizQuestion[],
  key: SiteQuizKey,
  choices: SiteQuizKey,
): { marks: SiteQuizMark[]; score: number; total: number } {
  const marks = questions.map((question): SiteQuizMark => {
    const right = key[question.id];
    const chosen = choices[question.id];
    if (right === undefined || !fitsKind(question.kind, right, chosen)) return { question, chosen: null, right: null, isRight: false };
    return { question, chosen: chosen ?? null, right, isRight: isRightAnswer(right, chosen) };
  });
  const ids = Object.keys(key);
  return { marks, score: ids.filter((id) => isRightAnswer(key[id], choices[id])).length, total: ids.length };
}

/** The number of the first question with no answer given (from 1), or null when all are answered. */
export function firstUnansweredQuestion(questions: readonly SiteQuizQuestion[], choices: SiteQuizKey): number | null {
  const i = questions.findIndex((q) => {
    const chosen = choices[q.id];
    if (q.kind === 'typed') return typeof chosen !== 'string' || !chosen.trim();
    const isChoice = (id: unknown) => siteQuizChoices(q).some((a) => a.id === id);
    if (q.kind === 'multi') return !Array.isArray(chosen) || chosen.length === 0 || !chosen.every(isChoice);
    return !isChoice(chosen);
  });
  return i < 0 ? null : i + 1;
}

/** One member's one attempt, as recorded: what they chose, the key it was marked with, and the score. */
export interface SiteQuizAttempt { choices: SiteQuizKey; key: SiteQuizKey; score: number; total: number }

/**
 * What the Quizzes on a page have to draw:
 * - `preview`: the editor; each looks as to a member who has not taken it;
 * - `signed-out`: the questions and a note to sign in, no answers;
 * - `member`: their own attempts, by module;
 * - `failed`: something could not be read, in plain words.
 */
export type SiteQuizzes =
  | { kind: 'preview' }
  | { kind: 'signed-out' }
  | { kind: 'member'; pageId: string; own: Record<string, SiteQuizAttempt> }
  | { kind: 'failed'; problem: string };

export const SITE_QUIZZES_PREVIEW: SiteQuizzes = Object.freeze({ kind: 'preview' as const });

// ── Keeping the key off the page ──────────────────────────────────────────

/** What core needs from storage for answer keys. Website managers only. */
export interface SiteQuizKeyStore {
  /** The keys with these ids; one that is missing is left out. A failed read throws. */
  read(ids: readonly string[]): Promise<Record<string, SiteQuizKey>>;
  /** Save a new key. Returns its id. */
  insert(key: SiteQuizKey, tool: string): Promise<string>;
}

type Quiz = { type: 'quiz'; settings: SiteQuizSettings };

const quizzesIn = (sections: readonly SiteSection[]): Quiz[] =>
  sections.flatMap((s) => s.modules).filter((m) => m.type === 'quiz') as unknown as Quiz[];

function mapQuizzes(sections: readonly SiteSection[], change: (settings: SiteQuizSettings) => SiteQuizSettings): SiteSection[] {
  return sections.map((s) => (!s.modules.some((m) => m.type === 'quiz') ? s
    : { ...s, modules: s.modules.map((m) => (m.type === 'quiz' ? { ...m, settings: change(m.settings) } : m)) }));
}

const sameKey = (a: SiteQuizKey | undefined, b: SiteQuizKey) =>
  Boolean(a) && Object.keys(b).length === Object.keys(a as SiteQuizKey).length && Object.entries(b).every(([q, v]) => JSON.stringify((a as SiteQuizKey)[q]) === JSON.stringify(v));

/**
 * `sections` ready to be saved: every quiz's right answers written to the key
 * store (the row it already names is kept when nothing changed) and taken out
 * of the questions. `open` puts them back on what was saved, for the editor.
 */
export async function sealSiteQuizKeys(
  store: SiteQuizKeyStore | undefined,
  sections: readonly SiteSection[],
  tool: string,
): Promise<{ sealed: SiteSection[]; open: (saved: readonly SiteSection[]) => SiteSection[] }> {
  const quizzes = quizzesIn(sections);
  if (quizzes.length === 0) return { sealed: [...sections], open: (saved) => [...saved] };
  if (!store) throw new CoreError('The quiz answers have nowhere safe to be saved. Nothing was saved.');
  const known = await store.read(quizzes.flatMap((q) => (q.settings.keyId ? [q.settings.keyId] : [])));
  const keys: Record<string, SiteQuizKey> = {};
  const ids = new Map<SiteQuizSettings, string>();
  for (const { settings } of quizzes) {
    const key = Object.fromEntries(settings.questions.map((q) => [q.id, q.correct as SiteQuizValue]));
    const kept = settings.keyId && sameKey(known[settings.keyId], key) ? settings.keyId : await store.insert(key, tool);
    keys[kept] = key;
    ids.set(settings, kept);
  }
  const sealed = mapQuizzes(sections, (settings) => ({
    title: settings.title,
    questions: settings.questions.map(({ correct: _correct, ...q }) => q),
    keyId: ids.get(settings) as string,
  }));
  return { sealed, open: (saved) => withSiteQuizKeys(saved, keys) };
}

/** `sections` with each quiz's right answers put back from `keys`, for the editor only. */
export function withSiteQuizKeys(sections: readonly SiteSection[], keys: Record<string, SiteQuizKey>): SiteSection[] {
  return mapQuizzes(sections, (settings) => {
    const key = settings.keyId ? keys[settings.keyId] : undefined;
    if (!key) return settings;
    return { ...settings, questions: settings.questions.map((q) => (key[q.id] ? { ...q, correct: key[q.id] } : q)) };
  });
}

/** `sections` as the editor needs them: their keys read and put back. A failed read throws. */
export async function openSiteQuizKeys(store: SiteQuizKeyStore, sections: readonly SiteSection[]): Promise<SiteSection[]> {
  const ids = [...new Set(quizzesIn(sections).flatMap((q) => (q.settings.keyId ? [q.settings.keyId] : [])))];
  return ids.length ? withSiteQuizKeys(sections, await store.read(ids)) : [...sections];
}
