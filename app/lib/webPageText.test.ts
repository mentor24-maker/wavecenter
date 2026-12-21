import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { gzipSync } from 'node:zlib';
import { htmlText, isPublicAddress, readWebPage, readWebPagesFor, type PageReaderDeps } from './webPageText.ts';

let port = 0;
const server = createServer((req, res) => {
  const path = req.url ?? '/';
  const send = (status: number, headers: Record<string, string>, body: string | Buffer = '') => { res.writeHead(status, headers); res.end(body); };
  if (path === '/long') return send(200, { 'content-type': 'text/plain' }, `reef${' '.repeat(300_000)}tide ${'coral '.repeat(50_000)}`);
  if (path === '/page') return send(200, { 'content-type': 'text/html; charset=utf-8' }, '<html><body><nav>Menu</nav><p>Coral <b>reef</b></p><script>var hidden = 1;</script></body></html>');
  if (path === '/zipped') return send(200, { 'content-type': 'text/plain', 'content-encoding': 'gzip' }, gzipSync('tide pools'));
  if (path === '/bomb') return send(200, { 'content-type': 'text/plain', 'content-encoding': 'gzip' }, gzipSync(Buffer.alloc(4 * 1024 * 1024, 'a')));
  if (path === '/hop') return send(302, { location: '/page' });
  if (path === '/loop') return send(302, { location: '/loop' });
  if (path === '/inward') return send(302, { location: 'http://inside.test/secret' });
  if (path === '/inward-ip') return send(302, { location: 'http://169.254.169.254/latest/meta-data' });
  if (path === '/file') return send(302, { location: 'file:///etc/passwd' });
  if (path === '/picture') return send(200, { 'content-type': 'image/png' }, 'x');
  if (path === '/slow') return void res.writeHead(200, { 'content-type': 'text/plain' }).write('a');
  return send(404, { 'content-type': 'text/plain' }, 'no');
});
before(() => new Promise<void>((done) => server.listen(0, '127.0.0.1', () => { port = (server.address() as AddressInfo).port; done(); })));
after(() => { server.closeAllConnections(); server.close(); });

/** "site.test" is the local test server, which stands in for a public one; "inside.test" is private. */
const deps: PageReaderDeps = {
  resolve: async (host) => (host === 'site.test' ? ['127.0.0.1'] : host === 'inside.test' ? ['10.0.0.5'] : []),
  allowed: (address) => address === '127.0.0.1',
};
const read = (path: string, change: Partial<PageReaderDeps> = {}) => readWebPage(`http://site.test:${port}${path}`, { ...deps, ...change });
const problem = async (path: string) => { const r = await read(path); return 'problem' in r ? r.problem : ''; };

test('only public addresses are public', () => {
  for (const a of ['127.0.0.1', '10.1.2.3', '172.16.0.1', '192.168.1.1', '169.254.169.254', '100.100.100.200', '0.0.0.0', '255.255.255.255',
    '::1', '::', 'fe80::1', 'fc00::1', 'fd00:ec2::254', '::ffff:127.0.0.1', '::ffff:8.8.8.8', '64:ff9b::7f00:1', '2002:7f00:1::1', 'ff02::1', 'localhost']) {
    assert.equal(isPublicAddress(a), false, a);
  }
  for (const a of ['8.8.8.8', '93.184.216.34', '2606:4700::6810:84e5']) assert.equal(isPublicAddress(a), true, a);
});

test('the real reader refuses private and local addresses, however they are written', async () => {
  for (const address of ['http://localhost', `http://127.0.0.1:${port}/page`, 'http://2130706433/', 'http://[::1]/', 'http://[::ffff:127.0.0.1]/', 'http://169.254.169.254/']) {
    const r = await readWebPage(address);
    assert.match('problem' in r ? r.problem : 'READ', /private or local/, address);
  }
  for (const address of ['ftp://example.org/x', 'file:///etc/passwd']) {
    const r = await readWebPage(address);
    assert.match('problem' in r ? r.problem : 'READ', /not an http or https/, address);
  }
});

