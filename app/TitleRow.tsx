import Link from "next/link";
import type { ReactNode } from "react";

/** One step of the trail above a title; the last step has no address, it is where you are. */
export type Crumb = { label: string; href?: string };

/**
 * The one title row every screen starts with (Alphire UX 4.1 to 4.4, WC-382):
 * the plain title, an `<h1>`, with the screen's main button (or buttons) at
 * the right, and at most one line under it. Where pages nest, a trail above
 * shows the way down ("Projects › Spirality › Edit") and the title is still
 * the bare name of the screen.
 */
export default function TitleRow({
  title,
  trail,
  description,
  children,
}: {
  title: string;
  trail?: Crumb[];
  description?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <>
      {trail && trail.length > 0 ? (
        <nav className="trail" aria-label="Trail">
          {trail.map((c, i) => (
            <span key={`${i}-${c.label}`} className="crumb">
              {i > 0 ? <span className="sep" aria-hidden="true">› </span> : null}
              {c.href ? <Link href={c.href}>{c.label}</Link> : <span aria-current="page">{c.label}</span>}
            </span>
          ))}
        </nav>
      ) : null}
      <div className="title-row">
        <h1>{title}</h1>
        {children ? <div className="title-actions">{children}</div> : null}
      </div>
      {description ? <p className="page-desc">{description}</p> : null}
    </>
  );
}
