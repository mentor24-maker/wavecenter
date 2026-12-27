"use client";

/**
 * The search box above a table (Alphire UX 8.6): a labelled box that filters
 * as you type, and a Clear button that shows once something is typed. The
 * table says how many rows match, and why none do.
 */
import { Field } from "./Field";
import type { ReactNode } from "react";

export default function TableSearch({
  label,
  value,
  onChange,
  placeholder,
  children,
}: {
  /** The table's name, for the form's label: "Filter proposals". */
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  /** Extra filters (a status list, say) that sit beside the search box. */
  children?: ReactNode;
}) {
  return (
    <form className="filters" aria-label={label} onSubmit={(e) => e.preventDefault()}>
      <Field label="Search">
        <input type="search" placeholder={placeholder} value={value} onChange={(e) => onChange(e.target.value)} />
      </Field>
      {children}
      {value.trim() !== "" && (
        <button type="button" className="btn btn-sm" onClick={() => onChange("")}>Clear</button>
      )}
    </form>
  );
}
