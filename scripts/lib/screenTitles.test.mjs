// WaveCenter's titles, headings and tabs follow Alphire UX sections 1, 4 and 5
// (WC-382, docs/ALPHIRE_UX.md). Held here, as part of `npm run verify`:
//   1. every heading, button, link drawn as a button, toggle, column heading,
//      form label and icon-button tooltip written out in the source is in
//      Title Case (1.1 to 1.3), apart from the listed exceptions;
//   2. the check sees what it should (1.4): it finds far more than a handful,
//      and it names a lower-case label when it meets one;
//   3. each screen draws its one title through the shared title row, and
//      nothing but the exceptions writes its own <h1>;
//   4. the Game menu and Comm's Sync and Async are the same tab bar (5.1 to 5.3);
//   5. no heading is in spaced capitals (4.5), apart from the held look.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { findLabels, labelProblems } from './jsxLabels.mjs';
import { isTitleCase, toTitleCase } from './titleCase.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const read = (file) => readFileSync(`${root}${file}`, 'utf8');

function sources(dir, out = []) {
  for (const name of readdirSync(`${root}${dir}`)) {
    const rel = `${dir}/${name}`;
    if (statSync(`${root}${rel}`).isDirectory()) sources(rel, out);
    else if (rel.endsWith('.tsx') || (rel.endsWith('.ts') && !rel.endsWith('.test.ts') && !rel.endsWith('.d.ts'))) out.push(rel);
  }
  return out;
}
const screens = [...sources('app'), ...sources('core')];

// Held at their present words (Dane's limits on WC-382): published website
// pages and the page editor, which must not change.
// Words kept in .ts files are read too (they are drawn on screens), except these, which feed published pages and
// the page editor: core/website.ts and the site* files must not change.
export const KEPT_AS_THEY_WERE = (file) => file.startsWith('app/site/') || /(^|\/)site[A-Za-z]*\.ts$/.test(file) || file === 'core/website.ts' ||
  // database column names, not words on a screen
  // the permission names are matched by a migration test; the ratio label sits inside a sentence a test matches
  file === 'core/members.ts' || file === 'core/pointsRatio.ts' ||
  file === 'app/lib/proposalStore.ts' || file === 'app/lib/taskStore.ts' || /^app\/admin\/website\/\[id\]\/edit\//.test(file);

test('the capital-letter rule is the one in Alphire UX 1.3', () => {
  // A small word that is part of the verb ("Log In") is capitalised by hand; the check cannot tell.
  assert.equal(toTitleCase('how points work'), 'How Points Work');
  assert.equal(toTitleCase('what is a DEO'), 'What Is a DEO');
  assert.equal(toTitleCase('Open in a new tab'), 'Open in a New Tab');
  assert.equal(toTitleCase('Share (as a link): now'), 'Share (As a Link): Now');
  assert.ok(isTitleCase('Edit Project'));
  assert.ok(!isTitleCase('Edit project'));
});

test('every label on every screen is in Title Case', () => {
  const bad = [];
  for (const file of screens) {
    if (KEPT_AS_THEY_WERE(file)) continue;
    for (const p of labelProblems(read(file), file)) bad.push(`${file}: <${p.tag}> "${p.text}" should be "${p.fixed}"`);
  }
  assert.deepEqual(bad, []);
});

test('the label check sees what it should, and names a lower-case label', () => {
  let found = 0;
  for (const file of screens) if (!KEPT_AS_THEY_WERE(file)) found += findLabels(read(file), file).length;
  assert.ok(found > 300, `only ${found} labels found: the pattern no longer matches the screens (Alphire UX 1.4)`);
  const sample = `export const A = () => <div><h2>Your total</h2><button title="Add a thing">{x ? "Save it" : "Save"}</button><Link className="button" href="/">go home</Link></div>;`;
  const names = labelProblems(sample, 'sample.tsx').map((p) => p.text);
  assert.deepEqual(names.sort(), ['Add a thing', 'Save it', 'Your total', 'go home']);
});

