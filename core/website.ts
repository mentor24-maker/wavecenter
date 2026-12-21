/**
 * The website manager: WaveCenter's own page builder, reached from the Admin
 * page (Dane, 2026-11-22, WC-206: "WaveCenter needs it's own page builder
 * along the lines of Starcaster and Normie. Cannibalize both of those
 * repositories to develop a new and improved version for WaveCenter. Link to
 * it from the Admin page for now."). He chose "A" on the ticket: start from
 * Normie's leaner builder and bring in StarCaster's best parts one ticket at a
 * time. The plan is docs/WEBSITE_MANAGER.md.
 *
 * This first slice holds a page's record and who may make one; WC-207 adds
 * changing a page's name and address, publishing it or taking it back to a
 * draft, and deleting it, all under the same permission; WC-208 adds its
 * sections and their layouts (below). A page has a name, an address (its
 * slug: lower-case letters, digits and single hyphens) and its sections. A new page is a draft:
 * nobody outside the website managers sees it until it is published, which is
 * a later ticket.
 *
 * Who may manage the website is the role's `site.edit` permission
 * (core/members.ts), granted to admins at the start. The database's
 * row-level security repeats it (supabase/migrations/20261124120000_site_pages.sql),
 * so a client that went around core still cannot write a page.
 */
import { STARTING_ROLE_PERMISSIONS, mayDo, roleOf, type MemberRoleStore, type RoleKey } from './members.ts';
import { safeHref } from './richText.ts';
import { newSiteQuizSettings, openSiteQuizKeys, sealSiteQuizKeys, siteQuizProblem, siteQuizSettings, type SiteQuizKeyStore, type SiteQuizSettings } from './siteQuizzes.ts';
import { newSiteWordCloudSettings, siteWordCloudProblem, siteWordCloudSettings, type SiteWordCloudSettings, type SiteWordCloudWord } from './siteWordClouds.ts';
import {
  mergeSiteVideoFound, newSiteVideoSettings, siteVideoPath, siteVideoProblem, siteVideoSettings, siteVideoSource, siteVideoUploaded,
  siteVideoUploadProblem, type SiteVideoFound, type SiteVideoSettings,
} from './siteVideos.ts';
import {
  newSiteVideoTableSettings, siteVideoTableProblem, siteVideoTableSettings, siteVideoTableShown, withoutDescription, type SiteVideoTableSettings,
} from './siteVideoTables.ts';
import { CoreError, requireTool } from './tool.ts';

/** The most a page's name and its address may hold. The migration checks the same. */
export const SITE_PAGE_NAME_MAX = 80;
export const SITE_PAGE_SLUG_MAX = 80;

/** A well-formed address: lower-case letters and digits in runs joined by single hyphens. The migration checks the same pattern. */
export const SITE_PAGE_SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** One page of the website, in core's own names. */
export interface SitePage {
  id: string;
  name: string;
  slug: string;
  isPublished: boolean;
  /** True on the one page a signed-in member sees at `/` (WC-301). Only a published page can be. */
  isHome: boolean;
  /** Null once the member who made it has left. */
  createdBy: string | null;
  /** The tool that made it. */
  tool: string;
  createdAt: string;
  updatedAt: string;
  /** The page's sections, top to bottom (WC-208), always well formed: read through `normalizeSiteSections`. */
  sections: SiteSection[];
}

/** What a change to a page may hold; what is not given stays as it is. */
export interface SitePagePatch {
  name?: string;
  slug?: string;
  isPublished?: boolean;
  /** The whole list of sections, replacing the saved one (WC-208). */
  sections?: SiteSection[];
}

/** What core needs from storage for the website's pages. */
export interface SitePageStore {
  /** Every page the caller may see. */
  list(): Promise<SitePage[]>;
  /** Save a new draft page. Returns what is now saved, or null if nothing was. */
  insert(row: { name: string; slug: string; tool: string }): Promise<SitePage | null>;
  /** Change a page's name, address, published state or sections, on behalf of `tool`. Returns what is now saved, or null if no page changed. */
  update(id: string, patch: SitePagePatch, tool: string): Promise<SitePage | null>;
  /** Delete a page. True only when a page was removed. */
  remove(id: string): Promise<boolean>;
  /**
   * Make page `id` the home page, clearing any other, in one step (WC-301);
   * null clears the home page. True only when the change was saved.
   */
  setHome(id: string | null): Promise<boolean>;
}

/** What making a page needs: the pages, the actor's role, and the grants the database holds (the starting ones if not given). */
export interface SitePageDeps {
  pages: SitePageStore;
  /** Where quiz answer keys go (WC-337). Needed only to save sections holding a quiz. */
  quizKeys?: SiteQuizKeyStore;
  roles: MemberRoleStore;
  grants?: Readonly<Record<string, readonly string[]>>;
}

/** May this role manage the website's pages? */
export function mayManageWebsite(
  role: RoleKey | null | undefined,
  grants: Readonly<Record<string, readonly string[]>> = STARTING_ROLE_PERMISSIONS,
): boolean {
  return mayDo(role, 'site.edit', grants);
}

/** The address a name suggests: lower case, every run of anything but a-z and 0-9 one hyphen, none at the ends; "page" if nothing is left. */
export function sitePageSlug(name: string): string {
  const slug = (name ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, SITE_PAGE_SLUG_MAX)
    .replace(/-+$/, '');
  return slug || 'page';
}

export function isSitePageSlug(value: unknown): value is string {
  return typeof value === 'string' && value.length <= SITE_PAGE_SLUG_MAX && SITE_PAGE_SLUG_PATTERN.test(value);
}

/** Pages A to Z by name, ignoring capitals; a tie by address. */
export function sortSitePages(pages: readonly SitePage[]): SitePage[] {
  return [...pages].sort((x, y) => x.name.localeCompare(y.name, 'en', { sensitivity: 'base' }) || x.slug.localeCompare(y.slug));
}

async function requireManager(deps: SitePageDeps, actorId: string, doing: string): Promise<void> {
  if (!mayManageWebsite(await roleOf(deps.roles, actorId), deps.grants)) {
    throw new CoreError(`Your role may not manage the website. Only a role with the Manage website permission can ${doing}.`);
  }
}

/** A page's name, tidied: trimmed, every run of white space one space. Throws when blank or too long. */
function cleanName(raw: string | undefined): string {
  const name = (raw ?? '').trim().replace(/\s+/g, ' ');
  if (!name) throw new CoreError('A page needs a name. Nothing was saved.');
  if (name.length > SITE_PAGE_NAME_MAX) throw new CoreError(`A page's name can be at most ${SITE_PAGE_NAME_MAX} characters.`);
  return name;
}

/** A typed address, trimmed and lower-cased with any leading slash dropped; blank gives `fallback`. Throws when badly formed. */
function cleanSlug(raw: string | undefined, fallback: string): string {
  const typed = (raw ?? '').trim().toLowerCase().replace(/^\/+/, '');
  const slug = typed || fallback;
  if (!isSitePageSlug(slug)) {
    throw new CoreError(
      `"${typed}" cannot be a page's address. Use lower-case letters and digits, with single hyphens between words (for example "about-us"), at most ${SITE_PAGE_SLUG_MAX} characters.`,
    );
  }
  return slug;
}

function refuseTakenSlug(pages: readonly SitePage[], slug: string, selfId?: string): void {
  const twin = pages.find((p) => p.slug === slug && p.id !== selfId);
  if (twin) throw new CoreError(`The address "${slug}" is already used by the page "${twin.name}". Pick another address.`);
}

/**
 * `actorId` makes a new draft page, on behalf of `tool`. The address is
 * trimmed and lower-cased; left blank, it is made from the name. Throws a
 * CoreError, in words for a person, when the role may not, the name or
 * address is not allowed, the address is taken, or the save did not stick.
 * The database credits "Made a page" to the maker, naming `tool` (WC-213).
 */
export async function addSitePage(
  deps: SitePageDeps,
  change: { actorId: string; name: string; slug?: string },
  tool: string,
): Promise<SitePage> {
  const named = requireTool(tool);
  await requireManager(deps, change.actorId, 'make pages');
  const name = cleanName(change.name);
  const slug = cleanSlug(change.slug, sitePageSlug(name));
  refuseTakenSlug(await deps.pages.list(), slug);
  const saved = await deps.pages.insert({ name, slug, tool: named });
  if (!saved || saved.slug !== slug || saved.name !== name) {
    throw new CoreError('The page did not save. Nothing was made; try again.');
  }
  return saved;
}

/**
 * `actorId` changes page `id` (WC-207): any of its name, its address, and
 * whether it is published. What is not given stays as it is; a blank address
 * keeps the page's own. The same rules as making a page apply, and the
 * address may not be one another page uses. Returns the page as now saved,
 * read back; throws a CoreError in plain words when the role may not, the
 * page is gone, a value is not allowed, or the save did not stick (rule 6).
 * `tool` is checked like every write's, though the page keeps the tool that
 * made it; publishing a draft earns "Published a page" naming `tool` (WC-213).
 */
export async function changeSitePage(
  deps: SitePageDeps,
  change: { actorId: string; id: string; name?: string; slug?: string; isPublished?: boolean },
  tool: string,
): Promise<SitePage> {
  const named = requireTool(tool);
  await requireManager(deps, change.actorId, 'change pages');
  const pages = await deps.pages.list();
  const page = pages.find((p) => p.id === change.id);
  if (!page) throw new CoreError('This page was not found. It may have been deleted. Nothing was saved.');
  const patch: { name?: string; slug?: string; isPublished?: boolean } = {};
  if (change.name !== undefined) patch.name = cleanName(change.name);
  if (change.slug !== undefined) {
    patch.slug = cleanSlug(change.slug, page.slug);
    refuseTakenSlug(pages, patch.slug, page.id);
  }
  if (change.isPublished !== undefined) {
    if (typeof change.isPublished !== 'boolean') throw new CoreError('A page is either published or a draft. Nothing was saved.');
    // A draft is never the home page (WC-301); the database refuses it too.
    if (page.isHome && change.isPublished === false) {
      throw new CoreError(`"${page.name}" is the home page, so it cannot go back to a draft. Stop it being the home page first. Nothing was saved.`);
    }
    patch.isPublished = change.isPublished;
  }
  if (Object.keys(patch).length === 0) return page;
  const saved = await deps.pages.update(page.id, patch, named);
  if (
    !saved ||
    saved.id !== page.id ||
    (patch.name !== undefined && saved.name !== patch.name) ||
    (patch.slug !== undefined && saved.slug !== patch.slug) ||
    (patch.isPublished !== undefined && saved.isPublished !== patch.isPublished)
  ) {
    throw new CoreError('The change did not save. The page is as it was; try again.');
  }
  return saved;
}

/**
 * `actorId` deletes page `id` (WC-207). Throws a CoreError in plain words
 * when the role may not, the page is already gone, or the delete did not
 * stick (rule 6). Returns the page that was deleted.
 */
export async function deleteSitePage(
  deps: SitePageDeps,
  change: { actorId: string; id: string },
  tool: string,
): Promise<SitePage> {
  requireTool(tool);
  await requireManager(deps, change.actorId, 'delete pages');
  const page = (await deps.pages.list()).find((p) => p.id === change.id);
  if (!page) throw new CoreError('This page was not found. It may already have been deleted.');
  if (!(await deps.pages.remove(page.id))) {
    throw new CoreError(`The page "${page.name}" was not deleted. It is still there; try again.`);
  }
  return page;
}

/**
 * `actorId` makes page `id` the home page (WC-301), or, given null, stops any
 * page being the home page. A signed-in member sees the home page at `/`;
 * with none, `/` shows the dashboard. There is at most one: marking a page
 * clears the one before it. A draft cannot be the home page: publish it
 * first. Returns the home page as now saved, read back (null when cleared);
 * throws a CoreError in plain words when the role may not, the page is gone
 * or a draft, or the change did not stick (rule 6).
 */
export async function setSiteHomePage(
  deps: SitePageDeps,
  change: { actorId: string; id: string | null },
  tool: string,
): Promise<SitePage | null> {
  requireTool(tool);
  await requireManager(deps, change.actorId, 'choose the home page');
  if (change.id !== null) {
    const page = (await deps.pages.list()).find((p) => p.id === change.id);
    if (!page) throw new CoreError('This page was not found. It may have been deleted. Nothing was saved.');
    if (!page.isPublished) throw new CoreError(`"${page.name}" is a draft, and a draft cannot be the home page. Publish it first. Nothing was saved.`);
  }
  const saved = await deps.pages.setHome(change.id);
  const homes = (await deps.pages.list()).filter((p) => p.isHome);
  const stuck = change.id === null ? homes.length === 0 : homes.length === 1 && homes[0].id === change.id;
  if (!saved || !stuck) {
    throw new CoreError(change.id === null
      ? 'The home page was not cleared. It is as it was; try again.'
      : 'The home page did not change. It is as it was; try again.');
  }
  return change.id === null ? null : homes[0];
}

/** The page `/` shows a signed-in member: the home page, only when it is published (WC-301); otherwise null. */
export function homeSitePage(page: SitePage | null | undefined): SitePage | null {
  return page && page.isHome && page.isPublished ? page : null;
}

