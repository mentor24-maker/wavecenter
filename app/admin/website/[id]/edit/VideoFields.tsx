"use client";

/**
 * The Video module's fields (WC-361): a YouTube address or an .mp4 to upload,
 * then the title, creator, create date and description, all editable. A lookup
 * or upload finishes after the manager may have gone on working, so it hands
 * its answer to the editor, which applies it to this module on the page as it
 * is then (core/website.ts, withSiteVideoLookup and withSiteVideoUpload). While
 * one runs, the editor is told (`onJob`) so it holds Save.
 */
import { useId, useRef, useState } from "react";
import {
  SITE_VIDEO_CREATOR_MAX, SITE_VIDEO_DESCRIPTION_MAX, SITE_VIDEO_FIELDS, SITE_VIDEO_FIELD_LABELS, SITE_VIDEO_TITLE_MAX, SITE_VIDEO_UPLOAD_TYPE,
  isYouTubeShortsAddress, readMp4Facts, siteVideoAddressTyped, siteVideoFileTitle, siteVideoFileUrl, siteVideoLength, siteVideoNeedsLookup,
  siteVideoSource, siteVideoUploadOvertaken, siteVideoUploadProblem, youTubeVideoId,
  type SiteVideoFound, type SiteVideoSettings,
} from "../../../../../core/siteVideos.ts";
import { SITE_ADDRESS_MAX } from "../../../../../core/website.ts";
import { lookUpYouTubeVideo, startSiteVideoUpload } from "../../actions";

const UNREACHABLE = "Could not reach WaveCenter, so the video was not uploaded. Check your connection and try again; the video is as it was.";

