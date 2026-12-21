import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import {
  mergeSiteVideoFound, newSiteVideoSettings, readMp4Facts, readYouTubeOEmbed, readYouTubeWatchPage, siteVideoAddressTyped, siteVideoDay, siteVideoDetails,
  isYouTubeShortsAddress, siteVideoLength, siteVideoNeedsLookup, siteVideoProblem, siteVideoSettings, siteVideoShape, siteVideoSource, siteVideoUploaded, siteVideoUploadProblem, youTubeVideoId,
  SITE_VIDEOS_BUCKET, SITE_VIDEO_UPLOAD_MAX_BYTES, SITE_VIDEO_UPLOAD_TYPE, NO_SITE_VIDEO_JOBS, dropSiteVideoJobs, endSiteVideoJob, siteVideoJobWanted, startSiteVideoJob } from './siteVideos.ts';
import {
  newSiteModule, newSiteSection, siteModuleDrawsLive, siteModuleProblem, siteVideoSettingsOn, withSiteVideoLookup, withSiteVideoUpload, type SiteModule, type SiteSection,
} from './website.ts';

const ID = 'jNQXAC9IVRw';

test('every usual form of a YouTube address gives the video', () => {
  for (const address of [
    `https://www.youtube.com/watch?v=${ID}`, `https://youtube.com/watch?v=${ID}&t=5s`, `https://m.youtube.com/watch?app=x&v=${ID}`,
    `https://youtu.be/${ID}`, `https://youtu.be/${ID}?si=abc&t=3`, `https://www.youtube.com/shorts/${ID}`,
    `https://www.youtube.com/live/${ID}?feature=share`, `https://www.youtube.com/embed/${ID}`, `youtu.be/${ID}`, `  http://youtube.com/watch?v=${ID}  `,
  ]) assert.equal(youTubeVideoId(address), ID, address);
});

test('anything else is refused in plain words', () => {
  for (const address of [
    'https://vimeo.com/123', 'https://youtube.com.evil.example/watch?v=jNQXAC9IVRw', `https://evil.example/watch?v=${ID}`,
    'https://www.youtube.com/watch', 'https://www.youtube.com/watch?v=short', `https://www.youtube.com/channel/${ID}`,
    'https://www.youtube.com/playlist?list=PL123', `javascript:alert(1)//youtu.be/${ID}`, `https://a@youtube.com/watch?v=${ID}`, 'hello',
  ]) {
    assert.equal(youTubeVideoId(address), null, address);
    assert.match(String(siteVideoProblem({ address })), /not a YouTube video address/, address);
    assert.match(String(siteModuleProblem({ type: 'video', settings: { address } })), /not a YouTube video address/);
    assert.equal(siteVideoSettings({ address }).address, '');
  }
});

test('an upload is an .mp4 of at most 50 MB', () => {
  const ok = { name: 'a.mp4', type: 'video/mp4', sizeBytes: 50 * 1024 * 1024 };
  assert.equal(siteVideoUploadProblem(ok), null);
  assert.match(String(siteVideoUploadProblem({ ...ok, name: 'a.png', type: 'image/png' })), /not an \.mp4/);
  assert.match(String(siteVideoUploadProblem({ ...ok, name: 'a.mov' })), /not an \.mp4/);
  assert.match(String(siteVideoUploadProblem({ ...ok, sizeBytes: 0 })), /empty/);
  assert.match(String(siteVideoUploadProblem({ ...ok, sizeBytes: ok.sizeBytes + 1 })), /at most 50 MB/);
});

test("YouTube's answers: full, partial and refused", () => {
  assert.deepEqual(readYouTubeOEmbed({ title: 'Me at the zoo', author_name: 'jawed', width: 200, height: 150 }),
    { title: 'Me at the zoo', creator: 'jawed', width: 200, height: 150 });
  assert.deepEqual(readYouTubeOEmbed({ title: 'Only' }), { title: 'Only' });
  assert.deepEqual(readYouTubeOEmbed(null), {});
  const page = `x"videoDetails":{"videoId":"${ID}","title":"t","shortDescription":"One \\"two\\"\\nthree","y":1}"publishDate":"2005-04-23T20:31:52-07:00"`;
  assert.deepEqual(readYouTubeWatchPage(page, ID), { description: 'One "two"\nthree', date: '2005-04-23' });
  assert.deepEqual(readYouTubeWatchPage(page, 'aaaaaaaaaaa'), {});
  assert.deepEqual(readYouTubeWatchPage('<html>consent</html>', ID), {});
});

