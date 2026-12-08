/**
 * The app's `ContactSettingsStore` (core/contactSettings.ts), through the
 * signed-in member's own session, so row-level security keeps it to the rows
 * they own. A failed database call is thrown, never answered as saved.
 */
import type { ContactSettings, ContactSettingsStore } from "../../core/contactSettings.ts";
import type { supabaseForRequest } from "./supabase";

type Client = NonNullable<Awaited<ReturnType<typeof supabaseForRequest>>>;

const COLUMNS = "contact_id, ding_on_message";

function fromRow(row: any): ContactSettings {
  return { contactId: row.contact_id, dingOnMessage: row.ding_on_message };
}

export function supabaseContactSettingsStore(supabase: Client, memberId: string): ContactSettingsStore {
  return {
    async list() {
      const { data, error } = await supabase.from("member_contact_settings").select(COLUMNS).eq("member_id", memberId);
      if (error) throw new Error(`The database refused to read your contact settings: ${error.message}`);
      return (data ?? []).map(fromRow);
    },
    async get(contactId) {
      const { data, error } = await supabase
        .from("member_contact_settings")
        .select(COLUMNS)
        .eq("member_id", memberId)
        .eq("contact_id", contactId)
        .maybeSingle();
      if (error) throw new Error(`The database refused to read your contact settings: ${error.message}`);
      return data ? fromRow(data) : null;
    },
    async save(settings, tool) {
      const { data, error } = await supabase
        .from("member_contact_settings")
        .upsert(
          { member_id: memberId, contact_id: settings.contactId, ding_on_message: settings.dingOnMessage, tool },
          { onConflict: "member_id,contact_id" },
        )
        .select(COLUMNS)
        .maybeSingle();
      if (error) throw new Error(`The database refused to save that contact setting: ${error.message}`);
      return data ? fromRow(data) : null;
    },
  };
}
