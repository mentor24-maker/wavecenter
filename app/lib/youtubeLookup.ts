/**
 * Looks a YouTube video up for the Video module (WC-361): title and creator
 * from YouTube's public oEmbed address (no key), description and publish day
 * from the public watch page. Both addresses are built here from a checked
 * video id; nothing typed is ever fetched, and a redirect is not followed.
 *
 * Either request may fail or be refused at any time (the watch page is not a
 * promised format). Whatever cannot be read is simply missing from the answer,
 * and the panel names it for the manager to type. When oEmbed says there is no
 * such video to show (400, 401, 403, 404), the answer says `unavailable`.
 */
import { isYouTubeId, readYouTubeOEmbed, readYouTubeWatchPage } from "../../core/siteVideos.ts";

const TIME_LIMIT_MS = 10_000;
export const OEMBED_MAX_BYTES = 100_000;
export const WATCH_PAGE_MAX_BYTES = 5_000_000;

export type YouTubeFound = {
  title?: string; creator?: string; description?: string; date?: string; width?: number; height?: number;
  /** YouTube refused the video itself: it may be missing, private or not allowed on other sites. */
  unavailable?: true;
};

/** oEmbed's answers that are about the video, not about us asking too often or YouTube being down. */
const UNAVAILABLE = [400, 401, 403, 404];

/** The answer's text, or null when refused, unreachable, too slow or too big; `status` when refused. */
async function read(url: string, max: number, fetchImpl: typeof fetch): Promise<{ text: string | null; status?: number }> {
  try {
    const res = await fetchImpl(url, {
      redirect: "error",
      headers: { "accept-language": "en-US,en" },
      cache: "no-store",
      signal: AbortSignal.timeout(TIME_LIMIT_MS),
    });
    if (!res.ok || !res.body) return { text: null, status: res.status };
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let text = "";
    let total = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return { text: text + decoder.decode() };
      total += value.byteLength;
      if (total > max) {
        await reader.cancel();
        return { text: null };
      }
      text += decoder.decode(value, { stream: true });
    }
  } catch {
    return { text: null };
  }
}

/** `short`: the manager pasted the /shorts/ form, which is how oEmbed is then asked, to get the tall shape. */
export async function lookUpYouTube(id: string, fetchImpl: typeof fetch = fetch, short = false): Promise<YouTubeFound> {
  if (!isYouTubeId(id)) return {};
  const watch = `https://www.youtube.com/watch?v=${id}`;
  const asked = short ? `https://www.youtube.com/shorts/${id}` : watch;
  const [oembed, page] = await Promise.all([
    read(`https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(asked)}`, OEMBED_MAX_BYTES, fetchImpl),
    read(watch, WATCH_PAGE_MAX_BYTES, fetchImpl),
  ]);
  let answer: unknown = null;
  try {
    answer = oembed.text === null ? null : JSON.parse(oembed.text);
  } catch {
    answer = null;
  }
  return {
    ...readYouTubeOEmbed(answer),
    ...(page.text === null ? {} : readYouTubeWatchPage(page.text, id)),
    ...(UNAVAILABLE.includes(oembed.status ?? 0) ? { unavailable: true as const } : {}),
  };
}
