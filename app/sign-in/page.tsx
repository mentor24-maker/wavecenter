import Link from "next/link";
import { redirect } from "next/navigation";
import SiteHeader from "../SiteHeader";
import { safeReturnPath } from "../../core/meetings.ts";
import { signedInSignInPage } from "../auth/authErrors";
import { currentUser, supabaseForRequest } from "../lib/supabase";
import SignInForm from "./SignInForm";

export default async function SignIn({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const { error, next: asked } = await searchParams;
  // A meeting invitation's answer page sent them here (WC-297): log in, then straight back.
  const next = safeReturnPath(asked) ?? undefined;

  const supabase = await supabaseForRequest();
  const { user, checkFailed } = supabase ? await currentUser(supabase) : { user: null, checkFailed: false };
  if (user) redirect(next ?? signedInSignInPage(error));

  return (
    <>
      <SiteHeader showSignIn={false} />
      <main>
        <h1>Log in</h1>
        {next && <p className="note">Log in to answer the meeting invitation; you will go straight back to it.</p>}
        <SignInForm from="/sign-in" error={error} checkFailed={checkFailed} next={next} />
        <p className="note">
          <Link href="/">Back to WaveCenter</Link>
        </p>
      </main>
    </>
  );
}
