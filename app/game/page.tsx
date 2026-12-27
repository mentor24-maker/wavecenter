import Link from "next/link";
import type { ReactNode } from "react";
import { redirect } from "next/navigation";
import { isWired, mayManageScoring, summarizeScoringRuleVotes, type Engagement, type ScoringPhase, type ScoringRule, type ScoringRuleVoteSummary } from "../../core/game.ts";
import { scoreFinishedTasks } from "../../core/score.ts";
import type { Task } from "../../core/tasks.ts";
import { headerPoints, supabaseEngagementLedger, supabaseScoringPhaseStore } from "../lib/engagementStore";
import { finalWhen } from "../lib/scoringPhaseText";
import { readFinishedTasks } from "../lib/taskStore";
import { readScoreBreakdowns } from "../lib/taskReads";
import TaskScore from "../tasks/TaskScore";
import type { ScoreBreakdown } from "../tasks/scoreView";
import { headerName } from "../lib/memberProfileStore";
import { headerIsAdmin, myRole, readRolesAndPermissions } from "../lib/memberRoleStore";
import { supabaseScoringRuleVoteStore } from "../lib/scoringRuleVoteStore";
import { currentUser, SIGN_IN_CHECK_FAILED, supabaseForRequest } from "../lib/supabase";
import { MessageProvider } from "../MessageStrip";
import SiteHeader from "../SiteHeader";
import ExploreDialog from "./ExploreDialog";
import FinishedTasksTable from "./FinishedTasksTable";
import GameMenu from "./GameMenu";
import RuleVoteCells from "./RuleVoteCells";
import TitleRow from "../TitleRow";

/** How many of the member's engagements the page lists. */
const LATEST = 50;

/** Times are shown in Mountain time, Dane's own. */
const WHEN = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/Denver",
  month: "short",
  day: "numeric",
  year: "numeric",
  hour: "numeric",
  minute: "2-digit",
  timeZoneName: "short",
});

/** A day (a task's start or finish), in Mountain time. */
const DAY = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/Denver",
  month: "short",
  day: "numeric",
  year: "numeric",
});

type Read<T> = { value: T; error: null } | { value: null; error: string };

async function read<T>(load: () => Promise<T>): Promise<Read<T>> {
  try {
    return { value: await load(), error: null };
  } catch (err) {
    return { value: null, error: err instanceof Error ? err.message : String(err) };
  }
}

/**
 * The Game page (My Points in the Game menu): the signed-in member's points total, their finished tasks
 * and what those are worth, how points are earned (the scoring rules), and
 * their latest engagements, newest first. An admin also gets Manage in the Game
 * menu (./manage), where the rules change. A visitor who is not signed in is
 * sent to sign in. Every part that could not be read says so on its own, and
 * an empty list says why it is empty (engineering rule 7).
 *
 * Each section is a pod: a few summary numbers at a glance, and an Explore
 * link that opens its full table in a pop-up (ExploreDialog). A pod whose
 * section could not be read, or is empty, says so and has no Explore link.
 */
