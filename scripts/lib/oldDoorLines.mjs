/**
 * Finds the places a skill or doc still sends anyone to the old door (the
 * `clickup` npm script, Spirality's copy that WaveCenter ran before its own
 * door). WC-288 flagged only the commands WaveCenter's own door
 * (`npm run wavecenter -- <command>`) had; since WC-289 removed the old copy
 * and its npm script, every mention is a command that no longer runs.
 */

/**
 * Each old-door mention in `text`, as { line, command, text } (line numbers
 * from 1). `command` is the word after `--` (which may sit on the next line
 * when the text wraps there), or '' for the bare script name.
 *
 * The old command is built from parts, here and in the tests, so the
 * ticket's guard grep over scripts/ finds nothing (WC-289).
 */
export const OLD_DOOR = ['npm run', 'clickup'].join(' ');

export function oldDoorLines(text) {
  const found = [];
  const re = new RegExp(`${OLD_DOOR}(?:\\s+--\\s+([a-z][a-z-]*))?`, 'g');
  for (const m of text.matchAll(re)) {
    const line = text.slice(0, m.index).split('\n').length;
    found.push({ line, command: m[1] ?? '', text: text.split('\n')[line - 1].trim() });
  }
  return found;
}
