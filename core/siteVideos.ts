/**
 * The Video module's rules (WC-361): one video in a cell, from a pasted
 * YouTube address or an uploaded .mp4, with a title, description, creator and
 * create date that WaveCenter fills in where it can and the manager can edit.
 *
 * Only an 11-character id read here ever reaches YouTube (the lookup and the
 * player build their own addresses from it), so nothing typed can make the
 * server or a visitor's browser open some other address. Every word is plain
 * text, never HTML.
 *
 * A lookup or upload fills blank fields and fields still holding what an
 * earlier one filled in (`filled`), never words the manager typed.
 *
 * The call to YouTube is the app's (app/lib/youtubeLookup.ts); reading what it
 * answers, and reading an .mp4's own tags, are here.
 */
import { safeHref } from './richText.ts';

export const SITE_VIDEOS_BUCKET = 'site-videos';
export const SITE_VIDEO_UPLOAD_TYPE = 'video/mp4';
/** The same value as the bucket's limit (supabase/migrations/*_site_videos.sql). */
export const SITE_VIDEO_UPLOAD_MAX_BYTES = 50 * 1024 * 1024;
export const SITE_VIDEO_TITLE_MAX = 200;
export const SITE_VIDEO_CREATOR_MAX = 200;
export const SITE_VIDEO_DESCRIPTION_MAX = 5000;
const ADDRESS_MAX = 2000;

export const SITE_VIDEO_FIELDS = ['title', 'creator', 'date', 'description'] as const;
export type SiteVideoField = (typeof SITE_VIDEO_FIELDS)[number];
/** The four fields; "" is nothing. `date` is a day, "YYYY-MM-DD". */
export type SiteVideoDetails = Record<SiteVideoField, string>;

export const SITE_VIDEO_FIELD_LABELS: Record<SiteVideoField, string> = {
  title: 'title', creator: 'creator', date: 'create date', description: 'description',
};

export interface SiteVideoSettings extends SiteVideoDetails {
  /** A YouTube address as pasted, or "". */
  address: string;
  /** An uploaded .mp4's https: address, or "". When set, it is what plays. */
  fileUrl: string;
  /** The video's shape, in any unit; 0 when not known. */
  width: number;
  height: number;
  /** What the last lookup or upload filled in, and which video it was about (a YouTube id or a file address). */
  filled: SiteVideoDetails & { from: string };
}

const NO_DETAILS: SiteVideoDetails = { title: '', creator: '', date: '', description: '' };

export function newSiteVideoSettings(): SiteVideoSettings {
  return { address: '', fileUrl: '', ...NO_DETAILS, width: 0, height: 0, filled: { from: '', ...NO_DETAILS } };
}

// ── Addresses ────────────────────────────────────────────────────────────

const YOUTUBE_ID = /^[A-Za-z0-9_-]{11}$/;

export function isYouTubeId(value: unknown): value is string {
  return typeof value === 'string' && YOUTUBE_ID.test(value);
}

/**
 * The video id in a YouTube address (watch?v=, youtu.be/, /shorts/, /live/,
 * /embed/, with or without extra parts), or null for anything else. The
 * scheme may be left off, as an address copied by hand often is.
 */
export function youTubeVideoId(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const typed = raw.trim();
  if (!typed || typed.length > ADDRESS_MAX || /\s/.test(typed)) return null;
  let url: URL;
  try {
    url = new URL(/^[a-z][a-z0-9+.-]*:/i.test(typed) ? typed : `https://${typed}`);
  } catch {
    return null;
  }
  if ((url.protocol !== 'https:' && url.protocol !== 'http:') || url.username || url.password || url.port) return null;
  const host = url.hostname.toLowerCase().replace(/^(www|m)\./, '');
  const parts = url.pathname.split('/').filter(Boolean);
  let id: string | null | undefined = null;
  if (host === 'youtu.be') id = parts.length === 1 ? parts[0] : null;
  else if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
    if (url.pathname === '/watch') id = url.searchParams.get('v');
    else if (parts.length === 2 && ['shorts', 'live', 'embed'].includes(parts[0])) id = parts[1];
  }
  return isYouTubeId(id) ? id : null;
}

