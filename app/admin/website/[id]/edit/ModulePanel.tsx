"use client";

/**
 * The settings panel for one module (WC-209), StarCaster's doctrine of one
 * panel per module: the editor shows it beside the sections while a module is
 * chosen. Each type has its own fields; the module's cell can be changed here
 * too. A picture address or link that cannot be saved is named in plain words
 * as it is typed (core/website.ts, siteModuleProblem), and Save refuses it the
 * same way. Every type also has a Style group (WC-313): background, border,
 * padding, margin and alignment, the same fields for every module.
 */
import { useId, useRef, useState } from "react";
import {
  SITE_IMAGE_UPLOAD_TYPES, siteImageUploadProblem, siteImageUrl,
  SITE_ADDRESS_MAX, SITE_BUTTON_LABEL_MAX, SITE_HEADING_LEVELS, SITE_HEADING_MAX, SITE_IMAGE_ALT_MAX, SITE_IMAGE_WIDTH_MIN, SITE_TEXT_MAX,
  SITE_TIMELINE_TIMEFRAMES, type SiteTimelineTimeframe,
  siteImageWidth, siteModuleLabel, siteModuleProblem, type SiteModule,
  SITE_MODULE_ALIGNMENTS, SITE_MODULE_BORDER_MAX, SITE_MODULE_RADIUS_MAX, SITE_MODULE_SPACE_MAX,
  siteModuleStyleOf, withSiteModuleStyle, type SiteModuleAlignment, type SiteModuleStyle,
} from "../../../../../core/website.ts";
import CommentEditor from "../../../../tasks/CommentEditor";
import { startSiteImageUpload } from "../../actions";

const UNREACHABLE = "Could not reach WaveCenter, so the picture was not uploaded. Check your connection and try again; the picture is as it was.";

