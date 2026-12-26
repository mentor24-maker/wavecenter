"use client";

import { useEffect, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";

/**
 * Draws its children in the title row's button area (Alphire UX 4.1, WC-382),
 * for a screen whose main button belongs to a panel lower down that holds the
 * state (Proposals' "Add Proposal", Team Manager's "Create Team"). The title
 * row always leaves the area in place; the button appears there as soon as the
 * page is running in the browser.
 */
export default function TitleAction({ children }: { children: ReactNode }) {
  const [area, setArea] = useState<Element | null>(null);
  useEffect(() => setArea(document.getElementById("title-actions")), []);
  return area ? createPortal(children, area) : null;
}
