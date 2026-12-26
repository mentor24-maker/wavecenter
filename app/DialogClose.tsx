"use client";

/**
 * The corner × every WaveCenter dialog wears (Alphire UX 9.3), the same
 * square icon button as the row actions (3.8). It is never the way out while a
 * save is under way: the dialog's owner passes `disabled` then.
 */
import Icon from "./Icon";

export default function DialogClose({ onClick, disabled = false }: { onClick: () => void; disabled?: boolean }) {
  return (
    <button type="button" className="icon-button dialog-close" aria-label="Close" title="Close" disabled={disabled} onClick={onClick}>
      <Icon name="close" />
    </button>
  );
}
