"use server";

/**
 * Casting a vote in a Poll on a page of the website (WC-336), on the server
 * through core (core/sitePolls.ts), as the signed-in member. `ok` only after
 * the vote was read back; anything else comes back in plain words (rule 6).
 */
import { castSitePollVote, sitePollResults, type SitePollResults } from "../../core/sitePolls.ts";
import { CoreError, WAVECENTER_TOOL } from "../../core/tool.ts";
import { readSitePollTotals, supabaseSitePollStore } from "../lib/sitePollStore";
import { currentUser, supabaseForRequest } from "../lib/supabase";

export type SiteVoteResult =
  /** `results` is null when the vote counted but the totals could not then be read. */
  | { ok: true; results: SitePollResults | null }
  | { ok: false; error: string };

export async function voteInSitePoll(pageId: string, moduleId: string, answerId: string): Promise<SiteVoteResult> {
  try {
    const supabase = await supabaseForRequest();
    if (!supabase) return { ok: false, error: "This copy of WaveCenter has no database settings, so your vote was not saved." };
    const { user, checkFailed } = await currentUser(supabase);
    if (!user) {
      return {
        ok: false,
        error: checkFailed
          ? "WaveCenter could not check that you are signed in, so your vote was not saved. Try again in a minute."
          : "You are signed out, so your vote was not saved. Log in again, then vote.",
      };
    }
    const answers = await castSitePollVote(supabaseSitePollStore(supabase), { memberId: user.id, pageId, moduleId, answerId }, WAVECENTER_TOOL);
    const results = await readSitePollTotals(supabase, pageId).then(
      (totals) => sitePollResults(moduleId, answers, totals, answerId),
      (err: unknown) => {
        console.error("poll: the vote saved but the totals could not be read:", err);
        return null;
      },
    );
    return { ok: true, results };
  } catch (err) {
    if (err instanceof CoreError) return { ok: false, error: err.message };
    console.error("poll: could not save the vote:", err);
    return { ok: false, error: "Your vote was not saved. Try again." };
  }
}
