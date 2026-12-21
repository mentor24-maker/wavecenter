"use client";

/**
 * The Video module's fields (WC-361): a YouTube address or an .mp4 to upload,
 * then the title, creator, create date and description, all editable. A lookup
 * or upload finishes after the manager may have gone on working, so it hands
 * its answer to the editor, which applies it to this module on the page as it
 * is then (core/website.ts, withSiteVideoLookup and withSiteVideoUpload).
 */
import { useId, useRef, useState } from "react";
import {
  SITE_VIDEO_CREATOR_MAX, SITE_VIDEO_DESCRIPTION_MAX, SITE_VIDEO_FIELDS, SITE_VIDEO_FIELD_LABELS, SITE_VIDEO_TITLE_MAX, SITE_VIDEO_UPLOAD_TYPE,
  readMp4Facts, siteVideoAddressTyped, siteVideoFileTitle, siteVideoFileUrl, siteVideoLength, siteVideoSource, siteVideoUploadProblem, youTubeVideoId,
  type SiteVideoFound, type SiteVideoSettings,
} from "../../../../../core/siteVideos.ts";
import { SITE_ADDRESS_MAX } from "../../../../../core/website.ts";
import { lookUpYouTubeVideo, startSiteVideoUpload } from "../../actions";

const UNREACHABLE = "Could not reach WaveCenter, so the video was not uploaded. Check your connection and try again; the video is as it was.";

/** "title, creator and description". */
function inWords(names: readonly string[]): string {
  return names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}` : names[0] ?? "";
}

export default function VideoFields({ settings, disabled, onChange, onLookup, onUpload }: {
  settings: SiteVideoSettings;
  disabled: boolean;
  onChange: (next: SiteVideoSettings) => void;
  onLookup: (got: SiteVideoFound) => void;
  onUpload: (got: SiteVideoFound) => void;
}) {
  const id = useId();
  const fileBox = useRef<HTMLInputElement>(null);
  const source = siteVideoSource(settings);
  const youTubeId = source?.kind === "youtube" ? source.id : null;
  /** The last video asked about, so typing on after the id does not ask again. */
  const asked = useRef(youTubeId);
  const [looking, setLooking] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function lookUp(videoId: string, replaceAll: boolean) {
    asked.current = videoId;
    setLooking(true);
    setNote(null);
    setError(null);
    const result = await lookUpYouTubeVideo(videoId).catch(() => ({ ok: false as const, error: "Could not reach WaveCenter, so the video's details were not looked up." }));
    // A newer address was pasted meanwhile: its own lookup answers for it.
    if (asked.current !== videoId) return;
    setLooking(false);
    const found = result.ok ? result.found : {};
    onLookup({ from: videoId, found, width: result.ok ? result.found.width : undefined, height: result.ok ? result.found.height : undefined, replaceAll });
    if (!result.ok) return setError(`${result.error} The video still works; type its details by hand.`);
    const missing = SITE_VIDEO_FIELDS.filter((f) => !result.found[f]).map((f) => SITE_VIDEO_FIELD_LABELS[f]);
    setNote(missing.length ? `YouTube did not give the ${inWords(missing)}, so type ${missing.length > 1 ? "them" : "it"} by hand. The video still works.` : "Details filled in from YouTube.");
  }

  function typed(address: string) {
    onChange(siteVideoAddressTyped(settings, address));
    const videoId = youTubeVideoId(address);
    if (videoId && videoId !== asked.current) void lookUp(videoId, false);
  }

  async function upload(file: File) {
    setError(null);
    setNote(null);
    const problem = siteVideoUploadProblem({ name: file.name, type: file.type, sizeBytes: file.size });
    if (problem) return setError(problem);
    setUploading(true);
    try {
      const facts = await readMp4Facts(async (at, length) => new Uint8Array(await file.slice(at, at + length).arrayBuffer()), file.size);
      const ticket = await startSiteVideoUpload(file.name, file.type, file.size).catch(() => ({ ok: false as const, error: UNREACHABLE }));
      if (!ticket.ok) return setError(ticket.error);
      // Checked before sending, so a video is never stored at an address the module would refuse.
      const url = siteVideoFileUrl(ticket.publicUrl);
      if (!url) return setError("File storage gave the video an address that is not a secure https: one, so it was not used. The video is as it was.");
      const sent = await fetch(ticket.uploadUrl, { method: "PUT", headers: { "content-type": SITE_VIDEO_UPLOAD_TYPE }, body: file }).catch(() => null);
      if (!sent) return setError(UNREACHABLE);
      if (!sent.ok) return setError(`File storage refused "${file.name}" (error ${sent.status}), so it was not uploaded. The video is as it was; try again.`);
      const found = { ...facts, title: facts.title ?? siteVideoFileTitle(file.name) };
      asked.current = null;
      setLooking(false);
      onUpload({ from: url, found, width: facts.width, height: facts.height });
      const missing = SITE_VIDEO_FIELDS.filter((f) => !facts[f]).map((f) => SITE_VIDEO_FIELD_LABELS[f]);
      const measured = [
        facts.seconds !== undefined ? `length ${siteVideoLength(facts.seconds)}` : "",
        facts.width && facts.height ? `picture ${facts.width}×${facts.height}` : "",
      ].filter(Boolean).join(", ");
      setNote([
        `Uploaded "${file.name}"${measured ? ` (${measured})` : ""}. Then save the page.`,
        missing.length ? `The file carries no ${inWords(missing)}.` : "",
        facts.title ? "" : "The title is suggested from the file's name.",
      ].filter(Boolean).join(" "));
    } finally {
      setUploading(false);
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
            <button type="button" disabled={disabled || looking} onClick={() => void lookUp(youTubeId, true)}>Look up again</button>
            <span className="note"> Replaces all four fields below with what YouTube says, including anything you typed.</span>
          </>
        )}
        {looking && <span className="note" role="status"> Looking up the video…</span>}
        {note && <span className="note" role="status"> {note}</span>}
        {error && <span className="error" role="alert"> {error}</span>}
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
