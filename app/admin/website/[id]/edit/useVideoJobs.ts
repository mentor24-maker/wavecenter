"use client";

/**
 * The Video module's lookups and uploads (WC-361), kept by the editor rather
 * than the module's panel: closing the panel must not lose a failure message,
 * allow a second upload over a running one, or let Undo be overruled. Which
 * results are still wanted is core's rule (core/siteVideos.ts).
 *
 * A `moduleId` here is a video's target (core's siteVideoTarget): the module's
 * id, or "module/video" for one video in a Video display table (WC-362).
 */
import { useRef, useState, type Dispatch, type SetStateAction } from "react";
import {
  NO_SITE_VIDEO_JOBS, SITE_VIDEO_FIELDS, SITE_VIDEO_FIELD_LABELS, SITE_VIDEO_UPLOAD_TYPE,
  dropSiteVideoJobs, endSiteVideoJob, readMp4Facts, siteVideoFileTitle, siteVideoFileUrl, siteVideoJobWanted, siteVideoLength,
  siteVideoSource, siteVideoUploadOvertaken, siteVideoUploadProblem, startSiteVideoJob,
  type SiteVideoJobs, type SiteVideoSettings,
} from "../../../../../core/siteVideos.ts";
import { siteVideoSettingsOn, withSiteVideoLookup, withSiteVideoUpload, type SiteSection } from "../../../../../core/website.ts";
import { lookUpYouTubeVideo, startSiteVideoUpload } from "../../actions";

const UNREACHABLE = "Could not reach WaveCenter, so the video was not uploaded. Check your connection and try again; the video is as it was.";

/** A message about one module's video. `about` is that video, so it is not shown once the module has another. */
export type VideoMessage = { about: string; text: string; bad: boolean };

/** A module's lookup and upload each say their own thing, so neither replaces the other's. */
type Kind = "lookup" | "upload";
type ModuleMessages = Partial<Record<Kind, VideoMessage>>;

/** The video a module plays, as one string, or "" when it has none. */
export function videoShown(settings: SiteVideoSettings): string {
  const source = siteVideoSource(settings);
  return source?.kind === "youtube" ? source.id : source?.url ?? "";
}

/** The fields a video has: one in a Video display table (target "module/video") has no description. */
const fieldsOf = (target: string) => SITE_VIDEO_FIELDS.filter((f) => f !== "description" || !target.includes("/"));

