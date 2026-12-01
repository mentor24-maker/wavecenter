/**
 * The ONE list of secret names WaveCenter expects in Doppler, and the configs
 * each one must be in. A ticket that adds a key adds a line here, so
 * `npm run doctor` starts reporting it the moment the code depends on it.
 * Names only: no value ever appears in this repository (it is public).
 *
 * A key with `configs: []` is one Dane has put off: the doctor still lists it,
 * as `not needed` everywhere, and `notYet` says whose word and why. Put the
 * configs back when he switches it on.
 */
export const DOPPLER_PROJECT = 'wavecenter';
export const CONFIGS = ['dev', 'prd'];

export const EXPECTED_SECRETS = [
  { name: 'SUPABASE_URL', configs: ['dev', 'prd'], what: 'the database address (not secret)' },
  { name: 'SUPABASE_ANON_KEY', configs: ['dev', 'prd'], what: 'the public database key' },
  { name: 'SUPABASE_SERVICE_ROLE_KEY', configs: ['dev', 'prd'], what: 'the server-only database key' },
  { name: 'DATABASE_URL', configs: ['dev', 'prd'], what: 'the Postgres connection string' },
  { name: 'CLICKUP_API_TOKEN', configs: ['dev'], what: 'the ClickUp token, for scripts only' },
  { name: 'SUPABASE_ACCESS_TOKEN', configs: ['dev'], what: 'a Supabase personal access token; the relay pushes the account emails with it (WC-271)' },
  // Not yet (Dane on WC-310, 11/30: "not yet for Resend only, switching to
  // Brevo (WC-315)"). Back to ['dev', 'prd'] if Resend is switched on.
  { name: 'RESEND_API_KEY', configs: [], notYet: 'Dane, WC-310 (11/30): not yet for Resend, switching to Brevo (WC-315)', what: 'the Resend key that sends email (server only)' },
];

/**
 * The tracker sign-ins WaveCenter's lanes use (WC-295), each in the config
 * the lanes run under (`dopplerConfig` in spirality.project.json, `dev`).
 * A lane's runner names its own seat (scripts/loop_runner.sh,
 * scripts/run_relay.sh); a session started by hand signs in as the hand-run
 * seat (scripts/door/tracker.mjs, tokenSecretName). Dane's own page sign-in
 * is never one of these: no WaveCenter script borrows it. WaveCenter's
 * website files nothing on the tracker, so it has no seat here either.
 */
export const TRACKER_SEATS = [
  { name: 'TRACKER_TOKEN_LOOP_BUILD', what: "the build lane's tracker sign-in" },
  { name: 'TRACKER_TOKEN_LOOP_REVIEW', what: "the review lane's tracker sign-in" },
  { name: 'TRACKER_TOKEN_LOOP_INTAKE', what: "the intake lane's tracker sign-in" },
  { name: 'TRACKER_TOKEN_RELAY', what: "the merge lane's (relay's) tracker sign-in" },
  { name: 'TRACKER_TOKEN_HAND_RUN', what: "a session started by hand's tracker sign-in" },
];

/** The secret a lane's runner reads its seat from: loop-handoff -> TRACKER_TOKEN_LOOP_HANDOFF. */
export const laneSecret = (lane) => `TRACKER_TOKEN_${String(lane).toUpperCase().replaceAll('-', '_')}`;

/**
 * Every name `npm run doctor` looks for: the website's and scripts' keys
 * above, then one tracker sign-in per seat and per lane the settings'
 * `projectLanes` names, each in the settings' `dopplerConfig`.
 */
export function expectedFor({ dopplerConfig = 'dev', projectLanes = [] } = {}, secrets = EXPECTED_SECRETS) {
  const seats = [
    ...TRACKER_SEATS,
    ...projectLanes.map((lane) => ({ name: laneSecret(lane), what: `the ${lane} lane's tracker sign-in (named in projectLanes)` })),
  ];
  const seen = new Set(secrets.map((s) => s.name));
  const out = [...secrets];
  for (const seat of seats) {
    if (seen.has(seat.name)) continue;
    seen.add(seat.name);
    out.push({ ...seat, configs: [dopplerConfig] });
  }
  return out;
}

/**
 * Compare what Doppler holds against the list. `present` maps a config name
 * to the set of names it holds, or to null when the config could not be read.
 * Returns one row per expected name and whether everything required is there.
 */
export function doctorReport(present, expected = EXPECTED_SECRETS, configs = CONFIGS) {
  const rows = expected.map(({ name, configs: needed }) => ({
    name,
    cells: Object.fromEntries(configs.map((config) => {
      const names = present[config];
      if (!needed.includes(config)) return [config, 'not needed'];
      if (!names) return [config, 'unreadable'];
      return [config, names.has(name) ? 'present' : 'MISSING'];
    })),
  }));
  const ok = rows.every((row) => Object.values(row.cells).every((c) => c === 'present' || c === 'not needed'));
  return { rows, ok };
}

/** The report as a plain-text table, one line per name. */
export function formatReport({ rows }, configs = CONFIGS) {
  const width = Math.max(4, ...rows.map((r) => r.name.length));
  const col = 12;
  const lines = [['NAME'.padEnd(width), ...configs.map((c) => c.padEnd(col))].join('  ').trimEnd()];
  for (const row of rows) {
    lines.push([row.name.padEnd(width), ...configs.map((c) => row.cells[c].padEnd(col))].join('  ').trimEnd());
  }
  return lines.join('\n');
}
