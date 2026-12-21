/**
 * The Video display table module's rules (WC-362): many videos in one cell, in
 * a grid of 1 to 6 columns and 1 to 6 rows, or a scrolling one with no row
 * limit of its own. Each video is a Video module's video without a
 * description (core/siteVideos.ts holds the address, lookup and upload rules).
 *
 * Making the table smaller never removes a video: the ones that do not fit are
 * kept and simply not shown.
 */
import {
  newSiteVideoSettings, siteVideoProblem, siteVideoSettings, siteVideoSource,
  type SiteVideoSettings,
} from './siteVideos.ts';

export const SITE_VIDEO_TABLE_SIZE_MAX = 6;
export const SITE_VIDEO_TABLE_COLUMNS = 3;
export const SITE_VIDEO_TABLE_ROWS = 2;
/** A phone shows at most this many columns. */
export const SITE_VIDEO_TABLE_PHONE_COLUMNS = 2;
const HEADING_MAX = 200;
const VIDEO_ID = /^[A-Za-z0-9_-]{1,64}$/;

export type SiteVideoTableVideo = SiteVideoSettings & { id: string };

export interface SiteVideoTableSettings {
  /** May be "". */
  heading: string;
  columns: number;
  /** For a fixed table, its rows; for a scrolling one, the rows seen at once. */
  rows: number;
  scrolling: boolean;
  videos: SiteVideoTableVideo[];
}

export function newSiteVideoTableSettings(): SiteVideoTableSettings {
  return { heading: '', columns: SITE_VIDEO_TABLE_COLUMNS, rows: SITE_VIDEO_TABLE_ROWS, scrolling: false, videos: [] };
}

/** A video with no description: up to 5,000 characters in each small spot would crowd the grid. */
export function withoutDescription<T extends SiteVideoSettings>(video: T): T {
  return { ...video, description: '', filled: { ...video.filled, description: '' } };
}

export function newSiteVideoTableVideo(videos: readonly { id: string }[] = []): SiteVideoTableVideo {
  const taken = new Set(videos.map((v) => v.id));
  let id: string;
  do id = `video-${globalThis.crypto.randomUUID().slice(0, 8)}`; while (taken.has(id));
  return { id, ...newSiteVideoSettings() };
}

/** A column or row count: a whole number from 1 to 6, a number outside it brought inside, anything else `plain`. */
function count(value: unknown, plain: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? Math.min(Math.max(Math.round(value), 1), SITE_VIDEO_TABLE_SIZE_MAX) : plain;
}

const isEntry = (v: unknown): v is Record<string, unknown> => Boolean(v) && typeof v === 'object' && !Array.isArray(v);

/** Whatever is stored, as well-formed settings: never throws. */
export function siteVideoTableSettings(value: Record<string, unknown>): SiteVideoTableSettings {
  const entries = Array.isArray(value.videos) ? value.videos.filter(isEntry) : [];
  const taken = new Set<string>();
  const kept = entries.map((v) => (typeof v.id === 'string' && VIDEO_ID.test(v.id) && !taken.has(v.id) ? (taken.add(v.id), v.id) : null));
  let n = 0;
  const videos = entries.map((v, i) => {
    let id = kept[i];
    if (id === null) {
      do id = `video-${++n}`; while (taken.has(id));
      taken.add(id);
    }
    return { id, ...withoutDescription(siteVideoSettings(v)) };
  });
  return {
    heading: typeof value.heading === 'string' ? value.heading.trim().slice(0, HEADING_MAX).replace(/\p{Cs}/gu, '') : '',
    columns: count(value.columns, SITE_VIDEO_TABLE_COLUMNS),
    rows: count(value.rows, SITE_VIDEO_TABLE_ROWS),
    scrolling: value.scrolling === true,
    videos,
  };
}

/** What the tidy-up would otherwise silently change, in words for a person, or null. */
export function siteVideoTableProblem(s: Record<string, unknown>): string | null {
  for (const [field, words] of [['columns', 'Columns'], ['rows', 'Rows']] as const) {
    const v = s[field];
    if (v !== undefined && !(typeof v === 'number' && Number.isInteger(v) && v >= 1 && v <= SITE_VIDEO_TABLE_SIZE_MAX)) {
      return `${words} must be a whole number from 1 to ${SITE_VIDEO_TABLE_SIZE_MAX}.`;
    }
  }
  if (s.videos === undefined) return null;
  if (!Array.isArray(s.videos)) return 'The table\'s videos must be a list.';
  for (const [i, video] of s.videos.entries()) {
    if (!isEntry(video)) return `Video ${i + 1} was not readable.`;
    const problem = siteVideoProblem(video);
    if (problem) return `Video ${i + 1}: ${problem}`;
  }
  return null;
}

/** The videos a table draws, in order: those with something to play, cut to columns × rows unless it scrolls. */
export function siteVideoTableShown(s: SiteVideoTableSettings): SiteVideoTableVideo[] {
  const playable = s.videos.filter((v) => siteVideoSource(v) !== null);
  return s.scrolling ? playable : playable.slice(0, s.columns * s.rows);
}

/** How many videos with something to play do not fit, and so are not shown. */
export function siteVideoTableHidden(s: SiteVideoTableSettings): number {
  return s.videos.filter((v) => siteVideoSource(v) !== null).length - siteVideoTableShown(s).length;
}

export function siteVideoTablePhoneColumns(columns: number): number {
  return Math.min(columns, SITE_VIDEO_TABLE_PHONE_COLUMNS);
}

/** The list with video `id` moved one place up (-1) or down (1); unchanged at either end. */
export function moveSiteVideo(videos: readonly SiteVideoTableVideo[], id: string, by: -1 | 1): SiteVideoTableVideo[] {
  const from = videos.findIndex((v) => v.id === id);
  const to = from + by;
  const next = [...videos];
  if (from < 0 || to < 0 || to >= videos.length) return next;
  [next[from], next[to]] = [next[to], next[from]];
  return next;
}

export function removeSiteVideo(videos: readonly SiteVideoTableVideo[], id: string): SiteVideoTableVideo[] {
  return videos.filter((v) => v.id !== id);
}
