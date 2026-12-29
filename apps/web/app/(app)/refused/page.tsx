import { requireStaff } from "@/lib/auth";
import { decidersOf, KIND_WORDS, type Kind } from "@/lib/decides";
import { ROLE_WORDS } from "@/lib/queries-people";
import { deadline } from "@/lib/deadline";
import { NotYours, PAPER_NOT_YOURS, Refused } from "@/components/not-yours";
import { rightsVocabulary } from "@/lib/rights";

type Props = { searchParams: Promise<Record<string, string | undefined>> };

// Where a refused decision lands (goals/f1c-who-decides-what.yaml): whose decision it is, or that the class is not the
// signer's. Nothing was written.
export default async function RefusedPage({ searchParams }: Props) {
  await requireStaff();
  const q = await searchParams;
  // a page whose right the person holds no role for (ADR 0198, lib/rights.ts needRight): its name from the vocabulary, nothing of it shown
  if (q.right) {
    const label = (await rightsVocabulary()).find((r) => r.code === q.right)?.label ?? "That page";
    return <NotYours what={label} right />;
  }
  const kind = (q.kind && q.kind in KIND_WORDS ? q.kind : null) as Kind | null;
  const roles = kind === "asks" && q.role && q.role in ROLE_WORDS ? [q.role] : kind ? await deadline(decidersOf(kind)) : null;
  const who = [...(roles ?? []), "coordinator"].filter((r, i, all) => all.indexOf(r) === i).map((r) => ROLE_WORDS[r] ?? r);
  const what = kind ? KIND_WORDS[kind] : "That decision";
  return (
    <Refused title="Nothing was changed" purpose="A decision on the site is taken by the people the school names for it." back={{ href: "/my-day", label: "Back to My day" }}>
      {q.paper
        ? PAPER_NOT_YOURS
        : q.class
          ? `${what}: that is not one of your classes. The coordinator links you to the classes you teach.`
          : `${what} is a decision for ${who.join(" or ")}.`}
    </Refused>
  );
}