/** "title, creator and description". */
function inWords(names: readonly string[]): string {
  return names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}` : names[0] ?? "";
}

export function useVideoJobs(sections: readonly SiteSection[], setSections: Dispatch<SetStateAction<SiteSection[]>>, onLanded: () => void) {
  /** Read by answers that land later, so it is the ref that counts; the state redraws. */
  const jobsNow = useRef<SiteVideoJobs>(NO_SITE_VIDEO_JOBS);
  const [jobs, setJobs] = useState(NO_SITE_VIDEO_JOBS);
  const sectionsNow = useRef(sections);
  sectionsNow.current = sections;
  const [messages, setMessages] = useState<Record<string, ModuleMessages>>({});

  function keep(next: SiteVideoJobs) {
    jobsNow.current = next;
    setJobs(next);
  }

  function start(job: Parameters<typeof startSiteVideoJob>[1]): number {
    const started = startSiteVideoJob(jobsNow.current, job);
    keep(started.jobs);
    say(job.moduleId, job.kind, undefined);
    return started.n;
  }

  const wanted = (n: number) => siteVideoJobWanted(jobsNow.current, n);
  function say(moduleId: string, kind: Kind, message: VideoMessage | undefined) {
    setMessages((all) => ({ ...all, [moduleId]: { ...all[moduleId], [kind]: message } }));
  }
  const settingsOf = (moduleId: string) => siteVideoSettingsOn(sectionsNow.current, moduleId);

  async function lookUp(moduleId: string, videoId: string, short: boolean, replaceAll: boolean) {
    const n = start({ moduleId, kind: "lookup", video: videoId });
    try {
      const result = await lookUpYouTubeVideo(videoId, short).catch(() => ({ ok: false as const, error: "Could not reach WaveCenter, so the video's details were not looked up." }));
      // A newer lookup, an upload or Undo took over meanwhile.
      if (!wanted(n)) return;
      const found = result.ok ? result.found : {};
      setSections((now) => withSiteVideoLookup(now, moduleId, { from: videoId, found, width: result.ok ? result.found.width : undefined, height: result.ok ? result.found.height : undefined, replaceAll }));
      onLanded();
      const note = (text: string, bad: boolean) => say(moduleId, "lookup", { about: videoId, text, bad });
      if (!result.ok) return note(`${result.error} The video still works; type its details by hand.`, true);
      if (result.found.unavailable) {
        return note("YouTube would not give this video's details: it may be missing, private or not allowed on other sites. Check the address.", true);
      }
      const missing = fieldsOf(moduleId).filter((f) => !result.found[f]).map((f) => SITE_VIDEO_FIELD_LABELS[f]);
      note(missing.length ? `YouTube did not give the ${inWords(missing)}, so type ${missing.length > 1 ? "them" : "it"} by hand. The video still works.` : "Details filled in from YouTube.", false);
    } finally {
      keep(endSiteVideoJob(jobsNow.current, n));
    }
  }

  async function upload(moduleId: string, file: File) {
    const at = settingsOf(moduleId);
    if (!at) return;
    const n = start({ moduleId, kind: "upload" });
    const fail = (text: string) => {
      const now = settingsOf(moduleId);
      if (now && wanted(n)) say(moduleId, "upload", { about: videoShown(now), text, bad: true });
    };
    try {
      const problem = siteVideoUploadProblem({ name: file.name, type: file.type, sizeBytes: file.size });
      if (problem) return fail(problem);
      const facts = await readMp4Facts(async (from, length) => new Uint8Array(await file.slice(from, from + length).arrayBuffer()), file.size);
      const ticket = await startSiteVideoUpload(file.name, file.type, file.size).catch(() => ({ ok: false as const, error: UNREACHABLE }));
      if (!ticket.ok) return fail(ticket.error);
      // Checked before sending, so a video is never stored at an address the module would refuse.
      const url = siteVideoFileUrl(ticket.publicUrl);
      if (!url) return fail("File storage gave the video an address that is not a secure https: one, so it was not used. The video is as it was.");
      if (!wanted(n)) return;
      const sent = await fetch(ticket.uploadUrl, { method: "PUT", headers: { "content-type": SITE_VIDEO_UPLOAD_TYPE }, body: file }).catch(() => null);
      if (!sent) return fail(UNREACHABLE);
      if (!sent.ok) return fail(`File storage refused "${file.name}" (error ${sent.status}), so it was not uploaded. The video is as it was; try again.`);
      const now = settingsOf(moduleId);
      if (!now || !wanted(n)) return;
      if (siteVideoUploadOvertaken(now.address, at.address)) {
        return say(moduleId, "upload", { about: videoShown(now), text: `"${file.name}" was not used, because you entered a YouTube address while it was uploading.`, bad: false });
      }
      const found = { ...facts, title: facts.title ?? siteVideoFileTitle(file.name) };
      setSections((all) => withSiteVideoUpload(all, moduleId, { from: url, found, width: facts.width, height: facts.height, addressAtStart: at.address }));
      onLanded();
      const missing = fieldsOf(moduleId).filter((f) => !facts[f]).map((f) => SITE_VIDEO_FIELD_LABELS[f]);
      const measured = [
        facts.seconds !== undefined ? `length ${siteVideoLength(facts.seconds)}` : "",
        facts.width && facts.height ? `picture ${facts.width}×${facts.height}` : "",
      ].filter(Boolean).join(", ");
      say(moduleId, "upload", { about: url, bad: false, text: [
        `Uploaded "${file.name}"${measured ? ` (${measured})` : ""}. Then save the page.`,
        missing.length ? `The file carries no ${inWords(missing)}.` : "",
        facts.title ? "" : "The title is suggested from the file's name.",
      ].filter(Boolean).join(" ") });
    } catch {
      fail(`"${file.name}" could not be read or sent, so it was not uploaded. The video is as it was.`);
    } finally {
      keep(endSiteVideoJob(jobsNow.current, n));
    }
  }

  /** The messages about the video a module shows now: the upload's, then the lookup's. */
  function messagesFor(moduleId: string): VideoMessage[] {
    const settings = siteVideoSettingsOn(sections, moduleId);
    const said = messages[moduleId];
    if (!settings || !said) return [];
    const shown = videoShown(settings);
    return [said.upload, said.lookup].filter((m): m is VideoMessage => m?.about === shown);
  }

  return {
    lookUp,
    upload,
    messagesFor,
    /** Still waiting on something for a module that is on the page. */
    busy: jobs.running.some((j) => siteVideoSettingsOn(sections, j.moduleId) !== null),
    uploading: (moduleId: string) => jobs.running.some((j) => j.moduleId === moduleId && j.kind === "upload"),
    looking: (moduleId: string) => {
      const settings = siteVideoSettingsOn(sections, moduleId);
      return settings !== null && jobs.running.some((j) => j.moduleId === moduleId && j.kind === "lookup" && j.video === videoShown(settings));
    },
    /** Undo: drop whatever is still running, and its messages. */
    dropAll: () => {
      keep(dropSiteVideoJobs(jobsNow.current));
      setMessages({});
    },
    dismiss: (moduleId: string) => setMessages((all) => Object.fromEntries(Object.entries(all).filter(([mid]) => mid !== moduleId))),
  };
}
