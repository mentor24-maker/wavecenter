import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  moveSiteVideo, newSiteVideoTableSettings, newSiteVideoTableVideo, removeSiteVideo, siteVideoTableHidden, siteVideoTablePhoneColumns,
  siteVideoTableProblem, siteVideoTableSettings, siteVideoTableShown, type SiteVideoTableSettings,
} from './siteVideoTables.ts';
import {
  newSiteModule, newSiteSection, normalizeSiteModules, siteModuleDrawsLive, siteModuleProblem, siteVideoSettingsOn, siteVideoTarget,
  withSiteVideoLookup, withSiteVideoUpload, type SiteSection,
} from './website.ts';

const ADDRESS = 'https://www.youtube.com/watch?v=jNQXAC9IVRw';
const video = (id: string, address = ADDRESS) => ({ ...newSiteVideoTableVideo(), id, address });
const table = (n: number, change: Partial<SiteVideoTableSettings> = {}): SiteVideoTableSettings => ({
  ...newSiteVideoTableSettings(), videos: Array.from({ length: n }, (_, i) => video(`v${i + 1}`)), ...change,
});
const ids = (s: SiteVideoTableSettings) => siteVideoTableShown(s).map((v) => v.id);

test('a new table is 3 columns, 2 rows, not scrolling, and draws nothing', () => {
  const m = newSiteModule('videoTable', 'main');
  assert.deepEqual(m.settings, { heading: '', columns: 3, rows: 2, scrolling: false, videos: [] });
  assert.equal(siteModuleProblem(m), null);
  assert.equal(siteModuleDrawsLive(m), false);
});

test('columns and rows take 1 to 6: Save refuses anything else, reading tidies it', () => {
  for (const n of [1, 6]) assert.equal(siteVideoTableProblem({ columns: n, rows: n }), null);
  for (const n of [0, 7, 2.5, '3', null]) {
    assert.match(siteVideoTableProblem({ columns: n }) ?? '', /Columns/);
    assert.match(siteVideoTableProblem({ rows: n }) ?? '', /Rows/);
  }
  const read = siteVideoTableSettings({ columns: 99, rows: -1, scrolling: 'yes', videos: 'no', heading: 7 });
  assert.deepEqual(read, { heading: '', columns: 6, rows: 1, scrolling: false, videos: [] });
  assert.deepEqual(siteVideoTableSettings({ columns: 'x' }).columns, 3);
});

test('reading drops what is not a video, repairs ids, and keeps no description', () => {
  const read = siteVideoTableSettings({ videos: [null, 5, { id: 'a', address: ADDRESS, description: 'long', filled: { description: 'long' } }, { id: 'a' }, { id: 'x/y' }] });
  assert.deepEqual(read.videos.map((v) => v.id), ['a', 'video-1', 'video-2']);
  assert.equal(read.videos[0].description, '');
  assert.equal(read.videos[0].filled.description, '');
});

test('an address that is not YouTube is refused, naming which video', () => {
  const problem = siteVideoTableProblem({ videos: [video('a'), video('b', 'https://vimeo.com/1')] });
  assert.match(problem ?? '', /^Video 2: .*not a YouTube/);
});

test('a fixed table shows columns × rows in order and keeps the rest; scrolling shows all', () => {
  const small = table(5, { columns: 2, rows: 1 });
  assert.deepEqual(ids(small), ['v1', 'v2']);
  assert.equal(siteVideoTableHidden(small), 3);
  assert.equal(small.videos.length, 5);
  assert.deepEqual(ids({ ...small, scrolling: true }), ['v1', 'v2', 'v3', 'v4', 'v5']);
  assert.equal(siteVideoTableHidden({ ...small, scrolling: true }), 0);
  assert.equal(siteVideoTableShown(table(200, { scrolling: true })).length, 200);
});

test('a video with nothing to play takes no spot', () => {
  const s = table(0, { columns: 1, rows: 1, videos: [video('blank', ''), video('real')] });
  assert.deepEqual(ids(s), ['real']);
  assert.equal(siteVideoTableHidden(s), 0);
});

test('a phone shows at most 2 columns, and 1 stays 1', () => {
  assert.deepEqual([1, 2, 3, 6].map(siteVideoTablePhoneColumns), [1, 2, 2, 2]);
});

test('videos move and are removed by id', () => {
  const { videos } = table(3);
  assert.deepEqual(moveSiteVideo(videos, 'v3', -1).map((v) => v.id), ['v1', 'v3', 'v2']);
  assert.deepEqual(moveSiteVideo(videos, 'v1', -1).map((v) => v.id), ['v1', 'v2', 'v3']);
  assert.deepEqual(removeSiteVideo(videos, 'v2').map((v) => v.id), ['v1', 'v3']);
});

const page = (videos = table(3).videos): SiteSection[] => [{
  ...newSiteSection(), modules: normalizeSiteModules([{ id: 't', type: 'videoTable', cell: 'main', settings: { videos } }], 'single'),
}];
const videosOn = (sections: SiteSection[]) => {
  const m = sections[0].modules[0];
  assert.equal(m.type, 'videoTable');
  return m.type === 'videoTable' ? m.settings.videos : [];
};
const found = { from: 'jNQXAC9IVRw', found: { title: 'Zoo', description: 'long' } };

test('a late lookup changes only its own video, after a reorder', () => {
  const sections = page(moveSiteVideo(table(3).videos, 'v2', 1));
  const next = videosOn(withSiteVideoLookup(sections, siteVideoTarget('t', 'v2'), found));
  assert.deepEqual(next.map((v) => [v.id, v.title]), [['v1', ''], ['v3', ''], ['v2', 'Zoo']]);
  assert.equal(next[2].description, '');
  assert.equal(next[2].filled.description, '');
});

test('a late lookup or upload for a removed video changes nothing', () => {
  const sections = page(removeSiteVideo(table(3).videos, 'v2'));
  const target = siteVideoTarget('t', 'v2');
  assert.equal(siteVideoSettingsOn(sections, target), null);
  assert.deepEqual(withSiteVideoLookup(sections, target, found), sections);
  assert.deepEqual(withSiteVideoUpload(sections, target, { from: 'https://x.test/a.mp4', found: {} }), sections);
});

test('an upload lands on its own video', () => {
  const next = videosOn(withSiteVideoUpload(page(), siteVideoTarget('t', 'v3'), { from: 'https://x.test/a.mp4', found: { title: 'A' }, addressAtStart: ADDRESS }));
  assert.deepEqual(next.map((v) => v.fileUrl), ['', '', 'https://x.test/a.mp4']);
  assert.equal(next[2].title, 'A');
});
