import Link from "next/link";
import { HOME_BOXES, homeBoxWords, mayEditHomeBoxes, type HomeBox, type HomeBoxKey } from "../core/homeBoxes.ts";
import { mayDo, mayOpenAdmin, newestMembers, ROLES, type RoleKey } from "../core/members.ts";
import { AVATARS } from "../core/profiles.ts";
import { completedDay } from "../core/recentlyCompleted.ts";
import { homeSitePage, sitePageHasContent, type SitePage } from "../core/website.ts";
import HomeBoxWords from "./HomeBoxWords";
import { PRIVACY_POLICY_URL, TERMS_OF_SERVICE_URL } from "./legalLinks";
import { headerPoints } from "./lib/engagementStore";
import { loadEvolution } from "./lib/evolutionReads";
import { listHomeBoxes } from "./lib/homeBoxStore";
import { readCurrentlyWorking, readRecentlyCompleted } from "./lib/taskReads";
import { headerName } from "./lib/memberProfileStore";
import { headerIsAdmin, listMembers, myRole, readRolesAndPermissions, type RolesAndPermissions } from "./lib/memberRoleStore";
import { readHomeSitePage } from "./lib/sitePageStore";
import { currentUser, supabaseForRequest } from "./lib/supabase";
import { shownName } from "./members/memberView";
import Mission from "./Mission";
import SignInForm from "./sign-in/SignInForm";
import { readSiteModules, withSavedSections } from "./site/readSitePage";
import SiteSections from "./site/SiteSections";
import { MessageProvider } from "./MessageStrip";
import SiteHeader from "./SiteHeader";
import Evolution from "./tasks/Evolution";
import { emptyScrollerNote } from "./tasks/evolutionView";

/** Join dates are shown in Mountain time, Dane's own. */
const DAY = new Intl.DateTimeFormat("en-US", { timeZone: "America/Denver", month: "short", day: "numeric", year: "numeric" });

type Read<T> = { value: T; error: null } | { value: null; error: string };

async function read<T>(load: () => Promise<T>): Promise<Read<T>> {
  try {
    return { value: await load(), error: null };
  } catch (err) {
    return { value: null, error: err instanceof Error ? err.message : String(err) };
  }
}

/**
 * Signed out: the landing page (Dane, 2026-10-31): his water-drop picture
 * across the whole screen, the logo top left, an introduction on the left
 * and the log-in form on the right, the same form `/sign-in` shows. On a
 * phone the introduction sits above the form. Signed in: Home, a dashboard
 * of boxes (Dane, 2026-10-29), laid out by Dane on 2026-11-01: a top row of
 * four equal boxes, What is WaveCenter and What is a DEO (callouts to their own
 * pages), the newest members and the leaderboard (a placeholder until it
 * works); then Evolution of WaveCenter across the full width (moved here from
 * the Tasks page, its pictures 50% taller); then the tasks being worked on
 * right now beside the most recently completed ones. Its "Home" heading is
 * for screen readers only. Each box that could not be read says so on its
 * own, and an empty box says why (engineering rule 7). The task list itself
 * is at `/tasks`. Home sits on the same water-drop picture, header
 * included (Dane, 2026-10-31), its boxes frosted glass with an icon each.
 * The words in What is WaveCenter and What is a DEO are saved in the database
 * and a role with "Edit Home boxes" changes them from a pencil in each box
 * (Dane, 2026-11-01; core/homeBoxes.ts). The landing page ends with a small
 * footer linking the Privacy Policy and Terms of Service on the public website
 * (WC-273); Home does not.
 *
 * Signed in, when a website manager has marked a page as the home page
 * (WC-301; Dane chose "C": members only, visitors keep the landing page),
 * the member sees that page instead of the dashboard, drawn exactly as its
 * own `/site/<address>` draws it (app/site/readSitePage.ts). With no home
 * page marked, a home page with nothing on it yet, or one that could not be
 * read (logged on the server), the dashboard shows as before, so `/` is
 * never blank.
 */
