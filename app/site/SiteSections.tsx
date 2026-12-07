/**
 * Draws a page's sections and their modules as a visitor sees them (WC-210):
 * each section a grid of its layout's cells, with its alignment, spacing and
 * background (core's siteSectionStyle), each column (cell) with its own
 * style (WC-319, core's siteCellStyle), and each module drawn live by
 * SiteModuleView. One renderer, for the public page and the editor's
 * phone, tablet and desktop preview (WC-211): a section's per-screen settings
 * go out as class names, and the CSS's container queries on `.site-page`
 * hide or stack it at the page's own width. Nothing is ever drawn as HTML.
 * A Leaderboard module (WC-237) draws `leaderboard`, a Recently completed
 * tasks module (WC-265) draws `completed`, a Currently working tasks module
 * (WC-307) draws `working`, a Latest members module
 * (WC-263) draws `latestMembers` and a Timeline slider (WC-264) draws
 * `timeline`, each read on the server, and so do a Poll (WC-336), `polls`, and a Quiz (WC-337), `quizzes`.
 */
import type { LeaderboardTop } from "../../core/leaderboard.ts";
import type { CurrentlyWorking } from "../../core/currentlyWorking.ts";
import type { RecentlyCompleted } from "../../core/recentlyCompleted.ts";
import type { SitePolls } from "../../core/sitePolls.ts";
import type { SiteQuizzes } from "../../core/siteQuizzes.ts";
import { siteCellStyle, siteSectionCells, siteSectionClasses, siteSectionStyle, type SiteLatestMembers, type SiteSection } from "../../core/website.ts";
import SiteModuleView from "../admin/website/SiteModuleView";
import type { SiteTimeline } from "../tasks/evolutionView";

export default function SiteSections({ sections, leaderboard, completed, working, latestMembers, timeline, polls, quizzes }: {
  sections: readonly SiteSection[];
  leaderboard?: LeaderboardTop;
  completed?: RecentlyCompleted;
  working?: CurrentlyWorking;
  latestMembers?: SiteLatestMembers;
  timeline?: SiteTimeline;
  polls?: SitePolls;
  quizzes?: SiteQuizzes;
}) {
  return (
    <div className="site-page">
      {sections.map((s) => (
        <section key={s.id} className={["site-section", ...siteSectionClasses(s)].join(" ")} style={siteSectionStyle(s)} aria-label={s.title || undefined}>
          {siteSectionCells(s.layout).map((cell) => (
            <div key={cell} className="site-cell" style={siteCellStyle(s, cell)}>
              {s.modules.filter((m) => m.cell === cell).map((m) => (
                <SiteModuleView key={m.id} module={m} live leaderboard={leaderboard} completed={completed} working={working} latestMembers={latestMembers} timeline={timeline} polls={polls} quizzes={quizzes} />
              ))}
            </div>
          ))}
        </section>
      ))}
    </div>
  );
}
