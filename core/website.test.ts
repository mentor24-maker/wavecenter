import type { SiteQuizKey, SiteQuizKeyStore } from './siteQuizzes.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ROLES } from './members.ts';
import { MemoryMemberRoleStore } from './memoryMemberRoleStore.ts';
import { MemoryEngagementStore } from './memoryEngagementStore.ts';
import { MemorySitePageStore } from './memorySitePageStore.ts';
import { MemorySiteSavedSectionStore } from './memorySiteSavedSectionStore.ts';
import {
  SITE_PAGE_NAME_MAX, SITE_PAGE_SLUG_MAX, SITE_SECTIONS_BYTES_MAX, SITE_SECTIONS_MAX, SITE_SECTION_LAYOUTS, SITE_SECTION_TITLE_MAX,
  addSitePage, changeSitePage, deleteSitePage, isSitePageSlug, jsonbText, mayManageWebsite, newSiteSection, normalizeSiteSections,
  saveSitePageSections, sitePageSlug, siteSectionCells, siteSectionChanges, siteSectionGrid, siteSectionsBytes, sortSitePages,
  SITE_SAVED_SECTION_BYTES_MAX, SITE_SAVED_SECTION_NAME_MAX, changeSavedSection, insertSavedSection, isLinkedSiteSection,
  normalizeSavedSectionContent, pagesFollowing, resolveSiteSections, saveReusableSection, sortSavedSections, unlinkSiteSection, unlinkSiteSectionOnPage, type SiteSavedSection,
  copyFollowersOf, deleteSavedSection, deleteSavedSectionForEditor, openSiteSectionsForEditor, renameSavedSection, homeSitePage, setSiteHomePage,
  SITE_ADDRESS_MAX, SITE_HEADING_MAX, SITE_IMAGE_WIDTH_MIN, SITE_TEXT_MAX, newSiteModule, normalizeSiteModules, siteButtonHref, siteImageUrl, siteImageWidth, siteModuleProblem, siteModulesInLayout, siteModulesProblem,
  publicSitePage, sitePageHasContent, sitePagePath, siteModuleDrawsLive, siteSectionStyle,
  SITE_DESKTOP_MIN_WIDTH, SITE_DEVICES, SITE_PHONE_MAX_WIDTH, sitePageHasContentOn, siteSectionClasses, siteSectionShowsOn,
  SITE_IMAGES_BUCKET, SITE_IMAGE_UPLOAD_MAX_BYTES, SITE_IMAGE_UPLOAD_TYPES, planSiteImageUpload, siteImagePath, siteImageUploadProblem, withSiteImageUrl, withSiteWordCloudWeights, siteLateAnswersWaiting,
  SITE_COMPLETED_TASKS_HEADING, SITE_WORKING_TASKS_HEADING, SITE_LATEST_MEMBERS_HEADING, SITE_LEADERBOARD_HEADING, SITE_MODULE_TYPES, latestMembersAccess,
  SITE_MODULE_ALIGNMENTS, SITE_MODULE_BORDER_MAX, SITE_MODULE_RADIUS_MAX, SITE_MODULE_SPACE_MAX, SITE_MODULE_STYLE_DEFAULT,
  normalizeSiteModuleStyle, siteModuleStyle, siteModuleStyleOf, siteModuleStyleProblem, withSiteModuleStyle,
  normalizeSiteCellStyles, siteCellStyle, siteCellStyleOf, siteCellStylesInLayout, siteCellStylesProblem, withSiteCellStyle,
  SITE_TIMELINE_HEADING, SITE_TIMELINE_TIMEFRAMES, siteTimelineKeeps, siteTimelineSince, siteTimelineTimeframeLabel, type SiteModule, type SitePage, type SitePageDeps, type SiteSection,
} from './website.ts';

const TOOL = 'wavecenter';

function setup(ledger: MemoryEngagementStore | null = null): SitePageDeps & { pages: MemorySitePageStore; roles: MemoryMemberRoleStore } {
  const roles = new MemoryMemberRoleStore();
  roles.rows.set('dane', { role: 'admin', tool: 'migration' });
  roles.rows.set('eddie', { role: 'editor', tool: TOOL });
  roles.rows.set('vee', { role: 'viewer', tool: TOOL });
  return { pages: new MemorySitePageStore(ledger), roles };
}

const refused = (p: Promise<unknown>) => p.then(() => 'saved', (e: Error) => e.message);

test('only an admin manages the website at the start; the database grants decide after that', () => {
  assert.deepEqual(ROLES.filter((r) => mayManageWebsite(r.key)).map((r) => r.key), ['admin']);
  assert.equal(mayManageWebsite(null), false);
  assert.equal(mayManageWebsite('editor', { editor: ['site.edit'] }), true);
  assert.equal(mayManageWebsite('admin', { admin: ['home.edit'] }), false);
});

test('the migration turns on row-level security and checks the same limits core does', () => {
  const sql = readFileSync(new URL('../supabase/migrations/20261124120000_site_pages.sql', import.meta.url), 'utf8');
  assert.match(sql, /create table if not exists public\.site_pages/);
  assert.match(sql, /alter table public\.site_pages enable row level security/);
  assert.match(sql, new RegExp(`between 1 and ${SITE_PAGE_NAME_MAX}\\)`));
  assert.match(sql, new RegExp(`length\\(slug\\) <= ${SITE_PAGE_SLUG_MAX} and slug ~ '\\^\\[a-z0-9\\]\\+\\(-\\[a-z0-9\\]\\+\\)\\*\\$'`));
  assert.match(sql, /private\.may\('site\.edit'\)/);
  assert.match(sql, /is_published\s+boolean\s+not null default false/);
});

test('an address is made from a name: lower case, single hyphens, "page" when nothing is left', () => {
  assert.equal(sitePageSlug('About Us!'), 'about-us');
  assert.equal(sitePageSlug('  --The  DEO -- Whitepaper  '), 'the-deo-whitepaper');
  assert.equal(sitePageSlug('¿¡!'), 'page');
  assert.equal(sitePageSlug('a'.repeat(79) + ' b'), 'a'.repeat(79));
  for (const good of ['test', 'about-us', 'v2', 'a-1-b']) assert.equal(isSitePageSlug(good), true, good);
  for (const bad of ['', 'About', 'about us', '-about', 'about-', 'a--b', 'a/b', 'x'.repeat(81), null]) assert.equal(isSitePageSlug(bad), false, String(bad));
});

test('an admin makes a draft page with a name and an address, naming the tool', async () => {
  const deps = setup();
  const page = await addSitePage(deps, { actorId: 'dane', name: '  Test  ', slug: ' test ' }, TOOL);
  assert.equal(page.name, 'Test');
  assert.equal(page.slug, 'test');
  assert.equal(page.isPublished, false);
  assert.equal(page.tool, TOOL);
  assert.equal(deps.pages.rows.length, 1);
});

test('a blank address is made from the name, and a leading slash or capitals are forgiven', async () => {
  const deps = setup();
  assert.equal((await addSitePage(deps, { actorId: 'dane', name: 'Join the DEO' }, TOOL)).slug, 'join-the-deo');
  assert.equal((await addSitePage(deps, { actorId: 'dane', name: 'Contact', slug: '/Contact' }, TOOL)).slug, 'contact');
});

test('an address already used is refused in plain words, and nothing is saved', async () => {
  const deps = setup();
  await addSitePage(deps, { actorId: 'dane', name: 'Test', slug: 'test' }, TOOL);
  assert.equal(await refused(addSitePage(deps, { actorId: 'dane', name: 'Another', slug: 'test' }, TOOL)),
    'The address "test" is already used by the page "Test". Pick another address.');
  assert.equal(deps.pages.rows.length, 1);
});

test('a role without Manage website cannot make a page', async () => {
  const deps = setup();
  for (const who of ['eddie', 'vee']) {
    assert.match(await refused(addSitePage(deps, { actorId: who, name: 'Test', slug: 'test' }, TOOL)), /may not manage the website/);
  }
  assert.equal(deps.pages.rows.length, 0);
  deps.grants = { editor: ['site.edit'] };
  assert.equal((await addSitePage(deps, { actorId: 'eddie', name: 'Test' }, TOOL)).slug, 'test');
});