// ── Sections and layouts (WC-208) ─────────────────────────────────────────
//
// A page is a stack of sections, top to bottom. Each section has a layout
// (one, two or three columns, or one of Normie's uneven splits), and each
// column of that layout is a cell that modules will fill (WC-209). Ported
// from Normie's lib/builder-template.ts (`BuilderTemplateSection`,
// `getLayoutColumns`, `getLayoutGridTemplate`, `normalizeLayoutSections`),
// trimmed to the fields this step needs: an id, a title, the layout, the
// alignment, the spacing above and below, and one background colour.
//
// The sections are saved as JSON in `site_pages.layout_sections`. Whatever
// is stored there is read through `normalizeSiteSections`, so a malformed
// value is tidied into a well-formed list and never breaks a screen.

/** Every layout a section may have, in the order the editor offers them. */
export const SITE_SECTION_LAYOUTS = [
  { key: 'single', label: 'One column', cells: ['main'], grid: '1fr' },
  { key: 'two-column', label: 'Two columns, equal', cells: ['left', 'right'], grid: '1fr 1fr' },
  { key: 'three-column', label: 'Three columns, equal', cells: ['left', 'center', 'right'], grid: '1fr 1fr 1fr' },
  { key: 'two-four', label: 'Two columns, narrow then wide (1 : 2)', cells: ['left', 'right'], grid: '2fr 4fr' },
  { key: 'four-two', label: 'Two columns, wide then narrow (2 : 1)', cells: ['left', 'right'], grid: '4fr 2fr' },
  { key: 'one-five', label: 'Two columns, thin then wide (1 : 5)', cells: ['left', 'right'], grid: '1fr 5fr' },
  { key: 'five-one', label: 'Two columns, wide then thin (5 : 1)', cells: ['left', 'right'], grid: '5fr 1fr' },
] as const;

export type SiteSectionLayout = (typeof SITE_SECTION_LAYOUTS)[number]['key'];

export const SITE_SECTION_ALIGNMENTS = [
  { key: 'left', label: 'Left' },
  { key: 'center', label: 'Centre' },
  { key: 'right', label: 'Right' },
] as const;

export type SiteSectionAlignment = (typeof SITE_SECTION_ALIGNMENTS)[number]['key'];

/** The most a section's title may hold. */
export const SITE_SECTION_TITLE_MAX = 80;
/** The most space, in pixels, above or below a section (Normie's limit). */
export const SITE_SECTION_SPACING_MAX = 160;
/** The most sections one page may hold. The migration checks the same. */
export const SITE_SECTIONS_MAX = 50;
/** The most bytes a page's sections may take, measured as the database measures them. The migration checks the same. */
export const SITE_SECTIONS_BYTES_MAX = 200_000;

const SECTION_ID = /^[A-Za-z0-9_-]{1,64}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const HEX_COLOUR = /^#[0-9a-f]{6}$/;

/** One section of a page, in core's own names. */
export interface SiteSection {
  /** Unique on its page; letters, digits, hyphens and underscores. */
  id: string;
  /** For the editor's own reference; may be blank. */
  title: string;
  layout: SiteSectionLayout;
  alignment: SiteSectionAlignment;
  /** Space above and below, whole pixels from 0 to SITE_SECTION_SPACING_MAX. */
  marginTop: number;
  marginBottom: number;
  /** A colour as "#rrggbb", or "" for none. */
  background: string;
  /** Not drawn at phone widths (WC-211, Normie's `mobileHidden`). */
  hideOnPhone: boolean;
  /** Not drawn at desktop widths (WC-211, Normie's `desktopHidden`). */
  hideOnDesktop: boolean;
  /** At phone widths its columns stack one above another (WC-211); off, they stay side by side. On by default. */
  stackOnPhone: boolean;
  /**
   * The saved section this one came from (WC-212), when it came from one:
   * kept when it is unlinked, and even when the original is gone. Never set
   * without `linked`.
   */
  savedSectionId?: string;
  /**
   * The one flag with the one meaning (StarCaster's lesson,
   * docs/SAVED_SECTIONS.md): true, this section follows its saved original,
   * shows the original's content wherever it is read, and cannot be edited
   * in place; false, it is a plain copy. Only ever set beside `savedSectionId`.
   */
  linked?: boolean;
  /**
   * Each column's (cell's) own box (WC-319), by cell name: the same Style
   * group a module has (WC-313). Stored only for a cell whose style differs
   * from SITE_MODULE_STYLE_DEFAULT, and absent when no cell has one, so a
   * section saved before WC-319, or never styled, draws exactly as it did.
   * Read a cell's through `siteCellStyleOf`; change it through `withSiteCellStyle`.
   */
  cellStyles?: SiteCellStyles;
  /** What fills the section's cells (WC-209), in order; each names its cell. Always well formed: read through `normalizeSiteModules`. */
  modules: SiteModule[];
}

/** Styles for a section's columns, by cell name (WC-319). */
export type SiteCellStyles = { [cell: string]: SiteModuleStyle };

/** The cells a layout has, left to right. */
export function siteSectionCells(layout: SiteSectionLayout): readonly string[] {
  return (SITE_SECTION_LAYOUTS.find((l) => l.key === layout) ?? SITE_SECTION_LAYOUTS[0]).cells;
}

/** The CSS grid columns a layout draws. */
export function siteSectionGrid(layout: SiteSectionLayout): string {
  return (SITE_SECTION_LAYOUTS.find((l) => l.key === layout) ?? SITE_SECTION_LAYOUTS[0]).grid;
}

function isLayout(value: unknown): value is SiteSectionLayout {
  return SITE_SECTION_LAYOUTS.some((l) => l.key === value);
}

function isAlignment(value: unknown): value is SiteSectionAlignment {
  return SITE_SECTION_ALIGNMENTS.some((a) => a.key === value);
}

function text(value: unknown, max: number): string {
  return typeof value === 'string' ? value.trim().replace(/\s+/g, ' ').slice(0, max).trim() : '';
}

/** Whole pixels from 0 to the limit; a number or a numeric string; anything else is 0. */
function spacing(value: unknown): number {
  const n = typeof value === 'number' ? value : typeof value === 'string' && value.trim() !== '' ? Number(value) : NaN;
  if (!Number.isFinite(n)) return 0;
  return Math.min(Math.max(Math.round(n), 0), SITE_SECTION_SPACING_MAX);
}

/** "#rrggbb" lower case, from "#rgb" or "#rrggbb" or Normie's `{ mode: 'color', color }`; anything else is none. */
function colour(value: unknown): string {
  let raw = value;
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    const bg = raw as Record<string, unknown>;
    raw = bg.mode === undefined || bg.mode === 'color' ? bg.color : '';
  }
  if (typeof raw !== 'string') return '';
  let hex = raw.trim().toLowerCase();
  if (/^#[0-9a-f]{3}$/.test(hex)) hex = `#${hex[1]}${hex[1]}${hex[2]}${hex[2]}${hex[3]}${hex[3]}`;
  return HEX_COLOUR.test(hex) ? hex : '';
}

/**
 * Whatever is stored as a page's sections, as a well-formed list: never
 * throws. A JSON string is read; anything but a list is no sections; an entry
 * that is not an object is dropped; every field is checked and anything
 * missing or not allowed takes its plain default (one column, left, no
 * spacing, no colour, no link, shown on every screen, columns stacking on a
 * phone). An id that is missing, badly formed or used twice is
 * replaced with one of the form "section-<n>", unique on the page.
 */
export function normalizeSiteSections(value: unknown): SiteSection[] {
  let raw = value;
  if (typeof raw === 'string') {
    try {
      raw = JSON.parse(raw);
    } catch {
      return [];
    }
  }
  if (!Array.isArray(raw)) return [];
  const entries = raw.filter((s): s is Record<string, unknown> => Boolean(s) && typeof s === 'object' && !Array.isArray(s));
  const taken = new Set<string>();
  const kept = entries.map((s) => (typeof s.id === 'string' && SECTION_ID.test(s.id) && !taken.has(s.id) ? (taken.add(s.id), s.id) : null));
  let n = 0;
  const moduleIds = new Set<string>();
  return entries.map((s, i) => {
    let id = kept[i];
    if (id === null) {
      do id = `section-${++n}`; while (taken.has(id));
      taken.add(id);
    }
    const section: SiteSection = {
      id,
      title: text(s.title, SITE_SECTION_TITLE_MAX),
      layout: isLayout(s.layout) ? s.layout : 'single',
      alignment: isAlignment(s.alignment) ? s.alignment : 'left',
      marginTop: spacing(s.marginTop),
      marginBottom: spacing(s.marginBottom),
      background: colour(s.background),
      hideOnPhone: s.hideOnPhone === true,
      hideOnDesktop: s.hideOnDesktop === true,
      stackOnPhone: s.stackOnPhone !== false,
      modules: normalizeSiteModules(s.modules, isLayout(s.layout) ? s.layout : 'single', moduleIds, id),
    };
    const cellStyles = normalizeSiteCellStyles(s.cellStyles, section.layout);
    if (cellStyles) section.cellStyles = cellStyles;
    // A link names its original by id (WC-212); a malformed id is no link at all.
    const origin = typeof s.savedSectionId === 'string' ? s.savedSectionId.trim().toLowerCase() : '';
    if (UUID.test(origin)) {
      section.savedSectionId = origin;
      section.linked = s.linked === true;
    }
    return section;
  });
}

/** A fresh section id, unlike any in `existing`. */
export function newSiteSectionId(existing: readonly { id: string }[] = []): string {
  const taken = new Set(existing.map((s) => s.id));
  for (;;) {
    const id = `section-${globalThis.crypto.randomUUID().slice(0, 8)}`;
    if (!taken.has(id)) return id;
  }
}

/** A new, empty section of `layout`, with an id unlike any in `existing`. */
export function newSiteSection(layout: SiteSectionLayout = 'single', existing: readonly { id: string }[] = []): SiteSection {
  return { id: newSiteSectionId(existing), title: '', layout: isLayout(layout) ? layout : 'single', alignment: 'left', marginTop: 0, marginBottom: 0, background: '',
    hideOnPhone: false, hideOnDesktop: false, stackOnPhone: true, modules: [] };
}

/**
 * The text Postgres gives for this value as `jsonb` (`layout_sections::text`):
 * JSON with a space after every ":" and ",". Its length in bytes is what
 * the migration's size limit measures, so core and the database count the same.
 */