test('a page is read as its words', async () => {
  for (const path of ['/page', '/hop']) {
    const r = await read(path);
    assert.ok('text' in r, path);
    assert.match(r.text, /Coral\s+reef/);
    assert.doesNotMatch(r.text, /Menu|hidden|</);
  }
  const zipped = await read('/zipped');
  assert.equal('text' in zipped && zipped.text, 'tide pools');
});

test('a redirect is checked again from the start', async () => {
  assert.match(await problem('/inward'), /private or local/);
  assert.match(await problem('/inward-ip'), /private or local/);
  assert.match(await problem('/file'), /not an http or https/);
  assert.match(await problem('/loop'), /too many times/);
});

test('one private answer among several refuses the name', async () => {
  const r = await read('/page', { resolve: async () => ['127.0.0.1', '10.0.0.5'] });
  assert.match('problem' in r ? r.problem : 'READ', /private or local/);
});

test('what cannot be read says why', async () => {
  assert.match(await problem('/missing'), /answered 404/);
  assert.match(await problem('/picture'), /not a web page/);
  assert.match(await problem('/bomb'), /too big/);
  const slow = await read('/slow', { timeLimitMs: 300 });
  assert.match('problem' in slow ? slow.problem : 'READ', /too long/);
  const gone = await readWebPage('http://nowhere.test/', deps);
  assert.match('problem' in gone ? gone.problem : 'READ', /could not be found/);
});

test('only a signed-in member who may manage the website has anything read', async () => {
  let reads = 0;
  const reader = async (address: string) => { reads += 1; return { address, text: 'words' }; };
  const refusal = async (member: Parameters<typeof readWebPagesFor>[0]) => {
    const r = await readWebPagesFor(member, ['http://example.org'], reader);
    return r.ok ? '' : r.error;
  };
  assert.match(await refusal(null), /signed out/);
  assert.match(await refusal({ role: null }), /may not manage/);
  assert.match(await refusal({ role: 'viewer' }), /may not manage/);
  assert.equal(reads, 0);
  const allowed = await readWebPagesFor({ role: 'admin' }, ['http://example.org'], reader);
  assert.equal(allowed.ok && allowed.pages.length, 1);
  const many = await readWebPagesFor({ role: 'admin' }, Array(11).fill('http://example.org'), reader);
  assert.equal(many.ok, false);
  assert.equal(reads, 1);
});

test('markup is taken out, whatever it holds', () => {
  assert.equal(htmlText('<p title="a > b">one &amp; two&#33;</p><!-- no --><style>x{}</style>').replace(/\s+/g, ' ').trim(), 'one & two!');
  assert.equal(htmlText('<script'.repeat(100_000)).trim(), '');
});

test('an over-long address stops only itself', async () => {
  const r = await readWebPagesFor({ role: 'admin' }, ['http://example.org', `http://example.org/${'a'.repeat(2100)}`], async (address) => ({ address, text: 'words' }));
  assert.ok(r.ok);
  assert.ok('text' in r.pages[0]);
  assert.match('problem' in r.pages[1] ? r.pages[1].problem : 'READ', /too long/);
});

test('accented and invisible characters do not split a word', () => {
  assert.equal(htmlText('caf&eacute; Qu&Eacute;bec &ccaron;a commu&shy;nity a&zwj;b&zwnj;c&#173;d').trim(), 'café QuÉbec ča community abcd');
  assert.equal(htmlText('&constructor;x').trim(), 'x');
});

test('a tag inside a word does not split it', () => {
  assert.equal(htmlText('<span>W</span>elcome Java<wbr>Script 1<sup>st</sup>'), 'Welcome JavaScript 1st');
  assert.equal(htmlText('reef<sup><a href="#n">[1]</a></sup> reef<sup>2</sup>'), 'reef [1] reef 2');
});

test('a very long page says only its first part was read, and blank space does not count', async () => {
  const r = await read('/long');
  assert.ok('text' in r);
  assert.equal(r.partial, true);
  assert.ok(r.text.startsWith('reef tide coral'));
});

test('the next checked address is tried when the first cannot be reached', async () => {
  const r = await read('/page', { resolve: async () => ['::1', '127.0.0.1'], allowed: () => true });
  assert.ok('text' in r);
});