/** Whether a YouTube address is the /shorts/ form. YouTube gives a Short its tall shape only when asked by that form. */
export function isYouTubeShortsAddress(address: string): boolean {
  return youTubeVideoId(address) !== null && /\/shorts\//.test(address);
}

/**
 * The video to look up when the address box changes from `before` to `after`,
 * or null. Judged against what the box holds, never a memory of past lookups,
 * so a paste after an undo or a clearing asks again, and typing on after the
 * id does not.
 */
export function siteVideoNeedsLookup(before: string, after: string): { id: string; short: boolean } | null {
  const id = youTubeVideoId(after);
  if (!id) return null;
  const short = isYouTubeShortsAddress(after);
  return id === youTubeVideoId(before) && short === isYouTubeShortsAddress(before) ? null : { id, short };
}

/** Where the player frame points, built from a checked id. */
export function youTubeEmbedUrl(id: string): string {
  return `https://www.youtube-nocookie.com/embed/${id}`;
}

/** An uploaded file's address as it may be saved: "" when blank, a well-formed https: one, else null. */
export function siteVideoFileUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const typed = raw.trim();
  if (typed === '') return '';
  const href = typed.length <= ADDRESS_MAX ? safeHref(typed) : null;
  return href && href.startsWith('https:') && href.length <= ADDRESS_MAX ? href : null;
}

export type SiteVideoSource = { kind: 'upload'; url: string } | { kind: 'youtube'; id: string };

/** What the module plays, or null when it has no video yet. */
export function siteVideoSource(s: Pick<SiteVideoSettings, 'address' | 'fileUrl'>): SiteVideoSource | null {
  const url = siteVideoFileUrl(s.fileUrl);
  if (url) return { kind: 'upload', url };
  const id = youTubeVideoId(s.address);
  return id ? { kind: 'youtube', id } : null;
}

/** The video's shape as "width / height" for CSS; 16:9 when not known (9:16 for a YouTube short). */
export function siteVideoShape(s: Pick<SiteVideoSettings, 'address' | 'width' | 'height'>): { width: number; height: number } {
  if (s.width > 0 && s.height > 0) return { width: s.width, height: s.height };
  return /\/shorts\//.test(s.address) ? { width: 9, height: 16 } : { width: 16, height: 9 };
}

// ── Settings: tidy-up and problems ───────────────────────────────────────

/** Cut to `max`, without the half of an emoji (or other pair) a cut can leave: the database refuses one. */
function cut(text: string, max: number): string {
  return text.slice(0, max).replace(/\p{Cs}/gu, '').trim();
}

// Control characters (a tag's stray NUL, say) are removed: the database refuses some, and none is a word.
function line(value: unknown, max: number): string {
  return typeof value === 'string' ? cut(value.replace(/[^\P{Cc}\s]/gu, '').replace(/\s+/g, ' ').trim(), max) : '';
}

function paragraphs(value: unknown, max: number): string {
  return typeof value === 'string' ? cut(value.replace(/\r\n?/g, '\n').replace(/[^\P{Cc}\n\t]/gu, '').trim(), max) : '';
}

/** "YYYY-MM-DD" when the text starts with a real day written that way, else "". */
export function siteVideoDay(value: unknown): string {
  const found = typeof value === 'string' ? /^(\d{4})-(\d{2})-(\d{2})(?!\d)/.exec(value.trim()) : null;
  if (!found) return '';
  const [day, y, m, d] = [found[0], Number(found[1]), Number(found[2]), Number(found[3])];
  const real = new Date(Date.UTC(y, m - 1, d));
  return y >= 1000 && real.getUTCMonth() === m - 1 && real.getUTCDate() === d ? day : '';
}

/** The four fields as they may be saved. */
export function siteVideoDetails(value: unknown): SiteVideoDetails {
  const v = value && typeof value === 'object' ? (value as Record<string, unknown>) : {};
  return {
    title: line(v.title, SITE_VIDEO_TITLE_MAX),
    creator: line(v.creator, SITE_VIDEO_CREATOR_MAX),
    date: siteVideoDay(v.date),
    description: paragraphs(v.description, SITE_VIDEO_DESCRIPTION_MAX),
  };
}

