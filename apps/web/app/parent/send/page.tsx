import { ParentCard, ParentFrame, ParentHead } from "@/components/parent-frame";
import { Notice } from "@/components/parts";
import { sql } from "@/lib/db";
import { parentPage } from "@/lib/parent-session";
import { TellForm, type TellGroup, type TellKid } from "./tell-form";

type Props = { searchParams: Promise<Record<string, string | undefined>> };

/** The only words a refusal shows: the action sends a code in `?refused=`, never words. */
const REFUSED = {
  type: "Pick what it is about: nothing was sent.",
  child: "Say which child will be absent: nothing was sent.",
  days: "Give the first and last day of the absence: nothing was sent.",
  words: "Write a few words, record a voice note or add a photo: nothing was sent.",
  files: "The files were too big or of a kind the school cannot open (up to 4 files, 4 MB in all): nothing was sent.",
  failed: "That could not be sent: nothing was sent.",
} as const;

/** `?refused=` → its fixed sentence, or null for anything else (an own key only). The address's text itself is never shown. */
function refusal(code: string | undefined): string | null {
  return code !== undefined && Object.hasOwn(REFUSED, code) ? REFUSED[code as keyof typeof REFUSED] : null;
}

/** Old links (`?kind=absence|concern|grievance`, the WhatsApp menu and the Messages page) → the type or group they open on. */
const FROM_KIND: Record<string, { type?: string; group?: string }> = {
  absence: { type: "absence" },
  concern: { group: "Concerns" },
  grievance: { type: "grievance" },
};

/** Who answers a type, in a parent's words (ADR 0263 owner_role; none = the class). Never a time: the school promises none. */
const OWNER_WORDS: Record<string, string> = {
  founder: "the founders",
  owner: "the founders",
  ops: "the school office",
  coordinator: "the coordinator",
  head: "the head of school",
};

// SO-parent-request, /parent/send (ADR 0273, replacing ADR 0145's three kinds): "Tell the school" in two taps. The parent picks a group,
// then one of the school's ticket types in it (`ticket_type`, ADR 0263: the same types the WhatsApp sorter uses, seeded from 5,446 old
// parent notes), so the ticket is typed, levelled and routed by the parent's own pick. Then which child (name chips; one child is picked
// already; "All my children" when there are more), the days for an absence, and the words, a voice note or photos and files.
// A signed-in parent only; the office's "See as parent" view shows the form disabled (ParentFrame) and says so here.
export default async function ParentSendPage({ searchParams }: Props) {
  const q = await searchParams;
  const me = await parentPage();
  const [children, types] = await Promise.all([
    sql<{ child_id: string; first_name: string; last_name: string }[]>`select child_id, first_name, last_name from pii.parent_children(${me.id})`,
    sql<{ code: string; group_label: string; label: string; owner_role: string | null }[]>`select code, group_label, label, owner_role from pii.parent_ticket_types(${me.id})`,
  ]);
  const groups: TellGroup[] = [];
  for (const t of types) {
    let g = groups.find((x) => x.label === t.group_label);
    if (!g) groups.push((g = { label: t.group_label, types: [] }));
    g.types.push({ code: t.code, label: t.label, who: t.owner_role ? (OWNER_WORDS[t.owner_role] ?? "the school") : "your child's class educator" });
  }
  const kids: TellKid[] = children.map((c) => ({ id: c.child_id, name: c.first_name }));
  const start = FROM_KIND[q.kind ?? ""] ?? (types.some((t) => t.code === q.type) ? { type: q.type } : {});
  const refused = refusal(q.refused);

  return (
    <ParentFrame me={me} trail={[["Messages", "/parent/messages"], ["Tell the school"]]}>
      <ParentHead title="Tell the school" line="Pick what it is about, and it goes straight to the person who handles it. Type, or send a voice note or a photo." />
      {refused ? (
        <Notice tone="terracotta" alert>
          {refused}
        </Notice>
      ) : null}
      <ParentCard title="Your message" className="max-w-180">
        <TellForm groups={groups} kids={kids} startType={start.type ?? null} startGroup={start.group ?? null} viewer={!!me.viewer} />
      </ParentCard>
    </ParentFrame>
  );
}
