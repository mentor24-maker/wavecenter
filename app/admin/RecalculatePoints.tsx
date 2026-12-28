"use client";

/**
 * "Recalculate action points": the Admin page's batch job. The first button
 * works out every action's points by formula and shows them beside today's
 * values; it saves nothing. "Put these live" saves only the rows that would
 * change, and says how many did and which did not, with the reason
 * (engineering rule 6). An action with no factor scores yet reads "not
 * scored yet" and is left alone. Each factor number is a button that opens
 * a pop-up saying why the action got that score (FactorDialog).
 */
import { useState, useTransition } from "react";
import { FACTOR_KEYS, FACTOR_TESTS, type FactorKey, type GranularApplyResult, type GranularProposal } from "../../core/game.ts";
import { KeptErrors, useMessages, WorkingLine } from "../MessageStrip";
import { putActionPointsLive, recalculateActionPoints } from "./actions";
import FactorDialog, { factorHeading } from "./FactorDialog";

const UNREACHABLE = "Could not reach WaveCenter. Check your connection and try again.";

type Message = { ok: boolean; text: string };

function applied(result: GranularApplyResult): Message {
  const saved = result.saved.length;
  const head = saved ? `${saved} action${saved === 1 ? "'s" : "s'"} points changed.` : "No action's points changed.";
  if (!result.failed.length) return { ok: true, text: `${head} They count from the next time someone does them; points already earned keep their value.` };
  const failed = result.failed.map((f) => `"${f.name}" did not save: ${f.reason}`).join(" ");
  return { ok: false, text: `${head} ${failed}` };
}

export default function RecalculatePoints() {
  const [rows, setRows] = useState<GranularProposal[] | null>(null);
  const messages = useMessages();
  const say = (scope: string, m: Message) => (m.ok ? messages.success(scope, m.text) : messages.error(scope, m.text));
  const [pending, startTransition] = useTransition();
  const [open, setOpen] = useState<{ row: GranularProposal; factor: FactorKey } | null>(null);
  const changing = rows?.filter((r) => r.changes) ?? [];

  function recalculate() {
    const scope = "recalculate";
    messages.retry(scope);
    // A fresh proposal answers an old "not put live" error.
    messages.retry("put-live");
    // The working line stays until the step ends, however it ends.
    const working = messages.track(scope, "Working…", recalculateActionPoints);
    startTransition(async () => {
      try {
        const result = await working;
        if (result.ok) setRows(result.value);
        else messages.error(scope, `Action points were not recalculated. ${result.error}`);
      } catch {
        messages.error(scope, `${UNREACHABLE} Nothing was recalculated.`);
      }
    });
  }

  function putLive() {
    if (!changing.length) return;
    const scope = "put-live";
    messages.retry(scope);
    // The preview is being answered: its old error goes.
    messages.retry("recalculate");
    const working = messages.track(scope, "Working…", async () => {
      const result = await putActionPointsLive(changing.map((r) => ({ kind: r.kind, now: r.now, proposed: r.proposed as number })));
      if (!result.ok) return { result, again: null };
      // The save went through; a failed re-read must not unsay that.
      const again = await recalculateActionPoints().catch(() => null);
      return { result, again };
    });
    startTransition(async () => {
      try {
        const { result, again } = await working;
        if (!result.ok) {
          messages.error(scope, `Action points were not put live. ${result.error}`);
          return;
        }
        const done = applied(result.value);
        if (again?.ok) {
          say(scope, done);
          setRows(again.value);
        } else {
          // The save stands, but the table on screen is the old one: say both in one message.
          const why = again && !again.ok ? again.error : UNREACHABLE;
          messages.error(scope, `${done.text} The new list could not be read, so the table below is out of date. ${why} Click “Recalculate Action Points” to read it again.`);
        }
      } catch {
        messages.error(scope, `${UNREACHABLE} Nothing was saved.`);
      }
    });
  }

  return (
    <>
      <p>
        <button className="btn" type="button" onClick={recalculate} disabled={pending}>Recalculate Action Points</button>
      </p>
      <WorkingLine scope="recalculate" />
      <WorkingLine scope="put-live" />
      <KeptErrors scope="recalculate" />
      <KeptErrors scope="put-live" />
      {rows && !rows.length && (
        <p className="error" role="alert">There are no actions in the scoring rules, so there is nothing to recalculate. The game-layer migration has not been applied.</p>
      )}
      {rows && rows.length > 0 && (
        <>
          <p className="note">
            {changing.length
              ? `${changing.length} of ${rows.length} actions would change. Nothing is saved until you click “Put these live”.`
              : `All ${rows.length} actions already match the formula, or are not scored yet. There is nothing to put live.`}
          </p>
          {/* Mirrors granularPoints in core/game.ts; change the two together. */}
          <p className="note">
            Proposed = 1 + E + 2 × V + R, so every action scores at least 1. F (farm risk) is scored but does not change the points. The Now column is today&apos;s value and is not part of the formula.
          </p>
          <p className="note">Click any E, V, R or F number to see why the action got that score.</p>
          <div className="rule-table-wrap">
            <div className="table-wrap">
            <table className="game members recalc-table">
              <thead>
                <tr>
                  <th scope="col">Action</th>
                  {FACTOR_KEYS.map((k) => <th key={k} scope="col" className="num" title={factorHeading(FACTOR_TESTS[k].name)}>{FACTOR_TESTS[k].letter}</th>)}
                  <th scope="col" className="num">Now</th>
                  <th scope="col" className="num">Proposed</th>
                  <th scope="col" className="change">Change</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.kind} className={r.changes ? "recalc-changes" : undefined}>
                    <td>{r.name}</td>
                    {FACTOR_KEYS.map((k) => (
                      <td key={k} className="num">
                        {r.factors ? (
                          <button
                            type="button"
                            className="link factor-score"
                            aria-label={`${r.name}: ${FACTOR_TESTS[k].name} ${r.factors[k]}. Why?`}
                            onClick={() => setOpen({ row: r, factor: k })}
                          >
                            {r.factors[k]}
                          </button>
                        ) : "–"}
                      </td>
                    ))}
                    <td className="num">{r.now}</td>
                    <td className="num">{r.proposed ?? <span className="note">not scored yet</span>}</td>
                    <td className="change">
                      {r.proposed === null ? <span className="note">Left alone</span> : r.changes ? <b>{r.now} → {r.proposed}</b> : <span className="note">No change</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            </div>
          </div>
          {/* Keyed, and closing clears only its own choice, so a late close
              from the last pop-up never shuts the next one. */}
          {open && open.row.factors && (
            <FactorDialog
              key={`${open.row.kind}:${open.factor}`}
              action={open.row.name}
              factor={open.factor}
              score={open.row.factors[open.factor]}
              reason={open.row.reasons[open.factor]}
              onClose={() => setOpen((now) => (now === open ? null : now))}
            />
          )}
          <p>
            <button className="btn btn-save" type="button" onClick={putLive} disabled={pending || !changing.length}>Put These Live</button>
          </p>
        </>
      )}
    </>
  );
}
