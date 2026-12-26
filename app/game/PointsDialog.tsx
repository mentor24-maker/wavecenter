"use client";

/**
 * A finished task's points number on My Points (WC-300): a button that opens
 * a pop-up, titled with the task's name, showing how its points were worked
 * out (the task page's "How this task is scored", drawn on the server and
 * handed in as children, so nothing is read in the browser). It opens on top
 * of the finished-tasks pop-up and scrolls inside itself when it is taller
 * than the screen. Close, Escape and a click on the backdrop shut it, leaving
 * the table beneath still open. It only reads.
 */
import DialogClose from "../DialogClose";
import { useRef, type MouseEvent, type ReactNode } from "react";

export default function PointsDialog({ title, points, children }: { title: string; points: number; children: ReactNode }) {
  const dialog = useRef<HTMLDialogElement>(null);

  // A click on the backdrop lands on the dialog itself, outside its box. The
  // click goes no further, so the finished-tasks pop-up beneath stays open.
  function onClick(e: MouseEvent<HTMLDialogElement>) {
    e.stopPropagation();
    if (e.target === dialog.current) dialog.current?.close();
  }

  return (
    <>
      <button type="button" className="link points-open" onClick={() => dialog.current?.showModal()}>
        {points}
        <span className="sr-only"> Points: How They Were Worked Out for {title}</span>
      </button>
      <dialog ref={dialog} className="points-dialog" aria-label={`How ${title} is scored`} onClick={onClick}>
        <div className="points-inner">
          <div className="explore-bar">
            <h2>{title}</h2>
            <DialogClose onClick={() => dialog.current?.close()} />
          </div>
          {children}
        </div>
      </dialog>
    </>
  );
}
