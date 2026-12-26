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
  const children = (el, tag) => {
    const out = [];
    let mixed = false;
    for (const c of el.children) {
      if (ts.isJsxText(c)) {
        const t = c.getText();
        const lead = t.length - t.trimStart().length;
        const body = t.trim();
        if (body) out.push({ text: body, start: c.getStart() + lead, end: c.getStart() + lead + body.length, tag });
      } else if (ts.isJsxExpression(c)) {
        if (c.expression && !fromExpr(c.expression, tag, out)) mixed = true;
      } else if (!ts.isJsxSelfClosingElement(c)) mixed = true; // an element inside the label: its words are a sentence, not a label (a self-closing icon is not words)
      // an element, or anything else inside the label: its words are a sentence, not a label
    }
    // Words broken up by something filled in while the app runs are not checked (Alphire UX 1.4).
    if (!mixed) found.push(...out);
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
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return found;
}

/** The labels in `source` that are not in Title Case, each with the text it should be. */
export function labelProblems(source, fileName) {
  return findLabels(source, fileName)
    .filter((l) => /[A-Za-z]/.test(l.text) && !/^[a-z]+:\/\//.test(l.text))
    .map((l) => ({ ...l, fixed: toTitleCase(l.text) }))
    .filter((l) => l.fixed !== l.text);
}

/** `source` with every label put in Title Case. */
export function fixLabels(source, fileName) {
  let out = source;
  for (const p of labelProblems(source, fileName).sort((a, b) => b.start - a.start)) out = out.slice(0, p.start) + p.fixed + out.slice(p.end);
  return out;
}
