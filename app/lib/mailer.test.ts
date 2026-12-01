import test from "node:test";
import assert from "node:assert/strict";
import { BREVO_URL, brevoMailer, brevoRequest, parseSender } from "./mailer.ts";

test("parseSender: a named address splits into Brevo's name and email; a bare address has no name", () => {
  assert.deepEqual(parseSender("WaveCenter <noreply@wavecenter.com>"), { name: "WaveCenter", email: "noreply@wavecenter.com" });
  assert.deepEqual(parseSender('"WaveCenter Admin" <noreply@wavecenter.com>'), { name: "WaveCenter Admin", email: "noreply@wavecenter.com" });
  assert.deepEqual(parseSender("noreply@wavecenter.com"), { email: "noreply@wavecenter.com" });
  assert.deepEqual(parseSender("<noreply@wavecenter.com>"), { email: "noreply@wavecenter.com" });
});

test("brevoRequest: Brevo's address and key header, text always, html only when given, never a reply-to", () => {
  const plain = brevoRequest("k", { from: "WaveCenter <noreply@wavecenter.com>", to: "a@example.com", subject: "Hi", text: "Hello" });
  assert.equal(plain.url, BREVO_URL);
  assert.equal(plain.init.method, "POST");
  assert.equal((plain.init.headers as Record<string, string>)["api-key"], "k");
  const body = JSON.parse(String(plain.init.body));
  assert.deepEqual(body, { sender: { name: "WaveCenter", email: "noreply@wavecenter.com" }, to: [{ email: "a@example.com" }], subject: "Hi", textContent: "Hello" });
  const rich = JSON.parse(String(brevoRequest("k", { from: "x@y.z", to: "a@example.com", subject: "Hi", text: "Hello", html: "<p>Hello</p>" }).init.body));
  assert.equal(rich.htmlContent, "<p>Hello</p>");
  assert.equal("replyTo" in rich, false);
});

test("brevoMailer: none without BREVO_API_KEY; a refused send throws (rule 6) without the key in the log", async () => {
  const saved = { key: process.env.BREVO_API_KEY, from: process.env.MESSAGE_FROM };
  const realFetch = globalThis.fetch;
  const realError = console.error;
  const logged: string[] = [];
  try {
    delete process.env.BREVO_API_KEY;
    assert.equal(brevoMailer(), null);

    process.env.BREVO_API_KEY = "secret-test-key";
    delete process.env.MESSAGE_FROM;
    const mailer = brevoMailer();
    assert.ok(mailer);
    console.error = (line: string) => { logged.push(line); };

    let sent: { url: string; body: Record<string, unknown> } | undefined;
    globalThis.fetch = (async (url: string, init: RequestInit) => {
      sent = { url, body: JSON.parse(String(init.body)) };
      return new Response(JSON.stringify({ messageId: "<m@brevo>" }), { status: 201 });
    }) as typeof fetch;
    await mailer.send({ to: "a@example.com", subject: "Hi", text: "Hello" });
    assert.equal(sent?.url, BREVO_URL);
    assert.deepEqual(sent?.body.sender, { name: "WaveCenter", email: "noreply@wavecenter.com" });

    globalThis.fetch = (async () => new Response("bad key secret-test-key", { status: 401 })) as typeof fetch;
    await assert.rejects(mailer.send({ to: "a@example.com", subject: "Hi", text: "Hello" }), /refused the email \(HTTP 401\)/);
    assert.ok(logged.some((l) => l.includes("Brevo refused")));
    assert.ok(logged.every((l) => !l.includes("secret-test-key")));

    globalThis.fetch = (async () => { throw new Error("offline"); }) as typeof fetch;
    await assert.rejects(mailer.send({ to: "a@example.com", subject: "Hi", text: "Hello" }), /could not be reached/);
  } finally {
    globalThis.fetch = realFetch;
    console.error = realError;
    if (saved.key === undefined) delete process.env.BREVO_API_KEY; else process.env.BREVO_API_KEY = saved.key;
    if (saved.from === undefined) delete process.env.MESSAGE_FROM; else process.env.MESSAGE_FROM = saved.from;
  }
});
