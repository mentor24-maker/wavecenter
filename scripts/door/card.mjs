/**
 * Dane's card (WC-283): the fixed shape of every message a loop puts in
 * front of Dane when it hands him a ticket. Written once, here, in
 * WaveCenter's words, for WaveCenter's own door; `ask` (move.mjs) checks a
 * card with `checkCard` before it writes anything.
 *
 * A card is plain text with a marker alone on its own line before each part:
 *
 *   @@ASKED     his own words that caused this ticket, verbatim (never invented)
 *   @@WHEN      optional: when and where he said them
 *   @@CONTEXT   the problem and the fix in plain English, 50 to 100 words
 *   @@NEEDED    the specific ask; its LAST line is his move:
 *               "Your move: Merge", "Your move: Close" or "Your move: Reply",
 *               then a short reason. A Reply names answers the page can draw
 *               as one-click buttons: quoted ("set to 97" or "keep 95"),
 *               lettered (A or B, over a lettered list) or "Reply in VS Code
 *               — why". One question per card; never "reply here" (the page
 *               has no reply box). Ask first whether the lane can check the
 *               thing itself instead of asking him (WC-376).
 *   @@EVIDENCE  required only when the ask costs money or cannot be undone:
 *               the check behind it, in a ``` fence (the command and what it
 *               printed), and one "@@MEASURED 8:04pm" line saying when it ran
 *
 * Why each rule:
 *   - His words come first and verbatim, so he sees what he asked for, not
 *     a loop's retelling of it.
 *   - 50 to 100 words of context: under that it does not carry enough to act
 *     on; over that it belongs in the description.
 *   - The move line is what the ticket page draws his button from, and the
 *     page cannot move a ticket for him, so "move the ticket yourself" is
 *     never an ask.
 *   - A costly ask (it spends money, deletes, drops, or cannot be undone)
 *     carries the proof, so he never pays or destroys on a loop's say-so.
 *   - A "> " quote line was deleted outright by ClickUp, and a GitHub link
 *     that names a branch dies when the branch is deleted at merge, so both
 *     are refused, as the old door refused them.
 */
import { branchLinks } from './write.mjs';
import { settleCardProblem } from '../lib/mergeWords.mjs';
import { READY_TO_LAUNCH } from './statuses.mjs';
import { isCloseWord } from './handBack.mjs';
import { asInstruction } from './waiting.mjs';
import { readSettings } from './config.mjs';

export const CARD_PARTS = Object.freeze(['ASKED', 'WHEN', 'CONTEXT', 'NEEDED', 'EVIDENCE']);
export const CONTEXT_MIN_WORDS = 50;
export const CONTEXT_MAX_WORDS = 100;
export const MOVES = Object.freeze(['Merge', 'Close', 'Reply']);

/** The card's shape in one line, for a refusal that sends the caller to `ask`. */
export const CARD_SHAPE = `@@ASKED (his words, verbatim) / @@WHEN (optional) / @@CONTEXT (${CONTEXT_MIN_WORDS}-${CONTEXT_MAX_WORDS} words) / @@NEEDED (the ask, ending "Your move: Merge|Close — why", or Reply with quoted answers: Your move: Reply "yes" or "no") / @@EVIDENCE (costly asks only).`;

/** Words, as a person counts them: a token counts only if it has a letter or a digit. */
export function countWords(text) {
  return String(text ?? '').split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length;
}

/**
 * Each line with its place: 'open' or 'close' (a fence line), 'body'
 * (inside a fence) or 'prose'. A fence opens on ``` or ~~~ and closes only
 * on the same character, at least as long, with nothing after it.
 */
