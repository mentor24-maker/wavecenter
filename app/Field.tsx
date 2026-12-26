import type { ReactNode } from "react";

/**
 * A form box with the label you can see (Alphire UX 6.1, 6.2, WC-385): the
 * label wraps the one simple control, so a click on it goes to the box and a
 * screen reader reads it. The label sits above a text box; `beside` puts it
 * left of a short setting. The text inside an empty box stays an example.
 */
export function Field({ label, beside, children }: { label: string; beside?: boolean; children: ReactNode }) {
  return (
    <label className={beside ? "field field-beside" : "field"}>
      <span className="field-label">{label}</span>
      {children}
    </label>
  );
}
