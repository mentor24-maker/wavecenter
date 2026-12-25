# Operator prompts

Every prompt Dane writes in an agent session about WaveCenter, word for word
and in order, with what it led to: tickets, pull requests, doc sections,
saved memories and decisions. His prompts are the seed of everything the
loop builds, so they are kept here rather than only in the chat thread where
they were typed. One section per thread, newest at the bottom. Earlier
sections are history and stay as written; only a broken link gets corrected.
Material Dane pasted in (a screenshot, a log) is named in square brackets,
not copied. Times are Mountain time.

The first two sections were written on branches that were never merged
(2026-11-09 and 2026-11-10) and were carried over unchanged when the log was
started on WC-311. Their tickets are in the old ClickUp Loop Queue
(`https://app.clickup.com/t/<id>`); tickets since 2026-11-09 are `WC-<n>` in
the tracker (`http://mac-mini.local:4180`). Pull requests are on
`mentor24-maker/wavecenter`.

## 2026-11-04 to 2026-11-09: AI rating moves to the Mac Mini

1. "re: 86bcxu6vp, We need to adjust this feature so it uses the monthly
   Anthropic account instead of API quota. We should be able to handle this in
   the same way we handle tickets. Describe how that process will work."

   Led to: a plan for a fifth Mac Mini lane that rates tasks through headless
   Claude Code under Dane's plan instead of the website calling the Anthropic
   API. No change yet.

