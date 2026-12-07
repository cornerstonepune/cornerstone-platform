import { BareFrame } from "@/components/app-frame";
import { requireParent } from "@/lib/parent-session";

// SO-care frame 6, /parent/pay (drawing design/wireframes/SO-care.html#p6; ticket #1136; ADR 0159 item 6, ADR 0169).
// SKELETON (seed): the builder writes it from docs/loop/handoff/1136.md's brief. Reads `parentPay(me.id)` (../data.ts);
// the form is ./claim-form.tsx, which calls `claimPayment` (./actions.ts).
export default async function ParentPayPage() {
  await requireParent();
  return (
    <BareFrame>
      <h1 className="text-[length:var(--text-title-page)] leading-tight">Pay the school</h1>
    </BareFrame>
  );
}
