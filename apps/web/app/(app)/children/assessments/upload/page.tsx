import { redirect } from "next/navigation";
import Link from "@/components/link";
import { Screen } from "@/components/app-frame";
import { requireStaff } from "@/lib/auth";
import { choices } from "@/lib/choices";
import { decidable } from "@/lib/decides";
import { deadline } from "@/lib/deadline";
import { grades } from "@/lib/queries";
import { chosenNames } from "@/lib/queries-assessment-extras";
import { assessmentList } from "@/lib/queries-papers";
import { topicNamesOf } from "@/lib/queries-by-topic";
import { uploadWeek } from "@/lib/queries-upload";
import { subjectLooks } from "@/lib/subject-looks";
import { assessmentKey } from "../assessment-key";
import { namedRows } from "../named";
import { NeedsYou } from "./needs-you";
import { ReadSaid } from "./read-box";
import { UploadScans } from "./upload-scans";
import { WhereItWent } from "./where-it-went";
import { needRight } from "@/lib/rights";

const HERE = "/children/assessments/upload";
// what the engine said about a page, in a teacher's words
const plain = (why?: string) =>
  !why ? "That did not work. Try again." : /not a code the school printed/.test(why) ? `${why.replace(/: check the letters, or pick the child$/, "")}. Check the letters, or choose the child instead.` : why;
type Props = { searchParams: Promise<Record<string, string | undefined>> };

// Upload papers (ADR 0184, drawing SO-upload-papers): one drop zone for any number of files of any assessments, the pages that need a
// person, and where each page went. Each page finds its assessment and child by the code printed on it; nobody opens an assessment first.
export default async function UploadPapersPage({ searchParams }: Props) {
  await needRight("assessments");
  const me = await requireStaff();
  if (!(await decidable(me))("papers")) redirect("/refused?kind=papers");
  const q = await searchParams;
  const [{ rows: all }, g, topicNames, { subjects }, looks] = await deadline(
    Promise.all([assessmentList({}, me, { limit: 300, offset: 0 }), grades(), topicNamesOf(), choices(), subjectLooks()]),
  );
  const chosen = await deadline(chosenNames(all.map(assessmentKey)));
  const names = new Map(topicNames.map((t) => [t.code, t.name]));
  const named = namedRows(all, { g, topicName: (c) => names.get(c) ?? c, chosen, files: new Map() });
  const u = await deadline(uploadWeek(me, named.map((a) => ({ key: assessmentKey(a), name: a.name, subject: a.subject, qrs: a.qrs ?? [], all: a.allQrs ?? [] }))));
  const need = u.waiting.length;
  const went = q.show === "went" || (q.show !== "needs" && need === 0);
  const page = Math.max(1, Math.trunc(Number(q.page)) || 1);
  const at = (changes: Record<string, string | undefined>) => {
    const s = new URLSearchParams(Object.entries({ show: q.show, place: q.place, page: q.page, ...changes }).filter((e): e is [string, string] => !!e[1])).toString();
    return `${HERE}${s ? `?${s}` : ""}`;
  };

  return (
    <Screen
      stage="Assessments · papers"
      title="Upload papers"
      purpose="Put in scanned answer sheets of any class. Each page finds its child by its printed code; if it can't, you name the child below."
      // the files read lately live with uploading (ADR 0249: Assessments' own head keeps only Make and Upload)
      details={{ href: "/children/assessments?view=reading", label: "Files read lately" }}
      action={
        <Link href="/children/assessments" className="btn secondary">
          ← Back to assessments
        </Link>
      }
    >
      <p>
        {u.files === 0
          ? "No papers put in this week yet."
          : `This week: ${u.files} ${u.files === 1 ? "file" : "files"}, ${u.pages} pages. ${u.placedPages} found their child${need ? `, ${need} ${need === 1 ? "needs" : "need"} you to name the child` : ""}${u.unreadPages ? `, ${u.unreadPages} left unread (each says why below)` : ""}.`}
        {u.toCheck ? (
          <>
            {" "}
            <Link href="/children/assessments">{u.toCheck} answers wait for you to check</Link>.
          </>
        ) : null}
      </p>
      <section id="read-scan" aria-label="Put in papers" className="min-w-0">
        {q.place && q.read === "refused" ? null : <ReadSaid read={q.read} why={q.why} pages={q.pages} />}
        <UploadScans reading={u.reading} hint="Any assessments, classes and weeks together: PDFs, or photos (JPG, PNG, HEIC), one page per photo. Each page finds its child by the code printed on it." />
      </section>
      {/* one list a view (P6): the pages that need you, or where every page went; it opens on the first while any page waits */}
      <div role="group" aria-label="Show" data-segments="show" className="b-seg w-fit max-w-full min-w-0 overflow-x-auto">
        <Link href={at({ show: "needs", place: undefined, page: undefined })} aria-current={went ? undefined : "true"} data-seg="needs">
          Pages to name <b>{need}</b>
        </Link>
        <Link href={at({ show: "went", place: undefined, page: undefined })} aria-current={went ? "true" : undefined} data-seg="went">
          Pages filed <b>{u.placedPages + u.unreadPages}</b>
        </Link>
      </div>
      {went ? (
        <WhereItWent rows={u.rows} looks={looks} subjects={new Map(subjects.map((s) => [s.code, s.label]))} page={page} href={(p) => at({ page: p > 1 ? String(p) : undefined })} />
      ) : (
        <NeedsYou waiting={u.waiting} offers={u.offers} from={HERE} place={q.place} why={q.read === "refused" ? plain(q.why) : undefined} page={page} at={(place, p) => at({ place, page: p && p > 1 ? String(p) : undefined })} />
      )}
    </Screen>
  );
}
