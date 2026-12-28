"use client";

/**
 * Game Manager's Tokens section: one row per token size (the coloured discs
 * the earned-points animation will use), each with its colour swatch, its
 * size in pixels and its point level, and Edit and Remove. The last row adds
 * a size. Preview plays the earned-points animation at that size and colour
 * in the header (app/TokenAnimation.tsx); it changes nobody's points.
 *
 * Every save goes through the server (saveTokenSize, deleteTokenSize, then
 * core's rules in core/tokens.ts) and says "Saved" only when the database
 * took it. A refused or failed save keeps what was typed and says plainly
 * that nothing was saved, and why (engineering rule 6).
 */
import { useState, useTransition, type FormEvent } from "react";
import { TOKEN_DIAMETER_MAX, TOKEN_DIAMETER_MIN, TOKEN_NAME_MAX, type TokenSize } from "../../../core/tokens.ts";
import ConfirmDialog from "../../ConfirmDialog";
import Icon from "../../Icon";
import { KeptErrors, useMessages, WorkingLine } from "../../MessageStrip";
import SortHeading, { type ColumnSort } from "../../SortHeading";
import { nextColumnSort, sortRows } from "../../tableSort";
import { playToken } from "../../TokenAnimation";
import { deleteTokenSize, saveTokenSize, type TokenForm } from "./actions";

const UNREACHABLE = "Could not reach WaveCenter, so nothing was saved. Check your connection and try again.";
const BLANK: TokenForm = { name: "", diameter: "20", color: "#005f80", minPoints: "" };

function formOf(size: TokenSize): TokenForm {
  return { name: size.name, diameter: String(size.diameter), color: size.color, minPoints: String(size.minPoints) };
}

function Swatch({ color, diameter }: { color: string; diameter: number }) {
  return <span className="token-swatch" style={{ background: color, width: diameter, height: diameter }} aria-hidden="true" />;
}

/** A save's working line and any error the strip no longer shows, beside the row they are about. */
function Lines({ scope }: { scope: string }) {
  return (
    <>
      <WorkingLine scope={scope} />
      <KeptErrors scope={scope} />
    </>
  );
}

/** The boxes for one size, in place of its row. */
function EditRow({ scope, formId, form, setForm, label, saveLabel, pending, onSave, onCancel }: {
  scope: string;
  formId: string;
  form: TokenForm;
  setForm: (form: TokenForm) => void;
  label: string;
  saveLabel: string;
  pending: boolean;
  onSave: () => void;
  onCancel?: () => void;
}) {
  const diameter = Number(form.diameter);
  const preview = Number.isInteger(diameter) && diameter >= TOKEN_DIAMETER_MIN && diameter <= TOKEN_DIAMETER_MAX ? diameter : 20;
  function submit(e: FormEvent) {
    e.preventDefault();
    onSave();
  }
  return (
    <tr className="token-edit">
      <td>
        <input type="text" value={form.name} maxLength={TOKEN_NAME_MAX} aria-label={`Name of ${label}`} placeholder="Name" readOnly={pending}
          onChange={(e) => setForm({ ...form, name: e.target.value })} form={formId} />
      </td>
      <td>
        <span className="token-colour">
          <Swatch color={form.color} diameter={preview} />
          <input type="color" value={form.color} aria-label={`Colour of ${label}`} disabled={pending}
            onChange={(e) => setForm({ ...form, color: e.target.value })} form={formId} />
        </span>
      </td>
      <td>
        <input type="number" inputMode="numeric" min={TOKEN_DIAMETER_MIN} max={TOKEN_DIAMETER_MAX} step={1} value={form.diameter} aria-label={`Size in pixels of ${label}`} readOnly={pending}
          onChange={(e) => setForm({ ...form, diameter: e.target.value })} form={formId} /> px
      </td>
      <td>
        <input type="number" inputMode="numeric" min={1} step={1} value={form.minPoints} aria-label={`Point level of ${label}`} placeholder="Points" readOnly={pending}
          onChange={(e) => setForm({ ...form, minPoints: e.target.value })} form={formId} /> +
      </td>
      <td>
        <form id={formId} onSubmit={submit} noValidate className="token-buttons">
          <button className="btn btn-save btn-sm" type="submit" disabled={pending}>{pending ? "Saving…" : saveLabel}</button>
          {onCancel && <button type="button" className="btn btn-sm" onClick={onCancel} disabled={pending}>Cancel</button>}
        </form>
        <Lines scope={scope} />
      </td>
    </tr>
  );
}

