/**
 * Voting on a Poll module of the website (WC-336; Dane: "Add a poll module to
 * the website builder. This will also need to include a results page. After a
 * user takes a poll, then they an see the results of it."). The module itself
 * (its question and answers) is in core/website.ts.
 *
 * The rules: a signed-in member votes once per poll, where a poll is one
 * module on one page; only on a published page; only for an answer the poll
 * still has. A vote is never changed or taken back. The results are counts
 * only, never who voted for what. The database repeats the rules
 * (supabase/migrations/20261207150000_site_poll_votes.sql).
 */
import { CoreError, requireTool } from './tool.ts';
import type { SitePage, SitePollAnswer } from './website.ts';

/** How many votes one answer of one poll on a page has. */
export interface SitePollTotal { moduleId: string; answerId: string; votes: number }

/** What core needs from storage for poll votes. */
export interface SitePollStore {
  /** The published page with this id, as it is shown (saved sections resolved), or null. */
  publishedPage(pageId: string): Promise<SitePage | null>;
  /** The answer this member voted for in this poll, or null. */
  ownVote(pageId: string, moduleId: string, memberId: string): Promise<string | null>;
  /** Save a vote as the signed-in member. */
  insert(row: { pageId: string; moduleId: string; answerId: string; tool: string }): Promise<void>;
}

/**
 * What the Polls on a page have to draw:
 * - `preview`: the editor; each looks as to a member who has not voted;
 * - `signed-out`: question and answers, a note to sign in, no results;
 * - `member`: their own votes (by module) and the page's totals;
 * - `failed`: something could not be read, in plain words.
 */
export type SitePolls =
  | { kind: 'preview' }
  | { kind: 'signed-out' }
  | { kind: 'member'; pageId: string; own: Record<string, string>; totals: SitePollTotal[] }
  | { kind: 'failed'; problem: string };

export const SITE_POLLS_PREVIEW: SitePolls = Object.freeze({ kind: 'preview' as const });

export interface SitePollResultRow { answerId: string; text: string; votes: number; /** Whole percent of `total`. */ percent: number; mine: boolean }
export interface SitePollResults { rows: SitePollResultRow[]; total: number }

/**
 * Each answer's votes and share, in the poll's own order. Votes for an answer
 * the poll no longer has are left out, so the shares are of what is shown.
 */
export function sitePollResults(
  moduleId: string,
  answers: readonly SitePollAnswer[],
  totals: readonly SitePollTotal[],
  own: string | null,
): SitePollResults {
  const votes = new Map(totals.filter((t) => t.moduleId === moduleId).map((t) => [t.answerId, t.votes]));
  const total = answers.reduce((n, a) => n + (votes.get(a.id) ?? 0), 0);
  return {
    total,
    rows: answers.map((a) => {
      const n = votes.get(a.id) ?? 0;
      return { answerId: a.id, text: a.text, votes: n, percent: total ? Math.round((n * 100) / total) : 0, mine: a.id === own };
    }),
  };
}

export const SITE_POLL_ALREADY_VOTED = 'You have already voted in this poll, and a vote cannot be changed. Reload the page to see the results.';

/**
 * `memberId` votes for `answerId` in the poll `moduleId` on page `pageId`.
 * Returns the poll's answers once the vote is read back; throws a CoreError
 * in plain words when the page or poll is gone, the answer is not one of its
 * own, they have voted already, or the vote did not save (rule 6).
 */
export async function castSitePollVote(
  store: SitePollStore,
  vote: { memberId: string; pageId: string; moduleId: string; answerId: string },
  tool: string,
): Promise<SitePollAnswer[]> {
  const named = requireTool(tool);
  const page = await store.publishedPage(vote.pageId);
  if (!page || !page.isPublished) throw new CoreError('This page is no longer published, so your vote was not saved.');
  const poll = page.sections.flatMap((s) => s.modules).find((m) => m.id === vote.moduleId && m.type === 'poll');
  if (!poll || poll.type !== 'poll') throw new CoreError('This poll is no longer on the page, so your vote was not saved. Reload the page.');
  if (!poll.settings.answers.some((a) => a.id === vote.answerId)) {
    throw new CoreError('That answer is no longer part of this poll, so your vote was not saved. Reload the page and choose again.');
  }
  if ((await store.ownVote(page.id, poll.id, vote.memberId)) !== null) throw new CoreError(SITE_POLL_ALREADY_VOTED);
  await store.insert({ pageId: page.id, moduleId: poll.id, answerId: vote.answerId, tool: named });
  if ((await store.ownVote(page.id, poll.id, vote.memberId)) !== vote.answerId) {
    throw new CoreError('Your vote did not save. Try again.');
  }
  return poll.settings.answers;
}
