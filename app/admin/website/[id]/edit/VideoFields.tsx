"use client";

/**
 * The Video module's fields (WC-361): a YouTube address or an .mp4 to upload,
 * then the title, creator, create date and description, all editable. The
 * lookup and the upload are run by the editor (useVideoJobs.ts), which keeps
 * what is running and what it said while this panel is closed.
 */
import { useId, useRef } from "react";
import {
  SITE_VIDEO_CREATOR_MAX, SITE_VIDEO_DESCRIPTION_MAX, SITE_VIDEO_TITLE_MAX,
  isYouTubeShortsAddress, siteVideoAddressTyped, siteVideoNeedsLookup, siteVideoSource,
  type SiteVideoSettings,
} from "../../../../../core/siteVideos.ts";
import { SITE_ADDRESS_MAX } from "../../../../../core/website.ts";
import type { VideoMessage } from "./useVideoJobs";

/** What the editor is doing for this module's video, and how to ask for more. */
export type VideoWork = {
  looking: boolean;
  uploading: boolean;
  messages: VideoMessage[];
  lookUp: (videoId: string, short: boolean, replaceAll: boolean) => void;
  upload: (file: File) => void;
};

export default function VideoFields({ settings, disabled, onChange, work, noDescription = false }: {
  settings: SiteVideoSettings;
  disabled: boolean;
  onChange: (next: SiteVideoSettings) => void;
  work: VideoWork;
  /** A video in a Video display table has none (WC-362). */
  noDescription?: boolean;
}) {
  const id = useId();
  const fileBox = useRef<HTMLInputElement>(null);
  const source = siteVideoSource(settings);
  const youTubeId = source?.kind === "youtube" ? source.id : null;
  const { looking, uploading, messages } = work;

  function typed(address: string) {
    onChange(siteVideoAddressTyped(settings, address));
    const wanted = siteVideoNeedsLookup(settings.address, address);
    if (wanted) work.lookUp(wanted.id, wanted.short, false);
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
            if (file) work.upload(file);
          }} />{" "}
        <span className="note">Or an .mp4 from your computer, at most 50 MB.</span>
        {source?.kind === "upload" && <span className="note"> This plays an uploaded file. Pasting a YouTube address replaces it.</span>}
        {youTubeId && (
          <>
            {" "}
            <button type="button" disabled={disabled || looking || uploading} onClick={() => work.lookUp(youTubeId, isYouTubeShortsAddress(settings.address), true)}>Look up again</button>
            <span className="note"> Replaces the fields below with what YouTube says, including anything you typed.</span>
          </>
        )}
        {looking && <span className="note" role="status"> Looking up the video…</span>}
        {messages.map((m) => <span key={m.text} className={m.bad ? "error" : "note"} role={m.bad ? "alert" : "status"}> {m.text}</span>)}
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
      {!noDescription && (
        <>
          <label htmlFor={`${id}-description`}>Description</label>
          <textarea id={`${id}-description`} rows={5} maxLength={SITE_VIDEO_DESCRIPTION_MAX} value={settings.description} disabled={disabled}
            onChange={(e) => onChange({ ...settings, description: e.target.value })} />
        </>
      )}
    </>
  );
}
