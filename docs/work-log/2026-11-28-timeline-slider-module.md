## 2026-11-28 — Timeline slider module in website manager (#236)

The website manager has a new module, **Timeline slider**. It puts the
"Evolution of WaveCenter" scroller from Home on any page. It uses the very
same scroller as Home, so whenever Home's slider improves, every page
showing it improves too.

Its panel has a heading and a **timeframe**: All time, the last 7, 30 or
90 days, or the last year. A page set to "Last 30 days" shows only the
changes merged in the month before someone opens it. All time shows every
card Home shows. Dane chose to leave out the filter by task type for now,
because tasks have no "type" yet.

Screenshots of WaveCenter are private to members. So a visitor who is not
signed in sees a note asking them to sign in, and no link to any picture
is made for them. An empty slider always says why: nothing recorded yet,
nothing that changed a screen, or nothing in that timeframe. A timeframe
the module does not know is refused when saving, in plain words.
