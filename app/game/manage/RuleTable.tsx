"use client";

/**
 * The Game Manager's table rows. A rule's row shows each part as a cell;
 * clicking Name, Points, Description or What counts turns that cell into a
 * box in place. Enter or leaving the cell saves, Escape puts it back. Each
 * text cell also has an expand button that opens the same text in a large
 * pop-up (TextDialog).
 *
 * Every save goes through the server (saveScoringRule, then core's
 * changeScoringRule) and says "Saved" only when the database took it. A
 * refused or failed save keeps what was typed and says plainly that nothing
 * was saved, and why (engineering rule 6).
 *
 * The last row adds a new action (addScoringAction), which the page then
 * lists, not active yet.
 *
 * Each row also has the action's four factor scores as dropdowns
 * (FactorCell), whose options read the plain tests from
 * docs/GRANULAR_SCORING_ALGORITHM.md. Choosing the fourth saves them
 * (saveScoringFactors); they change no points until the Admin page's
 * "Recalculate action points" is put live. Beside each dropdown, "why"
 * opens the one-sentence reason for that score in a pop-up (TextDialog),
 * saved on its own (saveFactorReason). The Admin page's Recalculate pop-ups
 * show the same text. A new action takes its reasons too, all optional.
 */
import { flushSync } from "react-dom";
import { useEffect, useRef, useState, useTransition, type KeyboardEvent, type ReactNode } from "react";
import { FACTOR_KEYS, FACTOR_TESTS, type FactorKey, type ScoringRule } from "../../../core/game.ts";
import { addScoringAction, saveFactorReason, saveScoringFactors, saveScoringRule } from "./actions";
import { KeptErrors, useMessages, WorkingLine } from "../../MessageStrip";
import SortHeading, { type ColumnSort } from "../../SortHeading";
import { nextColumnSort, sortRows } from "../../tableSort";
import TableSearch from "../../TableSearch";
import { matchesSearch, noMatchText } from "../../tableFilter";
import TextDialog from "./TextDialog";
import { factorHeading } from "../../admin/FactorDialog";
import {
  BLANK_FACTORS,
  BLANK_FORM,
  BLANK_REASONS,
  FIELD_LABELS,
  FIELD_MAX,
  REASON_BOX_MAX,
  TEXT_FIELDS,
  factorFormOf,
  factorFormState,
  factorOptions,
  factorsFromForm,
  formWith,
  formulaFor,
  isChanged,
  reasonButtonLabel,
  reasonFormOf,
  reasonsFromForm,
  type FactorForm,
  type ReasonForm,
  type RuleField,
  type RuleFormValues,
} from "./ruleTableView";

const UNREACHABLE = "Could not reach WaveCenter, so nothing was saved. Check your connection and try again.";

function ExpandButton({ label, onClick, disabled }: { label: string; onClick: () => void; disabled?: boolean }) {
  return (
    <button type="button" className="icon-button expand" aria-label={label} title="Open in a Large Box" onClick={onClick} disabled={disabled}>
      <svg className="icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
        <path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" />
      </svg>
    </button>
  );
}

/**
 * The four factor dropdowns, each with its reason button, and what the
 * formula gives once all four are chosen. `children` is the open reason
 * pop-up, if any.
 */
