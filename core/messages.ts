/**
 * Messages from one member to another (Dane, 2026-10-30: "Sending the message
 * will email the message to the user and also store it in a messages table on
 * WaveCenter for access within the app"). A message is saved first, then
 * emailed; the email's result is recorded on the saved message.
 *
 * Who may send is a permission, `member.message` (every role since Dane's
 * "B" on 2026-11-01, when Your profile gained a Messaging section;
 * core/members.ts). The database's `send_message` repeats every rule here, so
 * a client that skips core is refused too. A member reads the messages they
 * sent or received (`listMessages`); the database's row-level security lets
 * nobody else read them.
 *
 * Like roles (core/members.ts), messages are reached through a store a client
 * supplies, and the email through a mailer a client supplies; every message
 * names its tool. The recipient's email address comes from an address book
 * the client supplies (the server's, outside the member's session) and goes
 * straight to the mailer: core never hands it to the caller.
 *
 * The email names its sender and cannot be replied to: the answer goes back
 * through WaveCenter, so nobody's address is shown (Dane's "A", 2026-11-01).
 */
import { mayDo, roleOf, STARTING_ROLE_PERMISSIONS, type MemberRoleStore } from './members.ts';
import { richTextEmail } from './richText.ts';
import { CoreError, requireTool } from './tool.ts';

/**
 * What the Members page tells a member its envelope does. Every member's
 * message is emailed as well as saved (the server looks the address up
 * itself, never through the member's session), but only when this copy of
 * WaveCenter has both the email service key and the service key; without
 * them the page must not promise an email that will not go out.
 */
export function messageEnvelopeNote(emailing: boolean): string {
  return emailing
    ? 'The envelope writes to a member: the message is saved in WaveCenter and emailed to them.'
    : 'The envelope writes to a member: the message is saved in WaveCenter. Email is not set up here yet, so it is not emailed.';
}

/** The longest subject and message the database takes. */
export const SUBJECT_MAX = 200;
export const BODY_MAX = 10000;

/** Where a member answers a message: Comm's Async mode (WC-234; it was Your profile before). */
export const REPLY_URL = 'https://app.wavecenter.com/comm?mode=async';

/** What the email calls a sender whose profile does not show their name to other members. */
export const ANONYMOUS_SENDER = 'An anonymous WaveCenter member';

/**
 * The name a message's email gives its sender: the same name other members
 * see on the Members page, so only a public profile's display name. Anything
 * else, or no profile, is anonymous, and a hidden name never leaves through
 * an email.
 */
export function senderName(profile: { displayName: string | null; visibility: string } | null): string {
  const name = profile?.visibility === 'public' ? profile.displayName?.trim() : '';
  return name || ANONYMOUS_SENDER;
}

/**
 * The email for a message: the sender is named in the subject and the first
 * line, and the footer says replies to the email go nowhere and where to
 * answer instead. The message's formatting marks (core/richText.ts) are left
 * out, so an inbox never shows `**` or `[](…)`.
 */
export function messageEmail(sender: string, subject: string, body: string): { subject: string; text: string } {
  return {
    subject: `Message from ${sender}: ${subject}`,
    text:
      `${sender} sent you this message through WaveCenter:\n\n${richTextEmail(body)}\n\n--\n` +
      `Replies to this email are not read, and ${sender} does not see your email address. ` +
      `To answer, open Comm in WaveCenter and use Send Message: ${REPLY_URL}`,
  };
}

export type EmailStatus = 'pending' | 'sent' | 'failed';

/** What core needs from storage for messages. */
export interface MessageStore {
  /** Save the message from the signed-in member. Returns its id; never an email address. Throws if the save is refused. */
  save(message: { recipientId: string; subject: string; body: string }, tool: string): Promise<{ id: string }>;
  /** Record how the email went. Returns the status now recorded. */
  recordEmail(messageId: string, status: 'sent' | 'failed'): Promise<string | null>;
  /** Every message `memberId` sent or received, in any order. Throws if the read is refused. */
  list(memberId: string): Promise<SavedMessage[]>;
  /** The signed-in member's own Star and Trash marks, in any order. Throws if the read is refused. */
  listMarks(memberId: string): Promise<MessageMark[]>;
  /**
   * Change the signed-in member's own mark on a message they sent or
   * received; a part left out stays as it is. Returns the mark as now saved.
   * Throws if the write is refused.
   */
  setMark(messageId: string, change: MarkChange, tool: string): Promise<MessageMark>;
}