test('a lookup fills blank and previously filled fields, never typed words', () => {
  const first = mergeSiteVideoFound({ ...newSiteVideoSettings(), creator: 'Typed' }, { from: 'a', found: { title: 'A', creator: 'CA', description: 'DA' } });
  assert.deepEqual([first.title, first.creator, first.description], ['A', 'Typed', 'DA']);
  const edited = { ...first, title: 'Mine' };
  // Another video: typed words stay; an old filled-in value with nothing new is cleared.
  const second = mergeSiteVideoFound(edited, { from: 'b', found: { title: 'B', date: '2020-01-02' } });
  assert.deepEqual([second.title, second.creator, second.description, second.date], ['Mine', 'Typed', '', '2020-01-02']);
  // The same video, part of it unreadable this time: left alone.
  assert.equal(mergeSiteVideoFound(first, { from: 'a', found: {} }).description, 'DA');
  // Look up again replaces typed words with what was found, and leaves the rest.
  const again = mergeSiteVideoFound(edited, { from: 'a', found: { title: 'A2', creator: 'CA' }, replaceAll: true });
  assert.deepEqual([again.title, again.creator, again.description], ['A2', 'CA', 'DA']);
});

test('an upload puts the address away; half-typed words do not put the file away', () => {
  const up = siteVideoUploaded({ ...newSiteVideoSettings(), address: `https://youtu.be/${ID}` }, { from: 'https://x.test/a.mp4', found: { title: 'a' } });
  assert.deepEqual(siteVideoSource(up), { kind: 'upload', url: 'https://x.test/a.mp4' });
  assert.equal(up.address, '');
  assert.equal(siteVideoAddressTyped(up, 'https://you').fileUrl, up.fileUrl);
  assert.equal(siteVideoAddressTyped(up, `https://youtu.be/${ID}`).fileUrl, '');
});

test('an address is looked up when the box changes video or form, whatever was asked before', () => {
  const watch = `https://youtu.be/${ID}`;
  const shorts = `https://www.youtube.com/shorts/${ID}`;
  assert.deepEqual(siteVideoNeedsLookup('', watch), { id: ID, short: false }); // cleared, or undone to nothing, then pasted
  assert.deepEqual(siteVideoNeedsLookup('https://youtu.be/aaaaaaaaaaa', watch), { id: ID, short: false }); // undone to another video
  assert.equal(siteVideoNeedsLookup(watch, `${watch}?t=5`), null);
  assert.deepEqual(siteVideoNeedsLookup(watch, shorts), { id: ID, short: true });
  assert.equal(siteVideoNeedsLookup(watch, 'https://you'), null);
  assert.equal(isYouTubeShortsAddress(shorts), true);
  assert.equal(isYouTubeShortsAddress(watch), false);
});

test('an upload is dropped when a YouTube address was entered after it began', () => {
  const got = { from: 'https://x.test/b.mp4', found: { title: 'b' }, addressAtStart: '' };
  const pasted = { ...newSiteVideoSettings(), address: `https://youtu.be/${ID}` };
  assert.equal(siteVideoUploaded(pasted, got), pasted);
  // The address that was already there when the upload began is put away as usual.
  assert.equal(siteVideoUploaded(pasted, { ...got, addressAtStart: pasted.address }).fileUrl, got.from);
  assert.equal(siteVideoUploaded({ ...pasted, address: 'https://you' }, got).fileUrl, got.from);
});

test("the site-videos bucket's limits match core", () => {
  const dir = new URL('../supabase/migrations/', import.meta.url);
  const [file] = readdirSync(dir).filter((f) => f.endsWith('_site_videos.sql'));
  const sql = readFileSync(new URL(file, dir), 'utf8');
  assert.ok(sql.includes(`values ('${SITE_VIDEOS_BUCKET}', '${SITE_VIDEOS_BUCKET}', true, ${SITE_VIDEO_UPLOAD_MAX_BYTES}, array['${SITE_VIDEO_UPLOAD_TYPE}'])`));
});

