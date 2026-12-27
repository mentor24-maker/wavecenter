"use client";

/**
 * One page of the website (WC-207): its facts, an Edit form for the name and
 * the address, a Publish / Back to draft switch, Delete with an "are you
 * sure" step, and a link to its section editor (WC-208). Every save shows the
 * page as the database read it back; a published page has View page, its
 * public address (WC-210), and Make this the home page, the page a
 * signed-in member sees at `/` (WC-301); the home page has Stop being the
 * home page instead, and cannot go back to a draft until it stops. A save
 * that failed says so and keeps what was typed (engineering rule 6). After a
 * delete it goes back to the page list.
 */
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useId, useState, useTransition, type FormEvent } from "react";
import { SITE_PAGE_NAME_MAX, SITE_PAGE_SLUG_MAX, sitePagePath, type SitePage } from "../../../../core/website.ts";
import ConfirmDialog from "../../../ConfirmDialog";
import { KeptErrors, useMessages, WorkingLine } from "../../../MessageStrip";
import { changePage, deletePage, setHomePage } from "../actions";
import TitleRow from "../../../TitleRow";

const UNREACHABLE = "Could not reach WaveCenter, so nothing was saved. Check your connection and try again.";
const WHEN = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/Denver", month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit", timeZoneName: "short",
});

type Result<T> = { ok: true } & T | { ok: false; error: string };

async function reach<T>(call: () => Promise<Result<T>>): Promise<Result<T>> {
  try {
    return await call();
  } catch {
    return { ok: false, error: UNREACHABLE };
  }
}

