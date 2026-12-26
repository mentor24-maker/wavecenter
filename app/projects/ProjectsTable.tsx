"use client";

/**
 * The Projects section's Projects table (WC-183): a filter bar (text that narrows as you
 * type, and a Parent project dropdown), headings that sort when clicked (click
 * again to reverse), and View / Edit / Delete on every row. No Clone.
 *
 * Edit and Delete work only for the project's adder or an admin; for anyone
 * else they are shown greyed out with the reason, and the database refuses
 * them anyway. Delete asks first. Filtering and sorting work on the projects
 * already loaded (projectView.ts). An empty table always says why (rule 7).
 */
import ConfirmDialog from "../ConfirmDialog";
import { Field } from "../Field";
import Icon from "../Icon";
import Link from "next/link";
import { useState } from "react";
import { deleteProject } from "./actions";
import { attempt, DATE } from "./projectClient";
import {
  NO_PROJECT_FILTER,
  filterProjects,
  isFilteringProjects,
  nextProjectSort,
  parentChoices,
  sortProjects,
  type ProjectFilter,
  type ProjectSort,
  type ProjectSortKey,
  type ViewProject,
} from "./projectView";

const NOT_YOURS = "Only the member who added this project, or an admin, can change or delete it.";

export default function ProjectsTable({ projects }: { projects: ViewProject[] }) {
  const [sort, setSort] = useState<ProjectSort>(null);
  const [filter, setFilter] = useState<ProjectFilter>(NO_PROJECT_FILTER);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [asking, setAsking] = useState<ViewProject | null>(null);
  const filtering = isFilteringProjects(filter);
  const shown = filterProjects(sortProjects(projects, sort), filter);
  const parents = parentChoices(projects);
  // A parent chosen in the filter that has since lost its sub-projects stays choosable, so the dropdown never lies.
  const chosenGone = filter.parent !== "any" && filter.parent !== "none" && !parents.some((p) => p.id === filter.parent);

  const sortHeading = (key: ProjectSortKey, label: string, className?: string) => {
    const on = sort?.key === key;
    return (
      <th scope="col" className={className} aria-sort={on ? (sort.ascending ? "ascending" : "descending") : "none"}>
        <button type="button" className="sort" onClick={() => setSort(nextProjectSort(sort, key))}>
          {label}
          <span aria-hidden="true" className="arrow">{on ? (sort.ascending ? "▲" : "▼") : ""}</span>
        </button>
      </th>
    );
  };

  // A refusal stays in the question, which says why; the project is still there.
  async function remove(project: ViewProject): Promise<string | null> {
    setError(null);
    setNotice(null);
    const result = await attempt(() => deleteProject(project.id));
    if (!result.ok) return `Not deleted. ${result.error}`;
    setNotice(`Deleted "${project.name}".`);
    if (filter.parent === project.id) setFilter({ ...filter, parent: "any" });
    return null;
  }

  return (
    <>
      <form className="filters project-filters" aria-label="Filter projects" onSubmit={(e) => e.preventDefault()}>
        <Field label="Search">
          <input
            type="search"
            placeholder="Filter projects"
            value={filter.text}
            onChange={(e) => setFilter({ ...filter, text: e.target.value })}
          />
        </Field>
        <Field label="Parent">
          <select value={filter.parent} onChange={(e) => setFilter({ ...filter, parent: e.target.value })}>
            <option value="any">Any parent</option>
            <option value="none">No parent</option>
            {parents.map((p) => (
              <option key={p.id} value={p.id}>Under {p.name}</option>
            ))}
            {chosenGone && <option value={filter.parent}>Under a project with no sub-projects now</option>}
          </select>
        </Field>
        {filtering && (
          <button type="button" className="btn btn-sm" onClick={() => setFilter(NO_PROJECT_FILTER)}>Clear Filters</button>
        )}
      </form>
      {filtering && <p className="note" role="status">Showing {shown.length} of {projects.length} projects.</p>}
      {error && <p className="error" role="alert">{error}</p>}
      {notice && <p className="note" role="status">{notice}</p>}

      <table className="game members project-table project-projects">
        <thead>
          <tr>
            {sortHeading("name", "Project")}
            {sortHeading("parent", "Parent")}
            {sortHeading("by", "Added By")}
            {sortHeading("added", "Added", "num")}
            <th scope="col" className="actions">Actions</th>
          </tr>
        </thead>
        <tbody>
          {projects.length === 0 ? (
            <tr>
              <td colSpan={5} className="note">No projects yet. Open Add Project above to add the first one.</td>
            </tr>
          ) : shown.length === 0 ? (
            <tr>
              <td colSpan={5}>
                <span className="note" role="status">No projects match this filter. </span>
                <button type="button" className="btn btn-sm" onClick={() => setFilter(NO_PROJECT_FILTER)}>Clear the Filters</button>
              </td>
            </tr>
          ) : (
            shown.map((t) => (
              <tr key={t.id}>
                <td title={t.description || t.name}>
                  <Link href={`/projects/items/${t.id}`}>{t.name}</Link>
                </td>
                <td className="note">{t.parentName}</td>
                <td className="note">{t.by}</td>
                <td className="num note">
                  <time dateTime={t.createdAt}>{DATE.format(new Date(t.createdAt))}</time>
                </td>
                <td className="member-actions project-actions">
                  <Link href={`/projects/items/${t.id}`} aria-label={`View ${t.name}`}>View</Link>
                  {t.mayChange ? (
                    <Link href={`/projects/items/${t.id}/edit`} className="icon-button" aria-label={`Edit ${t.name}`} title="Edit"><Icon name="edit" /></Link>
                  ) : (
                    <span className="icon-button disabled" title={NOT_YOURS} role="img" aria-label={`Edit ${t.name} (not yours)`} aria-disabled="true"><Icon name="edit" /></span>
                  )}
                  <button
                    type="button"
                    className="icon-button danger"
                    aria-label={`Delete ${t.name}`}
                    title={t.mayChange ? "Delete" : NOT_YOURS}
                    disabled={!t.mayChange}
                    onClick={() => setAsking(t)}
                  >
                    <Icon name="delete" />
                  </button>
                </td>
              </tr>
            ))
          )}
        </tbody>
      </table>
      {asking && (
        <ConfirmDialog title="Delete Project" onConfirm={() => remove(asking)} onClose={() => setAsking(null)}>
          <p>Delete the project &ldquo;{asking.name}&rdquo;? Its discussion threads and their posts are deleted with it, and its sub-projects will have no parent.</p>
        </ConfirmDialog>
      )}
    </>
  );
}
