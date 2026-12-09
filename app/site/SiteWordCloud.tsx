/**
 * Draws a Word cloud module (WC-348), the same in the editor, the device
 * preview and on the public page. Everything about the drawing is decided by
 * core/siteWordClouds.ts. Sizes are in cqw, a share of the cloud's own width,
 * so every screen breaks the lines in the same places. The words go into text
 * nodes, never HTML.
 */
import { SITE_WORD_CLOUD_WIDTH, siteWordCloudFontUrl, siteWordCloudLayout, type SiteWordCloudSettings } from "../../core/siteWordClouds.ts";

const SPACING = { tight: "0.05em 0.1em", normal: "0.1em 0.22em", loose: "0.3em 0.45em" } as const;

export default function SiteWordCloud({ settings }: { settings: SiteWordCloudSettings }) {
  return (
    <>
      {/* No `precedence`: with it React holds the screen update until the font file arrives, and a setting changed meanwhile in the editor undoes the font choice. */}
      <link rel="stylesheet" href={siteWordCloudFontUrl(settings.font, settings.fontWeight)} />
      <div className="site-word-cloud">
        <ul aria-label="Word cloud" style={{ fontFamily: `"${settings.font}", sans-serif`, fontWeight: settings.fontWeight }}>
          {siteWordCloudLayout(settings).map((w) => (
            <li key={w.id} className={w.upright ? "upright" : undefined}
              style={{ fontSize: `${(w.size * 100) / SITE_WORD_CLOUD_WIDTH}cqw`, color: w.color, margin: SPACING[settings.spacing] }}>
              {w.text}
            </li>
          ))}
        </ul>
      </div>
    </>
  );
}
