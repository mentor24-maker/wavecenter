/**
 * Reading the words of a web page whose address a person typed (WC-363, the
 * Word cloud's Discovery). The server fetches it, so an address must never
 * steer it to a private machine: only http and https; every address a name
 * answers with must be public; the connection goes to the very address that
 * was checked; every redirect is checked again from the start. Each page has
 * a time limit and a size limit, and only web pages and plain text are read.
 *
 * Server only: it uses Node's network modules. Standard Node, so it runs on
 * any host.
 */
import { lookup } from "node:dns/promises";
import { request as httpRequest, type IncomingMessage } from "node:http";
import { request as httpsRequest } from "node:https";
import { BlockList, isIP } from "node:net";
import type { Readable } from "node:stream";
import { createBrotliDecompress, createGunzip, createInflate } from "node:zlib";
import { SITE_WORD_CLOUD_ADDRESS_MAX, SITE_WORD_CLOUD_DISCOVERY_SOURCES_MAX } from "../../core/siteWordClouds.ts";
import type { RoleKey } from "../../core/members.ts";
import { mayManageWebsite } from "../../core/website.ts";

const PAGE_BYTES_MAX = 3 * 1024 * 1024;
/** What is sent back to the screen per page: ten of these stay well inside a host's response limit. */
const PAGE_TEXT_MAX = 200_000;
const REDIRECTS_MAX = 5;
const TIME_LIMIT_MS = 10_000;

const refused4 = new BlockList();
for (const [net, bits] of [
  ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16], ["172.16.0.0", 12], ["192.0.0.0", 24],
  ["192.0.2.0", 24], ["192.88.99.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15], ["198.51.100.0", 24], ["203.0.113.0", 24],
  ["224.0.0.0", 4], ["240.0.0.0", 4],
  // Azure's machine-information address, which sits among public ones.
  ["168.63.129.16", 32],
] as const) refused4.addSubnet(net, bits, "ipv4");

/** IPv6 is public only inside 2000::/3, less the parts of it that lead elsewhere. */
const global6 = new BlockList();
global6.addSubnet("2000::", 3, "ipv6");
const refused6 = new BlockList();
for (const [net, bits] of [["2001::", 23], ["2001:db8::", 32], ["2002::", 16], ["3fff::", 20]] as const) refused6.addSubnet(net, bits, "ipv6");

export function isPublicAddress(address: string): boolean {
  const kind = isIP(address);
  if (kind === 4) return !refused4.check(address, "ipv4");
  if (kind === 6) return global6.check(address, "ipv6") && !refused6.check(address, "ipv6");
  return false;
}

/** The two things a test replaces: how a name is looked up, and which addresses may be connected to. */
export interface PageReaderDeps {
  resolve: (hostname: string) => Promise<string[]>;
  allowed: (address: string) => boolean;
  timeLimitMs?: number;
}
const REAL: PageReaderDeps = {
  resolve: async (hostname) => (await lookup(hostname, { all: true, verbatim: true })).map((a) => a.address),
  allowed: isPublicAddress,
};

class Refused extends Error {}
const PRIVATE = "points to a private or local machine, so it was not read";

/** The checked addresses that may be connected to for this URL, or a refusal. */
async function checkedAddresses(url: URL, deps: PageReaderDeps): Promise<string[]> {
  if (url.protocol !== "http:" && url.protocol !== "https:") throw new Refused("is not an http or https address, so it was not read");
  if (url.username || url.password) throw new Refused("carries a user name or password, so it was not read");
  const host = url.hostname.replace(/^\[|\]$/g, "");
  let addresses: string[];
  try {
    addresses = isIP(host) ? [host] : await deps.resolve(host);
  } catch {
    addresses = [];
  }
  if (!addresses.length) throw new Refused("could not be found");
  if (!addresses.every(deps.allowed)) throw new Refused(PRIVATE);
  return addresses;
}

/** Each checked address in turn: a host without IPv6 still reaches a site that lists IPv6 first. */
async function getFromAny(url: URL, addresses: string[], signal: AbortSignal): Promise<IncomingMessage> {
  for (let i = 0; ; i++) {
    try {
      return await get(url, addresses[i], signal);
    } catch (err) {
      if (signal.aborted || i >= addresses.length - 1) throw err;
    }
  }
}

/** One request, connected to `address` whatever the name would answer by now. */
function get(url: URL, address: string, signal: AbortSignal): Promise<IncomingMessage> {
  return new Promise((resolve, reject) => {
    const family = isIP(address);
    const send = url.protocol === "https:" ? httpsRequest : httpRequest;
    send(url, {
      signal,
      agent: false,
      lookup: (_name, options, done) => {
        if (options.all) (done as unknown as (e: null, a: { address: string; family: number }[]) => void)(null, [{ address, family }]);
        else done(null, address, family);
      },
      headers: { "user-agent": "WaveCenter keyword reader", accept: "text/html,application/xhtml+xml,text/plain", "accept-encoding": "identity" },
    }, resolve).on("error", reject).end();
  });
}