export function jsonbText(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(jsonbText).join(', ')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.entries(value).filter(([, v]) => v !== undefined).map(([k, v]) => `${JSON.stringify(k)}: ${jsonbText(v)}`).join(', ')}}`;
  }
  return JSON.stringify(value) ?? 'null';
}

/** How many bytes these sections take in the database. */
export function siteSectionsBytes(sections: readonly SiteSection[]): number {
  return new TextEncoder().encode(jsonbText(sections)).length;
}

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;

/**
 * The unsaved changes between the saved sections and the ones on screen, in
 * words, for the editor to name before anyone leaves ("2 sections added",
 * "the order changed"). Empty when there is nothing unsaved.
 */
export function siteSectionChanges(saved: readonly SiteSection[], now: readonly SiteSection[]): string[] {
  const before = new Map(saved.map((s) => [s.id, s]));
  const after = new Set(now.map((s) => s.id));
  const added = now.filter((s) => !before.has(s.id)).length;
  const removed = saved.filter((s) => !after.has(s.id)).length;
  const changed = now.filter((s) => before.has(s.id) && JSON.stringify(s) !== JSON.stringify(before.get(s.id))).length;
  const stayedBefore = saved.filter((s) => after.has(s.id)).map((s) => s.id);
  const stayedNow = now.filter((s) => before.has(s.id)).map((s) => s.id);
  const out: string[] = [];
  if (added) out.push(`${plural(added, 'section')} added`);
  if (removed) out.push(`${plural(removed, 'section')} removed`);
  if (changed) out.push(`${plural(changed, 'section')} changed`);
  if (stayedBefore.join('\n') !== stayedNow.join('\n')) out.push('the order changed');
  // A module's style (WC-313) is named on its own, so Dane sees it among the unsaved changes.
  const styleBefore = new Map(saved.flatMap((s) => s.modules.map((m) => [m.id, JSON.stringify(m.style ?? null)] as const)));
  const restyled = now.flatMap((s) => s.modules).filter((m) => styleBefore.has(m.id) && styleBefore.get(m.id) !== JSON.stringify(m.style ?? null)).length;
  if (restyled) out.push(`the style of ${plural(restyled, 'module')} changed`);
  // So is a column's (WC-319): every cell, of a section on screen and saved, whose style is not what was saved.
  const cellsRestyled = now.filter((s) => before.has(s.id)).reduce((n, s) => {
    const was = before.get(s.id)?.cellStyles ?? {};
    const is = s.cellStyles ?? {};
    return n + [...new Set([...Object.keys(was), ...Object.keys(is)])].filter((c) => JSON.stringify(was[c] ?? null) !== JSON.stringify(is[c] ?? null)).length;
  }, 0);
  if (cellsRestyled) out.push(`the style of ${plural(cellsRestyled, 'column')} changed`);
  return out;
}

/**
 * `actorId` saves page `id`'s sections (WC-208): the whole list, top to
 * bottom, replacing what was saved. What is sent is tidied through
 * `normalizeSiteSections` (it must be a list); more than SITE_SECTIONS_MAX
 * sections, or more than SITE_SECTIONS_BYTES_MAX bytes, is refused. Returns
 * the page as now saved, read back and compared; throws a CoreError in plain
 * words when the role may not, the page is gone, the list is not allowed,
 * or the save did not stick (rule 6).
 */
export async function saveSitePageSections(
  deps: SitePageDeps,
  change: { actorId: string; id: string; sections: unknown },
  tool: string,
): Promise<SitePage> {
  const named = requireTool(tool);
  await requireManager(deps, change.actorId, 'build pages');
  if (!Array.isArray(change.sections)) throw new CoreError("A page's sections must be a list. Nothing was saved.");
  const problem = siteModulesProblem(change.sections);
  if (problem) throw new CoreError(`${problem} Nothing was saved.`);
  const sections = normalizeSiteSections(change.sections);
  if (sections.length > SITE_SECTIONS_MAX) {
    throw new CoreError(`A page can hold at most ${SITE_SECTIONS_MAX} sections, and this one has ${sections.length}. Remove some, then save. Nothing was saved.`);
  }
  if (siteSectionsBytes(sections) > SITE_SECTIONS_BYTES_MAX) {
    throw new CoreError('These sections are too large to save as one page. Remove some, then save. Nothing was saved.');
  }
  const page = (await deps.pages.list()).find((p) => p.id === change.id);
  if (!page) throw new CoreError('This page was not found. It may have been deleted. Nothing was saved.');
  // Quiz answers are saved apart and never in the page (WC-337).
  const { sealed, open } = await sealSiteQuizKeys(deps.quizKeys, sections, named);
  const saved = await deps.pages.update(page.id, { sections: sealed }, named);
  if (!saved || saved.id !== page.id || JSON.stringify(saved.sections) !== JSON.stringify(sealed)) {
    throw new CoreError('The sections did not save. The page is as it was; try again.');
  }
  return { ...saved, sections: open(saved.sections) };
}


// ── Saved sections, reused on many pages (WC-212) ─────────────────────────
//
// Save a section once (a header, a footer, a banner) and reuse it on many
// pages. The stored copy is the **original**, one row of `site_sections`;
// what sits on a page is an **instance**, a section in the page's list with
// `savedSectionId` naming its original. From StarCaster's saved sections
// (docs/SAVED_SECTIONS.md there), kept to its lesson: one flag, one meaning.
// `linked: true` means the instance follows its original and nothing else;
// `linked: false` is a plain copy, which still remembers where it came from.
//
// A linked instance's own content is only a fallback for when its original
// cannot be read (deleted, or hidden from a visitor): wherever a page is
// shown, its sections are read through `resolveSiteSections`, which puts the
// original's current content in place of every linked one. So changing the
// original changes every page that follows it, with no page rewritten.

/** The most a saved section's name may hold. The migration checks the same. */
export const SITE_SAVED_SECTION_NAME_MAX = 80;
/** The most bytes one saved section's content may take, measured as the database measures it. The migration checks the same. */
export const SITE_SAVED_SECTION_BYTES_MAX = 50_000;

/** One saved section, the original, in core's own names. */
export interface SiteSavedSection {
  id: string;
  name: string;
  /** Its content, well formed: read through `normalizeSavedSectionContent`. Never linked to anything itself. */
  section: SiteSection;
  /** Null once the member who saved it has left. */
  createdBy: string | null;
  tool: string;
  createdAt: string;
  updatedAt: string;
}

/** What core needs from storage for the saved sections. */
export interface SiteSavedSectionStore {
  /** Every saved section the caller may see. */
  list(): Promise<SiteSavedSection[]>;
  /** Save a new original. Returns what is now saved, or null if nothing was. */
  insert(row: { name: string; section: SiteSection; tool: string }): Promise<SiteSavedSection | null>;
  /** Change an original's content. Returns what is now saved, or null if nothing changed. */
  update(id: string, patch: { section: SiteSection }, tool: string): Promise<SiteSavedSection | null>;
  /** Give an original a new name (WC-246). Returns what is now saved, or null if nothing changed. */
  rename(id: string, name: string, tool: string): Promise<SiteSavedSection | null>;
  /** Delete an original (WC-246). True only when one was removed. */
  remove(id: string): Promise<boolean>;
}

/** What working with saved sections needs: the saved sections, the actor's role, and the grants. */
export interface SiteSavedSectionDeps {
  savedSections: SiteSavedSectionStore;
  roles: MemberRoleStore;
  grants?: Readonly<Record<string, readonly string[]>>;
  quizKeys?: SiteQuizKeyStore;
}

/** What deleting a saved section needs besides: the pages, to turn every page that follows it into a plain copy first (WC-246). */
export interface SiteSavedSectionDeleteDeps extends SiteSavedSectionDeps {
  pages: SitePageStore;
}

/** A section's content as an original holds it: well formed, its id "section", no link of its own. Never throws. */
export function normalizeSavedSectionContent(value: unknown): SiteSection {
  let raw = value;
  if (typeof raw === 'string') {
    try {
      raw = JSON.parse(raw);
    } catch {
      raw = {};
    }
  }
  const [section] = normalizeSiteSections([raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {}]);
  const { savedSectionId: _origin, linked: _linked, ...content } = section;
  return { ...content, id: 'section' };
}

/** Saved sections A to Z by name, ignoring capitals. */
export function sortSavedSections(saved: readonly SiteSavedSection[]): SiteSavedSection[] {
  return [...saved].sort((x, y) => x.name.localeCompare(y.name, 'en', { sensitivity: 'base' }) || x.id.localeCompare(y.id));
}

/** `instance` with `original`'s content: its own id and link kept, everything else the original's. */
function following(instance: SiteSection, original: SiteSavedSection): SiteSection {
  return { ...original.section, id: instance.id, savedSectionId: original.id, linked: true };
}

/**
 * A page's sections as they are shown: every linked section carries its
 * original's current content in place of its own. A linked section whose
 * original is not among `saved` (deleted, or not readable by this caller)
 * keeps the content it was last saved with. Plain sections and plain
 * copies are as stored.
 */
export function resolveSiteSections(sections: readonly SiteSection[], saved: readonly SiteSavedSection[]): SiteSection[] {
  const byId = new Map(saved.map((s) => [s.id, s]));
  return sections.map((s) => {
    const original = s.linked && s.savedSectionId ? byId.get(s.savedSectionId) : undefined;
    return original ? following(s, original) : s;
  });
}

/**
 * A new instance of `original` for a page, with a section id unlike any in
 * `existing`, and module ids unlike any on the page (WC-209: a module id is
 * unique on its page, so two copies of one original never share one):
 * linked (follows it) or a plain copy.
 */
export function insertSavedSection(
  original: SiteSavedSection,
  linked: boolean,
  existing: readonly { id: string; modules?: readonly { id: string }[] }[] = [],
): SiteSection {
  const onPage = existing.map((s) => ({ modules: [...(s.modules ?? [])] }));
  const modules = original.section.modules.map((m) => {
    const fresh = { ...m, id: newSiteModuleId(onPage) };
    onPage.push({ modules: [fresh] });
    return fresh;
  });
  return { ...original.section, id: newSiteSectionId(existing), modules, savedSectionId: original.id, linked: linked === true };
}

/** A linked section turned into a plain copy: its current content kept, still remembering its original, editable again. */
export function unlinkSiteSection(section: SiteSection): SiteSection {
  return section.savedSectionId ? { ...section, linked: false } : section;
}

/** The end `ownModuleId` puts on a module id, so the one it came from can be read back. */
const OWN_ID_END = /-u[0-9a-f]{8}$/;

/** A module id made from `id` for a second copy of it, ending as `OWN_ID_END` reads. */
const endedModuleId = (id: string, end: string) => `${id.slice(0, 54)}-u${end}`;

/** A new id for a second copy of module `id`, not in `taken`, still naming `id` (`underOriginalIds`). */
function ownModuleId(id: string, taken: ReadonlySet<string>): string {
  for (;;) {
    const fresh = endedModuleId(id, globalThis.crypto.randomUUID().slice(0, 8));
    if (!taken.has(fresh)) return fresh;
  }
}

/**
 * The id a repeat of module `id` is read under (WC-367): like `ownModuleId`,
 * so "Update the original" can put `id` back, but worked out from the section
 * holding the repeat, so every read of the same sections gives the same ids
 * and a copy added above does not take the id (and results) of one below.
 */
function repeatedModuleId(id: string, sectionId: string, taken: ReadonlySet<string>): string {
  for (let n = 0; ; n++) {
    let hash = 0x811c9dc5;
    for (const c of `${sectionId}/${id}/${n}`) hash = Math.imul(hash ^ c.charCodeAt(0), 0x01000193) >>> 0;
    const fresh = endedModuleId(id, hash.toString(16).padStart(8, '0'));
    if (!taken.has(fresh)) return fresh;
  }
}

/**
 * `sections` after those at the `turning` places stopped following their
 * original: each of their modules is under an id no other editable section
 * holds, so choosing, changing or uploading to one never reaches another
 * (WC-366). Copies of one saved section carry the original's module ids until
 * then. A section that was already editable never has its ids changed, so
 * the poll votes and quiz answers stored under them still show there, and an
 * open panel or a running upload stays on its own module. A linked section
 * holds no id against anyone: it cannot be chosen or changed here.
 */
function withOwnModuleIds(sections: readonly SiteSection[], turning: ReadonlySet<number>): SiteSection[] {
  const taken = new Set(sections.flatMap((s) => s.modules.map((m) => m.id)));
  const held = new Set(sections.flatMap((s, i) => (turning.has(i) || isLinkedSiteSection(s) ? [] : s.modules.map((m) => m.id))));
  return sections.map((s, i) => {
    if (!turning.has(i)) return s;
    let changed = false;
    const modules = s.modules.map((m) => {
      if (!held.has(m.id)) {
        held.add(m.id);
        return m;
      }
      const id = ownModuleId(m.id, taken);
      taken.add(id);
      held.add(id);
      changed = true;
      return { ...m, id };
    });
    return changed ? { ...s, modules } : s;
  });
}

/**
 * `section`, a copy about to replace `original`'s content, with each module
 * that unlinking renamed back under the original's id, so every page that
 * follows the original keeps the results stored under it (WC-366). One stays
 * as it is when the original has no such module of its kind, or the section
 * already uses that id.
 */
function underOriginalIds(section: SiteSection, original: SiteSection): SiteSection {
  const kinds = new Map(original.modules.map((m) => [m.id, m.type]));
  const used = new Set(section.modules.map((m) => m.id));
  return {
    ...section,
    modules: section.modules.map((m) => {
      const from = m.id.replace(OWN_ID_END, '');
      if (from === m.id || used.has(from) || kinds.get(from) !== m.type) return m;
      used.add(from);
      return { ...m, id: from };
    }),
  };
}

/**
 * The page's sections with the one at `index` unlinked. It holds what it was
 * showing, `original`'s current content and module ids when that is known,
 * except that a module whose id another editable section holds takes an id
 * of its own (`withOwnModuleIds`).
 */
export function unlinkSiteSectionOnPage(sections: readonly SiteSection[], index: number, original?: SiteSavedSection): SiteSection[] {
  const section = sections[index];
  if (!section || !isLinkedSiteSection(section)) return [...sections];
  const shown = unlinkSiteSection(original ? following(section, original) : section);
  return withOwnModuleIds(sections.map((s, i) => (i === index ? shown : s)), new Set([index]));
}

/** Is this section locked to its original (so not editable in place)? */
export function isLinkedSiteSection(section: SiteSection): boolean {
  return section.linked === true && Boolean(section.savedSectionId);
}

/** How many pages, of `pages`, follow saved section `id` (a page counted once however many times it holds it). */
export function pagesFollowing(pages: readonly SitePage[], id: string): SitePage[] {
  return pages.filter((p) => p.sections.some((s) => s.linked === true && s.savedSectionId === id));
}

/** A saved section's name, tidied: trimmed, every run of white space one space. Throws when blank, too long, or another of `saved` already has it (ignoring capitals). */
function cleanSavedName(raw: string | undefined, saved: readonly SiteSavedSection[]): string {
  const name = (raw ?? '').trim().replace(/\s+/g, ' ');
  if (!name) throw new CoreError('A saved section needs a name, so it can be found again. Nothing was saved.');
  if (name.length > SITE_SAVED_SECTION_NAME_MAX) throw new CoreError(`A saved section's name can be at most ${SITE_SAVED_SECTION_NAME_MAX} characters. Nothing was saved.`);
  const twin = saved.find((s) => s.name.localeCompare(name, 'en', { sensitivity: 'base' }) === 0);
  if (twin) throw new CoreError(`There is already a saved section called "${twin.name}". Pick another name. Nothing was saved.`);
  return name;
}

