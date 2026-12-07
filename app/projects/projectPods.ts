/**
 * The six pods on a project's own page (WC-205), in Dane's order: what each one
 * is for, and why it is empty today. The Discussion pod opens the project's
 * discussion board and says how many threads it has (WC-317,
 * `discussionPodLine`). The other five are not linked to projects yet (tasks
 * and proposals have no project field), so each says why it is empty rather
 * than showing a blank (engineering rule 7). Dane chose "page first" on WC-205: the links that fill
 * these pods come as their own tickets. A plain module with its own test
 * (projectPods.test.ts), so the order and the wording are checked.
 */

import { threadCountWords } from "../../core/projectThreads.ts";

export interface ProjectPod {
  /** A short key, used for the pod's id on the page. */
  key: "discussion" | "featured" | "development" | "participation" | "reporting" | "proposals";
  title: string;
  /** What the pod will show once its data is linked to projects. */
  purpose: string;
  /** Why it is empty today, in one plain sentence. */
  emptyBecause: string;
}

/**
 * The six pods for one kind of page: a project's own page (the default) or a
 * team's (WC-327, "Set Teams up similar to Projects"). The same pods in the
 * same order; only the nouns change. The project wording is exactly what the
 * project page has always said.
 */
export function podsFor(kind: "project" | "team"): readonly ProjectPod[] {
  const team = kind === "team";
  const noun = kind; // "this project" / "this team"
  const plural = team ? "teams" : "projects";
  return [
    {
      key: "discussion",
      title: "Discussion",
      purpose: team ? "Every thread about this team." : "Every Projects thread about this project.",
      emptyBecause: "No threads yet: start the first one.",
    },
    {
      key: "featured",
      title: "Featured content",
      purpose: `New and popular posts and commentary about this ${noun}, linked.`,
      emptyBecause: team ? "No posts yet: team posts have not been built." : "No posts yet: Projects posts have not been built.",
    },
    {
      key: "development",
      title: "Development",
      purpose: `The most recent and most important tasks for this ${noun}; choose one to see its key details and a link to its page.`,
      emptyBecause: `No tasks are linked to ${plural} yet: a task has no ${noun} field.`,
    },
    {
      key: "participation",
      title: "Participation",
      purpose: `Recent activity on WaveCenter about this ${noun}, and the members engaging with it.`,
      emptyBecause: `No activity is recorded against ${plural} yet, so there is no one to list.`,
    },
    {
      key: "reporting",
      title: "Reporting",
      purpose: `Numbers for this ${noun}, such as the tasks finished and the discussion it has drawn.`,
      emptyBecause: team
        ? "Nothing to count yet: no tasks or proposals are linked to teams."
        : "Nothing to count yet: no tasks, threads or proposals are linked to projects.",
    },
    {
      key: "proposals",
      title: "Proposals",
      purpose: `Every proposal about this ${noun}.`,
      emptyBecause: `No proposals are linked to ${plural} yet: a proposal has no ${noun} field.`,
    },
  ];
}

export const PROJECT_PODS: readonly ProjectPod[] = podsFor("project");

/** A team page's six pods (WC-327). */
export const TEAM_PODS: readonly ProjectPod[] = podsFor("team");

/** Where the Discussion pod leads: the project's discussion board (WC-317). */
export function discussionBoardHref(projectId: string): string {
  return `/projects/items/${projectId}/discussion`;
}

/** What the Discussion pod says: how many threads the project has, or that it has none yet. */
export function discussionPodLine(threadCount: number): string {
  return threadCount === 0 ? PROJECT_PODS[0].emptyBecause : `${threadCountWords(threadCount)} so far.`;
}

/** Where a team's Discussion pod leads: the team's discussion board (WC-327). */
export function teamDiscussionBoardHref(teamId: string): string {
  return `/teams/${teamId}/discussion`;
}
