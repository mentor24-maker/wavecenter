/**
 * A member's private settings for each of their contacts (WC-342). A contact
 * is every other member, for now (Dane, 2026-12-07). The settings are the
 * member's own: nobody else, the contact and admins included, reads them.
 *
 * The first setting is a Filter, what reaches me: "Hear a ding when you
 * receive a message from them". It is off until the member switches it on.
 * The next ones Dane named (see my name, see my bio, may message me) are
 * Masks, what the contact may see or do; none of them exists yet.
 *
 * Like tasks, the settings are reached through a store a client supplies,
 * and every change names its tool.
 */
import { CoreError, requireTool } from './tool.ts';

/** The settings a member can switch for one contact. */
export interface ContactSettingValues {
  /** Filter: hear a ding when a message from this contact arrives. */
  dingOnMessage: boolean;
}

/** One member's settings for one contact. */
export interface ContactSettings extends ContactSettingValues {
  contactId: string;
}

/** What a contact the member has never set anything for has. */
export const DEFAULT_CONTACT_SETTINGS: Readonly<ContactSettingValues> = { dingOnMessage: false };

/** What core needs from storage for the signed-in member's own rows. */
export interface ContactSettingsStore {
  /** Every contact the member has saved settings for. */
  list(): Promise<ContactSettings[]>;
  /** The saved settings for one contact, or null if none were ever saved. */
  get(contactId: string): Promise<ContactSettings | null>;
  /** Save them, making the row if needed. Returns what was stored, or null if nothing was written. */
  save(settings: ContactSettings, tool: string): Promise<ContactSettings | null>;
}

function requireContact(memberId: string, contactId: unknown): string {
  if (typeof contactId !== 'string' || !contactId.trim()) throw new CoreError('Choose which contact the setting is for.');
  const contact = contactId.trim().toLowerCase();
  if (contact === memberId.toLowerCase()) throw new CoreError('You are not your own contact, so there is nothing to set.');
  return contact;
}

/** The member's settings for one contact: what is saved, or the defaults when nothing is. */
export async function getContactSettings(store: ContactSettingsStore, memberId: string, contactId: string): Promise<ContactSettings> {
  const contact = requireContact(memberId, contactId);
  return (await store.get(contact)) ?? { contactId: contact, ...DEFAULT_CONTACT_SETTINGS };
}

/**
 * Whether a message from `senderId` should ring for this member (WC-344): only
 * when someone else sent it and the member switched that contact's ding on.
 * Settings that cannot be read are thrown, never answered as "off".
 */
export async function shouldDing(store: ContactSettingsStore, memberId: string, senderId: unknown): Promise<boolean> {
  if (typeof senderId !== 'string' || !senderId.trim()) return false;
  if (senderId.trim().toLowerCase() === memberId.toLowerCase()) return false;
  return (await getContactSettings(store, memberId, senderId)).dingOnMessage;
}

/** Save the signed-in member's settings for one contact, on behalf of `tool`. */
export async function saveContactSettings(
  store: ContactSettingsStore,
  memberId: string,
  contactId: string,
  values: ContactSettingValues,
  tool: string,
): Promise<ContactSettings> {
  const named = requireTool(tool);
  const contact = requireContact(memberId, contactId);
  const ding = values?.dingOnMessage;
  if (typeof ding !== 'boolean') throw new CoreError('The ding is on or off.');
  const saved = await store.save({ contactId: contact, dingOnMessage: ding }, named);
  if (!saved || saved.contactId !== contact || saved.dingOnMessage !== ding) {
    throw new CoreError('That setting did not save. Nothing changed; try again.');
  }
  return saved;
}
