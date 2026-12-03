import test from "node:test";
import assert from "node:assert/strict";
import {
  afterEmailLink, afterRefusedEmailLink, EMAIL_CHANGE_ERRORS, EMAIL_LINK_EXPIRED_PAGE, EMAIL_LINK_PAGE, EMAIL_LINK_SIGNED_OUT, signedInSignInPage, signedOutProfilePage, emailChangeFailure, emailChangeProblem, googleButtonPage, isEmailChangeLink, googleReturnFailure, googleSwitchedOn, looksLikeEmail, MIN_PASSWORD_LENGTH, newPasswordFailure, passwordProblem, registerFailure,
  RESEND_CONFIRMATION_PAGE, resendFailure, resendFormOpen, resetFailure, signInFailure,
} from "./authErrors.ts";

test("an email address needs a name, an @ and a domain", () => {
  assert.equal(looksLikeEmail("dane@example.com"), true);
  assert.equal(looksLikeEmail("dane@example"), false);
  assert.equal(looksLikeEmail("dane example.com"), false);
  assert.equal(looksLikeEmail(""), false);
});

test("a new password must be long enough and typed the same twice", () => {
  const ok = "x".repeat(MIN_PASSWORD_LENGTH);
  assert.equal(passwordProblem(ok, ok), null);
  assert.equal(passwordProblem(ok.slice(1), ok.slice(1)), "short");
  assert.equal(passwordProblem(ok, `${ok}y`), "mismatch");
  // Too short is said first: there is no point matching a password that will be refused.
  assert.equal(passwordProblem("abc", "abd"), "short");
});

test("registering with an email already in use says so", () => {
  assert.equal(registerFailure({ code: "user_already_exists" }), "taken");
  assert.equal(registerFailure({ code: "email_exists" }), "taken");
  assert.equal(registerFailure({ code: "weak_password" }), "short");
  assert.equal(registerFailure({ status: 429, code: "over_email_send_rate_limit" }), "rate");
  assert.equal(registerFailure({ status: 500, code: "unexpected_failure" }), "send");
});

test("a wrong password and an unconfirmed email are told apart", () => {
  assert.equal(signInFailure({ status: 400, code: "invalid_credentials" }), "mismatch");
  assert.equal(signInFailure({ status: 400, code: "email_not_confirmed" }), "unconfirmed");
  assert.equal(signInFailure({ status: 429 }), "rate");
  assert.equal(signInFailure({ status: 500 }), "failed");
});

test("the log-in form's resend link opens the resend form, with a fixed address", () => {
  const url = new URL(RESEND_CONFIRMATION_PAGE, "https://example.com");
  assert.equal(url.pathname, "/register");
  assert.equal(url.searchParams.get("sent"), "1");
  assert.equal(url.searchParams.get("resend"), "1");
  // Nothing typed by the visitor rides in it: only the two fixed flags.
  assert.deepEqual([...url.searchParams.keys()].sort(), ["resend", "sent"]);
  assert.equal(RESEND_CONFIRMATION_PAGE.includes("@"), false);
  assert.equal(resendFormOpen(Object.fromEntries(url.searchParams)), true);
});

test("the resend form is open when asked for, after a send and after a failed one", () => {
  assert.equal(resendFormOpen({}), false);
  assert.equal(resendFormOpen({ resend: "1" }), true);
  assert.equal(resendFormOpen({ resent: "1" }), true);
  assert.equal(resendFormOpen({ error: "resend" }), true);
});

test("a reset email that could not be sent says why", () => {
  assert.equal(resetFailure({ status: 429 }), "rate");
  assert.equal(resetFailure({ status: 500 }), "send");
});

test("sending the confirmation email again fails as rate-limited or not sent", () => {
  assert.equal(resendFailure({ status: 429 }), "rate");
  assert.equal(resendFailure({ code: "over_email_send_rate_limit" }), "rate");
  assert.equal(resendFailure({ code: "over_request_rate_limit", status: 400 }), "rate");
  assert.equal(resendFailure({ status: 500 }), "resend");
  assert.equal(resendFailure({ code: "unexpected_failure" }), "resend");
});

test("saving a new password names the problem", () => {
  assert.equal(newPasswordFailure({ code: "same_password" }), "same");
  assert.equal(newPasswordFailure({ code: "weak_password" }), "short");
  assert.equal(newPasswordFailure({ code: "session_not_found" }), "expired");
  assert.equal(newPasswordFailure({ status: 500 }), "failed");
});

test("only a reset link goes on to the set-a-new-password page", () => {
  assert.equal(afterEmailLink("reset", null), "/reset-password");
  assert.equal(afterEmailLink(null, "recovery"), "/reset-password");
  assert.equal(afterEmailLink(null, "signup"), "/");
  assert.equal(afterEmailLink(null, null), "/");
  // Anything else in ?next= is ignored, so a link cannot point off the site.
  assert.equal(afterEmailLink("https://evil.example", null), "/");
});

test("Google sign-in is on only when Supabase's settings say so plainly", () => {
  assert.equal(googleSwitchedOn({ external: { google: true, email: true } }), "on");
  assert.equal(googleSwitchedOn({ external: { google: false, email: true } }), "off");
  // An answer without the switch, or no answer at all, is "could not tell", never "on".
  assert.equal(googleSwitchedOn({ external: { email: true } }), "unknown");
  assert.equal(googleSwitchedOn({ msg: "Invalid API key" }), "unknown");
  assert.equal(googleSwitchedOn(null), "unknown");
  assert.equal(googleSwitchedOn("google"), "unknown");
});

