/**
 * Reading a published page of the website to draw it, shared by its own
 * address, `/site/<address>` (WC-210), and the home address `/`, which shows
 * a signed-in member the page marked as the home page (WC-301), so the two
 * always draw a page the same way. Everything is read with the visitor's own
 * session, never the service key.
 */
import type { SitePolls } from "../../core/sitePolls.ts";
import type { SiteQuizzes } from "../../core/siteQuizzes.ts";
import { isLinkedSiteSection, resolveSiteSections, type SitePage } from "../../core/website.ts";
import { readLeaderboardTop } from "../lib/engagementStore";
import { readTimelineModule } from "../lib/evolutionReads";
import { readLatestMembers } from "../lib/memberRoleStore";
import { readSavedSectionsByIds } from "../lib/sitePageStore";
import { readSitePolls } from "../lib/sitePollStore";
import { readSiteQuizzes } from "../lib/siteQuizStore";
import type { supabaseForRequest } from "../lib/supabase";
import { readCurrentlyWorkingModule, readRecentlyCompletedModule } from "../lib/taskReads";

type Client = NonNullable<Awaited<ReturnType<typeof supabaseForRequest>>>;

/**
 * The page with every linked section showing its saved original's current
 * content (WC-212's resolveSiteSections). A failed read throws.
 */
export async function withSavedSections(supabase: Client, page: SitePage): Promise<SitePage> {
  const ids = [...new Set(page.sections.filter(isLinkedSiteSection).map((s) => s.savedSectionId as string))];
  const saved = await readSavedSectionsByIds(supabase, ids);
  return { ...page, sections: resolveSiteSections(page.sections, saved) };
}

/**
 * What the page's live modules show, read on the server: the Leaderboard
 * (WC-237), Recently completed tasks (WC-265), Currently working tasks
 * (WC-307), Latest members (WC-263) and
 * the Timeline slider (WC-264), and a Poll's totals and the member's own
 * vote (WC-336), and the member's own quiz attempts (WC-337). Only the modules the page holds are read. A
 * visitor who is not signed in is never read for: each module shows them a
 * note to sign in instead.
 */
export async function readSiteModules(
  supabase: Client | null,
  page: SitePage | null,
  visitor: { memberId: string | null; checkFailed: boolean },
) {
  const has = (type: string) => Boolean(page?.sections.some((s) => s.modules.some((m) => m.type === type)));
  const who = { signedIn: Boolean(visitor.memberId), checkFailed: visitor.checkFailed };
  const [leaderboard, completed, working, latestMembers, timeline] = await Promise.all([
    has("leaderboard") ? readLeaderboardTop(supabase, who) : undefined,
    has("completed_tasks") ? readRecentlyCompletedModule(supabase, who) : undefined,
    has("working_tasks") ? readCurrentlyWorkingModule(supabase, who) : undefined,
    has("latestMembers") ? readLatestMembers(supabase, visitor) : undefined,
    has("timeline") ? readTimelineModule(supabase, who) : undefined,
  ]);
  const polls: SitePolls | undefined = page && has("poll") ? await readSitePolls(supabase, page.id, visitor) : undefined;
  const quizzes: SiteQuizzes | undefined = page && has("quiz") ? await readSiteQuizzes(supabase, page.id, visitor) : undefined;
  return { leaderboard, completed, working, latestMembers, timeline, polls, quizzes };
}
