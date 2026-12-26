"use client";

/**
 * The Projects' Tags table (WC-186): a text filter that narrows as you type,
 * headings that sort when clicked (click again to reverse), a Related Tags
 * column (in place of the Projects table's Parent) and View / Edit / Delete on
 * every row. No Clone.
 *
 * Edit and Delete work only for the tag's adder or an admin; for anyone else
 * they are shown greyed out with the reason, and the database refuses them
 * anyway. Delete asks first. Filtering and sorting work on the tags already
 * loaded (tagView.ts). An empty table always says why (rule 7).
 */
import ConfirmDialog from "../ConfirmDialog";
import Icon from "../Icon";
import Link from "next/link";
import { Fragment, useState } from "react";
import { deleteTag } from "./actions";
import { attempt, DATE } from "./projectClient";
import { filterTags, nextTagSort, sortTags, type TagSort, type TagSortKey, type ViewTag } from "./tagView";
import { Field } from "../Field";

const NOT_YOURS = "Only the member who added this tag, or an admin, can change or delete it.";

export default function TagsTable({ tags }: { tags: ViewTag[] }) {
  const [sort, setSort] = useState<TagSort>(null);
  const [filter, setFilter] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [asking, setAsking] = useState<ViewTag | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const filtering = filter.trim() !== "";
  const shown = filterTags(sortTags(tags, sort), filter);

  const sortHeading = (key: TagSortKey, label: string, className?: string) => {
    const on = sort?.key === key;
    return (
      <th scope="col" className={className} aria-sort={on ? (sort.ascending ? "ascending" : "descending") : "none"}>
        <button type="button" className="sort" onClick={() => setSort(nextTagSort(sort, key))}>
          {label}
          <span aria-hidden="true" className="arrow">{on ? (sort.ascending ? "▲" : "▼") : ""}</span>
        </button>
      </th>
    );
  };

  // A refusal stays in the question, which says why; the tag is still there.
  async function remove(tag: ViewTag): Promise<string | null> {
    setError(null);
    setNotice(null);
    const result = await attempt(() => deleteTag(tag.id));
    if (!result.ok) return `Not deleted. ${result.error}`;
    setNotice(`Deleted "${tag.name}".`);
    return null;
  }

  return (
    <>
      <form className="filters project-filters" aria-label="Filter tags" onSubmit={(e) => e.preventDefault()}>
        <Field label="Search">
          <input
            type="search"
            placeholder="Filter tags"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
          />
        </Field>
        {filtering && (
          <button type="button" className="btn btn-sm" onClick={() => setFilter("")}>Clear Filter</button>
        )}
      </form>
      {filtering && <p className="note" role="status">Showing {shown.length} of {tags.length} tags.</p>}
      {error && <p className="error" role="alert">{error}</p>}
      {notice && <p className="note" role="status">{notice}</p>}

      <table className="game members project-table project-tags">
        <thead>
          <tr>
            {sortHeading("name", "Tag")}
            {sortHeading("related", "Related Tags")}
            {sortHeading("by", "Added By")}
            {sortHeading("added", "Added", "num")}
            <th scope="col" className="actions">Actions</th>
          </tr>
        </thead>
        <tbody>
          {tags.length === 0 ? (
            <tr>
              <td colSpan={5} className="note">No tags yet. Open Add Tag above to add the first one.</td>
            </tr>
          ) : shown.length === 0 ? (
            <tr>
              <td colSpan={5}>
                <span className="note" role="status">No tags match this filter. </span>
                <button type="button" className="btn btn-sm" onClick={() => setFilter("")}>Clear the Filter</button>
              </td>
            </tr>
          ) : (
            shown.map((t) => (
              <tr key={t.id}>
                <td title={t.description || t.name}>
                  <Link href={`/projects/tags/${t.id}`}>{t.name}</Link>
                </td>
                <td className="note project-related">
                  {t.related.map((r, i) => (
                    <Fragment key={r.id}>
                      {i > 0 && ", "}
                      <Link href={`/projects/tags/${r.id}`}>{r.name}</Link>
                    </Fragment>
                  ))}
                </td>
                <td className="note">{t.by}</td>
                <td className="num note">
                  <time dateTime={t.createdAt}>{DATE.format(new Date(t.createdAt))}</time>
                </td>
                <td className="member-actions project-actions">
                  <Link href={`/projects/tags/${t.id}`} aria-label={`View ${t.name}`}>View</Link>
                  {t.mayChange ? (
                    <Link href={`/projects/tags/${t.id}/edit`} className="icon-button" aria-label={`Edit ${t.name}`} title="Edit"><Icon name="edit" /></Link>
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
        <ConfirmDialog title="Delete Tag" onConfirm={() => remove(asking)} onClose={() => setAsking(null)}>
          <p>Delete the tag &ldquo;{asking.name}&rdquo;? It is taken off every item it is on, and its links to related tags go too.</p>
        </ConfirmDialog>
      )}
    </>
  );
}
