"use client";

/**
 * A Poll as drawn on a page (WC-336): the question with a Vote button, or,
 * once the member has voted, the results in its place.
 */
import { useState, useTransition } from "react";
import { sitePollResults, type SitePollResults, type SitePolls } from "../../core/sitePolls.ts";
import type { SitePollSettings } from "../../core/website.ts";
import { voteInSitePoll } from "./actions";

export default function SitePoll({ moduleId, settings, polls, live }: {
  moduleId: string;
  settings: SitePollSettings;
  polls: SitePolls | undefined;
  /** False in the editor, where a link must not leave unsaved work. */
  live: boolean;
}) {
  const [chosen, setChosen] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  /** Set once this screen's own vote has counted. */
  const [voted, setVoted] = useState<{ results: SitePollResults | null } | null>(null);
  const [sending, start] = useTransition();
  const question = settings.question || "(no question yet)";

  if (!polls || polls.kind === "failed") {
    return (
      <div className="site-poll">
        <p><b>{question}</b></p>
        <p className="error" role="alert">{polls?.problem ?? "This poll could not be loaded just now. Try reloading in a minute."}</p>
      </div>
    );
  }

  const own = polls.kind === "member" ? polls.own[moduleId] ?? null : null;
  if (voted || (polls.kind === "member" && own !== null)) {
    const results = voted ? voted.results : polls.kind === "member" ? sitePollResults(moduleId, settings.answers, polls.totals, own) : null;
    return (
      <div className="site-poll">
        <p><b>{question}</b></p>
        {results ? <Results results={results} /> : <p className="error" role="alert">Your vote was counted, but the results could not be read just now. Reload the page to see them.</p>}
      </div>
    );
  }

  if (polls.kind === "signed-out") {
    return (
      <div className="site-poll">
        <p><b>{question}</b></p>
        <ul>{settings.answers.map((a) => <li key={a.id}>{a.text}</li>)}</ul>
        <p className="note"><a href="/sign-in">Sign in</a> to vote.</p>
      </div>
    );
  }

  const vote = () => {
    if (polls.kind !== "member" || !chosen) return;
    setError(null);
    start(async () => {
      const got = await voteInSitePoll(polls.pageId, moduleId, chosen)
        .catch(() => ({ ok: false as const, error: "Could not reach WaveCenter, so your vote was not saved. Check your connection and try again." }));
      if (got.ok) setVoted({ results: got.results });
      else setError(got.error);
    });
  };

  return (
    <form className="site-poll" onSubmit={(e) => { e.preventDefault(); vote(); }}>
      <fieldset disabled={sending}>
        <legend>{question}</legend>
        {settings.answers.map((a) => (
          <label key={a.id} className="site-poll-choice">
            <input type="radio" name={`poll-${moduleId}`} value={a.id} checked={chosen === a.id} onChange={() => setChosen(a.id)} />
            <span>{a.text}</span>
          </label>
        ))}
      </fieldset>
      <p>
        <button type="submit" disabled={sending || !chosen || polls.kind !== "member"}>{sending ? "Voting…" : "Vote"}</button>
        {!live && <span className="note"> Voting works on the published page.</span>}
      </p>
      {error && <p className="error" role="alert">{error}</p>}
    </form>
  );
}

function Results({ results }: { results: SitePollResults }) {
  return (
    <>
      <ul className="site-poll-results">
        {results.rows.map((r) => (
          <li key={r.answerId}>
            <span>{r.mine ? <b>{r.text} (your answer)</b> : r.text}</span>{" "}
            <span className="note">{r.votes} vote{r.votes === 1 ? "" : "s"}, {r.percent}%</span>
            <div className="site-poll-bar" aria-hidden="true"><span style={{ width: `${r.percent}%` }} /></div>
          </li>
        ))}
      </ul>
      {!results.rows.some((r) => r.mine) && <p className="note">The answer you chose has since been removed from this poll.</p>}
      <p className="note" role="status">{results.total} vote{results.total === 1 ? "" : "s"} in all.</p>
    </>
  );
}