async function body(response: IncomingMessage, signal: AbortSignal): Promise<Buffer> {
  const encoding = (response.headers["content-encoding"] ?? "identity").toLowerCase();
  const unpack = encoding === "gzip" ? createGunzip() : encoding === "deflate" ? createInflate() : encoding === "br" ? createBrotliDecompress() : null;
  if (!unpack && encoding !== "identity") throw new Refused("was sent in a form that cannot be read");
  let stream: Readable = response;
  if (unpack) {
    response.on("error", (err) => unpack.destroy(err));
    stream = response.pipe(unpack);
  }
  const stop = () => stream.destroy(new Error("time limit"));
  signal.addEventListener("abort", stop);
  try {
    const parts: Buffer[] = [];
    let size = 0;
    for await (const part of stream) {
      size += (part as Buffer).length;
      if (size > PAGE_BYTES_MAX) throw new Refused("is too big to read (over 3 MB)");
      parts.push(part as Buffer);
    }
    return Buffer.concat(parts);
  } finally {
    signal.removeEventListener("abort", stop);
  }
}

/** The named characters pages use most. Names keep their capitals: "Eacute" is not "eacute". */
const ENTITIES: Record<string, string> = {
  amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", rsquo: "’", lsquo: "‘", rdquo: "”", ldquo: "“", ndash: "–", mdash: "—", hellip: "…",
  szlig: "ß", aelig: "æ", AElig: "Æ", oelig: "œ", OElig: "Œ", oslash: "ø", Oslash: "Ø", eth: "ð", ETH: "Ð", thorn: "þ", THORN: "Þ",
  lstrok: "ł", Lstrok: "Ł", dstrok: "đ", Dstrok: "Đ",
  // Invisible marks inside a word: dropped, so the word stays whole.
  shy: "", zwj: "", zwnj: "",
};
/** "eacute", "Ccaron" and the like are a letter and an accent. */
const ACCENTS: Record<string, string> = {
  grave: "\u0300", acute: "\u0301", circ: "\u0302", tilde: "\u0303", macr: "\u0304", breve: "\u0306", dot: "\u0307", uml: "\u0308",
  ring: "\u030a", dblac: "\u030b", caron: "\u030c", cedil: "\u0327", ogon: "\u0328",
};

function named(name: string): string {
  const known = [name, name.toLowerCase()].find((n) => Object.hasOwn(ENTITIES, n));
  if (known !== undefined) return ENTITIES[known];
  const accent = name.slice(1);
  return /^[a-z]/i.test(name) && Object.hasOwn(ACCENTS, accent) ? (name[0] + ACCENTS[accent]).normalize("NFC") : " ";
}

/** Tags whose contents are not the page's words. */
const SKIPPED = new Set(["script", "style", "noscript", "template", "svg", "nav", "footer", "iframe", "select"]);
/** Tags that sit inside a sentence; any other ends it. */
const INLINE = new Set(["a", "abbr", "b", "bdi", "cite", "code", "data", "dfn", "em", "i", "kbd", "mark", "q", "s", "small", "span", "strong", "sub", "sup", "time", "u", "var", "wbr"]);

/** A page's words without its markup. One pass, so no page can make it slow. */
export function htmlText(html: string): string {
  let out = "";
  let at = 0;
  const tag = /<(!--|\/?[a-zA-Z][^\s/>]*|!)/g;
  for (let m = tag.exec(html); m; m = tag.exec(html)) {
    out += html.slice(at, m.index);
    let end: number;
    if (m[1] === "!--") {
      const close = html.indexOf("-->", m.index + 4);
      end = close < 0 ? html.length : close + 3;
    } else {
      // The tag's own ">", not one inside a quoted value.
      let quote = "";
      for (end = tag.lastIndex; end < html.length; end++) {
        const c = html[end];
        if (quote) quote = c === quote ? "" : quote;
        else if (c === ">") break;
        else if ((c === '"' || c === "'") && html[end - 1] === "=") quote = c;
      }
      end = Math.min(end + 1, html.length);
      const name = m[1].replace("/", "").toLowerCase();
      if (!m[1].startsWith("/") && SKIPPED.has(name) && html[end - 2] !== "/") {
        const close = new RegExp(`</${name}[\\s/>]`, "gi");
        close.lastIndex = end;
        const found = close.exec(html);
        const after = found ? html.indexOf(">", found.index) : -1;
        end = after < 0 ? html.length : after + 1;
      }
      // An inline tag adds nothing, so "<span>W</span>elcome" stays one word; a footnote's number is kept apart.
      out += !INLINE.has(name) ? "\n\n" : name === "sup" && /^(?:<[^>]{0,200}>)?\[?\d{1,3}\b/.test(html.slice(end, end + 210)) && /\p{L}{2}$/u.test(out) ? " " : "";
    }
    at = end;
    tag.lastIndex = end;
  }
  out += html.slice(at);
  return out.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, what: string) => {
    if (what[0] !== "#") return named(what);
    const code = what[1] === "x" || what[1] === "X" ? parseInt(what.slice(2), 16) : Number(what.slice(1));
    // The same invisible marks written as numbers.
    if (code === 0xad || code === 0x200c || code === 0x200d) return "";
    return code <= 0x10ffff ? String.fromCodePoint(code) : " ";
  });
}