const size = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) && value > 0 && value <= 100000 ? Math.round(value) : 0);

export function siteVideoSettings(value: Record<string, unknown>): SiteVideoSettings {
  const filled = value.filled && typeof value.filled === 'object' ? (value.filled as Record<string, unknown>) : {};
  return {
    address: youTubeVideoId(value.address) ? String(value.address).trim() : '',
    fileUrl: siteVideoFileUrl(value.fileUrl) ?? '',
    ...siteVideoDetails(value),
    width: size(value.width),
    height: size(value.height),
    filled: { from: line(filled.from, ADDRESS_MAX), ...siteVideoDetails(filled) },
  };
}

/** What the tidy-up would otherwise silently clear, in words for a person, or null. */
export function siteVideoProblem(s: Record<string, unknown>): string | null {
  const address = typeof s.address === 'string' ? s.address.trim() : '';
  if (address && !youTubeVideoId(address)) {
    const shown = address.length > 60 ? `${address.slice(0, 57)}…` : address;
    return `"${shown}" is not a YouTube video address. Paste one like https://www.youtube.com/watch?v=… or https://youtu.be/….`;
  }
  if (s.fileUrl !== undefined && siteVideoFileUrl(s.fileUrl) === null) {
    return 'The uploaded video\'s address is not a secure https:// one, so it cannot be used.';
  }
  if (typeof s.date === 'string' && s.date.trim() !== '' && siteVideoDay(s.date) !== s.date.trim()) {
    return 'The create date is not a real day.';
  }
  return null;
}

// ── Filling the fields ───────────────────────────────────────────────────

export interface SiteVideoFound {
  /** Which video this is about: a YouTube id or an uploaded file's address. */
  from: string;
  found: Partial<SiteVideoDetails>;
  width?: number;
  height?: number;
  /** "Look up again": replace every field something was found for, typed or not. */
  replaceAll?: boolean;
  /** For an upload: what the address box held when it began. */
  addressAtStart?: string;
}

/**
 * The settings with what a lookup or upload found. A field is replaced when it
 * is blank or still holds what was filled in before; typed words stay. A part
 * not found is left alone when it is the same video, and an earlier video's
 * filled-in words are cleared when it is a different one.
 */
export function mergeSiteVideoFound(s: SiteVideoSettings, got: SiteVideoFound): SiteVideoSettings {
  const found = siteVideoDetails(got.found);
  const same = s.filled.from === got.from;
  const next = { ...s, filled: { ...s.filled, from: got.from } };
  for (const f of SITE_VIDEO_FIELDS) {
    const mayReplace = s[f] === '' || s[f] === s.filled[f];
    if (found[f] && (got.replaceAll || mayReplace)) next[f] = found[f];
    else if (mayReplace && !same) next[f] = '';
    next.filled[f] = found[f] || (same ? s.filled[f] : '');
  }
  const width = size(got.width);
  const height = size(got.height);
  if (width && height) Object.assign(next, { width, height });
  else if (!same) Object.assign(next, { width: 0, height: 0 });
  return next;
}

/** Whether the manager entered another YouTube video after an upload began, so the upload is no longer wanted. */
export function siteVideoUploadOvertaken(addressNow: string, addressAtStart: string): boolean {
  const now = youTubeVideoId(addressNow);
  return now !== null && now !== youTubeVideoId(addressAtStart);
}

/**
 * An upload that finished: the file plays, any YouTube address is put away, and
 * its details fill in. Nothing changes when a YouTube address was entered after
 * the upload began.
 */
export function siteVideoUploaded(s: SiteVideoSettings, got: SiteVideoFound): SiteVideoSettings {
  if (got.addressAtStart !== undefined && siteVideoUploadOvertaken(s.address, got.addressAtStart)) return s;
  return { ...mergeSiteVideoFound(s, got), address: '', fileUrl: got.from };
}

/**
 * The address box changed. A YouTube address with a video id puts an uploaded
 * file away; half-typed words do not, so the file is not lost while typing.
 */
