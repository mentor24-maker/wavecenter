"use client";

/**
 * One member's role, as a drop-down that saves as soon as it changes. Its
 * result goes to the message strip (app/MessageStrip.tsx), naming the member.
 * It says "saved" only when the server reports the database took the change. A
 * failed save puts the drop-down back to the role the database still holds
 * and says plainly that nothing changed (engineering rule 6).
 */
import { useState, useTransition } from "react";
import { ROLES, type RoleKey } from "../../core/members.ts";
import { KeptErrors, useMessages, WorkingLine } from "../MessageStrip";
import { changeMemberRole } from "./actions";

const UNREACHABLE = "Could not reach WaveCenter, so the role was not changed. Check your connection and try again.";

export default function RolePicker({ memberId, initial, who }: { memberId: string; initial: RoleKey; who: string }) {
  const [role, setRole] = useState<RoleKey>(initial);
  // When the page refreshes with a role the database now holds (another admin
  // changed it), show that one instead of the role this picker last saw.
  const [shown, setShown] = useState<RoleKey>(initial);
  if (initial !== shown) {
    setShown(initial);
    setRole(initial);
  }
  const messages = useMessages();
  const scope = `role:${memberId}`;
  const [pending, startTransition] = useTransition();
  const whose = who === "you" ? "Your" : `${who}’s`;

  function change(next: string) {
    const before = role;
    setRole(next as RoleKey);
    messages.retry(scope);
    // Started here, outside the transition: React holds a transition's own
    // updates back until it ends, which hid "Saving…" the whole time.
    const saving = messages.track(scope, "Saving…", () => changeMemberRole(memberId, next));
    startTransition(async () => {
      try {
        const result = await saving;
        if (result.ok) {
          setRole(result.role);
          messages.success(scope, `${whose} role saved as ${ROLES.find((r) => r.key === result.role)?.name ?? result.role}.`);
        } else {
          setRole(before);
          messages.error(scope, `${whose} role was not saved. ${result.error}`);
        }
      } catch {
        setRole(before);
        messages.error(scope, `${whose} role was not saved. ${UNREACHABLE}`);
      }
    });
  }

  return (
    <>
      <select data-message-scope={scope} aria-label={`Change role for ${who}`} value={role} disabled={pending} onChange={(e) => change(e.target.value)}>
        {ROLES.map((r) => (
          <option key={r.key} value={r.key}>{r.name}</option>
        ))}
      </select>
      <WorkingLine scope={scope} />
      <KeptErrors scope={scope} />
    </>
  );
}
