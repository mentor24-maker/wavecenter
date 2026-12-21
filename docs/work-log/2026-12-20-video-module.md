## 2026-12-20 — New module for the builder? Display Video

The website builder has a new **Video** module: one video in a cell, with a
title, creator, create date and description.

- Paste a YouTube address and WaveCenter fills in what YouTube tells it. Or
  upload an .mp4 (up to 50 MB) and it reads what the file says about itself.
- Every field can be edited. A later lookup or upload does not replace words
  you typed; only **Look up again** does, and it says so.
- Uploaded videos are kept in a new storage space anyone can watch from, which
  only people with Manage website can add to.

Why it mattered: pages could show pictures and words, but not video.

One limit to know: YouTube can change or refuse the description and date at any
time. The panel then says which parts to type by hand, and the video still plays.

Fixed after review, before it shipped: Save now waits while a video is being
looked up or uploaded; Shorts are drawn tall; a YouTube address entered during
an upload is kept; pasting an address again after Undo looks it up again; and a
video YouTube will not show is now described that way.

**After the second review.** An upload is now looked after by the page editor
instead of the small settings panel, so closing the panel no longer loses
track of it. A failed upload is reported on the page even with the panel
closed; a second upload cannot be started over a running one; **Undo unsaved
changes** cancels what is still on its way; and leaving the page during an
upload asks first.

After a third review: odd invisible characters in an .mp4's details no longer
stop the page from saving; a refused upload's message now stays when a YouTube
lookup finishes after it; "Undo unsaved changes" can stop an upload on a page
with nothing else unsaved; and a file tagged only with a year is no longer
given a date from a different year.

After a fourth look: on a page holding the same reusable section twice, an
upload to the copy you had unlinked could disappear without a message. It now
lands on that copy.
