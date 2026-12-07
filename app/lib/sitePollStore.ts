/**
 * The app's `SitePollStore` (core/sitePolls.ts, WC-336), through the signed-in
 * member's own session: row-level security lets them read and add only their
 * own vote, and the totals come from `site_poll_totals`, counts only.
 */
import { SITE_POLL_ALREADY_VOTED, type SitePollStore, type SitePollTotal, type SitePolls } from "../../core/sitePolls.ts";
import { CoreError } from "../../core/tool.ts";
import { isLinkedSiteSection, resolveSiteSections } from "../../core/website.ts";
import { readPublishedSitePageById, readSavedSectionsByIds } from "./sitePageStore";
import type { supabaseForRequest } from "./supabase";

type Client = NonNullable<Awaited<ReturnType<typeof supabaseForRequest>>>;

/** Every poll total on a published page. A failed read throws. */
export async function readSitePollTotals(supabase: Client, pageId: string): Promise<SitePollTotal[]> {
  const { data, error } = await supabase.rpc("site_poll_totals", { page: pageId });
  if (error) throw new Error(`The database refused to count the poll's votes: ${error.message}`);
  return (data ?? []).map((r: any) => ({ moduleId: r.module_id, answerId: r.answer_id, votes: Number(r.votes) }));
}

/** What the Polls on a page show this visitor. Never throws: a failed read is said in words (rule 7). */
export async function readSitePolls(
  supabase: Client | null,
  pageId: string,
  visitor: { memberId: string | null; checkFailed: boolean },
): Promise<SitePolls> {
  const failed = { kind: "failed" as const, problem: "This poll's votes could not be read just now, so it cannot be answered or counted here. Try reloading in a minute." };
  if (!supabase || visitor.checkFailed) return failed;
  if (!visitor.memberId) return { kind: "signed-out" };
  try {
    const [mine, totals] = await Promise.all([
      supabase.from("site_poll_votes").select("module_id, answer_id").eq("page_id", pageId).eq("member_id", visitor.memberId),
      readSitePollTotals(supabase, pageId),
    ]);
    if (mine.error) throw new Error(mine.error.message);
    const own = Object.fromEntries((mine.data ?? []).map((r: any) => [r.module_id as string, r.answer_id as string]));
    return { kind: "member", pageId, own, totals };
  } catch (err) {
    console.error(`site page ${pageId}: the poll votes could not be read:`, err);
    return failed;
  }
}

export function supabaseSitePollStore(supabase: Client): SitePollStore {
  return {
    async publishedPage(pageId) {
      const page = await readPublishedSitePageById(supabase, pageId);
      if (!page) return null;
      const ids = [...new Set(page.sections.filter(isLinkedSiteSection).map((s) => s.savedSectionId as string))];
      return { ...page, sections: resolveSiteSections(page.sections, await readSavedSectionsByIds(supabase, ids)) };
    },
    async ownVote(pageId, moduleId, memberId) {
      const { data, error } = await supabase.from("site_poll_votes").select("answer_id")
        .eq("page_id", pageId).eq("module_id", moduleId).eq("member_id", memberId).maybeSingle();
      if (error) throw new Error(`The database refused to read your vote: ${error.message}`);
      return data?.answer_id ?? null;
    },
    async insert(row) {
      const { error } = await supabase.from("site_poll_votes")
        .insert({ page_id: row.pageId, module_id: row.moduleId, answer_id: row.answerId, tool: row.tool });
      // 23505: one vote per member per poll. Another tab or browser got there first.
      if (error?.code === "23505") throw new CoreError(SITE_POLL_ALREADY_VOTED);
      if (error) throw new Error(`The database refused to save the vote: ${error.message}`);
    },
  };
}
