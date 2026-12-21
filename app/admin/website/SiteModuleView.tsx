/**
 * Draws one module of a page (WC-209): a heading, a block of text, a picture,
 * a button, a leaderboard (WC-237), the recently completed tasks (WC-265),
 * the currently working tasks (WC-307) or the latest members (WC-263). Nothing
 * is ever drawn as HTML: a
 * heading's words go into a text node, which React escapes; text is
 * WaveCenter's rich text, drawn by
 * the same component as a comment (app/tasks/RichText.tsx); a picture's
 * address and a button's link have already been checked by core
 * (core/website.ts: https: pictures; http:, https: or WaveCenter links).
 *
 * In the editor (`live` false) a button is drawn but does not go anywhere, so
 * a click never leaves unsaved work. A module with nothing in it yet says so
 * there (rule 7); on a live page it draws nothing.
 *
 * A leaderboard draws the rows the page read on the server (`leaderboard`,
 * app/lib/engagementStore.ts readLeaderboardTop): the top ten, name and
 * Total only. A visitor who is not signed in sees only a note to sign in, no
 * names and no scores. A failed read and an empty board each say so.
 *
 * A Recently completed tasks module (WC-265) draws the tasks the page read on
 * the server (`completed`, app/lib/taskReads.ts readRecentlyCompletedModule):
 * the same five as Home's box, each linking to its task with "done <date>".
 * A visitor who is not signed in sees only a note to sign in, no titles.
 *
 * A Currently working tasks module (WC-307) draws the tasks the page read on
 * the server (`working`, app/lib/taskReads.ts readCurrentlyWorkingModule):
 * the same ones, in the same order, as Home's box, each linking to its task.
 * A visitor who is not signed in sees only a note to sign in, no titles.
 *
 * Latest members draws the members the page read on the server
 * (`latestMembers`, app/lib/memberRoleStore.ts readLatestMembers): the same
 * box as Home's, newest first, each as their profile lets other members see
 * them. A visitor who is not signed in sees only a note to sign in, no names.
 *
 * A Poll (WC-336) draws its question and answers; on a live page, what the
 * visitor gets depends on `polls` (app/site/readSitePage.ts): a Vote form for
 * a member who has not voted, the results for one who has, and a note to sign
 * in for anyone else. In the editor and its preview (`polls` is "preview") it
 * looks as it does to a member who has not voted, and nothing is sent.
 *
 * A Quiz (WC-337) works the same way through `quizzes`: questions with a
 * Submit button for a member who has not taken it, their score and marks for
 * one who has. Its right answers are never drawn from the module.
 *
 * A Word cloud (WC-348) is drawn by app/site/SiteWordCloud.tsx from its own
 * settings; nothing is read for it.
 *
 * A Timeline slider (WC-264) draws Home's Evolution scroller, the same
 * component (app/tasks/Evolution.tsx), with the cards the page read on the
 * server (`timeline`, app/lib/evolutionReads.ts readTimelineModule) that fall
 * inside its timeframe. A visitor who is not signed in sees only a note to
 * sign in, and no picture link is ever made for them. In the editor (`live`
 * false) it says how many changes it holds instead, so a click on a card's
 * thread link never leaves unsaved work; the preview shows the scroller.
 */
import type { LeaderboardTop } from "../../../core/leaderboard.ts";
import { AVATARS } from "../../../core/profiles.ts";
import type { CurrentlyWorking } from "../../../core/currentlyWorking.ts";
import type { SitePolls } from "../../../core/sitePolls.ts";
import type { SiteQuizzes } from "../../../core/siteQuizzes.ts";
import { completedDay, type RecentlyCompleted } from "../../../core/recentlyCompleted.ts";
import { siteButtonHref, siteImageUrl, siteModuleDrawsLive, siteModuleStyle, siteTimelineTimeframeLabel, type SiteLatestMembers, type SiteModule, type SiteTimelineSettings } from "../../../core/website.ts";
import { shownName } from "../../members/memberView";
import Evolution from "../../tasks/Evolution";
import { timelineCards, timelineEmptyNote, type SiteTimeline } from "../../tasks/evolutionView";
import RichText from "../../tasks/RichText";
import SitePoll from "../../site/SitePoll";
import SiteVideo from "../../site/SiteVideo";
import SiteVideoTable from "../../site/SiteVideoTable";
import SiteQuiz from "../../site/SiteQuiz";
import SiteWordCloud from "../../site/SiteWordCloud";

/** Where the full leaderboard is. */
const FULL_LEADERBOARD = "/game/leaderboard";

