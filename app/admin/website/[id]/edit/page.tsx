import Link from "next/link";
import { openSiteQuizKeys } from "../../../../../core/siteQuizzes.ts";
import { resolveSiteSections, type SiteSavedSection, type SiteSection } from "../../../../../core/website.ts";
import SiteHeader from "../../../../SiteHeader";
import { readLeaderboardTop } from "../../../../lib/engagementStore";
import { readTimelineModule } from "../../../../lib/evolutionReads";
import { readLatestMembers } from "../../../../lib/memberRoleStore";
import { listSavedSections } from "../../../../lib/sitePageStore";
import { supabaseSiteQuizKeyStore } from "../../../../lib/siteQuizStore";
import { readCurrentlyWorkingModule, readRecentlyCompletedModule } from "../../../../lib/taskReads";
import { currentUser, supabaseForRequest } from "../../../../lib/supabase";
import { loadSitePage } from "../loadPage";
import SectionEditor from "./SectionEditor";

/** The saved sections (WC-212), or why they could not be read, in words. */
async function readSavedSections(): Promise<SiteSavedSection[] | string> {
  const supabase = await supabaseForRequest();
  if (!supabase) return "this copy of WaveCenter has no database settings";
  return listSavedSections(supabase).catch((err: unknown) => (err instanceof Error ? err.message : String(err)));
}

/**
 * The page's and the saved sections' quizzes with their right answers put back
 * (WC-337), which only a website manager can read; or why they could not be.
 */
async function openQuizzes(sections: SiteSection[], saved: SiteSavedSection[]) {
  const supabase = await supabaseForRequest();
  if (!supabase) return { sections, saved, problem: null };
  const keys = supabaseSiteQuizKeyStore(supabase);
  try {
    const [opened, originals] = await Promise.all([
      openSiteQuizKeys(keys, sections),
      openSiteQuizKeys(keys, saved.map((o) => o.section)),
    ]);
    return { sections: opened, saved: saved.map((o, i) => ({ ...o, section: originals[i] })), problem: null };
  } catch (err) {
    console.error("website: the quiz answers could not be read:", err);
    return { sections, saved, problem: "The right answers of this page's quizzes could not be read, so they show none marked. Reload before saving; marking them again by hand replaces the saved answers." };
  }
}

/**
 * The leaderboard's top ten (WC-237), the most recently completed tasks
 * (WC-265), the tasks being worked on (WC-307), the newest members (WC-263)
 * and the changes behind Home's Evolution scroller (WC-264), as the signed-in
 * editor sees them, for any Leaderboard, Recently completed tasks, Currently
 * working tasks, Latest members or Timeline slider module.
 */
async function readEditorModuleData() {
  const supabase = await supabaseForRequest();
  const { user, checkFailed } = supabase ? await currentUser(supabase) : { user: null, checkFailed: false };
  const visitor = { signedIn: Boolean(user), checkFailed };
  const [leaderboard, completed, working, latestMembers, timeline] = await Promise.all([
    readLeaderboardTop(supabase, visitor),
    readRecentlyCompletedModule(supabase, visitor),
    readCurrentlyWorkingModule(supabase, visitor),
    readLatestMembers(supabase, { memberId: user?.id ?? null, checkFailed }),
    readTimelineModule(supabase, visitor),
  ]);
  return { leaderboard, completed, working, latestMembers, timeline };
}

/**
 * Building a page of the website from sections and layouts (WC-208): the
 * section editor, behind the same role check as the rest of the website
 * manager. A page not found, or one that could not be read, says so rather
 * than leaving a blank (rule 7). Every linked section is shown with its saved
 * original's current content (WC-212, resolveSiteSections); if the saved
 * sections could not be read, the editor says so and offers none.
 * The leaderboard's top ten, the most recently completed tasks, the tasks
 * being worked on and the newest members are read here too, for any
 * Leaderboard (WC-237), Recently completed tasks (WC-265), Currently working
 * tasks (WC-307), Latest members (WC-263) or Timeline slider (WC-264) module, so the editor and its
 * preview show what a signed-in member sees.
 */
export default async function EditSitePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const load = await loadSitePage(id);
  const saved = load.ok ? await readSavedSections() : [];
  const savedList = typeof saved === "string" ? [] : saved;
  const moduleData = load.ok ? await readEditorModuleData() : undefined;
  const quizzes = load.ok ? await openQuizzes(load.page.sections, savedList) : undefined;

  return (
    <>
      <SiteHeader {...load.header} />
      <main>
        {load.ok && quizzes?.problem && <p className="error" role="alert">{quizzes.problem}</p>}
        {load.ok && quizzes ? (
          <SectionEditor
            page={{ ...load.page, sections: resolveSiteSections(quizzes.sections, quizzes.saved) }}
            pages={load.pages}
            saved={quizzes.saved}
            savedProblem={typeof saved === "string" ? saved : null}
            leaderboard={moduleData?.leaderboard}
            completed={moduleData?.completed}
            working={moduleData?.working}
            latestMembers={moduleData?.latestMembers}
            timeline={moduleData?.timeline}
          />
        ) : (
          <>
            <p className="note"><Link href="/admin/website">← Website</Link></p>
            <h1>Edit sections</h1>
            {!load.ok && <p className={load.kind} role={load.kind === "note" ? "status" : "alert"}>{load.problem}</p>}
          </>
        )}
      </main>
    </>
  );
}
