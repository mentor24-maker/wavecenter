"use client";

/**
 * The Video display table as drawn (WC-362): each video in a 16:9 spot with its
 * title, creator and date under it. A YouTube spot shows the video's still
 * picture, built from the checked id, and loads the player only when clicked;
 * an upload plays in the browser's own player. Nothing plays by itself. Every
 * word goes into a text node, never HTML.
 */
import { useState, type CSSProperties } from "react";
import { siteVideoDay, siteVideoShape, siteVideoSource, youTubeEmbedUrl } from "../../core/siteVideos.ts";
import { siteVideoTablePhoneColumns, siteVideoTableShown, type SiteVideoTableSettings, type SiteVideoTableVideo } from "../../core/siteVideoTables.ts";

const DAY = new Intl.DateTimeFormat("en-US", { timeZone: "UTC", month: "short", day: "numeric", year: "numeric" });

const by = (video: SiteVideoTableVideo) => {
  const date = siteVideoDay(video.date);
  return [video.creator.trim(), date && DAY.format(new Date(`${date}T00:00:00Z`))].filter(Boolean).join(" · ");
};

export default function SiteVideoTable({ settings }: { settings: SiteVideoTableSettings }) {
  const videos = siteVideoTableShown(settings);
  if (videos.length === 0) return null;
  // Room a scrolling row keeps under its spot: two lines of title and one of creator and date, when any video has them.
  const words = (videos.some((v) => v.title.trim()) ? 2.9 : 0) + (videos.some(by) ? 1.5 : 0);
  const style = {
    "--wide-cols": settings.columns,
    "--phone-cols": siteVideoTablePhoneColumns(settings.columns),
    "--shown-rows": settings.rows,
    "--words": `${words}rem`,
  } as CSSProperties;
  const heading = settings.heading.trim();
  return (
    <div className="site-video-table">
      {heading && <h3 className="site-heading">{heading}</h3>}
      <ul className={settings.scrolling ? "site-video-grid scrolls" : "site-video-grid"} style={style}
        // A scrolling table takes the keyboard's focus, so the arrow keys reach its other rows.
        {...(settings.scrolling ? { tabIndex: 0, "aria-label": heading || "Videos" } : {})}>
        {videos.map((video) => {
          const source = siteVideoSource(video);
          const title = video.title.trim();
          const line = by(video);
          return (
            <li key={video.id}>
              <div className="site-video-spot">
                {source?.kind === "youtube"
                  ? <YouTubeSpot key={source.id} id={source.id} title={title} fill={fills(video)} />
                  : source && <video src={source.url} controls preload="metadata" playsInline aria-label={title || "Video"} />}
              </div>
              {title && <strong className="site-video-table-title" title={title}>{title}</strong>}
              {line && <span className="site-video-table-by note" title={line}>{line}</span>}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** Whether the video is as wide as its spot, so its still may fill it. */
function fills(video: SiteVideoTableVideo): boolean {
  const shape = siteVideoShape(video);
  return shape.width / shape.height >= 1.7;
}

/** The play button goes when the player arrives, so the player takes its focus. React ignores autoFocus on an iframe.
 *  Kept outside the component so it runs once, when the player is put on the page. */
const focusPlayer = (player: HTMLIFrameElement | null) => player?.focus();

function YouTubeSpot({ id, title, fill }: { id: string; title: string; fill: boolean }) {
  const [playing, setPlaying] = useState(false);
  if (playing) {
    return (
      <iframe src={`${youTubeEmbedUrl(id)}?autoplay=1`} title={title || "YouTube video"} ref={focusPlayer}
        allow="accelerometer; autoplay; encrypted-media; gyroscope; picture-in-picture; web-share" referrerPolicy="strict-origin-when-cross-origin" allowFullScreen />
    );
  }
  return (
    <button type="button" onClick={() => setPlaying(true)} aria-label={`Play ${title || "video"}`}>
      {/* YouTube's own still, from a checked id: plain <img>, not next/image, which would fetch it through the web server. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img className={fill ? "fill" : undefined} src={`https://i.ytimg.com/vi/${id}/hqdefault.jpg`} alt="" loading="lazy" />
      <span className="site-video-play" aria-hidden="true" />
    </button>
  );
}