/** Where every member is listed. */
const ALL_MEMBERS = "/members";

/** Join dates are shown in Mountain time, Dane's own, as on Home. */
const DAY = new Intl.DateTimeFormat("en-US", { timeZone: "America/Denver", month: "short", day: "numeric", year: "numeric" });

type ModuleViewProps = Parameters<typeof ModuleBody>[0];

/**
 * A module drawn inside its own box when it has a style (WC-313:
 * background, border, padding, margin, alignment; core's siteModuleStyle).
 * One place, so the editor, the device preview and the public page all draw
 * the same box. A module with no style gets no box, so a page made before
 * WC-313 draws exactly as it did.
 */
export default function SiteModuleView(props: ModuleViewProps) {
  if (props.live && !siteModuleDrawsLive(props.module)) return null;
  const body = <ModuleBody {...props} />;
  return props.module.style ? <div className="site-module-box" style={siteModuleStyle(props.module)}>{body}</div> : body;
}

function ModuleBody({ module: m, live = false, leaderboard, completed, working, latestMembers, timeline, polls, quizzes }: {
  module: SiteModule;
  live?: boolean;
  /** The leaderboard read on the server, for a Leaderboard module; missing reads as not loaded. */
  leaderboard?: LeaderboardTop;
  /** The recently completed tasks read on the server, for that module; missing reads as not loaded. */
  completed?: RecentlyCompleted;
  /** The tasks being worked on read on the server, for that module; missing reads as not loaded. */
  working?: CurrentlyWorking;
  /** The newest members read on the server, for a Latest members module; missing reads as not loaded. */
  latestMembers?: SiteLatestMembers;
  /** The changes read on the server, for a Timeline slider; missing reads as not loaded. */
  timeline?: SiteTimeline;
  /** What each Poll shows this visitor; missing reads as not loaded. */
  polls?: SitePolls;
  /** What each Quiz shows this visitor; missing reads as not loaded. */
  quizzes?: SiteQuizzes;
}) {
  if (live && !siteModuleDrawsLive(m)) return null;
  const empty = (words: string) => (live ? null : <p className="note">{words}</p>);
  switch (m.type) {
    case "heading": {
      if (!m.settings.text) return empty("Empty heading: type its words in the panel.");
      const Tag = m.settings.level;
      return <Tag className="site-heading" style={{ color: m.settings.color || undefined }}>{m.settings.text}</Tag>;
    }
    case "text":
      return m.settings.body ? <RichText body={m.settings.body} className="site-text" /> : empty("Empty text: type its words in the panel.");
    case "image": {
      const url = siteImageUrl(m.settings.url);
      if (!url) return empty(m.settings.url ? "This picture's address cannot be used: it must start with https://." : "No picture yet: give its address in the panel.");
      // A picture from anywhere on the web: plain <img>, not next/image, which would fetch it through the web server.
      // eslint-disable-next-line @next/next/no-img-element
      return <img className="site-image" src={url} alt={m.settings.alt} style={{ width: `${m.settings.width}%` }} loading="lazy" />;
    }
    case "video":
      return siteModuleDrawsLive(m) ? <SiteVideo settings={m.settings} /> : empty("No video yet: paste a YouTube address or upload an .mp4 in the panel.");
    case "videoTable":
      return siteModuleDrawsLive(m) ? <SiteVideoTable settings={m.settings} /> : empty("No videos yet: add them to the table in the panel.");
    case "button": {
      const style = { background: m.settings.color, color: m.settings.textColor, borderColor: m.settings.color };
      const label = m.settings.label || "Button";
      const href = siteButtonHref(m.settings.href);
      if (live && href) {
        return (
          <a className="site-button" style={style} href={href} {...(m.settings.newTab ? { target: "_blank", rel: "noopener noreferrer" } : {})}>
            {label}
          </a>
        );
      }
      if (live) return <span className="site-button" style={style}>{label}</span>;
      return (
        <span>
          <span className="site-button" style={style}>{label}</span>
          <span className="note"> {href ? `→ ${href}` : m.settings.href ? "This link cannot be used." : "No link yet."}</span>
        </span>
      );
    }
    case "leaderboard":
      return <LeaderboardModule heading={m.settings.heading} top={leaderboard} live={live} />;
    case "completed_tasks":
      return <CompletedTasksModule heading={m.settings.heading} completed={completed} live={live} />;
    case "working_tasks":
      return <WorkingTasksModule heading={m.settings.heading} working={working} live={live} />;
    case "latestMembers":
      return <LatestMembersModule heading={m.settings.heading} latest={latestMembers} live={live} />;
    case "timeline":
      return <TimelineModule settings={m.settings} timeline={timeline} live={live} />;
    case "poll":
      return <SitePoll moduleId={m.id} settings={m.settings} polls={polls} live={live} />;
    case "quiz":
      return <SiteQuiz moduleId={m.id} settings={m.settings} quizzes={quizzes} live={live} />;
    case "wordCloud":
      return siteModuleDrawsLive(m) ? <SiteWordCloud settings={m.settings} /> : empty("Empty word cloud: add words in the panel.");
  }
}