test('the label check also sees words in nested tags, template strings, props and lists (1.4)', () => {
  const problems = (src) => labelProblems(src, 'sample.tsx').map((p) => p.text);
  assert.deepEqual(problems('const A = () => <label><strong>Add a tag</strong></label>;'), ['Add a tag']);
  assert.deepEqual(problems('const A = () => <label>Hint <span>one line</span></label>;'), ['one line']);
  assert.deepEqual(problems('const A = () => <label>Show trash{n > 0 ? ` (${n})` : ""}</label>;'), ['Show trash']);
  assert.deepEqual(problems('const A = () => <label>{`The words in ${name}`}</label>;'), ['The words in']);
  assert.deepEqual(problems('const A = () => <label>Password (at least {n} characters)</label>;'), ['Password (at least', 'characters)']);
  assert.deepEqual(problems('const A = () => <F heading="Add a proposal" submitLabel="Save changes" label="Parent project" />;'), ['Add a proposal', 'Save changes', 'Parent project']);
  assert.deepEqual(problems('const title = "Your finished tasks"; const x = [{ label: "Bulleted list" }];'), ['Your finished tasks', 'Bulleted list']);
  // the last word is capitalised even when it is a small word; the filled-in part is left alone
  assert.deepEqual(problems('const A = () => <label>Email you registered with</label>;'), ['Email you registered with']);
  assert.deepEqual(problems('const A = () => <label>Chat With {name}</label>;'), []);
  // a template inside a condition, words handed to a heading helper, and a hint kept in sentence case
  assert.deepEqual(problems('const A = () => <button>{pending ? "Saving…" : `Confirm my answer: ${c}`}</button>;'), ['Confirm my answer:']);
  assert.deepEqual(problems('const A = () => <th>{sortHeading("by", "Added by")}</th>;'), ['Added by']);
  assert.deepEqual(problems('const A = () => <label>Slug <span className="note hint">one line, at most {n} characters</span></label>;'), []);
  assert.deepEqual(problems('const PERMS = [{ key: "a", label: "Read task" }];'), ['Read task']);
  assert.deepEqual(problems('const A = () => <label>{n} of 5</label>;'), []);
  // the saveLabel prop, a template in a text pop-up's title, a list of names keyed by field, and a label written out in a table
  assert.deepEqual(problems('const A = () => <TextDialog saveLabel="Use this text" />;'), ['Use this text']);
  assert.deepEqual(problems('const A = () => <TextDialog title={`${F[popup]} of the new action`} />;'), ['of the new action']);
  assert.deepEqual(problems('const FIELD_LABELS = { criteria: "What counts" };'), ['What counts']);
  assert.deepEqual(problems('const WORDS = { tag: { nameLabel: "New Tag\'s Name" } }; const A = () => <label>{words.nameLabel}</label>;'), []);
});

test('a screen draws its one title through the shared title row', () => {
  // Written <h1> elements are kept for the signed-out picture pages (their
  // titles went from 28px to 24px; the held look keeps Home's), the published page, the page editor, and
  // the title row itself.
  const OWN_H1 = new Set([
    'app/TitleRow.tsx', 'app/page.tsx', 'app/sign-in/page.tsx', 'app/register/page.tsx', 'app/forgot-password/page.tsx',
    'app/reset-password/page.tsx', 'app/site/[slug]/page.tsx', 'app/admin/website/[id]/edit/page.tsx',
    'app/admin/website/[id]/edit/SectionEditor.tsx', 'app/tasks/page.tsx',
  ]);
  const stray = screens.filter((f) => /<h1[\s>]/.test(read(f).replace(/\/\*[\s\S]*?\*\//g, '')) && !OWN_H1.has(f));
  assert.deepEqual(stray, []);
  for (const f of ['app/projects/items/[id]/edit/page.tsx', 'app/teams/[id]/discussion/page.tsx', 'app/admin/website/[id]/SitePageDetails.tsx']) {
    assert.match(read(f), /TitleRow/, `${f} draws its title through the title row`);
  }
});

test('where pages nest, a trail leads back and the title is the bare name', () => {
  const project = read('app/projects/items/[id]/edit/page.tsx');
  assert.match(project, /title="Edit" trail=\{\[\{ label: "Projects", href: "\/projects" \}, \{ label: project\.name, href: .*\}, \{ label: "Edit" \}\]\}/);
  assert.doesNotMatch(project, /Edit project: /);
  assert.match(read('app/teams/[id]/discussion/page.tsx'), /label: "Teams"[\s\S]*label: team\.name[\s\S]*label: "Discussion"/);
  assert.match(read('app/admin/website/[id]/SitePageDetails.tsx'), /label: "Admin"[\s\S]*label: "Website"/);
  for (const f of screens) assert.doesNotMatch(read(f), /title="(Edit|Discussion)[^"]*: /, `${f} still writes a title like "Edit project: Name"`);
});

test('the Game menu and Comm\'s Sync and Async are the same tab bar of links with aria-current', () => {
  for (const f of ['app/game/GameMenu.tsx', 'app/comm/CommScreen.tsx']) {
    const src = read(f);
    assert.match(src, /<nav className="tabs"/, `${f} uses the tab bar`);
    assert.match(src, /aria-current=/, `${f} marks the current tab`);
  }
  const css = read('app/globals.css');
  assert.doesNotMatch(css, /\.game-menu|\.comm-modes/);
  assert.match(css, /\.tabs a\[aria-current="page"\][^}]*font-weight: 700/);
});

test('no heading is in spaced capitals, apart from the held look', () => {
  const css = read('app/globals.css');
  const shared = css.slice(0, css.indexOf(':where(.keeps-look'));
  for (const rule of shared.split('}')) {
    if (/(^|[\s,])h[1-6]\b/.test(rule.split('{')[0])) assert.doesNotMatch(rule, /text-transform: uppercase|letter-spacing: 0\.0[3-9]/, rule.trim().slice(0, 60));
  }
  assert.match(css, /:where\(\.keeps-look, \.landing, \.home-page \.dashboard\) h2 \{[^}]*text-transform: uppercase/);
});

test('a published page, Home\'s published page and the page editor are marked as keeping their look', () => {
  assert.match(read('app/site/[slug]/page.tsx'), /<main className="keeps-look">/);
  assert.match(read('app/page.tsx'), /<main className="keeps-look">/);
  assert.match(read('app/admin/website/[id]/edit/page.tsx'), /<main className="keeps-look">/);
});
