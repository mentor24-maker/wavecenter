// WaveCenter's form boxes follow Alphire UX section 6 (WC-385, docs/ALPHIRE_UX.md).
//   1. every <input>, <select> and <textarea> in app/ has a label you can see (6.1): it sits
//      inside a <label>, or has an id a <label htmlFor> in the same file names. A box that
//      has only an aria-label fails, unless its file is in NAMED_BY_CONTEXT below;
//   2. the stylesheet gives one box style (6.5) and the three box widths (6.4), held to
//      `main:not(.keeps-look)` so a published page and the page editor keep their own;
//   3. a form dialog does not scroll sideways (9.2).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { declarations } from './alphireUx.test.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));

// Boxes that are named by the table column or the row they sit in, with an aria-label for a
// screen reader. Per file: how many, and why. The count only shrinks.
export const NAMED_BY_CONTEXT = {
  'app/admin/RescorePastPoints.tsx': [1, 'a tick box in a table row, named by the row'],
  'app/game/RuleVoteCells.tsx': [1, 'a number in a table cell, under its column heading'],
  'app/game/manage/RuleTable.tsx': [6, 'a Game table cell that turns into a box in place, under its column heading'],
  'app/game/manage/TokenTable.tsx': [4, 'a row of boxes under the table\'s column headings'],
  'app/members/RolePicker.tsx': [1, 'a list in the Role column of the members table'],
  'app/tasks/CommentEditor.tsx': [1, 'the box under the editor\'s own heading or visible label'],
  'app/tasks/TaskList.tsx': [10, 'boxes in a task row (a tick box, title, details, priority, points and project), under the list\'s column headings, plus the Attach picker'],
  'app/tasks/[id]/ProjectPicker.tsx': [1, 'a list in a task\'s Project cell'],
};

// Pages whose look is held (published pages and the page editor).
const HELD = (rel) => rel.startsWith('app/site/') || rel.includes('app/admin/website/[id]/edit/');

function sources(dir, out = []) {
  for (const name of readdirSync(`${root}${dir}`)) {
    const rel = `${dir}/${name}`;
    if (statSync(`${root}${rel}`).isDirectory()) sources(rel, out);
    else if (rel.endsWith('.tsx')) out.push(rel);
  }
  return out;
}

