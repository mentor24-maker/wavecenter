/**
 * The six pods on a project's own page (WC-205), in Dane's order: what each one
 * is for, and why it is empty today. The Discussion pod opens the project's
 * discussion board and says how many threads it has (WC-317,
 * `discussionPodLine`). The Reporting pod counts that discussion (WC-334,
 * `reportingPodLine`). The Development pod lists the project's tasks (WC-332,
 * `developmentTasks`) and the Proposals pod its proposals (WC-333). The other
 * two are not linked to projects yet, so each says why it is empty rather than
 * showing a blank (engineering rule 7). Dane chose "page first" on WC-205: the links that fill
 * these pods come as their own tickets. A plain module with its own test
 * (projectPods.test.ts), so the order and the wording are checked.
 */

import { reportWords, threadCountWords, type ProjectReport } from "../../core/projectThreads.ts";
import { TASK_PRIORITIES, type TaskPriority } from "../../core/tasks.ts";

export interface ProjectPod {
  /** A short key, used for the pod's id on the page. */
  key: "discussion" | "featured" | "development" | "participation" | "reporting" | "proposals";
  title: string;
  /** What the pod will show once its data is linked to projects. */
  purpose: string;
  /** Why it is empty, in one plain sentence. */
  emptyBecause: string;
}

/**
 * The six pods for one kind of page: a project's own page (the default) or a
 * team's (WC-327, "Set Teams up similar to Projects"). The same pods in the
 * same order; the wording differs where a project has something a team does
 * not (tasks and proposals can be linked to a project, WC-332 and WC-333, but
 * not to a team).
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
      purpose: team
        ? "The most recent and most important tasks for this team; choose one to see its key details and a link to its page."
        : "The most important and newest tasks for this project; choose one to open its page.",
      emptyBecause: team ? "No tasks are linked to teams yet: a task has no team field." : "No tasks are linked to this project yet.",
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
        : "No discussion yet: once a thread is started, its numbers show here. Tasks and proposals are not counted here yet.",
    },
    {
      key: "proposals",
      title: "Proposals",
      purpose: `Every proposal about this ${noun}.`,
      emptyBecause: team ? "No proposals are linked to teams yet: a proposal has no team field." : "No proposals are linked to this project yet.",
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

/** What the Reporting pod says: the discussion's numbers, or why there are none yet. */
export function reportingPodLine(report: ProjectReport): string {
  return report.threads === 0 ? PROJECT_PODS.find((p) => p.key === "reporting")!.emptyBecause : `${reportWords(report)}.`;
}

/** Where a team's Discussion pod leads: the team's discussion board (WC-327). */
export function teamDiscussionBoardHref(teamId: string): string {
  return `/teams/${teamId}/discussion`;
}

/** How many tasks the Development pod lists. */
export const DEVELOPMENT_POD_LIMIT = 10;

/** The tasks the Development pod lists: Urgent first down to Low, newest first within a priority. */
export function developmentTasks<T extends { priority: TaskPriority; createdAt: string }>(tasks: readonly T[]): T[] {
  return [...tasks]
    .sort(
      (a, b) =>
        TASK_PRIORITIES.indexOf(a.priority) - TASK_PRIORITIES.indexOf(b.priority) ||
        Date.parse(b.createdAt) - Date.parse(a.createdAt),
    )
    .slice(0, DEVELOPMENT_POD_LIMIT);
}
