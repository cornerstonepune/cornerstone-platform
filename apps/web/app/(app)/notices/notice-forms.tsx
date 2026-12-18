"use client";

// Withdraw on a notice's row (ADR 0193), behind a confirm in the kit Dialog (ADR 0187) that says it leaves the families' Home page.
// Publishing is the writer's (composer.tsx).
import { useState } from "react";
import { Dialog } from "@/components/dialog";
import { Button } from "@/components/ui/button";
import { withdrawNotice } from "./actions";

export function WithdrawButton({ id, title }: { id: string; title: string }) {
  const [asking, setAsking] = useState(false);
  return (
    <>
      <Button type="button" variant="outline" onClick={() => setAsking(true)}>
        Withdraw
      </Button>
      <Dialog open={asking} onClose={() => setAsking(false)} title="Withdraw this notice?">
        <form action={withdrawNotice} className="grid gap-[var(--space-3)]">
          <input type="hidden" name="id" value={id} />
          <p>{title} will leave every family&apos;s Home page. It stays in this list.</p>
          <div className="flex flex-wrap gap-[var(--space-2)]">
            <Button type="submit">Yes, withdraw</Button>
            <Button type="button" variant="outline" onClick={() => setAsking(false)}>
              Not yet
            </Button>
          </div>
        </form>
      </Dialog>
    </>
  );
}
