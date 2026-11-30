/**
 * Finds the places a skill or doc still sends a ticket command through the
 * old door (`npm run clickup -- <command>`, Spirality's copy in loop/) when
 * WaveCenter's own door (`npm run wavecenter -- <command>`) has that
 * command (WC-288). The commands the new door does not have yet (`relay`,
 * `whoami`) may still name the old one until the merge-lane ticket.
 */

/**
 * Each old-door line in `text` whose command is in `commands`, as
 * { line, command, text } (line numbers from 1). The command may sit on the
 * next line when the text wraps after `--`.
 */
export function oldDoorLines(text, commands) {
  const wanted = new Set(commands);
  const found = [];
  const re = /npm run clickup --\s+([a-z][a-z-]*)/g;
  for (const m of text.matchAll(re)) {
    if (!wanted.has(m[1])) continue;
    const line = text.slice(0, m.index).split('\n').length;
    found.push({ line, command: m[1], text: text.split('\n')[line - 1].trim() });
  }
  return found;
}
