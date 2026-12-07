## 2026-12-06 — Add social media settings to the user profile (#289)

Members can now list their social media sites on their profile page. Under
"Social media" a member picks a site (X, Instagram, Facebook, LinkedIn,
YouTube, TikTok, GitHub, Mastodon, Bluesky, Threads, or "Other website"),
pastes the address, and chooses whether to show it. Dane's two choices on the
ticket shaped this: a fixed list of sites, and a show/hide switch on every
link.

Privacy comes first, so a new link starts hidden, and another member sees a
link only when the member's profile is Public **and** that link is switched
on. The member's own page, `/members/<id>`, lists the shown links (opening in
a new tab) or says why none show. Addresses must start with `https://`, there
can be at most 20 links, and a save that fails says so instead of pretending
it worked.

Behind it: a new table with row-level security on from the start, one
database step that replaces the whole list so a save is all or nothing, and
checks proving one member cannot read or change another's links.

### Review fixes (rework)

- An address typed as "Https://…" (a capital H, as phone keyboards do) used to pass the check on screen and then be refused when saving, with a vague "try again". It is now saved with the lowercase `https://` the database expects.
- Two saves from two tabs at the same moment could both survive; the database now handles one save per member at a time.
- A broken entry in the list now gives a plain message instead of crashing, and when your profile cannot be read the Social media note says so instead of claiming it is Anonymous.
