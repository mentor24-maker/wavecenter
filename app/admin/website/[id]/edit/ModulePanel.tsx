"use client";

/**
 * The settings panel for one module (WC-209), StarCaster's doctrine of one
 * panel per module: the editor shows it beside the sections while a module is
 * chosen. Each type has its own fields; the module's cell can be changed here
 * too. A picture address or link that cannot be saved is named in plain words
 * as it is typed (core/website.ts, siteModuleProblem), and Save refuses it the
 * same way. Every type also has a Style group (WC-313): background, border,
 * padding, margin and alignment, the same fields for every module.
 */
import { useId, useRef, useState } from "react";
import {
  SITE_IMAGE_UPLOAD_TYPES, siteImageUploadProblem, siteImageUrl,
  SITE_ADDRESS_MAX, SITE_BUTTON_LABEL_MAX, SITE_HEADING_LEVELS, SITE_HEADING_MAX, SITE_IMAGE_ALT_MAX, SITE_IMAGE_WIDTH_MIN, SITE_TEXT_MAX,
  SITE_TIMELINE_TIMEFRAMES, type SiteTimelineTimeframe,
  siteImageWidth, siteModuleLabel, siteModuleProblem, type SiteModule,
  siteModuleStyleOf, withSiteModuleStyle,
  SITE_POLL_ANSWERS_MAX, SITE_POLL_ANSWERS_MIN, SITE_POLL_ANSWER_MAX, SITE_POLL_QUESTION_MAX, newSitePollAnswerId, type SitePollAnswer,
} from "../../../../../core/website.ts";
import {
  SITE_QUIZ_ACCEPTED_MAX, SITE_QUIZ_ANSWERS_MAX, SITE_QUIZ_ANSWERS_MIN, SITE_QUIZ_ANSWER_MAX, SITE_QUIZ_KINDS, SITE_QUIZ_QUESTIONS_MAX, SITE_QUIZ_QUESTION_MAX, SITE_QUIZ_TITLE_MAX,
  newSiteQuizAnswerId, newSiteQuizQuestion, siteQuizChoices, type SiteQuizKind, type SiteQuizQuestion,
} from "../../../../../core/siteQuizzes.ts";
import CommentEditor from "../../../../tasks/CommentEditor";
import { startSiteImageUpload } from "../../actions";
import StyleFields from "./StyleFields";
import VideoFields, { type VideoWork } from "./VideoFields";
import VideoTableFields from "./VideoTableFields";
import WordCloudFields from "./WordCloudFields";

const UNREACHABLE = "Could not reach WaveCenter, so the picture was not uploaded. Check your connection and try again; the picture is as it was.";