function SizeRow({ size }: { size: TokenSize }) {
  const [form, setForm] = useState<TokenForm | null>(null);
  const [asking, setAsking] = useState(false);
  const messages = useMessages();
  const scope = `token-size:${size.id}`;
  const [pending, startTransition] = useTransition();

  function save() {
    if (!form) return;
    messages.retry(scope);
    const typed = form;
    const saving = messages.track(scope, "Saving…", () => saveTokenSize(size.id, typed));
    startTransition(async () => {
      try {
        const result = await saving;
        if (result.ok) {
          setForm(null);
          messages.success(scope, `The token size "${result.size.name}" was saved.`);
        } else {
          messages.error(scope, `The token size "${size.name}" was not saved. ${result.error}`);
        }
      } catch {
        messages.error(scope, UNREACHABLE);
      }
    });
  }

  // A refusal stays in the question, which says why; the size is still there.
  async function remove(): Promise<string | null> {
    messages.retry(scope);
    const result = await deleteTokenSize(size.id);
    return result.ok ? null : `The token size "${size.name}" was not removed. ${result.error}`;
  }

  return (
    <>
      {form ? (
        <EditRow scope={scope} formId={`token-${size.id}`} form={form} setForm={setForm} label={size.name} saveLabel="Save" pending={pending} onSave={save}
          onCancel={() => { setForm(null); messages.retry(scope); }} />
      ) : (
        <tr data-message-scope={scope}>
          <th scope="row">{size.name}</th>
          <td>
            <span className="token-colour">
              <Swatch color={size.color} diameter={size.diameter} />
              <code>{size.color}</code>
            </span>
          </td>
          <td>{size.diameter} px</td>
          <td>{size.minPoints}+ points</td>
          <td className="token-buttons">
            <button type="button" className="icon-button" aria-label={`Preview ${size.name}`} title="Preview" onClick={(e) => {
              const box = e.currentTarget.getBoundingClientRect();
              playToken({ points: size.minPoints, sizes: [size], from: { x: box.left + box.width / 2, y: box.top + box.height / 2 }, preview: true });
            }}><Icon name="preview" /></button>
            <button type="button" className="icon-button" aria-label={`Edit ${size.name}`} title="Edit" onClick={() => { setForm(formOf(size)); messages.retry(scope); }} disabled={pending}><Icon name="edit" /></button>
            <button type="button" className="icon-button danger" aria-label={`Remove ${size.name}`} title="Remove" onClick={() => setAsking(true)} disabled={pending}><Icon name="delete" /></button>
            {asking && (
              <ConfirmDialog title="Remove Token Size" onConfirm={remove} onClose={() => setAsking(false)}>
                <p>Remove the token size &ldquo;{size.name}&rdquo;? It is taken off the list of sizes.</p>
              </ConfirmDialog>
            )}
            <Lines scope={scope} />
          </td>
        </tr>
      )}
    </>
  );
}

function NewSizeRow() {
  const [form, setForm] = useState<TokenForm | null>(null);
  const messages = useMessages();
  const scope = "token-size:new";
  const [pending, startTransition] = useTransition();

  function save() {
    if (!form) return;
    messages.retry(scope);
    const typed = form;
    const saving = messages.track(scope, "Saving…", () => saveTokenSize(null, typed));
    startTransition(async () => {
      try {
        const result = await saving;
        if (result.ok) {
          setForm(null);
          messages.success(scope, `The token size "${result.size.name}" was added.`);
        } else {
          messages.error(scope, `The new token size was not saved. ${result.error}`);
        }
      } catch {
        messages.error(scope, UNREACHABLE);
      }
    });
  }

  return (
    <>
      {form ? (
        <EditRow scope={scope} formId="token-new" form={form} setForm={setForm} label="New Size" saveLabel="Save" pending={pending} onSave={save}
          onCancel={() => { setForm(null); messages.retry(scope); }} />
      ) : (
        <tr data-message-scope={scope}>
          <td colSpan={5}>
            <button className="btn" type="button" onClick={() => { setForm(BLANK); messages.retry(scope); }}>Add Size</button>
            <Lines scope={scope} />
          </td>
        </tr>
      )}
    </>
  );
}

type TokenSortKey = "name" | "color" | "diameter" | "minPoints";

export default function TokenTable({ sizes }: { sizes: TokenSize[] }) {
  // Opens smallest point level first, as the sizes are read; a row open for editing is keyed by its id, so it keeps its place with its own row.
  const [sort, setSort] = useState<ColumnSort<TokenSortKey>>(null);
  const shown = sortRows(sizes, sort, (s, key) => s[key]);
  const heading = (key: TokenSortKey, label: string) => (
    <SortHeading label={label} columnKey={key} sort={sort} onSort={(k) => setSort(nextColumnSort(sort, k as TokenSortKey))} />
  );
  return (
    <div className="rule-table-wrap table-wrap">
      <table className="game members token-table">
        <thead>
          <tr>
            {heading("name", "Name")}
            {heading("color", "Colour")}
            {heading("diameter", "Size")}
            {heading("minPoints", "Point Level")}
            <th scope="col"><span className="sr-only">Change</span></th>
          </tr>
        </thead>
        <tbody>
          {!sizes.length && (
            <tr>
              <td colSpan={5}>
                <p className="note" role="status">
                  There are no token sizes: every one has been removed, so the earned-points animation has no disc to
                  show. Add at least one size below.
                </p>
              </td>
            </tr>
          )}
          {shown.map((s) => <SizeRow key={s.id} size={s} />)}
          <NewSizeRow />
        </tbody>
      </table>
    </div>
  );
}
