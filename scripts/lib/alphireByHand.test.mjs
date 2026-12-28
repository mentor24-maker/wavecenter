// Checks for the "By hand" and "Open" rows of the rule table in
// docs/ALPHIRE_UX.md (WC-401, a slice of WC-399). Each test names the rule it
// holds. They read the stylesheet (`app/globals.css`) and the source under
// `app/` with the TypeScript parser, and need no browser. What a check cannot
// read (the meaning of a sentence, how a screen looks) stays "By hand" in the
// table, with its reason.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const root = fileURLToPath(new URL('../../', import.meta.url));
const css = readFileSync(`${root}app/globals.css`, 'utf8');
const tokens = readFileSync(`${root}app/alphire-tokens.css`, 'utf8');

/** The stylesheet as a list of { selector, body, media }: nested @media blocks are walked, other at-rules (keyframes) are skipped. */
export function cssRules(text) {
  const src = text.replace(/\/\*[\s\S]*?\*\//g, '');
  const out = [];
  let i = 0;
  function block(media) {
    while (i < src.length) {
      const open = src.indexOf('{', i);
      const close = src.indexOf('}', i);
      if (close >= 0 && (open < 0 || close < open)) { i = close + 1; return; }
      if (open < 0) { i = src.length; return; }
      const head = src.slice(i, open).trim();
      i = open + 1;
      if (head.startsWith('@media') || head.startsWith('@supports')) block(head);
      else if (head.startsWith('@')) block('skip');
      else {
        const end = src.indexOf('}', i);
        const body = src.slice(i, end);
        i = end + 1;
        if (media !== 'skip') out.push({ selector: head, body, media: media || '' });
      }
    }
  }
  block('');
  return out;
}
const rules = cssRules(css);

/** A rule's declarations, { property: value }. */
export function decls(body) {
  const d = {};
  for (const part of body.split(';')) {
    const k = part.indexOf(':');
    if (k > 0) d[part.slice(0, k).trim()] = part.slice(k + 1).trim();
  }
  return d;
}
const selectors = (r) => r.selector.split(',').map((s) => s.trim());
const rulesFor = (re) => rules.filter((r) => selectors(r).some((s) => re.test(s)));

function sources(dir, out = []) {
  for (const name of readdirSync(`${root}${dir}`)) {
    const rel = `${dir}/${name}`;
    if (statSync(`${root}${rel}`).isDirectory()) sources(rel, out);
    else if (/\.tsx$/.test(rel) && !/\.test\.tsx?$/.test(rel)) out.push(rel);
  }
  return out;
}
const files = sources('app').map((f) => ({ file: f, sf: ts.createSourceFile(f, readFileSync(`${root}${f}`, 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX) }));

/** Every JSX element in the source, as { file, line, tag, attrs: { name: node|true }, node }. */
export function jsxElements(sf, file = 'x.tsx') {
  const out = [];
  const visit = (n) => {
    if (ts.isJsxOpeningElement(n) || ts.isJsxSelfClosingElement(n)) {
      const attrs = {};
      for (const a of n.attributes.properties) if (ts.isJsxAttribute(a)) attrs[a.name.getText()] = a.initializer ?? true;
      out.push({ file, line: sf.getLineAndCharacterOfPosition(n.getStart()).line + 1, tag: n.tagName.getText(), attrs, node: n });
    }
    ts.forEachChild(n, visit);
  };
  visit(sf);
  return out;
}
const elements = files.flatMap(({ file, sf }) => jsxElements(sf, file));

/** The plain string an attribute holds, when it is a literal ("x" or {"x"}); otherwise null. */
export function literal(init) {
  if (!init || init === true) return null;
  if (ts.isStringLiteral(init)) return init.text;
  if (ts.isJsxExpression(init) && init.expression && (ts.isStringLiteral(init.expression) || ts.isNoSubstitutionTemplateLiteral(init.expression))) return init.expression.text;
  return null;
}
const classes = (el) => (literal(el.attrs.className) ?? el.attrs.className?.getText() ?? '').replace(/["'`{}]/g, ' ').split(/\s+/).filter(Boolean);

// Published pages and the page editor keep their old look (docs/ALPHIRE_UX.md, Exceptions).
const HELD = (file) => file.startsWith('app/site/') || file.startsWith('app/admin/website/[id]/edit/') || /\/site[A-Za-z]*\.tsx$/.test(file);

test('the stylesheet reader finds rules, media and declarations', () => {
  const r = cssRules('a { color: red; } @media (max-width: 1px) { b, c { top: 0 } } @keyframes k { from { top: 0 } }');
  assert.deepEqual(r.map((x) => [x.selector, x.media]), [['a', ''], ['b, c', '@media (max-width: 1px)']]);
  assert.equal(decls('color: red; top: 0').top, '0');
  assert.ok(rules.length > 300, `only ${rules.length} rules read from globals.css`);
});

// ---- 3.2 the four kinds: the right kind on the words that name it ----
/** The words a button shows: its plain text plus every string in its { } expressions, both sides of a ? : (nested elements are other buttons or icons and are read on their own). */
export function buttonWords(button) {
  const out = [];
  const visit = (n) => {
    if (ts.isJsxElement(n) || ts.isJsxSelfClosingElement(n)) return;
    if (ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n)) out.push(n.text.trim());
    else if (ts.isTemplateExpression(n)) out.push(n.head.text.trim());
    else if (ts.isJsxText(n)) out.push(n.text.trim());
    // words passed in as a prop: {saveLabel}, {props.submitLabel} stand for a Save button
    else if (ts.isIdentifier(n) && /^(save|submit)Label$/.test(n.text) && !(ts.isPropertyAccessExpression(n.parent) && n.parent.expression === n)) out.push('Save');
    ts.forEachChild(n, visit);
  };
  for (const c of button.children) visit(c);
  return out.filter(Boolean);
}
/** The Save/Delete/Remove buttons in one source file that are not the right kind. */
export function buttonKindProblems(sf, file) {
  const problems = [];
  const visit = (n) => {
    if (ts.isJsxElement(n) && n.openingElement.tagName.getText() === 'button') {
      const el = jsxElements(sf, file).find((e) => e.node === n.openingElement);
      const words = buttonWords(n);
      const cls = classes(el);
      const say = words.join(' / ');
      if (words.some((w) => /^Save\b/.test(w)) && cls.includes('btn') && !cls.includes('btn-save')) problems.push(`${file}:${el.line} "${say}" is not btn-save`);
      if (words.some((w) => /^(Delete|Remove)\b/.test(w)) && cls.includes('btn') && !cls.includes('btn-danger')) problems.push(`${file}:${el.line} "${say}" is not btn-danger`);
    }
    ts.forEachChild(n, visit);
  };
  visit(sf);
  return problems;
}
test('3.2: Save is green, what removes is red', () => {
  const problems = [];
  for (const { file, sf } of files) {
    if (HELD(file)) continue;
    problems.push(...buttonKindProblems(sf, file));
  }
  assert.deepEqual(problems, []);
});

test('3.2: the detector reads words inside { } and both sides of a ? :', () => {
  const parse = (code) => ts.createSourceFile('x.tsx', code, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  assert.equal(buttonKindProblems(parse('const a = <button className="btn">Save</button>;'), 'x.tsx').length, 1);
  assert.equal(buttonKindProblems(parse('const a = <button className="btn">{pending ? "Saving…" : "Save"}</button>;'), 'x.tsx').length, 1);
  assert.equal(buttonKindProblems(parse('const a = <button className="btn">{busy ? "Removing…" : "Remove"}</button>;'), 'x.tsx').length, 1);
  assert.equal(buttonKindProblems(parse('const a = <button className="btn">{pending ? "Saving…" : saveLabel}</button>;'), 'x.tsx').length, 1);
  assert.equal(buttonKindProblems(parse('const a = <button className="btn">{props.submitLabel}</button>;'), 'x.tsx').length, 1);
  assert.equal(buttonKindProblems(parse('const a = <button className="btn btn-save">{saveLabel}</button>;'), 'x.tsx').length, 0);
  assert.equal(buttonKindProblems(parse('const a = <button className="btn btn-save">{pending ? "Saving…" : "Save"}</button>;'), 'x.tsx').length, 0);
  assert.equal(buttonKindProblems(parse('const a = <button className="btn btn-danger">{`Delete`}</button>;'), 'x.tsx').length, 0);
});

test('3.6: the focus-ring check sees outline: 0px', () => {
  const r = cssRules('.btn-save:focus-visible { outline: 0px } .btn:focus-visible { outline: 0 none } .btn-x:focus-visible { outline: 0.5px solid red }');
  const bad = r.filter((x) => /outline\s*:\s*(none|0(px)?)(?![\w.-])/.test(x.body)).map((x) => x.selector);
  assert.deepEqual(bad, ['.btn-save:focus-visible', '.btn:focus-visible']);
  assert.ok(/outline-width\s*:\s*0(px)?(?![\w.-])/.test('.btn:focus-visible { outline-width: 0; }'));
});

test('3.2: the removal question draws its red button as btn-danger and its Cancel as plain btn', () => {
  const src = readFileSync(`${root}app/ConfirmDialog.tsx`, 'utf8');
  assert.match(src, /btn btn-danger/);
  assert.match(src, /className="btn"/);
});

// ---- 3.3 two heights; 3.4 shape; 3.6 focus ----
const BTN_SELECTOR = /(^|[\s>+~,])(button|a|label)?\.btn(?![\w-])|\.btn-(primary|save|danger|sm)(?![\w-])/;
/** Problems with button heights and kinds in a list of rules: a kind sets only colour names; a height is set only in the one base `.btn` rule and the one base `.btn-sm` rule, both outside any @media. */
export function buttonHeightProblems(ruleList) {
  const problems = [];
  const seen = { '.btn': 0, '.btn-sm': 0 };
  for (const r of ruleList) {
    for (const sel of selectors(r)) {
      if (!BTN_SELECTOR.test(sel) || sel.includes('::')) continue;
      const kindOnly = /^\.btn-(primary|save|danger)$/.test(sel);
      const d = decls(r.body);
      const sizeProps = Object.keys(d).filter((k) => /^(height|min-height|max-height)$/.test(k));
      if (kindOnly) {
        const nonVars = Object.keys(d).filter((k) => !k.startsWith('--'));
        if (nonVars.length) problems.push(`${sel} sets ${nonVars.join(', ')}: a kind sets only colour names`);
      } else if (sizeProps.length) {
        if (!/^\.btn(-sm)?$/.test(sel)) problems.push(`${sel} sets ${sizeProps.join(', ')}: heights belong to .btn and .btn-sm`);
        else if (r.media) problems.push(`${sel} sets ${sizeProps.join(', ')} inside ${r.media}: a height is set once, outside any breakpoint`);
        else if (++seen[sel] > 1) problems.push(`${sel} sets ${sizeProps.join(', ')} a second time: a height is set in one rule only`);
      }
    }
  }
  return problems;
}
test('3.3: the height detector fails a second .btn height and one inside a breakpoint', () => {
  const ok = '.btn { min-height: 32px } .btn-sm { min-height: 24px }';
  assert.deepEqual(buttonHeightProblems(cssRules(ok)), []);
  assert.equal(buttonHeightProblems(cssRules(ok + ' .btn { min-height: 48px }')).length, 1);
  assert.equal(buttonHeightProblems(cssRules(ok + ' @media (max-width: 700px) { .btn { min-height: 48px } }')).length, 1);
  assert.equal(buttonHeightProblems(cssRules(ok + ' .btn-sm { height: 10px }')).length, 1);
  assert.equal(buttonHeightProblems(cssRules(ok + ' .btn .x { height: 10px }')).length, 1);
});
test('3.3: a kind only sets colours; the two heights come from .btn and .btn-sm alone', () => {
  assert.deepEqual(buttonHeightProblems(rules), []);
  const base = decls(rules.find((r) => r.selector === '.btn').body);
  assert.match(base['min-height'], /var\(--btn-height\)/);
  const sm = decls(rules.find((r) => r.selector === '.btn-sm').body);
  assert.match(sm['min-height'], /var\(--btn-height-sm\)/);
  assert.match(tokens, /--btn-height:\s*32px/);
  assert.match(tokens, /--btn-height-sm:\s*24px/);
});

test('3.4: a button is --text-sm, weight 600, a 1px border, never wrapping', () => {
  const base = decls(rules.find((r) => r.selector === '.btn').body);
  assert.match(base['font-size'], /var\(--text-sm\)/);
  assert.equal(base['font-weight'], '600');
  assert.match(base.border, /^1px solid/);
  assert.equal(base['white-space'], 'nowrap');
  assert.match(base['border-radius'], /var\(--radius-btn\)/);
  const sm = decls(rules.find((r) => r.selector === '.btn-sm').body);
  assert.match(sm['font-size'], /var\(--text-xs\)/);
  const wraps = rules.filter((r) => selectors(r).some((s) => /(^|[\s>])(button)?\.btn(-sm|-primary|-save|-danger)?$/.test(s) || /^\.btn/.test(s)) && /white-space\s*:\s*(normal|wrap|pre-wrap)/.test(r.body));
  assert.deepEqual(wraps.map((r) => r.selector), [], 'a button rule lets the words wrap');
});

// A rule written for "<box> button" reaches a button that also carries .btn, so
// it can change its height, text, weight, border or wrapping without naming .btn.
// Every such rule found today is listed with whether the buttons it styles carry
// .btn; a new one fails until it is read and added here on purpose.
const BOX_BUTTON_RULES = [
  { selector: '.calendar-head button', why: 'EXCEPTION: the Teams month arrows are btn btn-sm; this rule makes their text 24px (not --text-xs) and them 26px tall (not 24px)' },
  { selector: '.project-tag-list button', why: 'EXCEPTION: the tag remove button is btn btn-danger; this rule makes its text 14.4px (not --text-sm)' },
  { selector: 'table.calendar td button', why: 'not a .btn: the calendar day cell (className calendar-day)' },
  { selector: 'table.calendar td.today button', why: 'not a .btn: the calendar day cell for today' },
  { selector: '.comment-editor .toolbar button:not(.link):not(.btn)', why: 'not a .btn: the comment toolbar buttons (the Preview / Back to Writing button is btn btn-sm preview-toggle and is left out by :not(.btn))' },
  { selector: '.emoji-list button, .comment-editor .toolbar .emoji-list button:not(.link)', why: 'not a .btn: the emoji picker choices' },
  { selector: '.emoji-list button:hover, .emoji-list button:focus-visible', why: 'not a .btn: the emoji picker choices, hover and focus colours' },
  { selector: 'table.calendar td button:hover', why: 'not a .btn: the calendar day cell, hover border colour' },
  { selector: '.site-video-spot > button', why: 'not a .btn: the video thumbnail button (a picture, no .btn class)' },
];
/** Rules for "<box> button" (a bare button after an ancestor) that set a height, text size, weight, border or wrapping. */
export function boxButtonRules(ruleList) {
  return ruleList.filter((r) => {
    const bare = selectors(r).some((s) => /\s(>\s*)?button(:[\w-]+(\([^)]*\))?)*$/.test(s) && !/\.btn/.test(s));
    return bare && /(^|;|\s)(height|min-height|max-height|font-size|font-weight|border[\w-]*|white-space)\s*:/.test(r.body);
  });
}
test('3.3/3.4: every "<box> button" rule that sets size, text, border or wrapping is read and listed', () => {
  const listed = new Set(BOX_BUTTON_RULES.map((e) => e.selector.replace(/\s+/g, ' ')));
  const unlisted = boxButtonRules(rules).map((r) => r.selector.replace(/\s+/g, ' ')).filter((s) => !listed.has(s));
  assert.deepEqual(unlisted, [], 'a new "<box> button" rule: read whether its buttons carry .btn, then list it in BOX_BUTTON_RULES');
  // bad example: a new rule is caught
  assert.equal(boxButtonRules(cssRules('.x button { font-size: 20px }')).length, 1);
  assert.equal(boxButtonRules(cssRules('.x button { color: red }')).length, 0);
});

test('3.6: no rule takes the focus ring off a button', () => {
  const problems = [];
  for (const r of rules) {
    for (const sel of selectors(r)) {
      if (!/\.btn|button/.test(sel) || !/focus/.test(sel + r.body) && !/outline/.test(r.body)) continue;
      if (/outline\s*:\s*(none|0(px)?)(?![\w.-])/.test(r.body) || /outline-style\s*:\s*none/.test(r.body) || /outline-width\s*:\s*0(px)?(?![\w.-])/.test(r.body)) problems.push(`${sel} removes the outline`);
    }
  }
  assert.deepEqual(problems, []);
  const ring = decls(rules.find((r) => r.selector === '.btn:focus-visible').body);
  assert.match(ring.outline, /^2px solid var\(--focus-ring-color\)/);
});

// ---- 4.1 / 4.2 / 4.3 / 4.5 the title row, headings ----
// Pages that draw their own <h1>, each held on purpose (docs/ALPHIRE_UX.md, Exceptions): the signed-out picture pages and Home's boxes keep their old title look, and the Tasks page puts its Launch AI Agents switch beside the title.
const OWN_H1 = {
  'app/forgot-password/page.tsx': 'signed-out picture page', 'app/register/page.tsx': 'signed-out picture page', 'app/reset-password/page.tsx': 'signed-out picture page', 'app/sign-in/page.tsx': 'signed-out picture page',
  'app/page.tsx': 'Home: its boxes and the signed-out landing keep their look', 'app/tasks/page.tsx': 'Tasks keeps its Launch AI Agents switch beside the title',
};
/** Every rule that sets the title's size or weight on a selector ending in h1, other than the one plain `h1` rule and the held looks. */
export function titleOverrides(ruleList) {
  return ruleList
    .filter((r) => (r.selector !== 'h1' || r.media) && /font-size|font-weight|(^|[;\s])font\s*:/.test(r.body) && !HELD_H1_LOOKS.some((h) => r.selector.includes(h)))
    .flatMap((r) => selectors(r))
    .filter((sel) => /(^|[\s>+~)])h1$/.test(sel));
}
// The held old looks (docs/ALPHIRE_UX.md, Exceptions): the signed-out picture pages, Home's boxes and published pages keep a smaller h1; the landing intro is a larger one.
const HELD_H1_LOOKS = [':where(.keeps-look, .landing, .home-page .dashboard) h1', '.landing-intro h1'];
// (matched against the whole rule head, since a comma inside :where() is not a second selector)
test('4.1: the title is the 24px, weight 800 h1, and no component draws its own h1 outside the title row', () => {
  const h1 = decls(rules.find((r) => r.selector === 'h1').body);
  assert.equal(h1['font-size'], 'var(--page-title-size)');
  assert.equal(h1['font-weight'], '800');
  assert.match(tokens, /--page-title-size:\s*var\(--text-2xl\)/);
  assert.match(tokens, /--text-2xl:\s*1\.5rem/);
  const own = elements.filter((e) => e.tag === 'h1' && !HELD(e.file) && !['app/TitleRow.tsx', 'app/InfoPage.tsx', ...Object.keys(OWN_H1)].includes(e.file));
  const where = own.map((e) => `${e.file}:${e.line}`);
  assert.deepEqual(where, [], 'an <h1> outside TitleRow: use the title row');
  assert.deepEqual(titleOverrides(rules), [], 'a rule resizes the title');
});

test('4.1: each own-title page in OWN_H1 still draws an <h1>', () => {
  for (const file of Object.keys(OWN_H1)) {
    assert.ok(elements.some((e) => e.file === file && e.tag === 'h1'), `${file} is named in OWN_H1 but draws no <h1> now: remove it`);
  }
});

test('4.1: the detector sees "main h1" and ".tasks-heading h1" resizing the title', () => {
  const bad = cssRules('main h1 { font-size: 3rem } .x h1 { font-weight: 400 } .tasks-heading h1 { margin: 0 } .landing-intro h1 { font-size: 2rem }');
  assert.deepEqual(titleOverrides(bad), ['main h1', '.x h1']);
  assert.deepEqual(titleOverrides(cssRules('@media (max-width: 600px) { h1 { font-size: 3rem } }')), ['h1']);
  assert.deepEqual(titleOverrides(cssRules('main h1 { font: 400 3rem serif }')), ['main h1']);
  assert.deepEqual(titleOverrides(cssRules('h1 { font-size: 1px }')), []);
});

test('4.2: a title is the bare name: no colon, arrow or dash in it, the trail carries the way down', () => {
  const problems = [];
  for (const el of elements) {
    if (el.tag !== 'TitleRow') continue;
    const t = literal(el.attrs.title);
    if (t !== null && /[:›»]|\s[-–—]\s/.test(t)) problems.push(`${el.file}:${el.line} title "${t}"`);
    const raw = el.attrs.title?.getText?.() ?? '';
    if (t === null && /`[^`]*[:›»][^`]*`/.test(raw)) problems.push(`${el.file}:${el.line} title ${raw}`);
  }
  assert.deepEqual(problems, []);
});

test('4.3: the line under the title is one paragraph, and a written-out one is at most 150 characters', () => {
  const row = readFileSync(`${root}app/TitleRow.tsx`, 'utf8');
  assert.equal((row.match(/page-desc/g) || []).length, 1, 'TitleRow draws more than one line under the title');
  const problems = [];
  for (const el of elements) {
    if (el.tag === 'TitleRow') {
      const d = literal(el.attrs.description);
      if (d !== null && d.length > 150) problems.push(`${el.file}:${el.line} description is ${d.length} characters`);
    }
    if (classes(el).includes('page-desc') && el.file !== 'app/TitleRow.tsx') problems.push(`${el.file}:${el.line} draws its own .page-desc: use TitleRow`);
  }
  assert.deepEqual(problems, []);
});

test('4.3: Comm\'s own line under the title (its mode help) is at most 150 characters', () => {
  const src = readFileSync(`${root}app/comm/commMode.ts`, 'utf8');
  const helps = [...src.matchAll(/\bhelp:\s*(["'`])([\s\S]*?)\1/g)].map((m) => m[2]);
  assert.ok(helps.length >= 2, 'the help strings were not found: update this check');
  for (const h of helps) assert.ok(h.length <= 150, `help is ${h.length} characters: "${h}"`);
});

test('4.5: headings are never spaced capitals or a pill, outside the held published pages', () => {
  const problems = [];
  for (const r of rules) {
    for (const sel of selectors(r)) {
      if (!/(^|[\s>])h[1-3]($|[.:\[\s])/.test(sel) && !/\.page-desc$/.test(sel)) continue;
      if (/keeps-look|landing|site|home-page|\.dashboard|evolution/.test(sel)) continue;
      const d = decls(r.body);
      if (/uppercase|capitalize/.test(d['text-transform'] || '')) problems.push(`${sel} sets capitals`);
      if (d['letter-spacing'] && d['letter-spacing'] !== 'normal' && d['letter-spacing'] !== '0') problems.push(`${sel} spaces the letters`);
      if (/999|50%|pill|--radius-pod|--radius-chip/.test(d['border-radius'] || '') || (d.background && d.padding && d['border-radius'])) problems.push(`${sel} draws the heading as a pill`);
    }
  }
  assert.deepEqual(problems, []);
});

// ---- 5.1 / 5.3 tabs ----
/** What is inside a tab bar (a JSX element) that is not a link: every element drawn in it must be a Link or an <a> with an href; elements inside a link (an icon, a badge) are fine. */
export function tabProblems(navElement) {
  const problems = [];
  const visit = (n) => {
    if (ts.isJsxElement(n) || ts.isJsxSelfClosingElement(n)) {
      const open = ts.isJsxElement(n) ? n.openingElement : n;
      const tag = open.tagName.getText();
      const hasHref = open.attributes.properties.some((a) => ts.isJsxAttribute(a) && a.name.getText() === 'href');
      if (!['Link', 'a'].includes(tag) || !hasHref) problems.push(`<${tag}> in a tab bar is not a link with an href`);
      return;
    }
    ts.forEachChild(n, visit);
  };
  if (ts.isJsxElement(navElement)) for (const c of navElement.children) visit(c);
  return problems;
}
test('5.3: the tab detector fails a span with a role, a div with a click and a link with no href', () => {
  const nav = (inner) => {
    const sf = ts.createSourceFile('x.tsx', `const a = <nav className="tabs">${inner}</nav>;`, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
    return jsxElements(sf).find((e) => e.tag === 'nav').node.parent;
  };
  assert.equal(tabProblems(nav('<Link href="/a">A</Link><a href="/b">B</a>')).length, 0);
  assert.equal(tabProblems(nav('{items.map((p) => <Link key={p} href={p}>{p}</Link>)}')).length, 0);
  assert.equal(tabProblems(nav('<span role="link">A</span>')).length, 1);
  assert.equal(tabProblems(nav('<div onClick={f}>A</div>')).length, 1);
  assert.equal(tabProblems(nav('<Link>A</Link>')).length, 1);
});
test('5.1 and 5.3: a tab bar is a nav of links on its own row under the title, reachable by keyboard', () => {
  const bars = elements.filter((e) => classes(e).includes('tabs'));
  assert.ok(bars.length >= 2, 'the Game and Comm tab bars were not found');
  for (const b of bars) {
    assert.equal(b.tag, 'nav', `${b.file}:${b.line}: a tab bar is a <nav>`);
    assert.ok(b.attrs['aria-label'], `${b.file}:${b.line}: name the tab bar (aria-label)`);
  }
  const tabs = decls(rules.find((r) => r.selector === '.tabs').body);
  assert.match(tabs.display, /flex/);
  assert.match(tabs['border-bottom'], /2px solid/, 'the bar keeps its line under the row');
  assert.ok(tabs.margin, 'the bar keeps a gap under it');
  // tabs are real links (never a div with a click) and nothing takes them out of the Tab order or hides their ring
  for (const f of ['app/game/GameMenu.tsx', 'app/comm/CommScreen.tsx']) {
    const src = readFileSync(`${root}${f}`, 'utf8');
    assert.doesNotMatch(src, /tabIndex=\{?["']?-1/, `${f}: a tab is taken out of the Tab order`);
    assert.match(src, /aria-current/, `${f}: the open tab says so`);
  }
  for (const b of bars) assert.deepEqual(tabProblems(b.node.parent), [], `${b.file}:${b.line}`);
  const bad = rulesFor(/\.tabs/).filter((r) => /outline\s*:\s*(none|0(px)?)(?![\w.-])|display\s*:\s*none|pointer-events\s*:\s*none/.test(r.body)).map((r) => r.selector);
  assert.deepEqual(bad, []);
});

// ---- 6.4 / 6.5 form boxes ----
/** Class names put on an <input>, <select> or <textarea> anywhere in the source (published pages and the editor are held). */
const BOX_CLASSES = new Set(elements.filter((e) => ['input', 'select', 'textarea'].includes(e.tag) && !HELD(e.file)).flatMap((e) => classes(e)).filter((c) => /^[\w-]+$/.test(c)));
/** Does the selector's last part name one of those classes, such as `.task .points`? */
export function endsInBoxClass(sel, boxClasses = BOX_CLASSES) {
  const last = sel.split(/[\s>+~]+/).pop();
  return [...last.matchAll(/\.([\w-]+)/g)].some((m) => boxClasses.has(m[1]));
}
test('6.4: a rule for a class put on a box is read as a rule for a box', () => {
  assert.equal(endsInBoxClass('.task .points', new Set(['points'])), true);
  assert.equal(endsInBoxClass('.task .points-note', new Set(['points'])), false);
  assert.equal(endsInBoxClass('.points .other', new Set(['points'])), false);
  assert.ok(BOX_CLASSES.has('points'), 'the Tasks points box was not found: update this check');
});
const FIELD_SELECTOR = /(^|[\s>,])(input|select|textarea)([.:\[#\s>]|$)|\b(input|select|textarea)\b/;
// A box that fills the width of what holds it, on purpose: each is named with its reason.
const FILLS_ITS_HOLDER = [
  { selector: 'textarea', why: 'the plain element rule: published pages, the editor and the signed-out pages keep it, and so do Details on Proposals, Description on Teams, Notes on Meetings and Short Bio on Profile, which have no width class and fill their form' },
  { selector: '.add textarea', why: 'the Add Task box\'s Details fills its folded box' },
  { selector: '.task .col-title input', why: 'a box in a table row fills its column (in-row boxes keep their own sizes, WC-385)' },
  { selector: '.task .points', why: 'the points box in a table row fills its column (WC-385)' },
  { selector: '.task select', why: 'a box in a table row fills its column (WC-385)' },
  { selector: '.filters input[type="search"]', why: 'the search box fills the filter bar and is capped by --field-w-long in the form-box block' },
  { selector: '.rule-cell-inner > input', why: 'a box in a scoring-rule cell fills its cell (WC-385)' },
  { selector: '.rule-cell-inner > textarea', why: 'a box in a scoring-rule cell fills its cell (WC-385)' },
  { selector: '.quiz-question-box > input', why: 'a box in a quiz question\'s own panel fills the panel' },
  { selector: '.quiz-question-box > select', why: 'a box in a quiz question\'s own panel fills the panel' },
  { selector: '.word-cloud-words textarea', why: 'the word list is a text box that fills its panel' },
  { selector: 'dialog.text-dialog textarea', why: 'the Edit Text box is the dialog\'s whole point and the dialog is as wide as its words' },
  { selector: 'dialog.link-dialog input', why: 'one box in a small dialog, with its own min-width' },
];
/** Is the selector still in the stylesheet with width: 100%? */
export function fillsItsHolder(ruleList, selector) {
  return ruleList.some((r) => selectors(r).includes(selector) && decls(r.body).width === '100%');
}
test('6.4: the stale-name detector fails a name that no longer sets width: 100%', () => {
  const r = cssRules('.a input { width: 100% } .b input { width: 20rem }');
  assert.equal(fillsItsHolder(r, '.a input'), true);
  assert.equal(fillsItsHolder(r, '.b input'), false);
  assert.equal(fillsItsHolder(r, '.gone input'), false);
});
test('6.4: no box is width: 100% unless it is named here with its reason; the others use w-number, w-short or w-long', () => {
  const problems = [];
  for (const r of rules) {
    for (const sel of selectors(r)) {
      const d = decls(r.body);
      if (!/^100%$/.test(d.width || '') || !(FIELD_SELECTOR.test(sel) || endsInBoxClass(sel))) continue;
      if (/\.site|\.keeps-look|\.landing|\.builder|\.module|\.editor/.test(sel)) continue; // held published pages, editor, signed-out pages
      if (!FILLS_ITS_HOLDER.some((e) => e.selector === sel)) problems.push(`${sel} is width: 100%`);
    }
  }
  assert.deepEqual(problems, [], 'size the box with w-number, w-short or w-long, or name it in FILLS_ITS_HOLDER with its reason');
  for (const e of FILLS_ITS_HOLDER) assert.ok(fillsItsHolder(rules, e.selector), `${e.selector} is named in FILLS_ITS_HOLDER but no longer sets width: 100%: remove it`);
  const inline = elements.filter((e) => ['input', 'select', 'textarea'].includes(e.tag) && /width\s*:\s*['"]?100%/.test(e.attrs.style?.getText?.() ?? '') && !HELD(e.file)).map((e) => `${e.file}:${e.line}`);
  assert.deepEqual(inline, [], 'a box with style width 100%');
  const widths = Object.fromEntries(['number', 'short', 'long'].map((k) => [k, rules.some((r) => selectors(r).some((s) => s.includes(`.w-${k}`)))]));
  assert.deepEqual(widths, { number: true, short: true, long: true });
  const used = new Set(elements.flatMap((e) => classes(e)).filter((c) => /^w-(number|short|long)$/.test(c)));
  assert.ok(used.has('w-short') && used.has('w-long'), `boxes no longer use the width classes: ${[...used].join(', ')}`);
});

test('6.5: the shared box rule holds the style, and no width class changes it', () => {
  const shared = rules.find((r) => r.selector.startsWith(':where(main:not(.keeps-look)) :is(input:not('));
  assert.ok(shared, 'the shared form-box rule moved: update this check');
  const d = decls(shared.body);
  assert.match(d.border, /^1px solid var\(--border-light\)/);
  assert.match(d['border-radius'], /var\(--radius-input\)/);
  assert.match(d.padding, /var\(--field-pad-y\) var\(--field-pad-x\)/);
  assert.match(d.background, /var\(--bg-input\)/);
  const problems = [];
  for (const r of rules) {
    for (const sel of selectors(r)) {
      if (!/\.w-(number|short|long)/.test(sel)) continue;
      const bad = Object.keys(decls(r.body)).filter((k) => k !== 'width' && k !== 'min-width' && k !== 'max-width');
      if (bad.length) problems.push(`${sel} sets ${bad.join(', ')}: a width class only sets the width`);
    }
  }
  assert.deepEqual(problems, []);
  const noRing = rulesFor(/input|select|textarea/).filter((r) => /:focus/.test(r.selector) && /outline\s*:\s*(none|0(px)?)(?![\w.-])/.test(r.body)).map((r) => r.selector);
  assert.deepEqual(noRing, [], 'a box loses its focus ring');
});

// ---- 8.7 sorting ----
test('8.7: a sort heading is a button with aria-sort, and its focus ring is never removed', () => {
  const src = readFileSync(`${root}app/SortHeading.tsx`, 'utf8');
  assert.match(src, /<button/);
  assert.match(src, /aria-sort/);
  const bad = rulesFor(/\.sort|th|\[aria-sort/).filter((r) => selectors(r).some((s) => /sort/.test(s)) && /outline\s*:\s*(none|0(px)?)(?![\w.-])/.test(r.body)).map((r) => r.selector);
  assert.deepEqual(bad, []);
  const base = rules.find((r) => /^input:focus-visible/.test(r.selector));
  assert.ok(base && /button:focus-visible/.test(base.selector), 'buttons lose their shared focus ring');
});

// ---- 9.1 / 9.2 / 9.3 dialogs ----
// Dialogs that keep a fixed width on purpose, each with its reason (docs/ALPHIRE_UX.md, Exceptions); not changed here.
const FIXED_WIDTH_DIALOGS = [
  { selector: 'dialog.points-dialog', why: 'the points breakdown is a fixed 44rem panel that scrolls inside' },
  { selector: 'dialog.evolution-full', why: 'the full-size evolution picture needs the room, up to 80rem' },
  { selector: 'dialog.explore-dialog', why: 'the explorer fills the screen (100vw minus a margin)' },
];
/** Dialog rules whose width is not max-content, fit-content or auto, and are not named as exceptions. */
export function dialogWidthProblems(ruleList, allowed = FIXED_WIDTH_DIALOGS) {
  const problems = [];
  for (const r of ruleList) {
    for (const sel of selectors(r)) {
      if (!/^dialog\b[^ ]*$/.test(sel) && !/^main:not\(\.keeps-look\) dialog$/.test(sel)) continue;
      if (sel.includes('::')) continue;
      const w = decls(r.body).width;
      if (w && !/^(max-content|fit-content|auto)\b/.test(w) && !allowed.some((e) => e.selector === sel)) problems.push(`${sel} is ${w} wide`);
    }
  }
  return problems;
}
test('9.1: a dialog is as wide as its words: width is max-content, fit-content or auto, unless named in FIXED_WIDTH_DIALOGS', () => {
  assert.deepEqual(dialogWidthProblems(rules), [], 'let the words set the width, or name the dialog in FIXED_WIDTH_DIALOGS with its reason');
  for (const e of FIXED_WIDTH_DIALOGS) {
    const w = rules.filter((r) => selectors(r).includes(e.selector)).map((r) => decls(r.body).width).find(Boolean);
    assert.ok(w && !/^(max-content|fit-content|auto)\b/.test(w), `${e.selector} is named in FIXED_WIDTH_DIALOGS but no longer has a fixed width: remove it`);
  }
  const confirm = decls(rules.find((r) => r.selector === 'dialog.confirm-dialog').body);
  assert.match(confirm.width, /max-content/);
  assert.match(confirm['max-width'], /75vw/);
});

test('9.1: the detector sees min(), calc() and a bare size', () => {
  const r = cssRules('dialog.a { width: min(30rem, 90vw) } dialog.b { width: calc(100vw - 2rem) } dialog.c { width: 900px } dialog.d { width: max-content } dialog.e { width: fit-content }');
  assert.deepEqual(dialogWidthProblems(r, []), ['dialog.a is min(30rem, 90vw) wide', 'dialog.b is calc(100vw - 2rem) wide', 'dialog.c is 900px wide']);
  assert.deepEqual(dialogWidthProblems(r, [{ selector: 'dialog.a' }]).length, 2);
});

test('9.2: a form in a dialog never scrolls sideways', () => {
  const r = rules.find((x) => x.selector === 'main:not(.keeps-look) dialog form');
  assert.ok(r, 'the shared dialog-form rule moved: update this check');
  const d = decls(r.body);
  assert.equal(d['max-width'], '100%');
  assert.doesNotMatch(d.overflow + (d['overflow-x'] || ''), /scroll|auto/);
  const bad = rules.filter((x) => selectors(x).some((s) => /dialog/.test(s) && /form/.test(s)) && /overflow(-x)?\s*:\s*(scroll|auto)/.test(x.body)).map((x) => x.selector);
  assert.deepEqual(bad, []);
  const dialogsScrollingSideways = rulesFor(/^dialog\b/).filter((x) => /overflow(-x)?\s*:\s*(scroll|auto)/.test(x.body) && /overflow-x/.test(x.body)).map((x) => x.selector);
  assert.deepEqual(dialogsScrollingSideways, []);
});

test('9.3: a dialog box is on the box background, with the corner ×; the removal question holds Escape and its ×', () => {
  const confirm = decls(rules.find((r) => r.selector === 'dialog.confirm-dialog').body);
  assert.match(confirm['--surface'], /var\(--level-1\)/);
  assert.match(confirm.background, /var\(--surface\)/);
  const src = readFileSync(`${root}app/ConfirmDialog.tsx`, 'utf8');
  assert.match(src, /DialogClose/);
  assert.match(src, /showModal/, 'a modal dialog closes on Escape');
  const painted = rulesFor(/^dialog\b/).filter((r) => selectors(r).some((s) => /^dialog\.[\w-]+$/.test(s)) && decls(r.body).background).map((r) => `${r.selector}: ${decls(r.body).background}`);
  const wrong = painted.filter((p) => !/var\(--(level-\d|bg-page|surface|field)/.test(p.split(': ')[1]));
  assert.deepEqual(wrong, [], 'a dialog is painted with a colour that is not a box level');
});

// ---- 10.4 layout never lives only inside a breakpoint ----
const LAYOUT_PROPS = ['display', 'grid-template-columns', 'flex-direction', 'position'];
test('10.4: a layout property set inside a breakpoint is also set outside any, for the same selector', () => {
  const outside = new Set(rules.filter((r) => !r.media).flatMap((r) => selectors(r).flatMap((s) => Object.keys(decls(r.body)).map((k) => `${s}|${k}`))));
  const problems = [];
  for (const r of rules) {
    if (!/@media \((min|max)-width/.test(r.media)) continue;
    for (const sel of selectors(r)) {
      for (const k of Object.keys(decls(r.body))) {
        if (!LAYOUT_PROPS.includes(k)) continue;
        if (!outside.has(`${sel}|${k}`) && !LAYOUT_ONLY_IN_BREAKPOINT.some((e) => e.selector === sel && e.property === k)) problems.push(`${sel} sets ${k} only inside ${r.media}`);
      }
    }
  }
  assert.deepEqual(problems, [], 'set the layout outside the breakpoint, or name it in LAYOUT_ONLY_IN_BREAKPOINT with its reason');
  for (const e of LAYOUT_ONLY_IN_BREAKPOINT) {
    assert.ok(rules.some((r) => /@media/.test(r.media) && selectors(r).includes(e.selector) && e.property in decls(r.body)), `${e.selector} ${e.property} is listed but no longer in a breakpoint: remove it`);
  }
});
// Layout that is a wide-screen addition to a plain stacked screen: the stack is the browser's own default (block, or one grid column), so nothing is missing below the breakpoint.
const LAYOUT_ONLY_IN_BREAKPOINT = [
  { selector: '.task.head .col-parent', property: 'display', why: 'hides a column the phone has no room for; the wide screen is the plain default' },
  { selector: '.task.head .col-actions', property: 'display', why: 'hides a column the phone has no room for; the wide screen is the plain default' },
  { selector: '.brand span', property: 'display', why: 'hides the header name on the narrowest phones; the header is held (docs/ALPHIRE_UX.md, Exceptions)' },
  { selector: '.chat-window.showing-list .chat-conversation > :not(.chat-top-row)', property: 'display', why: 'a phone shows the list or the conversation, one at a time; wide screens show both by default' },
  { selector: '.chat-top-row', property: 'flex-direction', why: 'stacks the top row on a phone; the wide row is the default' },
  { selector: '.chat-dates', property: 'flex-direction', why: 'stacks the dates on a phone; the wide row is the default' },
  { selector: '.chat-window.showing-conversation .chat-list', property: 'display', why: 'a phone shows the list or the conversation, one at a time; wide screens show both by default' },
  { selector: '.table-search .line > label:first-child', property: 'position', why: 'hides the search label off-screen on the narrowest phones; the filter bar stays one row' },
  { selector: 'table.rule-table', property: 'display', why: 'the Game rules table stacks into cards on a phone (WC-409); the wide table is the browser default' },
  { selector: 'table.rule-table tbody', property: 'display', why: 'the Game rules table stacks into cards on a phone (WC-409); the wide table is the browser default' },
  { selector: 'table.rule-table tr', property: 'display', why: 'the Game rules table stacks into cards on a phone (WC-409); the wide table is the browser default' },
  { selector: 'table.rule-table td', property: 'display', why: 'the Game rules table stacks into cards on a phone (WC-409); the wide table is the browser default' },
  { selector: 'table.rule-table thead', property: 'display', why: 'the Game rules table stacks into cards on a phone (WC-409); the wide table is the browser default' },
  { selector: 'table.rule-table tr.rule-row[hidden]', property: 'display', why: 'the Game rules table stacks into cards on a phone (WC-409); the wide table is the browser default' },
  { selector: 'table.rule-table td[class*="col-"]::before', property: 'display', why: 'the Game rules table stacks into cards on a phone (WC-409); the wide table is the browser default' },
  { selector: 'table.messages', property: 'display', why: 'the Comm messages table stacks into cards on a phone (WC-409); the wide table is the browser default' },
  { selector: 'table.messages tbody', property: 'display', why: 'the Comm messages table stacks into cards on a phone (WC-409); the wide table is the browser default' },
  { selector: 'table.messages tr', property: 'display', why: 'the Comm messages table stacks into cards on a phone (WC-409); the wide table is the browser default' },
  { selector: 'table.messages td', property: 'display', why: 'the Comm messages table stacks into cards on a phone (WC-409); the wide table is the browser default' },
  { selector: 'table.messages thead', property: 'display', why: 'the Comm messages table stacks into cards on a phone (WC-409); the wide table is the browser default' },
  { selector: 'table.messages td[class*="col-"]::before', property: 'display', why: 'the Comm messages table stacks into cards on a phone (WC-409); the wide table is the browser default' },
];

// ---- 10.6 real buttons and links; images have alt text ----
test('10.6: an <img> has alt text; nothing clickable is a div or span; a link has an address', () => {
  const problems = [];
  for (const el of elements) {
    if (el.tag === 'img' && !('alt' in el.attrs)) problems.push(`${el.file}:${el.line} <img> has no alt`);
    if (['div', 'span', 'li', 'td', 'p'].includes(el.tag) && 'onClick' in el.attrs && !('role' in el.attrs)) problems.push(`${el.file}:${el.line} <${el.tag}> is clickable with no role: use a <button>`);
    if (el.tag === 'a' && !('href' in el.attrs) && !('role' in el.attrs)) problems.push(`${el.file}:${el.line} <a> has no href: use a <button>`);
  }
  assert.deepEqual(problems, []);
});

test('10.6: the detector sees a bad img and a clickable div', () => {
  const sf = ts.createSourceFile('x.tsx', 'const a = <div onClick={f}><img src="x" /></div>;', ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const els = jsxElements(sf);
  assert.ok(els.some((e) => e.tag === 'img' && !('alt' in e.attrs)));
  assert.ok(els.some((e) => e.tag === 'div' && 'onClick' in e.attrs));
});