export default function ModulePanel({
  module: m, where, cells, cellName, disabled, onChange, onPictureUploaded, holdSave, videoWork, onWeightsSuggested, onClose,
}: {
  module: SiteModule;
  /** Which section it is in, in words ("Section 2"). */
  where: string;
  cells: readonly string[];
  cellName: (cell: string) => string;
  disabled: boolean;
  onChange: (next: SiteModule) => void;
  /** Holds saving while an upload or suggestion runs (WC-364); returns how to let go. */
  holdSave: (kind: "picture" | "weights") => () => void;
  /**
   * An uploaded picture's address, for this module. Applied by the editor to
   * the page as it is when the upload finishes (core/website.ts,
   * withSiteImageUrl), not as it was when it began, so edits made meanwhile
   * elsewhere on the page are kept.
   */
  onPictureUploaded: (url: string) => void;
  /**
   * The editor's lookup and upload work: with no id, for this Video module
   * (WC-361); with one, for that video in this Video display table (WC-362).
   */
  videoWork: (videoId?: string) => VideoWork;
  /** The AI's weights for a word cloud's words (WC-349), applied by the editor to the page as it is when they land. */
  onWeightsSuggested: (asked: readonly { id: string; text: string }[], weights: readonly number[]) => void;
  onClose: () => void;
}) {
  const id = useId();
  const problem = siteModuleProblem(m);
  /** The picture width as typed, while the box is being edited; tidied when it is left. */
  const [widthTyped, setWidthTyped] = useState<string | null>(null);
  const set = (settings: Partial<SiteModule["settings"]>) => onChange({ ...m, settings: { ...m.settings, ...settings } } as SiteModule);
  /** A picture being uploaded (WC-251), and why the last one could not be. */
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const fileBox = useRef<HTMLInputElement>(null);

  async function upload(file: File) {
    setUploadError(null);
    const problem = siteImageUploadProblem({ name: file.name, type: file.type, sizeBytes: file.size });
    if (problem) return setUploadError(problem);
    setUploading(true);
    const release = holdSave("picture");
    try {
      const ticket = await startSiteImageUpload(file.name, file.type, file.size).catch(() => ({ ok: false as const, error: UNREACHABLE }));
      if (!ticket.ok) return setUploadError(ticket.error);
      // Checked before sending, so a picture is never stored at an address the field would refuse.
      const url = siteImageUrl(ticket.publicUrl);
      if (!url) return setUploadError("File storage gave the picture an address that is not a secure https: one, so it was not used. The picture is as it was.");
      const sent = await fetch(ticket.uploadUrl, { method: "PUT", headers: { "content-type": file.type }, body: file }).catch(() => null);
      if (!sent) return setUploadError(UNREACHABLE);
      if (!sent.ok) return setUploadError(`File storage refused "${file.name}" (error ${sent.status}), so it was not uploaded. The picture is as it was; try again.`);
      onPictureUploaded(url);
    } finally {
      setUploading(false);
      release();
    }
  }

  return (
    <aside className="module-panel" aria-label={`${siteModuleLabel(m.type)} settings`}>
      <div className="section-head">
        <strong>{siteModuleLabel(m.type)}</strong>
        <span className="note">{where}</span>
        <span className="section-moves"><button type="button" onClick={onClose}>Done</button></span>
      </div>

      <div className="section-fields module-fields">
        <label htmlFor={`${id}-cell`}>Cell</label>
        <select id={`${id}-cell`} value={m.cell} disabled={disabled || cells.length < 2} onChange={(e) => onChange({ ...m, cell: e.target.value })}>
          {cells.map((c) => <option key={c} value={c}>{cellName(c)}</option>)}
        </select>

        {m.type === "heading" && (
          <>
            <label htmlFor={`${id}-text`}>Words</label>
            <input id={`${id}-text`} type="text" maxLength={SITE_HEADING_MAX} value={m.settings.text} disabled={disabled} autoFocus
              onChange={(e) => set({ text: e.target.value })} />
            <label htmlFor={`${id}-level`}>Size</label>
            <select id={`${id}-level`} value={m.settings.level} disabled={disabled}
              onChange={(e) => set({ level: e.target.value as (typeof SITE_HEADING_LEVELS)[number]["key"] })}>
              {SITE_HEADING_LEVELS.map((l) => <option key={l.key} value={l.key}>{l.label}</option>)}
            </select>
            <label htmlFor={`${id}-color-on`}>Own colour</label>
            <span>
              <input id={`${id}-color-on`} type="checkbox" checked={m.settings.color !== ""} disabled={disabled}
                onChange={(e) => set({ color: e.target.checked ? "#18324a" : "" })} />{" "}
              {m.settings.color !== "" ? (
                <input type="color" value={m.settings.color} disabled={disabled} aria-label="Heading colour"
                  onChange={(e) => set({ color: e.target.value.toLowerCase() })} />
              ) : (
                <span className="note">The page&apos;s own</span>
              )}
            </span>
          </>
        )}

        {m.type === "leaderboard" && (
          <>
            <label htmlFor={`${id}-heading`}>Heading</label>
            <input id={`${id}-heading`} type="text" maxLength={SITE_HEADING_MAX} value={m.settings.heading} disabled={disabled} autoFocus
              placeholder="No heading" onChange={(e) => set({ heading: e.target.value })} />
            <span />
            <span className="note">Shows the top ten members, name and Total only, with a link to the full leaderboard. Visitors who are not signed in see only a note to sign in.</span>
          </>
        )}

        {m.type === "completed_tasks" && (
          <>
            <label htmlFor={`${id}-heading`}>Heading</label>
            <input id={`${id}-heading`} type="text" maxLength={SITE_HEADING_MAX} value={m.settings.heading} disabled={disabled} autoFocus
              placeholder="No heading" onChange={(e) => set({ heading: e.target.value })} />
            <span />
            <span className="note">Shows the five most recently completed tasks, newest first, each with the day it was done: the same list as Home&apos;s Recently completed tasks box. Visitors who are not signed in see only a note to sign in.</span>
          </>
        )}

        {m.type === "working_tasks" && (
          <>
            <label htmlFor={`${id}-heading`}>Heading</label>
            <input id={`${id}-heading`} type="text" maxLength={SITE_HEADING_MAX} value={m.settings.heading} disabled={disabled} autoFocus
              placeholder="No heading" onChange={(e) => set({ heading: e.target.value })} />
            <span />
            <span className="note">Shows every task being worked on right now (status &ldquo;doing&rdquo;), in the task list&apos;s order: the same list as Home&apos;s Currently working tasks box. Visitors who are not signed in see only a note to sign in.</span>
          </>
        )}

        {m.type === "latestMembers" && (
          <>
            <label htmlFor={`${id}-heading`}>Heading</label>
            <input id={`${id}-heading`} type="text" maxLength={SITE_HEADING_MAX} value={m.settings.heading} disabled={disabled} autoFocus
              placeholder="No heading" onChange={(e) => set({ heading: e.target.value })} />
            <span />
            <span className="note">Shows the five newest members, newest first, as Home&apos;s Latest members box does: each one&apos;s avatar, their name if their profile shows it, and the day they joined, with a link to all members. Visitors who are not signed in see only a note to sign in.</span>
          </>
        )}

        {m.type === "timeline" && (
          <>
            <label htmlFor={`${id}-heading`}>Heading</label>
            <input id={`${id}-heading`} type="text" maxLength={SITE_HEADING_MAX} value={m.settings.heading} disabled={disabled} autoFocus
              placeholder="No heading" onChange={(e) => set({ heading: e.target.value })} />
            <label htmlFor={`${id}-timeframe`}>Timeframe</label>
            <select id={`${id}-timeframe`} value={m.settings.timeframe} disabled={disabled}
              onChange={(e) => set({ timeframe: e.target.value as SiteTimelineTimeframe })}>
              {SITE_TIMELINE_TIMEFRAMES.map((t) => <option key={t.key} value={t.key}>{t.label}</option>)}
            </select>
            <span />
            <span className="note">Shows the Evolution scroller from Home, holding only the changes merged in this timeframe, counted back from the day the page is viewed. All time shows every change Home shows. Visitors who are not signed in see only a note to sign in.</span>
          </>
        )}

        {m.type === "poll" && (
          <>
            <label htmlFor={`${id}-question`}>Question</label>
            <input id={`${id}-question`} type="text" maxLength={SITE_POLL_QUESTION_MAX} value={m.settings.question} disabled={disabled} autoFocus
              onChange={(e) => set({ question: e.target.value })} />
          </>
        )}

        {m.type === "quiz" && (
          <>
            <label htmlFor={`${id}-title`}>Quiz title</label>
            <input id={`${id}-title`} type="text" maxLength={SITE_QUIZ_TITLE_MAX} value={m.settings.title} disabled={disabled} autoFocus
              onChange={(e) => set({ title: e.target.value })} />
          </>
        )}

        {m.type === "video" && (
          <VideoFields settings={m.settings} disabled={disabled} onChange={(settings) => onChange({ ...m, settings })} work={videoWork()} />
        )}

        {m.type === "videoTable" && (
          <VideoTableFields settings={m.settings} disabled={disabled} onChange={(settings) => onChange({ ...m, settings })} videoWork={videoWork} />
        )}

        {m.type === "image" && (
          <>
            <label htmlFor={`${id}-url`}>Picture address</label>
            <input id={`${id}-url`} type="url" inputMode="url" maxLength={SITE_ADDRESS_MAX} value={m.settings.url} disabled={disabled} autoFocus
              placeholder="https://…" onChange={(e) => set({ url: e.target.value })} />
            <span className="picture-upload">
              <button type="button" disabled={disabled || uploading} onClick={() => fileBox.current?.click()}>
                {uploading ? "Uploading…" : "Upload"}
              </button>
              <input ref={fileBox} type="file" hidden accept={SITE_IMAGE_UPLOAD_TYPES.join(",")} disabled={disabled || uploading}
                aria-label="Picture to upload"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = "";
                  if (file) void upload(file);
                }} />{" "}
              <span className="note">A PNG, JPEG, GIF or WebP from your computer, at most 5 MB. Then save the page.</span>
              {uploadError && <span className="error" role="alert"> {uploadError}</span>}
            </span>
            <label htmlFor={`${id}-alt`}>Description</label>
            <input id={`${id}-alt`} type="text" maxLength={SITE_IMAGE_ALT_MAX} value={m.settings.alt} disabled={disabled}
              placeholder="What the picture shows, for anyone who cannot see it" onChange={(e) => set({ alt: e.target.value })} />
            <label htmlFor={`${id}-width`}>Width (percent of the cell)</label>
            <input id={`${id}-width`} type="number" min={SITE_IMAGE_WIDTH_MIN} max={100} step={1} value={widthTyped ?? m.settings.width} disabled={disabled}
              onChange={(e) => {
                const typed = e.target.value;
                setWidthTyped(typed);
                const n = Number(typed);
                // A whole number already in range counts at once; anything else waits until the box is left.
                if (typed.trim() !== "" && Number.isInteger(n) && n >= SITE_IMAGE_WIDTH_MIN && n <= 100) set({ width: n });
              }}
              onBlur={() => {
                if (widthTyped === null) return;
                set({ width: siteImageWidth(widthTyped.trim() === "" ? m.settings.width : widthTyped) });
                setWidthTyped(null);
              }} />
          </>
        )}

        {m.type === "button" && (
          <>
            <label htmlFor={`${id}-label`}>Words</label>
            <input id={`${id}-label`} type="text" maxLength={SITE_BUTTON_LABEL_MAX} value={m.settings.label} disabled={disabled} autoFocus
              onChange={(e) => set({ label: e.target.value })} />
            <label htmlFor={`${id}-href`}>Link</label>
            <input id={`${id}-href`} type="text" inputMode="url" maxLength={SITE_ADDRESS_MAX} value={m.settings.href} disabled={disabled}
              placeholder="/about or https://…" onChange={(e) => set({ href: e.target.value })} />
            <label htmlFor={`${id}-new-tab`}>Open in a new tab</label>
            <input id={`${id}-new-tab`} type="checkbox" checked={m.settings.newTab} disabled={disabled} onChange={(e) => set({ newTab: e.target.checked })} />
            <label htmlFor={`${id}-bg`}>Button colour</label>
            <input id={`${id}-bg`} type="color" value={m.settings.color} disabled={disabled} onChange={(e) => set({ color: e.target.value.toLowerCase() })} />
            <label htmlFor={`${id}-fg`}>Words colour</label>
            <input id={`${id}-fg`} type="color" value={m.settings.textColor} disabled={disabled} onChange={(e) => set({ textColor: e.target.value.toLowerCase() })} />
          </>
        )}
      </div>

      {m.type === "poll" && <PollAnswers answers={m.settings.answers} disabled={disabled} onChange={(answers) => set({ answers })} />}

      {m.type === "quiz" && <QuizQuestions questions={m.settings.questions} disabled={disabled} onChange={(questions) => set({ questions })} />}

      {m.type === "wordCloud" && <WordCloudFields settings={m.settings} styleGroup={<StyleGroup module={m} disabled={disabled} onChange={onChange} />} disabled={disabled} onChange={set} onWeightsSuggested={onWeightsSuggested}
        holdSave={() => holdSave("weights")} />}

      {m.type === "text" && (
        <CommentEditor label="Text" value={m.settings.body} maxLength={SITE_TEXT_MAX} autoFocus disabled={disabled}
          placeholder="Type the words. **bold**, *italic*, lines starting - for a list, [words](https://…) for a link."
          onChange={(body) => set({ body })} />
      )}

      {m.type !== "wordCloud" && <StyleGroup module={m} disabled={disabled} onChange={onChange} />}

      {problem && <p className="error" role="alert">{problem} Fix it before you save.</p>}
    </aside>
  );
}

