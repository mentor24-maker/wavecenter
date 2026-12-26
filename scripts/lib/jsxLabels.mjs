// Finds the words on a screen that name a thing you click or a part of the
// page (Alphire UX 1.1, WC-382): headings, buttons, links drawn as buttons,
// toggles that open a panel, column headings, form field labels and legends,
// and an icon button's tooltip. It reads the source with the TypeScript
// parser, so a label inside a condition or on several lines is found too.
// Shared by the test that holds the rule and by the one-off fixer.
import ts from 'typescript';
import { toTitleCase } from './titleCase.mjs';

const TAGS = new Set(['h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'button', 'label', 'summary', 'th', 'legend', 'caption']);

const tagName = (el) => el.tagName.getText();

function isButtonLink(opening) {
  const cls = opening.attributes.properties.find((p) => ts.isJsxAttribute(p) && p.name.getText() === 'className');
  const init = cls && cls.initializer;
  return Boolean(init && ts.isStringLiteral(init) && /(^|\s)button(\s|$)/.test(init.text)) && ['Link', 'a'].includes(tagName(opening));
}

/** Every label in `source`: { text, start, end, tag } where start..end are the text's own characters. */
export function findLabels(source, fileName = 'x.tsx') {
  const sf = ts.createSourceFile(fileName, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const found = [];

  // A string literal where an expression child can only show it: directly, in a condition's branches, in && or ||, in brackets.
  // Returns whether the whole expression was made of such literals.
  const fromExpr = (e, tag, out) => {
    if (!e) return true;
    if (ts.isParenthesizedExpression(e)) return fromExpr(e.expression, tag, out);
    if (ts.isConditionalExpression(e)) { const x = fromExpr(e.whenTrue, tag, out); const y = fromExpr(e.whenFalse, tag, out); return x && y; }
    if (ts.isBinaryExpression(e) && [ts.SyntaxKind.AmpersandAmpersandToken, ts.SyntaxKind.BarBarToken, ts.SyntaxKind.QuestionQuestionToken].includes(e.operatorToken.kind)) return fromExpr(e.right, tag, out);
    if (ts.isStringLiteral(e) || ts.isNoSubstitutionTemplateLiteral(e)) { out.push({ text: e.text, start: e.getStart() + 1, end: e.getEnd() - 1, tag }); return true; }
    return false;
  };
  // Words around something filled in are checked; the filled-in part is not (Alphire UX 1.4).
  // Pieces carry whether they open / close the whole label, so "Total {n} Tasks" is judged piece by piece.
  const INLINE = new Set(['strong', 'span', 'em', 'b', 'i', 'small', 'code']);
  const piece = (out, text, start, end, tag, opens, closes) => { if (text) out.push({ text, start, end, tag, opens, closes }); };
  const fromExprDeep = (e, tag, out) => {
    if (!e) return;
    if (ts.isTemplateExpression(e)) {
      const parts = [[e.head, true, false], ...e.templateSpans.map((sp, i) => [sp.literal, false, i === e.templateSpans.length - 1])];
      for (const [lit, opens, closes] of parts) {
        const raw = lit.text; const lead = raw.length - raw.trimStart().length; const body = raw.trim();
        // a literal's text offsets match its source when it has no escapes (true for labels)
        const base = lit.getStart() + 1 + (ts.isTemplateHead(lit) ? 0 : 0);
        piece(out, body, base + lead, base + lead + body.length, tag, opens && lead === 0, closes && body.length === raw.length);
      }
      return;
    }
    // a template string inside a condition, brackets, && or || is read the same way
    if (ts.isParenthesizedExpression(e)) return fromExprDeep(e.expression, tag, out);
    if (ts.isConditionalExpression(e)) { fromExprDeep(e.whenTrue, tag, out); fromExprDeep(e.whenFalse, tag, out); return; }
    if (ts.isBinaryExpression(e) && [ts.SyntaxKind.AmpersandAmpersandToken, ts.SyntaxKind.BarBarToken, ts.SyntaxKind.QuestionQuestionToken].includes(e.operatorToken.kind)) return fromExprDeep(e.right, tag, out);
    const tmp = [];
    fromExpr(e, tag, tmp);
    out.push(...tmp);
  };
  // A hint (className has "hint") is help text, kept in sentence case (Alphire UX 1.2).
  const isHint = (opening) => {
    const cls = opening.attributes.properties.find((p) => ts.isJsxAttribute(p) && p.name.getText() === 'className');
    return Boolean(cls && cls.initializer && /(^|[\s"'`])hint([\s"'`]|$)/.test(cls.initializer.getText()));
  };
  const isPlainWords = (e) => {
    const t = []; return fromExpr(e, 'x', t);
  };
  const collect = (el, tag, out) => {
    // Returns false when something other than words, a filled-in value or a plain inline element sits inside.
    let ok = true;
    for (const c of el.children) {
      if (ts.isJsxText(c)) {
        const t = c.getText();
        const lead = t.length - t.trimStart().length;
        const body = t.trim();
        if (body) piece(out, body, c.getStart() + lead, c.getStart() + lead + body.length, tag, true, true);
      } else if (ts.isJsxExpression(c)) {
        const before = out.length;
        if (c.expression) fromExprDeep(c.expression, tag, out);
        // something filled in at run time (not a plain string) sits here: the words either side are in the middle
        if (c.expression && !(out.length > before && isPlainWords(c.expression))) out.push({ gap: true });
      } else if (ts.isJsxElement(c) && INLINE.has(tagName(c.openingElement)) && isHint(c.openingElement)) {
        out.push({ gap: true });
      } else if (ts.isJsxElement(c) && INLINE.has(tagName(c.openingElement))) {
        collect(c, tag, out);
      } else if (!ts.isJsxSelfClosingElement(c)) { ok = false; out.push({ gap: true }); }
    }
    return ok;
  };
  const children = (el, tag) => {
    const out = [];
    collect(el, tag, out);
    // Judge each run of words as it sits: the first piece opens the label, the last closes it, others are in the middle.
    out.forEach((o, i) => {
      if (o.gap) return;
      o.opens = i === 0 && o.opens !== false;
      o.closes = i === out.length - 1 && o.closes !== false;
    });
    found.push(...out.filter((o) => !o.gap));
  };
  // Helper functions whose argument (counting from 0) is the words drawn as a heading.
  const HELPER_LABEL_ARG = { sortHeading: 1 };
  const LABEL_PROPS = new Set(['heading', 'submitLabel', 'label', 'confirmLabel', 'buttonLabel', 'tabLabel', 'saveLabel']);
  const fromProp = (p, tag) => {
    if (!ts.isJsxAttribute(p) || !p.initializer) return;
    const out = [];
    if (ts.isStringLiteral(p.initializer)) out.push({ text: p.initializer.text, start: p.initializer.getStart() + 1, end: p.initializer.getEnd() - 1, tag, opens: true, closes: true });
    else if (ts.isJsxExpression(p.initializer)) fromExprDeep(p.initializer.expression, tag, out);
    found.push(...out);
  };

  const visit = (node) => {
    if (ts.isJsxElement(node) && ['TitleRow', 'InfoPage'].includes(tagName(node.openingElement))) {
      for (const p of node.openingElement.attributes.properties) {
        if (ts.isJsxAttribute(p) && p.name.getText() === 'title' && p.initializer && ts.isStringLiteral(p.initializer)) found.push({ text: p.initializer.text, start: p.initializer.getStart() + 1, end: p.initializer.getEnd() - 1, tag: 'title' });
      }
    }
    if (ts.isJsxElement(node)) {
      const open = node.openingElement;
      const tag = tagName(open);
      if (TAGS.has(tag) || isButtonLink(open)) children(node, tag);
      if (tag === 'button') {
        for (const p of open.attributes.properties) {
          if (ts.isJsxAttribute(p) && p.name.getText() === 'title' && p.initializer) {
            if (ts.isStringLiteral(p.initializer)) found.push({ text: p.initializer.text, start: p.initializer.getStart() + 1, end: p.initializer.getEnd() - 1, tag: 'title' });
            else if (ts.isJsxExpression(p.initializer)) { const out = []; fromExpr(p.initializer.expression, 'title', out); found.push(...out); }
          }
        }
      }
    }
    // A screen's title passed to the shared title row or to the info page.
    if (ts.isJsxSelfClosingElement(node) && ['TitleRow', 'InfoPage'].includes(tagName(node))) {
      for (const p of node.attributes.properties) {
        if (ts.isJsxAttribute(p) && p.name.getText() === 'title' && p.initializer) {
          if (ts.isStringLiteral(p.initializer)) found.push({ text: p.initializer.text, start: p.initializer.getStart() + 1, end: p.initializer.getEnd() - 1, tag: 'title' });
          else if (ts.isJsxExpression(p.initializer)) { const out = []; fromExpr(p.initializer.expression, 'title', out); found.push(...out); }
        }
      }
    }
    // Words handed over through a prop that the screen draws as a heading, label or button.
    const attrs = ts.isJsxElement(node) ? node.openingElement.attributes : ts.isJsxSelfClosingElement(node) ? node.attributes : null;
    if (attrs) for (const p of attrs.properties) if (ts.isJsxAttribute(p) && LABEL_PROPS.has(p.name.getText())) fromProp(p, p.name.getText());
    // Words kept in a list or constant that names itself a title, heading or label.
    if (ts.isPropertyAssignment(node) && ts.isIdentifier(node.name) && ['label', 'heading', 'title'].includes(node.name.text) && ts.isStringLiteral(node.initializer)) {
      found.push({ text: node.initializer.text, start: node.initializer.getStart() + 1, end: node.initializer.getEnd() - 1, tag: node.name.text, opens: true, closes: true });
    }
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && /^(title|heading|label)$/i.test(node.name.text) && node.initializer && ts.isStringLiteral(node.initializer)) {
      found.push({ text: node.initializer.text, start: node.initializer.getStart() + 1, end: node.initializer.getEnd() - 1, tag: node.name.text, opens: true, closes: true });
    }
    // Words handed to a helper that draws them as a heading: sortHeading("by", "Added By").
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text in HELPER_LABEL_ARG) {
      const arg = node.arguments[HELPER_LABEL_ARG[node.expression.text]];
      if (arg) { const out = []; fromExprDeep(arg, 'th', out); found.push(...out.map((o) => ({ ...o, opens: o.opens !== false, closes: o.closes !== false }))); }
    }
    // A title handed to the text pop-up, often a template: title={`${FIELD_LABELS[popup]} of the new action`}.
    if (attrs) for (const p of attrs.properties) if (ts.isJsxAttribute(p) && p.name.getText() === 'title' && p.initializer && ts.isJsxExpression(p.initializer) && ['TextDialog'].includes(tagName(ts.isJsxElement(node) ? node.openingElement : node))) { const out = []; fromExprDeep(p.initializer.expression, 'title', out); found.push(...out); }
    // A list of names keyed by field (FIELD_LABELS): every word in it is drawn as a heading or label.
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && /LABELS$/.test(node.name.text) && node.initializer && ts.isObjectLiteralExpression(node.initializer)) {
      for (const p of node.initializer.properties) if (ts.isPropertyAssignment(p) && ts.isStringLiteral(p.initializer)) found.push({ text: p.initializer.text, start: p.initializer.getStart() + 1, end: p.initializer.getEnd() - 1, tag: node.name.text, opens: true, closes: true });
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return found;
}

/** The labels in `source` that are not in Title Case, each with the text it should be. */
export function labelProblems(source, fileName) {
  return findLabels(source, fileName)
    .filter((l) => /[A-Za-z]/.test(l.text) && !/^[a-z]+:\/\//.test(l.text))
    .map((l) => ({ ...l, fixed: toTitleCase(l.text, { start: l.opens !== false, end: l.closes !== false }) }))
    .filter((l) => l.fixed !== l.text);
}

/** `source` with every label put in Title Case. */
export function fixLabels(source, fileName) {
  let out = source;
  for (const p of labelProblems(source, fileName).sort((a, b) => b.start - a.start)) out = out.slice(0, p.start) + p.fixed + out.slice(p.end);
  return out;
}
