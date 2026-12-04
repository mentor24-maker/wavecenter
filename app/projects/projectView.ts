/**
 * How the Projects section's Projects table is filtered and sorted in the browser, on the
 * projects the page already loaded: nothing here reads or writes the database.
 * Plain functions with their own tests (projectView.test.ts), modelled on the
 * member table's (app/members/memberView.ts).
 */

/** One row of the Projects table. */
export interface ViewProject {
  id: string;
  name: string;
  slug: string;
  description: string;
  parentId: string | null;
  /** The parent's name, or "" when it has none. */
  parentName: string;
  /** Who added it, as the table shows it ("you", a name, "a former member"). */
  by: string;
  createdAt: string;
  /** May the viewer change and delete it: its adder, or an admin. */
  mayChange: boolean;
}

export type ProjectSortKey = "name" | "parent" | "by" | "added";
/** No sort means the order the page read them in: A to Z. */
export type ProjectSort = { key: ProjectSortKey; ascending: boolean } | null;

/** The way each column sorts on its first click: A–Z, newest first for the date. */
export const FIRST_CLICK_ASCENDING: Record<ProjectSortKey, boolean> = { name: true, parent: true, by: true, added: false };

/** One click on a column heading: sort by it, or reverse it if it is already the sort. */
export function nextProjectSort(now: ProjectSort, key: ProjectSortKey): ProjectSort {
  if (now?.key === key) return { key, ascending: !now.ascending };
  return { key, ascending: FIRST_CLICK_ASCENDING[key] };
}

const words = (a: string, b: string) => a.localeCompare(b, undefined, { sensitivity: "base", numeric: true });

function compare(a: ViewProject, b: ViewProject, key: ProjectSortKey): number {
  switch (key) {
    case "name":
      return words(a.name, b.name);
    case "parent":
      return words(a.parentName, b.parentName);
    case "by":
      return words(a.by, b.by);
    case "added":
      return a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : 0;
  }
}

/** The projects in the chosen order. Ties keep the order they came in. */
export function sortProjects<T extends ViewProject>(projects: T[], sort: ProjectSort): T[] {
  if (!sort) return projects;
  const sign = sort.ascending ? 1 : -1;
  return projects
    .map((t, i) => ({ t, i }))
    .sort((a, b) => sign * compare(a.t, b.t, sort.key) || a.i - b.i)
    .map(({ t }) => t);
}

/** "any": every project. "none": only projects with no parent. Otherwise a parent's id: only its sub-projects. */
export type ParentFilter = "any" | "none" | string;

export interface ProjectFilter {
  /** Matched against the name, slug and description, ignoring capitals; never a wildcard. */
  text: string;
  parent: ParentFilter;
}

export const NO_PROJECT_FILTER: ProjectFilter = { text: "", parent: "any" };

export function isFilteringProjects(f: ProjectFilter): boolean {
  return f.text.trim() !== "" || f.parent !== "any";
}

/** Does this one project match every filter set? A plain string match: "*", "%" and "_" are matched as typed. */
export function projectMatches(t: ViewProject, f: ProjectFilter): boolean {
  const text = f.text.trim().toLowerCase();
  if (text && ![t.name, t.slug, t.description].some((field) => field.toLowerCase().includes(text))) return false;
  if (f.parent === "none" && t.parentId !== null) return false;
  if (f.parent !== "any" && f.parent !== "none" && t.parentId !== f.parent) return false;
  return true;
}

export function filterProjects<T extends ViewProject>(projects: T[], f: ProjectFilter): T[] {
  return isFilteringProjects(f) ? projects.filter((t) => projectMatches(t, f)) : projects;
}

/** The Parent project dropdown's choices: every project that has a sub-project, A to Z. */
export function parentChoices(projects: readonly ViewProject[]): { id: string; name: string }[] {
  const withChildren = new Set(projects.flatMap((t) => (t.parentId ? [t.parentId] : [])));
  return projects
    .filter((t) => withChildren.has(t.id))
    .map((t) => ({ id: t.id, name: t.name }))
    .sort((a, b) => words(a.name, b.name));
}