/**
 * The Evolution scroller (WC-264), holding only the changes merged inside the
 * module's timeframe, oldest first as on Home. Every empty case says why
 * (rule 7); the smaller failures (pictures, credits) show above the cards,
 * as on Home.
 */
function TimelineModule({ settings, timeline, live }: { settings: SiteTimelineSettings; timeline: SiteTimeline | undefined; live: boolean }) {
  let body;
  if (!timeline) {
    body = <p className="error" role="alert">The changes could not be loaded just now. Try reloading in a minute.</p>;
  } else if (timeline.kind === "signed-out") {
    body = <p className="note">{live ? <a href="/sign-in">Sign in</a> : <span className="site-leaderboard-link">Sign in</span>} to see the timeline of changes to WaveCenter.</p>;
  } else if (timeline.kind === "failed") {
    body = <p className="error" role="alert">{timeline.problem}</p>;
  } else {
    const cards = timelineCards(timeline.cards, settings.timeframe, new Date());
    const empty = timelineEmptyNote(timeline.recorded, timeline.cards.length, cards.length, settings.timeframe);
    body = empty ? (
      <p className="note" role="status">{empty}</p>
    ) : (
      <>
        {timeline.problems.map((p) => <p key={p} className="error" role="alert">{p}</p>)}
        {live ? (
          <Evolution cards={cards} />
        ) : (
          <p className="note">
            The Evolution scroller from Home, holding {cards.length} change{cards.length === 1 ? "" : "s"} ({siteTimelineTimeframeLabel(settings.timeframe).toLowerCase()}), oldest first. The preview shows it as visitors see it.
          </p>
        )}
      </>
    );
  }
  return (
    <div className="site-timeline">
      {settings.heading && <h3 className="site-heading">{settings.heading}</h3>}
      {body}
    </div>
  );
}

/**
 * The most recently completed tasks (WC-265), drawn as Home's box draws them:
 * each title a link to its task, with "done <date>" beside it in Mountain
 * time. In the editor (`live` false) the links are plain words, so a click
 * never leaves unsaved work.
 */
function CompletedTasksModule({ heading, completed, live }: { heading: string; completed: RecentlyCompleted | undefined; live: boolean }) {
  const link = (href: string, words: string) => (live ? <a href={href}>{words}</a> : <span className="site-leaderboard-link">{words}</span>);
  let body;
  if (!completed) {
    body = <p className="error" role="alert">The recently completed tasks could not be loaded just now. Try reloading in a minute.</p>;
  } else if (completed.kind === "signed-out") {
    body = <p className="note">{link("/sign-in", "Sign in")} to see the recently completed tasks.</p>;
  } else if (completed.kind === "failed") {
    body = <p className="error" role="alert">{completed.problem}</p>;
  } else if (completed.rows.length === 0) {
    body = <p className="note" role="status">No task has been completed yet.</p>;
  } else {
    body = (
      <ul className="plain site-completed-tasks-rows">
        {completed.rows.map((t) => {
          const day = completedDay(t.completedAt);
          return (
            <li key={t.id}>
              {link(`/tasks/${t.id}`, t.title || "(untitled task)")}
              {day && <span className="note"> done {day}</span>}
            </li>
          );
        })}
      </ul>
    );
  }
  return (
    <div className="site-completed-tasks">
      {heading && <h3 className="site-heading">{heading}</h3>}
      {body}
    </div>
  );
}

/**
 * The tasks being worked on right now (WC-307), drawn as Home's box draws
 * them: each title a link to its task. In the editor (`live` false) the links
 * are plain words, so a click never leaves unsaved work.
 */
