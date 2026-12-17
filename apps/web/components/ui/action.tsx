import type { ComponentProps, ReactNode } from "react";
import Link from "@/components/link";
import { ICON_SIZE, Icon, type IconName } from "@/lib/icons";

// A typed school action (ADR 0213, P2): every button that does one of the school's eight jobs looks the same on every page,
// its drawing and colour saying which job it is before the words are read. One per kind, never chosen per page:
//   take (attendance)   upload (papers, scans)   check (answers)   sign (sign off, approve)
//   send (to a parent)  print (copies)           make (a new thing) pay (money in or out)
// `primary` is the page's one main action, filled in its kind's colour; every other is a quiet outline with the coloured drawing.
// A button that does none of the eight is a plain `Button` (components/ui/button.tsx).
export const ACTION_KINDS = ["take", "upload", "check", "sign", "send", "print", "make", "pay"] as const;
export type ActionKind = (typeof ACTION_KINDS)[number];

const DRAWING: Record<ActionKind, IconName> = {
  take: "register",
  upload: "upload",
  check: "act-check",
  sign: "act-sign",
  send: "send",
  print: "act-print",
  make: "act-make",
  pay: "money",
};

/** `icon`: the channel's own drawing in place of the kind's, for a send by WhatsApp or by email (the colour stays the kind's). */
type Common = { kind: ActionKind; children: ReactNode; primary?: boolean; small?: boolean; icon?: IconName };

/** A link that does the action (it opens the page where it is done). */
export function ActionLink({ kind, children, primary, small, icon, href, className, ...rest }: Common & Omit<ComponentProps<typeof Link>, "children">) {
  return (
    <Link href={href} data-action={kind} data-block="Action" className={cls(primary, small, className)} {...rest}>
      <Drawing kind={kind} small={small} icon={icon} />
      {children}
    </Link>
  );
}

/** A link that leaves the site to do the action (a `upi://` pay link opens the parent's UPI app): a plain anchor, since
 *  Next's Link is for the site's own pages. */
export function ActionAnchor({ kind, children, primary, small, icon, className, ...rest }: Common & Omit<ComponentProps<"a">, "children">) {
  return (
    <a data-action={kind} data-block="Action" className={cls(primary, small, className)} {...rest}>
      <Drawing kind={kind} small={small} icon={icon} />
      {children}
    </a>
  );
}

/** A button that does the action here (a form's submit, a client handler). */
export function ActionButton({ kind, children, primary, small, icon, type = "submit", className, ...rest }: Common & Omit<ComponentProps<"button">, "children">) {
  return (
    <button type={type} data-action={kind} data-block="Action" className={cls(primary, small, className)} {...rest}>
      <Drawing kind={kind} small={small} icon={icon} />
      {children}
    </button>
  );
}

/** The face of a disclosure that does the action (a `<details>` whose body offers the ways to do it: Make an assessment's four ways). */
export function ActionSummary({ kind, children, primary, small, icon, ...rest }: Common & Omit<ComponentProps<"summary">, "children">) {
  return (
    <summary data-action={kind} data-block="Action" className={`${cls(primary, small)} cursor-pointer list-none`} {...rest}>
      <Drawing kind={kind} small={small} icon={icon} />
      {children}
    </summary>
  );
}

function cls(primary?: boolean, small?: boolean, more?: string) {
  return `b-act${primary ? " b-act-primary" : ""}${small ? " b-act-sm" : ""}${more ? ` ${more}` : ""}`;
}

function Drawing({ kind, small, icon }: { kind: ActionKind; small?: boolean; icon?: IconName }) {
  return (
    <span className="b-act-i" aria-hidden="true">
      <Icon name={icon ?? DRAWING[kind]} size={small ? ICON_SIZE.table - 2 : ICON_SIZE.table} />
    </span>
  );
}
