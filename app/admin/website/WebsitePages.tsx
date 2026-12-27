"use client";

/**
 * The website manager's page list (WC-206): a fold-out "New page" box (name
 * and address) over a table of the site's pages, A to Z, each with its
 * address and whether it is published or a draft, and which one is the
 * home page (WC-301). A page's name opens its
 * details screen, where it is changed, published or deleted (WC-207).
 *
 * A save shows its error and keeps what was typed (engineering rule 6); an
 * empty table says it is empty and how to fill it, and a list that could not
 * be read says so (rule 7).
 */
import Link from "next/link";
import { useId, useState, useTransition, type FormEvent } from "react";
import { SITE_PAGE_NAME_MAX, SITE_PAGE_SLUG_MAX, sitePageSlug, type SitePage } from "../../../core/website.ts";
import SortHeading, { type ColumnSort } from "../../SortHeading";
import { nextColumnSort, sortRows } from "../../tableSort";
import TableSearch from "../../TableSearch";
import { matchesSearch, noMatchText } from "../../tableFilter";
import { KeptErrors, useMessages, WorkingLine } from "../../MessageStrip";
import { addPage, type SitePageSaveResult } from "./actions";

const UNREACHABLE = "Could not reach WaveCenter, so nothing was saved. Check your connection and try again; what you typed is still here.";
const DATE = new Intl.DateTimeFormat("en-US", { timeZone: "America/Denver", month: "short", day: "numeric", year: "numeric" });

type PageSortKey = "name" | "slug" | "status" | "made";

const pageValue = (p: SitePage, key: PageSortKey): string => {
  switch (key) {
    case "name": return p.name;
    case "slug": return p.slug;
    case "status": return p.isHome ? "Home page" : p.isPublished ? "Published" : "Draft";
    case "made": return p.createdAt;
  }
};

export default function WebsitePages({ pages }: { pages: SitePage[] | string }) {
  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const messages = useMessages();
  const scope = "new-page";
  const [pending, startTransition] = useTransition();
  const id = useId();
  const [sort, setSort] = useState<ColumnSort<PageSortKey>>(null);
  const list = typeof pages === "string" ? [] : pages;
  const [query, setQuery] = useState("");
  const matching = list.filter((p) => matchesSearch(query, p.name, p.slug, p.isPublished ? "Published" : "Draft", p.isHome ? "Home page" : ""));
  const shown = sortRows(matching, sort, pageValue);
  const heading = (key: PageSortKey, label: string, className?: string, firstAscending = true) => (
    <SortHeading label={label} columnKey={key} sort={sort} className={className}
      onSort={(k) => setSort(nextColumnSort(sort, k as PageSortKey, firstAscending))} />
  );

  function submit(e: FormEvent) {
    e.preventDefault();
    messages.retry(scope);
    const typed = { name, slug };
    // Started outside the transition: React holds a transition's own updates back, which hid the working line.
    const saving = messages.track(scope, "Making…", async (): Promise<SitePageSaveResult> => {
      try {
        return await addPage(typed.name, typed.slug);
      } catch {
        return { ok: false, error: UNREACHABLE };
      }
    });
    startTransition(async () => {
      const result = await saving;
      if (result.ok) {
        setName("");
        setSlug("");
        setQuery("");
        messages.success(scope, `Made the page "${typed.name.trim()}" at the address "${result.slug}". It is a draft.`);
      } else messages.error(scope, `${typed.name.trim() ? `The page "${typed.name.trim()}"` : "The new page"} was not made. ${result.error}`);
    });
  }

  return (
    <section aria-label="Pages">
      <h2>Pages</h2>
      <details className="project-add">
        <summary>New Page</summary>
        <form className="site-page-form" onSubmit={submit} aria-label="New page" noValidate data-message-scope={scope}>
          <label htmlFor={`${id}-name`}>Name</label>
          <input id={`${id}-name`} type="text" maxLength={SITE_PAGE_NAME_MAX} value={name} placeholder="About us"
            onChange={(e) => setName(e.target.value)} disabled={pending} />
          <label htmlFor={`${id}-slug`}>Address</label>
          <input id={`${id}-slug`} type="text" maxLength={SITE_PAGE_SLUG_MAX} value={slug}
            placeholder={name.trim() ? sitePageSlug(name) : "about-us"}
            onChange={(e) => setSlug(e.target.value)} disabled={pending} aria-describedby={`${id}-slug-help`} />
          <p id={`${id}-slug-help`} className="note">
            Lower-case letters and digits, with single hyphens between words. Leave it blank to make it from the name.
          </p>
          <button className="btn btn-primary" type="submit" disabled={pending}>{pending ? "Making…" : "Make Page"}</button>
        </form>
        <WorkingLine scope={scope} />
        <KeptErrors scope={scope} />
      </details>
      {typeof pages === "string" ? (
        <p className="error" role="alert">
          The pages could not be read: {pages}. Nothing has been lost; try reloading the page.
        </p>
      ) : (
        <>
          {list.length > 0 && (
            <TableSearch label="Search" noun="page" query={query} onQuery={setQuery} onClear={() => setQuery("")}
              filtered={query.trim() !== ""} shown={matching.length} total={list.length} />
          )}
          <div className="table-wrap">
          <table className="game members">
            <thead>
              <tr>
                {heading("name", "Name")}
                {heading("slug", "Address")}
                {heading("status", "Status")}
                {heading("made", "Made", "num", false)}
              </tr>
            </thead>
            <tbody>
              {shown.length === 0 ? (
                <tr>
                  <td colSpan={4} className="note no-match">
                    <div className="no-match-text">
                      {list.length === 0
                        ? "No pages yet. Open New page above, give it a name and an address, and click Make page."
                        : noMatchText("page", [`the words “${query.trim()}”`])}
                    </div>
                  </td>
                </tr>
              ) : (
                shown.map((page) => (
                  <tr key={page.id}>
                    <td title={page.name}><Link href={`/admin/website/${page.id}`}>{page.name}</Link></td>
                    <td><code>{page.slug}</code></td>
                    <td>{page.isPublished ? "Published" : "Draft"}{page.isHome && <> · <b>Home page</b></>}</td>
                    <td className="num note">
                      <time dateTime={page.createdAt}>{DATE.format(new Date(page.createdAt))}</time>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
          </div>
        </>
      )}
    </section>
  );
}
