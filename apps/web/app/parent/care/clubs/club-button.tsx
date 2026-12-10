"use client";
import type { ReactNode } from "react";
import { useFormStatus } from "react-dom";

/** A club form's one button ("Join from <Month>", "Stop after <Month>"): a second press while the first is on its way
 *  sends nothing. `name` is its whole words when it shows them short ("Join from Jan").
 *  `useFormStatus()`: while `pending` it is `disabled` and `aria-busy`; its words stay `children`. */
export function ClubButton(props: { children: ReactNode; name?: string }): ReactNode {
  const { pending } = useFormStatus();
  return (
    <button type="submit" disabled={pending} aria-busy={pending} aria-label={props.name} className="b-btn b-btn-secondary b-btn-sm" data-press>
      {props.children}
    </button>
  );
}