2. "go with the Mini"

   Led to: Dane's decision. The spec of
   [86bcxu6vp](https://app.clickup.com/t/86bcxu6vp), "The AI rates each task's
   factors on the server, with reasons", was rewritten for the Mini lane, and
   the credit request on it was withdrawn. It was built as
   [PR #149](https://github.com/mentor24-maker/wavecenter/pull/149) (same
   title, merged 2026-11-04) and written into
   [INFRASTRUCTURE.md](INFRASTRUCTURE.md) ("The AI that rates tasks") and
   [LOOP_ENGINEERING.md](LOOP_ENGINEERING.md) ("The AI rating lane"). Saved
   to agent memory as `ai-rating-on-mini`.

3. "replied to the clickup ticket"

   Led to: his reply "go with the Mini" on 86bcxu6vp (2:28 PM), which the
   merge lane carried out by moving the ticket back to Queued.

4. "On Project: Settings, change the save button to the standard green and
   reduce width from full-width, per our coding conventions. In addition, scan
   the entire application for any other key buttons (e.g. Save) that are still
   using any other colors and update them to the same style. Ensure that we
   are consolidating these styles in a standardized way to improve efficiency
   and ensure consistency."

   Led to: nothing in WaveCenter. WaveCenter has no Project Settings screen,
   and its buttons already share one teal style in `app/globals.css`. The
   request was StarCaster work (prompt 5). Nothing yet.

5. "starcaster" and "I pasted it in the wrong window. This is Starcaster"
   (his answers to the questions on prompt 4)

   Led to: nothing filed. StarCaster work belongs in StarCaster's own Loop
   Queue, so he was pointed to his StarCaster window.

6. "I have set up strands.starcaster.pro in project settings for Strands
   movie. Need instructions to set it up at DNS."

   Led to: an answer for StarCaster. A `*.starcaster.pro` address needs no
   DNS record (the zone is on Vercel with a wildcard), only the address
   added to StarCaster's Vercel project. By 2026-11-09 the address was
   loading. Nothing in WaveCenter.

7. "/close-check"

   Led to: a check of every item above.

8. "/doc-it"

   Led to: this log, ticket [86bd0w6rv](https://app.clickup.com/t/86bd0w6rv),
   "Dane's chat prompts live only in threads: start a prompt log", and a
   pointer to this log in `CLAUDE.md`.

## 2026-11-02 to 2026-11-10: Recalculate action points, farm risk and rescoring past points

1. [pasted: screenshot of Admin → Recalculate action points]

   > Can you explain what this recalculate action points chart shows in terms of the Proposed Change column. I can't see how those numbers relate to the Now column (which is my manual score) and the EVRF scores, (which are the automated factors). Please clarify.

   Led to: an explanation. "ProposedChange" was two columns printed with no gap ("3" + "1 → 3" read as "31 → 3"), and Proposed comes from the formula, not from Now. Nothing filed until prompt 2.

2. > Yes, fixe the squashed columns. Also, make each one of the factor values link to a popup that states why that score was given for that particular task on that factor.

   Led to:
   - [86bcx2fur](https://app.clickup.com/t/86bcx2fur) "Dane cannot read the Recalculate action points table: the Proposed and Change columns run together ("31 → 3") and the formula is not shown" → [#130](https://github.com/mentor24-maker/wavecenter/pull/130)
   - [86bcx2fyj](https://app.clickup.com/t/86bcx2fyj) "Dane cannot see why an action got its Effort, Value, Rarity or Farm-risk score: click a factor in Recalculate action points to see the reason" → [#134](https://github.com/mentor24-maker/wavecenter/pull/134)
   - [86bcx2fyn](https://app.clickup.com/t/86bcx2fyn) "Admins cannot write or change the reason behind a factor score on Game → Manage" → [#136](https://github.com/mentor24-maker/wavecenter/pull/136)

3. > Great. However, I just noticed that some of the actions resulted in 0 scores. I want a floor of 1 point. Every single action scores something. Take a look at if it makes more sense to just set a hard floor or reconsider the algorithm so nothing results in a 0 score. What is farming risk?

   Led to: the decision that every action scores at least 1, and an explanation of farm risk. The choice between a hard floor and a new formula was settled in prompts 4 and 5.

4. > Re: farming, I was wondering if the farming quotient was being over-emphasized, resulting in the 0 scores in spite of other values. Check that theory. In time, we will be adding more sophisticated anti-farming behavior negative scores. So I'm not sure we have the need to lean so hard on the farming factor at this point. Thoughts?

   Led to: the theory checked and confirmed. 19 of 24 actions had F = 3, which worked as a flat −3 and also zeroed Rarity, and all six zero rows had F = 3. The recommendation was to drop F from the formula and keep it as data.

5. > I agree to all three. Drop F at this level.
   >
   > Now some more thoughts on weighting. We are currently working on granular tasks. These points will be augmented with all kinds of variations, each one of which ostensibly adds value. For example, 'create a task' could have lots of different factors that adjust the value of that task being created. It will fractal out. And generally speaking, as it fractals out, it will be getting into value-add, and bigger numbers. So the size of scores increase with the complexity of the engagment. This means that the granular points scored through the automated 'machine level' will be minimal to the totals scored through higher level engagement through the globular scores.
   >
   > So we don't need to nail it at this level. They just need to make sense relative to each other.
   >
   > Factor all that into the steps above. Also file a ticket to write documentation on this whole scoring system. We need an expandable wiki for this, as this is fundamental to the whole model, and as you can already see, it is going to be sprawling.

   Led to:
   - Decision: the formula is `1 + E + 2×V + R`; farm risk is scored but not counted ([docs/scoring/principles.md](scoring/principles.md), [docs/GRANULAR_SCORING_ALGORITHM.md](GRANULAR_SCORING_ALGORITHM.md)).
   - [86bcx2trm](https://app.clickup.com/t/86bcx2trm) "Six actions score 0 points because farm risk is subtracted too hard: drop farm risk from the formula so every action scores at least 1" → [#131](https://github.com/mentor24-maker/wavecenter/pull/131)
   - [86bcx2tt3](https://app.clickup.com/t/86bcx2tt3) "Members could farm points before anyone is invited: finishing the same task again and saving something unchanged still pay" → [#133](https://github.com/mentor24-maker/wavecenter/pull/133)
   - [86bcx2tte](https://app.clickup.com/t/86bcx2tte) "Nobody can learn how WaveCenter scoring works in one place: start a scoring wiki that can grow as the system does" → [#135](https://github.com/mentor24-maker/wavecenter/pull/135)
   - 86bcx2fyj rewritten for the new formula and moved behind 86bcx2trm.

6. > Working great. When points are adjusted, does it retroactiively change points earned in the past? In other words, are those scores calculated from the activity records in real-time, or recorded as they happen?

   Led to: an answer. Points are copied into the ledger when the action happens, so changing a rule never rewrites them ([docs/DATA_MODEL.md](DATA_MODEL.md), "engagements").

7. > I'd like to have the ability to retroactively readjust during the development phase when you aren't sure how many points anything is worth. I had left most of them at zero, and we had that farming weight. So all the work I did was decreased. (Not that I'm worried about it. Just thinking of future DEOs ramping up.)

   Asked whether ending the provisional phase should be permanent, Dane answered "Permanent (Recommended)".

   Led to:
   - [86bcxqz5v](https://app.clickup.com/t/86bcxqz5v) "Points earned under early guesswork values stay wrong forever: let an admin rescore past points to today's values while scoring is provisional" → [#142](https://github.com/mentor24-maker/wavecenter/pull/142)
   - [86bcxqz70](https://app.clickup.com/t/86bcxqz70) "Admins cannot declare a DEO's points final: add a one-way switch that ends provisional scoring" → [#145](https://github.com/mentor24-maker/wavecenter/pull/145)

8. > /doc-it

   Led to: [86bd1frf2](https://app.clickup.com/t/86bd1frf2) "Dane's prompts are not recorded: start the operator prompt log": this log, and a link from [docs/scoring/granular.md](scoring/granular.md) "Rescoring past points" to the one-way final switch.

## 2026-11-30: The website manager's home page isn't showing at app.wavecenter.com

1. > https://app.wavecenter.com/tasks/d638bdde-12a1-4741-9f26-006c168172bb says that the home page I created in Admin > Website should show up as the home page of app.wavecenter.com, but it still isn't. Investigate.

   (Sent twice in one message.)

   Led to: the cause. Dane's published page "Home" (`/home`, three rows) had
   never been marked with **Make this the home page**, so `/` showed the
   dashboard, as WC-301 designed when no page is marked. Signed out, `/` is
   the landing page by his choice "C". Nothing was broken; nothing was
   changed.

2. > Let's leave it as is for now. /doc-it

   Led to: Dane's decision to leave the Website screens as they are (no
   notice that no page is marked), and WC-311, "Document why a website page
   named Home is not the home page": [WEBSITE_MANAGER.md](WEBSITE_MANAGER.md)
   ("Built in WC-301", the paragraph on a page named Home),
   [INFRASTRUCTURE.md](INFRASTRUCTURE.md) ("Reading live data from a
   session"), and this log, linked from `CLAUDE.md`.

## 2026-12-25: Restarting the lanes after the one-model limit fix

A thread run from Spirality's folder.

1. > help with WC-378

   Led to: WC-378, "Restart WaveCenter's lanes after the one-model limit fix
   merges", done and Live. All four looping lanes were restarted on the Mini at
   2:44 PM, between passes, and each one's next pass logged its
   `model for this pass:` line, so WC-377 (pull request #334) is in use.

2. > /doc-it

   Led to: WC-380, "Document how to restart WaveCenter's lanes safely":
   [LOOP_ENGINEERING.md](LOOP_ENGINEERING.md) ("Restarting the lanes after a
   runner change"), and this section.