export function siteVideoAddressTyped(s: SiteVideoSettings, address: string): SiteVideoSettings {
  return { ...s, address, fileUrl: youTubeVideoId(address) ? '' : s.fileUrl };
}

// ── Lookups and uploads still running ────────────────────────────────────

/**
 * One lookup or upload that has not come back yet. `n` names it, so its answer
 * can ask whether it is still wanted. A lookup also names the video asked about.
 */
export type SiteVideoJob = { n: number; moduleId: string; kind: 'lookup' | 'upload'; video?: string };

/** What the editor is still waiting for. A result not listed here is no longer wanted. */
export type SiteVideoJobs = { last: number; running: readonly SiteVideoJob[] };

export const NO_SITE_VIDEO_JOBS: SiteVideoJobs = { last: 0, running: [] };

/** A module's newest request of a kind takes over from any older one of that kind. */
export function startSiteVideoJob(jobs: SiteVideoJobs, job: Omit<SiteVideoJob, 'n'>): { jobs: SiteVideoJobs; n: number } {
  const n = jobs.last + 1;
  const others = jobs.running.filter((j) => j.moduleId !== job.moduleId || j.kind !== job.kind);
  return { jobs: { last: n, running: [...others, { ...job, n }] }, n };
}

export function siteVideoJobWanted(jobs: SiteVideoJobs, n: number): boolean {
  return jobs.running.some((j) => j.n === n);
}

export function endSiteVideoJob(jobs: SiteVideoJobs, n: number): SiteVideoJobs {
  return { ...jobs, running: jobs.running.filter((j) => j.n !== n) };
}

/** Undo: nothing still running may change the page. The count goes on, so an old `n` is never used again. */
export function dropSiteVideoJobs(jobs: SiteVideoJobs): SiteVideoJobs {
  return { ...jobs, running: [] };
}

// ── Uploading ────────────────────────────────────────────────────────────

/** Why a picked file cannot be uploaded as a video, in plain words, or null: an .mp4 of at most 50 MB. */
export function siteVideoUploadProblem(file: { name: unknown; type: unknown; sizeBytes: unknown }): string | null {
  const name = typeof file.name === 'string' ? file.name.trim() : '';
  if (!name) return 'A video needs a file name. Nothing was uploaded.';
  if (file.type !== SITE_VIDEO_UPLOAD_TYPE || !/\.mp4$/i.test(name)) {
    return `"${name}" is not an .mp4 video, the only kind of file that can be uploaded. Nothing was uploaded.`;
  }
  if (typeof file.sizeBytes !== 'number' || !Number.isInteger(file.sizeBytes) || file.sizeBytes <= 0) {
    return `"${name}" is empty or its size could not be read. Nothing was uploaded.`;
  }
  if (file.sizeBytes > SITE_VIDEO_UPLOAD_MAX_BYTES) {
    const mb = Math.ceil((file.sizeBytes / (1024 * 1024)) * 10) / 10;
    return `"${name}" is ${mb.toFixed(1)} MB, and a video can be at most 50 MB. Nothing was uploaded.`;
  }
  return null;
}

/** Where a new video is stored in the bucket: `<random id>/<file name>`, awkward characters replaced. */
export function siteVideoPath(randomId: string, name: string): string {
  const safe = name.trim().replace(/[^A-Za-z0-9._-]+/g, '_').slice(-120).replace(/^\.+/, '_') || 'video.mp4';
  return `${randomId}/${safe}`;
}

// ── Reading YouTube's answers ────────────────────────────────────────────

/** Title, creator and shape from YouTube's oEmbed answer; a part not there is left out. */
export function readYouTubeOEmbed(answer: unknown): { title?: string; creator?: string; width?: number; height?: number } {
  const a = answer && typeof answer === 'object' ? (answer as Record<string, unknown>) : {};
  const title = line(a.title, SITE_VIDEO_TITLE_MAX);
  const creator = line(a.author_name, SITE_VIDEO_CREATOR_MAX);
  const width = size(a.width);
  const height = size(a.height);
  return { ...(title ? { title } : {}), ...(creator ? { creator } : {}), ...(width && height ? { width, height } : {}) };
}

