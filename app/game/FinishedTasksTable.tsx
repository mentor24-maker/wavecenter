"use client";

/**
 * The "Your finished tasks" table inside My Points' Explore pop-up: a filter
 * box (by task title) and headings that sort when clicked. It works on the
 * tasks the page already read on the server (finishedView.ts); nothing here
 * reads the database. The dates come in already written in Mountain time, so
 * the browser's own time zone never changes what they say.
 */
import { useState } from "react";
import {
  DEFAULT_FINISHED_SORT,
  filterFinished,
  isFiltering,
  nextSort,
  sortFinished,
  type FinishedSort,
  type FinishedSortKey,
  type ViewFinished,
} from "./finishedView";

export type FinishedRow = ViewFinished & { startedLabel: string; finishedLabel: string };

export default function FinishedTasksTable({ tasks }: { tasks: FinishedRow[] }) {
  const [sort, setSort] = useState<FinishedSort>(DEFAULT_FINISHED_SORT);
  const [text, setText] = useState("");
  const filtering = isFiltering(text);
  const shown = filterFinished(sortFinished(tasks, sort), text);

  /** A heading that sorts the table: shows the sort and its direction, and says so to screen readers. */
  const sortHeading = (key: FinishedSortKey, label: string, className?: string) => {
    const on = sort.key === key;
    return (
      <th scope="col" className={className} aria-sort={on ? (sort.ascending ? "ascending" : "descending") : "none"}>
        <button type="button" className="sort" onClick={() => setSort(nextSort(sort, key))}>
          {label}
          <span aria-hidden="true" className="arrow">{on ? (sort.ascending ? "▲" : "▼") : ""}</span>
        </button>
      </th>
    );
  };

  return (
    <>
      <form className="filters" aria-label="Filter your finished tasks" onSubmit={(e) => e.preventDefault()}>
        <input
          type="search"
          aria-label="Filter by task title"
          placeholder="Filter by task title"
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
        {filtering && (
          <button type="button" className="link" onClick={() => setText("")}>Clear filter</button>
        )}
      </form>
      {filtering && (
        <p className="note" role="status">Showing {shown.length} of {tasks.length} finished tasks.</p>
      )}

      <table className="game compact finished">
        <thead>
          <tr>
            {sortHeading("title", "Task", "task-title")}
            {sortHeading("started", "Started", "date")}
            {sortHeading("finished", "Finished", "date")}
            {sortHeading("points", "Points", "num")}
          </tr>
        </thead>
        <tbody>
          {shown.length === 0 ? (
            <tr>
              <td colSpan={4}>
                <span className="note" role="status">No finished tasks match &ldquo;{text.trim()}&rdquo;. </span>
                <button type="button" className="link" onClick={() => setText("")}>Clear the filter</button>
              </td>
            </tr>
          ) : (
            shown.map((t) => (
              <tr key={t.id}>
                <td className="task-title"><span>{t.title}</span></td>
                <td className="note date">{t.startedLabel}</td>
                <td className="note date">{t.finishedLabel}</td>
                <td className="num">{t.points}</td>
              </tr>
            ))
          )}
        </tbody>
      </table>
    </>
  );
}
