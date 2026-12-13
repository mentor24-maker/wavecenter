## 2026-12-13 — Upgrade Next.js to 16.5.1 to close a known security warning (WC-353)

WaveCenter's web framework, Next.js, was on version 16.4.3. Its own check
listed seven known problems fixed in later releases: cache mix-ups between
users in newer cache features, an image-upload type check that could be
bypassed, and a cookie leak on edge routes. We checked the code: WaveCenter
uses none of the cache features or edge routes named, so nothing was known to
be exploited here, but the live site should not run a flagged version.

The framework is now on 16.5.1, the newest release, pinned to that exact
number. `npm audit` reports no problems. The warning also made the first
build in any fresh folder stop once; a first `npm run verify` in a fresh
folder now passes straight through (all tests, typecheck and build).