/**
 * Description and publish day from a video's public watch page. The page is
 * not a promised format: anything not found is left out, never guessed. The
 * description is read only from the part naming this video.
 */
export function readYouTubeWatchPage(html: string, id: string): { description?: string; date?: string } {
  const out: { description?: string; date?: string } = {};
  const at = html.indexOf(`"videoDetails":{"videoId":"${id}"`);
  if (at < 0) return out;
  const quoted = /"shortDescription":("(?:[^"\\]|\\.)*")/.exec(html.slice(at, at + 100_000));
  if (quoted) {
    try {
      const description = paragraphs(JSON.parse(quoted[1]), SITE_VIDEO_DESCRIPTION_MAX);
      if (description) out.description = description;
    } catch { /* not readable: left for the manager to type */ }
  }
  const date = siteVideoDay(/"publishDate":"([^"]+)"/.exec(html)?.[1] ?? /itemprop="datePublished" content="([^"]+)"/.exec(html)?.[1]);
  if (date) out.date = date;
  return out;
}

// ── Reading an .mp4's own tags ───────────────────────────────────────────

export interface Mp4Facts {
  title?: string;
  creator?: string;
  description?: string;
  date?: string;
  seconds?: number;
  width?: number;
  height?: number;
}

/** Reads `length` bytes from `offset`; fewer when the file ends first. */
export type Mp4Reader = (offset: number, length: number) => Promise<Uint8Array>;

const MOOV_MAX = 16 * 1024 * 1024;
/** Seconds from 1904-01-01, where an .mp4 counts from, to 1970-01-01. */
const MP4_EPOCH = 2_082_844_800;

interface Box { type: string; start: number; end: number }

const u16 = (b: Uint8Array, at: number) => (b[at] << 8) | b[at + 1];
const u32 = (b: Uint8Array, at: number) => u16(b, at) * 65536 + u16(b, at + 2);
/** One character a byte, so "©nam" reads as written. */
const fourCc = (b: Uint8Array, at: number) => String.fromCharCode(...b.subarray(at, at + 4));

function boxes(b: Uint8Array, from: number, to: number): Box[] {
  const out: Box[] = [];
  let at = from;
  while (at + 8 <= to) {
    let length = u32(b, at);
    let head = 8;
    if (length === 1 && at + 16 <= to) { length = u32(b, at + 8) * 2 ** 32 + u32(b, at + 12); head = 16; }
    else if (length === 0) length = to - at;
    if (length < head || at + length > to) break;
    out.push({ type: fourCc(b, at + 4), start: at + head, end: at + length });
    at += length;
  }
  return out;
}

/** The `moov` box's contents, found by hopping over the top-level boxes (it is often at the end). */
async function moov(read: Mp4Reader, fileSize: number): Promise<Uint8Array | null> {
  let at = 0;
  for (let n = 0; at + 8 <= fileSize && n < 1000; n += 1) {
    const h = await read(at, 16);
    if (h.length < 8) return null;
    let length = u32(h, 0);
    let head = 8;
    if (length === 1 && h.length >= 16) { length = u32(h, 8) * 2 ** 32 + u32(h, 12); head = 16; }
    else if (length === 0) length = fileSize - at;
    if (length < head) return null;
    if (fourCc(h, 4) === 'moov') return length - head <= MOOV_MAX ? read(at + head, length - head) : null;
    at += length;
  }
  return null;
}

const utf8 = (b: Uint8Array) => new TextDecoder('utf-8').decode(b).replace(/\0+$/, '').trim();

/** A tag's words: iTunes keeps them in a `data` box; QuickTime as a length, a language and the words. */
function tagText(b: Uint8Array, tag: Box): string {
  const data = boxes(b, tag.start, tag.end).find((x) => x.type === 'data');
  if (data) return data.end - data.start > 8 && u32(b, data.start) === 1 ? utf8(b.subarray(data.start + 8, data.end)) : '';
  if (tag.end - tag.start < 4) return '';
  const length = u16(b, tag.start);
  return tag.start + 4 + length <= tag.end ? utf8(b.subarray(tag.start + 4, tag.start + 4 + length)) : '';
}

