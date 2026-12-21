import { StatusChip } from "@/components/status-chip";
import { ActionAnchor } from "@/components/ui/action";
import type { FormStatus } from "@/lib/joining-form";
import type { FamilyLine } from "./data";

/** The Families "Joining form" cell (ADR 0234): per child, signed, how far, or not asked yet; Send/Remind opens the parent's
 *  WhatsApp with the sign-in link through `joining/<child>`. */
export function JoiningCell({ f, joining, here, dayMon }: { f: FamilyLine; joining: Map<string, FormStatus>; here: string; dayMon: (iso: string) => string }) {
  return (
    <div className="fam-lines fam-join">
      {f.kids.map((k, i) => {
        const j = joining.get(k.id);
        return (
          <div key={i} className="fam-ln flex items-center gap-[var(--space-1)]">
            {j?.signed_at ? (
              <StatusChip state="approved" words={`signed ${dayMon(j.signed_at.slice(0, 10))}`} compact />
            ) : j ? (
              <>
                {/* Nimish 21 Dec: "0/5" and a bare arrow said nothing; the chip says filled, the button says Resend */}
                <StatusChip state="waiting" words={`${j.parts_done} of ${j.parts_needed} filled`} compact />
                <ActionAnchor kind="send" small href={`${here}/joining/${k.id}`} target="_blank" rel="noopener" aria-label={j.whatsapp_at ? "Resend the Onboarding Form" : "Send the Onboarding Form"} title={j.whatsapp_at ? `Last sent ${dayMon(j.whatsapp_at.slice(0, 10))}; ${j.parts_done} of ${j.parts_needed} parts filled` : undefined}>{j.whatsapp_at ? "Resend" : "Send"}</ActionAnchor>
              </>
            ) : k.dayOnly ? (
              <span className="fam-faint">—</span>
            ) : (
              <ActionAnchor kind="send" small href={`${here}/joining/${k.id}`} target="_blank" rel="noopener" aria-label="Send the Onboarding Form">Send</ActionAnchor>
            )}
          </div>
        );
      })}
    </div>
  );
}