test('a blank or long name, a badly formed address and a missing tool are refused', async () => {
  const deps = setup();
  assert.match(await refused(addSitePage(deps, { actorId: 'dane', name: ' \n ' }, TOOL)), /needs a name/);
  assert.match(await refused(addSitePage(deps, { actorId: 'dane', name: 'x'.repeat(81) }, TOOL)), /at most 80 characters/);
  assert.match(await refused(addSitePage(deps, { actorId: 'dane', name: 'Test', slug: 'about us' }, TOOL)), /"about us" cannot be a page's address/);
  assert.match(await refused(addSitePage(deps, { actorId: 'dane', name: 'Test', slug: 'a--b' }, TOOL)), /cannot be a page's address/);
  assert.match(await refused(addSitePage(deps, { actorId: 'dane', name: 'Test' }, ' ')), /must name the tool/);
  assert.equal(deps.pages.rows.length, 0);
});

test('a save that did not stick says so (rule 6)', async () => {
  const deps = setup();
  deps.pages.failNextSave = true;
  assert.equal(await refused(addSitePage(deps, { actorId: 'dane', name: 'Test' }, TOOL)), 'The page did not save. Nothing was made; try again.');
});

test('pages sort A to Z by name, ignoring capitals', () => {
  const at = '2026-11-23T00:00:00Z';
  const page = (name: string, slug: string) => ({ id: slug, name, slug, isPublished: false, isHome: false, createdBy: null, tool: TOOL, createdAt: at, updatedAt: at, sections: [] });
  assert.deepEqual(sortSitePages([page('beta', 'b'), page('Alpha', 'a2'), page('alpha', 'a1')]).map((p) => p.slug), ['a1', 'a2', 'b']);
});

// WC-207: changing, publishing and deleting a page.

async function withPages() {
  const deps = setup();
  const test1 = await addSitePage(deps, { actorId: 'dane', name: 'Test', slug: 'test' }, TOOL);
  const about = await addSitePage(deps, { actorId: 'dane', name: 'About us' }, TOOL);
  return { deps, test1, about };
}

test('the edit migration grants change and delete to a website manager only, and stamps the change time', () => {
  const sql = readFileSync(new URL('../supabase/migrations/20261124130000_site_pages_edit.sql', import.meta.url), 'utf8');
  assert.match(sql, /grant update \(name, slug, is_published\) on public\.site_pages to authenticated/);
  assert.match(sql, /grant delete on public\.site_pages to authenticated/);
  assert.match(sql, /for update to authenticated\s+using \(\(select private\.may\('site\.edit'\)\)\)\s+with check \(\(select private\.may\('site\.edit'\)\)\)/);
  assert.match(sql, /for delete to authenticated using \(\(select private\.may\('site\.edit'\)\)\)/);
  assert.match(sql, /new\.updated_at := now\(\)/);
});

test('an admin renames a page and gives it a new address, read back', async () => {
  const { deps, test1 } = await withPages();
  const saved = await changeSitePage(deps, { actorId: 'dane', id: test1.id, name: '  Our   test ', slug: ' /Our-Test ' }, TOOL);
  assert.equal(saved.name, 'Our test');
  assert.equal(saved.slug, 'our-test');
  assert.equal(saved.isPublished, false);
  assert.equal(deps.pages.rows.find((p) => p.id === test1.id)?.slug, 'our-test');
});

test('a blank address keeps the page its own, and keeping the same address is not "taken"', async () => {
  const { deps, test1 } = await withPages();
  assert.equal((await changeSitePage(deps, { actorId: 'dane', id: test1.id, name: 'Renamed', slug: '  ' }, TOOL)).slug, 'test');
  assert.equal((await changeSitePage(deps, { actorId: 'dane', id: test1.id, slug: 'test' }, TOOL)).slug, 'test');
});

test('publishing a page and taking it back to a draft each save', async () => {
  const { deps, test1 } = await withPages();
  assert.equal((await changeSitePage(deps, { actorId: 'dane', id: test1.id, isPublished: true }, TOOL)).isPublished, true);
  assert.equal(deps.pages.rows.find((p) => p.id === test1.id)?.isPublished, true);
  assert.equal((await changeSitePage(deps, { actorId: 'dane', id: test1.id, isPublished: false }, TOOL)).isPublished, false);
});

test('an address another page uses is refused in plain words, and nothing changes', async () => {
  const { deps, test1 } = await withPages();
  assert.equal(await refused(changeSitePage(deps, { actorId: 'dane', id: test1.id, slug: 'about-us' }, TOOL)),
    'The address "about-us" is already used by the page "About us". Pick another address.');
  assert.equal(deps.pages.rows.find((p) => p.id === test1.id)?.slug, 'test');
});

test('a blank or long name, a badly formed address, a missing page or tool are refused when changing', async () => {
  const { deps, test1 } = await withPages();
  assert.match(await refused(changeSitePage(deps, { actorId: 'dane', id: test1.id, name: ' ' }, TOOL)), /needs a name/);
  assert.match(await refused(changeSitePage(deps, { actorId: 'dane', id: test1.id, name: 'x'.repeat(81) }, TOOL)), /at most 80 characters/);
  assert.match(await refused(changeSitePage(deps, { actorId: 'dane', id: test1.id, slug: 'a b' }, TOOL)), /"a b" cannot be a page's address/);
  assert.match(await refused(changeSitePage(deps, { actorId: 'dane', id: 'nope', name: 'X' }, TOOL)), /was not found/);
  assert.match(await refused(changeSitePage(deps, { actorId: 'dane', id: test1.id, name: 'X' }, '')), /must name the tool/);
  assert.match(await refused(changeSitePage(deps, { actorId: 'dane', id: test1.id, isPublished: 'yes' as unknown as boolean }, TOOL)), /published or a draft/);
  assert.equal(deps.pages.rows.find((p) => p.id === test1.id)?.name, 'Test');
});

test('a change that did not stick says so (rule 6)', async () => {
  const { deps, test1 } = await withPages();
  deps.pages.failNextSave = true;
  assert.equal(await refused(changeSitePage(deps, { actorId: 'dane', id: test1.id, isPublished: true }, TOOL)),
    'The change did not save. The page is as it was; try again.');
});

test('an admin deletes a page; a delete that did not stick says so; a page already gone says so', async () => {
  const { deps, test1, about } = await withPages();
  assert.equal((await deleteSitePage(deps, { actorId: 'dane', id: test1.id }, TOOL)).id, test1.id);
  assert.deepEqual(deps.pages.rows.map((p) => p.id), [about.id]);
  assert.match(await refused(deleteSitePage(deps, { actorId: 'dane', id: test1.id }, TOOL)), /already have been deleted/);
  deps.pages.failNextSave = true;
  assert.equal(await refused(deleteSitePage(deps, { actorId: 'dane', id: about.id }, TOOL)),
    'The page "About us" was not deleted. It is still there; try again.');
  assert.equal(deps.pages.rows.length, 1);
});

test('a role without Manage website cannot change, publish or delete a page', async () => {
  const { deps, test1 } = await withPages();
  for (const who of ['eddie', 'vee']) {
    assert.match(await refused(changeSitePage(deps, { actorId: who, id: test1.id, name: 'Mine' }, TOOL)), /may not manage the website.*change pages/);
    assert.match(await refused(changeSitePage(deps, { actorId: who, id: test1.id, isPublished: true }, TOOL)), /may not manage the website/);
    assert.match(await refused(deleteSitePage(deps, { actorId: who, id: test1.id }, TOOL)), /may not manage the website.*delete pages/);
  }
  assert.deepEqual(deps.pages.rows.find((p) => p.id === test1.id), test1);
  assert.equal(deps.pages.rows.length, 2);
});

const scored = (ledger: MemoryEngagementStore, kind: string) => ledger.rows.filter((e) => e.kind === kind).map((e) => [e.memberId, e.points, e.tool, e.taskId]);

test('making a page records one engagement for its maker, naming the tool; a refused or failed one, or a service-key one, records none', async () => {
  const ledger = new MemoryEngagementStore();
  const worth = (await ledger.rules()).find((r) => r.kind === 'made_a_page')!.points;
  assert.equal(worth, 1);
  const deps = setup(ledger);
  deps.pages.signedIn = 'dane';

  // Refused: by role, a blank name, a bad or taken address, a blank tool. Nothing is recorded.
  deps.pages.signedIn = 'vee';
  assert.match(await refused(addSitePage(deps, { actorId: 'vee', name: 'Viewer page' }, TOOL)), /may not manage the website/);
  deps.pages.signedIn = 'dane';
  await addSitePage(deps, { actorId: 'dane', name: 'First' }, 'page-tool');
  assert.match(await refused(addSitePage(deps, { actorId: 'dane', name: 'Again', slug: 'first' }, TOOL)), /already used/);
  assert.match(await refused(addSitePage(deps, { actorId: 'dane', name: '  ' }, TOOL)), /needs a name/);
  assert.match(await refused(addSitePage(deps, { actorId: 'dane', name: 'Bad', slug: 'a b' }, TOOL)), /cannot be a page's address/);
  assert.match(await refused(addSitePage(deps, { actorId: 'dane', name: 'No tool' }, ' ')), /tool/i);
  // The made one: one engagement for its maker, at the rule's points, naming the tool.
  assert.deepEqual(scored(ledger, 'made_a_page'), [['dane', worth, 'page-tool', null]]);

  // A save that did not stick records nothing.
  deps.pages.failNextSave = true;
  assert.match(await refused(addSitePage(deps, { actorId: 'dane', name: 'Lost' }, TOOL)), /did not save/);
  assert.equal(scored(ledger, 'made_a_page').length, 1);

  // If the engagement cannot be written, the page is not saved either.
  ledger.failInsert = true;
  await assert.rejects(addSitePage(deps, { actorId: 'dane', name: 'Unscored' }, TOOL), /ledger is down/);
  ledger.failInsert = false;
  assert.deepEqual(deps.pages.rows.map((p) => p.slug), ['first']);

  // A service-key write (nobody signed in) saves the page and scores nothing.
  deps.pages.signedIn = null;
  await addSitePage(deps, { actorId: 'dane', name: 'By key' }, TOOL);
  assert.equal(deps.pages.rows.length, 2);
  assert.equal(scored(ledger, 'made_a_page').length, 1);
});

test('publishing a draft page records one engagement for the member who published it, naming the tool; a rename, a refused or failed one, or a service-key one, records none', async () => {
  const ledger = new MemoryEngagementStore();
  const worth = (await ledger.rules()).find((r) => r.kind === 'published_a_page')!.points;
  assert.equal(worth, 1);
  const deps = setup(ledger);
  deps.pages.signedIn = 'dane';
  const page = await addSitePage(deps, { actorId: 'dane', name: 'About' }, TOOL);
  const published = () => scored(ledger, 'published_a_page');

  // A change that does not publish, or a refused one, records nothing.
  await changeSitePage(deps, { actorId: 'dane', id: page.id, name: 'About us' }, TOOL);
  await changeSitePage(deps, { actorId: 'dane', id: page.id, isPublished: false }, TOOL);
  assert.match(await refused(changeSitePage(deps, { actorId: 'vee', id: page.id, isPublished: true }, TOOL)), /may not manage the website/);
  assert.match(await refused(changeSitePage(deps, { actorId: 'dane', id: page.id, isPublished: true }, ' ')), /tool/i);
  deps.pages.failNextSave = true;
  assert.match(await refused(changeSitePage(deps, { actorId: 'dane', id: page.id, isPublished: true }, TOOL)), /did not save/);
  assert.deepEqual(published(), []);

  // If the engagement cannot be written, the page stays a draft.
  ledger.failInsert = true;
  await assert.rejects(changeSitePage(deps, { actorId: 'dane', id: page.id, isPublished: true }, TOOL), /ledger is down/);
  ledger.failInsert = false;
  assert.equal(deps.pages.rows[0].isPublished, false);

  // Published: one engagement for the member who did it, naming the tool that published.
  await changeSitePage(deps, { actorId: 'dane', id: page.id, isPublished: true }, 'publish-tool');
  assert.deepEqual(published(), [['dane', worth, 'publish-tool', null]]);
  // Saving it published again, or renaming it, is not a second publish.
  await changeSitePage(deps, { actorId: 'dane', id: page.id, isPublished: true, name: 'About WaveCenter' }, TOOL);
  assert.equal(published().length, 1);

  // A service-key publish (nobody signed in) is saved and scores nothing.
  await changeSitePage(deps, { actorId: 'dane', id: page.id, isPublished: false }, TOOL);
  deps.pages.signedIn = null;
  await changeSitePage(deps, { actorId: 'dane', id: page.id, isPublished: true }, TOOL);
  assert.equal(deps.pages.rows[0].isPublished, true);
  assert.equal(published().length, 1);
});

test('the database scores making a page for its maker and publishing one for whoever published it, naming the tool', () => {
  const sql = readFileSync(new URL('../supabase/migrations/20261124150000_score_made_a_page.sql', import.meta.url), 'utf8');
  assert.match(sql, /if new\.created_by is not null and new\.created_by = auth\.uid\(\) then\s+perform public\.record_engagement\(new\.created_by, 'made_a_page', new\.tool, null\);/);
  assert.match(sql, /create trigger site_pages_score_made\s+after insert on public\.site_pages/);
  assert.match(sql, /if v_member is not null then\s+perform public\.record_engagement\(v_member, 'published_a_page', public\.engagement_tool\(new\.tool\), null\);/);
  assert.match(sql, /create trigger site_pages_score_published\s+after update of is_published on public\.site_pages\s+for each row\s+when \(not old\.is_published and new\.is_published\)/);
  for (const fn of ['site_pages_score_made', 'site_pages_score_published']) {
    assert.match(sql, new RegExp(`revoke execute on function public\\.${fn}\\(\\) from public, anon, authenticated`), fn);
  }
  // The page's maker is stamped by the database: the browser cannot claim someone else's credit.
  const table = readFileSync(new URL('../supabase/migrations/20261124120000_site_pages.sql', import.meta.url), 'utf8');
  assert.match(table, /new\.created_by := auth\.uid\(\);/);
});

// WC-208: a page built from sections and layouts.

test('the sections migration lets a website manager change sections, under the limits core uses', () => {
  const sql = readFileSync(new URL('../supabase/migrations/20261124140000_site_pages_sections.sql', import.meta.url), 'utf8');
  assert.match(sql, /grant update \(layout_sections\) on public\.site_pages to authenticated/);
  assert.match(sql, new RegExp(`jsonb_array_length\\(layout_sections\\) <= ${SITE_SECTIONS_MAX} and octet_length\\(layout_sections::text\\) <= ${SITE_SECTIONS_BYTES_MAX}\\)`));
});

test('every layout has its cells and grid, as in Normie', () => {
  assert.deepEqual(SITE_SECTION_LAYOUTS.map((l) => l.key), ['single', 'two-column', 'three-column', 'two-four', 'four-two', 'one-five', 'five-one']);
  assert.deepEqual(siteSectionCells('single'), ['main']);
  assert.deepEqual(siteSectionCells('three-column'), ['left', 'center', 'right']);
  assert.deepEqual(siteSectionCells('one-five'), ['left', 'right']);
  assert.equal(siteSectionGrid('four-two'), '4fr 2fr');
  assert.equal(siteSectionGrid('nope' as never), '1fr');
});

test('anything malformed in layout_sections is tidied into a well-formed list, never a crash', () => {
  for (const junk of [null, undefined, 3, true, {}, 'not json', '{"a":1}', [null, 4, 'x', [1]]]) {
    assert.deepEqual(normalizeSiteSections(junk), [], JSON.stringify(junk));
  }
  const tidy = normalizeSiteSections([
    { id: 'hero', title: '  Big   hello ', layout: 'three-column', alignment: 'center', marginTop: '24', marginBottom: 999, background: '#ABC' },
    { id: 'hero', layout: 'hero-split', alignment: 'sideways', marginTop: -5, marginBottom: 'lots', background: 'red' },
    { id: 'bad id!', title: 7, layout: 'five-one', background: { mode: 'color', color: '#00FF00' } },
    { background: { mode: 'gradient', color: '#00ff00' }, title: 'x'.repeat(200) },
  ]);
  assert.deepEqual(tidy, [
    { id: 'hero', title: 'Big hello', layout: 'three-column', alignment: 'center', marginTop: 24, marginBottom: 160, background: '#aabbcc', hideOnPhone: false, hideOnDesktop: false, stackOnPhone: true, modules: [] },
    { id: 'section-1', title: '', layout: 'single', alignment: 'left', marginTop: 0, marginBottom: 0, background: '', hideOnPhone: false, hideOnDesktop: false, stackOnPhone: true, modules: [] },
    { id: 'section-2', title: '', layout: 'five-one', alignment: 'left', marginTop: 0, marginBottom: 0, background: '#00ff00', hideOnPhone: false, hideOnDesktop: false, stackOnPhone: true, modules: [] },
    { id: 'section-3', title: 'x'.repeat(SITE_SECTION_TITLE_MAX), layout: 'single', alignment: 'left', marginTop: 0, marginBottom: 0, background: '', hideOnPhone: false, hideOnDesktop: false, stackOnPhone: true, modules: [] },
  ]);
  // A JSON string is read; a made-up id never takes one a later section already has.
  assert.deepEqual(normalizeSiteSections('[{"id":"x"},{},{"id":"section-1"}]').map((s) => s.id), ['x', 'section-2', 'section-1']);
  // Already tidy stays exactly as it is.
  assert.deepEqual(normalizeSiteSections(tidy), tidy);
});

test('a new section has its layout and an id no other section has', () => {
  const a = newSiteSection('two-column');
  assert.equal(a.layout, 'two-column');
  assert.match(a.id, /^section-[0-9a-f]{8}$/);
  assert.notEqual(newSiteSection('single', [a]).id, a.id);
  assert.deepEqual(normalizeSiteSections([a]), [a]);
});

test("the size is counted as Postgres writes jsonb's text", () => {
  // select '{"a":1,"b":[1,"é"],"c":{}}'::jsonb::text  →  {"a": 1, "b": [1, "é"], "c": {}}
  assert.equal(jsonbText({ a: 1, b: [1, 'é'], c: {} }), '{"a": 1, "b": [1, "é"], "c": {}}');
  assert.equal(jsonbText([]), '[]');
  assert.equal(siteSectionsBytes([]), 2);
  assert.equal(siteSectionsBytes(normalizeSiteSections([{ id: 's', title: 'é' }])),
    new TextEncoder().encode('[{"id": "s", "title": "é", "layout": "single", "alignment": "left", "marginTop": 0, "marginBottom": 0, "background": "", "hideOnPhone": false, "hideOnDesktop": false, "stackOnPhone": true, "modules": []}]').length);
});

test('the unsaved changes are named in words', () => {
  const [a, b, c] = ['a', 'b', 'c'].map((id) => normalizeSiteSections([{ id }])[0]);
  assert.deepEqual(siteSectionChanges([a, b], [a, b]), []);
  assert.deepEqual(siteSectionChanges([a, b], [b, a]), ['the order changed']);
  assert.deepEqual(siteSectionChanges([a, b], [a, b, c]), ['1 section added']);
  assert.deepEqual(siteSectionChanges([a, b, c], [c]), ['2 sections removed']);
  assert.deepEqual(siteSectionChanges([a, b], [{ ...b, layout: 'two-column' }, a, c]), ['1 section added', '1 section changed', 'the order changed']);
});

test('an admin adds three sections with different layouts, reorders them and saves; they read back as saved', async () => {
  const { deps, test1 } = await withPages();
  const one = newSiteSection('single');
  const two = newSiteSection('two-column', [one]);
  const three = newSiteSection('three-column', [one, two]);
  const order = [two, { ...one, title: 'Welcome', marginTop: 40, background: '#112233' }, three];
  const saved = await saveSitePageSections(deps, { actorId: 'dane', id: test1.id, sections: order }, TOOL);
  assert.deepEqual(saved.sections, order);
  const reread = (await deps.pages.list()).find((p) => p.id === test1.id);
  assert.deepEqual(reread?.sections.map((s) => s.layout), ['two-column', 'single', 'three-column']);
  // Saving none clears them.
  assert.deepEqual((await saveSitePageSections(deps, { actorId: 'dane', id: test1.id, sections: [] }, TOOL)).sections, []);
});

test('what is sent is tidied before it is saved', async () => {
  const { deps, test1 } = await withPages();
  const saved = await saveSitePageSections(deps, { actorId: 'dane', id: test1.id, sections: [{ id: 'x', layout: 'sideways', marginTop: 500 }, 'junk'] }, TOOL);
  assert.deepEqual(saved.sections, [{ id: 'x', title: '', layout: 'single', alignment: 'left', marginTop: 160, marginBottom: 0, background: '', hideOnPhone: false, hideOnDesktop: false, stackOnPhone: true, modules: [] }]);
});

test('too many sections, too large, not a list, a missing page or tool, or the wrong role are refused; nothing changes', async () => {
  const { deps, test1 } = await withPages();
  const many = Array.from({ length: SITE_SECTIONS_MAX + 1 }, (_, i) => ({ id: `s${i}` }));
  assert.match(await refused(saveSitePageSections(deps, { actorId: 'dane', id: test1.id, sections: many }, TOOL)), /at most 50 sections, and this one has 51/);
  assert.equal(await refused(saveSitePageSections(deps, { actorId: 'dane', id: test1.id, sections: many.slice(0, SITE_SECTIONS_MAX) }, TOOL)), 'saved');
  assert.match(await refused(saveSitePageSections(deps, { actorId: 'dane', id: test1.id, sections: '[]' }, TOOL)), /must be a list/);
  assert.match(await refused(saveSitePageSections(deps, { actorId: 'dane', id: 'nope', sections: [] }, TOOL)), /was not found/);
  assert.match(await refused(saveSitePageSections(deps, { actorId: 'dane', id: test1.id, sections: [] }, ' ')), /must name the tool/);
  for (const who of ['eddie', 'vee']) {
    assert.match(await refused(saveSitePageSections(deps, { actorId: who, id: test1.id, sections: [] }, TOOL)), /may not manage the website.*build pages/);
  }
  assert.equal(deps.pages.rows.find((p) => p.id === test1.id)?.sections.length, SITE_SECTIONS_MAX);
  // The size limit, at the most sections a page holds: 50 sections with the longest titles still fit.
  const big = Array.from({ length: SITE_SECTIONS_MAX }, (_, i) => ({ ...newSiteSection('three-column'), id: `s${i}`, title: '€'.repeat(SITE_SECTION_TITLE_MAX) }));
  assert.ok(siteSectionsBytes(normalizeSiteSections(big)) < SITE_SECTIONS_BYTES_MAX);
});

test('a save of sections that did not stick says so, and the page keeps what it had (rule 6)', async () => {
  const { deps, test1 } = await withPages();
  deps.pages.failNextSave = true;
  assert.equal(await refused(saveSitePageSections(deps, { actorId: 'dane', id: test1.id, sections: [newSiteSection()] }, TOOL)),
    'The sections did not save. The page is as it was; try again.');
  assert.deepEqual(deps.pages.rows.find((p) => p.id === test1.id)?.sections, []);
});

// WC-209: the first modules, headings, text, pictures and buttons.

test("a picture's address must be https:, and a button links only to http:, https: or a WaveCenter address", () => {
  assert.equal(siteImageUrl(''), '');
  assert.equal(siteImageUrl('  https://example.com/a.png '), 'https://example.com/a.png');
  for (const bad of ['http://example.com/a.png', 'javascript:alert(1)', 'data:image/png;base64,AAAA', '/brand/logo.png', 'example.com/a.png', 'https://a b.com', 7, null]) {
    assert.equal(siteImageUrl(bad), null, String(bad));
  }
  assert.equal(siteButtonHref(''), '');
  assert.equal(siteButtonHref('/about'), '/about');
  assert.equal(siteButtonHref('/projects?tag=1#top'), '/projects?tag=1#top');
  assert.equal(siteButtonHref('https://Example.com'), 'https://example.com/');
  assert.equal(siteButtonHref('http://example.com/x'), 'http://example.com/x');
  for (const bad of ['javascript:alert(1)', 'JavaScript:alert(1)', ' javascript:alert(1)', 'data:text/html,hi', 'mailto:a@b.c', '//evil.com', '/\\evil.com', 'about', '/a b', 'java\nscript:x', 3]) {
    assert.equal(siteButtonHref(bad), null, String(bad));
  }
});

test('an address too long once encoded is refused, not cleared later on read-back', () => {
  // 700 "é" are 720 characters as typed but 4,220 once encoded.
  const long = `https://example.com/${'é'.repeat(700)}`;
  assert.ok(long.length <= SITE_ADDRESS_MAX);
  assert.equal(siteImageUrl(long), null);
  assert.equal(siteButtonHref(long), null);
  assert.ok(siteModuleProblem({ type: 'image', settings: { url: long } }));
  assert.ok(siteModuleProblem({ type: 'button', settings: { href: long } }));
  const fits = `https://example.com/${'é'.repeat(300)}`;
  assert.ok((siteImageUrl(fits) ?? '').length <= SITE_ADDRESS_MAX);
});

test("a picture's width is whole percent from the least to 100", () => {
  assert.equal(siteImageWidth(50), 50);
  assert.equal(siteImageWidth('42.6'), 43);
  assert.equal(siteImageWidth(5), SITE_IMAGE_WIDTH_MIN);
  assert.equal(siteImageWidth(150), 100);
  for (const odd of ['', 'wide', null, undefined, NaN]) assert.equal(siteImageWidth(odd), 100, String(odd));
});

test("changing a section's layout moves modules from a cell it no longer has to its first cell", () => {
  const sections: SiteSection[] = [];
  const left = newSiteModule('heading', 'left', sections);
  const right = { ...newSiteModule('button', 'right', sections), id: 'module-right' };
  const middle = { ...newSiteModule('text', 'center', sections), id: 'module-middle' };
  const mods = [left, right, middle];
  assert.deepEqual(siteModulesInLayout(mods, 'single').map((m) => m.cell), ['main', 'main', 'main']);
  assert.deepEqual(siteModulesInLayout(mods, 'two-column').map((m) => m.cell), ['left', 'right', 'left']);
  const three = siteModulesInLayout(mods, 'three-column');
  assert.equal(three, mods, 'nothing moves, so the same list');
  // Each module kept whole, only its cell changed.
  assert.deepEqual(siteModulesInLayout(mods, 'single')[1], { ...right, cell: 'main' });
  // The same answer as the tidy-up on read-back.
  assert.deepEqual(normalizeSiteModules(mods, 'single').map((m) => m.cell), siteModulesInLayout(mods, 'single').map((m) => m.cell));
});

test('each of the four modules is added, saved and read back', async () => {
  const deps = setup();
  const page = await addSitePage(deps, { actorId: 'dane', name: 'Home' }, TOOL);
  const section = newSiteSection('two-column');
  const heading = newSiteModule('heading', 'left', [section]);
  const text = newSiteModule('text', 'left', [{ modules: [heading] }]);
  const image = newSiteModule('image', 'right', [{ modules: [heading, text] }]);
  const button = newSiteModule('button', 'right', [{ modules: [heading, text, image] }]);
  assert.equal(new Set([heading, text, image, button].map((m) => m.id)).size, 4);
  if (heading.type !== 'heading' || text.type !== 'text' || image.type !== 'image' || button.type !== 'button') throw new Error('wrong types');
  heading.settings = { text: 'Hello', level: 'h1', color: '#18324a' };
  text.settings = { body: 'Welcome to **WaveCenter**.\n\n- one\n- two' };
  image.settings = { url: 'https://example.com/wave.jpg', alt: 'A wave', width: 60 };
  button.settings = { label: 'About us', href: '/about', color: '#214c71', textColor: '#ffffff', newTab: false };
  section.modules = [heading, text, image, button];
  const saved = await saveSitePageSections(deps, { actorId: 'dane', id: page.id, sections: [section] }, TOOL);
  assert.deepEqual(saved.sections[0].modules, [heading, text, image, button]);
  const reread = (await deps.pages.list()).find((p) => p.id === page.id);
  assert.deepEqual(normalizeSiteSections(reread?.sections), [section]);
  // Each new module starts plain and is already tidy.
  for (const type of ['heading', 'text', 'image', 'button', 'leaderboard', 'completed_tasks', 'working_tasks', 'latestMembers', 'timeline', 'poll', 'quiz', 'wordCloud'] as const) {
    const m = newSiteModule(type, 'main');
    assert.deepEqual(normalizeSiteModules([m], 'single'), [m], type);
  }
});

test('a javascript: link or an http: picture is refused in plain words, and nothing is saved', async () => {
  const deps = setup();
  const page = await addSitePage(deps, { actorId: 'dane', name: 'Home' }, TOOL);
  const withModule = (m: unknown) => [{ ...newSiteSection(), modules: [m] }];
  assert.equal(await refused(saveSitePageSections(deps, { actorId: 'dane', id: page.id,
    sections: withModule({ id: 'b', type: 'button', cell: 'main', settings: { label: 'Go', href: 'javascript:alert(1)' } }) }, TOOL)),
    'Section 1, module 1: The button link "javascript:alert(1)" cannot be used. A button may link to a web address starting with https:// or http://, or to a WaveCenter page such as /about. Nothing was saved.');
  assert.equal(await refused(saveSitePageSections(deps, { actorId: 'dane', id: page.id,
    sections: withModule({ id: 'p', type: 'image', cell: 'main', settings: { url: 'http://example.com/a.png', alt: '' } }) }, TOOL)),
    'Section 1, module 1: The picture address "http://example.com/a.png" cannot be used. A picture\'s address must be a secure web address, starting with https://. Nothing was saved.');
  assert.match(await refused(saveSitePageSections(deps, { actorId: 'dane', id: page.id,
    sections: withModule({ id: 'v', type: 'hologram', cell: 'main' }) }, TOOL)), /"hologram" is not a kind of module WaveCenter has/);
  assert.match(await refused(saveSitePageSections(deps, { actorId: 'dane', id: page.id,
    sections: [{ ...newSiteSection(), modules: 'lots' }] }, TOOL)), /Section 1's modules must be a list/);
  assert.deepEqual(deps.pages.rows.find((p) => p.id === page.id)?.sections, []);
  // The editor asks the same question of one module.
  assert.equal(siteModuleProblem(newSiteModule('button', 'main')), null);
  assert.equal(siteModulesProblem([{ modules: [newSiteModule('image', 'main')] }]), null);
});

test('malformed stored modules are tidied into well-formed ones, never a crash', () => {
  for (const junk of [null, 3, 'x', {}, [null, 4, 'x', [1], { type: 'slider' }, { settings: {} }]]) {
    assert.deepEqual(normalizeSiteModules(junk, 'single'), [], JSON.stringify(junk));
  }
  const sections = normalizeSiteSections([
    {
      id: 's1', layout: 'two-column',
      modules: [
        { id: 'h', type: 'heading', cell: 'right', settings: { text: '  Big   hello ', level: 'h9', color: '#ABC' } },
        { id: 'h', type: 'heading', cell: 'center', settings: 'junk' },
        { type: 'text', settings: { body: '\r\n  Line one\r\nLine two  ' + 'x'.repeat(SITE_TEXT_MAX) } },
        { id: 'p', type: 'image', settings: { url: 'http://example.com/a.png', alt: 5, width: '250' } },
        { id: 'b', type: 'button', cell: 'left', settings: { label: 'x'.repeat(300), href: 'javascript:alert(1)', color: 'red', newTab: 'yes' } },
      ],
    },
    { id: 's2', modules: [{ id: 'h', type: 'heading', settings: { text: 'x'.repeat(500) } }, { id: 'module-1', type: 'image', settings: { width: 1 } }] },
  ]);
  const modules: SiteModule[][] = sections.map((s) => s.modules);
  // A repeated id takes an end of its own and still names the one it came from (WC-367).
  const [again, third, fourth] = [modules[0][1].id, modules[1][0].id, modules[1][1].id];
  assert.match(again, /^h-u[0-9a-f]{8}$/);
  assert.match(third, /^h-u[0-9a-f]{8}$/);
  assert.match(fourth, /^module-1-u[0-9a-f]{8}$/);
  assert.notEqual(again, third);
  assert.deepEqual(modules[0], [
    { id: 'h', type: 'heading', cell: 'right', settings: { text: 'Big hello', level: 'h2', color: '#aabbcc' } },
    { id: again, type: 'heading', cell: 'left', settings: { text: '', level: 'h2', color: '' } },
    { id: 'module-1', type: 'text', cell: 'left', settings: { body: ('Line one\nLine two  ' + 'x'.repeat(SITE_TEXT_MAX)).slice(0, SITE_TEXT_MAX) } },
    { id: 'p', type: 'image', cell: 'left', settings: { url: '', alt: '', width: 100 } },
    { id: 'b', type: 'button', cell: 'left', settings: { label: 'x'.repeat(80), href: '', color: '#214c71', textColor: '#ffffff', newTab: false } },
  ]);
  // Ids stay unique across the whole page; a cell the layout lacks becomes its first cell.
  assert.deepEqual(modules[1], [
    { id: third, type: 'heading', cell: 'main', settings: { text: 'x'.repeat(SITE_HEADING_MAX), level: 'h2', color: '' } },
    { id: fourth, type: 'image', cell: 'main', settings: { url: '', alt: '', width: 10 } },
  ]);
  // Already tidy stays exactly as it is, so a save reads back what it sent.
  assert.deepEqual(normalizeSiteSections(sections), sections);
  // Changing a section's layout keeps its modules, moved into a cell it has.
  assert.deepEqual(normalizeSiteSections([{ ...sections[0], layout: 'single' }])[0].modules.map((m) => m.cell), ['main', 'main', 'main', 'main', 'main']);
});

test('the public screen shows only a published page at exactly its own address (WC-210)', () => {
  const at = '2026-11-24T00:00:00Z';
  const live: SitePage = { id: 'p1', name: 'About', slug: 'about', isPublished: true, isHome: false, createdBy: null, tool: TOOL, createdAt: at, updatedAt: at, sections: [] };
  assert.equal(publicSitePage(live, 'about'), live);
  // A website manager's session can read drafts; the public screen still never shows one.
  assert.equal(publicSitePage({ ...live, isPublished: false }, 'about'), null);
  assert.equal(publicSitePage(live, 'other'), null);
  assert.equal(publicSitePage(live, 'About'), null);
  assert.equal(publicSitePage(null, 'about'), null);
  assert.equal(publicSitePage(undefined, '../about'), null);
  assert.equal(sitePagePath('about-us'), '/site/about-us');
});

test('a published page shows "nothing on it yet" unless some module draws on the live page (WC-210)', () => {
  const heading = newSiteModule('heading', 'main');
  const text = newSiteModule('text', 'main');
  const image = newSiteModule('image', 'main');
  const button = newSiteModule('button', 'main');
  assert.equal(siteModuleDrawsLive(heading), true);
  assert.equal(siteModuleDrawsLive({ ...heading, settings: { ...heading.settings, text: '' } } as SiteModule), false);
  assert.equal(siteModuleDrawsLive({ ...heading, settings: { ...heading.settings, text: '   ' } } as SiteModule), false);
  assert.equal(siteModuleDrawsLive(text), false);
  assert.equal(siteModuleDrawsLive({ ...text, settings: { body: 'Hello' } } as SiteModule), true);
  assert.equal(siteModuleDrawsLive(image), false);
  assert.equal(siteModuleDrawsLive({ ...image, settings: { ...image.settings, url: 'http://example.com/a.png' } } as SiteModule), false);
  assert.equal(siteModuleDrawsLive({ ...image, settings: { ...image.settings, url: 'https://example.com/a.png' } } as SiteModule), true);
  assert.equal(siteModuleDrawsLive(button), true);

  const [empty] = normalizeSiteSections([{ id: 's1' }]);
  assert.equal(sitePageHasContent([]), false);
  // A fresh section, published as it is, draws nothing: the page must say so in words.
  assert.equal(sitePageHasContent([empty]), false);
  assert.equal(sitePageHasContent([empty, { ...empty, id: 's2', modules: [text, image] }]), false);
  assert.equal(sitePageHasContent([empty, { ...empty, id: 's2', modules: [text, button] }]), true);
});

test('a section is laid out the same way on every screen: its grid, alignment, spacing and background', () => {
  const [s] = normalizeSiteSections([{ id: 's1', layout: 'two-four', alignment: 'center', marginTop: 12, marginBottom: 30, background: '#112233' }]);
  assert.deepEqual(siteSectionStyle(s), { gridTemplateColumns: '2fr 4fr', textAlign: 'center', marginTop: 12, marginBottom: 30, background: '#112233' });
  const [plain] = normalizeSiteSections([{ id: 's2' }]);
  assert.equal('background' in siteSectionStyle(plain), false);
});

// ── Saved sections, reused on many pages (WC-212) ─────────────────────────

function savedSetup() {
  const deps = setup();
  return { ...deps, savedSections: new MemorySiteSavedSectionStore(), quizKeys: memoryQuizKeys() };
}

function memoryQuizKeys(): SiteQuizKeyStore {
  const rows: Record<string, SiteQuizKey> = {};
  return {
    async read(ids) { return Object.fromEntries(ids.flatMap((id) => (rows[id] ? [[id, rows[id]]] : []))); },
    async insert(key) {
      const id = `00000000-0000-4000-8000-${String(Object.keys(rows).length + 1).padStart(12, '0')}`;
      rows[id] = key;
      return id;
    },
  };
}

test('the saved sections migration turns on row-level security, writes only for Manage website, and checks the limits core uses', () => {
  const sql = readFileSync(new URL('../supabase/migrations/20261124160000_site_sections.sql', import.meta.url), 'utf8');
  assert.match(sql, /create table if not exists public\.site_sections/);
  assert.match(sql, /alter table public\.site_sections enable row level security/);
  assert.match(sql, new RegExp(`between 1 and ${SITE_SAVED_SECTION_NAME_MAX}\\)`));
  assert.match(sql, new RegExp(`octet_length\\(section::text\\) <= ${SITE_SAVED_SECTION_BYTES_MAX}\\)`));
  assert.match(sql, /for insert to authenticated with check \(\(select private\.may\('site\.edit'\)\)\)/);
  assert.match(sql, /'savedSectionId', site_sections\.id::text, 'linked', true/);
  assert.doesNotMatch(sql, /grant delete/);
});

test('a link names its original by id; a malformed id is no link, and linked is only ever true or false beside it', () => {
  const id = '0f8fad5b-d9cb-469f-a165-70867728950e';
  const [a, b, c, d] = normalizeSiteSections([
    { id: 'a', savedSectionId: id.toUpperCase(), linked: true },
    { id: 'b', savedSectionId: id, linked: 'yes' },
    { id: 'c', savedSectionId: 'not-a-uuid', linked: true },
    { id: 'd', linked: true },
  ]);
  assert.equal(a.savedSectionId, id);
  assert.equal(a.linked, true);
  assert.equal(b.savedSectionId, id);
  assert.equal(b.linked, false);
  assert.equal('savedSectionId' in c || 'linked' in c, false);
  assert.equal('savedSectionId' in d || 'linked' in d, false);
  assert.deepEqual(normalizeSiteSections([a, b, c, d]), [a, b, c, d]);
});

test("an original's content is tidied and never carries a link of its own", () => {
  const content = normalizeSavedSectionContent({ id: 'x', title: ' Header ', layout: 'two-column', savedSectionId: '0f8fad5b-d9cb-469f-a165-70867728950e', linked: true });
  assert.deepEqual(content, { id: 'section', title: 'Header', layout: 'two-column', alignment: 'left', marginTop: 0, marginBottom: 0, background: '', hideOnPhone: false, hideOnDesktop: false, stackOnPhone: true, modules: [] });
  assert.deepEqual(normalizeSavedSectionContent('not json').layout, 'single');
  assert.deepEqual(normalizeSavedSectionContent([1, 2]).layout, 'single');
});

test('a saved section inserted linked on two pages changes on both when the original is changed', async () => {
  const deps = savedSetup();
  const header = { ...newSiteSection('two-column'), title: 'Site header', background: '#112233' };
  const original = await saveReusableSection(deps, { actorId: 'dane', name: ' Site  header ', section: header }, TOOL);
  assert.equal(original.name, 'Site header');
  assert.equal(original.section.layout, 'two-column');
  assert.equal(original.section.savedSectionId, undefined);

  const home = await addSitePage(deps, { actorId: 'dane', name: 'Home' }, TOOL);
  const about = await addSitePage(deps, { actorId: 'dane', name: 'About' }, TOOL);
  const onHome = insertSavedSection(original, true);
  const onAbout = insertSavedSection(original, true, [onHome]);
  assert.notEqual(onHome.id, onAbout.id);
  assert.equal(isLinkedSiteSection(onHome), true);
  await saveSitePageSections(deps, { actorId: 'dane', id: home.id, sections: [onHome] }, TOOL);
  await saveSitePageSections(deps, { actorId: 'dane', id: about.id, sections: [newSiteSection(), onAbout] }, TOOL);
  assert.deepEqual(pagesFollowing(await deps.pages.list(), original.id).map((p) => p.name).sort(), ['About', 'Home']);

  const changed = await changeSavedSection(deps, { actorId: 'dane', id: original.id, section: { ...original.section, layout: 'three-column', background: '#445566' } }, TOOL);
  const saved = await deps.savedSections.list();
  for (const page of await deps.pages.list()) {
    const shown = resolveSiteSections(page.sections, saved).filter(isLinkedSiteSection);
    assert.equal(shown.length, 1, page.name);
    assert.equal(shown[0].layout, 'three-column', page.name);
    assert.equal(shown[0].background, '#445566', page.name);
    assert.equal(shown[0].savedSectionId, changed.id);
    // Each keeps its own id on its own page.
    assert.equal(shown[0].id, page.id === home.id ? onHome.id : onAbout.id);
  }
});

test('an unlinked copy, or one inserted as a plain copy, no longer changes with the original', async () => {
  const deps = savedSetup();
  const original = await saveReusableSection(deps, { actorId: 'dane', name: 'Banner', section: newSiteSection('single') }, TOOL);
  const linked = insertSavedSection(original, true);
  const unlinked = unlinkSiteSection(linked);
  const copy = insertSavedSection(original, false, [linked]);
  assert.equal(unlinked.linked, false);
  assert.equal(unlinked.savedSectionId, original.id, 'an unlinked copy remembers where it came from');
  assert.equal(isLinkedSiteSection(unlinked), false);
  assert.equal(isLinkedSiteSection(copy), false);
  await changeSavedSection(deps, { actorId: 'dane', id: original.id, section: { ...original.section, layout: 'five-one' } }, TOOL);
  const [a, b, c] = resolveSiteSections([linked, unlinked, copy], await deps.savedSections.list());
  assert.equal(a.layout, 'five-one');
  assert.equal(b.layout, 'single');
  assert.equal(c.layout, 'single');
  assert.deepEqual(unlinkSiteSection(newSiteSection()).linked, undefined, 'a plain section has nothing to unlink');
});

test('a saved section carries its modules; every copy inserted gets module ids of its own, so two copies never share one', async () => {
  const deps = savedSetup();
  const section = { ...newSiteSection('two-column'), modules: [newSiteModule('heading', 'left'), newSiteModule('button', 'right')] };
  const original = await saveReusableSection(deps, { actorId: 'dane', name: 'Hero', section }, TOOL);
  assert.deepEqual(original.section.modules.map((m) => m.type), ['heading', 'button']);
  const first = insertSavedSection(original, false);
  const second = insertSavedSection(original, false, [first]);
  const ids = [...first.modules, ...second.modules].map((m) => m.id);
  assert.equal(new Set(ids).size, 4);
  assert.deepEqual(second.modules.map((m) => [m.type, m.cell]), [['heading', 'left'], ['button', 'right']]);
  assert.deepEqual(normalizeSiteSections([first, second]), [first, second], 'the page saves them as they are');
});

const moduleIds = (sections: SiteSection[]) => sections.map((s) => s.modules.map((m) => m.id));

/** A saved section with a picture and a poll, and two linked copies of it as the editor shows them after a load. */
async function twoLinkedCopies() {
  const deps = savedSetup();
  const section = { ...newSiteSection('single'), modules: [newSiteModule('image', 'main'), newSiteModule('poll', 'main')] };
  const original = await saveReusableSection(deps, { actorId: 'dane', name: 'Poll block', section }, TOOL);
  const first = insertSavedSection(original, true);
  const page = resolveSiteSections([first, insertSavedSection(original, true, [first])], [original]);
  return { deps, original, page, ids: original.section.modules.map((m) => m.id) };
}

test('two unlinked copies of one saved section are chosen and changed apart, whichever is unlinked first (WC-366)', async () => {
  const { original, page, ids } = await twoLinkedCopies();
  assert.deepEqual(moduleIds(page), [ids, ids]);

  for (const [first, second] of [[0, 1], [1, 0]]) {
    const one = unlinkSiteSectionOnPage(page, first, original);
    assert.equal(one[second], page[second]);
    assert.deepEqual(moduleIds(one)[first], ids, 'nothing editable holds them yet, so its results stay');
    const both = unlinkSiteSectionOnPage(one, second, original);
    assert.equal(both[first], one[first], 'a section already editable keeps its ids, above or below');
    assert.equal(new Set(moduleIds(both).flat()).size, 4, 'no id is shared');
    assert.deepEqual(normalizeSiteSections(both), both, 'a save keeps them as they are');
    const uploaded = withSiteImageUrl(both, moduleIds(both)[second][0], 'https://store.example/new.png');
    assert.equal(uploaded[first], both[first], 'an upload to one copy leaves the other alone');
    assert.notDeepEqual(uploaded[second], both[second]);
  }
});

test('unlinking a newly inserted copy above an older one does not take the older one\'s results (WC-366)', async () => {
  const { original, page, ids } = await twoLinkedCopies();
  const older = unlinkSiteSectionOnPage(page, 0, original)[0];
  const inserted = insertSavedSection(original, true, [older]);
  const after = unlinkSiteSectionOnPage([inserted, older], 0, original);
  assert.equal(after[1], older);
  assert.deepEqual(moduleIds(after)[1], ids);
  assert.equal(new Set(moduleIds(after).flat()).size, 4);
});

test('updating the original from a renamed copy keeps the ids every following page has results under (WC-366)', async () => {
  const { deps, original, page, ids } = await twoLinkedCopies();
  const both = unlinkSiteSectionOnPage(unlinkSiteSectionOnPage(page, 0, original), 1, original);
  assert.notDeepEqual(moduleIds(both)[1], ids);
  const changed = await changeSavedSection(deps, { actorId: 'dane', id: original.id, section: both[1] }, TOOL);
  assert.deepEqual(changed.section.modules.map((m) => m.id), ids);
});

test('a linked section and one unlinked below it keep the same ids, and updating the original keeps them (WC-366)', async () => {
  const { deps, original, page, ids } = await twoLinkedCopies();
  const lower = unlinkSiteSectionOnPage(page, 1, original)[1];
  assert.deepEqual(moduleIds([lower]), [ids]);
  const changed = await changeSavedSection(deps, { actorId: 'dane', id: original.id, section: lower }, TOOL);
  assert.deepEqual(changed.section.modules.map((m) => m.id), ids);
});

test('saving a linked copy above an unlinked one keeps a way back to the original\'s ids (WC-367)', async () => {
  const { deps, original, page, ids } = await twoLinkedCopies();
  const home = await addSitePage(deps, { actorId: 'dane', name: 'Home' }, TOOL);
  const save = async (sections: SiteSection[]) => (await saveSitePageSections(deps, { actorId: 'dane', id: home.id, sections }, TOOL)).sections;
  const saved = await save(unlinkSiteSectionOnPage(page, 1, original));
  assert.deepEqual(moduleIds(saved)[0], ids);
  assert.equal(new Set(moduleIds(saved).flat()).size, 4, 'no id is shared');
  assert.deepEqual(await save(saved), saved, 'saving again changes no id');

  const above = unlinkSiteSectionOnPage(page, 1, original)[1];
  const more = await save([saved[0], { ...above, id: newSiteSection().id }, saved[1]]);
  assert.deepEqual(more[2], saved[1], 'a copy added above does not take its ids');

  const changed = await changeSavedSection(deps, { actorId: 'dane', id: original.id, section: saved[1] }, TOOL);
  assert.deepEqual(changed.section.modules.map((m) => m.id), ids);
});

test('deleting a saved section gives its followers ids of their own and leaves an editable copy\'s alone (WC-366)', async () => {
  const { original, page, ids } = await twoLinkedCopies();
  const copies = copyFollowersOf(page, original);
  assert.deepEqual(moduleIds(copies)[0], ids);
  assert.equal(new Set(moduleIds(copies).flat()).size, 4);

  const lower = unlinkSiteSectionOnPage(page, 1, original);
  const after = copyFollowersOf(lower, original);
  assert.equal(after[1], lower[1]);
  assert.equal(new Set(moduleIds(after).flat()).size, 4);
});

/** `page` saved as Home, and a delete of `original` asked from its editor. */
async function deleteFromHome(deps: ReturnType<typeof savedSetup>, original: SiteSavedSection, page: SiteSection[]) {
  const home = await addSitePage(deps, { actorId: 'dane', name: 'Home' }, TOOL);
  await saveSitePageSections(deps, { actorId: 'dane', id: home.id, sections: page }, TOOL);
  const stored = async () => (await deps.pages.list()).find((p) => p.id === home.id)!.sections;
  const run = () => deleteSavedSectionForEditor(deps, { actorId: 'dane', id: original.id, pageId: home.id }, TOOL);
  return { run, stored };
}

test('after a delete the editor is given the page exactly as stored (WC-366)', async () => {
  const { deps, original, page, ids } = await twoLinkedCopies();
  const { run, stored } = await deleteFromHome(deps, original, page);
  const out = await run();
  assert.equal(out.deleted, true);
  assert.deepEqual(out.editor!.sections, await stored());
  assert.deepEqual(out.editor!.saved, []);
  assert.deepEqual(moduleIds(out.editor!.sections)[0], ids);
  assert.equal(new Set(moduleIds(out.editor!.sections).flat()).size, 4);
});

test('deleting a saved section made from a renamed copy leaves no id shared, and the editor gets the stored ids (WC-366)', async () => {
  const { deps, original, page } = await twoLinkedCopies();
  const both = unlinkSiteSectionOnPage(unlinkSiteSectionOnPage(page, 0, original), 1, original);
  const second = await saveReusableSection(deps, { actorId: 'dane', name: 'Copy', section: both[1] }, TOOL);
  const first = insertSavedSection(second, true);
  const twice = resolveSiteSections([first, insertSavedSection(second, true, [first])], [second]);
  const { run, stored } = await deleteFromHome(deps, second, twice);
  const { editor } = await run();
  assert.deepEqual(editor!.sections, await stored());
  assert.deepEqual(moduleIds(editor!.sections)[0], moduleIds(twice)[0]);
  assert.equal(new Set(moduleIds(editor!.sections).flat()).size, 4);
});

test('a delete that fails after rewriting pages shows the stored copies, and a retry changes no id (WC-366)', async () => {
  const { deps, original, page } = await twoLinkedCopies();
  const { run, stored } = await deleteFromHome(deps, original, page);
  const remove = deps.savedSections.remove.bind(deps.savedSections);
  deps.savedSections.remove = async () => false;
  const failed = await run();
  assert.equal(failed.done, null);
  assert.equal(failed.deleted, false);
  assert.match((failed.failure as Error).message, /was not deleted/);
  assert.deepEqual(failed.editor!.sections, await stored());
  assert.equal(failed.editor!.sections.some(isLinkedSiteSection), false);

  deps.savedSections.remove = remove;
  const retried = await run();
  assert.equal(retried.deleted, true);
  assert.deepEqual(retried.editor!.sections, failed.editor!.sections);
});

test('after a delete a quiz on the page still has its right answers marked, and keeps them through a save (WC-366)', async () => {
  const { deps, original, page } = await twoLinkedCopies();
  const quiz = newSiteModule('quiz', 'main');
  assert.equal(quiz.type, 'quiz');
  const withQuiz = [...page, { ...newSiteSection('single', page), modules: [quiz] }];
  const { run, stored } = await deleteFromHome(deps, original, withQuiz);
  const { editor } = await run();
  const reloaded = await openSiteSectionsForEditor(deps.quizKeys, await stored(), await deps.savedSections.list());
  const marked = (s: SiteSection) => s.modules.flatMap((m) => (m.type === 'quiz' ? m.settings.questions.map((q) => q.correct) : []));
  assert.ok(marked(editor!.sections[2]).every((c) => c !== undefined) && marked(editor!.sections[2]).length > 0);
  assert.deepEqual(marked((await stored())[2]).filter((c) => c !== undefined), [], 'the page itself holds no answers');
  assert.deepEqual(siteSectionChanges(reloaded.sections, editor!.sections), [], 'what a reload would show');

  const home = (await deps.pages.list())[0];
  const resaved = await saveSitePageSections(deps, { actorId: 'dane', id: home.id, sections: editor!.sections }, TOOL);
  assert.deepEqual(marked(resaved.sections[2]), marked(editor!.sections[2]));
  assert.deepEqual(marked((await openSiteSectionsForEditor(deps.quizKeys, await stored(), [])).sections[2]), marked(editor!.sections[2]));
});

test('when the page cannot be read back after a delete, no sections are given and it says what is known (WC-366)', async () => {
  const { deps, original, page } = await twoLinkedCopies();
  const { run } = await deleteFromHome(deps, original, page);
  const list = deps.pages.list.bind(deps.pages);
  let reads = 0;
  deps.pages.list = async () => { if (++reads > 1) throw new Error('down'); return list(); };
  const out = await run();
  assert.equal(out.editor, null);
  assert.equal(out.deleted, true);
  deps.savedSections.list = async () => { throw new Error('down'); };
  assert.deepEqual({ ...(await run()), failure: undefined, unread: undefined }, { done: null, failure: undefined, deleted: null, editor: null, unread: undefined });
});

test('saving or changing a saved section refuses a module link that is not allowed, in words; nothing is saved', async () => {
  const deps = savedSetup();
  const bad = { ...newSiteSection(), modules: [{ ...newSiteModule('button', 'main'), settings: { label: 'Go', href: 'javascript:alert(1)' } }] };
  assert.match(await refused(saveReusableSection(deps, { actorId: 'dane', name: 'Bad', section: bad }, TOOL)), /^Module 1: The button link .* Nothing was saved\.$/);
  assert.equal(deps.savedSections.rows.length, 0);
  const original = await saveReusableSection(deps, { actorId: 'dane', name: 'Good', section: newSiteSection() }, TOOL);
  assert.match(await refused(changeSavedSection(deps, { actorId: 'dane', id: original.id, section: bad }, TOOL)), /button link/);
  assert.deepEqual((await deps.savedSections.list())[0].section.modules, []);
});

test('a linked section whose original cannot be read keeps the content it was saved with', () => {
  const s = { ...insertSavedSection({ id: '0f8fad5b-d9cb-469f-a165-70867728950e', name: 'Gone', section: normalizeSavedSectionContent({ layout: 'four-two' }), createdBy: null, tool: TOOL, createdAt: '', updatedAt: '' }, true) };
  assert.deepEqual(resolveSiteSections([s], []), [s]);
});

test('saving a reusable section refuses the wrong role, a blank, long or taken name, a non-section, a missing tool; nothing is saved', async () => {
  const deps = savedSetup();
  await saveReusableSection(deps, { actorId: 'dane', name: 'Footer', section: newSiteSection() }, TOOL);
  assert.match(await refused(saveReusableSection(deps, { actorId: 'vee', name: 'Other', section: newSiteSection() }, TOOL)), /Manage website/);
  assert.match(await refused(saveReusableSection(deps, { actorId: 'eddie', name: 'Other', section: newSiteSection() }, TOOL)), /Manage website/);
  assert.match(await refused(saveReusableSection(deps, { actorId: 'dane', name: '  ', section: newSiteSection() }, TOOL)), /needs a name/);
  assert.match(await refused(saveReusableSection(deps, { actorId: 'dane', name: 'x'.repeat(SITE_SAVED_SECTION_NAME_MAX + 1), section: newSiteSection() }, TOOL)), /at most/);
  assert.match(await refused(saveReusableSection(deps, { actorId: 'dane', name: 'footer', section: newSiteSection() }, TOOL)), /already a saved section called "Footer"/);
  assert.match(await refused(saveReusableSection(deps, { actorId: 'dane', name: 'List', section: [] }, TOOL)), /Only a section/);
  assert.match(await refused(saveReusableSection(deps, { actorId: 'dane', name: 'No tool', section: newSiteSection() }, '')), /tool/i);
  assert.equal(deps.savedSections.rows.length, 1);
});

test('changing a saved section refuses the wrong role or a missing original; a save that did not stick says so (rule 6)', async () => {
  const deps = savedSetup();
  const original = await saveReusableSection(deps, { actorId: 'dane', name: 'Footer', section: newSiteSection() }, TOOL);
  assert.match(await refused(changeSavedSection(deps, { actorId: 'vee', id: original.id, section: newSiteSection('two-column') }, TOOL)), /Manage website/);
  assert.match(await refused(changeSavedSection(deps, { actorId: 'dane', id: 'nope', section: newSiteSection('two-column') }, TOOL)), /not found/);
  deps.savedSections.failNextSave = true;
  assert.match(await refused(changeSavedSection(deps, { actorId: 'dane', id: original.id, section: newSiteSection('two-column') }, TOOL)), /did not save.*as it was/);
  assert.equal(deps.savedSections.rows[0].section.layout, 'single');
  deps.savedSections.failNextSave = true;
  assert.match(await refused(saveReusableSection(deps, { actorId: 'dane', name: 'Header', section: newSiteSection() }, TOOL)), /did not save/);
});

test('saved sections sort A to Z by name, ignoring capitals', () => {
  const row = (id: string, name: string) => ({ id, name, section: normalizeSavedSectionContent({}), createdBy: null, tool: TOOL, createdAt: '', updatedAt: '' });
  assert.deepEqual(sortSavedSections([row('1', 'footer'), row('2', 'Banner'), row('3', 'Header')]).map((s) => s.name), ['Banner', 'footer', 'Header']);
});

test('a section can be hidden on a phone or a desktop, and its columns stack on a phone unless told not to (WC-211)', () => {
  const [plain, phone, desk, side] = normalizeSiteSections([
    { id: 'plain', layout: 'two-column' },
    { id: 'phone', hideOnPhone: true },
    { id: 'desk', hideOnDesktop: true },
    { id: 'side', layout: 'two-column', stackOnPhone: false },
  ]);
  // Saved before WC-211, a section shows everywhere and stacks on a phone, as it always has.
  assert.deepEqual([plain.hideOnPhone, plain.hideOnDesktop, plain.stackOnPhone], [false, false, true]);
  // Only a real true hides; only a real false stops the stacking.
  assert.deepEqual(normalizeSiteSections([{ hideOnPhone: 'true', hideOnDesktop: 1, stackOnPhone: 'no' }]).map((s) => [s.hideOnPhone, s.hideOnDesktop, s.stackOnPhone]), [[false, false, true]]);
  assert.deepEqual(SITE_DEVICES.map((d) => [plain, phone, desk].filter((s) => siteSectionShowsOn(s, d.key)).map((s) => s.id)), [
    ['plain', 'desk'], // phone
    ['plain', 'phone', 'desk'], // a tablet shows every section
    ['plain', 'phone'], // desktop
  ]);
  assert.deepEqual(siteSectionClasses(plain), ['site-stack-phone']);
  assert.deepEqual(siteSectionClasses(phone), ['site-hide-phone', 'site-stack-phone']);
  assert.deepEqual(siteSectionClasses(desk), ['site-hide-desktop', 'site-stack-phone']);
  assert.deepEqual(siteSectionClasses(side), []);
  // A new section has the same defaults, so adding one and saving it changes nothing it did not say.
  const fresh = newSiteSection('two-column');
  assert.deepEqual([fresh.hideOnPhone, fresh.hideOnDesktop, fresh.stackOnPhone], [false, false, true]);
  assert.deepEqual(normalizeSiteSections([fresh]), [fresh]);
});

test('a page hidden on one screen says it has nothing to show there (WC-211)', () => {
  const words = { id: 'm', type: 'heading', cell: 'main', settings: { text: 'Hello', level: 'h2', color: '' } };
  const [onlyDesktop] = normalizeSiteSections([{ id: 'a', hideOnPhone: true, modules: [words] }]);
  assert.equal(sitePageHasContentOn([onlyDesktop], 'phone'), false);
  assert.equal(sitePageHasContentOn([onlyDesktop], 'tablet'), true);
  assert.equal(sitePageHasContentOn([onlyDesktop], 'desktop'), true);
});

test("the page's CSS draws phone and desktop at core's own widths (WC-211)", () => {
  // The preview and a visitor's screen share one set of rules, container queries on .site-page; they must use these numbers.
  const css = readFileSync(new URL('../app/globals.css', import.meta.url), 'utf8');
  assert.match(css, /\.site-page\s*\{[^}]*container:\s*site\s*\/\s*inline-size/);
  assert.ok(css.includes(`@container site (max-width: ${SITE_PHONE_MAX_WIDTH}px)`), 'phone rule');
  assert.ok(css.includes(`@container site (min-width: ${SITE_DESKTOP_MIN_WIDTH}px)`), 'desktop rule');
  for (const d of SITE_DEVICES) {
    const device = d.width <= SITE_PHONE_MAX_WIDTH ? 'phone' : d.width >= SITE_DESKTOP_MIN_WIDTH ? 'desktop' : 'tablet';
    assert.equal(device, d.key, `${d.label} is previewed at a ${d.key} width`);
  }
});

// WC-237: the Leaderboard module.
test('a Leaderboard module can be added beside the other four, and starts with its plain heading', () => {
  assert.deepEqual(SITE_MODULE_TYPES.map((t) => t.label).slice(0, 7), ['Heading', 'Text', 'Picture', 'Video', 'Video display table', 'Button', 'Leaderboard']);
  const m = newSiteModule('leaderboard', 'main');
  assert.equal(m.type, 'leaderboard');
  assert.deepEqual(m.settings, { heading: SITE_LEADERBOARD_HEADING });
  assert.equal(siteModuleProblem(m), null);
  // A leaderboard always draws on a live page: it says in words when it has nobody to show.
  assert.equal(siteModuleDrawsLive(m), true);
  assert.equal(sitePageHasContent([{ ...newSiteSection(), modules: [m] }]), true);
});

test("a Leaderboard module's heading is tidied on read: trimmed, cut to length, cleared on purpose kept clear", () => {
  const read = normalizeSiteModules([
    { id: 'a', type: 'leaderboard', cell: 'main', settings: { heading: '  Top players  ' } },
    { id: 'b', type: 'leaderboard', cell: 'main', settings: { heading: 'x'.repeat(SITE_HEADING_MAX + 50) } },
    { id: 'c', type: 'leaderboard', cell: 'main', settings: { heading: '' } },
    { id: 'd', type: 'leaderboard', cell: 'main' },
    { id: 'e', type: 'leaderboard', cell: 'main', settings: { heading: 42, rows: 50 } },
  ], 'single');
  assert.deepEqual(read.map((m) => m.settings), [
    { heading: 'Top players' },
    { heading: 'x'.repeat(SITE_HEADING_MAX) },
    { heading: '' },
    { heading: SITE_LEADERBOARD_HEADING },
    { heading: '' },
  ]);
});

test('a page saved before the Leaderboard module reads exactly as it did', () => {
  const old = [{ id: 's1', layout: 'single', modules: [{ id: 'h', type: 'heading', cell: 'main', settings: { text: 'Hi', level: 'h2', color: '' } }] }];
  const [section] = normalizeSiteSections(old);
  assert.deepEqual(section.modules, [{ id: 'h', type: 'heading', cell: 'main', settings: { text: 'Hi', level: 'h2', color: '' } }]);
});

// WC-265: the Recently completed tasks module.
test('a Recently completed tasks module can be added beside the others, and starts with its plain heading', () => {
  assert.deepEqual(SITE_MODULE_TYPES.map((t) => t.label), ['Heading', 'Text', 'Picture', 'Video', 'Video display table', 'Button', 'Leaderboard', 'Recently completed tasks', 'Currently working tasks', 'Latest members', 'Timeline slider', 'Poll', 'Quiz', 'Word cloud']);
  const m = newSiteModule('completed_tasks', 'main');
  assert.equal(m.type, 'completed_tasks');
  assert.deepEqual(m.settings, { heading: SITE_COMPLETED_TASKS_HEADING });
  assert.equal(SITE_COMPLETED_TASKS_HEADING, 'Recently completed tasks');
  assert.equal(siteModuleProblem(m), null);
  // It always draws on a live page: it says in words when no task is done yet.
  assert.equal(siteModuleDrawsLive(m), true);
  assert.equal(sitePageHasContent([{ ...newSiteSection(), modules: [m] }]), true);
});

// WC-307: the Currently working tasks module.
test('a Currently working tasks module can be added beside the others, and starts with its plain heading', () => {
  assert.deepEqual(SITE_MODULE_TYPES.map((t) => t.label), ['Heading', 'Text', 'Picture', 'Video', 'Video display table', 'Button', 'Leaderboard', 'Recently completed tasks', 'Currently working tasks', 'Latest members', 'Timeline slider', 'Poll', 'Quiz', 'Word cloud']);
  const m = newSiteModule('working_tasks', 'main');
  assert.equal(m.type, 'working_tasks');
  assert.deepEqual(m.settings, { heading: SITE_WORKING_TASKS_HEADING });
  assert.equal(SITE_WORKING_TASKS_HEADING, 'Currently working tasks');
  assert.equal(siteModuleProblem(m), null);
  assert.equal(siteModulesProblem([m]), null);
  // It always draws on a live page: it says in words when no task is being worked on.
  assert.equal(siteModuleDrawsLive(m), true);
  assert.equal(sitePageHasContent([{ ...newSiteSection(), modules: [m] }]), true);
});

test("a Currently working tasks module's bad settings are tidied on read, never breaking the page", () => {
  const read = normalizeSiteModules([
    { id: 'a', type: 'working_tasks', cell: 'main', settings: { heading: '  On the go  ' } },
    { id: 'b', type: 'working_tasks', cell: 'main', settings: { heading: 'x'.repeat(SITE_HEADING_MAX + 50) } },
    { id: 'c', type: 'working_tasks', cell: 'main', settings: { heading: '' } },
    { id: 'd', type: 'working_tasks', cell: 'main' },
    { id: 'e', type: 'working_tasks', cell: 'main', settings: { heading: 42, count: 50 } },
    { id: 'f', type: 'working_tasks', cell: 'nowhere', settings: 'not settings' },
  ], 'single');
  assert.deepEqual(read.map((m) => m.settings), [
    { heading: 'On the go' },
    { heading: 'x'.repeat(SITE_HEADING_MAX) },
    { heading: '' },
    { heading: SITE_WORKING_TASKS_HEADING },
    { heading: '' },
    { heading: SITE_WORKING_TASKS_HEADING },
  ]);
  assert.equal(read[5].cell, 'main');
});

test('a Currently working tasks module saves, reads back and moves between cells like any other', async () => {
  const deps = setup();
  const page = await addSitePage(deps, { actorId: 'dane', name: 'Home' }, TOOL);
  const m: SiteModule = { id: 'doing', type: 'working_tasks', cell: 'main', settings: { heading: 'In progress' } };
  const saved = await saveSitePageSections(deps, { actorId: 'dane', id: page.id, sections: [{ ...newSiteSection(), modules: [m] }] }, TOOL);
  assert.deepEqual(saved.sections[0].modules, [m]);
  const [two] = normalizeSiteSections([{ id: 's', layout: 'two-column', modules: [{ ...m, cell: 'right' }] }]);
  assert.deepEqual(two.modules.map((x) => [x.type, x.cell]), [['working_tasks', 'right']]);
  assert.deepEqual(siteModulesInLayout(two.modules, 'single').map((x) => [x.type, x.cell, x.settings]), [['working_tasks', 'main', { heading: 'In progress' }]]);
});

// WC-263: the Latest members module.
test('a Latest members module can be added beside the others, and starts with its plain heading', () => {
  assert.deepEqual(SITE_MODULE_TYPES.map((t) => t.label), ['Heading', 'Text', 'Picture', 'Video', 'Video display table', 'Button', 'Leaderboard', 'Recently completed tasks', 'Currently working tasks', 'Latest members', 'Timeline slider', 'Poll', 'Quiz', 'Word cloud']);
  const m = newSiteModule('latestMembers', 'main');
  assert.equal(m.type, 'latestMembers');
  assert.deepEqual(m.settings, { heading: SITE_LATEST_MEMBERS_HEADING });
  assert.equal(SITE_LATEST_MEMBERS_HEADING, 'Latest members');
  assert.equal(siteModuleProblem(m), null);
  assert.equal(siteModulesProblem([m]), null);
  // It always draws on a live page: it says in words when it has nobody to show.
  assert.equal(siteModuleDrawsLive(m), true);
  assert.equal(sitePageHasContent([{ ...newSiteSection(), modules: [m] }]), true);
});

test("a Recently completed tasks module's bad settings are tidied on read, never breaking the page", () => {
  const read = normalizeSiteModules([
    { id: 'a', type: 'completed_tasks', cell: 'main', settings: { heading: '  Just finished  ' } },
    { id: 'b', type: 'completed_tasks', cell: 'main', settings: { heading: 'x'.repeat(SITE_HEADING_MAX + 50) } },
    { id: 'c', type: 'completed_tasks', cell: 'main', settings: { heading: '' } },
    { id: 'd', type: 'completed_tasks', cell: 'main' },
    { id: 'e', type: 'completed_tasks', cell: 'main', settings: { heading: 42, count: 50, team: 'x' } },
    { id: 'f', type: 'completed_tasks', cell: 'nowhere', settings: 'not settings' },
  ], 'single');
  assert.deepEqual(read.map((m) => m.settings), [
    { heading: 'Just finished' },
    { heading: 'x'.repeat(SITE_HEADING_MAX) },
    { heading: '' },
    { heading: SITE_COMPLETED_TASKS_HEADING },
    { heading: '' },
    { heading: SITE_COMPLETED_TASKS_HEADING },
  ]);
  assert.equal(read[5].cell, 'main');
});

test('a Recently completed tasks module saves, reads back and moves between cells like any other', async () => {
  const deps = setup();
  const page = await addSitePage(deps, { actorId: 'dane', name: 'Home' }, TOOL);
  const m: SiteModule = { id: 'done', type: 'completed_tasks', cell: 'main', settings: { heading: 'Done lately' } };
  const saved = await saveSitePageSections(deps, { actorId: 'dane', id: page.id, sections: [{ ...newSiteSection(), modules: [m] }] }, TOOL);
  assert.deepEqual(saved.sections[0].modules, [m]);
  // In a two-column section it sits in the right-hand cell; back to one column, it moves to the only cell, not lost.
  const [two] = normalizeSiteSections([{ id: 's', layout: 'two-column', modules: [{ ...m, cell: 'right' }] }]);
  assert.deepEqual(two.modules.map((x) => [x.type, x.cell]), [['completed_tasks', 'right']]);
  assert.deepEqual(siteModulesInLayout(two.modules, 'single').map((x) => [x.type, x.cell, x.settings]), [['completed_tasks', 'main', { heading: 'Done lately' }]]);
});

test("a Latest members module's heading is tidied on read: trimmed, cut to length, cleared on purpose kept clear", () => {
  const read = normalizeSiteModules([
    { id: 'a', type: 'latestMembers', cell: 'main', settings: { heading: '  Newest  ' } },
    { id: 'b', type: 'latestMembers', cell: 'main', settings: { heading: 'x'.repeat(SITE_HEADING_MAX + 50) } },
    { id: 'c', type: 'latestMembers', cell: 'main', settings: { heading: '' } },
    { id: 'd', type: 'latestMembers', cell: 'main' },
    { id: 'e', type: 'latestMembers', cell: 'main', settings: { heading: 42, count: 50 } },
  ], 'single');
  assert.deepEqual(read.map((m) => m.settings), [
    { heading: 'Newest' },
    { heading: 'x'.repeat(SITE_HEADING_MAX) },
    { heading: '' },
    { heading: SITE_LATEST_MEMBERS_HEADING },
    { heading: '' },
  ]);
});

test('a Latest members module is saved and read back as it was', async () => {
  const deps = setup();
  const page = await addSitePage(deps, { actorId: 'dane', name: 'Members' }, TOOL);
  const section = newSiteSection();
  const m: SiteModule = { id: 'lm', type: 'latestMembers', cell: 'main', settings: { heading: 'Welcome our newest' } };
  section.modules = [m];
  const saved = await saveSitePageSections(deps, { actorId: 'dane', id: page.id, sections: [section] }, TOOL);
  assert.deepEqual(saved.sections[0].modules, [m]);
  const reread = (await deps.pages.list()).find((p) => p.id === page.id);
  assert.deepEqual(normalizeSiteSections(reread?.sections)[0].modules, [m]);
});

test('latest members module: no database settings says so, whoever the visitor is', () => {
  assert.equal(latestMembersAccess({ signedIn: true, checkFailed: false, role: 'admin' }, false), 'no-database');
  assert.equal(latestMembersAccess({ signedIn: false, checkFailed: true, role: null }, false), 'no-database');
});

test('latest members module: a failed sign-in check is never told to sign in', () => {
  assert.equal(latestMembersAccess({ signedIn: false, checkFailed: true, role: null }, true), 'check-failed');
});

test('latest members module: a signed-out visitor reads nothing and sees no names', () => {
  assert.equal(latestMembersAccess({ signedIn: false, checkFailed: false, role: null }, true), 'signed-out');
  // Even a role passed in by mistake does not open it to a signed-out visitor.
  assert.equal(latestMembersAccess({ signedIn: false, checkFailed: false, role: 'admin' }, true), 'signed-out');
});

test('latest members module: a role that could not be read says so', () => {
  assert.equal(latestMembersAccess({ signedIn: true, checkFailed: false, role: null }, true), 'role-failed');
});

test('latest members module: a role without "View members" is told so; with it, the members are read', () => {
  for (const r of ROLES) assert.equal(latestMembersAccess({ signedIn: true, checkFailed: false, role: r.key }, true), 'read', r.key);
  const noView = { admin: ['member.read'], viewer: ['task.read'] };
  assert.equal(latestMembersAccess({ signedIn: true, checkFailed: false, role: 'viewer', grants: noView }, true), 'not-allowed');
  assert.equal(latestMembersAccess({ signedIn: true, checkFailed: false, role: 'admin', grants: noView }, true), 'read');
});

// ── Renaming and deleting a saved section (WC-246) ────────────────────────

test('the rename-and-delete migration grants a name change and a delete to a website manager only', () => {
  const sql = readFileSync(new URL('../supabase/migrations/20261127120000_site_sections_rename_delete.sql', import.meta.url), 'utf8');
  assert.match(sql, /grant update \(name\) on public\.site_sections to authenticated/);
  assert.match(sql, /grant delete on public\.site_sections to authenticated/);
  assert.match(sql, /for delete to authenticated using \(\(select private\.may\('site\.edit'\)\)\)/);
  assert.doesNotMatch(sql, /\banon\b.*grant|grant [^;]* to anon/);
});

test('a website manager renames a saved section; the name is tidied, read back, and its own name in other capitals is allowed', async () => {
  const deps = savedSetup();
  const original = await saveReusableSection(deps, { actorId: 'dane', name: 'Test header', section: newSiteSection() }, TOOL);
  const renamed = await renameSavedSection(deps, { actorId: 'dane', id: original.id, name: '  Site   header ' }, TOOL);
  assert.equal(renamed.name, 'Site header');
  assert.equal(renamed.id, original.id);
  assert.equal((await deps.savedSections.list())[0].name, 'Site header');
  const recased = await renameSavedSection(deps, { actorId: 'dane', id: original.id, name: 'SITE HEADER' }, TOOL);
  assert.equal(recased.name, 'SITE HEADER');
});

test("renaming refuses the wrong role, a blank, long or taken name, a missing original or tool; a rename that did not stick says so; nothing changes", async () => {
  const deps = savedSetup();
  const original = await saveReusableSection(deps, { actorId: 'dane', name: 'Header', section: newSiteSection() }, TOOL);
  await saveReusableSection(deps, { actorId: 'dane', name: 'Footer', section: newSiteSection() }, TOOL);
  const rename = (actorId: string, name: string, id = original.id, tool = TOOL) => refused(renameSavedSection(deps, { actorId, id, name }, tool));
  assert.match(await rename('vee', 'New'), /Manage website/);
  assert.match(await rename('eddie', 'New'), /Manage website/);
  assert.match(await rename('dane', '   '), /needs a name/);
  assert.match(await rename('dane', 'x'.repeat(SITE_SAVED_SECTION_NAME_MAX + 1)), /at most 80/);
  assert.match(await rename('dane', 'footer'), /already a saved section called "Footer"/);
  assert.match(await rename('dane', 'New', 'nope'), /not found/);
  assert.match(await rename('dane', 'New', original.id, ''), /tool/i);
  deps.savedSections.failNextSave = true;
  assert.match(await rename('dane', 'New'), /did not save\. It is still called "Header"/);
  assert.deepEqual((await deps.savedSections.list()).map((s) => s.name), ['Header', 'Footer']);
});

test('copyFollowersOf turns only the sections that follow this original into plain copies of its current content', async () => {
  const deps = savedSetup();
  const header = await saveReusableSection(deps, { actorId: 'dane', name: 'Header', section: { ...newSiteSection('two-column'), background: '#112233' } }, TOOL);
  const footer = await saveReusableSection(deps, { actorId: 'dane', name: 'Footer', section: newSiteSection('single') }, TOOL);
  // A linked section whose stored fallback is out of date: the copy takes the original's current content.
  const stale = { ...insertSavedSection(header, true), layout: 'single' as const, background: '' };
  const other = insertSavedSection(footer, true, [stale]);
  const plain = newSiteSection('three-column', [stale, other]);
  const out = copyFollowersOf([stale, other, plain], header);
  assert.equal(out[0].linked, false);
  assert.equal(out[0].savedSectionId, header.id, 'the copy still remembers where it came from');
  assert.equal(out[0].id, stale.id);
  assert.equal(out[0].layout, 'two-column');
  assert.equal(out[0].background, '#112233');
  assert.deepEqual(out[1], other);
  assert.deepEqual(out[2], plain);
});

test('deleting a saved section turns every page that follows it into a plain copy first, with the same content, then deletes it', async () => {
  const deps = savedSetup();
  const original = await saveReusableSection(deps, { actorId: 'dane', name: 'Site header', section: { ...newSiteSection('two-column'), modules: [newSiteModule('heading', 'left')] } }, TOOL);
  const home = await addSitePage(deps, { actorId: 'dane', name: 'Home' }, TOOL);
  const about = await addSitePage(deps, { actorId: 'dane', name: 'About' }, TOOL);
  const untouched = await addSitePage(deps, { actorId: 'dane', name: 'Contact' }, TOOL);
  const onHome = insertSavedSection(original, true);
  const onAbout = insertSavedSection(original, true);
  await saveSitePageSections(deps, { actorId: 'dane', id: home.id, sections: [onHome] }, TOOL);
  await saveSitePageSections(deps, { actorId: 'dane', id: about.id, sections: [newSiteSection(), onAbout] }, TOOL);
  await saveSitePageSections(deps, { actorId: 'dane', id: untouched.id, sections: [insertSavedSection(original, false)] }, TOOL);
  const saved = await deps.savedSections.list();
  const before = new Map((await deps.pages.list()).map((p) => [p.id, resolveSiteSections(p.sections, saved)]));
  const contactBefore = (await deps.pages.list()).find((p) => p.id === untouched.id)!.updatedAt;

  const done = await deleteSavedSection(deps, { actorId: 'dane', id: original.id }, TOOL);
  assert.deepEqual(done, { name: 'Site header', pagesCopied: 2 });
  assert.equal(deps.savedSections.rows.length, 0);
  for (const page of await deps.pages.list()) {
    const was = before.get(page.id)!;
    assert.equal(page.sections.some(isLinkedSiteSection), false, `${page.name} follows nothing now`);
    // What the page shows is what it showed, only no longer locked.
    assert.deepEqual(resolveSiteSections(page.sections, []).map((s) => ({ ...s, linked: undefined })), was.map((s) => ({ ...s, linked: undefined })), page.name);
  }
  assert.equal((await deps.pages.list()).find((p) => p.id === untouched.id)!.updatedAt, contactBefore, 'a page that only held a plain copy is not rewritten');
});

test('if a page cannot be rewritten, the saved section is not deleted and the page is named (rule 6)', async () => {
  const deps = savedSetup();
  const original = await saveReusableSection(deps, { actorId: 'dane', name: 'Banner', section: newSiteSection() }, TOOL);
  const home = await addSitePage(deps, { actorId: 'dane', name: 'Home' }, TOOL);
  await saveSitePageSections(deps, { actorId: 'dane', id: home.id, sections: [insertSavedSection(original, true)] }, TOOL);
  deps.pages.failNextSave = true;
  assert.match(await refused(deleteSavedSection(deps, { actorId: 'dane', id: original.id }, TOOL)), /The page "Home" could not be turned into a plain copy of "Banner", so it was not deleted/);
  assert.equal(deps.savedSections.rows.length, 1);
  assert.equal((await deps.pages.list())[0].sections[0].linked, true);
  // A page store that throws is treated the same.
  deps.pages.update = async () => { throw new Error('refused'); };
  assert.match(await refused(deleteSavedSection(deps, { actorId: 'dane', id: original.id }, TOOL)), /"Home" could not/);
  assert.equal(deps.savedSections.rows.length, 1);
});

test('deleting refuses the wrong role, a missing original or tool; a delete that did not stick says so', async () => {
  const deps = savedSetup();
  const original = await saveReusableSection(deps, { actorId: 'dane', name: 'Footer', section: newSiteSection() }, TOOL);
  const del = (actorId: string, id = original.id, tool = TOOL) => refused(deleteSavedSection(deps, { actorId, id }, tool));
  assert.match(await del('vee'), /Manage website/);
  assert.match(await del('eddie'), /Manage website/);
  assert.match(await del('dane', 'nope'), /not found/);
  assert.match(await del('dane', original.id, ''), /tool/i);
  deps.savedSections.failNextSave = true;
  assert.match(await del('dane'), /"Footer" was not deleted; try again\.$/);
  assert.equal(deps.savedSections.rows.length, 1);
  assert.deepEqual(await deleteSavedSection(deps, { actorId: 'dane', id: original.id }, TOOL), { name: 'Footer', pagesCopied: 0 });
});

// Uploading a picture for a picture module (WC-251).
test('only a website manager may upload a picture, and only a png, jpeg, gif or webp of at most 5 MB', async () => {
  const deps = setup();
  const plan = (actorId: string, file: { name: unknown; type: unknown; sizeBytes: unknown }, randomId = 'r1') =>
    planSiteImageUpload(deps, { actorId, ...file, randomId });
  const photo = { name: 'Team photo (2026).JPG', type: 'image/jpeg', sizeBytes: 1024 };
  assert.deepEqual(await plan('dane', photo), { path: 'r1/Team_photo_2026_.JPG' });
  assert.match(await refused(plan('eddie', photo)), /Manage website.*Nothing was uploaded/);
  assert.match(await refused(plan('vee', photo)), /Manage website/);
  assert.match(await refused(plan('stranger', photo)), /Manage website/);
  // The database's grants decide, as for every other website change.
  assert.deepEqual(await planSiteImageUpload({ ...deps, grants: { editor: ['site.edit'] } }, { actorId: 'eddie', ...photo, randomId: 'r2' }), { path: 'r2/Team_photo_2026_.JPG' });

  for (const type of SITE_IMAGE_UPLOAD_TYPES) assert.equal(siteImageUploadProblem({ name: 'a', type, sizeBytes: 1 }), null, type);
  assert.match(await refused(plan('dane', { name: 'notes.pdf', type: 'application/pdf', sizeBytes: 10 })), /"notes\.pdf" is not a picture.*PNG, JPEG, GIF or WebP/);
  assert.match(siteImageUploadProblem({ name: 'logo.svg', type: 'image/svg+xml', sizeBytes: 10 }) ?? '', /not a picture/);
  assert.match(siteImageUploadProblem({ name: 'x.png', type: '', sizeBytes: 10 }) ?? '', /not a picture/);
  assert.equal(siteImageUploadProblem({ name: 'big.png', type: 'image/png', sizeBytes: SITE_IMAGE_UPLOAD_MAX_BYTES }), null);
  assert.match(siteImageUploadProblem({ name: 'big.png', type: 'image/png', sizeBytes: SITE_IMAGE_UPLOAD_MAX_BYTES + 1 }) ?? '', /"big\.png" is 5\.1 MB.*at most 5 MB/);
  // Rounded up: 5,300,000 bytes is 5.05 MB, never shown as "5.0 MB".
  assert.match(siteImageUploadProblem({ name: 'big.png', type: 'image/png', sizeBytes: 5_300_000 }) ?? '', /is 5\.1 MB/);
  assert.match(siteImageUploadProblem({ name: 'e.png', type: 'image/png', sizeBytes: 0 }) ?? '', /empty/);
  assert.match(siteImageUploadProblem({ name: '  ', type: 'image/png', sizeBytes: 1 }) ?? '', /file name/);
});

test('an uploaded picture is stored under its own random folder, its name unable to step out of it', () => {
  const sneaky = siteImagePath('abc', '../../etc/passwd.png');
  assert.equal(sneaky, 'abc/__.._etc_passwd.png');
  assert.equal(sneaky.split('/').length, 2, 'no slash survives from the name');
  assert.equal(siteImagePath('abc', '.hidden.png'), 'abc/_hidden.png');
  assert.equal(siteImagePath('abc', '日本'), 'abc/_');
  assert.equal(siteImagePath('abc', 'a'.repeat(300) + '.png').length, 'abc/'.length + 120);
  // A long name whose last 120 characters start with a dot still never makes a hidden file.
  const cut = siteImagePath('abc', 'a'.repeat(50) + '.' + 'b'.repeat(119)).split('/')[1];
  assert.equal(cut, '_' + 'b'.repeat(119));
});

test('an upload that finishes late sets only its own picture, on the page as it is by then', () => {
  const page = normalizeSiteSections([
    { id: 's1', layout: 'single', modules: [{ id: 'pic', type: 'image', cell: 'main', settings: { url: 'https://old.example/a.png' } }, { id: 'h', type: 'heading', cell: 'main', settings: { text: 'Hello' } }] },
    { id: 's2', layout: 'single', modules: [{ id: 'other', type: 'image', cell: 'main', settings: { url: 'https://old.example/b.png' } }] },
  ]);
  const url = 'https://store.example/new.png';
  const pic = (sections: SiteSection[]) => sections.flatMap((s) => s.modules).find((m) => m.id === 'pic');
  const urlOf = (m: SiteModule | undefined) => (m?.type === 'image' ? m.settings.url : undefined);
  // While it uploaded, the manager edited the heading and moved the picture's section down.
  const edited = page.map((s) => (s.id === 's1' ? { ...s, modules: s.modules.map((m) => (m.type === 'heading' ? { ...m, settings: { ...m.settings, text: 'Changed' } } : m)) } : s)).reverse();
  const after = withSiteImageUrl(edited, 'pic', url);
  assert.equal(urlOf(pic(after)), url);
  assert.deepEqual(after.map((s) => s.id), ['s2', 's1'], 'the move is kept');
  const heading = after[1].modules.find((m) => m.id === 'h');
  assert.equal(heading?.type === 'heading' ? heading.settings.text : undefined, 'Changed', 'the other edit is kept');
  assert.equal(urlOf(after[0].modules[0]), 'https://old.example/b.png', 'no other picture changes');
  assert.equal(after[0], edited[0], 'an untouched section is the same object');
  // The module was removed meanwhile: nothing changes.
  const gone = edited.map((s) => ({ ...s, modules: s.modules.filter((m) => m.id !== 'pic') }));
  assert.deepEqual(withSiteImageUrl(gone, 'pic', url), gone);
  // A heading of that id, or a section locked to its original, is never changed.
  assert.deepEqual(withSiteImageUrl(edited, 'h', url), edited);
  const locked = edited.map((s) => (s.id === 's1' ? { ...s, savedSectionId: 'o1', linked: true } : s));
  assert.equal(urlOf(pic(withSiteImageUrl(locked, 'pic', url))), 'https://old.example/a.png');
});

test('AI word-cloud weights are applied to the page as it is when they land, only to words still as asked (WC-349)', () => {
  const cloud = (id: string, words: { id: string; text: string; weight: number }[]) =>
    ({ id, cell: 'main', type: 'wordCloud', settings: { ...(newSiteModule('wordCloud', 'main') as Extract<SiteModule, { type: 'wordCloud' }>).settings, words } }) as SiteModule;
  const section = (id: string, modules: SiteModule[], extra = {}) => ({ id, layout: 'one', modules, ...extra }) as unknown as SiteSection;
  const wordsOf = (s: SiteSection[], sid: string) => {
    const m = s.find((x) => x.id === sid)?.modules[0];
    return m?.type === 'wordCloud' ? m.settings.words : [];
  };
  const page = [
    section('s1', [cloud('c', [{ id: 'a', text: 'one', weight: 5 }, { id: 'b', text: 'two', weight: 5 }, { id: 'c', text: 'three', weight: 5 }])]),
    section('s2', [cloud('d', [{ id: 'a', text: 'one', weight: 5 }])]),
  ];
  const asked = [{ id: 'a', text: 'one' }, { id: 'b', text: 'two' }, { id: 'c', text: 'three' }];
  // Meanwhile: word b was retyped, word c removed, and the sections were reordered.
  const edited = page.map((s) => (s.id === 's1' ? section('s1', [cloud('c', [{ id: 'a', text: 'one', weight: 5 }, { id: 'b', text: 'twos', weight: 5 }])]) : s)).reverse();
  const after = withSiteWordCloudWeights(edited, 'c', asked, [9, 2, 7]);
  assert.deepEqual(after.map((s) => s.id), ['s2', 's1'], 'the reorder is kept');
  assert.deepEqual(wordsOf(after, 's1').map((w) => [w.text, w.weight]), [['one', 9], ['twos', 5]], 'the retyped word keeps its weight; the removed one is not brought back');
  assert.equal(after[0], edited[0], 'another section is the same object');
  assert.deepEqual(withSiteWordCloudWeights(edited, 'gone', asked, [9, 2, 7]), edited, 'a removed module changes nothing');
  const locked = edited.map((s) => (s.id === 's1' ? { ...s, savedSectionId: 'o1', linked: true } : s));
  assert.deepEqual(wordsOf(withSiteWordCloudWeights(locked, 'c', asked, [9, 2, 7]), 's1').map((w) => w.weight), [5, 5], 'a locked section is never changed');
});

test('the site-images bucket is public to read, its limits match core, and only Manage website may add to it', () => {
  const sql = readFileSync(new URL('../supabase/migrations/20261128140000_site_images.sql', import.meta.url), 'utf8').replace(/--.*$/gm, '');
  const types = `array[${SITE_IMAGE_UPLOAD_TYPES.map((t) => `'${t}'`).join(', ')}]`;
  assert.match(sql, new RegExp(`values \\('${SITE_IMAGES_BUCKET}', '${SITE_IMAGES_BUCKET}', true, ${SITE_IMAGE_UPLOAD_MAX_BYTES}, ${types.replace(/[[\]+]/g, '\\$&')}\\)`));
  assert.equal(sql.split(types).length - 1, 2, 'the allowed types are set both on making and on re-running');
  assert.match(sql, /set public = true,\s+file_size_limit = 5242880/);
  // One write rule, for adding, and only for a role with Manage website. No update or delete rule.
  const policies = [...sql.matchAll(/create policy "([^"]+)" on storage\.objects\s+for (\w+) to (\w+)\s+with check \(([^;]+)\);/g)];
  assert.equal((sql.match(/create policy/g) ?? []).length, 1);
  assert.equal(policies.length, 1);
  assert.equal(policies[0][2], 'insert');
  assert.equal(policies[0][3], 'authenticated');
  assert.match(policies[0][4], /bucket_id = 'site-images' and \(select private\.may\('site\.edit'\)\)/);
});

// WC-264: the Timeline slider module (Dane chose "C": the timeframe only, no type filter for now).
test('a Timeline slider can be added beside the others, and starts on All time with Home\'s heading', () => {
  assert.equal(SITE_MODULE_TYPES.at(-4)?.label, 'Timeline slider');
  const m = newSiteModule('timeline', 'main');
  assert.equal(m.type, 'timeline');
  assert.deepEqual(m.settings, { heading: SITE_TIMELINE_HEADING, timeframe: 'all' });
  assert.equal(SITE_TIMELINE_HEADING, 'Evolution of WaveCenter');
  assert.equal(siteModuleProblem(m), null);
  assert.equal(siteModulesProblem([{ modules: [m] }]), null);
  // It always draws on a live page: it says in words when it has nothing to show.
  assert.equal(siteModuleDrawsLive(m), true);
  assert.equal(sitePageHasContent([{ ...newSiteSection(), modules: [m] }]), true);
  assert.deepEqual(SITE_TIMELINE_TIMEFRAMES.map((t) => t.label), ['All time', 'Last 7 days', 'Last 30 days', 'Last 90 days', 'Last year']);
  assert.equal(siteTimelineTimeframeLabel('30d'), 'Last 30 days');
});

test("a Timeline slider's stored settings are tidied on read, never breaking the page", () => {
  const read = normalizeSiteModules([
    { id: 'a', type: 'timeline', cell: 'main', settings: { heading: '  Lately  ', timeframe: '30d' } },
    { id: 'b', type: 'timeline', cell: 'main', settings: { heading: 'x'.repeat(SITE_HEADING_MAX + 50), timeframe: '1y' } },
    { id: 'c', type: 'timeline', cell: 'main', settings: { heading: '', timeframe: 'forever' } },
    { id: 'd', type: 'timeline', cell: 'main' },
    { id: 'e', type: 'timeline', cell: 'main', settings: { heading: 42, timeframe: 30, types: ['fix'] } },
    { id: 'f', type: 'timeline', cell: 'nowhere', settings: 'not settings' },
  ], 'single');
  assert.deepEqual(read.map((m) => m.settings), [
    { heading: 'Lately', timeframe: '30d' },
    { heading: 'x'.repeat(SITE_HEADING_MAX), timeframe: '1y' },
    { heading: '', timeframe: 'all' },
    { heading: SITE_TIMELINE_HEADING, timeframe: 'all' },
    { heading: '', timeframe: 'all' },
    { heading: SITE_TIMELINE_HEADING, timeframe: 'all' },
  ]);
  assert.equal(read[5].cell, 'main');
});

test('a Timeline slider with a timeframe it does not have is refused in plain words, and nothing is saved', async () => {
  const deps = setup();
  const page = await addSitePage(deps, { actorId: 'dane', name: 'Story' }, TOOL);
  const bad = { id: 'tl', type: 'timeline', cell: 'main', settings: { heading: 'Story', timeframe: 'forever' } };
  assert.equal(siteModuleProblem(bad), '"forever" is not a timeframe the timeline slider has. Choose All time, Last 7 days, Last 30 days, Last 90 days or Last year.');
  const problem = await refused(saveSitePageSections(deps, { actorId: 'dane', id: page.id, sections: [{ ...newSiteSection(), modules: [bad] }] }, TOOL));
  assert.match(problem, /^Section 1, module 1: "forever" is not a timeframe/);
  const reread = (await deps.pages.list()).find((p) => p.id === page.id);
  assert.deepEqual(reread?.sections ?? [], []);
});

test('a Timeline slider is saved and read back as it was', async () => {
  const deps = setup();
  const page = await addSitePage(deps, { actorId: 'dane', name: 'Story' }, TOOL);
  const m: SiteModule = { id: 'tl', type: 'timeline', cell: 'main', settings: { heading: 'This quarter', timeframe: '90d' } };
  const saved = await saveSitePageSections(deps, { actorId: 'dane', id: page.id, sections: [{ ...newSiteSection(), modules: [m] }] }, TOOL);
  assert.deepEqual(saved.sections[0].modules, [m]);
  const reread = (await deps.pages.list()).find((p) => p.id === page.id);
  assert.deepEqual(normalizeSiteSections(reread?.sections)[0].modules, [m]);
});

test("a Timeline slider's timeframe counts back whole days from now; All time keeps every change", () => {
  const now = new Date('2026-11-28T21:00:00Z');
  assert.equal(siteTimelineSince('all', now), null);
  assert.equal(siteTimelineSince('7d', now)?.toISOString(), '2026-11-21T21:00:00.000Z');
  assert.equal(siteTimelineSince('30d', now)?.toISOString(), '2026-10-29T21:00:00.000Z');
  assert.equal(siteTimelineSince('90d', now)?.toISOString(), '2026-08-30T21:00:00.000Z');
  assert.equal(siteTimelineSince('1y', now)?.toISOString(), '2025-11-28T21:00:00.000Z');
  const since = siteTimelineSince('30d', now);
  assert.equal(siteTimelineKeeps('2026-11-27T10:00:00+00:00', since), true);
  assert.equal(siteTimelineKeeps('2026-10-29T21:00:00Z', since), true, 'the first moment of the window is inside it');
  assert.equal(siteTimelineKeeps('2026-10-29T20:59:59Z', since), false);
  assert.equal(siteTimelineKeeps(null, since), false, 'a change with no readable date is outside any window');
  assert.equal(siteTimelineKeeps('not a date', since), false);
  assert.equal(siteTimelineKeeps('2020-01-01T00:00:00Z', null), true);
  assert.equal(siteTimelineKeeps(null, null), true);
});

// WC-301: one published page can be the home page a signed-in member sees at `/`.

async function withPublishedPages() {
  const { deps, test1, about } = await withPages();
  await changeSitePage(deps, { actorId: 'dane', id: test1.id, isPublished: true }, TOOL);
  await changeSitePage(deps, { actorId: 'dane', id: about.id, isPublished: true }, TOOL);
  return { deps, test1, about };
}

const homes = (deps: ReturnType<typeof setup>) => deps.pages.rows.filter((p) => p.isHome).map((p) => p.id);

test('a new page is not the home page', async () => {
  const { test1 } = await withPages();
  assert.equal(test1.isHome, false);
});

test('a website manager marks a published page as the home page, read back', async () => {
  const { deps, test1 } = await withPublishedPages();
  const home = await setSiteHomePage(deps, { actorId: 'dane', id: test1.id }, TOOL);
  assert.equal(home?.id, test1.id);
  assert.equal(home?.isHome, true);
  assert.deepEqual(homes(deps), [test1.id]);
});

test('marking a second page as home leaves exactly one home page', async () => {
  const { deps, test1, about } = await withPublishedPages();
  await setSiteHomePage(deps, { actorId: 'dane', id: test1.id }, TOOL);
  await setSiteHomePage(deps, { actorId: 'dane', id: about.id }, TOOL);
  assert.deepEqual(homes(deps), [about.id]);
  // Marking the home page again changes nothing.
  await setSiteHomePage(deps, { actorId: 'dane', id: about.id }, TOOL);
  assert.deepEqual(homes(deps), [about.id]);
});

test('clearing the home page leaves none', async () => {
  const { deps, test1 } = await withPublishedPages();
  await setSiteHomePage(deps, { actorId: 'dane', id: test1.id }, TOOL);
  assert.equal(await setSiteHomePage(deps, { actorId: 'dane', id: null }, TOOL), null);
  assert.deepEqual(homes(deps), []);
});

test('a draft cannot be the home page, and the home page cannot go back to a draft', async () => {
  const { deps, test1, about } = await withPages();
  assert.equal(await refused(setSiteHomePage(deps, { actorId: 'dane', id: test1.id }, TOOL)),
    '"Test" is a draft, and a draft cannot be the home page. Publish it first. Nothing was saved.');
  assert.deepEqual(homes(deps), []);
  await changeSitePage(deps, { actorId: 'dane', id: about.id, isPublished: true }, TOOL);
  await setSiteHomePage(deps, { actorId: 'dane', id: about.id }, TOOL);
  assert.equal(await refused(changeSitePage(deps, { actorId: 'dane', id: about.id, isPublished: false }, TOOL)),
    '"About us" is the home page, so it cannot go back to a draft. Stop it being the home page first. Nothing was saved.');
  assert.equal(deps.pages.rows.find((p) => p.id === about.id)?.isPublished, true);
  // The store refuses it too, as the database's check does.
  await assert.rejects(deps.pages.update(about.id, { isPublished: false }, TOOL), /site_pages_home_is_published/);
});

test('a role without Manage website cannot choose the home page', async () => {
  const { deps, test1 } = await withPublishedPages();
  for (const who of ['eddie', 'vee', 'stranger']) {
    assert.match(await refused(setSiteHomePage(deps, { actorId: who, id: test1.id }, TOOL)), /may not manage the website.*choose the home page/);
    assert.match(await refused(setSiteHomePage(deps, { actorId: who, id: null }, TOOL)), /may not manage the website/);
  }
  assert.deepEqual(homes(deps), []);
});

test('a missing page, a missing tool, or a change that did not stick are refused in plain words', async () => {
  const { deps, test1 } = await withPublishedPages();
  assert.match(await refused(setSiteHomePage(deps, { actorId: 'dane', id: 'nope' }, TOOL)), /was not found/);
  assert.match(await refused(setSiteHomePage(deps, { actorId: 'dane', id: test1.id }, '')), /must name the tool/);
  deps.pages.failNextSave = true;
  assert.equal(await refused(setSiteHomePage(deps, { actorId: 'dane', id: test1.id }, TOOL)), 'The home page did not change. It is as it was; try again.');
  assert.deepEqual(homes(deps), []);
  await setSiteHomePage(deps, { actorId: 'dane', id: test1.id }, TOOL);
  deps.pages.failNextSave = true;
  assert.equal(await refused(setSiteHomePage(deps, { actorId: 'dane', id: null }, TOOL)), 'The home page was not cleared. It is as it was; try again.');
  assert.deepEqual(homes(deps), [test1.id]);
});

test('deleting the home page leaves no home page, so `/` shows the dashboard', async () => {
  const { deps, test1 } = await withPublishedPages();
  await setSiteHomePage(deps, { actorId: 'dane', id: test1.id }, TOOL);
  await deleteSitePage(deps, { actorId: 'dane', id: test1.id }, TOOL);
  assert.deepEqual(homes(deps), []);
});

test('`/` shows only a published home page', () => {
  const at = '2026-11-29T00:00:00Z';
  const page: SitePage = { id: 'p1', name: 'Welcome', slug: 'welcome', isPublished: true, isHome: true, createdBy: null, tool: TOOL, createdAt: at, updatedAt: at, sections: [] };
  assert.equal(homeSitePage(page), page);
  assert.equal(homeSitePage({ ...page, isPublished: false }), null);
  assert.equal(homeSitePage({ ...page, isHome: false }), null);
  assert.equal(homeSitePage(null), null);
});

test('the home-page migration keeps one home page, never a draft, chosen by a website manager only', () => {
  const sql = readFileSync(new URL('../supabase/migrations/20261129160000_site_pages_home.sql', import.meta.url), 'utf8');
  assert.match(sql, /add column if not exists is_home boolean not null default false/);
  assert.match(sql, /check \(not is_home or is_published\)/);
  assert.match(sql, /create unique index if not exists site_pages_one_home on public\.site_pages \(\(true\)\) where is_home/);
  assert.match(sql, /grant update \(is_home\) on public\.site_pages to authenticated/);
  assert.match(sql, /security invoker/);
  assert.match(sql, /private\.may\('site\.edit'\)/);
  assert.match(sql, /revoke execute on function public\.set_site_home_page\(uuid\) from public, anon/);
});

// ── A module's style (WC-313) ───────────────────────────────────────────────

test('a module saved before WC-313 has no style and reads back exactly as stored', () => {
  const stored = [{ id: 's1', layout: 'single', modules: [{ id: 'm1', type: 'heading', cell: 'main', settings: { text: 'Hi', level: 'h2', color: '' } }] }];
  const [section] = normalizeSiteSections(stored);
  assert.deepEqual(section.modules[0], { id: 'm1', type: 'heading', cell: 'main', settings: { text: 'Hi', level: 'h2', color: '' } });
  assert.equal('style' in section.modules[0], false);
  assert.deepEqual(siteModuleStyle(section.modules[0]), {});
  assert.deepEqual(siteModuleStyleOf(section.modules[0]), SITE_MODULE_STYLE_DEFAULT);
  // A style that is all defaults is not stored either.
  const [again] = normalizeSiteSections([{ ...stored[0], modules: [{ ...stored[0].modules[0], style: { ...SITE_MODULE_STYLE_DEFAULT } }] }]);
  assert.equal('style' in again.modules[0], false);
});

test('a module style is tidied on load: bad colours none, sizes clamped to whole pixels, odd alignment follows the section', () => {
  assert.equal(normalizeSiteModuleStyle(null), undefined);
  assert.equal(normalizeSiteModuleStyle('red'), undefined);
  assert.equal(normalizeSiteModuleStyle([]), undefined);
  const style = normalizeSiteModuleStyle({
    background: 'red; position: fixed', borderWidth: 99, borderColor: 'url(x)', borderRadius: -4, paddingTop: '12.6',
    paddingRight: 'lots', paddingBottom: 1e9, paddingLeft: 8, marginTop: 7, marginBottom: null, alignment: 'justify',
  });
  assert.deepEqual(style, {
    background: '', borderWidth: SITE_MODULE_BORDER_MAX, borderColor: SITE_MODULE_STYLE_DEFAULT.borderColor, borderRadius: 0,
    paddingTop: 13, paddingRight: 0, paddingBottom: SITE_MODULE_SPACE_MAX, paddingLeft: 8, marginTop: 7, marginBottom: 0, alignment: 'section',
  });
  assert.equal(normalizeSiteModuleStyle({ background: '#ABC', borderRadius: 500 })?.background, '#aabbcc');
  assert.equal(normalizeSiteModuleStyle({ borderRadius: 500 })?.borderRadius, SITE_MODULE_RADIUS_MAX);
  assert.deepEqual(SITE_MODULE_ALIGNMENTS.map((a) => a.key), ['section', 'left', 'center', 'right']);
});

test('a module style turns into CSS property names, only what is set', () => {
  const m = withSiteModuleStyle(newSiteModule('heading', 'main'), {
    background: '#f0f4f8', borderWidth: 2, borderColor: '#102030', paddingTop: 24, paddingRight: 24, paddingBottom: 24, paddingLeft: 24, alignment: 'center',
  });
  assert.deepEqual(siteModuleStyle(m), {
    background: '#f0f4f8', borderStyle: 'solid', borderWidth: 2, borderColor: '#102030',
    paddingTop: 24, paddingRight: 24, paddingBottom: 24, paddingLeft: 24, marginTop: 0, marginBottom: 0, textAlign: 'center',
  });
  // A border colour with no width draws no border; rounding alone draws rounding.
  const rounded = withSiteModuleStyle(newSiteModule('text', 'main'), { borderColor: '#ff0000', borderRadius: 12 });
  assert.deepEqual(siteModuleStyle(rounded), { borderRadius: 12, paddingTop: 0, paddingRight: 0, paddingBottom: 0, paddingLeft: 0, marginTop: 0, marginBottom: 0 });
});

test('withSiteModuleStyle tidies a change and drops a style put back to the default', () => {
  const plain = newSiteModule('button', 'main');
  const styled = withSiteModuleStyle(plain, { marginTop: 300, background: 'nope' });
  assert.deepEqual(styled.style, { ...SITE_MODULE_STYLE_DEFAULT, marginTop: SITE_MODULE_SPACE_MAX });
  assert.deepEqual(styled.settings, plain.settings);
  const back = withSiteModuleStyle(styled, { marginTop: 0 });
  assert.equal('style' in back, false);
  assert.deepEqual(back, plain);
});

test('an out-of-range or malformed module style is refused in plain words, and a page with one is not saved', async () => {
  assert.equal(siteModuleStyleProblem(undefined), null);
  assert.equal(siteModuleStyleProblem({ ...SITE_MODULE_STYLE_DEFAULT, background: '#a1b2c3', borderWidth: 3 }), null);
  assert.match(siteModuleStyleProblem('big') ?? '', /style was not readable/);
  assert.match(siteModuleStyleProblem({ background: 'red;x:y' }) ?? '', /background colour "red;x:y" cannot be used/);
  assert.match(siteModuleStyleProblem({ borderColor: '#abc' }) ?? '', /border colour "#abc" cannot be used/);
  assert.match(siteModuleStyleProblem({ borderWidth: SITE_MODULE_BORDER_MAX + 1 }) ?? '', /border width "21" .* from 0 to 20/);
  assert.match(siteModuleStyleProblem({ paddingLeft: 2.5 }) ?? '', /padding on the left "2.5"/);
  assert.match(siteModuleStyleProblem({ marginTop: '10' }) ?? '', /margin above "10"/);
  assert.match(siteModuleStyleProblem({ borderRadius: -1 }) ?? '', /corner rounding/);
  assert.match(siteModuleStyleProblem({ alignment: 'justify' }) ?? '', /"justify" is not an alignment .* follow the section, left, centre or right/);
  const heading = { id: 'm1', type: 'heading', cell: 'main', settings: { text: 'Hi' }, style: { paddingTop: 999 } };
  assert.match(siteModuleProblem(heading) ?? '', /padding at the top "999"/);

  const deps = setup();
  const page = await addSitePage(deps, { actorId: 'dane', name: 'Styled' }, TOOL);
  await assert.rejects(
    saveSitePageSections(deps, { actorId: 'dane', id: page.id, sections: [{ id: 's1', layout: 'single', modules: [heading] }] }, TOOL),
    /Section 1, module 1: The padding at the top "999" cannot be used\. .* Nothing was saved\./,
  );
  const good = { ...heading, style: { background: '#fafafa', paddingTop: 16, alignment: 'right' } };
  const saved = await saveSitePageSections(deps, { actorId: 'dane', id: page.id, sections: [{ id: 's1', layout: 'single', modules: [good] }] }, TOOL);
  assert.deepEqual(saved.sections[0].modules[0].style, { ...SITE_MODULE_STYLE_DEFAULT, background: '#fafafa', paddingTop: 16, alignment: 'right' });
});

test('a style change is named among the unsaved changes', () => {
  const m = newSiteModule('heading', 'main');
  const before: SiteSection = { ...newSiteSection('single'), id: 's1', modules: [m] };
  const after: SiteSection = { ...before, modules: [withSiteModuleStyle(m, { background: '#eeeeee' })] };
  assert.deepEqual(siteSectionChanges([before], [after]), ['1 section changed', 'the style of 1 module changed']);
  assert.deepEqual(siteSectionChanges([after], [after]), []);
});

// ── A column's style (WC-319) ───────────────────────────────────────────────

test('a section saved before WC-319 has no column styles and reads back exactly as stored', () => {
  const stored = [{ id: 's1', layout: 'two-column', modules: [] }];
  const [section] = normalizeSiteSections(stored);
  assert.equal('cellStyles' in section, false);
  assert.deepEqual(siteCellStyle(section, 'left'), {});
  assert.deepEqual(siteCellStyleOf(section, 'left'), SITE_MODULE_STYLE_DEFAULT);
  // Styles that are all defaults, or an empty map, are not stored either.
  for (const cellStyles of [{}, { left: { ...SITE_MODULE_STYLE_DEFAULT } }, null, 'red', []]) {
    assert.equal('cellStyles' in normalizeSiteSections([{ ...stored[0], cellStyles }])[0], false, JSON.stringify(cellStyles));
  }
  assert.equal('cellStyles' in newSiteSection('two-column'), false);
});

test('column styles are tidied on load like a module style, in the layout order, for cells the layout has', () => {
  const [section] = normalizeSiteSections([{
    id: 's1', layout: 'three-column',
    cellStyles: { right: { borderWidth: 99, background: 'red' }, gone: { paddingTop: 8 }, left: { background: '#ABC', paddingTop: '12' } },
  }]);
  assert.deepEqual(Object.keys(section.cellStyles ?? {}), ['left', 'right']);
  assert.deepEqual(section.cellStyles?.left, { ...SITE_MODULE_STYLE_DEFAULT, background: '#aabbcc', paddingTop: 12 });
  assert.deepEqual(section.cellStyles?.right, { ...SITE_MODULE_STYLE_DEFAULT, borderWidth: SITE_MODULE_BORDER_MAX });
  assert.deepEqual(normalizeSiteSections([section]), [section], 'a tidy section reads back as it is');
  assert.equal(normalizeSiteCellStyles({ main: { paddingTop: 4 } }, 'two-column'), undefined);
});

test('withSiteCellStyle styles one column and drops a style put back to the default', () => {
  const plain: SiteSection = { ...newSiteSection('two-column'), id: 's1' };
  const styled = withSiteCellStyle(plain, 'left', { background: '#eeeeee', borderWidth: 2, borderRadius: 12, paddingTop: 24, paddingRight: 24, paddingBottom: 24, paddingLeft: 24 });
  assert.deepEqual(Object.keys(styled.cellStyles ?? {}), ['left']);
  assert.deepEqual(siteCellStyle(styled, 'left'), {
    background: '#eeeeee', borderStyle: 'solid', borderWidth: 2, borderColor: SITE_MODULE_STYLE_DEFAULT.borderColor, borderRadius: 12,
    paddingTop: 24, paddingRight: 24, paddingBottom: 24, paddingLeft: 24, marginTop: 0, marginBottom: 0,
  });
  assert.deepEqual(siteCellStyle(styled, 'right'), {}, 'the other column is unchanged');
  assert.deepEqual(siteCellStyle(withSiteCellStyle(styled, 'right', { alignment: 'center' }), 'right').textAlign, 'center');
  // A bad value typed is tidied, never stored as typed.
  assert.equal(withSiteCellStyle(plain, 'left', { background: 'red; x: y' }).cellStyles, undefined);
  const back = withSiteCellStyle(styled, 'left', { ...SITE_MODULE_STYLE_DEFAULT });
  assert.equal('cellStyles' in back, false);
  assert.deepEqual(back, plain);
});

test('changing the layout drops a style for a column the new layout lacks, and keeps the rest', () => {
  let s: SiteSection = { ...newSiteSection('three-column'), id: 's1' };
  s = withSiteCellStyle(s, 'left', { background: '#111111' });
  s = withSiteCellStyle(s, 'center', { background: '#222222' });
  const two = siteCellStylesInLayout({ ...s, layout: 'two-column' }, 'two-column');
  assert.deepEqual(Object.keys(two.cellStyles ?? {}), ['left']);
  const one = siteCellStylesInLayout({ ...s, layout: 'single' }, 'single');
  assert.equal('cellStyles' in one, false);
  assert.deepEqual(siteCellStylesInLayout(s, 'three-column'), s);
  // On read-back the same rule holds, so a stored page never breaks.
  assert.deepEqual(Object.keys(normalizeSiteSections([{ ...s, layout: 'two-four' }])[0].cellStyles ?? {}), ['left']);
});

test('a malformed column style is refused in plain words, and a page with one is not saved', async () => {
  assert.equal(siteCellStylesProblem(undefined, 'single'), null);
  assert.equal(siteCellStylesProblem({ left: { background: '#a1b2c3' } }, 'two-column'), null);
  assert.match(siteCellStylesProblem('big', 'single') ?? '', /column styles were not readable/);
  assert.match(siteCellStylesProblem({ right: { paddingTop: 999 } }, 'single') ?? '', /column called "right", which its layout does not have\. Its columns are "main"\./);
  assert.match(siteCellStylesProblem({ center: { borderColor: 'url(x)' } }, 'three-column') ?? '', /^The middle column: The border colour "url\(x\)" cannot be used/);
  assert.match(siteModulesProblem([{ id: 's', layout: 'two-column', cellStyles: { left: { borderWidth: 21 } } }]) ?? '', /^Section 1: The left column: The border width "21"/);

  const deps = setup();
  const page = await addSitePage(deps, { actorId: 'dane', name: 'Columns' }, TOOL);
  await assert.rejects(
    saveSitePageSections(deps, { actorId: 'dane', id: page.id, sections: [{ id: 's1', layout: 'two-column', cellStyles: { left: { paddingTop: 999 } }, modules: [] }] }, TOOL),
    /Section 1: The left column: The padding at the top "999" cannot be used\. .* Nothing was saved\./,
  );
  const good = { left: { background: '#fafafa', borderWidth: 2, borderRadius: 12, paddingTop: 24 } };
  const saved = await saveSitePageSections(deps, { actorId: 'dane', id: page.id, sections: [{ id: 's1', layout: 'two-column', cellStyles: good, modules: [] }] }, TOOL);
  assert.deepEqual(saved.sections[0].cellStyles, { left: { ...SITE_MODULE_STYLE_DEFAULT, ...good.left } });
  // Saving a page without touching a style stores none.
  const plain = await saveSitePageSections(deps, { actorId: 'dane', id: page.id, sections: [{ id: 's1', layout: 'two-column', modules: [] }] }, TOOL);
  assert.equal('cellStyles' in plain.sections[0], false);
});

test('a column style travels with a saved section, and a bad one is refused there too', async () => {
  const styled = withSiteCellStyle({ ...newSiteSection('two-column'), id: 's1' }, 'right', { background: '#123456' });
  assert.deepEqual(normalizeSavedSectionContent(styled).cellStyles, styled.cellStyles);
  await assert.rejects(
    saveReusableSection(savedSetup(), { actorId: 'dane', name: 'Bad', section: { layout: 'two-column', cellStyles: { left: { marginTop: -1 } } } }, TOOL),
    /The left column: The margin above "-1" cannot be used\. .* Nothing was saved\./,
  );
});

test('a column style change is named among the unsaved changes', () => {
  const before: SiteSection = { ...newSiteSection('two-column'), id: 's1' };
  const after = withSiteCellStyle(before, 'left', { background: '#eeeeee' });
  assert.deepEqual(siteSectionChanges([before], [after]), ['1 section changed', 'the style of 1 column changed']);
  const both = withSiteCellStyle(after, 'right', { paddingTop: 4 });
  assert.deepEqual(siteSectionChanges([before], [both]), ['1 section changed', 'the style of 2 columns changed']);
  assert.deepEqual(siteSectionChanges([both], [before]), ['1 section changed', 'the style of 2 columns changed']);
  assert.deepEqual(siteSectionChanges([after], [after]), []);
});

test('saving waits only for uploads and suggestions whose module can still take them', () => {
  const base = newSiteSection('single', []);
  const pic = newSiteModule('image', 'main', [base]);
  const section = { ...base, modules: [pic] };
  const running = [
    { n: 1, moduleId: pic.id, kind: 'picture' as const },
    { n: 2, moduleId: pic.id, kind: 'picture' as const },
    { n: 3, moduleId: 'gone', kind: 'weights' as const },
  ];
  assert.deepEqual(siteLateAnswersWaiting([section], running), ['picture']);
  assert.deepEqual(siteLateAnswersWaiting([section], running.slice(1)), ['picture'], 'a second upload still running keeps it held');
  assert.deepEqual(siteLateAnswersWaiting([section], []), []);
  assert.deepEqual(siteLateAnswersWaiting([{ ...section, modules: [] }], running), [], 'the module was removed');
  assert.deepEqual(siteLateAnswersWaiting([{ ...section, savedSectionId: 's', linked: true }], running), [], 'a linked section is not edited here');
});
