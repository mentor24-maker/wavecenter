import test from "node:test";
import assert from "node:assert/strict";
import { SEARCHES_MAX, searchRelatedWords } from "./anthropicRelatedWords.ts";

const found = { type: "web_search_tool_result", content: [{ type: "web_search_result", url: "https://example.org", title: "x" }] };
const broken = { type: "web_search_tool_result", content: { type: "web_search_tool_result_error", error_code: "unavailable" } };
const said = (text: string) => ({ type: "text", text });

/** A fetch giving these replies in turn, keeping what was sent. */
function replies(...list: { body: unknown; status?: number }[]) {
  const sent: Record<string, any>[] = [];
  const fetchImpl = (async (_url: string, init: RequestInit) => {
    sent.push(JSON.parse(String(init.body)));
    const r = list[Math.min(sent.length, list.length) - 1];
    return new Response(JSON.stringify(r.body), { status: r.status ?? 200 });
  }) as unknown as typeof fetch;
  return { fetchImpl, sent };
}

async function withKey<T>(key: string | undefined, run: () => Promise<T>): Promise<T> {
  const saved = process.env.ANTHROPIC_API_KEY;
  if (key === undefined) delete process.env.ANTHROPIC_API_KEY;
  else process.env.ANTHROPIC_API_KEY = key;
  try { return await run(); } finally {
    if (saved === undefined) delete process.env.ANTHROPIC_API_KEY;
    else process.env.ANTHROPIC_API_KEY = saved;
  }
}

async function fails(fetchImpl: typeof fetch, words: RegExp, timeoutMs?: number) {
  const r = await searchRelatedWords(["a"], 20, fetchImpl, timeoutMs);
  assert.equal(r.ok, false);
  if (!r.ok) {
    assert.match(r.error, words);
    assert.match(r.error, /Nothing was changed/);
    assert.ok(!r.error.includes("sk-test-secret"));
  }
}

test("searchRelatedWords: no key says so and calls nothing", () => withKey(undefined, async () => {
  const { fetchImpl, sent } = replies({ body: {} });
  await fails(fetchImpl, /no AI key/);
  assert.equal(sent.length, 0);
}));

test("searchRelatedWords: asks for a capped web search of the given words and reads what follows it", () => withKey("sk-test-secret", async () => {
  const { fetchImpl, sent } = replies({ body: { content: [said("I will search [now]."), found, said('["Gardens", "Compost"'), said("]")], stop_reason: "end_turn" } });
  assert.deepEqual(await searchRelatedWords(["Community", "Ideas"], 20, fetchImpl), { ok: true, terms: ["Gardens", "Compost"] });
  assert.equal(sent.length, 1);
  assert.deepEqual(sent[0].tools, [{ type: "web_search_20250305", name: "web_search", max_uses: SEARCHES_MAX }]);
  assert.deepEqual(sent[0].messages, [{ role: "user", content: '["Community","Ideas"]' }]);
}));

test("searchRelatedWords: a paused search is sent back and carried on, and not for ever", () => withKey("sk-test-secret", async () => {
  const paused = { body: { content: [found], stop_reason: "pause_turn" } };
  const two = replies(paused, { body: { content: [said('["Soil"]')], stop_reason: "end_turn" } });
  assert.deepEqual(await searchRelatedWords(["a"], 20, two.fetchImpl), { ok: true, terms: ["Soil"] });
  assert.deepEqual(two.sent[1].messages[1], { role: "assistant", content: [found] });
  const endless = replies(paused);
  await fails(endless.fetchImpl, /did not finish/);
  assert.equal(endless.sent.length, 4);
}));

test("searchRelatedWords: a search error inside an HTTP 200, or no search at all, is never passed off as one", () => withKey("sk-test-secret", async () => {
  await fails(replies({ body: { content: [broken, said('["Guess"]')] } }).fetchImpl, /did not work/);
  await fails(replies({ body: { content: [said('["Guess"]')] } }).fetchImpl, /did not work/);
  const oneWorked = replies({ body: { content: [found, broken, said('["Soil"]')] } });
  assert.deepEqual(await searchRelatedWords(["a"], 20, oneWorked.fetchImpl), { ok: true, terms: ["Soil"] });
}));

test("searchRelatedWords: a refusal, a switched-off search, no answer, a timeout and an unusable answer each say so", () => withKey("sk-test-secret", async () => {
  await fails(replies({ body: {}, status: 500 }).fetchImpl, /status 500/);
  await fails(replies({ body: { error: { message: "Web search is not enabled for this organization" } }, status: 400 }).fetchImpl, /switched off/);
  await fails((async () => { throw new Error("sk-test-secret down"); }) as unknown as typeof fetch, /could not be reached/);
  const slow = ((_u: string, init: RequestInit) => new Promise((_resolve, reject) => {
    const wait = setTimeout(() => reject(new Error("never aborted")), 2000);
    init.signal!.addEventListener("abort", () => { clearTimeout(wait); reject(new Error("aborted")); });
  })) as unknown as typeof fetch;
  await fails(slow, /too long/, 20);
  await fails(replies({ body: { content: [found, said("Here are some ideas.")] } }).fetchImpl, /list of words/);
}));
