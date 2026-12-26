/**
 * Puts the keyboard cursor in the first box to type in, inside an open
 * dialog. React's autoFocus runs before `showModal()`, and the browser then
 * moves focus to the dialog's first button (the corner ×), so a dialog that
 * asks for typing calls this right after it opens. `select` also highlights
 * what is already in the box, so pasting replaces it (Alphire UX 9.2).
 */
export function focusFirstField(dialog: HTMLElement | null, select = false) {
  const field = dialog?.querySelector<HTMLInputElement | HTMLTextAreaElement>(
    "input:not([type=hidden]):not([disabled]), textarea:not([disabled])",
  );
  field?.focus();
  if (select) field?.select();
}
