"use client";
import type { ReactNode } from "react";
import { useFormStatus } from "react-dom";

/** The form's one Send button (SO-parent-request, ticket item 5): a second press while the first is on its way files nothing.
 *  `useFormStatus()` from "react-dom": while `pending`, the button is `disabled` and `aria-busy`, its words stay `children`
 *  ("Send": the tests find it by that name). Drawn as the page's button was: `className="b-btn b-btn-main"`, `data-press`,
 *  `data-main=""`, `type="submit"`. Not `app/(app)/money/submit-once.tsx`: that one draws the educator kit's `.btn`. */
export function SendButton(props: { children: ReactNode }): ReactNode {
  const { pending } = useFormStatus();
  return (
    <button type="submit" disabled={pending} aria-busy={pending} className="b-btn b-btn-main" data-press data-main="">
      {props.children}
    </button>
  );
}
