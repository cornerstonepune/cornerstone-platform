// /messages (ADR 0265): the door of the Messages area. It shows nothing itself: it sends the person to the first tab they hold (Parent
// questions, then Staff chat, then Notices), each tab's right as the menu reads it (lib/page-rights.ts `rightOf`), and to the Guide when they
// hold none. Every member of staff may open it (OPEN_TO_STAFF); the page they land on checks its own right again.
import { redirect } from "next/navigation";
import { requireStaff } from "@/lib/auth";
import { rightOf } from "@/lib/page-rights";
import { myRights } from "@/lib/rights";

const ORDER = ["/children/parents", "/work/chat", "/notices"] as const;

export default async function MessagesDoor() {
  await requireStaff();
  const rights = await myRights();
  const to = ORDER.find((href) => {
    const right = rightOf(href);
    return right === null || (right != null && rights.includes(right));
  });
  redirect(to ?? "/guide");
}