function cleanContent(section: unknown): SiteSection {
  if (!section || typeof section !== 'object' || Array.isArray(section)) throw new CoreError('Only a section can be saved as a reusable section. Nothing was saved.');
  // A module the tidy-up would silently clear is refused in words, as a page's save does (WC-209).
  const problem = siteModulesProblem([section])?.replace(/^Section 1(, |: )/, '');
  if (problem) throw new CoreError(`${problem.charAt(0).toUpperCase()}${problem.slice(1)} Nothing was saved.`);
  const content = normalizeSavedSectionContent(section);
  if (new TextEncoder().encode(jsonbText(content)).length > SITE_SAVED_SECTION_BYTES_MAX) {
    throw new CoreError('This section is too large to save as a reusable section. Nothing was saved.');
  }
  return content;
}

async function requireSavedManager(deps: SiteSavedSectionDeps, actorId: string, doing: string): Promise<void> {
  if (!mayManageWebsite(await roleOf(deps.roles, actorId), deps.grants)) {
    throw new CoreError(`Your role may not manage the website. Only a role with the Manage website permission can ${doing}.`);
  }
}

/**
 * `actorId` saves `section` as a reusable section called `name` (WC-212),
 * on behalf of `tool`. Its content is tidied and stored without any link of
 * its own. Throws a CoreError in plain words when the role may not, the name
 * is blank, too long or taken, the section is too large, or the save did not
 * stick (rule 6). Returns the original as now saved, read back.
 */
export async function saveReusableSection(
  deps: SiteSavedSectionDeps,
  change: { actorId: string; name: string; section: unknown },
  tool: string,
): Promise<SiteSavedSection> {
  const named = requireTool(tool);
  await requireSavedManager(deps, change.actorId, 'save reusable sections');
  const name = cleanSavedName(change.name, await deps.savedSections.list());
  const section = cleanContent(change.section);
  const { sealed: [stored], open } = await sealSiteQuizKeys(deps.quizKeys, [section], named);
  const saved = await deps.savedSections.insert({ name, section: stored, tool: named });
  if (!saved || saved.name !== name || JSON.stringify(saved.section) !== JSON.stringify(stored)) {
    throw new CoreError('The reusable section did not save. Nothing was made; try again.');
  }
  return { ...saved, section: open([saved.section])[0] };
}

/**
 * `actorId` changes saved section `id`'s content to `section` (WC-212):
 * every page that follows it shows the change. Throws a CoreError in plain
 * words when the role may not, the original is gone, the section is too
 * large, or the save did not stick (rule 6). Returns the original as now
 * saved, read back.
 */
export async function changeSavedSection(
  deps: SiteSavedSectionDeps,
  change: { actorId: string; id: string; section: unknown },
  tool: string,
): Promise<SiteSavedSection> {
  const named = requireTool(tool);
  await requireSavedManager(deps, change.actorId, 'change saved sections');
  const original = (await deps.savedSections.list()).find((s) => s.id === change.id);
  if (!original) throw new CoreError('This saved section was not found. It may have been deleted. Nothing was saved.');
  const section = underOriginalIds(cleanContent(change.section), original.section);
  const { sealed: [stored], open } = await sealSiteQuizKeys(deps.quizKeys, [section], named);
  const saved = await deps.savedSections.update(original.id, { section: stored }, named);
  if (!saved || saved.id !== original.id || JSON.stringify(saved.section) !== JSON.stringify(stored)) {
    throw new CoreError(`The change to "${original.name}" did not save. Every page still shows it as it was; try again.`);
  }
  return { ...saved, section: open([saved.section])[0] };
}

/**
 * `actorId` gives saved section `id` a new name (WC-246), on behalf of
 * `tool`. The name is tidied and checked as a new one is: not blank, at most
 * SITE_SAVED_SECTION_NAME_MAX characters, and not another saved section's
 * name, ignoring capitals (its own, in other capitals, is allowed). Throws a
 * CoreError in plain words when the role may not, the original is gone, the
 * name is not allowed, or the save did not stick (rule 6). Returns the
 * original as now saved, read back.
 */
export async function renameSavedSection(
  deps: SiteSavedSectionDeps,
  change: { actorId: string; id: string; name: string },
  tool: string,
): Promise<SiteSavedSection> {
  const named = requireTool(tool);
  await requireSavedManager(deps, change.actorId, 'rename saved sections');
  const all = await deps.savedSections.list();
  const original = all.find((s) => s.id === change.id);
  if (!original) throw new CoreError('This saved section was not found. It may have been deleted. Nothing was saved.');
  const name = cleanSavedName(change.name, all.filter((s) => s.id !== original.id));
  const saved = await deps.savedSections.rename(original.id, name, named);
  if (!saved || saved.id !== original.id || saved.name !== name) {
    throw new CoreError(`The new name for "${original.name}" did not save. It is still called "${original.name}"; try again.`);
  }
  return saved;
}

/**
 * `sections` with every section that follows `original` turned into a plain
 * copy holding the original's current content (WC-246): what it showed, it
 * still shows. Sections that follow other originals, and plain ones, are as
 * they were.
 */
export function copyFollowersOf(sections: readonly SiteSection[], original: SiteSavedSection): SiteSection[] {
  const turning = new Set<number>();
  const next = sections.map((s, i) => {
    if (s.linked !== true || s.savedSectionId !== original.id) return s;
    turning.add(i);
    return unlinkSiteSection(following(s, original));
  });
  return withOwnModuleIds(next, turning);
}

/**
 * `actorId` deletes saved section `id` (WC-246), on behalf of `tool`.
 * **First** every page that follows it is rewritten so that each section
 * following it becomes a plain copy of its current content (`copyFollowersOf`),
 * saved and read back page by page. Only when every page saved is the
 * original deleted, so no page is ever left following an original that is
 * gone. If any page did not save, nothing is deleted and the CoreError names
 * the page(s); pages already rewritten are still right, because a plain copy
 * of the current content looks the same as following it. Throws in plain
 * words when the role may not, the original is gone, or the delete did not
 * stick (rule 6). Returns the original's name and how many pages became
 * copies.
 */
export async function deleteSavedSection(
  deps: SiteSavedSectionDeleteDeps,
  change: { actorId: string; id: string },
  tool: string,
): Promise<{ name: string; pagesCopied: number }> {
  const named = requireTool(tool);
  await requireSavedManager(deps, change.actorId, 'delete saved sections');
  const original = (await deps.savedSections.list()).find((s) => s.id === change.id);
  if (!original) throw new CoreError('This saved section was not found. It may already have been deleted.');
  const followers = pagesFollowing(await deps.pages.list(), original.id);
  const failed: string[] = [];
  for (const page of followers) {
    const sections = normalizeSiteSections(copyFollowersOf(page.sections, original));
    let saved: SitePage | null = null;
    try {
      saved = await deps.pages.update(page.id, { sections }, named);
    } catch {
      saved = null;
    }
    if (!saved || saved.id !== page.id || JSON.stringify(saved.sections) !== JSON.stringify(sections)) failed.push(`"${page.name}"`);
  }
  if (failed.length) {
    const which = failed.length === 1 ? `The page ${failed[0]} could not` : `The pages ${failed.join(', ')} could not`;
    throw new CoreError(
      `${which} be turned into a plain copy of "${original.name}", so it was not deleted. Every page still shows the same content; try again.`,
    );
  }
  if (!(await deps.savedSections.remove(original.id))) {
    const copied = followers.length ? ` The ${plural(followers.length, 'page')} that followed it now hold their own copy, with the same content.` : '';
    throw new CoreError(`"${original.name}" was not deleted; try again.${copied}`);
  }
  return { name: original.name, pagesCopied: followers.length };
}

/** A page's sections and the saved sections, as the editor holds them. */
export interface SiteEditorSections {
  sections: SiteSection[];
  saved: SiteSavedSection[];
}

/**
 * Stored sections made ready for the editor: every quiz's right answers put
 * back (WC-337), which only a website manager can read, then each linked
 * section shown with its original's content (`resolveSiteSections`). A failed
 * read of the answers throws.
 */
export async function openSiteSectionsForEditor(
  keys: SiteQuizKeyStore,
  sections: readonly SiteSection[],
  saved: readonly SiteSavedSection[],
): Promise<SiteEditorSections> {
  const [opened, originals] = await Promise.all([
    openSiteQuizKeys(keys, sections),
    openSiteQuizKeys(keys, saved.map((o) => o.section)),
  ]);
  const list = saved.map((o, i) => ({ ...o, section: originals[i] }));
  return { sections: resolveSiteSections(opened, list), saved: list };
}

/**
 * `deleteSavedSection` for the editor open on page `pageId` (WC-366). However
 * the delete went, the page's stored sections are read afresh and returned
 * ready for the editor, which shows them as they are and never works out
 * module ids itself. `editor` is null when they could not be had. `deleted`
 * says whether the saved section is gone, or null when that cannot be told.
 * `failure` is what the delete threw, if it did; `unread`, why `editor` is
 * null.
 */
export async function deleteSavedSectionForEditor(
  deps: SiteSavedSectionDeleteDeps & { quizKeys: SiteQuizKeyStore },
  change: { actorId: string; id: string; pageId: string },
  tool: string,
): Promise<{
  done: { name: string; pagesCopied: number } | null;
  failure?: unknown;
  deleted: boolean | null;
  editor: SiteEditorSections | null;
  unread?: unknown;
}> {
  let done: { name: string; pagesCopied: number } | null = null;
  let failure: unknown;
  try {
    done = await deleteSavedSection(deps, change, tool);
  } catch (err) {
    failure = err;
  }
  let deleted: boolean | null = done ? true : null;
  let editor: SiteEditorSections | null = null;
  let unread: unknown;
  try {
    const saved = await deps.savedSections.list();
    deleted = !saved.some((o) => o.id === change.id);
    const page = (await deps.pages.list()).find((p) => p.id === change.pageId);
    if (!page) throw new CoreError('This page was not found.');
    editor = await openSiteSectionsForEditor(deps.quizKeys, page.sections, saved);
  } catch (err) {
    unread = err;
  }
  return { done, failure, deleted, editor, unread };
}

// ── Modules: headings, text, pictures, buttons, leaderboards, completed tasks, latest members and the timeline slider (WC-209, WC-237, WC-265, WC-263, WC-264) ──
//
// What fills a section's cells. Each module has an id (unique on its page), a
// type, the cell it sits in, and that type's own settings. Ported from
// Normie's `createEmptyModule` and trimmed to the four first types and the
// settings that matter to them; StarCaster's doctrine
// (docs/MODULE_UI_DOCTRINE.md there) gives each type one settings panel.
//
// Nothing here is HTML. A heading is plain words; a block of text is
// WaveCenter's rich-text format (core/richText.ts), so nothing typed can run
// in a visitor's browser. A picture's address must be https:, and a button
// may link only to http:, https: or a WaveCenter address such as "/about".
// Saving refuses anything else in plain words (`siteModulesProblem`); reading
// tidies whatever is stored (`normalizeSiteModules`) and never throws.

export const SITE_MODULE_TYPES = [
  { key: 'heading', label: 'Heading' },
  { key: 'text', label: 'Text' },
  { key: 'image', label: 'Picture' },
  { key: 'video', label: 'Video' },
  { key: 'videoTable', label: 'Video display table' },
  { key: 'button', label: 'Button' },
  { key: 'leaderboard', label: 'Leaderboard' },
  { key: 'completed_tasks', label: 'Recently completed tasks' },
  { key: 'working_tasks', label: 'Currently working tasks' },
  { key: 'latestMembers', label: 'Latest members' },
  { key: 'timeline', label: 'Timeline slider' },
  { key: 'poll', label: 'Poll' },
  { key: 'quiz', label: 'Quiz' },
  { key: 'wordCloud', label: 'Word cloud' },
] as const;

export type SiteModuleType = (typeof SITE_MODULE_TYPES)[number]['key'];

export const SITE_HEADING_LEVELS = [
  { key: 'h1', label: 'Largest (page title)' },
  { key: 'h2', label: 'Large' },
  { key: 'h3', label: 'Medium' },
  { key: 'h4', label: 'Small' },
] as const;

export type SiteHeadingLevel = (typeof SITE_HEADING_LEVELS)[number]['key'];

/** The most a heading, a block of text, a picture's description and a button's words may hold. */
export const SITE_HEADING_MAX = 200;
export const SITE_TEXT_MAX = 5000;
export const SITE_IMAGE_ALT_MAX = 200;
export const SITE_BUTTON_LABEL_MAX = 80;
/** The most an address (a picture's or a button's link) may hold. */
export const SITE_ADDRESS_MAX = 2000;
/** A picture's width, as a share of its cell, from this to 100 percent. */
export const SITE_IMAGE_WIDTH_MIN = 10;

export interface SiteHeadingSettings { text: string; level: SiteHeadingLevel; /** "#rrggbb", or "" for the page's own colour. */ color: string }
export interface SiteTextSettings { /** WaveCenter's rich text (core/richText.ts), never HTML. */ body: string }
export interface SiteImageSettings { /** An https: address, or "" for none yet. */ url: string; /** Words describing the picture for anyone who cannot see it. */ alt: string; /** Percent of the cell's width. */ width: number }
/**
 * The Leaderboard module (WC-237): the Game leaderboard's top ten
 * (core/leaderboard.ts), name and Total only, with a link to the full board.
 * Its one setting is the heading above the list.
 */