function linesWithFences(text) {
  let fence = null;
  return String(text ?? '').split('\n').map((line) => {
    const mark = /^\s*(`{3,}|~{3,})(.*)$/.exec(line);
    if (fence === null) {
      if (!mark) return { line, role: 'prose' };
      fence = mark[1];
      return { line, role: 'open' };
    }
    if (mark && mark[1][0] === fence[0] && mark[1].length >= fence.length && !mark[2].trim()) {
      fence = null;
      return { line, role: 'close' };
    }
    return { line, role: 'body' };
  });
}

/** Line numbers (from 1) of "> " quote lines outside fences. */
export function quoteLines(text) {
  return linesWithFences(text).flatMap(({ line, role }, i) => (role === 'prose' && /^\s*>/.test(line) ? [i + 1] : []));
}

/** The fenced blocks of `text`, each a list of its inner lines. */
function fencedBlocks(text) {
  const blocks = [];
  for (const { line, role } of linesWithFences(text)) {
    if (role === 'open') blocks.push([]);
    else if (role === 'body') blocks.at(-1).push(line);
  }
  return blocks;
}

/**
 * Split the card's text into its parts. Answers `{ card }` or `{ problems }`.
 * A marker must be alone on its line: "@@CONTEXT The problem is..." would
 * leave the text outside every part, so it is refused, never guessed at.
 */
export function readCard(text) {
  const parts = {};
  const problems = [];
  let current = null;
  const before = [];
  for (const raw of String(text ?? '').replace(/\r\n/g, '\n').split('\n')) {
    const line = raw.trim();
    const alone = /^@@([A-Za-z]+)$/.exec(line);
    const withText = /^@@([A-Za-z]+)\s+\S/.exec(line);
    if (withText && withText[1].toUpperCase() === 'MEASURED') {
      if (current === 'EVIDENCE') parts[current].push(raw);
      else problems.push('"@@MEASURED <time>" belongs inside @@EVIDENCE.');
      continue;
    }
    if (withText && CARD_PARTS.includes(withText[1].toUpperCase())) {
      problems.push(`@@${withText[1].toUpperCase()} must be alone on its line, with its text on the lines below it.`);
      continue;
    }
    if (alone) {
      const name = alone[1].toUpperCase();
      if (name === 'MEASURED') { problems.push('@@MEASURED takes its time on the same line: "@@MEASURED 8:04pm".'); continue; }
      if (!CARD_PARTS.includes(name)) { problems.push(`"@@${alone[1]}" is not a part of the card; the parts are ${CARD_PARTS.map((p) => `@@${p}`).join(', ')}.`); continue; }
      if (parts[name]) { problems.push(`@@${name} is given twice; each part is given once.`); continue; }
      parts[name] = [];
      current = name;
      continue;
    }
    if (current === null) before.push(raw);
    else parts[current].push(raw);
  }
  if (before.some((l) => l.trim())) problems.push('There is text before the first @@ part. Start the card with @@ASKED so nothing is left out.');
  const part = (name) => (parts[name] ?? []).join('\n').trim();
  const card = { asked: part('ASKED'), when: part('WHEN'), context: part('CONTEXT'), needed: part('NEEDED'), evidence: part('EVIDENCE') };
  return problems.length ? { problems, card } : { card };
}

/** His move from the ask's last line ('Merge' | 'Close' | 'Reply') and the reason after it, or null. */
export function readMove(needed) {
  const lines = String(needed ?? '').split('\n').map((l) => l.trim()).filter(Boolean);
  const m = /^\**\s*Your move:\s*\**\s*(Merge|Close|Reply)\b\**\s*(.*)$/i.exec(lines.at(-1) ?? '');
  if (!m) return null;
  return { move: MOVES.find((x) => x.toLowerCase() === m[1].toLowerCase()), reason: m[2].replace(/^[\s—–\-:,.;*]+/, '').trim() };
}

/** Words in an ask that mean it spends money or cannot be undone. */
const COSTLY = /\b(spend|spending|buy|pay|paying|purchase|subscribe|subscription|upgrade|plan change|rotate|rotation|delete|deletes|deleting|drop|drops|cannot be undone|irreversible|wipe|wipes)\b/gi;

/** The costly words in an ask, lower case, each once. */
export function costlyWords(needed) {
  return [...new Set([...String(needed ?? '').matchAll(COSTLY)].map((m) => m[1].toLowerCase()))];
}

const MEASURED = /^\s*@@MEASURED\s+((?:\d{4}-\d{2}-\d{2}\s+|\d{1,2}\/\d{1,2}\s+)?\d{1,2}:\d{2}\s*(?:am|pm))\s*$/i;

function evidenceProblems(card) {
  const costly = costlyWords(card.needed);
  if (!card.evidence) {
    return costly.length
      ? [`@@EVIDENCE is missing, and this ask is a costly one (${costly.join(', ')}). An ask that spends money or cannot be undone carries the check behind it: the command and what it actually printed in a \`\`\` fence, and when it ran on a line of its own ("@@MEASURED 8:04pm", Mountain time).`]
      : [];
  }
  const problems = [];
  const blocks = fencedBlocks(card.evidence).filter((b) => b.some((l) => l.trim()));
  const shown = blocks.reduce((n, b) => n + b.filter((l) => l.trim()).length, 0);
  if (!blocks.length) problems.push('@@EVIDENCE has no fenced block. Put the command and what it printed inside ``` fences.');
  else if (shown < 2) problems.push('@@EVIDENCE shows a command with nothing under it. Paste what it actually printed.');
  const measured = linesWithFences(card.evidence).filter(({ line, role }) => role === 'prose' && /^\s*@@MEASURED\b/i.test(line));
  if (measured.length !== 1 || !MEASURED.test(measured[0].line)) {
    problems.push('@@EVIDENCE needs exactly one "@@MEASURED 8:04pm" line outside the fence, in Mountain time (dated if not today).');
  }
  return problems;
}

const QUOTED = /["\u201C]([^"\u201C\u201D]+)["\u201D]/g;
const ANSWER_LIST = /^[\s\u2014\u2013\-:,]*(?:["\u201C][^"\u201C\u201D]+["\u201D])(?:\s*(?:,(?=(?:\s*["\u201C][^"\u201C\u201D]+["\u201D]\s*,)*\s*["\u201C][^"\u201C\u201D]+["\u201D]\s*,?\s*\bor\b)|,?\s*\bor\b)\s*["\u201C][^"\u201C\u201D]+["\u201D])*/;
const LETTER_LIST = /^[\s\u2014\u2013\-:,]*([A-E](?:\s*(?:,|\/|\bor\b|\band\b)\s*[A-E])*)(?![A-Za-z])/;
/** The project's own merge words (spirality.project.json), or the settings default when it cannot be read. */
function mergeWordsOfProject() {
  try { return readSettings().mergePhrases.map(asInstruction).filter(Boolean); } catch { return ['merge', 'merge it', 'ship it', 'approve']; }
}
const REWORD = 'Reword the last line one of three ways: quote the answers he can click (Your move: Reply "set to 97" or "keep 95"), give letters over a lettered list in the ask (A) ... B) ...; Your move: Reply A or B), or, for a question only a conversation can settle, Your move: Reply in VS Code — <short reason>.';

