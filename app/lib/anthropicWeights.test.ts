import test from "node:test";
import assert from "node:assert/strict";
import { ANTHROPIC_URL, suggestWeights } from "./anthropicWeights.ts";

const reply = (body: unknown, status = 200) => (async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch;

test("suggestWeights: no key says so and calls nothing", async () => {
  const saved = process.env.ANTHROPIC_API_KEY;
  delete process.env.ANTHROPIC_API_KEY;
  try {
    let called = false;
    const r = await suggestWeights(["a"], (async () => { called = true; return new Response("{}"); }) as unknown as typeof fetch);
    assert.equal(r.ok, false);
    assert.equal(called, false);
  } finally { if (saved !== undefined) process.env.ANTHROPIC_API_KEY = saved; }
});

test("suggestWeights: sends the key in a header and reads the list; a refusal or bad answer fails without the key in the words", async () => {
  const saved = process.env.ANTHROPIC_API_KEY;
  process.env.ANTHROPIC_API_KEY = "sk-test-secret";
  try {
    let seen: { url: string; init: RequestInit } | null = null;
    const ok = await suggestWeights(["a", "b"], (async (url: string, init: RequestInit) => {
      seen = { url, init };
      return new Response(JSON.stringify({ content: [{ type: "text", text: "[9, 2]" }] }));
    }) as unknown as typeof fetch);
    assert.deepEqual(ok, { ok: true, weights: [9, 2] });
    assert.equal(seen!.url, ANTHROPIC_URL);
    assert.equal((seen!.init.headers as Record<string, string>)["x-api-key"], "sk-test-secret");

    for (const f of [reply({}, 500), reply({ content: [{ type: "text", text: "[1]" }] }), (async () => { throw new Error("sk-test-secret down"); }) as unknown as typeof fetch]) {
      const r = await suggestWeights(["a", "b"], f);
      assert.equal(r.ok, false);
      if (!r.ok) assert.ok(!r.error.includes("sk-test-secret"));
    }
  } finally { if (saved === undefined) delete process.env.ANTHROPIC_API_KEY; else process.env.ANTHROPIC_API_KEY = saved; }
});