/** A poll's answers (WC-336): typed, added, removed and reordered. Each keeps its id, so its votes follow it. */
function PollAnswers({ answers, disabled, onChange }: { answers: SitePollAnswer[]; disabled: boolean; onChange: (next: SitePollAnswer[]) => void }) {
  const move = (i: number, by: -1 | 1) => {
    const next = [...answers];
    [next[i], next[i + by]] = [next[i + by], next[i]];
    onChange(next);
  };
  return (
    <fieldset className="poll-answers">
      <legend>Answers</legend>
      {answers.map((a, i) => (
        <div key={a.id} className="poll-answer-row">
          <input type="text" maxLength={SITE_POLL_ANSWER_MAX} value={a.text} disabled={disabled} aria-label={`Answer ${i + 1}`}
            onChange={(e) => onChange(answers.map((x) => (x.id === a.id ? { ...x, text: e.target.value } : x)))} />
          <button type="button" disabled={disabled || i === 0} onClick={() => move(i, -1)} aria-label={`Move answer ${i + 1} up`}>↑</button>
          <button type="button" disabled={disabled || i === answers.length - 1} onClick={() => move(i, 1)} aria-label={`Move answer ${i + 1} down`}>↓</button>
          <button type="button" disabled={disabled || answers.length <= SITE_POLL_ANSWERS_MIN} onClick={() => onChange(answers.filter((x) => x.id !== a.id))}
            aria-label={`Remove answer ${i + 1}`}>Remove</button>
        </div>
      ))}
      <button type="button" disabled={disabled || answers.length >= SITE_POLL_ANSWERS_MAX}
        onClick={() => onChange([...answers, { id: newSitePollAnswerId(answers), text: "" }])}>Add answer</button>
      <p className="note">From {SITE_POLL_ANSWERS_MIN} to {SITE_POLL_ANSWERS_MAX} answers. Each signed-in member votes once, on a published page, and then sees the results. Changing an answer&apos;s words keeps its votes; removing it hides them.</p>
    </fieldset>
  );
}

