/**
 * The app's storage for the Quiz module (core/siteQuizzes.ts, WC-337), through
 * the signed-in member's own session: row-level security lets only a website
 * manager read or add an answer key, a member reads only their own attempts,
 * and an attempt is made only by the database's `take_site_quiz`, which marks
 * it.
 */
import type { SiteQuizAttempt, SiteQuizKey, SiteQuizKeyStore, SiteQuizzes } from "../../core/siteQuizzes.ts";
import type { supabaseForRequest } from "./supabase";

type Client = NonNullable<Awaited<ReturnType<typeof supabaseForRequest>>>;

export function supabaseSiteQuizKeyStore(supabase: Client): SiteQuizKeyStore {
  return {
    async read(ids) {
      if (ids.length === 0) return {};
      const { data, error } = await supabase.from("site_quiz_keys").select("id, answers").in("id", [...ids]);
      if (error) throw new Error(`The database refused to read the quiz answers: ${error.message}`);
      return Object.fromEntries((data ?? []).map((r: any) => [r.id as string, r.answers as SiteQuizKey]));
    },
    async insert(key, tool) {
      const { data, error } = await supabase.from("site_quiz_keys").insert({ answers: key, tool }).select("id").single();
      if (error || !data) throw new Error(`The database refused to save the quiz answers: ${error?.message}`);
      return data.id as string;
    },
  };
}

/** The member's own attempts at the quizzes on a page, by module. A failed read throws. */
export async function readOwnQuizAttempts(supabase: Client, pageId: string, memberId: string): Promise<Record<string, SiteQuizAttempt>> {
  const { data, error } = await supabase.from("site_quiz_attempts").select("module_id, choices, answers, score, total")
    .eq("page_id", pageId).eq("member_id", memberId);
  if (error) throw new Error(`The database refused to read your quiz results: ${error.message}`);
  return Object.fromEntries((data ?? []).map((r: any) => [r.module_id as string, { choices: r.choices, key: r.answers, score: r.score, total: r.total }]));
}

/** What the Quizzes on a page show this visitor. Never throws: a failed read is said in words (rule 7). */
export async function readSiteQuizzes(
  supabase: Client | null,
  pageId: string,
  visitor: { memberId: string | null; checkFailed: boolean },
): Promise<SiteQuizzes> {
  const failed = { kind: "failed" as const, problem: "Your quiz results could not be read just now, so this quiz cannot be taken or shown here. Try reloading in a minute." };
  if (!supabase || visitor.checkFailed) return failed;
  if (!visitor.memberId) return { kind: "signed-out" };
  try {
    return { kind: "member", pageId, own: await readOwnQuizAttempts(supabase, pageId, visitor.memberId) };
  } catch (err) {
    console.error(`site page ${pageId}: the quiz results could not be read:`, err);
    return failed;
  }
}