function FactorCell({
  form,
  reasons,
  label,
  disabled,
  onChange,
  onReason,
  children,
}: {
  form: FactorForm;
  reasons: ReasonForm;
  label: string;
  disabled?: boolean;
  onChange: (key: FactorKey, value: string) => void;
  onReason: (key: FactorKey) => void;
  children?: ReactNode;
}) {
  const formula = formulaFor(form);
  return (
    <td className="col-factors">
      {FACTOR_KEYS.map((k) => {
        const why = reasonButtonLabel(k, label, reasons[k]);
        return (
          <div key={k} className="factor">
            <label>
              <span title={factorHeading(FACTOR_TESTS[k].name)}>{FACTOR_TESTS[k].letter}</span>
              <select value={form[k]} aria-label={`${FACTOR_TESTS[k].name} of ${label}`} disabled={disabled} onChange={(e) => onChange(k, e.target.value)}>
                <option value="">–</option>
                {factorOptions(k).map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
              </select>
            </label>
            <button type="button" className={`factor-reason${reasons[k].trim() ? "" : " empty"}`} aria-label={why} title={why} onClick={() => onReason(k)} disabled={disabled}>
              Why
            </button>
          </div>
        );
      })}
      <span className="note block">
        {formula !== null ? `Formula: ${formula}` : factorFormState(form) === "none" ? "Not scored yet" : "Choose all four"}
      </span>
      {children}
    </td>
  );
}

/** The pop-up for one factor's reason: TextDialog, held to core's limit. */
function ReasonDialog({ factor, of, value, saveLabel, onSave, onClose }: {
  factor: FactorKey;
  of: string;
  value: string;
  saveLabel?: string;
  onSave: (text: string) => Promise<string | null>;
  onClose: () => void;
}) {
  return (
    <TextDialog
      title={`Why ${of} Has Its ${factorHeading(FACTOR_TESTS[factor].name)} Score`}
      value={value}
      maxLength={REASON_BOX_MAX}
      saveLabel={saveLabel}
      onSave={onSave}
      onClose={onClose}
    />
  );
}


/** One scoring rule as a table row, every part but its kind editable in place. */
export function RuleRow({ rule: stored, active, detail, hidden, onOpen }: {
  rule: ScoringRule;
  active: boolean;
  detail: ReactNode;
  /** Filtered out by the search: the row is hidden, not removed, so a cell being typed in keeps its words. */
  hidden?: boolean;
  /** Told when a cell or pop-up is open in this row, so the search keeps the row on screen. */
  onOpen?: (open: boolean) => void;
}) {
  const [rule, setRule] = useState(stored);
  const [factors, setFactors] = useState<FactorForm>(() => factorFormOf(stored));
  // The page re-reads after another admin's change: the row shows what the table sorts by, not an old copy.
  const [seen, setSeen] = useState(stored);
  if (seen !== stored) {
    setSeen(stored);
    if (JSON.stringify(seen) !== JSON.stringify(stored)) {
      setRule(stored);
      setFactors((now) => (FACTOR_KEYS.some((k) => now[k] !== factorFormOf(rule)[k]) ? now : factorFormOf(stored)));
    }
  }
  const [editing, setEditing] = useState<RuleField | null>(null);
  const [draft, setDraft] = useState("");
  const [popup, setPopup] = useState<RuleField | null>(null);
  const messages = useMessages();
  const scope = `rule:${stored.kind}`;
  const [pending, startTransition] = useTransition();
  const [reasonPopup, setReasonPopup] = useState<FactorKey | null>(null);
  // Escape unmounts the box; a blur that follows must not save it.
  const cancelled = useRef(false);
  // The draft the server just refused. Clicking the error's × blurs the box; that blur must not send it again.
  const refusedDraft = useRef<string | null>(null);
  // The words of that refusal, so a blocked click can show them again after the × closed them.
  const refusedText = useRef<string | null>(null);
  // The words the open box (or large box) started with. Leaving a box whose words are still these is no edit,
  // so it never saves them over a change another admin made since the box opened.
  const openedWith = useRef<string | null>(null);
  const popupOpenedWith = useRef<string | null>(null);
  const reasonOpenedWith = useRef<string | null>(null);
  // Half-changed factors and a save still running count as open too: the search must not hide a row still being changed.
  const savedFactors = factorFormOf(rule);
  const factorsChanged = FACTOR_KEYS.some((k) => factors[k] !== savedFactors[k]);
  const isOpen = editing !== null || popup !== null || reasonPopup !== null || factorsChanged || pending;
  useEffect(() => { onOpen?.(isOpen); }, [isOpen, onOpen]);

  /** Save one cell. Returns null when the database took it, or the plain reason it did not. */
  async function save(field: RuleField, typed: string): Promise<string | null> {
    if (!isChanged(rule, field, typed)) return null;
    try {
      const result = await messages.track(scope, "Saving…", () => saveScoringRule(rule.kind, formWith(rule, field, typed)));
      if (!result.ok) return `${FIELD_LABELS[field]} of "${rule.name}" was not saved. ${result.error}`;
      setRule(result.rule);
      messages.success(scope, `${FIELD_LABELS[field]} of "${result.rule.name}" was saved.`);
      return null;
    } catch {
      return `${FIELD_LABELS[field]} of "${rule.name}" was not saved. ${UNREACHABLE}`;
    }
  }

  /** Choosing a factor saves once all four are chosen, or all are cleared; never some. */
  function chooseFactor(key: FactorKey, value: string) {
    if (pending) return;
    const next = { ...factors, [key]: value };
    setFactors(next);
    // Some chosen, some not: nothing is saved yet. The cell says "Choose all four" beside the dropdowns.
    if (factorFormState(next) === "some") return;
    messages.retry(scope);
    const saving = messages.track(scope, "Saving…", () => saveScoringFactors(rule.kind, factorsFromForm(next)));
    // A refused edit still open in this row keeps its refusal on screen, in the same message as the factors' result
    // (one scope shows one message, so two would replace each other).
    const stillRefused = () => (editing !== null && refusedDraft.current !== null && refusedDraft.current === draft && refusedText.current ? ` ${refusedText.current}` : "");
    startTransition(async () => {
      try {
        const result = await saving;
        if (!result.ok) {
          messages.error(scope, `The factors of "${rule.name}" were not saved. ${result.error}${stillRefused()}`);
          return;
        }
        setRule(result.rule);
        setFactors(factorFormOf(result.rule));
        const said = `The factors of "${result.rule.name}" were ${result.rule.factors ? "changed" : "cleared"}. Its points change only when an admin puts the Admin page's recalculation live.`;
        const refusal = stillRefused();
        if (refusal) messages.error(scope, `${said}${refusal}`);
        else messages.success(scope, said);
      } catch {
        messages.error(scope, `${UNREACHABLE}${stillRefused()}`);
      }
    });
  }

  /** Save one factor's reason from its pop-up. Returns null when the database took it, or the plain reason it did not. */
  async function saveReason(key: FactorKey, typed: string): Promise<string | null> {
    if (typed === reasonOpenedWith.current || reasonFormOf(rule)[key].trim() === typed.trim()) return null;
    try {
      const result = await messages.track(scope, "Saving…", () => saveFactorReason(rule.kind, key, typed));
      const name = FACTOR_TESTS[key].name;
      if (!result.ok) return `The ${name} reason of "${rule.name}" was not saved. ${result.error}`;
      setRule(result.rule);
      messages.success(scope, `The ${name} reason of "${result.rule.name}" was ${result.rule.reasons?.[key] ? "changed" : "cleared"}.`);
      return null;
    } catch {
      return UNREACHABLE;
    }
  }

  function start(field: RuleField) {
    if (pending) return;
    // A refused edit keeps its box, its words and its error; only Escape or a save that works leaves it.
    if (editing && refusedDraft.current !== null && refusedDraft.current === draft) {
      if (refusedText.current) { messages.retry(scope); messages.error(scope, refusedText.current); }
      return;
    }
    cancelled.current = false;
    refusedDraft.current = null;
    const opening = field === "points" ? String(rule.points) : rule[field];
    openedWith.current = opening;
    setDraft(opening);
    setEditing(field);
    messages.retry(scope);
  }

  function commit(fromBlur = false) {
    const field = editing;
    if (!field || pending || cancelled.current) return;
    if (!isChanged(rule, field, draft) || (openedWith.current !== null && draft === openedWith.current)) {
      refusedDraft.current = null;
      setEditing(null);
      return;
    }
    if (fromBlur && refusedDraft.current === draft) return;
    messages.retry(scope);
    // Start the tracked save before the transition, so "Saving…" shows while it runs.
    const saving = save(field, draft);
    const sent = draft;
    startTransition(async () => {
      const refused = await saving;
      if (refused === null) {
        refusedDraft.current = null;
        setEditing(null);
      } else {
        refusedDraft.current = sent;
        refusedText.current = refused;
        messages.error(scope, refused);
      }
    });
  }

  function onKey(e: KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>) {
    if (e.key === "Escape") {
      e.preventDefault();
      cancelled.current = true;
      refusedDraft.current = null;
      setEditing(null);
      messages.retry(scope);
    } else if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      commit();
    }
  }

  function cell(field: RuleField) {
    const label = `${FIELD_LABELS[field]} of ${rule.name}`;
    const shown = field === "points" ? String(rule.points) : rule[field];
    const isText = TEXT_FIELDS.includes(field);
    const box = { value: draft, autoFocus: true, readOnly: pending, "aria-label": label, onKeyDown: onKey, onBlur: () => commit(true) };
    return (
      <td className={`rule-cell col-${field}`}>
        <div className="rule-cell-inner">
          {editing === field ? (
            field === "points" ? (
              <input type="text" inputMode="numeric" {...box} onChange={(e) => setDraft(e.target.value)} />
            ) : field === "name" ? (
              <input type="text" maxLength={FIELD_MAX.name} {...box} onChange={(e) => setDraft(e.target.value)} />
            ) : (
              <textarea rows={3} maxLength={FIELD_MAX[field]} {...box} onChange={(e) => setDraft(e.target.value)} />
            )
          ) : (
            <button type="button" className="cell-edit" title="Click to Change" aria-label={`Change ${label}: ${shown || "empty"}`} onClick={() => start(field)} disabled={pending}>
              {shown || <span className="note">Empty, click to add</span>}
            </button>
          )}
          {isText && <ExpandButton label={`Open ${label} in a Large Box`} onClick={() => { popupOpenedWith.current = editing === field ? openedWith.current : String(rule[field]); setPopup(field); }} disabled={pending} />}
        </div>
      </td>
    );
  }

  return (
    <>
      <tr className="rule-row" data-message-scope={scope} hidden={hidden}>
        {cell("name")}
        <td className="col-kind"><code>{rule.kind}</code></td>
        {cell("points")}
        <FactorCell form={factors} reasons={reasonFormOf(rule)} label={rule.name} disabled={pending} onChange={chooseFactor} onReason={(k) => { reasonOpenedWith.current = reasonFormOf(rule)[k]; setReasonPopup(k); }}>
          {reasonPopup && (
            <ReasonDialog
              factor={reasonPopup}
              of={rule.name}
              value={reasonFormOf(rule)[reasonPopup]}
              onSave={(text) => saveReason(reasonPopup, text)}
              onClose={() => setReasonPopup(null)}
            />
          )}
        </FactorCell>
        {cell("description")}
        {cell("criteria")}
        <td className="col-status">
          {active ? <span>Active</span> : <span className="badge">Not active yet</span>}
          <details className="rule-detail">
            <summary>{active ? "How It Is Recorded" : "Why Not"}</summary>
            {detail}
          </details>
          <WorkingLine scope={scope} />
          {/* A hidden row draws no kept error: the strip then shows it itself, so a failed save is never out of sight. */}
          {!hidden && <KeptErrors scope={scope} />}
          {popup && (
            <TextDialog
              title={`${FIELD_LABELS[popup]} of ${rule.name}`}
              value={editing === popup ? draft : String(rule[popup])}
              maxLength={FIELD_MAX[popup]}
              onSave={async (text) => {
                // Words unchanged since the large box opened are no edit: nothing is saved over a newer value.
                const refused = text === popupOpenedWith.current ? null : await save(popup, text);
                if (refused === null && editing === popup) { refusedDraft.current = null; setEditing(null); }
                return refused;
              }}
              onClose={() => setPopup(null)}
            />
          )}
        </td>
      </tr>
    </>
  );
}