const isMarked = (q: SiteQuizQuestion, id: string) => (Array.isArray(q.correct) ? q.correct.includes(id) : q.correct === id);

/** `q.correct` after the answer `id` is clicked: ticked or unticked for Choose all that apply (WC-338), else the one. */
const marked = (q: SiteQuizQuestion, id: string) => {
  if (q.kind !== "multi") return id;
  const now = Array.isArray(q.correct) ? q.correct : [];
  return now.includes(id) ? now.filter((x) => x !== id) : [...now, id];
};

/** A Type the answer question's accepted answers (WC-338). */
function AcceptedAnswers({ number, accepted, disabled, onChange }: { number: number; accepted: string[]; disabled: boolean; onChange: (next: string[]) => void }) {
  return (
    <>
      <p className="note">Accepted answers (capital letters and spaces at the ends are ignored):</p>
      {accepted.map((words, j) => (
        <div key={j} className="poll-answer-row">
          <input type="text" maxLength={SITE_QUIZ_ANSWER_MAX} value={words} disabled={disabled} aria-label={`Accepted answer ${j + 1} of question ${number}`}
            onChange={(e) => onChange(accepted.map((x, k) => (k === j ? e.target.value : x)))} />
          <button type="button" disabled={disabled || accepted.length <= 1} onClick={() => onChange(accepted.filter((_, k) => k !== j))}
            aria-label={`Remove accepted answer ${j + 1} of question ${number}`}>Remove</button>
        </div>
      ))}
      <button type="button" disabled={disabled || accepted.length >= SITE_QUIZ_ACCEPTED_MAX} onClick={() => onChange([...accepted, ""])}>Add accepted answer</button>
    </>
  );
}

