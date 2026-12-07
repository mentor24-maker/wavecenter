/**
 * The six pods on a project's own page (WC-205), in Dane's order: what each one
 * is for, and why it is empty today. The Discussion pod opens the project's
 * discussion board and says how many threads it has (WC-317,
 * `discussionPodLine`). The Development pod lists the project's tasks (WC-332,
 * `developmentTasks`) and the Proposals pod its proposals (WC-333). The other
 * three are not linked to projects yet, so each says why it is empty rather than
 * showing a blank (engineering rule 7). Dane chose "page first" on WC-205: the links that fill
 * these pods come as their own tickets. A plain module with its own test
 * (projectPods.test.ts), so the order and the wording are checked.
 */

import { threadCountWords } from "../../core/projectThreads.ts";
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

export const PROJECT_PODS: readonly ProjectPod[] = [
  {
    key: "discussion",
    title: "Discussion",
    purpose: "Every Projects thread about this project.",
    emptyBecause: "No threads yet: start the first one.",
  },
  {
    key: "featured",
    title: "Featured content",
    purpose: "New and popular posts and commentary about this project, linked.",
    emptyBecause: "No posts yet: Projects posts have not been built.",
  },
  {
    key: "development",
    title: "Development",
    purpose: "The most important and newest tasks for this project; choose one to open its page.",
    emptyBecause: "No tasks are linked to this project yet.",
  },
  {
    key: "participation",
    title: "Participation",
    purpose: "Recent activity on WaveCenter about this project, and the members engaging with it.",
    emptyBecause: "No activity is recorded against projects yet, so there is no one to list.",
  },
  {
    key: "reporting",
    title: "Reporting",
    purpose: "Numbers for this project, such as the tasks finished and the discussion it has drawn.",
    emptyBecause: "Nothing is counted here yet: project reporting has not been built.",
  },
  {
    key: "proposals",
    title: "Proposals",
    purpose: "Every proposal about this project.",
    emptyBecause: "No proposals are linked to this project yet.",
  },
];

/** Where the Discussion pod leads: the project's discussion board (WC-317). */
export function discussionBoardHref(projectId: string): string {
  return `/projects/items/${projectId}/discussion`;
}

/** What the Discussion pod says: how many threads the project has, or that it has none yet. */
export function discussionPodLine(threadCount: number): string {
  return threadCount === 0 ? PROJECT_PODS[0].emptyBecause : `${threadCountWords(threadCount)} so far.`;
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
