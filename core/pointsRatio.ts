/**
 * "Task points ÷ automatic points" (WC-330): the proportion the Admin page
 * shows so it can be watched. Dane, 2026-12-06: it should be at least 10:1.
 *
 * Both sides are whole-DEO sums of what My Points shows each member: task
 * points are the points on finished tasks (core/score.ts), automatic points
 * are the engagement-ledger totals (core/game.ts). The database's
 * `leaderboard()` already adds both up per member.
 */
import type { LeaderboardEntry } from './leaderboard.ts';

/** The line to show: the ratio, or why there is none. */
export function pointsRatioLine(members: readonly Pick<LeaderboardEntry, 'granular' | 'globular'>[]): string {
  let task = 0;
  let automatic = 0;
  for (const member of members) {
    task += member.globular;
    // Not clamped: a rescore's correction can take points away.
    automatic += member.granular;
  }
  const label = 'Task points ÷ automatic points';
  if (automatic <= 0) return `${label}: no ratio, because there are no automatic points yet.`;
  if (task <= 0) return `${label}: no ratio, because no finished task has any points yet.`;
  const ratio = (task / automatic).toLocaleString('en-US', { maximumFractionDigits: 1 });
  return `${label}: ${ratio} to 1 (${task.toLocaleString('en-US')} ÷ ${automatic.toLocaleString('en-US')}, all members together).`;
}
