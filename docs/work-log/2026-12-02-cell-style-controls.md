## 2026-12-02 — Add style controls at the pod level (#282)

Dane asked for the style controls modules got in WC-313 to go on "the
containers around them", and answered on the ticket that the container is
each column inside a section. Every column now has its own Style fold-out
under its section's settings, with exactly the fields a module has:
background, border width, colour and rounding, padding on four sides, margin
above and below, and alignment. One shared set of fields serves both, so a
module's and a column's style can never drift apart.

A styled column looks the same in the editor, the phone, tablet and desktop
preview, and the published page, and the modules inside keep their own
styles. Pages saved before this draw exactly as they did, because a column
with no style stores nothing. A bad colour or an out-of-range size sent to
Save is refused in a plain sentence, and nothing is saved.

One rule was chosen here: when a section's layout changes, a style for a
column the new layout no longer has is dropped (modules move to the first
column, but moving a style would overwrite that column's own). Undo unsaved
changes brings it back before a save. The unsaved line names a column style
change ("the style of 1 column changed").
