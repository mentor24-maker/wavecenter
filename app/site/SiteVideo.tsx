/**
 * The Video module as drawn (WC-361): the player at the cell's width, in the
 * video's own shape, then title, creator, date and description. A blank field
 * draws nothing. YouTube plays in its no-cookie frame, built from a checked
 * id; an upload plays in the browser's own player. Nothing plays by itself.
 * Every word goes into a text node, never HTML.
 */
import { siteVideoDay, siteVideoShape, siteVideoSource, youTubeEmbedUrl, type SiteVideoSettings } from "../../core/siteVideos.ts";

/** A day has no time, so it is written as the day it names, whatever the reader's clock. */
const DAY = new Intl.DateTimeFormat("en-US", { timeZone: "UTC", month: "short", day: "numeric", year: "numeric" });

export default function SiteVideo({ settings }: { settings: SiteVideoSettings }) {
  const source = siteVideoSource(settings);
  if (!source) return null;
  const shape = siteVideoShape(settings);
  // A tall video is narrowed, not cut short, so it is never taller than most of the screen.
  const style = { aspectRatio: `${shape.width} / ${shape.height}`, maxWidth: `calc(80vh * ${shape.width} / ${shape.height})` };
  const title = settings.title.trim();
  const creator = settings.creator.trim();
  const date = siteVideoDay(settings.date);
  const description = settings.description.trim();
  return (
    <figure className="site-video">
      {source.kind === "youtube" ? (
        <iframe className="site-video-player" style={style} src={youTubeEmbedUrl(source.id)} title={title || "YouTube video"} loading="lazy"
          allow="accelerometer; encrypted-media; gyroscope; picture-in-picture; web-share" referrerPolicy="strict-origin-when-cross-origin" allowFullScreen />
      ) : (
        <video className="site-video-player" style={style} src={source.url} controls preload="metadata" playsInline aria-label={title || "Video"} />
      )}
      {(title || creator || date || description) && (
        <figcaption>
          {title && <strong className="site-video-title">{title}</strong>}
          {(creator || date) && (
            <span className="site-video-by note">{[creator, date && DAY.format(new Date(`${date}T00:00:00Z`))].filter(Boolean).join(" · ")}</span>
          )}
          {description && <p className="site-video-description">{description}</p>}
        </figcaption>
      )}
    </figure>
  );
}
