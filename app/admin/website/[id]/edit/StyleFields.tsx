"use client";

/**
 * The Style fields (WC-313), shared by a module's Style group (ModulePanel)
 * and a column's (WC-319, SectionEditor): background, border width, colour
 * and rounding, padding on four sides, margin above and below, alignment.
 * Each change goes to `onSet`, which the caller tidies through core
 * (withSiteModuleStyle or withSiteCellStyle), so only "#rrggbb" colours and
 * whole pixels in range ever reach the page.
 */
import { useId, useState } from "react";
import {
  SITE_MODULE_ALIGNMENTS, SITE_MODULE_BORDER_MAX, SITE_MODULE_RADIUS_MAX, SITE_MODULE_SPACE_MAX,
  type SiteModuleAlignment, type SiteModuleStyle,
} from "../../../../../core/website.ts";

export default function StyleFields({ style, disabled, onSet, legend = "Style", label }: {
  style: SiteModuleStyle;
  disabled: boolean;
  onSet: (change: Partial<SiteModuleStyle>) => void;
  legend?: string;
  /** What the fields style, for screen readers ("Section 2, left column"); the visible legend says the rest. */
  label?: string;
}) {
  const id = useId();
  const px = (key: keyof SiteModuleStyle, text: string, max: number) => (
    <PixelField key={key} id={`${id}-${key}`} label={text} max={max} value={style[key] as number} disabled={disabled} onSet={(n) => onSet({ [key]: n })} />
  );
  return (
    <fieldset className="module-style" aria-label={label ? `${label} style` : undefined}>
      <legend>{legend}</legend>
      <div className="section-fields module-fields">
        <label htmlFor={`${id}-bg-on`}>Background</label>
        <span>
          <input id={`${id}-bg-on`} type="checkbox" checked={style.background !== ""} disabled={disabled}
            onChange={(e) => onSet({ background: e.target.checked ? "#f0f4f8" : "" })} />{" "}
          {style.background !== "" ? (
            <input type="color" value={style.background} disabled={disabled} aria-label="Background colour"
              onChange={(e) => onSet({ background: e.target.value.toLowerCase() })} />
          ) : (
            <span className="note">None</span>
          )}
        </span>

        {px("borderWidth", "Border width (px, 0 for none)", SITE_MODULE_BORDER_MAX)}
        <label htmlFor={`${id}-border-color`}>Border colour</label>
        <input id={`${id}-border-color`} type="color" value={style.borderColor} disabled={disabled}
          onChange={(e) => onSet({ borderColor: e.target.value.toLowerCase() })} />
        {px("borderRadius", "Corner rounding (px)", SITE_MODULE_RADIUS_MAX)}

        {px("paddingTop", "Padding top (px)", SITE_MODULE_SPACE_MAX)}
        {px("paddingRight", "Padding right (px)", SITE_MODULE_SPACE_MAX)}
        {px("paddingBottom", "Padding bottom (px)", SITE_MODULE_SPACE_MAX)}
        {px("paddingLeft", "Padding left (px)", SITE_MODULE_SPACE_MAX)}

        {px("marginTop", "Margin above (px)", SITE_MODULE_SPACE_MAX)}
        {px("marginBottom", "Margin below (px)", SITE_MODULE_SPACE_MAX)}

        <label htmlFor={`${id}-align`}>Alignment</label>
        <select id={`${id}-align`} value={style.alignment} disabled={disabled}
          onChange={(e) => onSet({ alignment: e.target.value as SiteModuleAlignment })}>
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
