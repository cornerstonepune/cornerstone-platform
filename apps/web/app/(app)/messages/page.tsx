// /messages (ADR 0265): the door of the Messages area. It sends the person to the first tab they hold (Parent questions, then Staff chat,
// then Notices), each tab's right as the menu reads it (lib/page-rights.ts `rightOf`); the page they land on checks its own right again.
// Every member of staff may open it (OPEN_TO_STAFF): a person who holds none of the three is told so, with the way to the Guide.
import { redirect } from "next/navigation";
import { Screen } from "@/components/app-frame";
import { EmptyState } from "@/components/empty-state";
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
  if (to) redirect(to);
  return (
    <Screen stage="Messages" title="Messages" purpose="Parent questions, staff chat and notices, for those whose role holds them." next={{ href: "/guide", label: "Open the Guide" }}>
      <EmptyState>Your role holds none of Parent questions, Staff chat or Notices. Ask the office if you should answer parents.</EmptyState>
    </Screen>
  );
}
