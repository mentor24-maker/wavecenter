"use server";

/**
 * Making a page of the website (WC-206), and changing, publishing or
 * deleting one (WC-207), choosing the home page (WC-301), saving its sections (WC-208), and saving,
 * changing, renaming or deleting a section reused on many pages (WC-212,
 * WC-246), runs on the server through core
 * (core/website.ts) as the tool `wavecenter`, acting as the signed-in member.
 *
 * Returns `{ ok: true }` only after the database confirmed the write.
 * Anything else comes back as `{ ok: false, error }` in plain words, and the
 * screen shows it and keeps what was typed (engineering rule 6).
 */
import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { openSiteQuizKeys } from "../../../core/siteQuizzes.ts";
import { SITE_WORD_CLOUD_WORDS_MAX, SITE_WORD_CLOUD_WORD_MAX, siteWordCloudKeywordCount } from "../../../core/siteWordClouds.ts";
import { roleOf } from "../../../core/members.ts";
import { SITE_VIDEOS_BUCKET, isYouTubeId } from "../../../core/siteVideos.ts";
import { lookUpYouTube, type YouTubeFound } from "../../lib/youtubeLookup";
import { CoreError, WAVECENTER_TOOL } from "../../../core/tool.ts";
import {
  SITE_IMAGES_BUCKET, addSitePage, mayManageWebsite, changeSavedSection, planSiteImageUpload, planSiteVideoUpload, changeSitePage, deleteSavedSectionForEditor, deleteSitePage, renameSavedSection, saveReusableSection, saveSitePageSections, setSiteHomePage,
  type SiteEditorSections, type SitePage, type SitePageDeps, type SiteSavedSection, type SiteSavedSectionStore,
} from "../../../core/website.ts";
import { suggestWeights } from "../../lib/anthropicWeights";
import { searchRelatedWords, type RelatedWords } from "../../lib/anthropicRelatedWords";
import { readWebPagesFor, type WebPagesResult } from "../../lib/webPageText";
import { readRolesAndPermissions, supabaseMemberRoleStore } from "../../lib/memberRoleStore";
import { supabaseSavedSectionStore, supabaseSitePageStore } from "../../lib/sitePageStore";
import { supabaseSiteQuizKeyStore } from "../../lib/siteQuizStore";
import { currentUser, supabaseForRequest } from "../../lib/supabase";

export type SitePageSaveResult = { ok: true; slug: string } | { ok: false; error: string };
export type SitePageChangeResult = { ok: true; page: SitePage } | { ok: false; error: string };

type Client = NonNullable<Awaited<ReturnType<typeof supabaseForRequest>>>;
type Acting = { ok: true; deps: SitePageDeps & { savedSections: SiteSavedSectionStore; quizKeys: ReturnType<typeof supabaseSiteQuizKeyStore> }; actorId: string; supabase: Client } | { ok: false; error: string };

/** The signed-in member and the stores core needs, or why the write cannot go ahead. */
async function acting(nothing: string): Promise<Acting> {
  const supabase = await supabaseForRequest();
  if (!supabase) return { ok: false, error: "This copy of WaveCenter has no database settings, so nothing can be saved." };
  const { user, checkFailed } = await currentUser(supabase);
  if (!user) {
    return {
      ok: false,
      error: checkFailed
        ? `WaveCenter could not check that you are signed in, so ${nothing}. Try again in a minute.`
        : `You are signed out, so ${nothing}. Reload the page and log in again.`,
    };
  }
  const { grants } = await readRolesAndPermissions(supabase);
  return { ok: true, actorId: user.id, supabase, deps: {
    pages: supabaseSitePageStore(supabase), savedSections: supabaseSavedSectionStore(supabase), roles: supabaseMemberRoleStore(supabase), grants, quizKeys: supabaseSiteQuizKeyStore(supabase),
  } };
}

export async function addPage(name: string, slug: string): Promise<SitePageSaveResult> {
  try {
    const who = await acting("the page was not saved");
    if (!who.ok) return who;
    const page = await addSitePage(who.deps, { actorId: who.actorId, name, slug }, WAVECENTER_TOOL);
    revalidatePath("/admin/website");
    return { ok: true, slug: page.slug };
  } catch (err) {
    if (err instanceof CoreError) return { ok: false, error: err.message };
    console.error("website: could not save the page:", err);
    return { ok: false, error: "Could not save the page. Nothing was made; try again." };
  }
}

