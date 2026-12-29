// /notices/templates (ADR 0258, Nimish 18 Dec 2026: every message the system sends has a template you can see, and nothing goes unseen).
// One section per message: where it is sent from, who gets it, and its words beside what a parent sees. A founder edits; everyone with
// the right `notices` reads. The senders fill the same rows (engine/core/templates.py, lib/templates.ts), so an edit is the next send.
import { Screen } from "@/components/app-frame";
import { CueRow, Fact } from "@/components/cue";
import { NotYours } from "@/components/not-yours";
import { Card } from "@/components/cards";
import { requireStaff } from "@/lib/auth";
import { requireRight } from "@/lib/rights";
import { templates } from "@/lib/templates";
import { dateWords } from "@/lib/week";
import { isOwner } from "../../messages/data";
import { NoticesTabs } from "../notices-tabs";
import { TemplateEditor } from "./editor";

const WAY = { email: "Email", whatsapp: "WhatsApp", push: "Phone alert" } as const;

const ICON = { email: "email", whatsapp: "whatsapp", push: "alerts" } as const;

export default async function Templates() {
  const me = await requireStaff();
  if (!(await requireRight("notices"))) return <NotYours what="Message templates" right />;
  const [all, owner] = await Promise.all([templates(), me.id ? isOwner(me.id) : Promise.resolve(false)]);
  return (
    <Screen stage="" title="Message templates" purpose="" next={null}>
      <NoticesTabs />
      {all.map((t) => (
        <Card as="details" flush key={t.key} data-block="Details" className="b-details" aria-label={`${t.label} by ${WAY[t.channel]}`}>
          <summary>
          <CueRow cue={t.channel} title={t.label}>
            <Fact icon={ICON[t.channel]}>{WAY[t.channel]}</Fact>
            <Fact icon="parent">{t.to}</Fact>
            <Fact icon="send">{t.sent_from}</Fact>
            {t.changed_at ? (
              <Fact icon="correct">
                {t.changed_by}, {dateWords(t.changed_at.slice(0, 10))}
              </Fact>
            ) : null}
          </CueRow>
          </summary>
          <TemplateEditor t={t} owner={owner} />
        </Card>
      ))}
    </Screen>
  );
}
