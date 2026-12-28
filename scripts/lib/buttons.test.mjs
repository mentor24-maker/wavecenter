// WaveCenter's buttons follow Alphire UX section 3 (WC-383, docs/ALPHIRE_UX.md).
// Held here, as part of `npm run verify`:
//   1. app/globals.css draws the four kinds (`btn`, `btn btn-primary`,
//      `btn btn-save`, `btn btn-danger`) and the small size (`btn-sm`), each with
//      a hover, a disabled colour (never a fade, 3.5) and a visible focus (3.6);
//   2. every <button> in app/ takes a kind, is on the list of controls that are
//      not a kind (3.11), or is on the list of buttons still to be moved onto a
//      kind. The last list is per file and only ever shrinks: a new button with
//      no kind fails, and so does a file that moved a button and left its count.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { declarations } from './alphireUx.test.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));

export const KINDS = ['btn-primary', 'btn-save', 'btn-danger'];

// Controls that draw themselves by a rule of their own, by class, with why (3.11).
export const NOT_A_KIND = {
  'icon-button': 'an icon-only square button, named by its aria-label (3.8)',
  'home-box-pencil': 'the small pencil icon button on a Home box heading (3.8)',
  sort: 'a table heading\'s sort button: it reads as the heading (3.11)',
  'section-toggle': 'a section heading that folds its section: it reads as the heading (3.11)',
  'evolution-arrow': 'the round arrows of the Timeline slider, drawn on a published page too (3.11)',
  'evolution-thumb': 'the Timeline slider\'s draggable handle (3.11)',
  'cell-edit': 'a Game table cell that is a button until clicked, then a box in place (3.11)',
  'calendar-day': 'a day in the meetings calendar (3.11)',
  'emoji-choice': 'one emoji in the emoji picker\'s small grid (3.11)',
  'word-cloud-tab': 'a tab of the word cloud module on a published page (3.11)',
  'factor-reason': 'a reason cell in the points factor dialog, shown as text until clicked (3.11)',
  'member-count': 'a number in a Teams row that opens the member list: it reads as the number (3.11)',
  'points-open': 'the points number that opens how it was worked out: it reads as the number (3.11)',
  'message-close': 'the × that closes a message in the message strip, a bare glyph like the dialog corner × (7.1)',
  'factor-score': 'a factor score in the recalculation table that opens its reason: it reads as the number (3.11)',
};

// Buttons not yet on a kind, per file. WC-383 slice A draws the kinds; the
// screens move onto them in the slices after it, and each move lowers a count.
export const NOT_YET_MOVED = JSON.parse(readFileSync(`${root}scripts/lib/buttons.pending.json`, 'utf8'));

function sources(dir, out = []) {
  for (const name of readdirSync(`${root}${dir}`)) {
    const rel = `${dir}/${name}`;
    if (statSync(`${root}${rel}`).isDirectory()) sources(rel, out);
    else if (rel.endsWith('.tsx')) out.push(rel);
  }
  return out;
}