/** The day, in Mountain time, of an .mp4's creation time; "" for none (0) or nonsense. */
function mp4Day(since1904: number): string {
  const ms = (since1904 - MP4_EPOCH) * 1000;
  if (!since1904 || ms <= 0 || ms > 4_102_444_800_000) return '';
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Denver', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(ms));
}

/**
 * What an .mp4 says about itself: its title, creator, description and
 * creation day tags, its length and its picture size. Anything it does not
 * carry is left out; a damaged or unreadable file gives {}. Never throws.
 */
export async function readMp4Facts(read: Mp4Reader, fileSize: number): Promise<Mp4Facts> {
  const facts: Mp4Facts = {};
  try {
    const b = await moov(read, fileSize);
    if (!b) return facts;
    const tags: Record<string, string> = {};
    let madeAt = '';
    const top = boxes(b, 0, b.length);
    for (const box of top) {
      if (box.type === 'mvhd' && box.end - box.start >= 32) {
        const long = b[box.start] === 1;
        const at = box.start + 4;
        const created = long ? u32(b, at) * 2 ** 32 + u32(b, at + 4) : u32(b, at);
        const scale = u32(b, at + (long ? 16 : 8));
        const length = long ? u32(b, at + 20) * 2 ** 32 + u32(b, at + 24) : u32(b, at + 12);
        madeAt = mp4Day(created);
        if (scale > 0 && length > 0) facts.seconds = Math.round(length / scale);
      }
      if (box.type === 'trak' && !facts.width) {
        const head = boxes(b, box.start, box.end).find((x) => x.type === 'tkhd');
        if (!head || head.end - head.start < 84) continue;
        // Width and height are the last 8 bytes (16.16), the 36-byte turning matrix just before them.
        const width = u16(b, head.end - 8);
        const height = u16(b, head.end - 4);
        const turned = u32(b, head.end - 44) === 0 && u32(b, head.end - 28) === 0;
        if (width && height) Object.assign(facts, turned ? { width: height, height: width } : { width, height });
      }
      if (box.type === 'udta') {
        for (const item of boxes(b, box.start, box.end)) {
          if (item.type !== 'meta') { tags[item.type] ||= tagText(b, item); continue; }
          // `meta` usually carries 4 bytes of version and flags before its boxes; QuickTime's does not.
          const skip = item.end - item.start >= 4 && u32(b, item.start) === 0 ? 4 : 0;
          const list = boxes(b, item.start + skip, item.end).find((x) => x.type === 'ilst');
          for (const tag of list ? boxes(b, list.start, list.end) : []) tags[tag.type] = tagText(b, tag) || tags[tag.type] || '';
        }
      }
    }
    const first = (...names: string[]) => names.map((n) => tags[n]).find(Boolean) ?? '';
    const title = line(first('©nam'), SITE_VIDEO_TITLE_MAX);
    const creator = line(first('©ART', 'aART', '©aut', '©dir'), SITE_VIDEO_CREATOR_MAX);
    const description = paragraphs(first('ldes', 'desc', '©des', '©cmt'), SITE_VIDEO_DESCRIPTION_MAX);
    // A date tag that is not a whole day ("2019") outranks a file made in another year: then the date is left blank.
    const tagged = first('©day');
    const date = siteVideoDay(tagged) || (madeAt.startsWith(tagged.slice(0, 4)) ? madeAt : '');
    Object.assign(facts, title && { title }, creator && { creator }, description && { description }, date && { date });
  } catch {
    return facts;
  }
  return facts;
}

/** "1:05" or "1:02:03". */
export function siteVideoLength(seconds: number): string {
  const s = Math.max(Math.round(seconds), 0);
  const two = (n: number) => String(n).padStart(2, '0');
  const [h, m] = [Math.floor(s / 3600), Math.floor(s / 60) % 60];
  return h ? `${h}:${two(m)}:${two(s % 60)}` : `${m}:${two(s % 60)}`;
}

/** The suggested title for a file with no title tag: its name without ".mp4". */
export function siteVideoFileTitle(name: string): string {
  return line(name.replace(/\.mp4$/i, ''), SITE_VIDEO_TITLE_MAX);
}
