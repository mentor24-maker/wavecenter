/**
 * Contact settings kept in memory, for core's tests: one member's own rows,
 * as row-level security shows the database's `member_contact_settings`. Given
 * an engagement store it scores a switched setting, as the
 * `member_contact_settings_score` trigger does: an unchanged save scores
 * nothing, and if the engagement cannot be written, nothing is saved.
 */
import { DEFAULT_CONTACT_SETTINGS, type ContactSettings, type ContactSettingsStore } from './contactSettings.ts';
import { recordEngagement, type EngagementStore } from './game.ts';

export class MemoryContactSettingsStore implements ContactSettingsStore {
  private readonly rows = new Map<string, ContactSettings>();
  private readonly memberId: string;
  private readonly engagements?: EngagementStore;
  /** Set to make the next save write nothing, the way a refused write does. */
  ignoreNextSave = false;

  constructor(memberId: string, engagements?: EngagementStore) {
    this.memberId = memberId;
    this.engagements = engagements;
  }

  async list(): Promise<ContactSettings[]> {
    return [...this.rows.values()].map((r) => ({ ...r }));
  }

  async get(contactId: string): Promise<ContactSettings | null> {
    const row = this.rows.get(contactId);
    return row ? { ...row } : null;
  }

  async save(settings: ContactSettings, tool: string): Promise<ContactSettings | null> {
    if (this.ignoreNextSave) {
      this.ignoreNextSave = false;
      return null;
    }
    const before = this.rows.get(settings.contactId) ?? DEFAULT_CONTACT_SETTINGS;
    if (this.engagements && settings.dingOnMessage !== before.dingOnMessage) {
      await recordEngagement(this.engagements, { memberId: this.memberId, kind: 'changed_a_contact_setting', tool });
    }
    this.rows.set(settings.contactId, { ...settings });
    return { ...settings };
  }
}
