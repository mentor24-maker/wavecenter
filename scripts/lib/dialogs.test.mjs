// WaveCenter's dialogs follow Alphire UX section 9 (WC-384, docs/ALPHIRE_UX.md).
// Held here, as part of `npm run verify`:
//   1. nothing in app/ asks through the browser's own boxes (window.confirm,
//      window.alert, window.prompt), except the page editor, which is held at
//      its present look;
//   2. every <dialog> in app/ wears the corner × (DialogClose), or is the one
//      removal question (ConfirmDialog), which draws it itself;
//   3. every removal in the list below asks through ConfirmDialog.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const root = fileURLToPath(new URL('../../', import.meta.url));
const PAGE_EDITOR = 'app/admin/website/[id]/edit/';

function sources(dir, out = []) {
  for (const name of readdirSync(`${root}${dir}`)) {
    const rel = `${dir}/${name}`;
    if (statSync(`${root}${rel}`).isDirectory()) sources(rel, out);
    else if (/\.tsx?$/.test(rel) && !/\.test\.tsx?$/.test(rel)) out.push(rel);
  }
  return out;
}

/** Calls to the browser's own boxes, as { line, name }: window.confirm(...) and the like. A bare confirm() is a function of the file's own (AnswerForm has one). */
export function browserBoxes(source, fileName = 'x.tsx') {
  const sf = ts.createSourceFile(fileName, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const found = [];
  const visit = (n) => {
    if (ts.isCallExpression(n)) {
      const callee = n.expression.getText();
      const m = /^(?:window|globalThis)\.(confirm|alert|prompt)$/.exec(callee);
      if (m) found.push({ line: sf.getLineAndCharacterOfPosition(n.getStart()).line + 1, name: m[1] });
    }
    ts.forEachChild(n, visit);
  };
  visit(sf);
  return found;
}

test("the detector finds the browser's boxes", () => {
  assert.deepEqual(browserBoxes('function f(){ if (!window.confirm("x")) return; window.alert("y"); window.prompt("z"); }').map((b) => b.name), ['confirm', 'alert', 'prompt']);
  assert.deepEqual(browserBoxes('function confirm(){} confirm();'), []);
});

test("nothing in app/ uses the browser's own boxes, apart from the page editor", () => {
  const problems = [];
  for (const file of sources('app')) {
    if (file.startsWith(PAGE_EDITOR)) continue;
    for (const b of browserBoxes(readFileSync(`${root}${file}`, 'utf8'), file)) {
      problems.push(`${file}:${b.line} calls ${b.name}(): ask in ConfirmDialog (Alphire UX 9).`);
    }
  }
  assert.deepEqual(problems, []);
});

// Held at its present look: the Timeline's full-size picture is also drawn on published website pages, which must not change.
const KEEPS_LOOK = new Set(['app/tasks/Evolution.tsx']);

test('every dialog has the corner × and closes on Escape', () => {
  const problems = [];
  for (const file of sources('app')) {
    const text = readFileSync(`${root}${file}`, 'utf8');
    if (!/<dialog\b/.test(text) || file === 'app/ConfirmDialog.tsx' || KEEPS_LOOK.has(file)) continue;
    if (!/<DialogClose\b/.test(text)) problems.push(`${file} draws a <dialog> with no <DialogClose> (Alphire UX 9.3).`);
  }
  const confirm = readFileSync(`${root}app/ConfirmDialog.tsx`, 'utf8');
  assert.match(confirm, /<DialogClose\b/, 'ConfirmDialog wears the corner ×');
  assert.match(confirm, /showModal\(\)/, 'ConfirmDialog is a modal dialog: Escape closes it and focus stays inside');
  assert.match(confirm, /onCancel/, 'ConfirmDialog refuses to close while its removal is under way');
  assert.deepEqual(problems, []);
});

test('every removal asks through ConfirmDialog', () => {
  const REMOVALS = {
    'app/tasks/TaskList.tsx': ['Delete Task'],
    'app/tasks/Discussion.tsx': ['Delete Comment'],
    'app/tasks/AttachedFiles.tsx': ['Remove File'],
    'app/teams/TeamManager.tsx': ['Delete Team', 'Remove Member'],
    'app/teams/MeetingManager.tsx': ['Delete Meeting'],
    'app/proposals/ProposalList.tsx': ['Delete Proposal'],
    'app/projects/ProjectsTable.tsx': ['Delete Project'],
    'app/projects/TagsTable.tsx': ['Delete Tag'],
    'app/projects/items/[id]/discussion/[threadId]/ThreadPosts.tsx': ['Delete Reply', 'Delete Thread'],
    'app/game/manage/TokenTable.tsx': ['Remove Token Size'],
    'app/admin/website/[id]/SitePageDetails.tsx': ['Delete Page'],
  };
  for (const [file, titles] of Object.entries(REMOVALS)) {
    const text = readFileSync(`${root}${file}`, 'utf8');
    assert.match(text, /<ConfirmDialog\b/, `${file} asks in ConfirmDialog`);
    for (const t of titles) assert.ok(text.includes(`title="${t}"`), `${file} asks "${t}"`);
  }
});

test('the question is as wide as its words (9.1) and uses the box background (9.3)', () => {
  const css = readFileSync(`${root}app/globals.css`, 'utf8');
  const rule = /dialog\.confirm-dialog \{([^}]*)\}/.exec(css)?.[1] ?? '';
  assert.match(rule, /width: max-content/);
  assert.match(rule, /min-width: min\(/);
  assert.match(rule, /max-width: min\(75vw, 100%\)/);
  assert.match(rule, /--surface: var\(--level-1\)/);
});
