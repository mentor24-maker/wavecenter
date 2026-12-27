import { redirect } from "next/navigation";
import { isWired, type ScoringPhase, type ScoringRule } from "../../../core/game.ts";
import { headerPoints, supabaseEngagementLedger, supabaseScoringPhaseStore } from "../../lib/engagementStore";
import { finalWhen } from "../../lib/scoringPhaseText";
import { headerName } from "../../lib/memberProfileStore";
import { headerIsAdmin } from "../../lib/memberRoleStore";
import { currentUser, SIGN_IN_CHECK_FAILED, supabaseForRequest } from "../../lib/supabase";
import SiteHeader from "../../SiteHeader";
import GameMenu, { mayManageGame } from "../GameMenu";
import TitleRow from "../../TitleRow";

type Read<T> = { value: T; error: null } | { value: null; error: string };

async function read<T>(load: () => Promise<T>): Promise<Read<T>> {
  try {
    return { value: await load(), error: null };
  } catch (err) {
    return { value: null, error: err instanceof Error ? err.message : String(err) };
  }
}

/**
 * How points work (WC-351): a read-only page, open to every signed-in member,
 * that explains the whole point system in plain language and lets a member
 * open the detail they want (the scoring rules, read live, and how a task's
 * value is worked out). The words follow the scoring wiki
 * (docs/scoring/new-member-guide.md). Nothing here can be edited. A visitor
 * who is not signed in is sent to sign in, as on `/game`; a failed read says
 * so on the page (engineering rule 7).
 */