/** Every box in a file, with whether it is inside a <label> or named by one, and whether it only has an aria-label. */
export function boxesIn(source, fileName = 'x.tsx') {
  const sf = ts.createSourceFile(fileName, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const attr = (el, name) => el.attributes.properties.find((p) => ts.isJsxAttribute(p) && p.name.getText() === name);
  const text = (a) => (a && a.initializer ? a.initializer.getText() : '');
  const htmlFors = new Set();
  const first = (n) => {
    if ((ts.isJsxOpeningElement(n) || ts.isJsxSelfClosingElement(n)) && n.tagName.getText() === 'label') {
      const a = attr(n, 'htmlFor');
      // A label nobody can see (class sr-only) is no label (6.1).
      if (a && !/sr-only/.test(text(attr(n, 'className')))) htmlFors.add(text(a));
    }
    ts.forEachChild(n, first);
  };
  first(sf);
  const found = [];
  const visit = (n, inLabel, inField) => {
    const isLabel = ts.isJsxElement(n) && ['label', 'Field'].includes(n.openingElement.tagName.getText());
    const el = ts.isJsxOpeningElement(n) || ts.isJsxSelfClosingElement(n) ? n : null;
    if (el && ['input', 'select', 'textarea'].includes(el.tagName.getText())) {
      const type = text(attr(el, 'type')).replace(/"/g, '');
      const id = attr(el, 'id');
      const labelled = inLabel || (id && htmlFors.has(text(id)));
      found.push({
        line: sf.getLineAndCharacterOfPosition(el.getStart()).line + 1,
        type,
        labelled: Boolean(labelled),
        hidden: type === 'hidden',
      });
    }
    ts.forEachChild(n, (c) => visit(c, inLabel || isLabel, inField));
  };
  visit(sf, false, false);
  return found;
}

test('every box has a label you can see', () => {
  const problems = [];
  let all = 0;
  for (const file of sources('app')) {
    if (HELD(file)) continue;
    const boxes = boxesIn(readFileSync(`${root}${file}`, 'utf8'), file).filter((b) => !b.hidden);
    all += boxes.length;
    const bare = boxes.filter((b) => !b.labelled);
    const allowed = NAMED_BY_CONTEXT[file]?.[0] ?? 0;
    if (bare.length > allowed) {
      problems.push(`${file}: ${bare.length} box(es) with no visible label, ${allowed} allowed (lines ${bare.map((b) => b.line).join(', ')}). Wrap it in <Field label="…"> (app/Field.tsx), or list the file in NAMED_BY_CONTEXT with why (6.1).`);
    }
  }
  for (const [file, [allowed]] of Object.entries(NAMED_BY_CONTEXT)) {
    const boxes = boxesIn(readFileSync(`${root}${file}`, 'utf8'), file).filter((b) => !b.hidden && !b.labelled);
    if (boxes.length < allowed) problems.push(`${file}: ${boxes.length} unlabelled box(es), ${allowed} allowed. Lower the count in NAMED_BY_CONTEXT.`);
  }
  assert.ok(all > 60, `the check read the boxes (${all})`);
  assert.deepEqual(problems, []);
});

test('the check fails for a box with no label', () => {
  assert.equal(boxesIn('const a = <div><input /></div>;').filter((b) => !b.labelled).length, 1);
  assert.equal(boxesIn('const a = <input aria-label="Name" />;').filter((b) => !b.labelled).length, 1);
  assert.equal(boxesIn('const a = <Field label="Name"><input /></Field>;').filter((b) => !b.labelled).length, 0);
  assert.equal(boxesIn('const a = <label>Name <input /></label>;').filter((b) => !b.labelled).length, 0);
  assert.equal(boxesIn('const a = <><label htmlFor="n">Name</label><input id="n" /></>;').filter((b) => !b.labelled).length, 0);
  assert.equal(boxesIn('const a = <><label htmlFor="n" className="sr-only">Name</label><input id="n" /></>;').filter((b) => !b.labelled).length, 1);
});

test('one box style and the three box widths, held to main without keeps-look', () => {
  const css = declarations(readFileSync(`${root}app/globals.css`, 'utf8'));
  const on = (sel, name) => css.find((d) => d.selector.startsWith(':where(main:not(.keeps-look)) :is(input, select, textarea)') ? d.selector.includes(sel) && d.name === name : d.selector.startsWith(sel) && d.name === name)?.value;
  const box = ':where(main:not(.keeps-look)) :is(input:not(';
  assert.equal(on(box, 'padding'), 'var(--field-pad-y) var(--field-pad-x)');
  assert.equal(on(box, 'border'), '1px solid var(--border-light)');
  assert.equal(on(box, 'border-radius'), 'var(--radius-input)');
  assert.equal(on(box, 'background'), 'var(--bg-input)');
  assert.equal(on('.w-number', 'width'), 'var(--field-w-number)');
  assert.equal(on('.w-short', 'width'), 'var(--field-w-short)');
  assert.equal(on('.w-long', 'width'), 'var(--field-w-long)');
  assert.equal(css.find((d) => d.selector === ':where(main:not(.keeps-look)) :is(input, select, textarea):focus-visible:not(:where(.landing *))' && d.name === 'border-color')?.value, 'var(--ink-primary)');
  // The signed-out picture pages (.landing) are left out of every box rule.
  assert.ok(css.filter((d) => d.selector.startsWith(':where(main:not(.keeps-look)) :is(input')).every((d) => d.selector.endsWith(':not(:where(.landing *))')));
  // The block sits before the task rows' own rules, so `.task select` keeps winning.
  const text = readFileSync(`${root}app/globals.css`, 'utf8');
  assert.ok(text.indexOf(':where(main:not(.keeps-look)) :is(input') < text.indexOf('.task select {'));
  // The plain element rules a published page reads are unchanged.
  assert.equal(css.find((d) => d.selector === 'input, select, textarea' && d.name === 'padding')?.value, '0.45rem 0.65rem');
});

test('a form in a dialog never scrolls sideways', () => {
  const css = declarations(readFileSync(`${root}app/globals.css`, 'utf8'));
  assert.equal(css.find((d) => d.selector === 'main:not(.keeps-look) dialog form' && d.name === 'overflow')?.value, 'visible');
  assert.equal(css.find((d) => d.selector === 'main:not(.keeps-look) dialog form' && d.name === 'max-width')?.value, '100%');
});

test('a box inside a labelled field keeps body weight and size, not the label\'s', () => {
  const css = declarations(readFileSync(`${root}app/globals.css`, 'utf8'));
  const sel = '.field :is(input, select, textarea)';
  assert.equal(css.find((d) => d.selector === sel && d.name === 'font-weight')?.value, '400');
  assert.equal(css.find((d) => d.selector === sel && d.name === 'font-size')?.value, 'var(--text-md)');
});
