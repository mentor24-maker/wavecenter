import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  SOCIAL_LINKS_MAX, SOCIAL_SITES, SOCIAL_URL_MAX, checkSocialLinks, checkSocialUrl, loadSocialLinks, saveSocialLinks, shownSocialLinks, siteLabel,
  type SocialLink, type SocialLinkStore,
} from './socialLinks.ts';

class MemoryLinks implements SocialLinkStore {
  rows: SocialLink[] = [];
  tool = '';
  async list() { return this.rows; }
  async replace(links: SocialLink[], tool: string) { this.rows = links.map((l) => ({ ...l })); this.tool = tool; return this.rows; }
}

const link = (extra: object = {}) => ({ site: 'github', url: 'https://github.com/example', shown: true, ...extra });

test('a member with no links has none', async () => {
  assert.deepEqual(await loadSocialLinks(new MemoryLinks()), []);
});

test('saveSocialLinks saves the whole list in order, names the tool, and loads it back', async () => {
  const store = new MemoryLinks();
  const saved = await saveSocialLinks(store, [link(), link({ site: 'other', url: ' https://example.com/me ', shown: false })], 'wavecenter');
  assert.deepEqual(saved, [
    { site: 'github', url: 'https://github.com/example', shown: true },
    { site: 'other', url: 'https://example.com/me', shown: false },
  ]);
  assert.equal(store.tool, 'wavecenter');
  assert.deepEqual(await loadSocialLinks(store), saved);
});

test('a link that is not https is refused with a plain message, and nothing is saved', async () => {
  const store = new MemoryLinks();
  await assert.rejects(saveSocialLinks(store, [link({ url: 'github.com/example' })], 'wavecenter'), /must start with https:\/\//);
  await assert.rejects(saveSocialLinks(store, [link({ url: 'http://github.com/example' })], 'wavecenter'), /must start with https:\/\//);
  await assert.rejects(saveSocialLinks(store, [link({ url: 'javascript:alert(1)' })], 'wavecenter'), /must start with https:\/\//);
  assert.deepEqual(store.rows, []);
});

test('a capital scheme is stored lowercase, and a null entry is a plain error', async () => {
  assert.equal(checkSocialUrl('Https://github.com/Example'), 'https://github.com/Example');
  assert.throws(() => checkSocialLinks([null as never]), /must have a site/);
});

test('addresses with no host, spaces or sign-in details are refused', () => {
  for (const bad of ['https://', 'https://localhost', 'https://a b.com', 'https://user:pw@example.com', '   ', '']) {
    assert.throws(() => checkSocialUrl(bad), /address|usable/, bad);
  }
  assert.throws(() => checkSocialUrl('https://example.com/' + 'x'.repeat(SOCIAL_URL_MAX)), /at most 300/);
  assert.throws(() => checkSocialUrl(42), /must be text/);
});

test('an unknown site, too many links, and a missing tool are refused', async () => {
  const store = new MemoryLinks();
  await assert.rejects(saveSocialLinks(store, [link({ site: 'myspace' })], 'wavecenter'), /not one of the sites/);
  await assert.rejects(saveSocialLinks(store, Array.from({ length: SOCIAL_LINKS_MAX + 1 }, () => link()), 'wavecenter'), /at most 20/);
  await assert.rejects(saveSocialLinks(store, [link()], ''), /must name the tool/);
  await saveSocialLinks(store, Array.from({ length: SOCIAL_LINKS_MAX }, () => link()), 'wavecenter');
});

test('a link not switched on stays hidden: shown is only ever true when asked for', async () => {
  const saved = await saveSocialLinks(new MemoryLinks(), [{ site: 'x', url: 'https://x.com/me', shown: undefined as unknown as boolean }], 'wavecenter');
  assert.equal(saved[0].shown, false);
});

test('a save that does not land, or lands differently, says so', async () => {
  const lost: SocialLinkStore = { list: async () => [], replace: async () => [] };
  await assert.rejects(saveSocialLinks(lost, [link()], 'wavecenter'), /did not save/);
  const changed: SocialLinkStore = { list: async () => [], replace: async (l) => l.map((x) => ({ ...x, shown: !x.shown })) };
  await assert.rejects(saveSocialLinks(changed, [link()], 'wavecenter'), /did not save/);
});

test('shownSocialLinks keeps clean https links with their labels and drops everything else', () => {
  assert.deepEqual(
    shownSocialLinks([
      { site: 'github', url: 'https://github.com/example' },
      { site: 'other', url: 'javascript:alert(1)' },
      { site: 'x' },
      null,
      { site: 'nope', url: 'https://example.com' },
    ]),
    [
      { site: 'github', label: 'GitHub', url: 'https://github.com/example' },
      { site: 'nope', label: 'Other website', url: 'https://example.com' },
    ],
  );
  assert.deepEqual(shownSocialLinks(undefined), []);
  assert.deepEqual(shownSocialLinks('x'), []);
  assert.equal(siteLabel('x'), 'X');
});

test('the migration allows exactly the sites and limits core knows', () => {
  const sql = readFileSync(new URL('../supabase/migrations/20261206200000_member_social_links.sql', import.meta.url), 'utf8');
  const sites = [...(sql.match(/check \(site in \(([^)]*)\)/)?.[1] ?? '').matchAll(/'([a-z]+)'/g)].map((m) => m[1]);
  assert.deepEqual(sites, SOCIAL_SITES.map((s) => s.id));
  assert.match(sql, new RegExp(`char_length\\(url\\) <= ${SOCIAL_URL_MAX}`));
  assert.match(sql, new RegExp(`>= ${SOCIAL_LINKS_MAX} then`));
  assert.match(sql, /alter table public\.member_social_links enable row level security/);
});