function WorkingTasksModule({ heading, working, live }: { heading: string; working: CurrentlyWorking | undefined; live: boolean }) {
  const link = (href: string, words: string) => (live ? <a href={href}>{words}</a> : <span className="site-leaderboard-link">{words}</span>);
  let body;
  if (!working) {
    body = <p className="error" role="alert">The tasks being worked on could not be loaded just now. Try reloading in a minute.</p>;
  } else if (working.kind === "signed-out") {
    body = <p className="note">{link("/sign-in", "Sign in")} to see the tasks being worked on.</p>;
  } else if (working.kind === "failed") {
    body = <p className="error" role="alert">{working.problem}</p>;
  } else if (working.rows.length === 0) {
    body = <p className="note" role="status">No task is being worked on right now.</p>;
  } else {
    body = (
      <ul className="plain site-completed-tasks-rows">
        {working.rows.map((t) => (
          <li key={t.id}>{link(`/tasks/${t.id}`, t.title || "(untitled task)")}</li>
        ))}
      </ul>
    );
  }
  return (
    <div className="site-completed-tasks site-working-tasks">
      {heading && <h3 className="site-heading">{heading}</h3>}
      {body}
    </div>
  );
}

/**
 * The newest members (WC-263), as Home's Latest members box shows them: avatar,
 * name as their profile allows, the day they joined, then a link to all
 * members. In the editor (`live` false) the links are drawn as plain words, so
 * a click never leaves unsaved work.
 */
function LatestMembersModule({ heading, latest, live }: { heading: string; latest: SiteLatestMembers | undefined; live: boolean }) {
  const link = (href: string, words: string) => (live ? <a href={href}>{words}</a> : <span className="site-leaderboard-link">{words}</span>);
  let body;
  if (!latest) {
    body = <p className="error" role="alert">The members could not be loaded just now. Try reloading in a minute.</p>;
  } else if (latest.kind === "signed-out") {
    body = <p className="note">{link("/sign-in", "Sign in")} to see the latest members.</p>;
  } else if (latest.kind === "not-allowed") {
    body = <p className="note" role="status">Your role, <b>{latest.roleName}</b>, may not see the list of members.</p>;
  } else if (latest.kind === "failed") {
    body = <p className="error" role="alert">{latest.problem}</p>;
  } else if (latest.members.length === 0) {
    body = <p className="error" role="alert">No members came back, not even you. The members list could not be read; try reloading the page.</p>;
  } else {
    body = (
      <ul className="plain site-latest-members">
        {latest.members.map((m) => (
          <li key={m.memberId}>
            <span aria-hidden="true">{AVATARS.find((a) => a.id === m.avatar)?.symbol ?? "👤"}</span> {shownName(m)}{" "}
            <span className="note">joined {DAY.format(new Date(m.joinedAt))}</span>
          </li>
        ))}
      </ul>
    );
  }
  return (
    <div className="site-latest">
      {heading && <h3 className="site-heading">{heading}</h3>}
      {body}
      {latest?.kind === "rows" && latest.members.length > 0 && <p className="site-leaderboard-more">{link(ALL_MEMBERS, "All members →")}</p>}
    </div>
  );
}

/**
 * The top of the Game leaderboard (WC-237): rank, name and Total, then a link
 * to the full board. In the editor (`live` false) the links are drawn as
 * plain words, so a click never leaves unsaved work.
 */
function LeaderboardModule({ heading, top, live }: { heading: string; top: LeaderboardTop | undefined; live: boolean }) {
  const link = (href: string, words: string) => (live ? <a href={href}>{words}</a> : <span className="site-leaderboard-link">{words}</span>);
  let body;
  if (!top) {
    body = <p className="error" role="alert">The leaderboard could not be loaded just now. Try reloading in a minute.</p>;
  } else if (top.kind === "signed-out") {
    body = <p className="note">{link("/sign-in", "Sign in")} to see the leaderboard.</p>;
  } else if (top.kind === "failed") {
    body = <p className="error" role="alert">{top.problem}</p>;
  } else if (top.rows.length === 0) {
    body = <p className="note" role="status">There is nobody on the leaderboard yet: WaveCenter has no members to rank.</p>;
  } else {
    body = (
      <ol className="site-leaderboard-rows">
        {top.rows.map((row, i) => (
          <li key={i}>
            <span className="site-leaderboard-rank">{row.rank}</span>
            <span className="site-leaderboard-name">{row.named ? row.name : <i>{row.name}</i>}</span>
            <b className="site-leaderboard-total">{row.total.toLocaleString("en-US")}</b>
          </li>
        ))}
      </ol>
    );
  }
  return (
    <div className="site-leaderboard">
      {heading && <h3 className="site-heading">{heading}</h3>}
      {body}
      {top?.kind !== "signed-out" && <p className="site-leaderboard-more">{link(FULL_LEADERBOARD, "See the full leaderboard")}</p>}
    </div>
  );
}
