"use client";

/**
 * The Video display table's fields (WC-362): heading, columns, rows, scrolling,
 * and the list of videos. One video's own fields are open at a time; each is
 * the Video module's fields without a description.
 */
import { useId, useState } from "react";
import { SITE_HEADING_MAX } from "../../../../../core/website.ts";
import {
  SITE_VIDEO_TABLE_SIZE_MAX, moveSiteVideo, newSiteVideoTableVideo, removeSiteVideo, siteVideoTableHidden,
  type SiteVideoTableSettings,
} from "../../../../../core/siteVideoTables.ts";
import VideoFields, { type VideoWork } from "./VideoFields";

const SIZES = Array.from({ length: SITE_VIDEO_TABLE_SIZE_MAX }, (_, i) => i + 1);

export default function VideoTableFields({ settings, disabled, onChange, videoWork }: {
  settings: SiteVideoTableSettings;
  disabled: boolean;
  onChange: (next: SiteVideoTableSettings) => void;
  videoWork: (videoId: string) => VideoWork;
}) {
  const id = useId();
  const [openId, setOpenId] = useState<string | null>(null);
  const { videos } = settings;
  const set = (change: Partial<SiteVideoTableSettings>) => onChange({ ...settings, ...change });
  const hidden = siteVideoTableHidden(settings);

  function add() {
    const video = newSiteVideoTableVideo(videos);
    set({ videos: [...videos, video] });
    setOpenId(video.id);
  }

  return (
    <>
      <label htmlFor={`${id}-heading`}>Heading</label>
      <input id={`${id}-heading`} type="text" maxLength={SITE_HEADING_MAX} value={settings.heading} disabled={disabled}
        placeholder="No heading" onChange={(e) => set({ heading: e.target.value })} />
      <label htmlFor={`${id}-columns`}>Columns</label>
      <select id={`${id}-columns`} value={settings.columns} disabled={disabled} onChange={(e) => set({ columns: Number(e.target.value) })}>
        {SIZES.map((n) => <option key={n} value={n}>{n}</option>)}
      </select>
      <label htmlFor={`${id}-rows`}>{settings.scrolling ? "Rows shown at once" : "Rows"}</label>
      <select id={`${id}-rows`} value={settings.rows} disabled={disabled} onChange={(e) => set({ rows: Number(e.target.value) })}>
        {SIZES.map((n) => <option key={n} value={n}>{n}</option>)}
      </select>
      <label htmlFor={`${id}-scrolling`}>Scrolling</label>
      <span>
        <input id={`${id}-scrolling`} type="checkbox" checked={settings.scrolling} disabled={disabled}
          onChange={(e) => set({ scrolling: e.target.checked })} />{" "}
        <span className="note">No limit on rows: the rest are reached by scrolling inside the table.</span>
      </span>
      <span className="picture-upload">
        {hidden > 0 && (
          <span className="note" role="status">
            {hidden === 1 ? "1 video does not fit and is" : `${hidden} videos do not fit and are`} not shown. Nothing is deleted: a bigger table or Scrolling shows {hidden === 1 ? "it" : "them"}.
          </span>
        )}
        {videos.length === 0 && <span className="note">No videos yet. An empty table draws nothing on the page.</span>}
        <ol className="video-table-list">
          {videos.map((video, i) => {
            const work = videoWork(video.id);
            const name = video.title.trim() || video.address.trim() || (video.fileUrl ? "Uploaded video" : "No video yet");
            const open = openId === video.id;
            return (
              <li key={video.id}>
                <div className="video-table-row">
                  <span>{i + 1}. {name}{work.uploading ? " (uploading…)" : work.looking ? " (looking up…)" : ""}</span>
                  <button type="button" aria-expanded={open} onClick={() => setOpenId(open ? null : video.id)}>{open ? "Close" : "Edit"}</button>
                  <button type="button" disabled={disabled || i === 0} aria-label={`Move video ${i + 1} up`} onClick={() => set({ videos: moveSiteVideo(videos, video.id, -1) })}>↑</button>
                  <button type="button" disabled={disabled || i === videos.length - 1} aria-label={`Move video ${i + 1} down`} onClick={() => set({ videos: moveSiteVideo(videos, video.id, 1) })}>↓</button>
                  <button type="button" disabled={disabled} aria-label={`Remove video ${i + 1}`} onClick={() => set({ videos: removeSiteVideo(videos, video.id) })}>Remove</button>
                </div>
                {open ? (
                  <div className="section-fields module-fields">
                    <VideoFields settings={video} disabled={disabled} work={work} noDescription
                      onChange={(next) => set({ videos: videos.map((v) => (v.id === video.id ? { ...next, id: v.id } : v)) })} />
                  </div>
                ) : (
                  work.messages.filter((m) => m.bad).map((m) => <span key={m.text} className="error" role="alert">{m.text}</span>)
                )}
              </li>
            );
          })}
        </ol>
        <button type="button" disabled={disabled} onClick={add}>Add video</button>
      </span>
    </>
  );
}