export default async function Home({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const supabase = await supabaseForRequest();
  const { user, checkFailed } = supabase ? await currentUser(supabase) : { user: null, checkFailed: false };
  if (supabase && user) {
    const home = await readHomePage(supabase);
    if (home) return <HomeSitePage supabase={supabase} user={user} page={home} />;
    return <Dashboard supabase={supabase} user={user} />;
  }
  const { error } = await searchParams;

  return (
    <div className="landing">
      <header className="landing-top">
        <Link href="/" className="brand" aria-label="WaveCenter home">
          {/* The same rings and name as the bar on every other page; the picture behind the page is set in globals.css. */}
          <img className="mark" src="/brand/mark.png" alt="" width={54} height={54} />
          <span>
            Wave<b>Center</b>
          </span>
        </Link>
      </header>
      <main className="landing-body">
        <section className="landing-intro">
          <h1>The Hub of the DEO Movement</h1>
          <Mission />
          <p>
            Today it is a simple to-do list. It will become a project management tool,
            then the platform the DEO builds itself with.
          </p>
        </section>
        <section className="landing-form panel" aria-labelledby="log-in-heading">
          <h2 id="log-in-heading">Log In or Join</h2>
          <SignInForm from="/" error={error} checkFailed={checkFailed} />
        </section>
      </main>
      {/* The legal pages, on the public website (WC-273): members and Google's sign-in review expect them here. */}
      <footer className="landing-foot">
        <nav aria-label="Legal">
          <a href={PRIVACY_POLICY_URL}>Privacy Policy</a>
          <a href={TERMS_OF_SERVICE_URL}>Terms of Service</a>
        </nav>
      </footer>
    </div>
  );
}

type Supabase = NonNullable<Awaited<ReturnType<typeof supabaseForRequest>>>;

/**
 * The page marked as the home page (WC-301), ready to draw, or null when the
 * dashboard should show instead: none is marked, it has nothing on it yet,
 * or it could not be read. A failed read is logged here, on the server; the
 * member gets the dashboard rather than an error at the front door.
 */
async function readHomePage(supabase: Supabase): Promise<SitePage | null> {
  try {
    const page = homeSitePage(await readHomeSitePage(supabase));
    if (!page) return null;
    const drawn = await withSavedSections(supabase, page);
    return sitePageHasContent(drawn.sections) ? drawn : null;
  } catch (err) {
    console.error("/: the home page from the website manager could not be read, so the dashboard shows instead:", err);
    return null;
  }
}

/** The website manager's home page (WC-301), drawn the way `/site/<address>` draws it. */
async function HomeSitePage({ supabase, user, page }: { supabase: Supabase; user: { id: string; email?: string | null }; page: SitePage }) {
  const [name, isAdmin, points, modules] = await Promise.all([
    headerName(supabase, user),
    headerIsAdmin(supabase, user.id),
    headerPoints(supabase, user.id),
    readSiteModules(supabase, page, { memberId: user.id, checkFailed: false }),
  ]);
  return (
    <>
      <SiteHeader name={name} isAdmin={isAdmin} points={points} />
      <main className="keeps-look">
        <h1 className="sr-only">{page.name}</h1>
        <SiteSections sections={page.sections} {...modules} />
      </main>
    </>
  );
}

async function Dashboard({ supabase, user }: { supabase: Supabase; user: { id: string; email?: string | null } }) {
  const [name, working, completed, role, lists, evolution, boxes, points] = await Promise.all([
    headerName(supabase, user),
    // The same read as the website manager's Currently working tasks module (WC-307).
    read(() => readCurrentlyWorking(supabase)),
    // The same read as the website manager's Recently completed tasks module (WC-265).
    read(() => readRecentlyCompleted(supabase)),
    read(() => myRole(supabase, user.id)),
    read(() => readRolesAndPermissions(supabase)),
    read(() => loadEvolution(supabase)),
    read(() => listHomeBoxes(supabase)),
    headerPoints(supabase, user.id),
  ]);
  // The database's grants when they could be read; the starting ones
  // otherwise, which the database's own check repeats, so nobody saves more.
  const mayEditBoxes = role.error === null && mayEditHomeBoxes(role.value, lists.value?.grants);

  return (
    <div className="home-page">
      <SiteHeader name={name} isAdmin={role.error === null && mayOpenAdmin(role.value)} points={points} onPicture />
      <MessageProvider>
      <main>
        <h1 className="sr-only">Home</h1>
        <div className="dashboard four">
          <section className="box level-1 callout">
            <h2><BoxIcon name="about" />What Is WaveCenter</h2>
            <EditableWords box="about" boxes={boxes} editable={mayEditBoxes} />
            <p><Link href="/about">Learn more about WaveCenter &rarr;</Link></p>
          </section>

          <section className="box level-1 callout">
            <h2><BoxIcon name="deo" />What Is a DEO</h2>
            <EditableWords box="deo" boxes={boxes} editable={mayEditBoxes} />
            <p><Link href="/deo">Learn more about DEOs &rarr;</Link></p>
          </section>

          <section className="box level-1">
            <h2><BoxIcon name="members" />Latest Members</h2>
            <LatestMembers supabase={supabase} role={role} lists={lists} />
          </section>

          <section className="box level-1">
            <h2><BoxIcon name="leaderboard" />Leaderboard</h2>
            <p className="note" role="status">The leaderboard is coming. Until then, your own points are on the <Link href="/game">Game</Link> page.</p>
          </section>
        </div>

        <div className="dashboard">
          <section className="box level-1 wide" id="evolution">
            <h2><BoxIcon name="evolution" />Evolution of WaveCenter</h2>
            <p className="note">See the evolution of WaveCenter, from the very first instruction to it&rsquo;s current version &mdash; task by task. Then get busy helping build WaveCenter yourself!</p>
            {evolution.error !== null || evolution.value.error ? (
              <p className="error" role="alert">
                The changes and the operator&rsquo;s words for them could not be loaded: {evolution.error ?? evolution.value?.error}. Nothing has been lost; try reloading the page.
              </p>
            ) : evolution.value.recorded === 0 ? (
              <p className="note" role="status">No changes have been captured yet: the screenshot taker has not run.</p>
            ) : evolution.value.cards.length === 0 ? (
              <p className="note" role="status">{emptyScrollerNote(evolution.value.recorded)}</p>
            ) : (
              <>
                {evolution.value.problems.map((p) => (
                  <p key={p} className="error" role="alert">{p}</p>
                ))}
                <Evolution cards={evolution.value.cards} />
              </>
            )}
          </section>
        </div>

        <div className="dashboard two">
          <section className="box level-1">
            <h2><BoxIcon name="working" />Currently Working Tasks</h2>
            {working.error !== null ? (
              <p className="error" role="alert">
                The tasks being worked on could not be loaded: {working.error}. Try reloading the page.
              </p>
            ) : !working.value.length ? (
              <p className="note" role="status">
                No task is being worked on right now. Set a task to &ldquo;doing&rdquo; on <Link href="/tasks">the task list</Link> and it shows here.
              </p>
            ) : (
              <ul className="plain">
                {working.value.map((t) => (
                  <li key={t.id}><Link href={`/tasks/${t.id}`}>{t.title}</Link></li>
                ))}
              </ul>
            )}
          </section>

          <section className="box level-1">
            <h2><BoxIcon name="completed" />Recently Completed Tasks</h2>
            {completed.error !== null ? (
              <p className="error" role="alert">
                The recently completed tasks could not be loaded: {completed.error}. Try reloading the page.
              </p>
            ) : !completed.value.length ? (
              <p className="note" role="status">
                No task has been completed yet. Mark a task &ldquo;done&rdquo; on <Link href="/tasks">the task list</Link> and it shows here.
              </p>
            ) : (
              <ul className="plain">
                {completed.value.map((t) => (
                  <li key={t.id}>
                    <Link href={`/tasks/${t.id}`}>{t.title}</Link>
                    {completedDay(t.completedAt) && <span className="note"> done {completedDay(t.completedAt)}</span>}
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      </main>
      </MessageProvider>
    </div>
  );
}

/**
 * The words in one of Home's editable boxes: the saved ones, or the ones it
 * was built with when none are saved. If the saved words could not be read,
 * the box says so instead, and offers no pencil: saving over words nobody can
 * see would lose them.
 */
function EditableWords({ box, boxes, editable }: { box: HomeBoxKey; boxes: Read<HomeBox[]>; editable: boolean }) {
  const name = HOME_BOXES.find((b) => b.key === box)!.name;
  if (boxes.error !== null) {
    return <p className="error" role="alert">The words in {name} could not be loaded: {boxes.error}. Nothing has been lost; try reloading the page.</p>;
  }
  return <HomeBoxWords box={box} name={name} words={homeBoxWords(box, boxes.value)} editable={editable} />;
}

/**
 * The newest members, newest first, each shown only as their profile lets
 * other members see them: their avatar, and their name if their profile is
 * public. A role without "View members" gets a sentence saying so.
 */
async function LatestMembers({
  supabase,
  role,
  lists,
}: {
  supabase: Supabase;
  role: Read<RoleKey>;
  lists: Read<RolesAndPermissions>;
}) {
  if (role.error !== null) {
    return <p className="error" role="alert">Your role could not be loaded, so the members are not shown: {role.error}. Try reloading the page.</p>;
  }
  // The database's grants when they could be read; the starting ones
  // otherwise, which the database's own check repeats, so nobody sees more.
  if (!mayDo(role.value, "member.read", lists.value?.grants)) {
    return (
      <p className="note" role="status">
        Your role, <b>{ROLES.find((r) => r.key === role.value)?.name ?? role.value}</b>, may not see the list of members.
      </p>
    );
  }

  const members = await read(() => listMembers(supabase));
  if (members.error !== null) {
    return <p className="error" role="alert">The members could not be loaded: {members.error}. Try reloading the page.</p>;
  }
  if (!members.value.length) {
    return (
      <p className="error" role="alert">
        No members came back, not even you. The members list could not be read; try reloading the page.
      </p>
    );
  }
  // Shared with the website's Latest members module (WC-263), so the two never disagree.
  const newest = newestMembers(members.value);
  return (
    <>
      <ul className="plain">
        {newest.map((m) => (
          <li key={m.memberId}>
            <span aria-hidden="true">{AVATARS.find((a) => a.id === m.avatar)?.symbol ?? "👤"}</span> {shownName(m)}{" "}
            <span className="note">joined {DAY.format(new Date(m.joinedAt))}</span>
          </li>
        ))}
      </ul>
      <p><Link href="/members">All members &rarr;</Link></p>
    </>
  );
}

/** The small line drawing in each Home box's heading. Decorative: the heading says it in words. */
function BoxIcon({ name }: { name: keyof typeof ICONS }) {
  return (
    <span className="box-icon" aria-hidden="true">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
        {ICONS[name]}
      </svg>
    </span>
  );
}

const ICONS = {
  // A drop with a ripple under it: WaveCenter itself.
  about: (
    <>
      <path d="M12 3c2.5 3.2 4 5.6 4 7.5a4 4 0 0 1-8 0C8 8.6 9.5 6.2 12 3z" />
      <path d="M4 19c2.7-1.6 5.3-1.6 8 0s5.3 1.6 8 0" />
    </>
  ),
  // Three linked circles: an organisation with no centre.
  deo: (
    <>
      <circle cx="12" cy="5" r="2.5" />
      <circle cx="5" cy="18" r="2.5" />
      <circle cx="19" cy="18" r="2.5" />
      <path d="M10.8 7.2 6.2 15.8M13.2 7.2l4.6 8.6M7.5 18h9" />
    </>
  ),
  // A checklist: tasks under way.
  working: (
    <>
      <path d="m4 6 1.5 1.5L8 5M4 12l1.5 1.5L8 11" />
      <path d="M11 6.5h9M11 12.5h9M11 18.5h9" />
      <circle cx="6" cy="18.5" r="1.5" />
    </>
  ),
  // A tick in a circle: tasks finished.
  completed: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="m8 12.5 2.8 2.8L16.5 9.5" />
    </>
  ),
  // A trophy.
  leaderboard: (
    <>
      <path d="M8 4h8v5a4 4 0 0 1-8 0V4z" />
      <path d="M8 6H5a3 3 0 0 0 3 4M16 6h3a3 3 0 0 1-3 4M12 13v4M8 21h8M9.5 17h5" />
    </>
  ),
  // Two people.
  members: (
    <>
      <circle cx="9" cy="8" r="3" />
      <path d="M3 20a6 6 0 0 1 12 0" />
      <circle cx="17" cy="9" r="2.5" />
      <path d="M16 14.2a5 5 0 0 1 5 5.3" />
    </>
  ),
  // A strip of film: the screenshots of each change.
  evolution: (
    <>
      <rect x="3" y="5" width="18" height="14" rx="2" />
      <path d="M7 5v14M17 5v14M3 9.5h4M3 14.5h4M17 9.5h4M17 14.5h4" />
    </>
  ),
};
