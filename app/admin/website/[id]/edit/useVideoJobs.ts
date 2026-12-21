"use client";

/**
 * The Video module's lookups and uploads (WC-361), kept by the editor rather
 * than the module's panel: closing the panel must not lose a failure message,
 * allow a second upload over a running one, or let Undo be overruled. Which
 * results are still wanted is core's rule (core/siteVideos.ts).
 */
import { useRef, useState, type Dispatch, type SetStateAction } from "react";
import {
  NO_SITE_VIDEO_JOBS, SITE_VIDEO_FIELDS, SITE_VIDEO_FIELD_LABELS, SITE_VIDEO_UPLOAD_TYPE,
  dropSiteVideoJobs, endSiteVideoJob, readMp4Facts, siteVideoFileTitle, siteVideoFileUrl, siteVideoJobWanted, siteVideoLength,
  siteVideoSource, siteVideoUploadOvertaken, siteVideoUploadProblem, startSiteVideoJob,
  type SiteVideoJobs, type SiteVideoSettings,
} from "../../../../../core/siteVideos.ts";
import { withSiteVideoLookup, withSiteVideoUpload, type SiteSection } from "../../../../../core/website.ts";
import { lookUpYouTubeVideo, startSiteVideoUpload } from "../../actions";

const UNREACHABLE = "Could not reach WaveCenter, so the video was not uploaded. Check your connection and try again; the video is as it was.";

/** A message about one module's video. `about` is that video, so it is not shown once the module has another. */
export type VideoMessage = { about: string; text: string; bad: boolean };

/** The video a module plays, as one string, or "" when it has none. */
export function videoShown(settings: SiteVideoSettings): string {
  const source = siteVideoSource(settings);
  return source?.kind === "youtube" ? source.id : source?.url ?? "";
}

/** "title, creator and description". */
function inWords(names: readonly string[]): string {
  return names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}` : names[0] ?? "";
}

export function videoSettingsIn(sections: readonly SiteSection[], moduleId: string): SiteVideoSettings | null {
  for (const s of sections) {
    for (const m of s.modules) if (m.id === moduleId && m.type === "video") return m.settings;
  }
  return null;
}

export function useVideoJobs(sections: readonly SiteSection[], setSections: Dispatch<SetStateAction<SiteSection[]>>, onLanded: () => void) {
  /** Read by answers that land later, so it is the ref that counts; the state redraws. */
  const jobsNow = useRef<SiteVideoJobs>(NO_SITE_VIDEO_JOBS);
  const [jobs, setJobs] = useState(NO_SITE_VIDEO_JOBS);
  const sectionsNow = useRef(sections);
  sectionsNow.current = sections;
  const [messages, setMessages] = useState<Record<string, VideoMessage>>({});

  function keep(next: SiteVideoJobs) {
    jobsNow.current = next;
    setJobs(next);
  }

  function start(job: Parameters<typeof startSiteVideoJob>[1]): number {
    const started = startSiteVideoJob(jobsNow.current, job);
    keep(started.jobs);
    setMessages((all) => Object.fromEntries(Object.entries(all).filter(([mid]) => mid !== job.moduleId)));
    return started.n;
  }

  const wanted = (n: number) => siteVideoJobWanted(jobsNow.current, n);
  const say = (moduleId: string, message: VideoMessage) => setMessages((all) => ({ ...all, [moduleId]: message }));
  const settingsOf = (moduleId: string) => videoSettingsIn(sectionsNow.current, moduleId);

  async function lookUp(moduleId: string, videoId: string, short: boolean, replaceAll: boolean) {
    const n = start({ moduleId, kind: "lookup", video: videoId });
    try {
      const result = await lookUpYouTubeVideo(videoId, short).catch(() => ({ ok: false as const, error: "Could not reach WaveCenter, so the video's details were not looked up." }));
      // A newer lookup, an upload or Undo took over meanwhile.
      if (!wanted(n)) return;
      const found = result.ok ? result.found : {};
      setSections((now) => withSiteVideoLookup(now, moduleId, { from: videoId, found, width: result.ok ? result.found.width : undefined, height: result.ok ? result.found.height : undefined, replaceAll }));
      onLanded();
      const note = (text: string, bad: boolean) => say(moduleId, { about: videoId, text, bad });
      if (!result.ok) return note(`${result.error} The video still works; type its details by hand.`, true);
      if (result.found.unavailable) {
        return note("YouTube would not give this video's details: it may be missing, private or not allowed on other sites. Check the address.", true);
      }
      const missing = SITE_VIDEO_FIELDS.filter((f) => !result.found[f]).map((f) => SITE_VIDEO_FIELD_LABELS[f]);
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
      if (now && wanted(n)) say(moduleId, { about: videoShown(now), text, bad: true });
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
        return say(moduleId, { about: videoShown(now), text: `"${file.name}" was not used, because you entered a YouTube address while it was uploading.`, bad: false });
      }
      const found = { ...facts, title: facts.title ?? siteVideoFileTitle(file.name) };
      setSections((all) => withSiteVideoUpload(all, moduleId, { from: url, found, width: facts.width, height: facts.height, addressAtStart: at.address }));
      onLanded();
      const missing = SITE_VIDEO_FIELDS.filter((f) => !facts[f]).map((f) => SITE_VIDEO_FIELD_LABELS[f]);
      const measured = [
        facts.seconds !== undefined ? `length ${siteVideoLength(facts.seconds)}` : "",
        facts.width && facts.height ? `picture ${facts.width}×${facts.height}` : "",
      ].filter(Boolean).join(", ");
      say(moduleId, { about: url, bad: false, text: [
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

  /** The message about the video a module shows now, if there is one. */
  function message(moduleId: string): VideoMessage | null {
    const settings = videoSettingsIn(sections, moduleId);
    const said = messages[moduleId];
    return settings && said && said.about === videoShown(settings) ? said : null;
  }

  return {
    lookUp,
    upload,
    message,
    /** Still waiting on something for a module that is on the page. */
    busy: jobs.running.some((j) => videoSettingsIn(sections, j.moduleId) !== null),
    uploading: (moduleId: string) => jobs.running.some((j) => j.moduleId === moduleId && j.kind === "upload"),
    looking: (moduleId: string) => {
      const settings = videoSettingsIn(sections, moduleId);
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