/**
 * Problems with a "Your move: Reply" card: would the ticket page draw a
 * button for each answer? (WC-376; the page draws one green button per
 * quoted answer or per letter of a lettered list.) `status` is the status
 * the card goes into; nothing acts on a reply in Ready to launch.
 */
export function replyProblems(needed, status) {
  const lines = String(needed ?? '').split('\n').map((l) => l.trim()).filter(Boolean);
  const problems = [];
  if (/\breply\s+here\b/i.test(needed)) problems.push('@@NEEDED says "reply here", but the ticket page has no reply box. Quote the answers he can click, or say "Reply in VS Code".');
  const m = /^\**\s*Your move:\s*\**\s*Reply\b\**\s*(.*)$/i.exec(lines.at(-1) ?? '');
  if (!m) return problems;
  if (/Your move:\s*\**\s*Reply\b\s*\*+\s*[^\s*]/i.test(lines.at(-1))) problems.push('The Reply line has bold marks between "Reply" and its answers, and the page reads nothing after them, so it draws no button. Bold the whole line instead (**Your move: Reply "yes" or "no".**) or use none.');
  // Whole-line bold (**Your move: Reply "yes" or "no".**) is read by the page; stars anywhere else up to the last answer are not.
  const rest = /^\s*\*\*/.test(lines.at(-1)) ? m[1].replace(/\s*\*\*\s*$/, '') : m[1];
  const STAR = 'The Reply line has bold marks on or around its answers, and the page draws no button (or only some) for them. Leave the answers plain, or bold the whole line (**Your move: Reply "yes" or "no".**).';
  const SECOND = /\band\s+(?:say\b|tell\s+me\b|whether\b|["\u201C])/i;
  const SECOND_MSG = 'The Reply line asks a second question after "and". One question per card: ask the other in its own card.';
  if (status === READY_TO_LAUNCH) {
    const settle = settleCardProblem(needed);
    if (settle !== null || !LETTER_LIST.test(rest)) {
      problems.push('A "Your move: Reply" card cannot go into Ready to launch: nothing acts on a reply there. Use "Your move: Merge". (The build lane\'s conflict card is the one exception: lettered options, "Your move: Reply A or B.", and its "then write merge" line.)');
    }
  }
  if (/^[\s\u2014\u2013\-:,]*in VS Code\b/i.test(rest)) return problems;
  const letters = LETTER_LIST.exec(rest);
  const answers = ANSWER_LIST.exec(rest);
  if (!letters && /\*/.test(answers ? answers[0] : rest.slice(0, Math.max(0, rest.search(/["\u201C]/))) + (rest.match(/["\u201C].*["\u201D]/)?.[0] ?? ''))) {
    problems.push(STAR);
    return problems;
  }
  if (letters) {
    if (SECOND.test(rest.slice(letters[0].length))) problems.push(SECOND_MSG);
    if (QUOTED.test(rest)) { QUOTED.lastIndex = 0; problems.push(`The Reply line mixes letters and quoted words. Use one kind. ${REWORD}`); }
    QUOTED.lastIndex = 0;
    const listed = new Set(lines.slice(0, -1).flatMap((l) => { const x = /^[-*\s]*\**([A-E])\**[).:]/.exec(l); return x ? [x[1]] : []; }));
    const wanted = letters[1].match(/[A-E]/g);
    const missing = wanted.filter((l) => !listed.has(l));
    if (missing.length) problems.push(`The Reply line names ${missing.join(', ')}, but the ask has no lettered option for it ("${missing[0]}) ..." on its own line). Letters only work over a lettered list.`);
    return problems;
  }
  if (!answers) {
    const quoted = [...rest.matchAll(QUOTED)].filter((q) => !/\bsee\s+$/i.test(rest.slice(0, q.index)));
    if (quoted.length) problems.push(`The Reply line quotes ${quoted.map((q) => `"${q[1]}"`).join(', ')} somewhere that is not an answer, so the page draws no button for it. The answers go first on the line. ${REWORD}`);
    else problems.push(`The Reply line gives him no answer to click, so the ticket page draws no button and he has nothing to press. ${REWORD}`);
    return problems;
  }
  const trailing = rest.slice(rest.indexOf(answers[0]) + answers[0].length);
  const given = [...answers[0].matchAll(QUOTED)].map((q) => q[1].trim());
  const mergeWords = mergeWordsOfProject();
  for (const a of given) {
    if (/^(?:merge|close|merged|closed)(?:\s+(?:it|this))?$/i.test(a) || isCloseWord(a) || mergeWords.includes(asInstruction(a))) problems.push(`"${a}" is a merge or close word, and its button would act with no "are you sure" question. Use "Your move: ${/close/i.test(a) ? 'Close' : 'Merge'}" instead.`);
  }
  if (/^\s*[,;.]?\s*and\b/i.test(trailing) || SECOND.test(trailing)) problems.push(SECOND_MSG);
  else if (/\*/.test(trailing.slice(0, trailing.search(/["\u201C]/) < 0 ? 0 : trailing.search(/["\u201C]/)) + (trailing.match(/["\u201C].*["\u201D]/)?.[0] ?? ''))) problems.push(STAR);
  else if (/\bor\s+[A-E]\b/.test(trailing)) problems.push(`The Reply line mixes quoted words and letters. Use one kind. ${REWORD}`);
  else if ([...trailing.matchAll(QUOTED)].some((q) => !/\bsee\s+$/i.test(trailing.slice(0, q.index)))) problems.push(`The Reply line quotes another phrase after its answers that is not an answer, so the page draws no button for it. A quote is allowed there only after "see". ${REWORD}`);
  return problems;
}

/**
 * Every problem with a card's text, as plain sentences; an empty list when
 * the card is good. Answers `{ card, problems }`. `status` is the status the
 * card is posted into (it matters only to a Reply card).
 */
export function checkCard(text, { status } = {}) {
  const read = readCard(text);
  const { card } = read;
  const problems = [...(read.problems ?? [])];
  if (!card.asked) problems.push("@@ASKED is empty. It carries Dane's own words that caused this ticket, verbatim. If he gave none, say so and name the standing decision it comes from; never invent a quote.");
  const words = countWords(card.context);
  if (!card.context) problems.push('@@CONTEXT is empty. It explains the problem and the fix in plain English.');
  else if (words < CONTEXT_MIN_WORDS) problems.push(`@@CONTEXT is ${words} words; the floor is ${CONTEXT_MIN_WORDS}. Under that it does not carry enough to act on.`);
  else if (words > CONTEXT_MAX_WORDS) problems.push(`@@CONTEXT is ${words} words; the ceiling is ${CONTEXT_MAX_WORDS}. The long version belongs in the description.`);
  if (!card.needed) problems.push('@@NEEDED is empty. State the specific ask.');
  else {
    const move = readMove(card.needed);
    if (!move) problems.push(`@@NEEDED must END with one line naming his move: ${MOVES.map((m) => `"Your move: ${m}"`).join(', ')}, then a short reason ("Your move: Close — PR #43 already landed"). The ticket page draws his button from that line.`);
    else if (!/[\p{L}\p{N}]/u.test(move.reason)) problems.push(`The "Your move: ${move.move}" line needs a short reason after it ("Your move: ${move.move} — <why>").`);
    problems.push(...replyProblems(card.needed, status));
    if (/\bmove\s+(?:this|the)\s+ticket\b[^\n]*\byourself\b/i.test(card.needed)) {
      problems.push('@@NEEDED tells him to move the ticket himself. The page cannot, and only the relay moves his tickets, on his word: offer "Your move: Close" (or Merge) instead.');
    }
  }
  problems.push(...evidenceProblems(card));
  // @@ASKED is left out of these two: his words go in a fence of their own, where they are kept as written.
  for (const name of ['context', 'needed', 'evidence']) {
    const quoted = quoteLines(card[name]);
    if (quoted.length) problems.push(`@@${name.toUpperCase()} has a "> " quote line (line ${quoted.join(', ')}). Use plain text, **bold** or a fenced block.`);
  }
  const links = branchLinks([card.context, card.needed, card.evidence].join('\n'));
  if (links.length) problems.push(`The card links GitHub files by branch, which go dead when the branch is deleted at merge: ${links.join(', ')}. Link the commit (or main) instead.`);
  return { card, problems };
}

/** A backtick fence `text` cannot close early: longer than any backtick run in it, at least three. */
export function fenceFor(text) {
  const longest = Math.max(0, ...(String(text ?? '').match(/`+/g) ?? []).map((r) => r.length));
  return '`'.repeat(Math.max(3, longest + 1));
}

const BANNER_RULE = '#'.repeat(29);

/**
 * The card as it is posted, in markdown: his words in a fence, when he said
 * them, what is going on, the check behind a costly ask, and the ask last
 * under a banner he can spot without reading. The move line stays the last
 * line of the ask, where the page reads it.
 */
export function renderCard(card) {
  const lines = ["**DANE'S WORDS — the instruction behind this ticket**", ''];
  const fence = fenceFor(card.asked);
  lines.push(fence, card.asked, fence, '');
  if (card.when) lines.push(`*(${card.when})*`, '');
  lines.push("**WHAT'S GOING ON**", '', card.context, '');
  if (card.evidence) {
    const measured = linesWithFences(card.evidence).find(({ line, role }) => role === 'prose' && MEASURED.test(line));
    const at = measured ? MEASURED.exec(measured.line)[1] : '';
    const body = linesWithFences(card.evidence).filter(({ line, role }) => role !== 'prose' || !/^\s*@@MEASURED\b/i.test(line)).map(({ line }) => line).join('\n').trim();
    lines.push(`**THE CHECK BEHIND THIS ASK${at ? ` — measured at ${at}` : ''}**`, '', body, '');
  }
  const ask = card.needed.split('\n');
  lines.push(BANNER_RULE, `NEEDED FROM DANE: ${ask[0]}`, ...ask.slice(1), BANNER_RULE);
  return lines.join('\n');
}

/**
 * Did the card arrive whole? A sentence naming what is missing from the
 * comment as read back, or null. His words and his move line are the two
 * parts the page and the relay read.
 */
export function cardLanded(card, stored) {
  const flat = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();
  const saved = flat(stored);
  if (card.asked && !saved.includes(flat(card.asked))) return "Dane's own words (@@ASKED) are not in the card as it reads back";
  const moveLine = card.needed.split('\n').map((l) => l.trim()).filter(Boolean).at(-1) ?? '';
  if (!saved.includes(flat(moveLine))) return 'the "Your move:" line is not in the card as it reads back';
  return null;
}