export default function SitePageDetails({ page: initial }: { page: SitePage }) {
  const router = useRouter();
  const [page, setPage] = useState(initial);
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(initial.name);
  const [slug, setSlug] = useState(initial.slug);
  const [confirming, setConfirming] = useState(false);
  const messages = useMessages();
  const scope = `site-page:${initial.id}`;
  const [pending, startTransition] = useTransition();
  const id = useId();

  function begin() {
    messages.retry(scope);
  }

  /** Runs one save with a working line; every way it ends clears the line. */
  function run<T>(text: string, step: () => Promise<Result<T>>): Promise<Result<T>> {
    begin();
    return messages.track(scope, text, () => reach(step));
  }

  function save(e: FormEvent) {
    e.preventDefault();
    const saving = run("Saving…", () => changePage(page.id, { name, slug }));
    startTransition(async () => {
      const result = await saving;
      if (result.ok) {
        setPage(result.page);
        setName(result.page.name);
        setSlug(result.page.slug);
        setEditing(false);
        messages.success(scope, `Saved. The page is now "${result.page.name}" at the address "${result.page.slug}".`);
      } else messages.error(scope, `The page "${page.name}" was not saved. ${result.error}`);
    });
  }

  function publish(isPublished: boolean) {
    const saving = run(isPublished ? "Publishing…" : "Saving…", () => changePage(page.id, { isPublished }));
    startTransition(async () => {
      const result = await saving;
      if (result.ok) {
        setPage(result.page);
        messages.success(scope, result.page.isPublished ? `The page "${page.name}" was published.` : `The page "${page.name}" was taken back to a draft.`);
      } else messages.error(scope, `The page "${page.name}" was not ${isPublished ? "published" : "taken back to a draft"}. ${result.error}`);
    });
  }

  function makeHome(home: boolean) {
    const saving = run("Saving…", () => setHomePage(home ? page.id : null));
    startTransition(async () => {
      const result = await saving;
      if (result.ok) {
        setPage({ ...page, isHome: result.homeId === page.id });
        messages.success(scope, result.homeId === page.id
          ? "This is now the home page. Members who are signed in see it at the home address."
          : "This is no longer the home page. Signed-in members see the Home dashboard at the home address again.");
        router.refresh();
      } else messages.error(scope, `The home page was not changed. ${result.error}`);
    });
  }

  // A refusal stays in the question, which says why; the page is still there.
  async function remove(): Promise<string | null> {
    begin();
    const result = await reach(() => deletePage(page.id));
    if (!result.ok) return `Not deleted. ${result.error}`;
    router.push("/admin/website");
    router.refresh();
    return null;
  }

  const changed = page.updatedAt !== page.createdAt;

  return (
    <section aria-label="Page details">
      <TitleRow title={page.name} trail={[{ label: "Admin", href: "/admin" }, { label: "Website", href: "/admin/website" }, { label: page.name }]} />
      <dl className="project-facts">
        <dt>Name</dt>
        <dd>{page.name}</dd>
        <dt>Address</dt>
        <dd><code>{page.slug}</code></dd>
        <dt>Status</dt>
        <dd>{page.isPublished ? "Published" : "Draft"}</dd>
        <dt>Home page</dt>
        <dd>{page.isHome ? <b>Yes: signed-in members see this page at the home address</b> : page.isPublished ? "No" : <span className="note">No. A draft cannot be the home page; publish it first.</span>}</dd>
        <dt>Sections</dt>
        <dd>{page.sections.length === 0 ? <span className="note">None yet.</span> : page.sections.length}</dd>
        <dt>Made</dt>
        <dd><time dateTime={page.createdAt}>{WHEN.format(new Date(page.createdAt))}</time></dd>
        <dt>Last changed</dt>
        <dd>
          {changed ? <time dateTime={page.updatedAt}>{WHEN.format(new Date(page.updatedAt))}</time> : <span className="note">Not changed since it was made.</span>}
        </dd>
      </dl>

      {editing ? (
        <form className="site-page-form" onSubmit={save} aria-label="Edit page" noValidate data-message-scope={scope}>
          <label htmlFor={`${id}-name`}>Name</label>
          <input id={`${id}-name`} type="text" maxLength={SITE_PAGE_NAME_MAX} value={name}
            onChange={(e) => setName(e.target.value)} disabled={pending} />
          <label htmlFor={`${id}-slug`}>Address</label>
          <input id={`${id}-slug`} type="text" maxLength={SITE_PAGE_SLUG_MAX} value={slug}
            onChange={(e) => setSlug(e.target.value)} disabled={pending} aria-describedby={`${id}-slug-help`} />
          <p id={`${id}-slug-help`} className="note">
            Lower-case letters and digits, with single hyphens between words. Leave it blank to keep the page&apos;s address.
          </p>
          <p>
            <button className="btn btn-save" type="submit" disabled={pending}>{pending ? "Saving…" : "Save"}</button>{" "}
            <button className="btn" type="button" disabled={pending}
              onClick={() => { setEditing(false); setName(page.name); setSlug(page.slug); begin(); }}>
              Cancel
            </button>
          </p>
        </form>
      ) : (
        <p>
          <button className="btn" type="button" disabled={pending} onClick={() => { begin(); setEditing(true); setConfirming(false); }}>Edit</button>{" "}
          <Link className="button" href={`/admin/website/${page.id}/edit`}>Edit Sections</Link>{" "}
          {page.isPublished && <><Link className="button" href={sitePagePath(page.slug)}>View Page</Link>{" "}</>}
          {page.isPublished && (
            <><button className="btn" type="button" disabled={pending} onClick={() => makeHome(!page.isHome)}>
              {page.isHome ? "Stop Being the Home Page" : "Make This the Home Page"}
            </button>{" "}</>
          )}
          {/* The home page cannot go back to a draft (WC-301): it stops being the home page first. */}
          {!page.isHome && (
            <><button className="btn" type="button" disabled={pending} onClick={() => publish(!page.isPublished)}>
              {page.isPublished ? "Back to Draft" : "Publish"}
            </button>{" "}</>
          )}
          <button className="btn btn-danger" type="button" disabled={pending} onClick={() => { begin(); setConfirming(true); }}>Delete Page</button>
        </p>
      )}

      {confirming && !editing && (
        <ConfirmDialog title="Delete Page" onConfirm={remove} onClose={() => setConfirming(false)}>
          <p>Delete the page &quot;{page.name}&quot;? Its sections, and the poll votes and quiz attempts on them, go with it; it is removed for good and cannot be brought back.</p>
        </ConfirmDialog>
      )}

      <WorkingLine scope={scope} />
      <KeptErrors scope={scope} />
    </section>
  );
}
