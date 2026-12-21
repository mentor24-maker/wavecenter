## 2026-12-20 — Saving while a picture uploads loses the picture (#326)

In the website editor, clicking Save while a picture was still uploading could
throw the picture away: the save answered with the page as it was when you
clicked, and that replaced the newer version on screen. AI word-weight
suggestions had the same gap. Save, "Save as reusable" and "Update the
original" now stay greyed out until the upload or suggestion finishes, with a
line saying why. Video uploads already worked this way.
