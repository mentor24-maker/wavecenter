import test from "node:test";
import assert from "node:assert/strict";
import { captchaToken, TURNSTILE_FIELD, turnstileSiteKey } from "./turnstile.ts";

test("no site key means no bot check on the forms", () => {
  assert.equal(turnstileSiteKey({}), null);
  assert.equal(turnstileSiteKey({ TURNSTILE_SITE_KEY: "" }), null);
  assert.equal(turnstileSiteKey({ TURNSTILE_SITE_KEY: "   " }), null);
});

test("a site key is read as set, without stray spaces", () => {
  assert.equal(turnstileSiteKey({ TURNSTILE_SITE_KEY: " 1x00000000000000000000AA\n" }), "1x00000000000000000000AA");
});

test("a form's token is passed on; a form without one passes nothing", () => {
  const form = (fields: Record<string, string>) => {
    const data = new FormData();
    for (const [k, v] of Object.entries(fields)) data.set(k, v);
    return data;
  };
  assert.equal(captchaToken(form({ [TURNSTILE_FIELD]: "token-abc" })), "token-abc");
  assert.equal(captchaToken(form({})), undefined);
  assert.equal(captchaToken(form({ [TURNSTILE_FIELD]: "" })), undefined);
  // A file in that field is not a token.
  const withFile = new FormData();
  withFile.set(TURNSTILE_FIELD, new Blob(["x"]));
  assert.equal(captchaToken(withFile), undefined);
});