/** Every <button> in a file: { line, classText } where classText is the className as written ('' when none). */
export function buttonsIn(source, fileName = 'x.tsx') {
  const sf = ts.createSourceFile(fileName, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const found = [];
  const visit = (n) => {
    if ((ts.isJsxOpeningElement(n) || ts.isJsxSelfClosingElement(n)) && n.tagName.getText() === 'button') {
      const attr = n.attributes.properties.find((p) => ts.isJsxAttribute(p) && p.name.getText() === 'className');
      found.push({ line: sf.getLineAndCharacterOfPosition(n.getStart()).line + 1, classText: attr && attr.initializer ? attr.initializer.getText() : '' });
    }
    ts.forEachChild(n, visit);
  };
  visit(sf);
  return found;
}

const words = (text) => text.match(/[A-Za-z][\w-]*/g) ?? [];
export const hasKind = (classText) => words(classText).includes('btn');
export const isListed = (classText) => words(classText).some((w) => w in NOT_A_KIND);

test('the stylesheet draws the four kinds and the small size', () => {
  const css = declarations(readFileSync(`${root}app/globals.css`, 'utf8'));
  const has = (selector) => css.some((d) => d.selector === selector);
  for (const s of ['.btn', '.btn-primary', '.btn-save', '.btn-danger', '.btn-sm']) assert.ok(has(s), `${s} is drawn`);
  const rule = (selector, name) => css.find((d) => d.selector === selector && d.name === name)?.value;
  assert.equal(rule('.btn', 'min-height'), 'var(--btn-height)');
  assert.equal(rule('.btn', 'padding'), '0 var(--btn-pad-x)');
  assert.equal(rule('.btn-sm', 'min-height'), 'var(--btn-height-sm)');
  assert.equal(rule('.btn-sm', 'padding'), '0 var(--btn-pad-x-sm)');
  assert.equal(rule('.btn-sm', 'font-size'), 'var(--text-xs)');
  assert.equal(rule('.btn', 'font-size'), 'var(--text-sm)');
  assert.equal(rule('.btn', 'font-weight'), '600');
  assert.equal(rule('.btn', 'border-radius'), 'var(--radius-btn)');
  assert.equal(rule('.btn-primary', '--kind-bg'), 'var(--btn-blue)');
  assert.equal(rule('.btn-save', '--kind-bg'), 'var(--btn-green)');
  assert.equal(rule('.btn-danger', '--kind-bg'), 'var(--btn-danger-flat)');
  for (const kind of ['.btn-primary', '.btn-save', '.btn-danger']) {
    assert.ok(rule(kind, '--kind-hover-bg'), `${kind} has a hover`);
    assert.ok(rule(kind, '--kind-off-bg'), `${kind} has a disabled colour`);
  }
});

test('disabled is a colour, never a fade, and focus is visible, on every kind', () => {
  const css = declarations(readFileSync(`${root}app/globals.css`, 'utf8'));
  assert.equal(css.find((d) => d.selector === '.btn:disabled' && d.name === 'opacity')?.value, '1');
  assert.ok(css.some((d) => d.selector === '.btn:disabled' && d.name === 'background'), 'disabled has its own fill');
  assert.ok(css.some((d) => d.selector === '.btn:hover:not(:disabled)' && d.name === 'background'), 'every kind has a hover');
  assert.equal(css.find((d) => d.selector === '.btn:focus-visible' && d.name === 'outline')?.value, '2px solid var(--focus-ring-color)');
  assert.equal(css.find((d) => d.selector === '.btn:focus-visible' && d.name === 'outline-offset')?.value, '2px');
  for (const d of css.filter((x) => /(^|[\s,.])btn(-|\b)/.test(x.selector) && x.name === 'opacity')) {
    assert.equal(d.value, '1', `${d.selector} must not fade`);
  }
});

test('every <button> takes a kind, is a listed control, or is counted as not yet moved', () => {
  const unlisted = {};
  let all = 0;
  for (const file of sources('app')) {
    const buttons = buttonsIn(readFileSync(`${root}${file}`, 'utf8'), file);
    all += buttons.length;
    const n = buttons.filter((b) => !hasKind(b.classText) && !isListed(b.classText)).length;
    if (n) unlisted[file] = n;
  }
  assert.ok(all > 200, `the check read the buttons (${all})`);
  const problems = [];
  for (const [file, n] of Object.entries(unlisted)) {
    const allowed = NOT_YET_MOVED[file] ?? 0;
    if (n > allowed) problems.push(`${file}: ${n} button(s) with no kind, ${allowed} allowed. Give it btn plus a kind, or list it in NOT_A_KIND with why (3.11).`);
  }
  for (const [file, allowed] of Object.entries(NOT_YET_MOVED)) {
    const n = unlisted[file] ?? 0;
    if (n < allowed) problems.push(`${file}: only ${n} button(s) with no kind left, ${allowed} listed. Lower it in scripts/lib/buttons.pending.json.`);
  }
  assert.deepEqual(problems, []);
});

test('the button check sees what it should', () => {
  const src = 'export const A = () => <div><button className="btn btn-save">x</button><button>y</button><button className="icon-button" onClick={() => 1}>z</button></div>;';
  const found = buttonsIn(src);
  assert.equal(found.length, 3);
  assert.deepEqual(found.map((b) => [hasKind(b.classText), isListed(b.classText)]), [[true, false], [false, false], [false, true]]);
  assert.equal(hasKind('"btn-sm"'), false);
});

// 3.8 (WC-412): an icon button is the 32px size, and the 24px size in a table cell.
test('icon buttons are --icon-btn-size, and --icon-btn-size-sm in a table cell', () => {
  const css = readFileSync(`${root}app/globals.css`, 'utf8');
  const rule = (start) => {
    const at = css.indexOf(start);
    assert.ok(at >= 0, `app/globals.css has a rule starting ${start}`);
    return css.slice(at, css.indexOf('}', at));
  };
  const base = rule('button.icon-button, a.icon-button, span.icon-button {');
  assert.match(base, /width: var\(--icon-btn-size\)/);
  assert.match(base, /height: var\(--icon-btn-size\)/);
  assert.match(base, /border-radius: var\(--radius-sm\)/);
  const cell = rule('td button.icon-button, td a.icon-button, td span.icon-button {');
  assert.match(cell, /width: var\(--icon-btn-size-sm\)/);
  assert.match(cell, /height: var\(--icon-btn-size-sm\)/);
  // The corner × of a pop-up is a dialog's, not a row's: 32px even when the pop-up is drawn inside a cell.
  const close = rule('button.icon-button.dialog-close {');
  assert.match(close, /width: var\(--icon-btn-size\)/);
  assert.match(close, /height: var\(--icon-btn-size\)/);
});