/**
 * One member's own marks on one message (WC-180; Dane's "A", 2026-11-22):
 * private to that member, so the other member sees no change. A Star says the
 * message matters to them ("Flag is intended to mean as 'important', not
 * 'bad'"); Trash hides it from their own list until they restore it, and
 * never deletes it.
 */
export interface MessageMark {
  messageId: string;
  starred: boolean;
  /** When they put it in their trash, as an ISO date; null when it is not in the trash. */
  trashedAt: string | null;
}

/** What a click changes: star or unstar, trash or restore. */
export type MarkChange = { starred?: boolean; trashed?: boolean };

/** A message nobody has marked. */
export function unmarked(messageId: string): MessageMark {
  return { messageId, starred: false, trashedAt: null };
}

/**
 * The signed-in member's marks, by message id. Marks on messages they neither
 * sent nor received cannot exist (the database refuses them), and any the
 * store hands back for another member's id are dropped. A failed read throws.
 */
export async function listMessageMarks(store: MessageStore, memberId: string): Promise<Map<string, MessageMark>> {
  if (!memberId) throw new CoreError('You are signed out, so there are no messages to show.');
  const rows = await store.listMarks(memberId);
  return new Map(rows.map((m) => [m.messageId, m]));
}

/**
 * `memberId` stars, unstars, trashes or restores one of their messages, on
 * behalf of `tool`. Throws a CoreError if nothing is asked, if they are
 * signed out, or if what the store saved is not what was asked (engineering
 * rule 6: never report a change that did not stick). A refused write throws
 * too.
 */
export async function markMessage(
  store: MessageStore,
  memberId: string,
  messageId: string,
  change: MarkChange,
  tool: string,
): Promise<MessageMark> {
  const named = requireTool(tool);
  if (!memberId) throw new CoreError('You are signed out, so nothing was changed.');
  if (!messageId) throw new CoreError('No message was named, so nothing was changed.');
  const asked: MarkChange = {};
  if (typeof change.starred === 'boolean') asked.starred = change.starred;
  if (typeof change.trashed === 'boolean') asked.trashed = change.trashed;
  if (asked.starred === undefined && asked.trashed === undefined) throw new CoreError('Nothing to change was given.');
  const saved = await store.setMark(messageId, asked, named);
  if (
    !saved ||
    saved.messageId !== messageId ||
    (asked.starred !== undefined && saved.starred !== asked.starred) ||
    (asked.trashed !== undefined && (saved.trashedAt !== null) !== asked.trashed)
  ) {
    throw new CoreError('The change did not save. Nothing was changed; try again.');
  }
  return saved;
}

/** A saved message, as the sender and the recipient read it. Never carries an email address. */
export interface SavedMessage {
  id: string;
  senderId: string;
  recipientId: string;
  subject: string;
  body: string;
  /** When it was saved, as an ISO date. */
  sentAt: string;
}

/**
 * The messages `memberId` sent or received, newest first. Anything the store
 * hands back that the member neither sent nor received is dropped, so a store
 * that reads too much still shows nobody else's mail. A failed read throws.
 */
export async function listMessages(store: MessageStore, memberId: string): Promise<SavedMessage[]> {
  if (!memberId) throw new CoreError('You are signed out, so there are no messages to show.');
  const rows = await store.list(memberId);
  return rows
    .filter((m) => m.senderId === memberId || m.recipientId === memberId)
    .sort((a, b) => (a.sentAt < b.sentAt ? 1 : a.sentAt > b.sentAt ? -1 : 0));
}

/**
 * Where the recipient's email address comes from: never the member's own
 * session, so no member can collect another's address. It answers only for a
 * saved message `senderId` sent that is not yet emailed. Null when there is
 * no address to use; throws if the lookup fails. A CoreError's words reach
 * the sender as the reason (the hourly email limit is one).
 */
export interface MessageAddressBook {
  recipientEmail(messageId: string, senderId: string): Promise<string | null>;
}

