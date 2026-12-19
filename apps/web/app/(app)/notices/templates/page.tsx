// /notices/templates (ADR 0258, Nimish 18 Dec 2026: every message the system sends has a template you can see, and nothing goes unseen).
// One section per message: where it is sent from, who gets it, and its words beside what a parent sees. A founder edits; everyone with
// the right `notices` reads. The senders fill the same rows (engine/core/templates.py, lib/templates.ts), so an edit is the next send.
import { Screen } from "@/components/app-frame";
import { NotYours } from "@/components/not-yours";
import { Section } from "@/components/section";
import { requireStaff } from "@/lib/auth";
import { requireRight } from "@/lib/rights";
import { templates } from "@/lib/templates";
import { dateWords } from "@/lib/week";
import { isOwner } from "../../messages/data";
import { NoticesTabs } from "../notices-tabs";
import { TemplateEditor } from "./editor";

const WAY = { email: "Email", whatsapp: "WhatsApp" } as const;

export default async function Templates() {
  const me = await requireStaff();
  if (!(await requireRight("notices"))) return <NotYours what="Message templates" right />;
  const [all, owner] = await Promise.all([templates(), me.id ? isOwner(me.id) : Promise.resolve(false)]);
  return (
    <Screen stage="Parents" title="Message templates" purpose="The words of every message the system sends to families and staff. Change them here; the next message uses them." next={null}>
      <NoticesTabs />
      {all.map((t) => (
        <Section
          key={t.key}
          title={`${t.label} · ${WAY[t.channel]}`}
          label={`${t.label} by ${WAY[t.channel]}`}
          why={`To ${t.to.toLowerCase()}. Sent from ${t.sent_from}.${t.changed_at ? ` Changed by ${t.changed_by} on ${dateWords(t.changed_at.slice(0, 10))}.` : ""}`}
        >
          <TemplateEditor t={t} owner={owner} />
        </Section>
      ))}
    </Screen>
  );
}
