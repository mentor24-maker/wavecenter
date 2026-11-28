/**
 * The pure rules behind the Evolution scroller on Home: whether an old
 * `/tasks?view=evolution` link asks for it, which changes are cards, the
 * words and link each card shows, and how the full-size view steps.
 * Merge dates use listView's fullDate, so they read like the task list's.
 * No database, no React; tested in evolutionView.test.ts.
 */
import { cardCredit, type CreditShown, type MemberProfile } from "../../core/profiles.ts";
import { siteTimelineKeeps, siteTimelineSince, siteTimelineTimeframeLabel, type SiteTimelineTimeframe } from "../../core/website.ts";

export type TasksView = "list" | "evolution";

/** `/tasks?view=evolution`, an old link to the Evolution view, now sent to Home; anything else is the list. */
export function viewFrom(param: string | string[] | undefined): TasksView {
  const value = Array.isArray(param) ? param[0] : param;
  return value === "evolution" ? "evolution" : "list";
}

/** One change merged into main, as a card shows it. */
export type EvolutionCard = {
  sha: string;
  /** Dane's own words that asked for the change, or, with none on record, a short statement of what changed. */
  words: string;
  /** Whether `words` are Dane's own. */
  fromDane: boolean;
  /** Where the change was discussed: a WaveCenter task (/tasks/<id>), its ClickUp ticket, or its PR. */
  threadUrl: string | null;
  /** The merge date in Mountain time, e.g. "Oct 31, 2026, 2:15 PM MT". */
  mergedAt: string;
  /** The merge moment as the database stores it, for a Timeline slider's timeframe (WC-264). */
  mergedOn: string;
  state: "captured" | "no screen" | "failed";
  /** The page the screenshot shows, e.g. "/tasks". */
  page: string | null;
  /** A short-lived signed link to the screenshot; null when there is none or it could not be made. */
  imageUrl: string | null;
  failureReason: string | null;
  /** Who made the change and its points, from the WaveCenter task behind it; null when it has none or it could not be read. */
  credit: CardCredit | null;
};

/** The creator a card credits (as their profile lets others see them) and the points of the task behind it. */
export type CardCredit = CreditShown & { points: number };

/** One row of the evolution_credits() read: the avatar is null for a Private profile, the name null unless Public. */
export type CreditRow = {
  commit_sha: string;
  points: number;
  avatar: string | null;
  display_name: string | null;
};

/**
 * The credit for each change that has a WaveCenter task, by commit. What the
 * creator's name and avatar may show is core's cardCredit, the placeholder
 * for the future permissions settings. The database has already left out
 * what may not be shown and never sends the privacy setting itself, so the
 * profile is read back from what came through: no avatar is Private, a name
 * is Public, an avatar alone is Anonymous.
 */
export function creditsByCommit(rows: CreditRow[]): Map<string, CardCredit> {
  return new Map(rows.map((r) => {
    const visibility: MemberProfile["visibility"] = r.avatar == null ? "private" : r.display_name ? "public" : "anonymous";
    return [r.commit_sha, {
      ...cardCredit({ displayName: r.display_name, avatar: r.avatar as MemberProfile["avatar"], visibility }),
      points: r.points,
    }];
  }));
}

/** "1 point", "12 points". */
export function pointsLabel(points: number): string {
  return `${points} point${points === 1 ? "" : "s"}`;
}

const REPOSITORY = "https://github.com/mentor24-maker/wavecenter";

export function prUrl(prNumber: number | null): string | null {
  return prNumber && prNumber > 0 ? `${REPOSITORY}/pull/${prNumber}` : null;
}

/**
 * Only changes that altered a screen are cards (Dane, 2026-10-31: "Only
 * show slides that have a visible change in the UI"): a change that touched
 * no screen, or whose screen could not be rebuilt, is left out.
 */
export function showsOnScroller(state: EvolutionCard["state"]): boolean {
  return state === "captured";
}

/**
 * What a change was, in a few words, for a change with none of Dane's words
 * on record (Dane, 2026-11-01: "a concise statement to say what the change
 * was"). A ticket's name reads "<what breaks and who feels it>: <the fix>",
 * so this is the fix, with a capital letter; a name without that shape is
 * kept whole.
 */
