import type { ReactNode } from "react";
import { MessagesTabs } from "@/components/frame/messages-tabs";

// One of Messages' tabs (ADR 0265): Parents, Staff and Notices share one row, as Fees' pages do. Each page checks who is asking on its own.
export default function MessagesLayout({ children }: { children: ReactNode }) {
  return (
    <>
      <MessagesTabs />
      {children}
    </>
  );
}