export default function ModulePanel({
  module: m, where, cells, cellName, disabled, onChange, onPictureUploaded, onClose,
}: {
  module: SiteModule;
  /** Which section it is in, in words ("Section 2"). */
  where: string;
  cells: readonly string[];
  cellName: (cell: string) => string;
  disabled: boolean;
  onChange: (next: SiteModule) => void;
  /**
   * An uploaded picture's address, for this module. Applied by the editor to
   * the page as it is when the upload finishes (core/website.ts,
   * withSiteImageUrl), not as it was when it began, so edits made meanwhile
   * elsewhere on the page are kept.
   */
  onPictureUploaded: (url: string) => void;
  onClose: () => void;
}) {
  const id = useId();
  const problem = siteModuleProblem(m);
  /** The picture width as typed, while the box is being edited; tidied when it is left. */
  const [widthTyped, setWidthTyped] = useState<string | null>(null);
  const set = (settings: Partial<SiteModule["settings"]>) => onChange({ ...m, settings: { ...m.settings, ...settings } } as SiteModule);
  /** A picture being uploaded (WC-251), and why the last one could not be. */
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const fileBox = useRef<HTMLInputElement>(null);

  async function upload(file: File) {
    setUploadError(null);
    const problem = siteImageUploadProblem({ name: file.name, type: file.type, sizeBytes: file.size });
    if (problem) return setUploadError(problem);
    setUploading(true);
    try {
      const ticket = await startSiteImageUpload(file.name, file.type, file.size).catch(() => ({ ok: false as const, error: UNREACHABLE }));
      if (!ticket.ok) return setUploadError(ticket.error);
      // Checked before sending, so a picture is never stored at an address the field would refuse.
      const url = siteImageUrl(ticket.publicUrl);
      if (!url) return setUploadError("File storage gave the picture an address that is not a secure https: one, so it was not used. The picture is as it was.");
      const sent = await fetch(ticket.uploadUrl, { method: "PUT", headers: { "content-type": file.type }, body: file }).catch(() => null);
      if (!sent) return setUploadError(UNREACHABLE);
      if (!sent.ok) return setUploadError(`File storage refused "${file.name}" (error ${sent.status}), so it was not uploaded. The picture is as it was; try again.`);
      onPictureUploaded(url);
    } finally {
      setUploading(false);
    }
  }

  return (
    <aside className="module-panel" aria-label={`${siteModuleLabel(m.type)} settings`}>
      <div className="section-head">
        <strong>{siteModuleLabel(m.type)}</strong>
        <span className="note">{where}</span>
        <span className="section-moves"><button type="button" onClick={onClose}>Done</button></span>
      </div>

      <div className="section-fields module-fields">
        <label htmlFor={`${id}-cell`}>Cell</label>
        <select id={`${id}-cell`} value={m.cell} disabled={disabled || cells.length < 2} onChange={(e) => onChange({ ...m, cell: e.target.value })}>
          {cells.map((c) => <option key={c} value={c}>{cellName(c)}</option>)}
        </select>

        {m.type === "heading" && (
          <>
            <label htmlFor={`${id}-text`}>Words</label>
            <input id={`${id}-text`} type="text" maxLength={SITE_HEADING_MAX} value={m.settings.text} disabled={disabled} autoFocus
              onChange={(e) => set({ text: e.target.value })} />
            <label htmlFor={`${id}-level`}>Size</label>
            <select id={`${id}-level`} value={m.settings.level} disabled={disabled}
              onChange={(e) => set({ level: e.target.value as (typeof SITE_HEADING_LEVELS)[number]["key"] })}>
              {SITE_HEADING_LEVELS.map((l) => <option key={l.key} value={l.key}>{l.label}</option>)}
            </select>
            <label htmlFor={`${id}-color-on`}>Own colour</label>
            <span>
              <input id={`${id}-color-on`} type="checkbox" checked={m.settings.color !== ""} disabled={disabled}
                onChange={(e) => set({ color: e.target.checked ? "#18324a" : "" })} />{" "}
              {m.settings.color !== "" ? (
                <input type="color" value={m.settings.color} disabled={disabled} aria-label="Heading colour"
                  onChange={(e) => set({ color: e.target.value.toLowerCase() })} />
              ) : (
                <span className="note">The page&apos;s own</span>
              )}
            </span>
          </>
        )}

        {m.type === "leaderboard" && (
          <>
            <label htmlFor={`${id}-heading`}>Heading</label>
            <input id={`${id}-heading`} type="text" maxLength={SITE_HEADING_MAX} value={m.settings.heading} disabled={disabled} autoFocus
              placeholder="No heading" onChange={(e) => set({ heading: e.target.value })} />
            <span />
            <span className="note">Shows the top ten members, name and Total only, with a link to the full leaderboard. Visitors who are not signed in see only a note to sign in.</span>
          </>
        )}

        {m.type === "completed_tasks" && (
          <>
            <label htmlFor={`${id}-heading`}>Heading</label>
            <input id={`${id}-heading`} type="text" maxLength={SITE_HEADING_MAX} value={m.settings.heading} disabled={disabled} autoFocus
              placeholder="No heading" onChange={(e) => set({ heading: e.target.value })} />
            <span />
            <span className="note">Shows the five most recently completed tasks, newest first, each with the day it was done: the same list as Home&apos;s Recently completed tasks box. Visitors who are not signed in see only a note to sign in.</span>
          </>
        )}

        {m.type === "working_tasks" && (
          <>
            <label htmlFor={`${id}-heading`}>Heading</label>
            <input id={`${id}-heading`} type="text" maxLength={SITE_HEADING_MAX} value={m.settings.heading} disabled={disabled} autoFocus
              placeholder="No heading" onChange={(e) => set({ heading: e.target.value })} />
            <span />
            <span className="note">Shows every task being worked on right now (status &ldquo;doing&rdquo;), in the task list&apos;s order: the same list as Home&apos;s Currently working tasks box. Visitors who are not signed in see only a note to sign in.</span>
          </>
        )}

        {m.type === "latestMembers" && (
          <>
            <label htmlFor={`${id}-heading`}>Heading</label>
            <input id={`${id}-heading`} type="text" maxLength={SITE_HEADING_MAX} value={m.settings.heading} disabled={disabled} autoFocus
              placeholder="No heading" onChange={(e) => set({ heading: e.target.value })} />
            <span />
            <span className="note">Shows the five newest members, newest first, as Home&apos;s Latest members box does: each one&apos;s avatar, their name if their profile shows it, and the day they joined, with a link to all members. Visitors who are not signed in see only a note to sign in.</span>
          </>
        )}

        {m.type === "timeline" && (
          <>
            <label htmlFor={`${id}-heading`}>Heading</label>
            <input id={`${id}-heading`} type="text" maxLength={SITE_HEADING_MAX} value={m.settings.heading} disabled={disabled} autoFocus
              placeholder="No heading" onChange={(e) => set({ heading: e.target.value })} />
            <label htmlFor={`${id}-timeframe`}>Timeframe</label>
            <select id={`${id}-timeframe`} value={m.settings.timeframe} disabled={disabled}
              onChange={(e) => set({ timeframe: e.target.value as SiteTimelineTimeframe })}>
              {SITE_TIMELINE_TIMEFRAMES.map((t) => <option key={t.key} value={t.key}>{t.label}</option>)}
            </select>
            <span />
            <span className="note">Shows the Evolution scroller from Home, holding only the changes merged in this timeframe, counted back from the day the page is viewed. All time shows every change Home shows. Visitors who are not signed in see only a note to sign in.</span>
          </>
        )}

        {m.type === "image" && (
          <>
            <label htmlFor={`${id}-url`}>Picture address</label>
            <input id={`${id}-url`} type="url" inputMode="url" maxLength={SITE_ADDRESS_MAX} value={m.settings.url} disabled={disabled} autoFocus
              placeholder="https://…" onChange={(e) => set({ url: e.target.value })} />
            <span className="picture-upload">
              <button type="button" disabled={disabled || uploading} onClick={() => fileBox.current?.click()}>
                {uploading ? "Uploading…" : "Upload"}
              </button>
              <input ref={fileBox} type="file" hidden accept={SITE_IMAGE_UPLOAD_TYPES.join(",")} disabled={disabled || uploading}
                aria-label="Picture to upload"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = "";
                  if (file) void upload(file);
                }} />{" "}
              <span className="note">A PNG, JPEG, GIF or WebP from your computer, at most 5 MB. Then save the page.</span>
              {uploadError && <span className="error" role="alert"> {uploadError}</span>}
            </span>
            <label htmlFor={`${id}-alt`}>Description</label>
            <input id={`${id}-alt`} type="text" maxLength={SITE_IMAGE_ALT_MAX} value={m.settings.alt} disabled={disabled}
              placeholder="What the picture shows, for anyone who cannot see it" onChange={(e) => set({ alt: e.target.value })} />
            <label htmlFor={`${id}-width`}>Width (percent of the cell)</label>
            <input id={`${id}-width`} type="number" min={SITE_IMAGE_WIDTH_MIN} max={100} step={1} value={widthTyped ?? m.settings.width} disabled={disabled}
              onChange={(e) => {
                const typed = e.target.value;
                setWidthTyped(typed);
                const n = Number(typed);
                // A whole number already in range counts at once; anything else waits until the box is left.
                if (typed.trim() !== "" && Number.isInteger(n) && n >= SITE_IMAGE_WIDTH_MIN && n <= 100) set({ width: n });
              }}
              onBlur={() => {
                if (widthTyped === null) return;
                set({ width: siteImageWidth(widthTyped.trim() === "" ? m.settings.width : widthTyped) });
                setWidthTyped(null);
              }} />
          </>
        )}

        {m.type === "button" && (
          <>
            <label htmlFor={`${id}-label`}>Words</label>
            <input id={`${id}-label`} type="text" maxLength={SITE_BUTTON_LABEL_MAX} value={m.settings.label} disabled={disabled} autoFocus
              onChange={(e) => set({ label: e.target.value })} />
            <label htmlFor={`${id}-href`}>Link</label>
            <input id={`${id}-href`} type="text" inputMode="url" maxLength={SITE_ADDRESS_MAX} value={m.settings.href} disabled={disabled}
              placeholder="/about or https://…" onChange={(e) => set({ href: e.target.value })} />
            <label htmlFor={`${id}-new-tab`}>Open in a new tab</label>
            <input id={`${id}-new-tab`} type="checkbox" checked={m.settings.newTab} disabled={disabled} onChange={(e) => set({ newTab: e.target.checked })} />
            <label htmlFor={`${id}-bg`}>Button colour</label>
            <input id={`${id}-bg`} type="color" value={m.settings.color} disabled={disabled} onChange={(e) => set({ color: e.target.value.toLowerCase() })} />
            <label htmlFor={`${id}-fg`}>Words colour</label>
            <input id={`${id}-fg`} type="color" value={m.settings.textColor} disabled={disabled} onChange={(e) => set({ textColor: e.target.value.toLowerCase() })} />
          </>
        )}
      </div>

      {m.type === "text" && (
        <CommentEditor label="Text" value={m.settings.body} maxLength={SITE_TEXT_MAX} autoFocus disabled={disabled}
          placeholder="Type the words. **bold**, *italic*, lines starting - for a list, [words](https://…) for a link."
          onChange={(body) => set({ body })} />
      )}

      <StyleGroup module={m} disabled={disabled} onChange={onChange} />

      {problem && <p className="error" role="alert">{problem} Fix it before you save.</p>}
    </aside>
  );
}