/** A quiz's questions (WC-337): added, removed and reordered, each with its right answer marked. */
function QuizQuestions({ questions, disabled, onChange }: { questions: SiteQuizQuestion[]; disabled: boolean; onChange: (next: SiteQuizQuestion[]) => void }) {
  const id = useId();
  const change = (next: SiteQuizQuestion) => onChange(questions.map((q) => (q.id === next.id ? next : q)));
  const move = (i: number, by: -1 | 1) => {
    const next = [...questions];
    [next[i], next[i + by]] = [next[i + by], next[i]];
    onChange(next);
  };
  const retype = (q: SiteQuizQuestion, kind: SiteQuizKind) => change({ ...newSiteQuizQuestion(kind), id: q.id, text: q.text });
  return (
    <fieldset className="poll-answers">
      <legend>Questions</legend>
      {questions.map((q, i) => (
        <div key={q.id} className="quiz-question-box">
          <div className="section-head">
            <strong>Question {i + 1}</strong>
            <span className="section-moves">
              <button type="button" disabled={disabled || i === 0} onClick={() => move(i, -1)} aria-label={`Move question ${i + 1} up`}>↑</button>{" "}
              <button type="button" disabled={disabled || i === questions.length - 1} onClick={() => move(i, 1)} aria-label={`Move question ${i + 1} down`}>↓</button>{" "}
              <button type="button" disabled={disabled || questions.length <= 1} onClick={() => onChange(questions.filter((x) => x.id !== q.id))}
                aria-label={`Remove question ${i + 1}`}>Remove</button>
            </span>
          </div>
          <select value={q.kind} disabled={disabled} aria-label={`Question ${i + 1} type`} onChange={(e) => retype(q, e.target.value as SiteQuizKind)}>
            {SITE_QUIZ_KINDS.map((k) => <option key={k.key} value={k.key}>{k.label}</option>)}
          </select>
          <input type="text" maxLength={SITE_QUIZ_QUESTION_MAX} value={q.text} disabled={disabled} aria-label={`Question ${i + 1} words`}
            placeholder={q.kind === "truefalse" ? "The statement" : "The question"} onChange={(e) => change({ ...q, text: e.target.value })} />
          {q.kind === "typed" ? (
            <AcceptedAnswers number={i + 1} accepted={Array.isArray(q.correct) ? q.correct : []} disabled={disabled}
              onChange={(correct) => change({ ...q, correct })} />
          ) : <p className="note">{q.kind === "multi" ? "Tick every right answer:" : "Mark the right answer:"}</p>}
          {siteQuizChoices(q).map((a, j) => (
            <div key={a.id} className="poll-answer-row">
              <input type={q.kind === "multi" ? "checkbox" : "radio"} name={`${id}-${q.id}`} checked={isMarked(q, a.id)} disabled={disabled}
                aria-label={`Answer ${j + 1} of question ${i + 1} is correct`} onChange={() => change({ ...q, correct: marked(q, a.id) })} style={{ flex: "none" }} />
              {q.kind === "truefalse" ? (
                <span>{a.text}</span>
              ) : (
                <>
                  <input type="text" maxLength={SITE_QUIZ_ANSWER_MAX} value={a.text} disabled={disabled} aria-label={`Answer ${j + 1} of question ${i + 1}`}
                    onChange={(e) => change({ ...q, answers: q.answers.map((x) => (x.id === a.id ? { ...x, text: e.target.value } : x)) })} />
                  <button type="button" disabled={disabled || q.answers.length <= SITE_QUIZ_ANSWERS_MIN}
                    onClick={() => change({ ...q, answers: q.answers.filter((x) => x.id !== a.id), correct: !isMarked(q, a.id) ? q.correct : q.kind === "multi" ? marked(q, a.id) : undefined })}
                    aria-label={`Remove answer ${j + 1} of question ${i + 1}`}>Remove</button>
                </>
              )}
            </div>
          ))}
          {(q.kind === "choice" || q.kind === "multi") && (
            <button type="button" disabled={disabled || q.answers.length >= SITE_QUIZ_ANSWERS_MAX}
              onClick={() => change({ ...q, answers: [...q.answers, { id: newSiteQuizAnswerId(q.answers), text: "" }] })}>Add answer</button>
          )}
        </div>
      ))}
      <button type="button" disabled={disabled || questions.length >= SITE_QUIZ_QUESTIONS_MAX}
        onClick={() => onChange([...questions, newSiteQuizQuestion("truefalse", questions)])}>Add question</button>
      <p className="note">From 1 to {SITE_QUIZ_QUESTIONS_MAX} questions. Each signed-in member takes the quiz once, on a published page, and then sees their score. The right answers are kept off the page.</p>
    </fieldset>
  );
}

/** The Style group (WC-313) for a module: the shared fields (StyleFields), tidied by core's withSiteModuleStyle. */
function StyleGroup({ module: m, disabled, onChange }: { module: SiteModule; disabled: boolean; onChange: (next: SiteModule) => void }) {
  return <StyleFields style={siteModuleStyleOf(m)} disabled={disabled} onSet={(change) => onChange(withSiteModuleStyle(m, change))} />;
}