/** "title, creator and description". */
function inWords(names: readonly string[]): string {
  return names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}` : names[0] ?? "";
}

export default function VideoFields({ settings, disabled, onChange, onLookup, onUpload, onJob }: {
  settings: SiteVideoSettings;
  disabled: boolean;
  onChange: (next: SiteVideoSettings) => void;
  onLookup: (got: SiteVideoFound) => void;
  onUpload: (got: SiteVideoFound) => void;
  /** A lookup or upload has begun; call what it returns when it ends. */
  onJob: () => () => void;
}) {
  const id = useId();
  const fileBox = useRef<HTMLInputElement>(null);
  const source = siteVideoSource(settings);
  const youTubeId = source?.kind === "youtube" ? source.id : null;
  /** The video on screen now, and the address box, for an answer that lands later. */
  const shown = source?.kind === "youtube" ? source.id : source?.url ?? "";
  const latest = useRef({ shown, address: settings.address });
  latest.current = { shown, address: settings.address };
  /** The newest lookup, so an older one's answer is dropped. */
  const asked = useRef<string | null>(null);
  const [looking, setLooking] = useState(false);
  const [uploading, setUploading] = useState(false);
  /** A message and the video it is about: it is not shown once the module shows another. */
  const [said, setSaid] = useState<{ about: string; text: string; bad: boolean } | null>(null);
  const message = said && said.about === shown ? said : null;
  const note = (text: string, about = latest.current.shown) => setSaid({ about, text, bad: false });
  const fail = (text: string) => setSaid({ about: latest.current.shown, text, bad: true });

  async function lookUp(videoId: string, short: boolean, replaceAll: boolean) {
    const request = `${videoId} ${short}`;
    asked.current = request;
    setLooking(true);
    setSaid(null);
    const done = onJob();
    try {
      const result = await lookUpYouTubeVideo(videoId, short).catch(() => ({ ok: false as const, error: "Could not reach WaveCenter, so the video's details were not looked up." }));
      // A newer lookup or an upload took over meanwhile and answers for itself.
      if (asked.current !== request) return;
      setLooking(false);
      const found = result.ok ? result.found : {};
      onLookup({ from: videoId, found, width: result.ok ? result.found.width : undefined, height: result.ok ? result.found.height : undefined, replaceAll });
      // The address was cleared or undone meanwhile, so there is nothing to report.
      if (latest.current.shown !== videoId) return;
      if (!result.ok) return setSaid({ about: videoId, text: `${result.error} The video still works; type its details by hand.`, bad: true });
      if (result.found.unavailable) {
        return setSaid({ about: videoId, text: "YouTube would not give this video's details: it may be missing, private or not allowed on other sites. Check the address.", bad: true });
      }
      const missing = SITE_VIDEO_FIELDS.filter((f) => !result.found[f]).map((f) => SITE_VIDEO_FIELD_LABELS[f]);
      note(missing.length ? `YouTube did not give the ${inWords(missing)}, so type ${missing.length > 1 ? "them" : "it"} by hand. The video still works.` : "Details filled in from YouTube.", videoId);
    } finally {
      done();
    }
  }

  function typed(address: string) {
    onChange(siteVideoAddressTyped(settings, address));
    const wanted = siteVideoNeedsLookup(settings.address, address);
    if (wanted) return void lookUp(wanted.id, wanted.short, false);
    // No video in the box any more: a lookup still running has nothing left to say.
    if (!youTubeVideoId(address)) setLooking(false);
  }

  async function upload(file: File) {
    setSaid(null);
    const problem = siteVideoUploadProblem({ name: file.name, type: file.type, sizeBytes: file.size });
    if (problem) return fail(problem);
    const addressAtStart = latest.current.address;
    setUploading(true);
    const done = onJob();
    try {
      const facts = await readMp4Facts(async (at, length) => new Uint8Array(await file.slice(at, at + length).arrayBuffer()), file.size);
      const ticket = await startSiteVideoUpload(file.name, file.type, file.size).catch(() => ({ ok: false as const, error: UNREACHABLE }));
      if (!ticket.ok) return fail(ticket.error);
      // Checked before sending, so a video is never stored at an address the module would refuse.
      const url = siteVideoFileUrl(ticket.publicUrl);
      if (!url) return fail("File storage gave the video an address that is not a secure https: one, so it was not used. The video is as it was.");
      const sent = await fetch(ticket.uploadUrl, { method: "PUT", headers: { "content-type": SITE_VIDEO_UPLOAD_TYPE }, body: file }).catch(() => null);
      if (!sent) return fail(UNREACHABLE);
      if (!sent.ok) return fail(`File storage refused "${file.name}" (error ${sent.status}), so it was not uploaded. The video is as it was; try again.`);
      const found = { ...facts, title: facts.title ?? siteVideoFileTitle(file.name) };
      const got = { from: url, found, width: facts.width, height: facts.height, addressAtStart };
      onUpload(got);
      if (siteVideoUploadOvertaken(latest.current.address, addressAtStart)) {
        return note(`"${file.name}" was not used, because you entered a YouTube address while it was uploading.`);
      }
      asked.current = null;
      setLooking(false);
      const missing = SITE_VIDEO_FIELDS.filter((f) => !facts[f]).map((f) => SITE_VIDEO_FIELD_LABELS[f]);
      const measured = [
        facts.seconds !== undefined ? `length ${siteVideoLength(facts.seconds)}` : "",
        facts.width && facts.height ? `picture ${facts.width}×${facts.height}` : "",
      ].filter(Boolean).join(", ");
      note([
        `Uploaded "${file.name}"${measured ? ` (${measured})` : ""}. Then save the page.`,
        missing.length ? `The file carries no ${inWords(missing)}.` : "",
        facts.title ? "" : "The title is suggested from the file's name.",
      ].filter(Boolean).join(" "), url);
    } finally {
      setUploading(false);
      done();
    }
  }

  return (
    <>
      <label htmlFor={`${id}-address`}>YouTube address</label>
      <input id={`${id}-address`} type="text" inputMode="url" maxLength={SITE_ADDRESS_MAX} value={settings.address} disabled={disabled} autoFocus
        placeholder="https://www.youtube.com/watch?v=…" onChange={(e) => typed(e.target.value)} />
      <span className="picture-upload">
        <button type="button" disabled={disabled || uploading} onClick={() => fileBox.current?.click()}>
          {uploading ? "Uploading…" : "Upload"}
        </button>
        <input ref={fileBox} type="file" hidden accept=".mp4,video/mp4" disabled={disabled || uploading} aria-label="Video to upload"
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = "";
            if (file) void upload(file);
          }} />{" "}
        <span className="note">Or an .mp4 from your computer, at most 50 MB.</span>
        {source?.kind === "upload" && <span className="note"> This module plays an uploaded file. Pasting a YouTube address replaces it.</span>}
        {youTubeId && (
          <>
            {" "}
            <button type="button" disabled={disabled || looking} onClick={() => void lookUp(youTubeId, isYouTubeShortsAddress(settings.address), true)}>Look up again</button>
            <span className="note"> Replaces all four fields below with what YouTube says, including anything you typed.</span>
          </>
        )}
        {looking && <span className="note" role="status"> Looking up the video…</span>}
        {message && <span className={message.bad ? "error" : "note"} role={message.bad ? "alert" : "status"}> {message.text}</span>}
      </span>
      <label htmlFor={`${id}-title`}>Title</label>
      <input id={`${id}-title`} type="text" maxLength={SITE_VIDEO_TITLE_MAX} value={settings.title} disabled={disabled}
        onChange={(e) => onChange({ ...settings, title: e.target.value })} />
      <label htmlFor={`${id}-creator`}>Creator</label>
      <input id={`${id}-creator`} type="text" maxLength={SITE_VIDEO_CREATOR_MAX} value={settings.creator} disabled={disabled}
        onChange={(e) => onChange({ ...settings, creator: e.target.value })} />
      <label htmlFor={`${id}-date`}>Create date</label>
      <input id={`${id}-date`} type="date" value={settings.date} disabled={disabled}
        onChange={(e) => onChange({ ...settings, date: e.target.value })} />
      <label htmlFor={`${id}-description`}>Description</label>
      <textarea id={`${id}-description`} rows={5} maxLength={SITE_VIDEO_DESCRIPTION_MAX} value={settings.description} disabled={disabled}
        onChange={(e) => onChange({ ...settings, description: e.target.value })} />
    </>
  );
}
