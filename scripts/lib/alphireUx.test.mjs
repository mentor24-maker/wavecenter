// WaveCenter follows the Alphire UX base values (WC-381, docs/ALPHIRE_UX.md).
// Four things are held here, all of them part of `npm run verify`:
//   1. app/alphire-tokens.css is the copy that was taken, never edited by hand:
//      it matches a recorded commit and SHA-256 fingerprint, and each shared
//      value matches the recorded list, so a changed value is named;
//   2. every look name (a colour, the font, a corner) has WaveCenter's own
//      value in light mode and in dark mode, and nothing else shared is
//      redefined;
//   3. each text and background pair, on every box level it is used on, is
//      readable (4.5 to 1);
//   4. no rule writes a colour out: colours live in the value groups only.
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
const read = (file) => readFileSync(`${root}${file}`, 'utf8');

// Where app/alphire-tokens.css came from. CI cannot read the private
// alphire-ux repository, so the copy is held to this commit and fingerprint.
// docs/ALPHIRE_UX.md says how to take a newer copy.
export const COPIED_FROM = {
  repository: 'mentor24-maker/alphire-ux',
  file: 'css/tokens.css',
  commit: 'd03515eb1773cc85c1942c10d14fb812ac00572a',
  sha256: 'ba03af6dc9ce4d5cd0ac2169c71eabcc2b1a55e44ed0b6a65418ca13b056be3b',
};

// The shared names WaveCenter gives its own value: every colour, the font and
// the corners (Dane, 2026-12-25: "let each app keep its own colors").
export const LOOK_COLOURS = [
  '--ink-primary', '--ink-secondary', '--ink-muted', '--ink-warning', '--link-ink',
  '--border-light', '--border-strong', '--border-black',
  '--bg-page', '--bg-surface', '--bg-input', '--bg-hover',
  '--status-ok', '--status-ok-bg', '--status-ok-ink', '--status-warn', '--status-warn-bg',
  '--focus-ring-color', '--tab-selected', '--mark-bg',
  '--btn-text', '--btn-green', '--btn-green-hover', '--btn-green-disabled',
  '--btn-blue', '--btn-blue-hover', '--btn-blue-disabled',
  '--btn-danger-flat', '--btn-danger-flat-hover', '--btn-danger-flat-disabled',
  '--btn-secondary-disabled-ink',
  '--message-success', '--message-error', '--message-info',
  '--table-head-bg', '--table-head-ink', '--table-filter-bg', '--table-filter-ink',
];
export const LOOK_OTHER = ['--font-sans', '--radius-sm', '--radius-input', '--radius-btn', '--radius-container'];
const LOOK = new Set([...LOOK_COLOURS, ...LOOK_OTHER]);

const LEVELS = ['--level-0', '--level-1', '--level-2', '--level-3'];

