/**
 * A small, read-only ClickUp reader, written for WaveCenter (WC-282).
 *
 * ClickUp was WaveCenter's tracker before 2026-11-09. On 2026-11-29 no
 * WaveCenter task still pointed at an open ClickUp ticket (every one of the
 * 87 with a ClickUp link was done), so the hand-off commands no longer read
 * ClickUp at all. One reader is left: `ticket-json`, for the Evolution
 * pictures, still reads Dane's words from the ClickUp tickets of changes
 * made before the move (25 Evolution rows on 2026-11-29 had none yet). This
 * file is that reader and nothing more: two GETs, no writes.
 *
 *   GET /api/v2/task/<id>?include_markdown_description=true   the ticket
 *   GET /api/v2/task/<id>/comment[?start=<ms>&start_id=<id>]  its comments,
 *                                         newest first, 25 at a time
 *
 * The token (Doppler's CLICKUP_API_TOKEN) goes in the Authorization header
 * of a request to ClickUp's own https address and nowhere else: never
 * printed, logged or written to a file.
 */

const CLICKUP_API = 'https://api.clickup.com';
/** ClickUp answers at most this many comments a page. */
const PAGE = 25;
/** A ticket with more pages than this is not read whole, and says so. */
const MAX_PAGES = 40;

/**
 * The reader. `readTicket(id)` answers `{ ok: true, ticket }`, the ticket
 * as `ticket-json` prints it (`{ id, tags, description, comments }`, the
 * comments oldest first as `{ text, date }`, `date` in milliseconds as a
 * string), or `{ ok: false, problem }` in plain words.
 */
export function createClickupReader({ token, apiBase = CLICKUP_API, timeoutMs = 60_000, fetchImpl = fetch } = {}) {
  if (!token) throw new Error('reading a ClickUp ticket needs CLICKUP_API_TOKEN, and none was found in this environment.');
  const base = String(apiBase || CLICKUP_API).replace(/\/+$/, '');

  async function get(where) {
    let res;
    try {
      res = await fetchImpl(`${base}/api/v2${where}`, {
        headers: { Authorization: token, Connection: 'close' },
        signal: AbortSignal.timeout(Number(timeoutMs) || 60_000),
      });
    } catch (err) {
      const why = err?.name === 'TimeoutError' ? 'it did not answer in time' : (err?.cause?.code || err?.code || 'the connection failed');
      return { ok: false, problem: `could not reach ClickUp (${why}).` };
    }
    let json = null;
    try { json = JSON.parse(await res.text()); } catch { json = null; }
    if (res.ok && json && typeof json === 'object') return { ok: true, body: json };
    const said = json?.err || json?.error || '';
    return { ok: false, problem: `ClickUp answered HTTP ${res.status}${said ? `: ${String(said).slice(0, 200)}` : ''}` };
  }

  return {
    async readTicket(id) {
      const path = `/task/${encodeURIComponent(id)}`;
      const task = await get(`${path}?include_markdown_description=true`);
      if (!task.ok) return { ok: false, problem: `reading ClickUp ticket ${id} failed: ${task.problem}` };
      if (!task.body.id) return { ok: false, problem: `reading ClickUp ticket ${id} failed: ClickUp answered without the ticket.` };
      const newestFirst = [];
      let page = await get(`${path}/comment`);
      for (let n = 1; ; n += 1) {
        if (!page.ok || !Array.isArray(page.body.comments)) {
          return { ok: false, problem: `could not read the comments on ClickUp ticket ${id}: ${page.problem ?? 'ClickUp answered without them'}` };
        }
        newestFirst.push(...page.body.comments);
        if (page.body.comments.length < PAGE) break;
        if (n >= MAX_PAGES) return { ok: false, problem: `ClickUp ticket ${id} has more than ${MAX_PAGES * PAGE} comments, so they were not read whole.` };
        const oldest = page.body.comments.at(-1);
        page = await get(`${path}/comment?start=${encodeURIComponent(oldest.date)}&start_id=${encodeURIComponent(oldest.id)}`);
      }
      return {
        ok: true,
        ticket: {
          id: task.body.id,
          tags: (task.body.tags || []).map((t) => t.name),
          description: task.body.markdown_description || task.body.description || '',
          comments: newestFirst.reverse().map((c) => ({ text: c.comment_text || '', date: c.date })),
        },
      };
    },
  };
}