function decoded(bytes: Buffer, contentType: string): string {
  const named = /charset=["']?([\w-]+)/i.exec(contentType)?.[1] ?? /<meta[^>]{0,200}?charset=["']?([\w-]+)/i.exec(bytes.subarray(0, 2048).toString("latin1"))?.[1];
  try {
    return new TextDecoder(named ?? "utf-8").decode(bytes);
  } catch {
    return new TextDecoder().decode(bytes);
  }
}

/** `partial`: the page was longer than what is read, and only its first part is here. */
export type WebPageText = { address: string; text: string; partial?: boolean } | { address: string; problem: string };

/** Runs of blank space made one, so they do not count toward the limit. */
const collapsed = (text: string) => text.replace(/[^\S\n]+/g, " ").replace(/ ?\n ?/g, "\n").replace(/\n{3,}/g, "\n\n").trim();

/** The words of one page, or why it was not read. Never throws. */
export async function readWebPage(address: string, deps: PageReaderDeps = REAL): Promise<WebPageText> {
  const signal = AbortSignal.timeout(deps.timeLimitMs ?? TIME_LIMIT_MS);
  // A name lookup takes no signal, so it races the time limit.
  const tooLong = new Promise<never>((_, reject) => signal.addEventListener("abort", () => reject(new Error("time limit"))));
  tooLong.catch(() => {});
  const read = async (): Promise<{ text: string; partial?: boolean }> => {
    let url: URL;
    try { url = new URL(address); } catch { throw new Refused("is not a web address"); }
    for (let hop = 0; hop <= REDIRECTS_MAX; hop++) {
      const response = await getFromAny(url, await checkedAddresses(url, deps), signal);
      try {
        const status = response.statusCode ?? 0;
        const next = response.headers.location;
        if (status >= 300 && status < 400 && next) {
          url = new URL(next, url);
          continue;
        }
        if (status < 200 || status >= 300) {
          throw new Refused(status === 401 || status === 403 ? `needs a sign-in or refused to be read (it answered ${status})` : `could not be read (it answered ${status})`);
        }
        const contentType = response.headers["content-type"] ?? "";
        const kind = contentType.split(";")[0].trim().toLowerCase();
        if (!["text/html", "application/xhtml+xml", "text/plain"].includes(kind)) throw new Refused("is not a web page or plain text, so it was not read");
        const words = decoded(await body(response, signal), contentType);
        const text = collapsed(kind === "text/plain" ? words : htmlText(words));
        if (!text) throw new Refused("has no words to read");
        return text.length > PAGE_TEXT_MAX ? { text: text.slice(0, PAGE_TEXT_MAX), partial: true } : { text };
      } finally {
        response.destroy();
      }
    }
    throw new Refused("redirects too many times");
  };
  try {
    return { address, ...await Promise.race([read(), tooLong]) };
  } catch (err) {
    if (err instanceof Refused) return { address, problem: err.message };
    if (signal.aborted) return { address, problem: "took too long to answer" };
    console.error("word cloud discovery: could not read a web page:", err instanceof Error ? err.message : err);
    return { address, problem: "could not be reached" };
  }
}

export type WebPagesResult = { ok: true; pages: WebPageText[] } | { ok: false; error: string };

/** The pages a member asked for; only a signed-in member who may manage the website gets any read. */
export async function readWebPagesFor(
  member: { role: RoleKey | null | undefined; grants?: Readonly<Record<string, readonly string[]>> } | null,
  addresses: unknown,
  read: (address: string) => Promise<WebPageText> = readWebPage,
): Promise<WebPagesResult> {
  if (!member) return { ok: false, error: "You are signed out, so no web address was read. Reload the page and log in again." };
  if (!mayManageWebsite(member.role, member.grants)) return { ok: false, error: "Your role may not manage the website, so no web address was read." };
  if (!Array.isArray(addresses) || addresses.length > SITE_WORD_CLOUD_DISCOVERY_SOURCES_MAX || addresses.some((a) => typeof a !== "string")) {
    return { ok: false, error: `Give at most ${SITE_WORD_CLOUD_DISCOVERY_SOURCES_MAX} web addresses. None was read.` };
  }
  // An over-long address is that one page's problem; the others are still read.
  const one = async (a: string): Promise<WebPageText> => (a.length > SITE_WORD_CLOUD_ADDRESS_MAX
    ? { address: `${a.slice(0, 57)}…`, problem: `is too long (over ${SITE_WORD_CLOUD_ADDRESS_MAX} characters), so it was not read` }
    : read(a));
  return { ok: true, pages: await Promise.all((addresses as string[]).map(one)) };
}
