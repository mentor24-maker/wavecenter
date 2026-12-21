## 2026-12-20 — Add Discovery section to Word cloud module (#322)

The Word cloud's editing panel has a new **Discovery** section. You add PDF and
Word documents and web addresses, WaveCenter finds the most used words and
short phrases in them, and you tick the ones to add to the cloud.

- The words are counted, not chosen by AI, so it costs nothing to use.
- Documents are read in your own browser and are never uploaded or stored.
- Web pages are fetched by WaveCenter's server. Because someone types the
  address, the server refuses anything pointing at a private or local machine,
  including a public page that forwards to one.
- Two readers were added: `pdfjs-dist` (Mozilla's, the one Firefox uses) for
  PDF and `mammoth` for Word. They load only when a document is read.
- Web pages can bring along their own furniture (Wikipedia gives "edit" and
  "Archived"), which is why you tick what you want.

**After review.** An over-long web address now stops only itself, not every
address. Words are no longer broken or glued by line breaks in Word files,
accented letters or formatting inside a word on web pages, or hyphens at a line
end in PDFs. A very long page says only its first part was read, a site that
lists an unreachable address first is tried at its others, a bare
"example.org" is no longer suggested as words, and "Dane's book" keeps its "'s".