test('a late answer changes only its own module, as the page is by then', () => {
  const video = (address: string, id: string): SiteModule => ({ ...newSiteModule('video', 'main'), id, settings: { ...newSiteVideoSettings(), address } } as SiteModule);
  const heading = newSiteModule('heading', 'main');
  const page: SiteSection[] = [{ ...newSiteSection(), modules: [heading, video(`https://youtu.be/${ID}`, 'v1'), video('', 'v2')] }];
  const looked = withSiteVideoLookup(page, 'v1', { from: ID, found: { title: 'Zoo' } });
  assert.equal((looked[0].modules[1].settings as { title: string }).title, 'Zoo');
  assert.equal(looked[0].modules[0], heading);
  assert.equal(looked[0].modules[2], page[0].modules[2]);
  // The module shows another video by now: the answer is dropped.
  assert.equal((withSiteVideoLookup(page, 'v2', { from: ID, found: { title: 'Zoo' } })[0].modules[2].settings as { title: string }).title, '');
  const up = withSiteVideoUpload(page, 'v2', { from: 'https://x.test/a.mp4', found: {} });
  assert.equal(siteModuleDrawsLive(up[0].modules[2]), true);
  assert.equal(siteModuleDrawsLive(page[0].modules[2]), false);
});

test('an unlinked copy below a linked one with the same module id gets its own upload', () => {
  const module = (address: string): SiteModule => ({ ...newSiteModule('video', 'main'), id: 'v1', settings: { ...newSiteVideoSettings(), address } } as SiteModule);
  const origin = { savedSectionId: '11111111-1111-4111-8111-111111111111' };
  const linked: SiteSection = { ...newSiteSection(), id: 's1', ...origin, linked: true, modules: [module(`https://youtu.be/${ID}`)] };
  const copy: SiteSection = { ...linked, id: 's2', linked: false, modules: [module('https://youtu.be/aqz-KE-bpKQ')] };
  const page = [linked, copy];
  const at = siteVideoSettingsOn(page, 'v1');
  assert.equal(at?.address, 'https://youtu.be/aqz-KE-bpKQ');
  const up = withSiteVideoUpload(page, 'v1', { from: 'https://x.test/a.mp4', found: {}, addressAtStart: at?.address });
  assert.equal(siteVideoSettingsOn(up, 'v1')?.fileUrl, 'https://x.test/a.mp4');
  assert.equal(up[0], linked);
  assert.equal(siteVideoSettingsOn([linked], 'v1'), null, 'a locked section has no video to change');
});

test('days, lengths and shapes', () => {
  assert.equal(siteVideoDay('2024-02-29T10:00:00Z'), '2024-02-29');
  assert.equal(siteVideoDay('2023-02-29'), '');
  assert.equal(siteVideoDay('2023'), '');
  assert.equal(siteVideoLength(65), '1:05');
  assert.equal(siteVideoLength(3723), '1:02:03');
  assert.deepEqual(siteVideoShape({ address: `youtube.com/shorts/${ID}`, width: 0, height: 0 }), { width: 9, height: 16 });
});

// A tiny .mp4 built box by box.
const u32 = (n: number) => { const b = Buffer.alloc(4); b.writeUInt32BE(n); return b; };
const box = (type: string, ...parts: Buffer[]) => {
  const body = Buffer.concat(parts);
  return Buffer.concat([u32(body.length + 8), Buffer.from(type, 'latin1'), body]);
};
const tag = (type: string, words: string) => box(type, box('data', u32(1), u32(0), Buffer.from(words)));
const facts = (file: Buffer) => readMp4Facts(async (at, length) => new Uint8Array(file.subarray(at, at + length)), file.length);

// 2020-06-15 18:00 UTC, counted from 1904.
const CREATED = Date.UTC(2020, 5, 15, 18) / 1000 + 2_082_844_800;
const mvhd = (created: number) => box('mvhd', u32(0), u32(created), u32(created), u32(1000), u32(65_000), Buffer.alloc(80));
const tkhd = () => {
  const b = Buffer.alloc(84);
  b.writeUInt32BE(0x00010000, 40);
  b.writeUInt32BE(0x00010000, 56);
  b.writeUInt16BE(1920, 76);
  b.writeUInt16BE(1080, 80);
  return box('tkhd', b);
};

