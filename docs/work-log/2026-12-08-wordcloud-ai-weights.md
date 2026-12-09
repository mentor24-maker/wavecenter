## 2026-12-08 — Add AI weight suggestions to the Word cloud module (#310)

The Word cloud panel now has a "Suggest weights with AI" button. Click it and
every word gets a size from 1 to 10 based on the AI's own reading of the
words. The numbers only fill the boxes: you can change any of them, and
nothing is stored until you press Save.

Dane chose the instant route (an Anthropic key kept on the server). If the key
is not set, the AI is down, or its answer is not one number per word, the
panel says so in plain words and leaves the weights as they were. Only a
member allowed to manage the website can click it, because every click is a
billed request. The key never reaches the browser.

Until the key `ANTHROPIC_API_KEY` is added to Doppler and the site redeployed,
the button answers "AI suggestions are not set up yet".

Review round 2: the AI's answer used to be put back onto the page as it was
when the button was clicked, so anything changed elsewhere on the page during
the wait (another module, a section moved) was undone when the answer landed.
Now the answer is applied to the page as it is at that moment, and only to
words that are still there with the same text.
