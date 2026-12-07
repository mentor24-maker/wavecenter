/**
 * The six pods on a project's own page (WC-205), in Dane's order: what each one
 * is for, and why it is empty today. The Discussion pod opens the project's
 * discussion board and says how many threads it has (WC-317,
 * `discussionPodLine`). The Reporting pod counts that discussion (WC-334,
 * `reportingPodLine`). The other four are not linked to projects yet (tasks
 * and proposals have no project field), so each says why it is empty rather
 * than showing a blank (engineering rule 7). Dane chose "page first" on WC-205: the links that fill
 * these pods come as their own tickets. A plain module with its own test
 * (projectPods.test.ts), so the order and the wording are checked.
 */

import { reportWords, threadCountWords, type ProjectReport } from "../../core/projectThreads.ts";

export interface ProjectPod {
  /** A short key, used for the pod's id on the page. */
  key: "discussion" | "featured" | "development" | "participation" | "reporting" | "proposals";
  title: string;
  /** What the pod will show once its data is linked to projects. */
  purpose: string;
  /** Why it is empty today, in one plain sentence. */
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
    purpose: "The most recent and most important tasks for this project; choose one to see its key details and a link to its page.",
    emptyBecause: "No tasks are linked to projects yet: a task has no project field.",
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
    emptyBecause: "No discussion yet: once a thread is started, its numbers show here. Tasks and proposals are not linked to projects yet.",
  },
  {
    key: "proposals",
    title: "Proposals",
    purpose: "Every proposal about this project.",
    emptyBecause: "No proposals are linked to projects yet: a proposal has no project field.",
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

/** What the Reporting pod says: the discussion's numbers, or why there are none yet. */
export function reportingPodLine(report: ProjectReport): string {
  return report.threads === 0 ? PROJECT_PODS.find((p) => p.key === "reporting")!.emptyBecause : `${reportWords(report)}.`;
}