/** CSS without its comments. */
const bare = (css) => css.replace(/\/\*[\s\S]*?\*\//g, '');
const tidy = (v) => v.replace(/\s+/g, ' ').trim();

/**
 * Every declaration in a stylesheet, as { block, name, value }. `block` is
 * 'root' for a top-level `:root` rule, 'dark-root' for `:root` inside the dark
 * `prefers-color-scheme` rule, and 'rule' for anything else.
 */
export function declarations(css) {
  const text = bare(css);
  const found = [];
  const stack = [];
  let buf = '';
  const blockOf = () => {
    const rules = stack.filter((s) => !s.startsWith('@'));
    const media = stack.filter((s) => s.startsWith('@'));
    if (rules.length === 1 && rules[0] === ':root') {
      if (media.length === 0) return 'root';
      if (media.length === 1 && /prefers-color-scheme:\s*dark/.test(media[0])) return 'dark-root';
    }
    return 'rule';
  };
  const flush = () => {
    let depth = 0; let from = 0; let q = null;
    const parts = [];
    for (let i = 0; i < buf.length; i += 1) {
      const c = buf[i];
      if (q) { if (c === q) q = null; continue; }
      if (c === '"' || c === "'") q = c;
      else if (c === '(') depth += 1;
      else if (c === ')') depth -= 1;
      else if (c === ';' && depth === 0) { parts.push(buf.slice(from, i)); from = i + 1; }
    }
    parts.push(buf.slice(from));
    for (const part of parts) {
      const at = part.indexOf(':');
      if (at < 0 || !part.trim()) continue;
      found.push({ block: blockOf(), selector: stack.filter((s) => !s.startsWith('@')).join(' '), name: part.slice(0, at).trim(), value: tidy(part.slice(at + 1)) });
    }
    buf = '';
  };
  for (let i = 0; i < text.length; i += 1) {
    const c = text[i];
    if (c === '"' || c === "'") { const end = text.indexOf(c, i + 1); buf += text.slice(i, end + 1); i = end; continue; }
    if (c === '{') { stack.push(tidy(buf)); buf = ''; } else if (c === '}') { flush(); stack.pop(); } else buf += c;
  }
  return found;
}

const sharedCss = read('app/alphire-tokens.css');
const ownCss = read('app/globals.css');
const shared = declarations(sharedCss).filter((d) => d.name.startsWith('--'));
const own = declarations(ownCss);

// The look names that point at another name and are set again on every element
// (the `*` rule in app/globals.css), so each element works them out from its own
// --surface, --accent, --line, --muted and --error, as a nested box needs.
const repointed = new Set(own.filter((d) => d.selector === '*' && d.name.startsWith('--')).map((d) => d.name));

/**
 * A value with its var(--x) resolved the way a browser does. A name set on
 * :root that points at another name is worked out once, at the root, from the
 * root values; a box that sets --surface (or --accent...) again does not change
 * it. Only the names the `*` rule sets are worked out again on each element,
 * from what `ctx` (the box's own settings) says. `ctx` values are worked out at
 * the root, as a box's declarations are, then inherited.
 */
export function resolver(mode, ctx = {}) {
  const table = new Map();
  for (const d of shared) table.set(d.name, d.value);
  for (const d of own) if (d.block === 'root' && d.name.startsWith('--')) table.set(d.name, d.value);
  if (mode === 'dark') for (const d of own) if (d.block === 'dark-root' && d.name.startsWith('--')) table.set(d.name, d.value);
  const star = new Map(own.filter((d) => d.selector === '*' && d.name.startsWith('--')).map((d) => [d.name, d.value]));
  const sub = (value, lookup, seen) => value.replace(/var\(\s*(--[\w-]+)\s*(?:,\s*([^()]*(?:\([^()]*\)[^()]*)*))?\)/g, (_, name, fallback) => {
    if (seen.includes(name)) throw new Error(`${name} refers to itself`);
    const raw = lookup(name);
    if (raw === undefined) {
      if (fallback !== undefined) return sub(fallback, lookup, seen);
      throw new Error(`${name} has no value`);
    }
    return raw.resolved ?? sub(raw.text, raw.lookup ?? lookup, [...seen, name]);
  });
  // At the root: every name from the root table.
  const atRoot = (name) => (table.has(name) ? { text: table.get(name), lookup: atRoot } : undefined);
  // On the element: names the box set (worked out at the root), then the `*` names (worked out here), then the root's own.
  const boxed = new Map(Object.entries(ctx).map(([n, v]) => [n, sub(v, atRoot, [])]));
  const onElement = (name) => {
    if (boxed.has(name)) return { resolved: boxed.get(name) };
    if (star.has(name)) return { text: star.get(name), lookup: onElement };
    if (table.has(name)) return { resolved: sub(table.get(name), atRoot, [name]) };
    return undefined;
  };
  return (name) => {
    const found = onElement(name);
    if (!found) throw new Error(`${name} has no value in ${mode} mode`);
    return found.resolved ?? sub(found.text, onElement, [name]);
  };
}

const channel = (n) => { const v = n / 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
function luminance(hex) {
  const n = parseInt(hex.slice(1), 16);
  return 0.2126 * channel((n >> 16) & 255) + 0.7152 * channel((n >> 8) & 255) + 0.0722 * channel(n & 255);
}
export function contrast(a, b) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}
const isHex = (v) => /^#[0-9a-f]{6}$/i.test(v);

test('the shared values are the copy that was taken, not edited by hand', () => {
  const now = crypto.createHash('sha256').update(readFileSync(`${root}app/alphire-tokens.css`)).digest('hex');
  const recorded = JSON.parse(read('scripts/lib/alphireUx.recorded.json'));
  const current = Object.fromEntries(shared.map((d) => [d.name, d.value]));
  const named = [];
  for (const name of new Set([...Object.keys(recorded), ...Object.keys(current)])) {
    if (recorded[name] !== current[name]) named.push(`${name}: recorded ${recorded[name] ?? '(none)'}, now ${current[name] ?? '(none)'}`);
  }
  assert.deepEqual(named, [], 'a shared value changed; app/alphire-tokens.css is never edited here (docs/ALPHIRE_UX.md says how to take a newer copy)');
  assert.equal(now, COPIED_FROM.sha256,
    `app/alphire-tokens.css is not ${COPIED_FROM.repository}'s ${COPIED_FROM.file} at ${COPIED_FROM.commit}`);
});

test('the shared values load before WaveCenter\'s own', () => {
  const layout = read('app/layout.tsx');
  const a = layout.indexOf('import "./alphire-tokens.css"');
  const b = layout.indexOf('import "./globals.css"');
  assert.ok(a >= 0 && b > a, 'app/layout.tsx imports app/alphire-tokens.css before app/globals.css');
});

test('WaveCenter redefines only the look names, and every one of them', () => {
  const sharedNames = new Set(shared.map((d) => d.name));
  for (const name of LOOK) assert.ok(sharedNames.has(name), `${name} is a shared name`);
  const ownBase = own.filter((d) => d.block !== 'rule' && d.name.startsWith('--'));
  const redefined = [...new Set(ownBase.map((d) => d.name).filter((n) => sharedNames.has(n)))];
  assert.deepEqual(redefined.filter((n) => !LOOK.has(n)), [], 'only the look names may be given WaveCenter\'s own value');
  assert.deepEqual([...LOOK].filter((n) => !redefined.includes(n)), [], 'every look name needs a value of WaveCenter\'s own');
  // Elsewhere only the `*` rule may set a shared name, and only a look name that points at another name.
  const rules = own.filter((d) => d.block === 'rule' && d.name.startsWith('--') && sharedNames.has(d.name)
    && !(d.selector === '*' && /^var\(--[\w-]+\)$/.test(d.value)
      && (LOOK.has(d.name) || shared.find((s) => s.name === d.name)?.value === d.value)));
  assert.deepEqual(rules.map((d) => `${d.selector}: ${d.name}`), [], 'a shared name is set in :root only (a look name that points at another may also be set again in the `*` rule)');
});

test('every look name has a value in light mode and in dark mode', () => {
  for (const mode of ['light', 'dark']) {
    const value = resolver(mode);
    for (const name of LOOK_COLOURS) assert.ok(isHex(value(name)), `${name} in ${mode} mode is ${value(name)}, not a colour`);
    assert.match(value('--font-sans'), /system-ui/, `--font-sans in ${mode} mode`);
    for (const name of LOOK_OTHER.slice(1)) assert.match(value(name), /^\d*\.?\d+(px|rem)$/, `${name} in ${mode} mode is ${value(name)}`);
  }
});

// A look name that is meant to be the same colour in both modes, so it has no
// dark value of its own (each with why).
export const SAME_IN_BOTH_MODES = {
  '--table-head-bg': 'the dark blue heading bar is Dane\'s own choice and keeps its colour in dark mode',
  '--table-head-ink': 'white text on that same bar in both modes',
};

/** Whether a name has a dark-mode value: its own, or by pointing at a name that has one. */
function hasDarkValue(name, seen = []) {
  if (seen.includes(name)) return false;
  if (own.some((d) => d.block === 'dark-root' && d.name === name)) return true;
  const light = own.find((d) => d.block === 'root' && d.name === name);
  const pointer = light && light.value.match(/^var\(\s*(--[\w-]+)\s*\)$/);
  return pointer ? hasDarkValue(pointer[1], [...seen, name]) : false;
}

test('a look name that points at --surface, --accent, --line, --muted or --error follows the box it is in', () => {
  const follows = ['--surface', '--accent', '--line', '--muted', '--error'];
  const missing = [];
  for (const d of own.filter((x) => x.block === 'root' && LOOK.has(x.name))) {
    const m = d.value.match(/^var\(\s*(--[\w-]+)\s*\)$/);
    if (m && follows.includes(m[1]) && !repointed.has(d.name)) missing.push(`${d.name} -> ${m[1]}`);
  }
  // A shared name that points (through any chain) at a name the `*` rule sets again must be set there too.
  const sharedValue = new Map(shared.map((d) => [d.name, d.value]));
  for (let grew = true; grew;) {
    grew = false;
    for (const [name, value] of sharedValue) {
      const m = value.match(/^var\(\s*(--[\w-]+)\s*\)$/);
      if (m && repointed.has(m[1]) && !repointed.has(name)) { missing.push(`${name} -> ${m[1]} (shared)`); repointed.add(name); grew = true; }
    }
  }
  assert.deepEqual(missing, [], 'add these to the `*` rule in app/globals.css so a box that sets --surface, --accent, --line, --muted or --error gives the right colour');
  // The boxes that set them again, measured as the browser does.
  for (const mode of ['light', 'dark']) {
    const nested = resolver(mode, { '--surface': 'var(--level-2)' });
    assert.equal(nested('--bg-surface'), nested('--level-2'), `${mode}: --bg-surface in a level 2 box`);
    assert.equal(nested('--btn-secondary-bg'), nested('--level-2'), `${mode}: --btn-secondary-bg in a level 2 box`);
    const add = resolver(mode, { '--surface': 'var(--add-bg)', '--accent': 'var(--add-accent)', '--line': 'var(--add-line)' });
    assert.equal(add('--link-ink'), add('--add-accent'), `${mode}: --link-ink in the Add Task box`);
    assert.equal(add('--border-light'), add('--add-line'), `${mode}: --border-light in the Add Task box`);
    const home = resolver(mode, { '--muted': 'var(--home-muted)', '--accent': 'var(--home-accent)', '--error': 'var(--home-error)' });
    assert.equal(home('--ink-secondary'), home('--home-muted'), `${mode}: --ink-secondary on Home`);
    assert.equal(home('--link-ink'), home('--home-accent'), `${mode}: --link-ink on Home`);
    assert.equal(home('--btn-danger-flat'), home('--home-error'), `${mode}: --btn-danger-flat on Home`);
    assert.equal(home('--ink-error'), home('--home-error'), `${mode}: --ink-error on Home`);
  }
});

test('every look name has a dark value of its own, or points at one', () => {
  const missing = LOOK_COLOURS.filter((n) => !(n in SAME_IN_BOTH_MODES) && !hasDarkValue(n));
  assert.deepEqual(missing, [], 'these look names have no dark-mode value (give one in the dark :root block of app/globals.css, or list it in SAME_IN_BOTH_MODES with why)');
});

const ON_SURFACE = ['--ink-primary', '--ink-secondary', '--ink-muted', '--ink-warning', '--link-ink', '--ink-error', '--tab-selected'];
const PAIRS = [
  ['--btn-text', '--btn-green'], ['--btn-text', '--btn-blue'], ['--btn-text', '--btn-danger-flat'],
  ['--btn-text', '--btn-green-hover'], ['--btn-text', '--btn-blue-hover'], ['--btn-text', '--btn-danger-flat-hover'],
  ['--btn-text', '--message-success'], ['--btn-text', '--message-error'], ['--btn-text', '--message-info'],
  ['--table-head-ink', '--table-head-bg'], ['--table-filter-ink', '--table-filter-bg'],
  ['--status-ok-ink', '--status-ok-bg'], ['--status-warn-ink', '--status-warn-bg'],
  ['--ink-primary', '--bg-hover'], ['--ink-primary', '--mark-bg'], ['--ink-primary', '--bg-input'],
  ['--ink-error', '--error-bg'],
  ['--fg', '--add-bg'], ['--muted', '--add-bg'], ['--add-accent', '--add-bg'],
  ['--done-fg', '--done-bg'], ['--muted', '--done-bg'],
  ['--error', '--add-bg'], ['--error', '--done-bg'], ['--accent', '--done-bg'],
];

test('every text and background pair is readable (4.5 to 1), on every box level it sits on', () => {
  const low = [];
  for (const mode of ['light', 'dark']) {
    for (const level of LEVELS) {
      const value = resolver(mode, { '--surface': `var(${level})` });
      for (const fg of ON_SURFACE) {
        const ratio = contrast(value(fg), value('--bg-surface'));
        if (ratio < 4.5) low.push(`${mode}: ${fg} ${value(fg)} on ${level} ${value('--bg-surface')} is ${ratio.toFixed(2)}`);
      }
    }
    // The Add Task box and Home set their own colours; the look names are read there too.
    for (const [box, ctx] of [
      ['the Add Task box', { '--surface': 'var(--add-bg)', '--accent': 'var(--add-accent)', '--line': 'var(--add-line)' }],
      ['Home', { '--muted': 'var(--home-muted)', '--accent': 'var(--home-accent)', '--error': 'var(--home-error)' }],
    ]) {
      const inBox = resolver(mode, ctx);
      const ground = box === 'Home' ? inBox('--bg-surface') : inBox('--add-bg');
      for (const fg of ON_SURFACE) {
        const ratio = contrast(inBox(fg), box === 'Home' ? inBox('--level-1') : ground);
        if (ratio < 4.5) low.push(`${mode}: ${fg} ${inBox(fg)} in ${box} is ${ratio.toFixed(2)}`);
      }
    }
    const value = resolver(mode);
    for (const [fg, bg] of PAIRS) {
      const ratio = contrast(value(fg), value(bg));
      if (ratio < 4.5) low.push(`${mode}: ${fg} ${value(fg)} on ${bg} ${value(bg)} is ${ratio.toFixed(2)}`);
    }
  }
  assert.deepEqual(low, []);
});

// WC-383: the text on each filled button kind, readable (4.5 to 1) on every box
// it can sit in: the main action's blue follows the box's own accent.
test('the text on every button kind is readable in the Add Task box and on Home, in both modes', () => {
  const low = [];
  for (const mode of ['light', 'dark']) {
    for (const [box, ctx] of [
      ['the Add Task box', { '--surface': 'var(--add-bg)', '--accent': 'var(--add-accent)', '--line': 'var(--add-line)' }],
      ['Home', { '--muted': 'var(--home-muted)', '--accent': 'var(--home-accent)', '--error': 'var(--home-error)' }],
    ]) {
      const inBox = resolver(mode, ctx);
      for (const fill of ['--btn-blue', '--btn-blue-hover', '--btn-green', '--btn-green-hover', '--btn-danger-flat', '--btn-danger-flat-hover']) {
        const ratio = contrast(inBox('--btn-text'), inBox(fill));
        if (ratio < 4.5) low.push(`${mode}: --btn-text on ${fill} in ${box} is ${ratio.toFixed(2)}`);
      }
      for (const own of box === 'Home' ? ['--home-blue-hover', '--home-danger-hover'] : ['--add-blue-hover']) {
        const ratio = contrast(inBox('--btn-text'), inBox(own));
        if (ratio < 4.5) low.push(`${mode}: --btn-text on ${own} in ${box} is ${ratio.toFixed(2)}`);
      }
      const plain = contrast(inBox('--ink-primary'), inBox('--bg-hover'));
      if (plain < 4.5) low.push(`${mode}: the outlined button's text on its hover in ${box} is ${plain.toFixed(2)}`);
    }
  }
  assert.deepEqual(low, []);
});

// WC-391: pointing at a filled button must show a change, in the boxes that set their own colours too.
test('a filled button\'s hover differs from its normal colour on Home and in the Add Task box, in both modes', () => {
  const same = [];
  for (const mode of ['light', 'dark']) {
    const boxes = {
      'the page': {},
      'the Add Task box': { '--surface': 'var(--add-bg)', '--accent': 'var(--add-accent)', '--line': 'var(--add-line)' },
      Home: { '--muted': 'var(--home-muted)', '--accent': 'var(--home-accent)', '--error': 'var(--home-error)' },
    };
    for (const [box, ctx] of Object.entries(boxes)) {
      const v = resolver(mode, ctx);
      // The kind rules read --kind-blue-hover / --kind-danger-hover first, as the Add Task box and Home set them.
      const own = { 'the Add Task box': { '--btn-blue': '--add-blue-hover' }, Home: { '--btn-blue': '--home-blue-hover', '--btn-danger-flat': '--home-danger-hover' } }[box] ?? {};
      for (const [fill, hover] of [['--btn-blue', '--btn-blue-hover'], ['--btn-green', '--btn-green-hover'], ['--btn-danger-flat', '--btn-danger-flat-hover']]) {
        const shown = own[fill] ? v(own[fill]) : v(hover);
        if (v(fill).toLowerCase() === shown.toLowerCase()) same.push(`${mode}: the hover of ${fill} equals it in ${box} (${v(fill)})`);
        if (own[fill] && contrast(v('--btn-text'), shown) < 4.5) same.push(`${mode}: text on ${own[fill]} in ${box} is under 4.5 to 1`);
      }
    }
  }
  assert.deepEqual(same, []);
});

test('the Save green is a sea green, plainly not the accent, in both modes', () => {
  for (const mode of ['light', 'dark']) {
    const value = resolver(mode);
    assert.notEqual(value('--btn-green'), value('--accent'));
    assert.notEqual(value('--btn-green'), value('--icon-badge'));
    const n = parseInt(value('--btn-green').slice(1), 16);
    const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
    assert.ok(g > r && g > b, `${mode}: --btn-green ${value('--btn-green')} is green`);
  }
});

// Colours are written out only where a value is defined: the shared file and
// the two :root blocks (light, dark) at the top of app/globals.css. A rule uses
// a name. Each listed exception is a rule that may hold one literal, with why.
export const COLOUR_EXCEPTIONS = [];
const COLOUR_CODE = /#[0-9a-f]{3,8}\b|\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch)\(/i;
const COLOUR_WORDS = new Set(`aliceblue antiquewhite aqua aquamarine azure beige bisque black blanchedalmond blue blueviolet brown burlywood
cadetblue chartreuse chocolate coral cornflowerblue cornsilk crimson cyan darkblue darkcyan darkgoldenrod darkgray darkgreen darkgrey
darkkhaki darkmagenta darkolivegreen darkorange darkorchid darkred darksalmon darkseagreen darkslateblue darkslategray darkslategrey
darkturquoise darkviolet deeppink deepskyblue dimgray dimgrey dodgerblue firebrick floralwhite forestgreen fuchsia gainsboro ghostwhite
gold goldenrod gray green greenyellow grey honeydew hotpink indianred indigo ivory khaki lavender lavenderblush lawngreen lemonchiffon
lightblue lightcoral lightcyan lightgoldenrodyellow lightgray lightgreen lightgrey lightpink lightsalmon lightseagreen lightskyblue
lightslategray lightslategrey lightsteelblue lightyellow lime limegreen linen magenta maroon mediumaquamarine mediumblue mediumorchid
mediumpurple mediumseagreen mediumslateblue mediumspringgreen mediumturquoise mediumvioletred midnightblue mintcream mistyrose moccasin
navajowhite navy oldlace olive olivedrab orange orangered orchid palegoldenrod palegreen paleturquoise palevioletred papayawhip peachpuff
peru pink plum powderblue purple rebeccapurple red rosybrown royalblue saddlebrown salmon sandybrown seagreen seashell sienna silver
skyblue slateblue slategray slategrey snow springgreen steelblue tan teal thistle tomato turquoise violet wheat white whitesmoke yellow
yellowgreen`.split(/\s+/));
const TAKES_COLOUR = /color$|^(?:background|border|outline|column-rule|text-decoration|fill|stroke|filter|backdrop-filter)|shadow$|image$|^mask|^--/;

/** The colours a declaration writes out: a code, or a colour word where the property takes a colour. A var() fallback may hold one. */
export function literalColours(name, value) {
  let outside = '';
  for (let i = 0; i < value.length;) {
    if (/^var\(/i.test(value.slice(i))) {
      let depth = 0;
      while (i < value.length) {
        const c = value[i]; i += 1;
        if (c === '(') depth += 1; else if (c === ')') depth -= 1;
        if (depth === 0 && c === ')') break;
      }
      outside += ' ';
    } else { outside += value[i]; i += 1; }
  }
  outside = outside.replace(/"[^"]*"|'[^']*'|url\([^)]*\)/gi, ' ');
  const found = [];
  if (COLOUR_CODE.test(outside)) found.push(outside.match(COLOUR_CODE)[0]);
  if (TAKES_COLOUR.test(name)) for (const w of outside.toLowerCase().split(/[^a-z]+/)) if (COLOUR_WORDS.has(w)) found.push(w);
  return found;
}

test('no colour is written out in a rule, only in the value groups', () => {
  assert.ok(own.filter((d) => d.block === 'rule').length > 800, 'the rules were read');
  const found = [];
  for (const d of own.filter((x) => x.block === 'rule')) {
    for (const colour of literalColours(d.name, d.value)) {
      if (!COLOUR_EXCEPTIONS.some((e) => e.selector === d.selector && e.name === d.name && e.colour === colour)) found.push(`${d.selector} { ${d.name}: ${d.value} } writes ${colour}`);
    }
  }
  assert.deepEqual(found, []);
});

test('the colour check sees what it should', () => {
  assert.deepEqual(literalColours('color', '#fff'), ['#fff']);
  assert.deepEqual(literalColours('background', 'rgb(0 0 0 / 0.5)'), ['rgb(']);
  assert.deepEqual(literalColours('border', '1px solid red'), ['red']);
  assert.deepEqual(literalColours('box-shadow', '0 0 4px black'), ['black']);
  assert.deepEqual(literalColours('--glass', 'rgb(1 2 3 / 0.3)'), ['rgb(']);
  assert.deepEqual(literalColours('color', 'var(--ink-primary)'), []);
  assert.deepEqual(literalColours('background', 'var(--bg, #fff)'), []);
  assert.deepEqual(literalColours('content', '"red #fff"'), []);
  assert.deepEqual(literalColours('font-family', 'system-ui, red'), []);
  assert.deepEqual(literalColours('background', 'var(--shade-40), var(--picture-base) url("/brand/a.jpg") center'), []);
});

test('the check on shared values names a changed value', () => {
  // The same comparison the first test makes, run on a copy with one value edited.
  const recorded = JSON.parse(read('scripts/lib/alphireUx.recorded.json'));
  const edited = { ...Object.fromEntries(shared.map((d) => [d.name, d.value])), '--text-sm': '0.9rem' };
  const named = Object.keys(recorded).filter((n) => recorded[n] !== edited[n]);
  assert.deepEqual(named, ['--text-sm']);
});

test('--space stays WaveCenter\'s own 1rem, so published pages follow the reader\'s text size', () => {
  const space = own.find((d) => d.block === 'root' && d.name === '--space');
  assert.equal(space?.value, '1rem');
  assert.ok(!shared.some((d) => d.name === '--space'), '--space is not a shared name');
});

// Sizes (Alphire UX 2.1, WC-400 slice 1). A font size, margin, padding or gap
// written as a length (rem, px, em) in a rule should be a shared step
// (--text-*, --space-*). Slice 1 changes no screen: it counts what is written
// out today and fails if the count GROWS. Each later ticket moves one group of
// screens onto the steps and lowers the ceiling to the new count, so the count
// only shrinks. Rules for the screens held at their present size
// (docs/ALPHIRE_UX.md, "Exceptions") are not counted: the header bar, Home and
// the landing pictures, the Timeline slider, and everything published (.site,
// .site-* modules such as video, button, poll, leaderboard, section, and the
// headings). The admin form .site-page-form is NOT published, so it is counted.
// Shared element rules (label, input, p ...) ARE counted, but are held: do not
// move them onto a step without checking a published page's computed styles.
export const SIZE_EXCEPTIONS = /\.brand\b|\.site(?![\w-])|\.site-(?!page-form\b)|\.mark\b|\.who\b|\.way-in\b|\.landing|\.unread-badge|\.keeps-look|\.home-page|\.evolution-|\.site-heading/;
export const SIZE_CEILING = { font: 20, spacing: 113 };

/** Remove :not(...) groups (brackets nested too): what they name is excluded, not matched. */
export function withoutNot(selector) {
  let out = '';
  for (let i = 0; i < selector.length; ) {
    if (selector.startsWith(':not(', i)) {
      let depth = 0;
      let j = i + 4;
      for (; j < selector.length; j++) {
        if (selector[j] === '(') depth++;
        else if (selector[j] === ')' && --depth === 0) break;
      }
      i = j + 1;
    } else out += selector[i++];
  }
  return out;
}
const LENGTH = /(?<![\w.-])-?\d*\.?\d+(?:rem|px|em)\b/;
const SPACING = /^(?:margin|padding|gap|row-gap|column-gap)(?:-|$)/;

/** The written-out sizes in a list of declarations, outside the exceptions, as { font: [...], spacing: [...] }. */
export function writtenOutSizes(decls) {
  const found = { font: [], spacing: [] };
  for (const d of decls) {
    if (d.block !== 'rule' || SIZE_EXCEPTIONS.test(withoutNot(d.selector)) || !LENGTH.test(d.value)) continue;
    const line = `${d.selector} { ${d.name}: ${d.value} }`;
    if (d.name === 'font-size') found.font.push(line);
    else if (SPACING.test(d.name)) found.spacing.push(line);
  }
  return found;
}

test('written-out sizes only shrink: fewer than the ceiling is fine once the ceiling is lowered to match', () => {
  const sizes = writtenOutSizes(own);
  for (const kind of ['font', 'spacing']) {
    assert.ok(sizes[kind].length <= SIZE_CEILING[kind],
      `${sizes[kind].length} written-out ${kind} sizes, more than the ${SIZE_CEILING[kind]} allowed. Use a shared step (--text-*, --space-*) instead of a length. Found:\n${sizes[kind].join('\n')}`);
    assert.ok(sizes[kind].length >= SIZE_CEILING[kind],
      `${sizes[kind].length} written-out ${kind} sizes, fewer than the ${SIZE_CEILING[kind]} recorded: lower SIZE_CEILING.${kind} in scripts/lib/alphireUx.test.mjs to ${sizes[kind].length} so the count cannot creep back.`);
  }
});

test('the size check sees what it should', () => {
  const rule = (selector, name, value) => ({ block: 'rule', selector, name, value });
  const sizes = writtenOutSizes([
    rule('.a', 'font-size', '0.9rem'), rule('.a', 'font-size', 'var(--text-sm)'), rule('.a', 'font-size', 'clamp(2rem, 4vw, 3rem)'),
    rule('.a', 'padding', '0 var(--space-3)'), rule('.a', 'padding', '0.5rem 1rem'), rule('.a', 'margin-top', '-4px'),
    rule('.a', 'gap', 'var(--space-2) 6px'), rule('.a', 'margin', '0'), rule('.a', 'margin', 'calc(var(--space) * 1.5)'),
    rule('.who .menu', 'font-size', '0.8rem'), rule('.landing-intro', 'padding', '2rem'), rule('.a', 'width', '12rem'),
  ]);
  assert.equal(sizes.font.length, 2);
  assert.equal(sizes.spacing.length, 3);
  // A selector that says "not an exception" is still counted; an admin form is counted; a published module is not.
  const more = writtenOutSizes([
    rule('main:not(.keeps-look) dialog form', 'padding', '7px'),
    rule('form:not(.a:not(.landing))', 'font-size', '13px'),
    rule('.site-page-form', 'gap', '0.5rem 0.75rem'),
    rule('.site-video', 'padding', '1rem'), rule('.site-poll-bar', 'margin', '1rem'),
  ]);
  assert.equal(more.font.length, 1);
  assert.equal(more.spacing.length, 2);
});