export interface SiteLeaderboardSettings { /** Plain words; "" draws no heading. */ heading: string }

/** The heading a new Leaderboard module starts with. */
export const SITE_LEADERBOARD_HEADING = 'Leaderboard';

/**
 * The Recently completed tasks module (WC-265): the same five tasks, order
 * and "done" dates as Home's box of that name (core/recentlyCompleted.ts).
 * Its one setting is the heading above the list.
 */
export interface SiteCompletedTasksSettings { /** Plain words; "" draws no heading. */ heading: string }

/** The heading a new Recently completed tasks module starts with. */
export const SITE_COMPLETED_TASKS_HEADING = 'Recently completed tasks';

/**
 * The Currently working tasks module (WC-307): the same tasks, in the same
 * order, as Home's box of that name (core/currentlyWorking.ts).
 * Its one setting is the heading above the list.
 */
export interface SiteWorkingTasksSettings { /** Plain words; "" draws no heading. */ heading: string }

/** The heading a new Currently working tasks module starts with. */
export const SITE_WORKING_TASKS_HEADING = 'Currently working tasks';

/**
 * The Latest members module (WC-263): the newest members, newest first, the
 * same box signed-in members see on Home (LATEST_MEMBERS, newestMembers in
 * core/members.ts), with a link to all members. Its one setting is the
 * heading above the list.
 */
export interface SiteLatestMembersSettings { /** Plain words; "" draws no heading. */ heading: string }

/** The heading a new Latest members module starts with. */
export const SITE_LATEST_MEMBERS_HEADING = 'Latest members';

/**
 * The Timeline slider module (WC-264): the Evolution scroller from Home
 * ("Evolution of WaveCenter", app/tasks/Evolution.tsx), the same component,
 * holding only the changes merged inside its timeframe. Dane chose (on the
 * ticket, "C") to leave a filter by task type out for now.
 */
export const SITE_TIMELINE_TIMEFRAMES = [
  { key: 'all', label: 'All time', days: null },
  { key: '7d', label: 'Last 7 days', days: 7 },
  { key: '30d', label: 'Last 30 days', days: 30 },
  { key: '90d', label: 'Last 90 days', days: 90 },
  { key: '1y', label: 'Last year', days: 365 },
] as const;

export type SiteTimelineTimeframe = (typeof SITE_TIMELINE_TIMEFRAMES)[number]['key'];

export interface SiteTimelineSettings { /** Plain words; "" draws no heading. */ heading: string; timeframe: SiteTimelineTimeframe }

/** The heading a new Timeline slider module starts with, as on Home. */
export const SITE_TIMELINE_HEADING = 'Evolution of WaveCenter';

function isTimelineTimeframe(value: unknown): value is SiteTimelineTimeframe {
  return SITE_TIMELINE_TIMEFRAMES.some((t) => t.key === value);
}

/** The words for a timeframe ("Last 30 days"). */
export function siteTimelineTimeframeLabel(timeframe: SiteTimelineTimeframe): string {
  return SITE_TIMELINE_TIMEFRAMES.find((t) => t.key === timeframe)?.label ?? 'All time';
}

/**
 * The earliest moment a change may have merged to be inside `timeframe`,
 * counted back from `now` in whole days, or null for All time (every change).
 */
export function siteTimelineSince(timeframe: SiteTimelineTimeframe, now: Date): Date | null {
  const days = SITE_TIMELINE_TIMEFRAMES.find((t) => t.key === timeframe)?.days ?? null;
  return days === null ? null : new Date(now.getTime() - days * 24 * 60 * 60 * 1000);
}

/**
 * Whether a change merged at `mergedAt` (as the database stores it) is inside
 * the timeframe that starts at `since` (siteTimelineSince). All time keeps
 * every change; a window drops a change with no readable merge date.
 */
export function siteTimelineKeeps(mergedAt: string | null | undefined, since: Date | null): boolean {
  if (since === null) return true;
  const when = mergedAt ? new Date(mergedAt).getTime() : NaN;
  return Number.isFinite(when) && when >= since.getTime();
}

/**
 * The Poll module (WC-336): a question with 2 to 10 answers that a signed-in
 * member votes on once, then sees the results in its place. The voting rules
 * are core/sitePolls.ts. Each answer keeps an id of its own, so rewording an
 * answer later does not move its votes.
 */
export const SITE_POLL_ANSWERS_MIN = 2;
export const SITE_POLL_ANSWERS_MAX = 10;
export const SITE_POLL_QUESTION_MAX = 200;
export const SITE_POLL_ANSWER_MAX = 120;

export interface SitePollAnswer { id: string; text: string }
export interface SitePollSettings { question: string; answers: SitePollAnswer[] }

/** A fresh answer id, unlike any of `answers`. */
export function newSitePollAnswerId(answers: readonly { id: string }[] = []): string {
  const taken = new Set(answers.map((a) => a.id));
  for (;;) {
    const id = `answer-${globalThis.crypto.randomUUID().slice(0, 8)}`;
    if (!taken.has(id)) return id;
  }
}

/** A new poll's placeholder question and two answers. */
function newPollSettings(): SitePollSettings {
  const first = { id: newSitePollAnswerId(), text: 'First answer' };
  return { question: 'Your question?', answers: [first, { id: newSitePollAnswerId([first]), text: 'Second answer' }] };
}

/**
 * Whatever is stored as a poll's settings, tidied: never throws. At most
 * SITE_POLL_ANSWERS_MAX answers; an answer's id that is missing, badly formed
 * or used twice becomes "answer-<n>", the same on every read. Settings never
 * saved are blank, so nothing is invented that members could vote for.
 */
function pollSettings(s: Record<string, unknown>): SitePollSettings {
  const raw = (Array.isArray(s.answers) ? s.answers : []).filter(isEntry).slice(0, SITE_POLL_ANSWERS_MAX);
  const taken = new Set<string>();
  const kept = raw.map((a) => (typeof a.id === 'string' && SECTION_ID.test(a.id) && !taken.has(a.id) ? (taken.add(a.id), a.id) : null));
  let n = 0;
  const answers = raw.map((a, i) => {
    let id = kept[i];
    if (id === null) {
      do id = `answer-${++n}`; while (taken.has(id));
      taken.add(id);
    }
    return { id, text: text(a.text, SITE_POLL_ANSWER_MAX) };
  });
  return { question: text(s.question, SITE_POLL_QUESTION_MAX), answers };
}

/** What is wrong with a poll's settings as sent, in words for a person, or null. */
function pollProblem(s: Record<string, unknown>): string | null {
  if (typeof s.question !== 'string' || !s.question.trim()) return 'A poll needs a question.';
  if (!Array.isArray(s.answers) || s.answers.length < SITE_POLL_ANSWERS_MIN) return `A poll needs at least ${SITE_POLL_ANSWERS_MIN} answers.`;
  if (s.answers.length > SITE_POLL_ANSWERS_MAX) return `A poll can have at most ${SITE_POLL_ANSWERS_MAX} answers, and this one has ${s.answers.length}.`;
  const blank = s.answers.findIndex((a) => !isEntry(a) || typeof a.text !== 'string' || !a.text.trim());
  return blank < 0 ? null : `Answer ${blank + 1} of the poll is blank. Type its words or remove it.`;
}

export interface SiteButtonSettings {
  label: string;
  /** An http: or https: address, a WaveCenter address starting "/", or "" for none yet. */
  href: string;
  /** Background and words, each "#rrggbb". */
  color: string;
  textColor: string;
  newTab: boolean;
}

interface SiteModuleBase {
  id: string;
  /** One of its section's layout cells. */
  cell: string;
  /**
   * The module's own box (WC-313): background, border, padding, margin and
   * alignment, the same for every type. Stored only when something differs
   * from SITE_MODULE_STYLE_DEFAULT, so a module saved before WC-313, or never
   * styled, has none and draws exactly as it did. Read it through
   * `siteModuleStyleOf`; change it through `withSiteModuleStyle`.
   */
  style?: SiteModuleStyle;
}

// ── A module's style (WC-313) ───────────────────────────────────────────────
//
// Dane, 2026-12-01: "We need a basic set of style settings for every module,
// similar to how Starcaster does it. We can start with just the basics:
// Background, borders, padding, margin, alignment." Every value is a
// "#rrggbb" colour, a whole number of pixels in range, or one of four
// alignments, so nothing typed into a style can carry CSS of its own onto a
// visitor's page.

/** A module's alignment: its section's (the default), or its own. */
export const SITE_MODULE_ALIGNMENTS = [
  { key: 'section', label: 'Follow the section' },
  { key: 'left', label: 'Left' },
  { key: 'center', label: 'Centre' },
  { key: 'right', label: 'Right' },
] as const;

export type SiteModuleAlignment = (typeof SITE_MODULE_ALIGNMENTS)[number]['key'];

/** The widest border, in pixels. */
export const SITE_MODULE_BORDER_MAX = 20;
/** The most corner rounding, in pixels. */
export const SITE_MODULE_RADIUS_MAX = 40;
/** The most padding or margin on one side, in pixels: the same ceiling as a section's spacing. */
export const SITE_MODULE_SPACE_MAX = SITE_SECTION_SPACING_MAX;

export interface SiteModuleStyle {
  /** "#rrggbb", or "" for none. */
  background: string;
  /** Whole pixels, 0 (no border) to SITE_MODULE_BORDER_MAX. */
  borderWidth: number;
  /** "#rrggbb"; drawn only when borderWidth is more than 0. */
  borderColor: string;
  /** Whole pixels, 0 to SITE_MODULE_RADIUS_MAX. */
  borderRadius: number;
  /** Space inside the border, whole pixels, 0 to SITE_MODULE_SPACE_MAX. */
  paddingTop: number;
  paddingRight: number;
  paddingBottom: number;
  paddingLeft: number;
  /** Space outside the module, above and below, whole pixels, 0 to SITE_MODULE_SPACE_MAX. */
  marginTop: number;
  marginBottom: number;
  alignment: SiteModuleAlignment;
}

/** No style at all: no background, no border, no space, the section's alignment. */
export const SITE_MODULE_STYLE_DEFAULT: Readonly<SiteModuleStyle> = Object.freeze({
  background: '',
  borderWidth: 0,
  borderColor: '#18324a',
  borderRadius: 0,
  paddingTop: 0,
  paddingRight: 0,
  paddingBottom: 0,
  paddingLeft: 0,
  marginTop: 0,
  marginBottom: 0,
  alignment: 'section',
});

const STYLE_PIXELS: readonly { key: keyof SiteModuleStyle; max: number; words: string }[] = [
  { key: 'borderWidth', max: SITE_MODULE_BORDER_MAX, words: 'border width' },
  { key: 'borderRadius', max: SITE_MODULE_RADIUS_MAX, words: 'corner rounding' },
  { key: 'paddingTop', max: SITE_MODULE_SPACE_MAX, words: 'padding at the top' },
  { key: 'paddingRight', max: SITE_MODULE_SPACE_MAX, words: 'padding on the right' },
  { key: 'paddingBottom', max: SITE_MODULE_SPACE_MAX, words: 'padding at the bottom' },
  { key: 'paddingLeft', max: SITE_MODULE_SPACE_MAX, words: 'padding on the left' },
  { key: 'marginTop', max: SITE_MODULE_SPACE_MAX, words: 'margin above' },
  { key: 'marginBottom', max: SITE_MODULE_SPACE_MAX, words: 'margin below' },
];

function isModuleAlignment(value: unknown): value is SiteModuleAlignment {
  return SITE_MODULE_ALIGNMENTS.some((a) => a.key === value);
}

/** Whole pixels from 0 to `max`; a number or a numeric string; anything else is 0. */
function pixels(value: unknown, max: number): number {
  return Math.min(spacing(value), max);
}

/**
 * Whatever is stored as a module's style, tidied: never throws. Anything but
 * an object is no style; a colour that is not "#rrggbb" (or "#rgb") is none
 * (the border's, its default); a number is clamped to whole pixels in range;
 * an alignment not allowed follows the section. Returns undefined when the
 * result is the default, so an unstyled module stores no style at all.
 */
export function normalizeSiteModuleStyle(value: unknown): SiteModuleStyle | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
  const s = value as Record<string, unknown>;
  const style: SiteModuleStyle = {
    background: colour(s.background),
    borderWidth: pixels(s.borderWidth, SITE_MODULE_BORDER_MAX),
    borderColor: colour(s.borderColor) || SITE_MODULE_STYLE_DEFAULT.borderColor,
    borderRadius: pixels(s.borderRadius, SITE_MODULE_RADIUS_MAX),
    paddingTop: pixels(s.paddingTop, SITE_MODULE_SPACE_MAX),
    paddingRight: pixels(s.paddingRight, SITE_MODULE_SPACE_MAX),
    paddingBottom: pixels(s.paddingBottom, SITE_MODULE_SPACE_MAX),
    paddingLeft: pixels(s.paddingLeft, SITE_MODULE_SPACE_MAX),
    marginTop: pixels(s.marginTop, SITE_MODULE_SPACE_MAX),
    marginBottom: pixels(s.marginBottom, SITE_MODULE_SPACE_MAX),
    alignment: isModuleAlignment(s.alignment) ? s.alignment : 'section',
  };
  const isDefault = (Object.keys(SITE_MODULE_STYLE_DEFAULT) as (keyof SiteModuleStyle)[]).every((k) => style[k] === SITE_MODULE_STYLE_DEFAULT[k]);
  return isDefault ? undefined : style;
}

