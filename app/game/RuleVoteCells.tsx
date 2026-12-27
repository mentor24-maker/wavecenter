"use client";

/**
 * The two vote cells of one row in the Game page's "How points are earned"
 * table: the members' average ("No votes yet" when nobody has voted), and the
 * signed-in member's own vote, with a box to cast or change it and a way to
 * withdraw it. The save goes through the server action `voteOnRule`; a vote
 * the database did not take says "Not saved" and why, never "Saved"
 * (engineering rule 6). A vote changes nothing an action earns: that is
 * still the admin's value.
 */
import { useState, useTransition, type FormEvent } from "react";
import type { ScoringRuleVoteSummary } from "../../core/game.ts";
import { KeptErrors, useMessages, WorkingLine } from "../MessageStrip";
import { voteOnRule } from "./actions";

const UNREACHABLE = "Could not reach WaveCenter, so your vote was not saved. Check your connection and try again.";

export default function RuleVoteCells({ kind, name, summary: stored }: { kind: string; name: string; summary: ScoringRuleVoteSummary }) {
  const [summary, setSummary] = useState(stored);
  const [typed, setTyped] = useState(stored.mine === null ? "" : String(stored.mine));
  const messages = useMessages();
  const scope = `vote:${kind}`;
  const [pending, startTransition] = useTransition();

  function send(value: string | null) {
    messages.retry(scope);
    const saving = messages.track(scope, "Saving…", () => voteOnRule(kind, value));
    startTransition(async () => {
      try {
        const result = await saving;
        if (!result.ok) {
          messages.error(scope, `Your vote on "${name}" was not saved. ${result.error}`);
          return;
        }
        setSummary(result.summary);
        setTyped(result.summary.mine === null ? "" : String(result.summary.mine));
        messages.success(scope, result.summary.mine === null ? `Your vote on "${name}" was withdrawn.` : `Your vote on "${name}" was saved.`);
      } catch {
        messages.error(scope, UNREACHABLE);
      }
    });
  }

  function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!typed.trim()) {
      messages.error(scope, `Your vote on "${name}" was not saved. Type a whole number from 0 up to vote, or use Withdraw to take your vote back.`);
      return;
    }
    send(typed);
  }

  return (
    <>
      <td className="num vote-gap">
        {summary.average === null ? (
          <span className="note">No votes yet</span>
        ) : (
          <>
            <b>{summary.average}</b>
            <span className="note block">
              {summary.voters} {summary.voters === 1 ? "vote" : "votes"}
            </span>
          </>
        )}
      </td>
      <td className="vote-gap">
        <span className="block">{summary.mine === null ? <span className="note">You have not voted</span> : <>Your vote: <b>{summary.mine}</b></>}</span>
        <form className="rule-vote" onSubmit={onSubmit} noValidate data-message-scope={scope}>
          <input
            type="number"
            min={0}
            step={1}
            inputMode="numeric"
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            aria-label={`Your vote on what "${name}" is worth`}
            disabled={pending}
          />
          <button className="btn" type="submit" disabled={pending}>Vote</button>
          {summary.mine !== null && (
            <button type="button" className="btn btn-sm" disabled={pending} onClick={() => send(null)}>
              Withdraw<span className="sr-only"> Your Vote on "{name}"</span>
            </button>
          )}
        </form>
        <WorkingLine scope={scope} />
        <KeptErrors scope={scope} />
      </td>
    </>
  );
}