/** The table's last row: a blank action to fill in and add. */
export function NewRuleRow({ onAdded }: { onAdded?: () => void } = {}) {
  const [form, setForm] = useState<RuleFormValues>(BLANK_FORM);
  const [factors, setFactors] = useState<FactorForm>(BLANK_FACTORS);
  const [reasons, setReasons] = useState<ReasonForm>(BLANK_REASONS);
  const [popup, setPopup] = useState<RuleField | null>(null);
  const [reasonPopup, setReasonPopup] = useState<FactorKey | null>(null);
  const messages = useMessages();
  const scope = "new-rule";
  const [pending, startTransition] = useTransition();

  const set = (field: RuleField, value: string) => {
    setForm((f) => ({ ...f, [field]: value }));
  };

  function add() {
    if (pending) return;
    messages.retry(scope);
    const saving = messages.track(scope, "Saving…", () => addScoringAction(form, factorsFromForm(factors), reasonsFromForm(reasons)));
    startTransition(async () => {
      try {
        const result = await saving;
        if (result.ok) {
          setForm(BLANK_FORM);
          setFactors(BLANK_FACTORS);
          setReasons(BLANK_REASONS);
          // The message lands first, so the strip holds this row still for the message alone. Clearing the
          // search afterwards brings the hidden rows back without the page being scrolled to follow this row.
          flushSync(() => messages.success(scope, `Added "${result.rule.name}". It is in the table above, marked Not active yet.`));
          // The new row must be on screen: a search or filter that hides it would make "It is in the table above" untrue.
          onAdded?.();
        } else {
          messages.error(scope, `The new action was not added. ${result.error}`);
        }
      } catch {
        messages.error(scope, UNREACHABLE);
      }
    });
  }

  function onKey(e: KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>) {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      add();
    }
  }

  function textCell(field: RuleField) {
    const label = `${FIELD_LABELS[field]} of the New Action`;
    return (
      <td className={`rule-cell col-${field}`}>
        <div className="rule-cell-inner">
          {field === "name" ? (
            <input type="text" maxLength={FIELD_MAX.name} value={form.name} placeholder="New action's name" aria-label={label} readOnly={pending} onKeyDown={onKey} onChange={(e) => set(field, e.target.value)} />
          ) : (
            <textarea rows={2} maxLength={FIELD_MAX[field]} value={form[field]} aria-label={label} readOnly={pending} onKeyDown={onKey} onChange={(e) => set(field, e.target.value)} />
          )}
          <ExpandButton label={`Open ${label} in a Large Box`} onClick={() => setPopup(field)} disabled={pending} />
        </div>
      </td>
    );
  }

  return (
    <>
      <tr className="rule-row rule-new" data-message-scope={scope}>
        {textCell("name")}
        <td className="col-kind note">Made from the name</td>
        <td className="rule-cell col-points">
          <input type="text" inputMode="numeric" value={form.points} aria-label="Points of the New Action" readOnly={pending} onKeyDown={onKey} onChange={(e) => set("points", e.target.value)} />
        </td>
        <FactorCell
          form={factors}
          reasons={reasons}
          label="New Action"
          disabled={pending}
          onChange={(key, value) => {
            setFactors((f) => ({ ...f, [key]: value }));
          }}
          onReason={setReasonPopup}
        >
          {reasonPopup && (
            <ReasonDialog
              factor={reasonPopup}
              of="the New Action"
              value={reasons[reasonPopup]}
              saveLabel="Use This Text"
              onSave={async (text) => {
                setReasons((r) => ({ ...r, [reasonPopup]: text }));
                return null;
              }}
              onClose={() => setReasonPopup(null)}
            />
          )}
        </FactorCell>
        {textCell("description")}
        {textCell("criteria")}
        <td className="col-status">
          <button className="btn" type="button" onClick={add} disabled={pending}>Add Action</button>
          <WorkingLine scope={scope} />
          <KeptErrors scope={scope} />
          {popup && (
            <TextDialog
              title={`${FIELD_LABELS[popup]} of the New Action`}
              value={form[popup]}
              maxLength={FIELD_MAX[popup]}
              saveLabel="Use This Text"
              onSave={async (text) => {
                set(popup, text);
                return null;
              }}
              onClose={() => setPopup(null)}
            />
          )}
        </td>
      </tr>
    </>
  );
}