/** A module's whole style, the defaults filled in where it has none. */
export function siteModuleStyleOf(module: { style?: unknown }): SiteModuleStyle {
  return normalizeSiteModuleStyle(module.style) ?? { ...SITE_MODULE_STYLE_DEFAULT };
}

/** `module` with `change` made to its style, tidied; a style back at the default is dropped altogether. */
export function withSiteModuleStyle<M extends SiteModule>(module: M, change: Partial<SiteModuleStyle>): M {
  const { style: _old, ...rest } = module;
  const style = normalizeSiteModuleStyle({ ...siteModuleStyleOf(module), ...change });
  return (style ? { ...rest, style } : rest) as M;
}

/**
 * What is wrong with a module's style as sent, in words for a person, or null
 * when it may be saved: what the tidy-up would otherwise silently change. A
 * colour must be "#rrggbb"; every size whole pixels in range.
 */
export function siteModuleStyleProblem(value: unknown): string | null {
  if (value === undefined) return null;
  if (!value || typeof value !== 'object' || Array.isArray(value)) return "Its style was not readable.";
  const s = value as Record<string, unknown>;
  for (const [key, words] of [['background', 'background colour'], ['borderColor', 'border colour']] as const) {
    if (s[key] === undefined || (key === 'background' && s[key] === '')) continue;
    if (typeof s[key] !== 'string' || !HEX_COLOUR.test(s[key].trim().toLowerCase())) {
      return `The ${words} "${shown(String(s[key]))}" cannot be used. A colour is written as # and six digits or letters a to f, such as #1a2b3c.`;
    }
  }
  for (const { key, max, words } of STYLE_PIXELS) {
    const v = s[key];
    if (v === undefined) continue;
    if (typeof v !== 'number' || !Number.isInteger(v) || v < 0 || v > max) {
      return `The ${words} "${shown(String(v))}" cannot be used. It must be a whole number of pixels from 0 to ${max}.`;
    }
  }
  if (s.alignment !== undefined && !isModuleAlignment(s.alignment)) {
    return `"${shown(String(s.alignment))}" is not an alignment a module has. Choose ${SITE_MODULE_ALIGNMENTS.map((a) => a.label.toLowerCase()).join(', ').replace(/, ([^,]*)$/, ' or $1')}.`;
  }
  return null;
}

/**
 * A module's style as CSS property names (beside `siteSectionStyle`), for
 * every screen that draws a module: the editor, the device preview and the
 * public page. Empty when the module has no style, so it draws as before.
 */
export function siteModuleStyle(module: { style?: unknown }): {
  background?: string; borderStyle?: 'solid'; borderWidth?: number; borderColor?: string; borderRadius?: number;
  paddingTop?: number; paddingRight?: number; paddingBottom?: number; paddingLeft?: number;
  marginTop?: number; marginBottom?: number; textAlign?: SiteSectionAlignment;
} {
  const style = normalizeSiteModuleStyle(module.style);
  if (!style) return {};
  return {
    ...(style.background ? { background: style.background } : {}),
    ...(style.borderWidth > 0 ? { borderStyle: 'solid' as const, borderWidth: style.borderWidth, borderColor: style.borderColor } : {}),
    ...(style.borderRadius > 0 ? { borderRadius: style.borderRadius } : {}),
    paddingTop: style.paddingTop,
    paddingRight: style.paddingRight,
    paddingBottom: style.paddingBottom,
    paddingLeft: style.paddingLeft,
    marginTop: style.marginTop,
    marginBottom: style.marginBottom,
    ...(style.alignment !== 'section' ? { textAlign: style.alignment } : {}),
  };
}

// ── A column's style (WC-319) ──────────────────────────────────────────────
//
// Dane, 2026-12-02: "Style controls were added to the modules within the
// pods. Now add them to the containers around them." The pod is a section's
// column (cell), his answer on WC-319. A cell takes exactly a module's Style
// group, so its values pass the same tidy-up and the same checks.
//
// The rule when a section's layout changes: a style for a cell the new
// layout does not have is dropped (modules move to the first cell instead,
// but a style belongs to its column's box, and moving it would overwrite the
// first column's own). "Undo unsaved changes" brings it back before a save.

/**
 * Whatever is stored as a section's cell styles, tidied for `layout`: never
 * throws. Each cell's style goes through `normalizeSiteModuleStyle`; a cell
 * the layout does not have, or a style at the default, is dropped. Keys come
 * out in the layout's order. Undefined when nothing is left.
 */
export function normalizeSiteCellStyles(value: unknown, layout: SiteSectionLayout): SiteCellStyles | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
  const raw = value as Record<string, unknown>;
  const out: SiteCellStyles = {};
  for (const cell of siteSectionCells(layout)) {
    if (!Object.prototype.hasOwnProperty.call(raw, cell)) continue;
    const style = normalizeSiteModuleStyle(raw[cell]);
    if (style) out[cell] = style;
  }
  return Object.keys(out).length ? out : undefined;
}

/** A cell's whole style, the defaults filled in where it has none. */
export function siteCellStyleOf(section: Pick<SiteSection, 'cellStyles'>, cell: string): SiteModuleStyle {
  return siteModuleStyleOf({ style: section.cellStyles?.[cell] });
}

/** `section` with `change` made to cell `cell`'s style, tidied; a style back at the default is dropped, and so is an empty `cellStyles`. */
export function withSiteCellStyle<S extends SiteSection>(section: S, cell: string, change: Partial<SiteModuleStyle>): S {
  const { cellStyles: old, ...rest } = section;
  const style = normalizeSiteModuleStyle({ ...siteCellStyleOf(section, cell), ...change });
  const cellStyles = normalizeSiteCellStyles({ ...old, [cell]: style }, section.layout);
  return (cellStyles ? { ...rest, cellStyles } : rest) as S;
}

/** A section's cell styles for its new `layout` (the rule above): returns the section with any style for a missing cell dropped. */
export function siteCellStylesInLayout<S extends SiteSection>(section: S, layout: SiteSectionLayout): S {
  const { cellStyles: old, ...rest } = section;
  const cellStyles = normalizeSiteCellStyles(old, layout);
  return (cellStyles ? { ...rest, cellStyles } : rest) as S;
}

/**
 * What is wrong with a section's cell styles as sent, in words for a person,
 * or null when they may be saved: anything the tidy-up would otherwise
 * silently change. `layout` is the section's as sent (any value; an unknown
 * one is read as one column, as on read-back).
 */
export function siteCellStylesProblem(value: unknown, layout: unknown): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'object' || Array.isArray(value)) return 'Its column styles were not readable.';
  const cells = siteSectionCells(isLayout(layout) ? layout : 'single');
  for (const [cell, style] of Object.entries(value as Record<string, unknown>)) {
    if (!cells.includes(cell)) {
      return `It has a style for a column called "${shown(cell)}", which its layout does not have. Its columns are ${cells.map((c) => `"${c}"`).join(', ').replace(/, ([^,]*)$/, ' and $1')}.`;
    }
    const problem = siteModuleStyleProblem(style);
    if (problem) return `The ${cell === 'main' ? 'only' : cell === 'center' ? 'middle' : cell} column: ${problem}`;
  }
  return null;
}

/**
 * A cell's style as CSS property names (beside `siteSectionStyle` and
 * `siteModuleStyle`), for every screen that draws a cell: the editor, the
 * device preview and the public page. Empty when the cell has no style.
 */
export function siteCellStyle(section: Pick<SiteSection, 'cellStyles'>, cell: string): ReturnType<typeof siteModuleStyle> {
  return siteModuleStyle({ style: section.cellStyles?.[cell] });
}

/** One module in a section's cell, in core's own names. */
export type SiteModule =
  | (SiteModuleBase & { type: 'heading'; settings: SiteHeadingSettings })
  | (SiteModuleBase & { type: 'text'; settings: SiteTextSettings })
  | (SiteModuleBase & { type: 'image'; settings: SiteImageSettings })
  | (SiteModuleBase & { type: 'video'; settings: SiteVideoSettings })
  | (SiteModuleBase & { type: 'videoTable'; settings: SiteVideoTableSettings })
  | (SiteModuleBase & { type: 'button'; settings: SiteButtonSettings })
  | (SiteModuleBase & { type: 'leaderboard'; settings: SiteLeaderboardSettings })
  | (SiteModuleBase & { type: 'completed_tasks'; settings: SiteCompletedTasksSettings })
  | (SiteModuleBase & { type: 'working_tasks'; settings: SiteWorkingTasksSettings })
  | (SiteModuleBase & { type: 'latestMembers'; settings: SiteLatestMembersSettings })
  | (SiteModuleBase & { type: 'timeline'; settings: SiteTimelineSettings })
  | (SiteModuleBase & { type: 'poll'; settings: SitePollSettings })
  | (SiteModuleBase & { type: 'quiz'; settings: SiteQuizSettings })
  | (SiteModuleBase & { type: 'wordCloud'; settings: SiteWordCloudSettings });

const BUTTON_COLOR = '#214c71';
const BUTTON_TEXT_COLOR = '#ffffff';

function isModuleType(value: unknown): value is SiteModuleType {
  return SITE_MODULE_TYPES.some((t) => t.key === value);
}

function isHeadingLevel(value: unknown): value is SiteHeadingLevel {
  return SITE_HEADING_LEVELS.some((l) => l.key === value);
}

/** The words for a module type, for the editor ("Picture"). */
export function siteModuleLabel(type: SiteModuleType): string {
  return SITE_MODULE_TYPES.find((t) => t.key === type)?.label ?? type;
}

/**
 * A picture's address as it may be saved: "" when blank, the address when it
 * is a well-formed https: one, otherwise null (not allowed).
 */
export function siteImageUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const typed = raw.trim();
  if (typed === '') return '';
  if (typed.length > SITE_ADDRESS_MAX) return null;
  const href = safeHref(typed);
  // Checked again once encoded: "é" is stored as "%C3%A9", six characters.
  return href && href.startsWith('https:') && href.length <= SITE_ADDRESS_MAX ? href : null;
}

/**
 * Uploading a picture for a picture module (WC-251). The stored copy goes in
 * the public `site-images` bucket (visitors to a published page are not
 * signed in, so it is read without a link); only a role with Manage website
 * may add one. The bucket's own limits in
 * supabase/migrations/20261128140000_site_images.sql are these same values,
 * so the button and the bucket refuse the same files.
 */
export const SITE_IMAGES_BUCKET = 'site-images';
export const SITE_IMAGE_UPLOAD_TYPES = ['image/png', 'image/jpeg', 'image/gif', 'image/webp'] as const;
export const SITE_IMAGE_UPLOAD_MAX_BYTES = 5 * 1024 * 1024;

/**
 * Why a picked file cannot be uploaded as a picture, in plain words, or null
 * when it may: a png, jpeg, gif or webp of at most 5 MB, with a name.
 */
export function siteImageUploadProblem(file: { name: unknown; type: unknown; sizeBytes: unknown }): string | null {
  const name = typeof file.name === 'string' ? file.name.trim() : '';
  if (!name) return 'A picture needs a file name. Nothing was uploaded.';
  if (typeof file.type !== 'string' || !(SITE_IMAGE_UPLOAD_TYPES as readonly string[]).includes(file.type)) {
    return `"${name}" is not a picture WaveCenter can show. Upload a PNG, JPEG, GIF or WebP file. Nothing was uploaded.`;
  }
  if (typeof file.sizeBytes !== 'number' || !Number.isInteger(file.sizeBytes) || file.sizeBytes <= 0) {
    return `"${name}" is empty or its size could not be read. Nothing was uploaded.`;
  }
  if (file.sizeBytes > SITE_IMAGE_UPLOAD_MAX_BYTES) {
    // Rounded up, so a file only just over the cap never reads as "5.0 MB".
    const mb = Math.ceil((file.sizeBytes / (1024 * 1024)) * 10) / 10;
    return `"${name}" is ${mb.toFixed(1)} MB, and a picture can be at most 5 MB. Nothing was uploaded.`;
  }
  return null;
}

/**
 * Where a new picture is stored in the bucket: `<random id>/<file name>`,
 * awkward characters in the name replaced so it can never step into another
 * folder, and the random folder so two uploads never share an address.
 */
export function siteImagePath(randomId: string, name: string): string {
  // Cut to length first, so the cut can never leave a name starting with a dot.
  const safe = name.trim().replace(/[^A-Za-z0-9._-]+/g, '_').slice(-120).replace(/^\.+/, '_') || 'picture';
  return `${randomId}/${safe}`;
}

/**
 * The page's sections with picture module `moduleId`'s address set to `url`,
 * wherever that module now is (WC-251). An upload finishes after the manager
 * may have edited, moved or removed other things, so it is applied to the
 * page as it is then, never to the page as it was when the upload began: the
 * rest is returned untouched, and nothing changes when the module is gone,
 * is not a picture, or sits in a section locked to its original.
 */
