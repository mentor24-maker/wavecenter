import { test } from 'node:test';
import assert from 'node:assert/strict';
import { crc32 } from 'node:zlib';
import { MAX_FILE_BYTES } from '../../core/files.ts';
import { siteWordCloudKeywords } from '../../core/siteWordClouds.ts';
import { documentKind, readDocumentText } from './documentText.ts';

const file = (name: string, bytes: Buffer, size = bytes.length) => ({
  name, size, arrayBuffer: async () => new Uint8Array(bytes).buffer as ArrayBuffer,
});

/** A one-page PDF showing each line given. */
function pdf(lines: string[], locked = false): Buffer {
  const content = lines.length ? `BT /F1 12 Tf 72 720 Td ${lines.map((l) => `(${l}) Tj 0 -16 Td`).join(' ')} ET` : '';
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ];
  // A standard password lock whose password is not the empty one.
  if (locked) objects.push(`<< /Filter /Standard /V 1 /R 2 /O <${'11'.repeat(32)}> /U <${'22'.repeat(32)}> /P -4 >>`);
  let out = '%PDF-1.4\n';
  const at = objects.map((o, i) => { const offset = out.length; out += `${i + 1} 0 obj\n${o}\nendobj\n`; return offset; });
  const xref = out.length;
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${at.map((n) => `${String(n).padStart(10, '0')} 00000 n \n`).join('')}`;
  out += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R${locked ? ` /Encrypt 6 0 R /ID [<${'33'.repeat(16)}> <${'33'.repeat(16)}>]` : ''} >>\nstartxref\n${xref}\n%%EOF`;
  return Buffer.from(out, 'latin1');
}

/** A .docx with one paragraph per line: a zip, its files stored unpacked. */
function docx(lines: string[]): Buffer {
  const files: [string, string][] = [
    ['[Content_Types].xml', '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>'],
    ['_rels/.rels', '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="r1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>'],
    ['word/document.xml', `<?xml version="1.0"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${lines.map((l) => `<w:p><w:r><w:t>${l}</w:t></w:r></w:p>`).join('')}</w:body></w:document>`],
  ];
  const parts: Buffer[] = [];
  const entries: Buffer[] = [];
  let offset = 0;
  for (const [name, text] of files) {
    const data = Buffer.from(text);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4);
    local.writeUInt32LE(crc32(data), 14); local.writeUInt32LE(data.length, 18); local.writeUInt32LE(data.length, 22); local.writeUInt16LE(name.length, 26);
    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50, 0); entry.writeUInt16LE(20, 4); entry.writeUInt16LE(20, 6);
    entry.writeUInt32LE(crc32(data), 16); entry.writeUInt32LE(data.length, 20); entry.writeUInt32LE(data.length, 24); entry.writeUInt16LE(name.length, 28);
    entry.writeUInt32LE(offset, 42);
    parts.push(local, Buffer.from(name), data);
    entries.push(entry, Buffer.from(name));
    offset += 30 + name.length + data.length;
  }
  const directory = Buffer.concat(entries);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(directory.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, directory, end]);
}

test('a line break inside a Word paragraph keeps the words apart', async () => {
  const r = await readDocumentText(file('a.docx', docx(['Coral reef</w:t><w:br/><w:t>Tide pools'])));
  assert.equal('text' in r && r.text.trim(), 'Coral reef\nTide pools');
});

test('a PDF word hyphenated over a line end is counted whole', async () => {
  const r = await readDocumentText(file('a.pdf', pdf(['Our commu-', 'nity garden'])));
  assert.ok('text' in r);
  assert.ok(siteWordCloudKeywords([r.text], 20).some((k) => k.text === 'community'), r.text);
});

const problem = async (f: ReturnType<typeof file>) => { const r = await readDocumentText(f); return 'problem' in r ? r.problem : ''; };

test('a PDF and a Word document are read', async () => {
  for (const f of [file('a.PDF', pdf(['Coral reef', 'Tide pools'])), file('a.docx', docx(['Coral reef', 'Tide pools']))]) {
    const r = await readDocumentText(f);
    assert.ok('text' in r, f.name);
    assert.match(r.text, /Coral reef\s+Tide pools/);
  }
});

test('what cannot be read says why', async () => {
  assert.equal(documentKind('a.doc'), null);
  assert.match(await problem(file('a.txt', Buffer.from('words'))), /not a \.pdf or \.docx/);
  assert.match(await problem(file('a.pdf', pdf(['x']), MAX_FILE_BYTES + 1)), /over the 10 MB limit/);
  assert.match(await problem(file('a.pdf', pdf([]))), /scanned/);
  assert.match(await problem(file('a.pdf', pdf(['x'], true))), /password-protected/);
  assert.match(await problem(file('a.docx', docx([]))), /no text/);
  assert.match(await problem(file('a.docx', Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0, 0]))), /password-protected/);
  const log = console.error;
  console.error = () => {};
  try {
    assert.match(await problem(file('a.pdf', Buffer.from('not a pdf'))), /could not be read/);
    assert.match(await problem(file('a.docx', Buffer.from('not a zip'))), /could not be read/);
  } finally {
    console.error = log;
  }
});