type RuleSortKey = "name" | "kind" | "points" | "description" | "criteria" | "status";

const ruleValue = (r: { rule: ScoringRule; active: boolean }, key: RuleSortKey): string | number => {
  switch (key) {
    case "name": return r.rule.name;
    case "kind": return r.rule.kind;
    case "points": return r.rule.points;
    case "description": return r.rule.description;
    case "criteria": return r.rule.criteria;
    case "status": return r.active ? "Active" : "Not active yet";
  }
};

/**
 * The rule table with its sortable headings. It opens in the
 * order the Game page lists the actions. A row open for editing is keyed by
 * its action, so it stays open and stays with its own row when the order
 * changes. The "new action" row stays last whatever the sort.
 */
export function SortableRules({ rows, message }: { rows: { rule: ScoringRule; active: boolean; detail: ReactNode }[]; message?: ReactNode }) {
  const [sort, setSort] = useState<ColumnSort<RuleSortKey>>(null);
  const [query, setQuery] = useState("");
  // Rows with a cell or pop-up open; the search never hides these.
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  const reportOpen = useRef(new Map<string, (o: boolean) => void>());
  const opener = (kind: string) => {
    let f = reportOpen.current.get(kind);
    if (!f) {
      f = (o: boolean) => setOpen((now) => (now.has(kind) === o ? now : new Set(o ? [...now, kind] : [...now].filter((k) => k !== kind))));
      reportOpen.current.set(kind, f);
    }
    return f;
  };
  const found = (r: { rule: ScoringRule; active: boolean }) =>
    matchesSearch(query, r.rule.name, r.rule.kind, r.rule.points, r.rule.description, r.rule.criteria, r.active ? "Active" : "Not active yet");
  // A row open for editing is on screen whatever the search says, so it is counted.
  const counted = rows.filter((r) => found(r) || open.has(r.rule.kind)).length;
  const sorted = sortRows(rows, sort, ruleValue);
  const heading = (key: RuleSortKey, label: string, firstAscending = true) => (
    <SortHeading label={label} columnKey={key} sort={sort}
      onSort={(k) => setSort(nextColumnSort(sort, k as RuleSortKey, firstAscending))} />
  );
  return (
    <>
      {rows.length > 0 && (
        <TableSearch label="Search" noun="action" query={query} onQuery={setQuery} onClear={() => setQuery("")}
          filtered={query.trim() !== ""} shown={counted} total={rows.length} />
      )}
      <div className="rule-table-wrap table-wrap">
        <table className="game members rule-table">
          <thead>
            <tr>
              {heading("name", "Name")}
              {heading("kind", "Kind")}
              {heading("points", "Points", false)}
              <th scope="col" title="Effort, Value, Rarity, Farm risk: the formula's four factors">Factors</th>
              {heading("description", "Description")}
              {heading("criteria", "What Counts")}
              {heading("status", "Status")}
            </tr>
          </thead>
          <tbody>
            {message !== undefined && <tr><td colSpan={7}>{message}</td></tr>}
            {message === undefined && counted === 0 && open.size === 0 && (
              <tr><td colSpan={7} className="note no-match"><div className="no-match-text">{rows.length === 0 ? "No scoring actions yet." : noMatchText("action", [`the words “${query.trim()}”`])}</div></td></tr>
            )}
            {sorted.map((r) => (
              <RuleRow key={r.rule.kind} rule={r.rule} active={r.active} detail={r.detail}
                hidden={!found(r) && !open.has(r.rule.kind)} onOpen={opener(r.rule.kind)} />
            ))}
            <NewRuleRow onAdded={() => setQuery("")} />
          </tbody>
        </table>
      </div>
    </>
  );
}