/**
 * The Style group (WC-313): the same fields for every module. Each change is
 * tidied by core (withSiteModuleStyle), so only "#rrggbb" colours and whole
 * pixels in range ever reach the page, and a style put back to nothing is
 * dropped from the module altogether.
 */
function StyleGroup({ module: m, disabled, onChange }: { module: SiteModule; disabled: boolean; onChange: (next: SiteModule) => void }) {
  const id = useId();
  const style = siteModuleStyleOf(m);
  const set = (change: Partial<SiteModuleStyle>) => onChange(withSiteModuleStyle(m, change));
  const px = (key: keyof SiteModuleStyle, label: string, max: number) => (
    <PixelField key={key} id={`${id}-${key}`} label={label} max={max} value={style[key] as number} disabled={disabled} onSet={(n) => set({ [key]: n })} />
  );
  return (
    <fieldset className="module-style">
      <legend>Style</legend>
      <div className="section-fields module-fields">
        <label htmlFor={`${id}-bg-on`}>Background</label>
        <span>
          <input id={`${id}-bg-on`} type="checkbox" checked={style.background !== ""} disabled={disabled}
            onChange={(e) => set({ background: e.target.checked ? "#f0f4f8" : "" })} />{" "}
          {style.background !== "" ? (
            <input type="color" value={style.background} disabled={disabled} aria-label="Background colour"
              onChange={(e) => set({ background: e.target.value.toLowerCase() })} />
          ) : (
            <span className="note">None</span>
          )}
        </span>

        {px("borderWidth", "Border width (px, 0 for none)", SITE_MODULE_BORDER_MAX)}
        <label htmlFor={`${id}-border-color`}>Border colour</label>
        <input id={`${id}-border-color`} type="color" value={style.borderColor} disabled={disabled}
          onChange={(e) => set({ borderColor: e.target.value.toLowerCase() })} />
        {px("borderRadius", "Corner rounding (px)", SITE_MODULE_RADIUS_MAX)}

        {px("paddingTop", "Padding top (px)", SITE_MODULE_SPACE_MAX)}
        {px("paddingRight", "Padding right (px)", SITE_MODULE_SPACE_MAX)}
        {px("paddingBottom", "Padding bottom (px)", SITE_MODULE_SPACE_MAX)}
        {px("paddingLeft", "Padding left (px)", SITE_MODULE_SPACE_MAX)}

        {px("marginTop", "Margin above (px)", SITE_MODULE_SPACE_MAX)}
        {px("marginBottom", "Margin below (px)", SITE_MODULE_SPACE_MAX)}

        <label htmlFor={`${id}-align`}>Alignment</label>
        <select id={`${id}-align`} value={style.alignment} disabled={disabled}
          onChange={(e) => set({ alignment: e.target.value as SiteModuleAlignment })}>
          {SITE_MODULE_ALIGNMENTS.map((a) => <option key={a.key} value={a.key}>{a.label}</option>)}
        </select>
      </div>
    </fieldset>
  );
}

/** A whole number of pixels from 0 to `max`: counted at once when typed in range, otherwise tidied when the box is left. */
function PixelField({ id, label, max, value, disabled, onSet }: {
  id: string; label: string; max: number; value: number; disabled: boolean; onSet: (n: number) => void;
}) {
  const [typed, setTyped] = useState<string | null>(null);
  return (
    <>
      <label htmlFor={id}>{label}</label>
      <input id={id} type="number" min={0} max={max} step={1} value={typed ?? value} disabled={disabled}
        onChange={(e) => {
          const t = e.target.value;
          setTyped(t);
          const n = Number(t);
          if (t.trim() !== "" && Number.isInteger(n) && n >= 0 && n <= max) onSet(n);
        }}
        onBlur={() => {
          if (typed === null) return;
          const n = Number(typed);
          onSet(typed.trim() === "" || !Number.isFinite(n) ? value : Math.min(Math.max(Math.round(n), 0), max));
          setTyped(null);
        }} />
    </>
  );
}
