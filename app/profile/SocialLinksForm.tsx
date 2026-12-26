"use client";

/**
 * The "Social media" form on /profile (WC-326). The member adds, edits,
 * reorders-by-removing and removes links; each has its own "Show on my
 * profile" switch, off until they turn it on. Saving sends the whole list.
 * It says "Saved" only when the server reports the database took it, and a
 * failed save shows why and keeps what was typed (engineering rule 6).
 */
import { useState, useTransition, type FormEvent } from "react";
import type { ProfileVisibility } from "../../core/profiles.ts";
import { SOCIAL_LINKS_MAX, SOCIAL_SITES, SOCIAL_URL_MAX, type SocialLink } from "../../core/socialLinks.ts";
import { saveMySocialLinks } from "./actions";

type Row = { key: number; site: string; url: string; shown: boolean };

const UNREACHABLE =
  "Could not reach WaveCenter, so your links were not saved. Check your connection and try again; what you typed is still here.";

let nextKey = 1;
const toRows = (links: SocialLink[]): Row[] => links.map((l) => ({ key: nextKey++, ...l }));

export default function SocialLinksForm({ initial, profileVisibility }: { initial: SocialLink[]; profileVisibility: ProfileVisibility | null }) {
  const [rows, setRows] = useState<Row[]>(() => toRows(initial));
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, startTransition] = useTransition();

  const change = (key: number, patch: Partial<Row>) => {
    setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...patch } : r)));
    setMessage((m) => (m?.ok ? null : m));
  };

  function submit(event: FormEvent) {
    event.preventDefault();
    setMessage(null);
    startTransition(async () => {
      try {
        const result = await saveMySocialLinks(rows.map(({ site, url, shown }) => ({ site, url, shown })));
        if (result.ok) {
          setRows(toRows(result.links));
          setMessage({ ok: true, text: "Saved." });
        } else {
          setMessage({ ok: false, text: `Not saved. ${result.error}` });
        }
      } catch {
        setMessage({ ok: false, text: UNREACHABLE });
      }
    });
  }

  return (
    <form className="stack social-links" onSubmit={submit}>
      <p className="note">
        Other members see a link only when your profile is <b>Public</b> and that link is switched on. A new link starts hidden.
        {profileVisibility === null && <> We could not read your profile just now, so we cannot say whether your links are shown.</>}
        {profileVisibility !== null && profileVisibility !== "public" && (
          <> Your profile is <b>{profileVisibility === "private" ? "Private" : "Anonymous"}</b> right now, so no link is shown to anyone yet.</>
        )}
      </p>
      {rows.length === 0 && <p className="note" role="status">You have not added any social media links yet.</p>}
      {rows.map((r, i) => (
        <fieldset key={r.key} className="social-link">
          <legend>Link {i + 1}</legend>
          <label htmlFor={`social-site-${r.key}`}>Site</label>
          <select id={`social-site-${r.key}`} value={r.site} onChange={(e) => change(r.key, { site: e.target.value })}>
            {SOCIAL_SITES.map((s) => (
              <option key={s.id} value={s.id}>{s.label}</option>
            ))}
          </select>
          <label htmlFor={`social-url-${r.key}`}>Address</label>
          <input
            id={`social-url-${r.key}`}
            type="text"
            inputMode="url"
            value={r.url}
            maxLength={SOCIAL_URL_MAX}
            placeholder="https://"
            onChange={(e) => change(r.key, { url: e.target.value })}
          />
          <label className="choice">
            <input type="checkbox" checked={r.shown} onChange={(e) => change(r.key, { shown: e.target.checked })} />
            <span>Show on My Profile</span>
          </label>
          <button className="btn btn-danger" type="button" onClick={() => { setRows((rs) => rs.filter((x) => x.key !== r.key)); setMessage(null); }}>
            Remove
          </button>
        </fieldset>
      ))}
      <button className="btn"
        type="button"
        disabled={rows.length >= SOCIAL_LINKS_MAX}
        onClick={() => { setRows((rs) => [...rs, { key: nextKey++, site: "x", url: "", shown: false }]); setMessage(null); }}
      >
        Add a Link
      </button>
      <button className="btn btn-save" type="submit" disabled={pending}>{pending ? "Saving…" : "Save"}</button>
      {message && (
        <p className={message.ok ? "note" : "error"} role={message.ok ? "status" : "alert"}>{message.text}</p>
      )}
    </form>
  );
}