export function withSiteImageUrl(sections: readonly SiteSection[], moduleId: string, url: string): SiteSection[] {
  const isIt = (m: SiteModule) => m.id === moduleId && m.type === 'image';
  return sections.map((s) => (isLinkedSiteSection(s) || !s.modules.some(isIt) ? s
    : { ...s, modules: s.modules.map((m) => (isIt(m) ? { ...m, settings: { ...m.settings, url } } as SiteModule : m)) }));
}

/**
 * The video a lookup or upload is for, as one string: a Video module's id, or
 * "<module id>/<video id>" for one video in a Video display table (WC-362). No
 * id holds a "/". A table's video is named by its own id, never its place in
 * the list, so an answer that lands after a reorder changes the right one.
 */
export function siteVideoTarget(moduleId: string, videoId?: string): string {
  return videoId ? `${moduleId}/${videoId}` : moduleId;
}

const isTableTarget = (target: string) => target.includes('/');

/** The video `target` names inside module `m`, or null. */
function videoIn(m: SiteModule, target: string): SiteVideoSettings | null {
  const [moduleId, videoId] = target.split('/');
  if (m.id !== moduleId) return null;
  if (!isTableTarget(target)) return m.type === 'video' ? m.settings : null;
  return m.type === 'videoTable' ? m.settings.videos.find((v) => v.id === videoId) ?? null : null;
}

/** The page's sections with video `target` changed, on the same terms as withSiteImageUrl. */
function withSiteVideoSettings(sections: readonly SiteSection[], target: string, change: (s: SiteVideoSettings) => SiteVideoSettings): SiteSection[] {
  const videoId = target.split('/')[1];
  return sections.map((s) => (isLinkedSiteSection(s) || !s.modules.some((m) => videoIn(m, target) !== null) ? s
    : { ...s, modules: s.modules.map((m) => {
      if (videoIn(m, target) === null) return m;
      if (m.type === 'video') return { ...m, settings: change(m.settings) };
      if (m.type !== 'videoTable') return m;
      const videos = m.settings.videos.map((v) => (v.id === videoId ? withoutDescription({ ...change(v), id: v.id }) : v));
      return { ...m, settings: { ...m.settings, videos } };
    }) }));
}

/**
 * The settings of video `target` (siteVideoTarget) in a section the manager can
 * edit, or null. A linked section carries its original's module ids, so an
 * unlinked copy on the same page can share one with it: the linked section is
 * passed over, as it is when a result is applied.
 */
export function siteVideoSettingsOn(sections: readonly SiteSection[], target: string): SiteVideoSettings | null {
  for (const s of sections) {
    if (isLinkedSiteSection(s)) continue;
    for (const m of s.modules) {
      const found = videoIn(m, target);
      if (found) return found;
    }
  }
  return null;
}

/** A finished upload (WC-361), applied to the page as it is when the upload lands. */
export function withSiteVideoUpload(sections: readonly SiteSection[], moduleId: string, got: SiteVideoFound): SiteSection[] {
  return withSiteVideoSettings(sections, moduleId, (s) => siteVideoUploaded(s, got));
}

/**
 * A YouTube lookup's answer (WC-361), applied to the page as it is when it
 * lands, and only while the module still shows the video it was asked about.
 */
export function withSiteVideoLookup(sections: readonly SiteSection[], moduleId: string, got: SiteVideoFound): SiteSection[] {
  return withSiteVideoSettings(sections, moduleId, (s) => {
    const now = siteVideoSource(s);
    return now?.kind === 'youtube' && now.id === got.from ? mergeSiteVideoFound(s, got) : s;
  });
}

/**
 * The page's sections with word-cloud module `moduleId`'s weights set from an
 * AI answer (WC-349). The answer arrives after the manager may have edited
 * anything, so it is applied to the page as it is then: a word gets its new
 * weight only when it is still there with the same id AND the same text it
 * was asked about; every other word, module and section is returned
 * untouched. Nothing changes when the module is gone, is not a word cloud,
 * or sits in a section locked to its original.
 */
export function withSiteWordCloudWeights(
  sections: readonly SiteSection[], moduleId: string,
  asked: readonly { id: string; text: string }[], weights: readonly number[],
): SiteSection[] {
  const isIt = (m: SiteModule) => m.id === moduleId && m.type === 'wordCloud';
  const fill = (words: readonly SiteWordCloudWord[]) => words.map((w) => {
    const at = asked.findIndex((a) => a.id === w.id && a.text === w.text);
    return at >= 0 && Number.isInteger(weights[at]) ? { ...w, weight: weights[at] } : w;
  });
  return sections.map((s) => (isLinkedSiteSection(s) || !s.modules.some(isIt) ? s
    : { ...s, modules: s.modules.map((m) => (m.type === 'wordCloud' && m.id === moduleId ? { ...m, settings: { ...m.settings, words: fill(m.settings.words) } } : m)) }));
}

/**
 * A picture upload or AI word-weight suggestion still running in the editor
 * (WC-364). A save answers with the sections as they were sent, so one that
 * lands while a save is on its way is lost; the editor holds saving for them.
 */
export type SiteLateAnswer = { n: number; moduleId: string; kind: 'picture' | 'weights' };

/**
 * The kinds of answer still wanted: those whose module is in a section the
 * manager can edit. One whose module was removed changes nothing when it lands.
 */
export function siteLateAnswersWaiting(sections: readonly SiteSection[], running: readonly SiteLateAnswer[]): SiteLateAnswer['kind'][] {
  const editable = new Set(sections.filter((s) => !isLinkedSiteSection(s)).flatMap((s) => s.modules.map((m) => m.id)));
  return [...new Set(running.filter((a) => editable.has(a.moduleId)).map((a) => a.kind))];
}

/**
 * `actorId` asks to upload a picture (WC-251). Throws a CoreError in plain
 * words when their role may not manage the website or the file is not one a
 * picture module may show; otherwise says where in the bucket it goes. The
 * bucket's own rules refuse the same, so a direct write is refused too.
 */
export async function planSiteImageUpload(
  deps: Pick<SitePageDeps, 'roles' | 'grants'>,
  change: { actorId: string; name: unknown; type: unknown; sizeBytes: unknown; randomId: string },
): Promise<{ path: string }> {
  if (!mayManageWebsite(await roleOf(deps.roles, change.actorId), deps.grants)) {
    throw new CoreError('Your role may not manage the website. Only a role with the Manage website permission can upload pictures. Nothing was uploaded.');
  }
  const problem = siteImageUploadProblem(change);
  if (problem) throw new CoreError(problem);
  return { path: siteImagePath(change.randomId, String(change.name)) };
}

/** `actorId` asks to upload a video (WC-361): as planSiteImageUpload, for an .mp4. */
export async function planSiteVideoUpload(
  deps: Pick<SitePageDeps, 'roles' | 'grants'>,
  change: { actorId: string; name: unknown; type: unknown; sizeBytes: unknown; randomId: string },
): Promise<{ path: string }> {
  if (!mayManageWebsite(await roleOf(deps.roles, change.actorId), deps.grants)) {
    throw new CoreError('Your role may not manage the website. Only a role with the Manage website permission can upload videos. Nothing was uploaded.');
  }
  const problem = siteVideoUploadProblem(change);
  if (problem) throw new CoreError(problem);
  return { path: siteVideoPath(change.randomId, String(change.name)) };
}

/**
 * A button's link as it may be saved: "" when blank; a WaveCenter address
 * ("/about", "/projects?x=1") as typed; a well-formed http: or https: address;
 * otherwise null (not allowed: `javascript:`, `data:`, `mailto:`, "//elsewhere").
 */
export function siteButtonHref(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const typed = raw.trim();
  if (typed === '') return '';
  if (typed.length > SITE_ADDRESS_MAX || /[\s\u0000-\u001f\u007f\\]/.test(typed)) return null;
  if (typed.startsWith('/')) return typed.startsWith('//') ? null : typed;
  const href = safeHref(typed);
  return href && (href.startsWith('https:') || href.startsWith('http:')) && href.length <= SITE_ADDRESS_MAX ? href : null;
}

/** Words kept as typed, line breaks and all: "\r\n" as "\n", trimmed, at most `max`. */
function body(value: unknown, max: number): string {
  return typeof value === 'string' ? value.replace(/\r\n?/g, '\n').trim().slice(0, max).trim() : '';
}

/**
 * A picture's width as it may be saved: whole percent from
 * SITE_IMAGE_WIDTH_MIN to 100; anything not a number is 100.
 */
export function siteImageWidth(value: unknown): number {
  const n = typeof value === 'number' ? value : typeof value === 'string' && value.trim() !== '' ? Number(value) : NaN;
  if (!Number.isFinite(n)) return 100;
  return Math.min(Math.max(Math.round(n), SITE_IMAGE_WIDTH_MIN), 100);
}

function settingsOf(type: SiteModuleType, value: unknown): SiteModule['settings'] {
  const s = value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
  switch (type) {
    case 'heading':
      return { text: text(s.text, SITE_HEADING_MAX), level: isHeadingLevel(s.level) ? s.level : 'h2', color: colour(s.color) };
    case 'text':
      return { body: body(s.body, SITE_TEXT_MAX) };
    case 'image':
      return { url: siteImageUrl(s.url) ?? '', alt: text(s.alt, SITE_IMAGE_ALT_MAX), width: siteImageWidth(s.width) };
    case 'video':
      return siteVideoSettings(s);
    case 'videoTable':
      return siteVideoTableSettings(s);
    case 'button':
      return {
        label: text(s.label, SITE_BUTTON_LABEL_MAX),
        href: siteButtonHref(s.href) ?? '',
        color: colour(s.color) || BUTTON_COLOR,
        textColor: colour(s.textColor) || BUTTON_TEXT_COLOR,
        newTab: s.newTab === true,
      };
    case 'leaderboard':
      // A heading never saved (an older module) takes the plain default; one cleared on purpose stays "".
      return { heading: s.heading === undefined ? SITE_LEADERBOARD_HEADING : text(s.heading, SITE_HEADING_MAX) };
    case 'completed_tasks':
      return { heading: s.heading === undefined ? SITE_COMPLETED_TASKS_HEADING : text(s.heading, SITE_HEADING_MAX) };
    case 'working_tasks':
      return { heading: s.heading === undefined ? SITE_WORKING_TASKS_HEADING : text(s.heading, SITE_HEADING_MAX) };
    case 'latestMembers':
      return { heading: s.heading === undefined ? SITE_LATEST_MEMBERS_HEADING : text(s.heading, SITE_HEADING_MAX) };
    case 'timeline':
      return {
        heading: s.heading === undefined ? SITE_TIMELINE_HEADING : text(s.heading, SITE_HEADING_MAX),
        timeframe: isTimelineTimeframe(s.timeframe) ? s.timeframe : 'all',
      };
    case 'poll':
      return pollSettings(s);
    case 'quiz':
      return siteQuizSettings(s);
    case 'wordCloud':
      return siteWordCloudSettings(s);
  }
}

const shown = (value: string) => (value.length > 60 ? `${value.slice(0, 57)}…` : value);

const isEntry = (m: unknown): m is Record<string, unknown> => Boolean(m) && typeof m === 'object' && !Array.isArray(m);

/**
 * Whatever is stored as a section's modules, as a well-formed list: never
 * throws. Anything but a list is no modules; an entry that is not an object,
 * or not one of the module types, is dropped. A cell the layout does not have
 * (the section's layout changed) becomes its first cell, so nothing is lost.
 * Every setting is checked: a picture address that is not https:, or a link
 * that is not allowed, is cleared; anything else not allowed takes its plain
 * default. An id missing or badly formed is replaced with "module-<n>". One
 * already in `taken` (the page's ids so far) takes an end of its own and
 * still names the id it came from (`repeatedModuleId`, told apart by
 * `sectionId`). Every id is added to `taken`.
 */
export function normalizeSiteModules(value: unknown, layout: SiteSectionLayout, taken: Set<string> = new Set(), sectionId = ''): SiteModule[] {
  if (!Array.isArray(value)) return [];
  const cells = siteSectionCells(layout);
  const entries = value.filter(isEntry).filter((m) => isModuleType(m.type));
  const kept = entries.map((m) => (typeof m.id === 'string' && SECTION_ID.test(m.id) && !taken.has(m.id) ? (taken.add(m.id), m.id) : null));
  let n = 0;
  return entries.map((m, i) => {
    let id = kept[i];
    if (id === null) {
      if (typeof m.id === 'string' && SECTION_ID.test(m.id)) id = repeatedModuleId(m.id, sectionId, taken);
      else do id = `module-${++n}`; while (taken.has(id));
      taken.add(id);
    }
    const type = m.type as SiteModuleType;
    const cell = typeof m.cell === 'string' && cells.includes(m.cell) ? m.cell : cells[0];
    const style = normalizeSiteModuleStyle(m.style);
    return { id, type, cell, settings: settingsOf(type, m.settings), ...(style ? { style } : {}) } as SiteModule;
  });
}

/**
 * The modules of a section whose layout is now `layout`: each module in a
 * cell the layout does not have moves to its first cell, as on read-back
 * (normalizeSiteModules), so changing a layout never hides a module.
 * Returns the same list when nothing moves.
 */