export function changeStatement(title: string): string {
  const t = String(title ?? "").trim();
  const at = t.indexOf(": ");
  const fix = at > 0 ? t.slice(at + 2).trim() : t;
  return fix ? fix[0].toUpperCase() + fix.slice(1) : t;
}

/**
 * The words and the thread link a card shows: Dane's words and where he
 * said them when they are on record, else the short statement and the
 * change's ticket (or its PR).
 */
export function cardWords(row: { title: string; prompt: string | null; thread_url: string | null; ticket_url: string | null; pr_number: number | null }): Pick<EvolutionCard, "words" | "fromDane" | "threadUrl"> {
  const prompt = row.prompt?.trim();
  if (prompt) return { words: prompt, fromDane: true, threadUrl: row.thread_url ?? row.ticket_url ?? prUrl(row.pr_number) };
  return { words: changeStatement(row.title), fromDane: false, threadUrl: row.ticket_url ?? prUrl(row.pr_number) };
}

/** Why the scroller is empty when changes are recorded but none altered a screen (rule 7). */
export function emptyScrollerNote(recorded: number): string {
  return `None of the ${recorded} recorded change${recorded === 1 ? "" : "s"} altered a screen that could be photographed, so there is nothing to show yet.`;
}

/** The index the full-size view moves to, or null at either end. */
export function step(index: number, by: -1 | 1, count: number): number | null {
  const next = index + by;
  return next >= 0 && next < count ? next : null;
}

/**
 * Which way an arrow key steps the full-size view, or null for any other key.
 * Heard on the whole document while the view is open, not only on the
 * dialog: once Previous or Next disables at an end, the browser drops focus
 * to the page body, and a listener on the dialog would stop hearing keys.
 */
export function arrowStep(key: string): -1 | 1 | null {
  if (key === "ArrowLeft") return -1;
  if (key === "ArrowRight") return 1;
  return null;
}

/** What a card says instead of a picture. */
export function cardNote(card: Pick<EvolutionCard, "state" | "imageUrl" | "failureReason" | "page">): string | null {
  if (card.state === "no screen") return "This change did not alter any screen.";
  if (card.state === "failed") return `The screen could not be rebuilt for this change: ${(card.failureReason ?? "no reason was recorded").trim().replace(/\.+$/, "")}.`;
  if (!card.imageUrl) return `The screenshot of ${card.page ?? "this screen"} could not be loaded. Try reloading the page.`;
  return null;
}

/**
 * What a Timeline slider module on a website page (WC-264) has to draw, read
 * on the server when the page is drawn, the same way as the other modules
 * that show members' work (core's leaderboardTopAccess):
 * - `signed-out`: the visitor is not signed in, so only a note to sign in,
 *   and no picture link is ever made for them;
 * - `failed`: the changes could not be read, in plain words;
 * - `cards`: every card Home's scroller shows, with how many changes are
 *   recorded in all and the smaller failures, as loadEvolution gives them.
 *   Each module keeps only the cards inside its own timeframe (timelineCards).
 */
export type SiteTimeline =
  | { kind: "signed-out" }
  | { kind: "failed"; problem: string }
  | { kind: "cards"; cards: EvolutionCard[]; recorded: number; problems: string[] };

/** The cards a Timeline slider with `timeframe` shows at `now`, oldest first as on Home; All time is every card. */
export function timelineCards(cards: readonly EvolutionCard[], timeframe: SiteTimelineTimeframe, now: Date): EvolutionCard[] {
  const since = siteTimelineSince(timeframe, now);
  return cards.filter((c) => siteTimelineKeeps(c.mergedOn, since));
}

/**
 * Why a Timeline slider shows no cards (rule 7), or null when it has some:
 * no change recorded at all, none that altered a screen (Home's own note),
 * or none merged inside the module's timeframe.
 */
export function timelineEmptyNote(recorded: number, onHome: number, shown: number, timeframe: SiteTimelineTimeframe): string | null {
  if (shown > 0) return null;
  if (recorded === 0) return "No changes have been recorded yet, so there is nothing to show.";
  if (onHome === 0) return emptyScrollerNote(recorded);
  return `No change that altered a screen was merged in the ${siteTimelineTimeframeLabel(timeframe).toLowerCase()}, so there is nothing to show for that timeframe.`;
}
