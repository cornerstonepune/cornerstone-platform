"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { startDirect } from "@/app/(app)/work/chat/actions";
import { ActionButton } from "@/components/ui/action";

/** Message: the direct chat with this person, opened (made on first use). */
export function MessageThem({ staffId }: { staffId: string }) {
  const router = useRouter();
  const [busy, go] = useTransition();
  const [no, setNo] = useState<string | null>(null);
  return (
    <>
      <ActionButton
        kind="send"
        type="button"
        disabled={busy}
        onClick={() =>
          go(async () => {
            const r = await startDirect(staffId);
            if (r.ok && r.thread) router.push(`/work/chat?t=${r.thread}`);
            else setNo(r.said);
          })
        }
        data-message-them
      >
        {busy ? "Opening…" : "Message"}
      </ActionButton>
      {no ? <p role="alert" className="b-caption m-0 w-full">{no}</p> : null}
    </>
  );
}