export function siteModulesInLayout(modules: readonly SiteModule[], layout: SiteSectionLayout): SiteModule[] {
  const cells = siteSectionCells(layout);
  if (modules.every((m) => cells.includes(m.cell))) return modules as SiteModule[];
  return modules.map((m) => (cells.includes(m.cell) ? m : { ...m, cell: cells[0] }));
}


/** Every kind of module there is, named in a sentence: "heading, text, … or word cloud". */
function moduleKindsInWords(): string {
  const names = SITE_MODULE_TYPES.map((t) => t.label.toLowerCase());
  return `${names.slice(0, -1).join(', ')} or ${names[names.length - 1]}`;
}

/**
 * What is wrong with one module as typed, in words for a person, or null when
 * it may be saved. Only what the tidy-up would otherwise silently clear is
 * named: a picture address that is not https:, a link that is not allowed,
 * or a kind of module WaveCenter does not have.
 */
export function siteModuleProblem(module: unknown): string | null {
  if (!isEntry(module)) return 'A module was not readable.';
  if (!isModuleType(module.type)) return `"${shown(String(module.type))}" is not a kind of module WaveCenter has (${moduleKindsInWords()}).`;
  const s = isEntry(module.settings) ? module.settings : {};
  if (module.type === 'image' && s.url !== undefined && siteImageUrl(s.url) === null) {
    return `The picture address "${shown(String(s.url))}" cannot be used. A picture's address must be a secure web address, starting with https://.`;
  }
  if (module.type === 'button' && s.href !== undefined && siteButtonHref(s.href) === null) {
    return `The button link "${shown(String(s.href))}" cannot be used. A button may link to a web address starting with https:// or http://, or to a WaveCenter page such as /about.`;
  }
  const styleProblem = siteModuleStyleProblem(module.style);
  if (styleProblem) return styleProblem;
  if (module.type === 'video') return siteVideoProblem(s);
  if (module.type === 'videoTable') return siteVideoTableProblem(s);
  if (module.type === 'poll') return pollProblem(s);
  if (module.type === 'quiz') return siteQuizProblem(s);
  if (module.type === 'wordCloud') return siteWordCloudProblem(s);
  if (module.type === 'timeline' && s.timeframe !== undefined && !isTimelineTimeframe(s.timeframe)) {
    return `"${shown(String(s.timeframe))}" is not a timeframe the timeline slider has. Choose ${SITE_TIMELINE_TIMEFRAMES.map((t) => t.label).join(', ').replace(/, ([^,]*)$/, ' or $1')}.`;
  }
  return null;
}

/** The first problem with any module in these sections as sent, naming where it is, or null. */
export function siteModulesProblem(sections: unknown): string | null {
  if (!Array.isArray(sections)) return null;
  for (const [i, s] of sections.entries()) {
    if (!isEntry(s)) continue;
    const cellProblem = siteCellStylesProblem(s.cellStyles, s.layout);
    if (cellProblem) return `Section ${i + 1}: ${cellProblem}`;
    if (s.modules === undefined) continue;
    if (!Array.isArray(s.modules)) return `Section ${i + 1}'s modules must be a list.`;
    for (const [j, m] of s.modules.entries()) {
      const problem = siteModuleProblem(m);
      if (problem) return `Section ${i + 1}, module ${j + 1}: ${problem}`;
    }
  }
  return null;
}

/** A fresh module id, unlike any on the page. */
export function newSiteModuleId(sections: readonly { modules: readonly { id: string }[] }[] = []): string {
  const taken = new Set(sections.flatMap((s) => s.modules.map((m) => m.id)));
  for (;;) {
    const id = `module-${globalThis.crypto.randomUUID().slice(0, 8)}`;
    if (!taken.has(id)) return id;
  }
}

/** A new module of `type` in `cell`, with its plain starting settings and an id unlike any on the page. */
export function newSiteModule(type: SiteModuleType, cell: string, sections: readonly { modules: readonly { id: string }[] }[] = []): SiteModule {
  const id = newSiteModuleId(sections);
  switch (type) {
    case 'heading':
      return { id, cell, type, settings: { text: 'New heading', level: 'h2', color: '' } };
    case 'text':
      return { id, cell, type, settings: { body: '' } };
    case 'image':
      return { id, cell, type, settings: { url: '', alt: '', width: 100 } };
    case 'video':
      return { id, cell, type, settings: newSiteVideoSettings() };
    case 'videoTable':
      return { id, cell, type, settings: newSiteVideoTableSettings() };
    case 'button':
      return { id, cell, type, settings: { label: 'Button', href: '', color: BUTTON_COLOR, textColor: BUTTON_TEXT_COLOR, newTab: false } };
    case 'leaderboard':
      return { id, cell, type, settings: { heading: SITE_LEADERBOARD_HEADING } };
    case 'completed_tasks':
      return { id, cell, type, settings: { heading: SITE_COMPLETED_TASKS_HEADING } };
    case 'working_tasks':
      return { id, cell, type, settings: { heading: SITE_WORKING_TASKS_HEADING } };
    case 'latestMembers':
      return { id, cell, type, settings: { heading: SITE_LATEST_MEMBERS_HEADING } };
    case 'timeline':
      return { id, cell, type, settings: { heading: SITE_TIMELINE_HEADING, timeframe: 'all' } };
    case 'poll':
      return { id, cell, type, settings: newPollSettings() };
    case 'quiz':
      return { id, cell, type, settings: newSiteQuizSettings() };
    case 'wordCloud':
      return { id, cell, type, settings: newSiteWordCloudSettings() };
  }
}

// ── What the Latest members module shows a visitor (WC-263) ─────────────
// Read on the server when the page is drawn, with the visitor's own session,
// and decided here first, as the Leaderboard module's is (leaderboardTopAccess
// in core/leaderboard.ts). It shows what Home's Latest members box shows.

/** One member in the Latest members module: only what their profile lets other members see. */
export interface SiteLatestMember {
  memberId: string;
  /** Null when their profile is private. */
  avatar: string | null;
  /** Set only when their profile is public and has a name. */
  displayName: string | null;
  joinedAt: string;
}

/**
 * What a Latest members module has to draw:
 * - `signed-out`: the visitor is not signed in, so only a note to sign in, no names;
 * - `not-allowed`: their role may not see the members (no "View members"), named in words;
 * - `rows`: the newest members, newest first, at most LATEST_MEMBERS, maybe none;
 * - `failed`: something could not be read or checked, in plain words.
 */
export type SiteLatestMembers =
  | { kind: 'signed-out' }
  | { kind: 'not-allowed'; roleName: string }
  | { kind: 'rows'; members: SiteLatestMember[] }
  | { kind: 'failed'; problem: string };

/** What is known about the visitor when the module is drawn. */
export interface LatestMembersVisitor {
  signedIn: boolean;
  /** The sign-in check itself errored, so whether they are signed in is unknown. */
  checkFailed: boolean;
  /** Their role, or null when it was not read or could not be read. Only looked at once signed in. */
  role: RoleKey | null;
  /** The database's grants when they could be read; the starting ones otherwise, which the database repeats. */
  grants?: Readonly<Record<string, readonly string[]>>;
}

/**
 * Whether the Latest members module may read the members for this visitor,
 * and if not, why, in this order:
 * - `no-database`: this copy has no database settings;
 * - `check-failed`: the sign-in check errored. They may well be signed in, so
 *   the module says the check failed, never "Sign in";
 * - `signed-out`: the check worked and they are not signed in: nothing is read;
 * - `role-failed`: signed in, but their role could not be read;
 * - `not-allowed`: their role does not have "View members" (member.read), as on Home;
 * - `read`: read the members.
 */
export function latestMembersAccess(
  visitor: LatestMembersVisitor,
  hasDatabase: boolean,
): 'no-database' | 'check-failed' | 'signed-out' | 'role-failed' | 'not-allowed' | 'read' {
  if (!hasDatabase) return 'no-database';
  if (visitor.checkFailed) return 'check-failed';
  if (!visitor.signedIn) return 'signed-out';
  if (visitor.role === null) return 'role-failed';
  if (!mayDo(visitor.role, 'member.read', visitor.grants)) return 'not-allowed';
  return 'read';
}

// ── The public page (WC-210) ────────────────────────────────────────────
// A published page shows to anyone at `/site/<address>`. Row-level security
// already hides drafts from a visitor, but a member with Manage website can
// read drafts too, so the public screen asks core as well: only a published
// page at exactly this address is shown, to everyone alike.

/** Where a page shows to the public. */
export function sitePagePath(slug: string): string {
  return `/site/${slug}`;
}

/** The page to show at `slug`, or null: a draft, another address or no page at all shows "no such page". */
export function publicSitePage(page: SitePage | null | undefined, slug: string): SitePage | null {
  if (!page || !isSitePageSlug(slug)) return null;
  return page.isPublished && page.slug === slug ? page : null;
}

/** How a section is laid out, in CSS property names, for every screen that draws one. */
export function siteSectionStyle(section: SiteSection): {
  gridTemplateColumns: string; textAlign: SiteSectionAlignment; marginTop: number; marginBottom: number; background?: string;
} {
  return {
    gridTemplateColumns: siteSectionGrid(section.layout),
    textAlign: section.alignment,
    marginTop: section.marginTop,
    marginBottom: section.marginBottom,
    ...(section.background ? { background: section.background } : {}),
  };
}

/**
 * Whether a module draws anything on a live page. A heading or text with no
 * words, or a picture with no usable address, draws nothing there (the
 * editor names what is missing instead); a button, a leaderboard, a
 * Recently completed tasks module, a Latest members module and a Timeline
 * slider always draw
 * (each says in words when it has nothing to show).
 * SiteModuleView asks this, so the two never disagree.
 */
export function siteModuleDrawsLive(module: SiteModule): boolean {
  switch (module.type) {
    case 'heading':
      return module.settings.text.trim() !== '';
    case 'text':
      return module.settings.body.trim() !== '';
    case 'image':
      return Boolean(siteImageUrl(module.settings.url));
    case 'video':
      return siteVideoSource(module.settings) !== null;
    case 'videoTable':
      return siteVideoTableShown(module.settings).length > 0;
    case 'button':
    case 'leaderboard':
    case 'completed_tasks':
    case 'working_tasks':
    case 'latestMembers':
    case 'timeline':
    case 'poll':
    case 'quiz':
      return true;
    case 'wordCloud':
      return module.settings.words.some((x) => x.text.trim() !== '');
  }
}

/**
 * Whether a page shows anything to a visitor: some section holds a module
 * that draws live. A page with no sections, or only empty ones, says
 * "nothing on it yet" instead of a blank screen (rule 7).
 */
export function sitePageHasContent(sections: readonly SiteSection[]): boolean {
  return sections.some((s) => s.modules.some(siteModuleDrawsLive));
}

// ---------------------------------------------------------------------------
// Screen widths (WC-211): phone, tablet and desktop
//
// A section can be hidden on a phone or on a desktop, and its columns can
// stack on a phone. What counts as a phone or a desktop is the width of the
// page itself, not of the browser window: the page is a CSS container
// (`.site-page` in app/globals.css) and the rules are container queries at
// these same numbers. So the editor's preview, a box 390 pixels wide, gets
// exactly the rules a visitor's phone gets, with no copy of them to drift
// (StarCaster's lesson, builder-device-preview.tsx: a narrow box in a wide
// window never matches a window-width rule). A test holds the CSS to these
// numbers.

/** The widest page, in CSS pixels, that counts as a phone. */
export const SITE_PHONE_MAX_WIDTH = 639;
/** The narrowest page, in CSS pixels, that counts as a desktop. Between the two is a tablet. */
export const SITE_DESKTOP_MIN_WIDTH = 960;

/** The screens the editor previews, in the order it offers them, each at a typical width (StarCaster's sizes; desktop a common laptop). */
export const SITE_DEVICES = [
  { key: 'phone', label: 'Phone', width: 390 },
  { key: 'tablet', label: 'Tablet', width: 820 },
  { key: 'desktop', label: 'Desktop', width: 1280 },
] as const;

export type SiteDevice = (typeof SITE_DEVICES)[number]['key'];

/** Whether a section is drawn on this screen: a tablet shows every section. */
export function siteSectionShowsOn(section: SiteSection, device: SiteDevice): boolean {
  if (device === 'phone') return !section.hideOnPhone;
  if (device === 'desktop') return !section.hideOnDesktop;
  return true;
}

/** The class names that carry a section's per-screen settings to the CSS. */
export function siteSectionClasses(section: SiteSection): string[] {
  return [
    ...(section.hideOnPhone ? ['site-hide-phone'] : []),
    ...(section.hideOnDesktop ? ['site-hide-desktop'] : []),
    ...(section.stackOnPhone ? ['site-stack-phone'] : []),
  ];
}

/** Whether a page shows anything on this screen (rule 7: the preview names an empty screen rather than drawing a blank). */
export function sitePageHasContentOn(sections: readonly SiteSection[], device: SiteDevice): boolean {
  return sitePageHasContent(sections.filter((s) => siteSectionShowsOn(s, device)));
}
