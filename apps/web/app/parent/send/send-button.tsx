"use client";
import type { ReactNode } from "react";
import { useFormStatus } from "react-dom";
import { ActionButton } from "@/components/ui/action";

/** The form's one Send button (SO-parent-request, ticket item 5): a second press while the first is on its way files nothing.
 *  `useFormStatus()` from "react-dom": while `pending`, the button is `disabled` and `aria-busy`, its words stay `children`
 *  ("Send": the tests find it by that name). The typed `send` action, the page's one main action (ADR 0213, P2). */
export function SendButton(props: { children: ReactNode }): ReactNode {
  const { pending } = useFormStatus();
  return (
    <ActionButton kind="send" primary disabled={pending} aria-busy={pending}>
      {props.children}
    </ActionButton>
  );
}