test("a Google sign-in cancelled at Google is told apart from one that failed", () => {
  assert.equal(googleReturnFailure("access_denied", null), "google-cancelled");
  assert.equal(googleReturnFailure("server_error", "access_denied"), "google-cancelled");
  assert.equal(googleReturnFailure("server_error", "unexpected_failure"), "google-failed");
  assert.equal(googleReturnFailure(null, null), "google-failed");
});

test("the Google button's messages only go back to the pages it sits on", () => {
  assert.equal(googleButtonPage("/"), "/");
  assert.equal(googleButtonPage("/register"), "/register");
  assert.equal(googleButtonPage("/sign-in"), "/sign-in");
  assert.equal(googleButtonPage("https://example.com"), "/sign-in");
  assert.equal(googleButtonPage(""), "/sign-in");
});

test("an email-change link comes back to the profile page, however it is marked", () => {
  assert.equal(afterEmailLink("email", null), EMAIL_LINK_PAGE);
  assert.equal(afterEmailLink(null, "email_change"), EMAIL_LINK_PAGE);
  assert.equal(EMAIL_LINK_PAGE, "/profile?email=link");
  // A reset still wins: it is the only link that must reach the password page.
  assert.equal(afterEmailLink("reset", "email_change"), "/reset-password");
  assert.equal(isEmailChangeLink("email", null), true);
  assert.equal(isEmailChangeLink(null, "email_change"), true);
  assert.equal(isEmailChangeLink(null, "signup"), false);
  assert.equal(isEmailChangeLink("https://evil.example", null), false);
});

test("a new email must look like one and differ from the current one", () => {
  assert.equal(emailChangeProblem("new@example.com", "old@example.com"), null);
  assert.equal(emailChangeProblem("new@example.com", null), null);
  assert.equal(emailChangeProblem("not an email", "old@example.com"), "email");
  assert.equal(emailChangeProblem("", "old@example.com"), "email");
  assert.equal(emailChangeProblem("Old@Example.com", "old@example.com"), "same");
});

test("a refused email change is named, never shown as success", () => {
  assert.equal(emailChangeFailure({ code: "email_exists" }), "taken");
  assert.equal(emailChangeFailure({ code: "user_already_exists" }), "taken");
  assert.equal(emailChangeFailure({ code: "email_address_invalid" }), "email");
  // Supabase's generic code (a bad redirect address, say) is not "not an email".
  assert.equal(emailChangeFailure({ code: "validation_failed" }), "failed");
  assert.equal(emailChangeFailure({ status: 429 }), "rate");
  assert.equal(emailChangeFailure({ code: "over_email_send_rate_limit" }), "rate");
  assert.equal(emailChangeFailure({ code: "session_not_found" }), "signed-out");
  assert.equal(emailChangeFailure({ status: 401 }), "signed-out");
  assert.equal(emailChangeFailure({ code: "unexpected_failure" }), "failed");
  assert.equal(emailChangeFailure({}), "failed");
  for (const text of Object.values(EMAIL_CHANGE_ERRORS)) assert.match(text, /Nothing was changed|nothing was changed/);
  assert.match(EMAIL_CHANGE_ERRORS.taken, /already in use/);
});

test("a refused email-change link goes to the profile page, any other to log in", () => {
  assert.equal(afterRefusedEmailLink("email", null), EMAIL_LINK_EXPIRED_PAGE);
  assert.equal(afterRefusedEmailLink(null, "email_change"), EMAIL_LINK_EXPIRED_PAGE);
  assert.equal(EMAIL_LINK_EXPIRED_PAGE, "/profile?email=expired");
  assert.equal(afterRefusedEmailLink("reset", null), "/sign-in?error=expired");
  assert.equal(afterRefusedEmailLink(null, null), "/sign-in?error=expired");
});

test("an email-change marker survives being signed out or in, and nothing else does", () => {
  assert.equal(signedOutProfilePage("link"), EMAIL_LINK_SIGNED_OUT.link);
  assert.equal(signedOutProfilePage("expired"), EMAIL_LINK_SIGNED_OUT.expired);
  assert.equal(signedOutProfilePage(undefined), "/sign-in");
  assert.equal(signedOutProfilePage("https://evil.example"), "/sign-in");
  assert.equal(signedInSignInPage("email-link"), EMAIL_LINK_PAGE);
  assert.equal(signedInSignInPage("email-expired"), EMAIL_LINK_EXPIRED_PAGE);
  assert.equal(signedInSignInPage("expired"), "/");
  assert.equal(signedInSignInPage(undefined), "/");
});

test("a refused bot check has its own message on every signed-out form", () => {
  const refused = { status: 400, code: "captcha_failed", message: "captcha protection: request disallowed" };
  assert.equal(registerFailure(refused), "captcha");
  assert.equal(signInFailure(refused), "captcha");
  assert.equal(resendFailure(refused), "resend-captcha");
  assert.equal(resetFailure(refused), "captcha");
  // Any other 400 is not mistaken for the bot check.
  assert.equal(signInFailure({ status: 400, code: "invalid_credentials" }), "mismatch");
  assert.equal(resetFailure({ status: 400, code: "validation_failed" }), "send");
});
