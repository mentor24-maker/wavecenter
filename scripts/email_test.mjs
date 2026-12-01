#!/usr/bin/env node
/**
 * `npm run email:test -- --to <address>`: send one test email through Brevo
 * and say plainly whether it went. Doppler (`wavecenter`, `dev`) supplies
 * BREVO_API_KEY; the key is never printed. Prints `sent` and Brevo's id and
 * exits 0, or one sentence saying why not and exits 1.
 * The guide this checks: docs/EMAIL_SETUP.md.
 */
import { keyFromEnv, parseTo, sendTestEmail } from './lib/emailTest.mjs';
import { DEFAULT_FROM } from '../app/lib/mailer.ts';

const { to, error } = parseTo(process.argv.slice(2));
if (error) {
  console.error(`email:test: ${error}`);
  process.exit(1);
}

const from = process.env.MESSAGE_FROM || DEFAULT_FROM;
const result = await sendTestEmail({
  key: keyFromEnv(process.env),
  to,
  from,
});

if (result.ok) {
  console.log(`sent: Brevo accepted the test email from ${from} to ${to} (id ${result.id}). It should arrive within a minute.`);
  process.exit(0);
}
console.error(`email:test: not sent. ${result.reason}`);
process.exit(1);