/** Change page `id`: any of its name, its address and whether it is published (WC-207). */
export async function changePage(
  id: string,
  change: { name?: string; slug?: string; isPublished?: boolean },
): Promise<SitePageChangeResult> {
  try {
    const who = await acting("the change was not saved");
    if (!who.ok) return who;
    const page = await changeSitePage(
      who.deps,
      { actorId: who.actorId, id, name: change.name, slug: change.slug, isPublished: change.isPublished },
      WAVECENTER_TOOL,
    );
    revalidatePath("/admin/website");
    revalidatePath(`/admin/website/${id}`);
    return { ok: true, page };
  } catch (err) {
    if (err instanceof CoreError) return { ok: false, error: err.message };
    console.error("website: could not change the page:", err);
    return { ok: false, error: "Could not save the change. The page is as it was; try again." };
  }
}

/**
 * Make page `id` the home page a signed-in member sees at `/`, or, given
 * null, stop any page being the home page (WC-301). Returns the home page's
 * id as the database now holds it.
 */
export async function setHomePage(id: string | null): Promise<{ ok: true; homeId: string | null } | { ok: false; error: string }> {
  try {
    const who = await acting("the home page was not changed");
    if (!who.ok) return who;
    const home = await setSiteHomePage(who.deps, { actorId: who.actorId, id }, WAVECENTER_TOOL);
    revalidatePath("/");
    revalidatePath("/admin/website");
    if (id) revalidatePath(`/admin/website/${id}`);
    return { ok: true, homeId: home?.id ?? null };
  } catch (err) {
    if (err instanceof CoreError) return { ok: false, error: err.message };
    console.error("website: could not change the home page:", err);
    return { ok: false, error: "Could not change the home page. It is as it was; try again." };
  }
}

/** Delete page `id` (WC-207). */
export async function deletePage(id: string): Promise<{ ok: true } | { ok: false; error: string }> {
  try {
    const who = await acting("the page was not deleted");
    if (!who.ok) return who;
    await deleteSitePage(who.deps, { actorId: who.actorId, id }, WAVECENTER_TOOL);
    revalidatePath("/admin/website");
    return { ok: true };
  } catch (err) {
    if (err instanceof CoreError) return { ok: false, error: err.message };
    console.error("website: could not delete the page:", err);
    return { ok: false, error: "Could not delete the page. It is still there; try again." };
  }
}

/** Save page `id`'s sections, the whole list top to bottom (WC-208). */
export async function saveSections(id: string, sections: unknown): Promise<SitePageChangeResult> {
  try {
    const who = await acting("the sections were not saved");
    if (!who.ok) return who;
    const page = await saveSitePageSections(who.deps, { actorId: who.actorId, id, sections }, WAVECENTER_TOOL);
    revalidatePath(`/admin/website/${id}`);
    revalidatePath(`/admin/website/${id}/edit`);
    return { ok: true, page };
  } catch (err) {
    if (err instanceof CoreError) return { ok: false, error: err.message };
    console.error("website: could not save the sections:", err);
    return { ok: false, error: "Could not save the sections. The page is as it was; try again." };
  }
}

export type SavedSectionResult = { ok: true; saved: SiteSavedSection } | { ok: false; error: string };

/** Save `section` as a reusable section called `name` (WC-212). */
export async function saveReusable(name: string, section: unknown): Promise<SavedSectionResult> {
  try {
    const who = await acting("the reusable section was not saved");
    if (!who.ok) return who;
    const saved = await saveReusableSection(who.deps, { actorId: who.actorId, name, section }, WAVECENTER_TOOL);
    return { ok: true, saved };
  } catch (err) {
    if (err instanceof CoreError) return { ok: false, error: err.message };
    console.error("website: could not save the reusable section:", err);
    return { ok: false, error: "Could not save the reusable section. Nothing was made; try again." };
  }
}

/** Change saved section `id`'s content; every page that follows it shows the change (WC-212). */
export async function changeReusable(id: string, section: unknown): Promise<SavedSectionResult> {
  try {
    const who = await acting("the saved section was not changed");
    if (!who.ok) return who;
    const saved = await changeSavedSection(who.deps, { actorId: who.actorId, id, section }, WAVECENTER_TOOL);
    // Every page's screens read it fresh; nothing is cached by page.
    revalidatePath("/admin/website", "layout");
    return { ok: true, saved };
  } catch (err) {
    if (err instanceof CoreError) return { ok: false, error: err.message };
    console.error("website: could not change the saved section:", err);
    return { ok: false, error: "Could not save the change to the saved section. Every page still shows it as it was; try again." };
  }
}

/** Give saved section `id` a new name (WC-246). */
export async function renameReusable(id: string, name: string): Promise<SavedSectionResult> {
  try {
    const who = await acting("the saved section was not renamed");
    if (!who.ok) return who;
    const saved = await renameSavedSection(who.deps, { actorId: who.actorId, id, name }, WAVECENTER_TOOL);
    revalidatePath("/admin/website", "layout");
    // The editor keeps this copy, so any quiz in it needs its answers back (WC-337).
    // The name is saved even if they cannot be read; saving that quiz again then asks for them.
    const section = await openSiteQuizKeys(who.deps.quizKeys, [saved.section]).then(([s]) => s, (err: unknown) => {
      console.error("website: renamed, but the quiz answers could not be read:", err);
      return saved.section;
    });
    return { ok: true, saved: { ...saved, section } };
  } catch (err) {
    if (err instanceof CoreError) return { ok: false, error: err.message };
    console.error("website: could not rename the saved section:", err);
    return { ok: false, error: "Could not rename the saved section. It keeps its old name; try again." };
  }
}