export default async function Game() {
  const supabase = await supabaseForRequest();
  const { user, checkFailed } = supabase ? await currentUser(supabase) : { user: null, checkFailed: false };

  // Signed out, with nothing gone wrong: go and sign in. A missing database
  // or a failed sign-in check is said on this page instead, not hidden by a bounce.
  if (supabase && !user && !checkFailed) redirect("/sign-in");

  if (!supabase || !user) {
    return (
      <>
        <SiteHeader />
        <main>
          <TitleRow title="Game" />
          <GameMenu current="points" />
          {!supabase ? (
            <p className="error" role="alert">This copy of WaveCenter has no database settings, so there are no points to show.</p>
          ) : (
            <p className="error" role="alert">{SIGN_IN_CHECK_FAILED}</p>
          )}
        </main>
      </>
    );
  }

  const ledger = supabaseEngagementLedger(supabase, user.id);
  const [name, isAdmin, rules, total, latest, finished, role, lists, points, phase, ruleVotes] = await Promise.all([
    headerName(supabase, user),
    headerIsAdmin(supabase, user.id),
    read(() => ledger.rules()),
    read(() => ledger.total()),
    read(() => ledger.latest(LATEST)),
    read(() => readFinishedTasks(supabase, user.id)),
    read(() => myRole(supabase, user.id)),
    read(() => readRolesAndPermissions(supabase)),
    headerPoints(supabase, user.id),
    read(() => supabaseScoringPhaseStore(supabase).phase()),
    read(async () => summarizeScoringRuleVotes(await supabaseScoringRuleVoteStore(supabase, user.id).all(), user.id)),
  ]);
  // How each finished task's points were worked out, for its points pop-up (WC-300).
  const breakdowns = finished.error === null && finished.value.length
    ? await readScoreBreakdowns(supabase, finished.value)
    : { breakdowns: new Map<string, ScoreBreakdown>(), error: null };
  // The menu's Manage item shows only when the role and grants were read and allow it.
  const mayManage = role.error === null && lists.error === null && mayManageScoring({ role: role.value, grants: lists.value.grants });

  return (
    <>
      <SiteHeader name={name} isAdmin={isAdmin} points={points} />
      <MessageProvider>
      <main>
        <TitleRow title="Game" />
        <GameMenu current="points" mayManage={mayManage} />
        <p>
          Everything you do in WaveCenter is recorded and earns points. The points are set by the rules below, never
          by the tool you used.
        </p>

        <div className="pods">
          <section className="pod pod-points" aria-labelledby="pod-points">
            <h2 id="pod-points">Total Points</h2>
            <TotalPoints granular={total} finished={finished} />
            <PhaseLine phase={phase} />
            <p className="note">
              <Link href="/game/how-points-work">Explain how points work</Link>
            </p>
          </section>

          <FinishedTasks finished={finished} breakdowns={breakdowns} />
          <RulesTable rules={rules} votes={ruleVotes} />
          <History latest={latest} rules={rules.value ?? []} />
        </div>
      </main>
      </MessageProvider>
    </>
  );
}

/**
 * The first box's number: granular (the ledger total) plus globular (the points
 * on the member's finished tasks), the same split the leaderboard uses. If
 * either part could not be read the box says which, and shows no total, so a
 * total never silently leaves a part out (engineering rules 6 and 7).
 */
function TotalPoints({ granular, finished }: { granular: Read<number>; finished: Read<Task[]> }) {
  const n = (value: number) => value.toLocaleString("en-US");
  const globular = finished.error === null ? scoreFinishedTasks(finished.value).total : null;
  const problems = [
    granular.error !== null && `Your granular points could not be loaded: ${granular.error}.`,
    finished.error !== null && `Your globular points could not be loaded: ${finished.error}.`,
  ].filter((m): m is string => m !== false);
  return (
    <>
      {granular.error === null && globular !== null && (
        <p className="pod-big">
          <b>{n(granular.value + globular)}</b>
        </p>
      )}
      <p className="pod-parts">
        <span>Granular: {granular.error === null ? n(granular.value) : "not loaded"}</span>
        <span>Globular: {globular !== null ? n(globular) : "not loaded"}</span>
      </p>
      {problems.map((m) => (
        <p key={m} className="error" role="alert">{m} Try reloading the page.</p>
      ))}
    </>
  );
}

/** Every member sees whether their points may still be rescored, or are final. */
function PhaseLine({ phase }: { phase: Read<ScoringPhase> }) {
  if (phase.error !== null) {
    return <p className="error" role="alert">Whether points are final could not be loaded: {phase.error}. Try reloading the page.</p>;
  }
  return phase.value.provisional ? (
    <p className="note">
      Points are <b>provisional</b>: while this DEO&apos;s values settle, an admin may rescore past points to what each action
      is worth today.
    </p>
  ) : (
    <p className="note">
      Points are <b>final</b> since {finalWhen(phase.value)}: what you have earned stays earned.
    </p>
  );
}

/** One pod: its heading, its summary, and an Explore link when it has a table. */
function Pod({ id, title, explore, children }: { id: string; title: string; explore?: ReactNode; children: ReactNode }) {
  return (
    <section className={`pod pod-${id}`} aria-labelledby={`pod-${id}`}>
      <h2 id={`pod-${id}`}>{title}</h2>
      {children}
      {explore !== undefined && <ExploreDialog title={title}>{explore}</ExploreDialog>}
    </section>
  );
}

