/**
 * The Evolution view's read: every change merged into main that altered a
 * screen, oldest first, with Dane's words behind it and a short-lived signed
 * link to its screenshot. It acts through the signed-in member's own
 * session, so row-level security decides what comes back; the bucket is
 * private, so a signed link is the only way to a picture, and a signed-out
 * visitor never gets one.
 */
import { leaderboardTopAccess, type LeaderboardVisitor } from "../../core/leaderboard.ts";
import { fullDate } from "../tasks/listView";
import { cardWords, creditsByCommit, showsOnScroller, type CreditRow, type EvolutionCard, type SiteTimeline } from "../tasks/evolutionView";
import { SIGN_IN_CHECK_FAILED, type supabaseForRequest } from "./supabase";

type Client = NonNullable<Awaited<ReturnType<typeof supabaseForRequest>>>;

/** The bucket the screenshot taker writes (scripts/lib/evolution.mjs). */
const EVOLUTION_BUCKET = "evolution";

/** How long a link to a screenshot works: one hour. */
const PICTURE_LINK_SECONDS = 60 * 60;

/**
 * The cards, oldest first, and how many changes are recorded in all
 * (`recorded`), so an empty scroller can say why it is empty. `error` means
 * the changes and Dane's words could not be read. `problems` are the
 * smaller failures (the picture links, the creators and points) said on the
 * page while the cards still show (rule 7).
 */
export async function loadEvolution(supabase: Client): Promise<{ cards: EvolutionCard[]; recorded: number; error: string | null; problems: string[] }> {
  const { data: rows, error } = await supabase
    .from("evolution_entries")
    .select("commit_sha, merged_at, pr_number, title, ticket_url, page, screenshot_path, capture_state, failure_reason, prompt, thread_url")
    .order("merged_at")
    .order("commit_sha");
  if (error) return { cards: [], recorded: 0, error: error.message, problems: [] };
  if (!rows?.length) return { cards: [], recorded: 0, error: null, problems: [] };

  const shown = rows.filter((r) => showsOnScroller(r.capture_state));
  const problems: string[] = [];
  const paths = shown.filter((r) => r.screenshot_path).map((r) => r.screenshot_path as string);
  // The picture links, and who made each change and its points (from the
  // WaveCenter task behind it), read side by side.
  const [links, got] = await Promise.all([
    paths.length
      ? supabase.storage.from(EVOLUTION_BUCKET).createSignedUrls(paths, PICTURE_LINK_SECONDS)
      : Promise.resolve({ data: [], error: null }),
    supabase.rpc("evolution_credits"),
  ]);
  if (links.error) problems.push(`The screenshots could not be loaded: ${links.error.message}. Try reloading the page.`);
  const pictures = new Map((links.data ?? []).filter((l) => l.signedUrl).map((l) => [l.path, l.signedUrl]));
  if (got.error) problems.push(`Who made each change, and its points, could not be loaded: ${got.error.message}. Try reloading the page.`);
  const credits = creditsByCommit((got.data ?? []) as CreditRow[]);

  return {
    cards: shown.map((r) => ({
      sha: r.commit_sha,
      ...cardWords(r),
      mergedAt: fullDate(r.merged_at),
      mergedOn: r.merged_at,
      state: r.capture_state,
      page: r.page,
      imageUrl: r.screenshot_path ? (pictures.get(r.screenshot_path) ?? null) : null,
      failureReason: r.failure_reason,
      credit: credits.get(r.commit_sha) ?? null,
    })),
    recorded: rows.length,
    error: null,
    problems,
  };
}

/**
 * The cards for a Timeline slider module on a website page (WC-264): the same
 * read as Home's scroller (loadEvolution), with the visitor's own session.
 * Who may see it is decided first, by the rule the Leaderboard module uses
 * (core's leaderboardTopAccess): a visitor who is not signed in is never read
 * for, so no picture link is ever made for them, and a sign-in check that
 * failed says so instead of asking them to sign in.
 */
export async function readTimelineModule(supabase: Client | null, visitor: LeaderboardVisitor): Promise<SiteTimeline> {
  const access = leaderboardTopAccess(visitor, Boolean(supabase));
  if (access === "no-database") return { kind: "failed", problem: "This copy of WaveCenter has no database settings, so there are no changes to show." };
  if (access === "check-failed") return { kind: "failed", problem: SIGN_IN_CHECK_FAILED };
  if (access === "signed-out" || !supabase) return { kind: "signed-out" };
  try {
    const read = await loadEvolution(supabase);
    if (read.error !== null) {
      console.error("The timeline slider module could not read the changes:", read.error);
      return { kind: "failed", problem: `The changes could not be loaded: ${read.error}. Nothing has been lost; try reloading the page.` };
    }
    return { kind: "cards", cards: read.cards, recorded: read.recorded, problems: read.problems };
  } catch (err) {
    console.error("The timeline slider module could not read the changes:", err);
    return { kind: "failed", problem: "The changes could not be loaded just now. Try reloading in a minute." };
  }
}