test("an .mp4's tags, length and picture size are read, wherever moov sits", async () => {
  const udta = box('udta', box('meta', u32(0), box('ilst', tag('©nam', 'My film'), tag('©ART', 'Me'), tag('desc', 'About it'), tag('©day', '2019-03-04T00:00:00Z'))));
  const file = Buffer.concat([box('ftyp', Buffer.from('isom')), box('mdat', Buffer.alloc(5000)), box('moov', mvhd(CREATED), box('trak', tkhd()), udta)]);
  assert.deepEqual(await facts(file), { seconds: 65, width: 1920, height: 1080, title: 'My film', creator: 'Me', description: 'About it', date: '2019-03-04' });
});

test('an .mp4 with no tags gives no words, and no date when the file records none', async () => {
  assert.deepEqual(await facts(box('moov', mvhd(CREATED))), { seconds: 65, date: '2020-06-15' });
  assert.deepEqual(await facts(box('moov', mvhd(0))), { seconds: 65 });
});

test('a damaged file gives nothing and never throws', async () => {
  for (const file of [Buffer.from('not a video at all, just words'), Buffer.alloc(0), Buffer.concat([u32(9999), Buffer.from('moov')]), box('moov', box('mvhd', u32(0)))]) {
    assert.deepEqual(await facts(file), {});
  }
  assert.deepEqual(await readMp4Facts(async () => { throw new Error('unreadable'); }, 100), {});
});

test('only the newest upload for a module is wanted, and other modules keep theirs', () => {
  const first = startSiteVideoJob(NO_SITE_VIDEO_JOBS, { moduleId: 'a', kind: 'upload' });
  const other = startSiteVideoJob(first.jobs, { moduleId: 'b', kind: 'upload' });
  const lookup = startSiteVideoJob(other.jobs, { moduleId: 'a', kind: 'lookup', video: 'jNQXAC9IVRw' });
  assert.equal(siteVideoJobWanted(lookup.jobs, first.n), true, 'a lookup does not stop an upload');
  const second = startSiteVideoJob(lookup.jobs, { moduleId: 'a', kind: 'upload' });
  assert.equal(siteVideoJobWanted(second.jobs, first.n), false);
  assert.equal(siteVideoJobWanted(second.jobs, second.n), true);
  assert.equal(siteVideoJobWanted(second.jobs, other.n), true);
  const ended = endSiteVideoJob(second.jobs, second.n);
  assert.equal(siteVideoJobWanted(ended, first.n), false, 'the older upload is still dropped after the newer one ends');
});

test('undo drops everything running, and a later job is not mistaken for a dropped one', () => {
  const upload = startSiteVideoJob(NO_SITE_VIDEO_JOBS, { moduleId: 'a', kind: 'upload' });
  const lookup = startSiteVideoJob(upload.jobs, { moduleId: 'b', kind: 'lookup', video: 'jNQXAC9IVRw' });
  const undone = dropSiteVideoJobs(lookup.jobs);
  assert.deepEqual(undone.running, []);
  const next = startSiteVideoJob(undone, { moduleId: 'a', kind: 'upload' });
  assert.equal(siteVideoJobWanted(next.jobs, upload.n), false);
  assert.equal(siteVideoJobWanted(next.jobs, lookup.n), false);
  assert.equal(siteVideoJobWanted(next.jobs, next.n), true);
});

test('control characters and a half emoji left by the cut never reach a field', () => {
  const nul = String.fromCharCode(0);
  const got = siteVideoDetails({ title: `My${nul} fi\u0007lm\tone`, creator: `M${nul}e`, description: `one${nul}\r\n\ttwo\u001b` });
  assert.deepEqual([got.title, got.creator, got.description], ['My film one', 'Me', 'one\n\ttwo']);
  const emoji = '\u{1F600}';
  assert.equal(siteVideoDetails({ description: 'a'.repeat(4999) + emoji }).description, 'a'.repeat(4999));
  assert.equal(siteVideoDetails({ title: 'a'.repeat(199) + emoji }).title, 'a'.repeat(199));
  assert.equal(siteVideoDetails({ title: `hi ${emoji}` }).title, `hi ${emoji}`);
});

test('a year-only date tag is not overruled by a file made in another year', async () => {
  const dated = (day: string) => box('moov', mvhd(CREATED), box('udta', box('meta', u32(0), box('ilst', tag('©day', day)))));
  assert.equal((await facts(dated('2019'))).date, undefined);
  assert.equal((await facts(dated('2020'))).date, '2020-06-15');
});
