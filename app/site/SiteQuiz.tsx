"use client";

/**
 * A Quiz as drawn on a page (WC-337): the questions with a Submit button, or,
 * once the member has taken it, their score and each question marked. The
 * right answers reach the browser only inside the member's own attempt.
 */
import { useState, useTransition } from "react";
import { SITE_QUIZ_ANSWER_MAX, firstUnansweredQuestion, markSiteQuiz, siteQuizChoices, type SiteQuizAttempt, type SiteQuizKey, type SiteQuizSettings, type SiteQuizValue, type SiteQuizzes } from "../../core/siteQuizzes.ts";
import { submitSiteQuiz } from "./quizActions";

export default function SiteQuiz({ moduleId, settings, quizzes, live }: {
  moduleId: string;
  settings: SiteQuizSettings;
  quizzes: SiteQuizzes | undefined;
  /** False in the editor, where a link must not leave unsaved work. */
  live: boolean;
}) {
  const [choices, setChoices] = useState<SiteQuizKey>({});
  const [error, setError] = useState<string | null>(null);
  /** Set once this screen's own attempt has been recorded. */
  const [taken, setTaken] = useState<SiteQuizAttempt | null>(null);
  const [sending, start] = useTransition();
  const title = settings.title || "(no title yet)";

  if (!quizzes || quizzes.kind === "failed") {
    return (
      <div className="site-poll">
        <p><b>{title}</b></p>
        <p className="error" role="alert">{quizzes?.problem ?? "This quiz could not be loaded just now. Try reloading in a minute."}</p>
      </div>
    );
  }

  const attempt = taken ?? (quizzes.kind === "member" ? quizzes.own[moduleId] : undefined);
  if (attempt) return <Result title={title} settings={settings} attempt={attempt} />;

  if (quizzes.kind === "signed-out") {
    return (
      <div className="site-poll">
        <p><b>{title}</b></p>
        <ol>
          {settings.questions.map((q) => (
            <li key={q.id}>
              {q.text}
              {q.kind === "multi" && <span className="note"> (choose all that apply)</span>}
              {q.kind === "typed" ? <span className="note"> (type the answer)</span> : <ul>{siteQuizChoices(q).map((a) => <li key={a.id}>{a.text}</li>)}</ul>}
            </li>
          ))}
        </ol>
        <p className="note"><a href="/sign-in">Sign in</a> to take this quiz.</p>
      </div>
    );
  }

  const answer = (questionId: string, value: SiteQuizValue) => { setChoices({ ...choices, [questionId]: value }); setError(null); };

  const submit = () => {
    if (quizzes.kind !== "member") return;
    const missing = firstUnansweredQuestion(settings.questions, choices);
    if (missing !== null) return setError(`Answer question ${missing} first.`);
    setError(null);
    start(async () => {
      const got = await submitSiteQuiz(quizzes.pageId, moduleId, choices)
        .catch(() => ({ ok: false as const, error: "Could not reach WaveCenter, so your answers may not have saved. Check your connection and reload the page." }));
      if (got.ok) setTaken(got.attempt);
      else setError(got.error);
    });
  };

  return (
    <form className="site-poll" onSubmit={(e) => { e.preventDefault(); submit(); }}>
      <p><b>{title}</b></p>
      {settings.questions.map((q, i) => (
        <fieldset key={q.id} disabled={sending} className="site-quiz-question">
          <legend>{i + 1}. {q.text || "(no words yet)"}</legend>
          {q.kind === "multi" && <p className="note">Choose all that apply.</p>}
          {q.kind === "typed" ? (
            <input type="text" maxLength={SITE_QUIZ_ANSWER_MAX} aria-label={`Your answer to question ${i + 1}`} placeholder="Your answer" autoComplete="off"
              value={typeof choices[q.id] === "string" ? choices[q.id] : ""} onChange={(e) => answer(q.id, e.target.value)} />
          ) : siteQuizChoices(q).map((a) => {
            const now = choices[q.id];
            const ticked = Array.isArray(now) ? now : [];
            return (
              <label key={a.id} className="site-poll-choice">
                {q.kind === "multi" ? (
                  <input type="checkbox" value={a.id} checked={ticked.includes(a.id)}
                    onChange={() => answer(q.id, ticked.includes(a.id) ? ticked.filter((x) => x !== a.id) : [...ticked, a.id])} />
                ) : (
                  <input type="radio" name={`quiz-${moduleId}-${q.id}`} value={a.id} checked={now === a.id} onChange={() => answer(q.id, a.id)} />
                )}
                <span>{a.text}</span>
              </label>
            );
          })}
        </fieldset>
      ))}
      <p>
        <button type="submit" disabled={sending || quizzes.kind !== "member"}>{sending ? "Submitting…" : "Submit"}</button>
        {!live && <span className="note"> Taking it works on the published page.</span>}
      </p>
      {error && <p className="error" role="alert">{error}</p>}
    </form>
  );
}

function Result({ title, settings, attempt }: { title: string; settings: SiteQuizSettings; attempt: SiteQuizAttempt }) {
  const { marks } = markSiteQuiz(settings.questions, attempt.key, attempt.choices);
  return (
    <div className="site-poll">
      <p><b>{title}</b></p>
      <p role="status"><b>{attempt.score} of {attempt.total} right</b></p>
      <ol className="site-quiz-marks">
        {marks.map((m) => {
          const answerText = (id: string) => siteQuizChoices(m.question).find((a) => a.id === id)?.text ?? "(an answer since removed)";
          const words = (value: SiteQuizValue | null) => {
            if (m.question.kind === "typed") return Array.isArray(value) ? value.join(" or ") : value;
            return Array.isArray(value) ? value.map(answerText).join(", ") : answerText(value ?? "");
          };
          return (
            <li key={m.question.id}>
              {m.question.text}
              {m.right === null ? (
                <div className="note">Added or changed after you took this quiz.</div>
              ) : (
                <div>
                  Your answer: {words(m.chosen)} <b>{m.isRight ? "✓ Right" : "✗ Wrong"}</b>
                  {!m.isRight && <div>{Array.isArray(m.right) && m.right.length > 1 ? "Right answers" : "Right answer"}: {words(m.right)}</div>}
                </div>
              )}
            </li>
          );
        })}
      </ol>
    </div>
  );
}
