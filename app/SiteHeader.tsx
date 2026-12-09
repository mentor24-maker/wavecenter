import Link from "next/link";
import { signOut } from "./auth/actions";
import AlertsPod from "./AlertsPod";
import ChatLink from "./ChatLink";
import type { HeaderPoints } from "./lib/engagementStore";
import { supabaseSettings } from "./lib/supabase";
import TokenAnimation from "./TokenAnimation";

/**
 * The bar across the top of every page, over Dane's water-drop picture: the
 * gold-and-aqua rings and the WaveCenter name, which always
 * leads home, and on the right either who is signed in (the name on their
 * profile, or their email until they set one), as a link to their Profile
 * page, with Log out beside it (`Name | Log out`), or the two ways in: Log in and Register. The page passes what it already knows about the visitor, so the
 * header never asks Supabase a second time. A signed-in member also gets a
 * menu: Home first (the dashboard, at `/`), then Projects (where members
 * discuss ideas on the way to proposals, at `/projects`), then Proposals (ideas
 * for a change that could become a task, at `/proposals`), then Tasks (the list, at
 * `/tasks`), then the Game page, where their
 * points are, then Teams (`/teams`, the Team Manager: the groups members
 * work in), then Members (`/members`), then Comm (`/comm`, live chats and messages
 * between members, with the number of chats that have a message waiting,
 * live: ChatLink.tsx). Every member gets Teams, Members and Comm; each page itself
 * decides what the member's role may see and do there. The menu holds only
 * the places every member goes, and runs along the bottom of the bar, under
 * the name and Log out. An admin also gets an Admin link (`/admin`), not in
 * the menu but on the account line just before Log out
 * (`Name · 1,234 points | Admin | Log out`); the page says `isAdmin`, from the
 * same rule (core/members.ts `mayOpenAdmin`), and leaves it off when unsure.
 * Between the account line and the menu sits the Alerts pod (AlertsPod.tsx,
 * WC-182): the member's next steps, their chats with a new message and their
 * open tasks, each a link to where they act on it.
 * The bar's content is as wide as every page's main body, so the two line up.
 * `points` is the member's grand total, Granular + Globular, the leaderboard's
 * Total (app/lib/engagementStore.ts
 * `headerPoints`), shown beside the name as a link to My Points
 * (`Name · 1,234 points | Log out`); a failed read says so, never 0. The
 * total is drawn by TokenAnimation, which floats a spinning disc up to it and
 * counts it up when `playToken` is called.
 * `onPicture` (Home only) drops the bar's own picture and fades its darkening
 * out toward the bottom, so the page's picture behind it shows through unbroken.
 */
export default function SiteHeader({
  name,
  isAdmin = false,
  points,
  showSignIn = true,
  onPicture = false,
}: {
  name?: string | null;
  isAdmin?: boolean;
  points?: HeaderPoints;
  showSignIn?: boolean;
  onPicture?: boolean;
}) {
  // The Chat badge listens live with the project address and the public anon
  // key, read per request (rule 4), never the service key (rule 3).
  const settings = name ? supabaseSettings() : null;
  const live = settings && !("missing" in settings) ? settings : null;
  return (
    <header className={onPicture ? "site on-picture" : "site"}>
      <div className="site-inner">
        <Link href="/" className="brand" aria-label="WaveCenter home">
          {/* Dane's gold-and-aqua rings (public/brand/mark.png); the picture behind the bar is set in globals.css. */}
          <img className="mark" src="/brand/mark.png" alt="" width={90} height={90} />
          <span>
            Wave<b>Center</b>
          </span>
        </Link>
        {name ? (
          <div className="who">
            <div className="account">
              <Link href="/profile" className="quiet name" title={name}>{name}</Link>
              {points && (
                <>
                  <span className="dot" aria-hidden="true">·</span>
                  <TokenAnimation points={points} />
                </>
              )}
              {isAdmin && (
                <>
                  <span className="sep" aria-hidden="true">|</span>
                  <Link href="/admin" className="quiet admin">Admin</Link>
                </>
              )}
              <span className="sep" aria-hidden="true">|</span>
              <form action={signOut}>
                <button type="submit" className="quiet">Log out</button>
              </form>
            </div>
            <AlertsPod />
            <nav className="menu" aria-label="Main menu">
              <Link href="/" className="quiet">Home</Link>
              <Link href="/projects" className="quiet">Projects</Link>
              <Link href="/proposals" className="quiet">Proposals</Link>
              <Link href="/tasks" className="quiet">Tasks</Link>
              <Link href="/game" className="quiet">Game</Link>
              <Link href="/teams" className="quiet">Teams</Link>
              <Link href="/members" className="quiet">Members</Link>
              <ChatLink liveUrl={live?.url ?? null} liveKey={live?.anonKey ?? null} />
            </nav>
          </div>
        ) : (
          showSignIn && (
            <nav className="way-in" aria-label="Log in or register">
              <Link href="/sign-in" className="quiet">Log in</Link>
              <Link href="/register" className="quiet">Register</Link>
            </nav>
          )
        )}
      </div>
    </header>
  );
}