/** `editor` is the open page as now stored, or null when it could not be had; `deleted` is null when that cannot be told. */
export type SavedSectionDeleteResult =
  | { ok: true; name: string; pagesCopied: number; editor: SiteEditorSections | null }
  | { ok: false; error: string; deleted: boolean | null; editor: SiteEditorSections | null };

/**
 * Delete saved section `id` (WC-246). Every page that follows it is first
 * turned into a plain copy of its current content; only then is it deleted.
 * `pageId` is the page open in the editor: however the delete went, its stored
 * sections come back for the editor to show (WC-366).
 */
export async function deleteReusable(id: string, pageId: string): Promise<SavedSectionDeleteResult> {
  try {
    const who = await acting("the saved section was not deleted");
    if (!who.ok) return { ...who, deleted: false, editor: null };
    const { done, failure, deleted, editor, unread } = await deleteSavedSectionForEditor(who.deps, { actorId: who.actorId, id, pageId }, WAVECENTER_TOOL);
    revalidatePath("/admin/website", "layout");
    if (unread) console.error("website: could not read the page after deleting a saved section:", unread);
    if (done) return { ok: true, ...done, editor };
    if (failure instanceof CoreError) return { ok: false, error: failure.message, deleted, editor };
    console.error("website: could not delete the saved section:", failure);
    const error = deleted === false ? "Could not delete the saved section. It is still there; try again." : "The delete did not finish cleanly.";
    return { ok: false, error, deleted, editor };
  } catch (err) {
    console.error("website: could not delete the saved section:", err);
    return { ok: false, error: "Could not delete the saved section.", deleted: null, editor: null };
  }
}

export type SiteImageUploadTicket = { ok: true; uploadUrl: string; publicUrl: string } | { ok: false; error: string };

/**
 * Uploading a picture for a picture module (WC-251) takes two steps, the same
 * shape as a task's file (app/tasks/actions.ts, startUpload), so the picture
 * never passes through the web server:
 *
 * 1. `startSiteImageUpload` checks, through core, that the member may manage
 *    the website and the file is a png, jpeg, gif or webp of at most 5 MB,
 *    then asks storage, as the member, for a one-time link to put it in the
 *    public `site-images` bucket. No key goes to the browser, only that link
 *    and the picture's public address.
 * 2. The browser sends the file straight to storage with the link, and only
 *    once storage says it is stored puts the address in the picture's field.
 *
 * Nothing is saved on the page until the manager presses the page's Save.
 */
export async function startSiteImageUpload(name: string, type: string, sizeBytes: number): Promise<SiteImageUploadTicket> {
  try {
    const who = await acting("the picture was not uploaded");
    if (!who.ok) return who;
    const { path } = await planSiteImageUpload(who.deps, { actorId: who.actorId, name, type, sizeBytes, randomId: randomUUID() });
    const bucket = who.supabase.storage.from(SITE_IMAGES_BUCKET);
    const { data, error } = await bucket.createSignedUploadUrl(path);
    if (error || !data?.signedUrl) {
      console.error("website: storage refused a picture upload link:", error?.message);
      return { ok: false, error: "File storage refused the upload, so nothing was uploaded. The picture is as it was; try again." };
    }
    return { ok: true, uploadUrl: data.signedUrl, publicUrl: bucket.getPublicUrl(path).data.publicUrl };
  } catch (err) {
    if (err instanceof CoreError) return { ok: false, error: err.message };
    console.error("website: could not start a picture upload:", err);
    return { ok: false, error: "Could not upload the picture. The picture is as it was; try again." };
  }
}

/**
 * Uploading an .mp4 for a video module (WC-361), the same two steps as a
 * picture (startSiteImageUpload): the member and file are checked through
 * core, then the browser sends the file straight to the public `site-videos`
 * bucket with a one-time link.
 */
