/**
 * Looks a YouTube video up for the Video module (WC-361): title and creator
 * from YouTube's public oEmbed address (no key), description and publish day
 * from the public watch page. Both addresses are built here from a checked
 * video id; nothing typed is ever fetched, and a redirect is not followed.
 *
 * Either request may fail or be refused at any time (the watch page is not a
 * promised format). Whatever cannot be read is simply missing from the answer,
 * and the panel names it for the manager to type.
 */
import { isYouTubeId, readYouTubeOEmbed, readYouTubeWatchPage } from "../../core/siteVideos.ts";

const TIME_LIMIT_MS = 10_000;
export const OEMBED_MAX_BYTES = 100_000;
export const WATCH_PAGE_MAX_BYTES = 5_000_000;

export type YouTubeFound = { title?: string; creator?: string; description?: string; date?: string; width?: number; height?: number };

/** The answer's text, or null when refused, unreachable, too slow or too big. */
async function read(url: string, max: number, fetchImpl: typeof fetch): Promise<string | null> {
  try {
    const res = await fetchImpl(url, {
      redirect: "error",
      headers: { "accept-language": "en-US,en" },
      cache: "no-store",
      signal: AbortSignal.timeout(TIME_LIMIT_MS),
    });
    if (!res.ok || !res.body) return null;
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let text = "";
    let total = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return text + decoder.decode();
      total += value.byteLength;
      if (total > max) {
        await reader.cancel();
        return null;
      }
      text += decoder.decode(value, { stream: true });
    }
  } catch {
    return null;
  }
}

export async function lookUpYouTube(id: string, fetchImpl: typeof fetch = fetch): Promise<YouTubeFound> {
  if (!isYouTubeId(id)) return {};
  const watch = `https://www.youtube.com/watch?v=${id}`;
  const [oembed, page] = await Promise.all([
    read(`https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(watch)}`, OEMBED_MAX_BYTES, fetchImpl),
    read(watch, WATCH_PAGE_MAX_BYTES, fetchImpl),
  ]);
  let answer: unknown = null;
  try {
    answer = oembed === null ? null : JSON.parse(oembed);
  } catch {
    answer = null;
  }
  return { ...readYouTubeOEmbed(answer), ...(page === null ? {} : readYouTubeWatchPage(page, id)) };
}