/**
 * What core needs to send an email. Throws, in words a person can read, if
 * the email did not go. `html`, when given, is the same email with formatting
 * (a meeting invitation's buttons); `text` is always sent too.
 */
export interface Mailer {
  send(email: { to: string; subject: string; text: string; html?: string }): Promise<void>;
}

/**
 * What happened. The message is saved in every case; `emailed` says whether
 * the email went too. `recorded` says whether the saved message's email
 * status is what it should be (`sent` or `failed`).
 */
export type MessageOutcome =
  | { id: string; emailed: true; recorded: boolean }
  | { id: string; emailed: false; reason: string; recorded: boolean };

/** Why a message cannot be sent, in plain words, or null if it can. Nothing is saved for a refused message. */
export function messageProblem(subject: string, body: string): string | null {
  if (subject.trim() === '') return 'A message needs a subject.';
  if (body.trim() === '') return 'A message needs some text.';
  if (subject.trim().length > SUBJECT_MAX) return `The subject is too long: keep it to ${SUBJECT_MAX} characters or fewer.`;
  if (body.trim().length > BODY_MAX) return `The message is too long: keep it to ${BODY_MAX} characters or fewer.`;
  return null;
}

/**
 * `senderId` sends `recipientId` a message, on behalf of `tool`, and emails
 * it through `mailer` (null when this copy of WaveCenter has no email set
 * up), to the address `stores.addresses` finds (null when this copy cannot
 * look addresses up). Throws a CoreError, with nothing saved, if the sender may not message
 * or the subject or text is empty. A failed save throws too. Once the message
 * is saved, a failed email is reported as such, never as sent.
 */
export async function sendMessage(
  stores: { roles: MemberRoleStore; messages: MessageStore; addresses: MessageAddressBook | null },
  mailer: Mailer | null,
  message: {
    senderId: string;
    recipientId: string;
    subject: string;
    body: string;
    /** What the email calls the sender (senderName); anonymous when not given. */
    senderName?: string;
    grants?: Readonly<Record<string, readonly string[]>>;
  },
  tool: string,
): Promise<MessageOutcome> {
  const named = requireTool(tool);
  const role = await roleOf(stores.roles, message.senderId);
  if (!mayDo(role, 'member.message', message.grants ?? STARTING_ROLE_PERMISSIONS)) {
    throw new CoreError('Your role may not message members.');
  }
  const problem = messageProblem(message.subject, message.body);
  if (problem) throw new CoreError(problem);
  const subject = message.subject.trim();
  const body = message.body.trim();

  const saved = await stores.messages.save({ recipientId: message.recipientId, subject, body }, named);
  if (!saved?.id) throw new CoreError('The message did not save. Nothing was sent; try again.');

  let outcome: { emailed: true } | { emailed: false; reason: string };
  if (!mailer) {
    outcome = { emailed: false, reason: 'WaveCenter has no email service set up yet.' };
  } else if (!stores.addresses) {
    outcome = { emailed: false, reason: 'WaveCenter cannot look up members’ email addresses yet.' };
  } else {
    let to: string | null = null;
    let lookedUp = true;
    let refusal: string | null = null;
    try {
      to = await stores.addresses.recipientEmail(saved.id, message.senderId);
    } catch (err) {
      lookedUp = false;
      refusal = err instanceof CoreError ? err.message : null;
    }
    if (!lookedUp) {
      outcome = { emailed: false, reason: refusal ?? 'WaveCenter could not look up the recipient’s email address.' };
    } else if (!to) {
      outcome = { emailed: false, reason: 'WaveCenter found no email address to send this message to.' };
    } else {
      try {
        await mailer.send({ to, ...messageEmail(message.senderName?.trim() || ANONYMOUS_SENDER, subject, body) });
        outcome = { emailed: true };
      } catch (err) {
        outcome = { emailed: false, reason: err instanceof Error ? err.message : String(err) };
      }
    }
  }

  const status = outcome.emailed ? 'sent' : 'failed';
  let recorded = false;
  try {
    recorded = (await stores.messages.recordEmail(saved.id, status)) === status;
  } catch {
    recorded = false;
  }
  return { id: saved.id, ...outcome, recorded };
}