/** A row of labelled numbers inside a pod. */
function Facts({ facts }: { facts: [label: string, value: ReactNode][] }) {
  return (
    <dl className="pod-facts">
      {facts.map(([label, value]) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}

/**
 * The member's finished tasks. In the Explore table each title opens the
 * task's page in a new tab, and each points number opens a pop-up with how
 * they were worked out (WC-300), or says why that could not be loaded.
 */
function FinishedTasks({ finished, breakdowns }: {
  finished: Read<Task[]>;
  breakdowns: { breakdowns: Map<string, ScoreBreakdown>; error: string | null };
}) {
  const title = "Your Finished Tasks";
  if (finished.error !== null) {
    return (
      <Pod id="finished" title={title}>
        <p className="error" role="alert">Your finished tasks could not be loaded: {finished.error}. Try reloading the page.</p>
      </Pod>
    );
  }
  if (!finished.value.length) {
    return (
      <Pod id="finished" title={title}>
        <p className="note">
          No finished tasks yet. Tick a task done on <Link href="/tasks">your list</Link> to earn its points.
        </p>
      </Pod>
    );
  }
  const score = scoreFinishedTasks(finished.value);
  const lastDone = finished.value.reduce<string | null>(
    (last, t) => (t.completedAt && (!last || Date.parse(t.completedAt) > Date.parse(last)) ? t.completedAt : last),
    null,
  );
  const table = (
    <FinishedTasksTable
      tasks={finished.value.map((t) => ({
        id: t.id,
        title: t.title,
        createdAt: t.createdAt,
        completedAt: t.completedAt,
        points: t.points,
        startedLabel: DAY.format(new Date(t.createdAt)),
        finishedLabel: t.completedAt ? DAY.format(new Date(t.completedAt)) : "Not recorded",
      }))}
      scoring={Object.fromEntries(finished.value.map((t) => [
        t.id,
        <TaskScore
          key={t.id}
          score={breakdowns.breakdowns.get(t.id)?.score ?? null}
          rating={breakdowns.breakdowns.get(t.id)?.rating ?? null}
          error={breakdowns.error}
        />,
      ]))}
    />
  );
  return (
    <Pod id="finished" title={title} explore={table}>
      <Facts
        facts={[
          ["Points", score.total.toLocaleString("en-US")],
          ["Finished", score.finished.toLocaleString("en-US")],
          ["Last finished", lastDone ? DAY.format(new Date(lastDone)) : "Not recorded"],
        ]}
      />
      <p className="note">
        The points here are the ones set on each task you have marked done. Explore, then click a task to open it or its
        points to see how they were worked out.
      </p>
    </Pod>
  );
}

/** What a rule's row shows when nobody has voted on it. */
const NO_VOTES: ScoringRuleVoteSummary = { average: null, voters: 0, mine: null };

/**
 * The scoring rules: what each action earns (the admin's value, the rule's
 * points) and, beside it, what members say it is worth: their average and
 * the signed-in member's own vote, which they cast, change or withdraw here.
 * The votes are collected and shown, not yet counted: an action still earns
 * the admin's value. If the votes could not be read, the table says so and
 * has no vote boxes.
 */
function RulesTable({ rules, votes }: { rules: Read<ScoringRule[]>; votes: Read<Map<string, ScoringRuleVoteSummary>> }) {
  const title = "How Points Are Earned";
  if (rules.error !== null) {
    return (
      <Pod id="rules" title={title}>
        <p className="error" role="alert">The scoring rules could not be loaded: {rules.error}. Try reloading the page.</p>
      </Pod>
    );
  }
  if (!rules.value.length) {
    return (
      <Pod id="rules" title={title}>
        <p className="error" role="alert">No scoring rules are set up in the database yet, so nothing can earn points. The game-layer migration has not been applied.</p>
      </Pod>
    );
  }
  const active = rules.value.filter((r) => isWired(r.kind)).length;
  const voted = votes.error === null ? rules.value.filter((r) => votes.value.has(r.kind)).length : 0;
  const table = (
    <>
      <p className="note">
        The admin&apos;s value is what an action earns today. Members&apos; votes on what each action is worth are collected and
        shown beside it, but do not change any points yet.
      </p>
      {votes.error !== null && (
        <p className="error" role="alert">The members&apos; votes could not be loaded, so you cannot vote right now: {votes.error}. Try reloading the page.</p>
      )}
      <div className="table-wrap">
      <table className="game compact members">
        <thead>
          <tr>
            <th scope="col">What You Do</th>
            <th scope="col">What Counts</th>
            <th scope="col" className="num vote-gap">Admin&apos;s Value</th>
            {votes.error === null && (
              <>
                <th scope="col" className="num vote-gap">Members&apos; Average</th>
                <th scope="col" className="vote-gap">Your Vote</th>
              </>
            )}
          </tr>
        </thead>
        <tbody>
          {rules.value.map((r) => (
            <tr key={r.kind}>
              <td>
                <b>{r.name}</b>
                {r.description && <span className="note block">{r.description}</span>}
                {!isWired(r.kind) && <span className="badge block">Not active yet: nothing records this action, so it earns nothing.</span>}
              </td>
              <td className="note">{r.criteria}</td>
              <td className="num vote-gap">{r.points}</td>
              {votes.error === null && <RuleVoteCells kind={r.kind} name={r.name} summary={votes.value.get(r.kind) ?? NO_VOTES} />}
            </tr>
          ))}
        </tbody>
      </table>
      </div>
    </>
  );
  return (
    <Pod id="rules" title={title} explore={table}>
      <Facts
        facts={[
          ["Rules", rules.value.length.toLocaleString("en-US")],
          ["Active", active.toLocaleString("en-US")],
          ["Not active yet", (rules.value.length - active).toLocaleString("en-US")],
          ["Voted on", votes.error === null ? voted.toLocaleString("en-US") : "Not loaded"],
        ]}
      />
      <p className="note">Explore to see what each action is worth and what counts, and to vote on what you think it should be worth.</p>
    </Pod>
  );
}

function History({ latest, rules }: { latest: Read<Engagement[]>; rules: ScoringRule[] }) {
  const title = "Your Latest Engagements";
  if (latest.error !== null) {
    return (
      <Pod id="engagements" title={title}>
        <p className="error" role="alert">Your engagements could not be loaded: {latest.error}. Try reloading the page.</p>
      </Pod>
    );
  }
  if (!latest.value.length) {
    return (
      <Pod id="engagements" title={title}>
        <p className="note">
          You have not earned any points yet. <Link href="/tasks">Make a task</Link> to earn your first.
        </p>
      </Pod>
    );
  }
  const names = new Map(rules.map((r) => [r.kind, r.name]));
  // A correction a rescore added is not an action: it says what it corrected.
  const what = (e: Engagement) => (e.rescoreId ? `Rescored ${names.get(e.kind) ?? e.kind}` : names.get(e.kind) ?? e.kind);
  const earned = latest.value.reduce((sum, e) => sum + e.points, 0);
  const newest = latest.value[0];
  const table = (
    <>
      <div className="table-wrap">
      <table className="game compact members">
        <thead>
          <tr>
            <th scope="col">What You Did</th>
            <th scope="col">When</th>
            <th scope="col">Tool</th>
            <th scope="col" className="num">Points</th>
          </tr>
        </thead>
        <tbody>
          {latest.value.map((e) => (
            <tr key={e.id}>
              <td>{what(e)}</td>
              <td className="note">{WHEN.format(new Date(e.createdAt))}</td>
              <td className="note">{e.tool}</td>
              <td className="num">{e.points < 0 ? e.points : `+${e.points}`}</td>
            </tr>
          ))}
        </tbody>
      </table>
      </div>
      {latest.value.length === LATEST && <p className="note">Showing your latest {LATEST}.</p>}
    </>
  );
  return (
    <Pod id="engagements" title={title} explore={table}>
      <Facts
        facts={[
          ["Shown", latest.value.length.toLocaleString("en-US")],
          ["Points in them", earned.toLocaleString("en-US")],
        ]}
      />
      <p className="pod-latest">
        Latest: <b>{what(newest)}</b> <span className="note">{WHEN.format(new Date(newest.createdAt))}</span>
      </p>
    </Pod>
  );
}