export default async function HowPointsWork() {
  const supabase = await supabaseForRequest();
  const { user, checkFailed } = supabase ? await currentUser(supabase) : { user: null, checkFailed: false };

  if (supabase && !user && !checkFailed) redirect("/sign-in");

  if (!supabase || !user) {
    return (
      <>
        <SiteHeader />
        <main>
          <TitleRow title="How Points Work" trail={[{ label: "Game", href: "/game" }]} />
          <GameMenu current="points" />
          {!supabase ? (
            <p className="error" role="alert">This copy of WaveCenter has no database settings, so the scoring rules cannot be shown.</p>
          ) : (
            <p className="error" role="alert">{SIGN_IN_CHECK_FAILED}</p>
          )}
        </main>
      </>
    );
  }

  const ledger = supabaseEngagementLedger(supabase, user.id);
  const [name, isAdmin, mayManage, points, rules, phase] = await Promise.all([
    headerName(supabase, user),
    headerIsAdmin(supabase, user.id),
    mayManageGame(supabase, user.id),
    headerPoints(supabase, user.id),
    read(() => ledger.rules()),
    read(() => supabaseScoringPhaseStore(supabase).phase()),
  ]);

  return (
    <>
      <SiteHeader name={name} isAdmin={isAdmin} points={points} />
      <main>
        <TitleRow title="How Points Work" trail={[{ label: "Game", href: "/game" }]} />
        <GameMenu current="points" mayManage={mayManage} />
        <p>
          Everything you do in WaveCenter is recorded, given a value in points and credited to you. This page explains how.
          It is for reading only; open any heading below for more detail.
        </p>

        <h2>Your Total</h2>
        <p>
          <b>Total points = Granular + Globular.</b> The big number on My Points is your total. Under it, Granular and
          Globular show the two parts.
        </p>

        <h2>Two Kinds of Points</h2>
        <div className="table-wrap">
        <table className="game compact members">
          <thead>
            <tr>
              <th scope="col"></th>
              <th scope="col">Granular</th>
              <th scope="col">Globular</th>
            </tr>
          </thead>
          <tbody>
            <tr><th scope="row">What For</th><td>Small, everyday actions: voting, commenting, attaching a file, making a task</td><td>Real work, judged with thought: what a finished task is worth</td></tr>
            <tr><th scope="row">How They Are Set</th><td>One fixed value for each kind of action</td><td>Each task gets its own value</td></tr>
            <tr><th scope="row">When You Get Them</th><td>Instantly, as you act</td><td>When the task is finished</td></tr>
          </tbody>
        </table>
        </div>
        <p className="note">
          Granular points are deliberately small, so most of a total is meant to come from globular points: real, valuable
          work, not clicking a lot.
        </p>

        <details>
          <summary>Granular Points: Every Action Earns Something</summary>
          <p>
            Each kind of action has a fixed value, and every action earns at least 1 point. When you do one, WaveCenter
            writes a line in the ledger, the permanent record of who did what and what it earned. The points arrive in the
            same step as your save. What you earned stays earned: when an admin changes what an action is worth, the new
            value counts from the next time someone does it.
          </p>
          <p>
            An admin scores each kind of action on four factors (effort, value, rarity and farm risk), and the points are
            worked out as <b>1 + Effort + 2 × Value + Rarity</b>. The 1 is the floor, value counts twice, and farm risk is
            scored but not counted.
          </p>
        </details>

        <details open>
          <summary>The Point Levels: What Each Action Is Worth Today</summary>
          <RulesList rules={rules} />
        </details>

        <details>
          <summary>Globular Points: What a Task Is Worth</summary>
          <p>
            Every task has a points value, its <b>final score</b>: the average of three scores, rounded to a whole number
            (a half rounds up).
          </p>
          <ol>
            <li><b>The owner&apos;s score:</b> the points the task&apos;s owner gave it. A 0 means not set yet.</li>
            <li><b>The AI score:</b> an AI rates the task on scope, difficulty, relevance and demand (each 1 to 5), and WaveCenter turns the ratings into points.</li>
            <li><b>The others&apos; score:</b> the average of the points votes from every other member.</li>
          </ol>
          <p>
            If a task is missing one of the three, that part is left out and the rest are averaged, so a task is never
            stuck without a value. Until the AI has rated a task, its score is provisional.
          </p>
          <p>
            <b>AI score = Scope × Difficulty × (Relevance + Demand) × 4</b>, rounded and never less than 1. Each task&apos;s
            page has a panel, &quot;How this task is scored&quot;, that shows the three scores and the sum behind the final one.
          </p>
          <p>
            When a task&apos;s status becomes done, its points are locked and count toward its owner&apos;s globular total.
          </p>
        </details>

        <details>
          <summary>Provisional and Final Points</summary>
          <PhaseText phase={phase} />
          <p>
            While scoring is provisional, an admin can rescore past points to what each action is worth today. A rescore
            never edits the ledger: it adds correction lines, which can be negative. Once an admin declares the points
            final, a one-way switch, rescoring is no longer possible.
          </p>
        </details>

        <details>
          <summary>Votes on What Actions Are Worth</summary>
          <p>
            On My Points you can say what you think each kind of action should be worth. Your vote and the members&apos;
            average are shown beside the admin&apos;s value. Today the votes are collected and shown, but they do not change
            what an action earns yet.
          </p>
        </details>
      </main>
    </>
  );
}

/** Every scoring rule with its current points, or why they could not be listed. */
function RulesList({ rules }: { rules: Read<ScoringRule[]> }) {
  if (rules.error !== null) {
    return <p className="error" role="alert">The scoring rules could not be loaded: {rules.error}. Try reloading the page.</p>;
  }
  if (!rules.value.length) {
    return <p className="error" role="alert">No scoring rules are set up in the database yet, so nothing can earn points. The game-layer migration has not been applied.</p>;
  }
  return (
    <div className="table-wrap">
    <table className="game compact members">
      <thead>
        <tr>
          <th scope="col">What You Do</th>
          <th scope="col">What Counts</th>
          <th scope="col" className="num">Points</th>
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
            <td className="num">{r.points}</td>
          </tr>
        ))}
      </tbody>
    </table>
    </div>
  );
}

/** Whether points are provisional or final right now. */
function PhaseText({ phase }: { phase: Read<ScoringPhase> }) {
  if (phase.error !== null) {
    return <p className="error" role="alert">Whether points are final could not be loaded: {phase.error}. Try reloading the page.</p>;
  }
  return phase.value.provisional ? (
    <p>Right now points are <b>provisional</b>: while this DEO&apos;s values settle, an admin may rescore past points.</p>
  ) : (
    <p>Right now points are <b>final</b> since {finalWhen(phase.value)}: what you have earned stays earned.</p>
  );
}