export async function startSiteVideoUpload(name: string, type: string, sizeBytes: number): Promise<SiteImageUploadTicket> {
  try {
    const who = await acting("the video was not uploaded");
    if (!who.ok) return who;
    const { path } = await planSiteVideoUpload(who.deps, { actorId: who.actorId, name, type, sizeBytes, randomId: randomUUID() });
    const bucket = who.supabase.storage.from(SITE_VIDEOS_BUCKET);
    const { data, error } = await bucket.createSignedUploadUrl(path);
    if (error || !data?.signedUrl) {
      console.error("website: storage refused a video upload link:", error?.message);
      return { ok: false, error: "File storage refused the upload, so nothing was uploaded. The video is as it was; try again." };
    }
    return { ok: true, uploadUrl: data.signedUrl, publicUrl: bucket.getPublicUrl(path).data.publicUrl };
  } catch (err) {
    if (err instanceof CoreError) return { ok: false, error: err.message };
    console.error("website: could not start a video upload:", err);
    return { ok: false, error: "Could not upload the video. The video is as it was; try again." };
  }
}

export type YouTubeLookupResult = { ok: true; found: YouTubeFound } | { ok: false; error: string };

/**
 * A YouTube video's details for a video module (WC-361). Only a member who may
 * manage the website can ask, and only an id is taken: the addresses fetched
 * are built from it (app/lib/youtubeLookup.ts). Saves nothing.
 */
export async function lookUpYouTubeVideo(videoId: string, short: boolean): Promise<YouTubeLookupResult> {
  try {
    const who = await acting("the video's details were not looked up");
    if (!who.ok) return who;
    if (!mayManageWebsite(await roleOf(who.deps.roles, who.actorId), who.deps.grants)) {
      return { ok: false, error: "Your role may not manage the website, so the video's details were not looked up." };
    }
    if (!isYouTubeId(videoId)) return { ok: false, error: "That is not a YouTube video, so nothing was looked up." };
    return { ok: true, found: await lookUpYouTube(videoId, fetch, short === true) };
  } catch (err) {
    console.error("website: could not look up a video:", err);
    return { ok: false, error: "Could not look up the video's details." };
  }
}

export type WordCloudWeightResult = { ok: true; weights: number[] } | { ok: false; error: string };

/**
 * AI weights for a Word cloud's words (WC-349). Only a member who may manage
 * the website can ask (each ask is billed). Saves nothing: the screen fills
 * the weight boxes and the maker's Save stores them.
 */
export async function suggestWordCloudWeights(words: string[]): Promise<WordCloudWeightResult> {
  try {
    const who = await acting("no weights were suggested");
    if (!who.ok) return who;
    if (!mayManageWebsite(await roleOf(who.deps.roles, who.actorId), who.deps.grants)) {
      return { ok: false, error: "Your role may not manage the website, so no weights were suggested." };
    }
    if (!Array.isArray(words) || words.length === 0 || words.length > SITE_WORD_CLOUD_WORDS_MAX || words.some((w) => typeof w !== "string" || !w.trim() || w.length > SITE_WORD_CLOUD_WORD_MAX)) {
      return { ok: false, error: `Give every word some text first (up to ${SITE_WORD_CLOUD_WORDS_MAX} words), then ask again. The weights were left as they were.` };
    }
    return await suggestWeights(words);
  } catch (err) {
    console.error("website: could not suggest word cloud weights:", err);
    return { ok: false, error: "Could not suggest weights. The weights were left as they were; try again." };
  }
}

/**
 * Words related to the ticked ones, from a web search (WC-365). Only a member
 * who may manage the website can ask (each ask is billed). Saves nothing.
 */
export async function searchWordCloudRelated(words: string[], howMany: number): Promise<RelatedWords> {
  try {
    const who = await acting("nothing was searched");
    if (!who.ok) return who;
    if (!mayManageWebsite(await roleOf(who.deps.roles, who.actorId), who.deps.grants)) {
      return { ok: false, error: "Your role may not manage the website, so nothing was searched." };
    }
    if (!Array.isArray(words) || words.length === 0 || words.length > SITE_WORD_CLOUD_WORDS_MAX || words.some((w) => typeof w !== "string" || !w.trim() || w.length > SITE_WORD_CLOUD_WORD_MAX)) {
      return { ok: false, error: `Tick from 1 to ${SITE_WORD_CLOUD_WORDS_MAX} words, then search again. Nothing was searched.` };
    }
    return await searchRelatedWords(words, siteWordCloudKeywordCount(howMany));
  } catch (err) {
    console.error("website: could not search for related words:", err);
    return { ok: false, error: "The web could not be searched. Nothing was changed; try again." };
  }
}

/**
 * The words of the web pages a Word cloud's Discovery was given (WC-363).
 * Fetched here because a browser may not read another site's page; the address
 * checks are in app/lib/webPageText.ts. Saves nothing.
 */
export async function readWordCloudAddresses(addresses: string[]): Promise<WebPagesResult> {
  try {
    const who = await acting("no web address was read");
    if (!who.ok) return who;
    return await readWebPagesFor({ role: await roleOf(who.deps.roles, who.actorId), grants: who.deps.grants }, addresses);
  } catch (err) {
    console.error("website: could not read web addresses:", err);
    return { ok: false, error: "The web addresses could not be read. Try again." };
  }
}
