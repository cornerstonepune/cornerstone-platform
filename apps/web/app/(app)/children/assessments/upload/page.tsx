import { redirect } from "next/navigation";
import Link from "@/components/link";
import { Screen } from "@/components/app-frame";
import { StatTiles } from "@/components/stat-tile";
import { StatusChip } from "@/components/status-chip";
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

const HERE = "/children/assessments/upload";
type Props = { searchParams: Promise<Record<string, string | undefined>> };

// Upload papers (ADR 0184, drawing SO-upload-papers): one drop zone for any number of files of any assessments, the pages that need a
// person, and where each page went. Each page finds its assessment and child by the code printed on it; nobody opens an assessment first.
export default async function UploadPapersPage({ searchParams }: Props) {
  const me = await requireStaff();
  if (!(await decidable(me))("papers")) redirect("/refused?kind=papers");
  const q = await searchParams;
  const [{ rows: all }, g, topicNames, { subjects }, looks] = await deadline(
    Promise.all([assessmentList({}, me, { limit: 300, offset: 0 }), grades(), topicNamesOf(), choices(), subjectLooks()]),
  );
  const chosen = await deadline(chosenNames(all.map(assessmentKey)));
  const names = new Map(topicNames.map((t) => [t.code, t.name]));
  const named = namedRows(all, { g, topicName: (c) => names.get(c) ?? c, chosen, files: new Map() });
  const u = await deadline(uploadWeek(me, named.map((a) => ({ key: assessmentKey(a), name: a.name, subject: a.subject, qrs: a.qrs ?? [] }))));
  const need = u.waiting.length;

  return (
    <Screen
      stage="Assessments · papers"
      title="Upload papers"
      purpose="Put in the scans of any assessments at once. Each page finds its child by its code."
      action={
        <Link href="/children/assessments" className="btn secondary">
          Assessments
        </Link>
      }
    >
      <p className="flex flex-wrap items-center gap-[var(--space-2)]">
        {need ? <StatusChip state="waiting" words={`${need} ${need === 1 ? "page needs" : "pages need"} you`} /> : null}
        <strong>
          {u.placedPages} of {u.pages} pages this week are on their child&rsquo;s paper
        </strong>
      </p>
      <StatTiles
        label="This week"
        stats={[
          { id: "files", line: "Files this week", n: u.files, icon: "upload", tone: "quiet" },
          { id: "placed", line: "Pages placed", n: u.placedPages, icon: "done", tone: "ok" },
          { id: "need", line: "Need you", n: need, icon: "to-confirm", tone: need ? "wait" : "quiet" },
          { id: "check", line: "Answers to check", n: u.toCheck, icon: "late", tone: u.toCheck ? "wait" : "quiet" },
        ]}
      />
      <section id="read-scan" aria-label="Put in papers" className="min-w-0">
        <ReadSaid read={q.read} why={q.why} pages={q.pages} />
        <UploadScans reading={u.reading} hint="Any assessments, classes and weeks together: PDFs, or photos (JPG, PNG, HEIC), one page per photo. Each page finds its child by the code printed on it." />
      </section>
      <NeedsYou waiting={u.waiting} offers={u.offers} from={HERE} />
      <WhereItWent rows={u.rows} looks={looks} subjects={new Map(subjects.map((s) => [s.code, s.label]))} href={HERE} />
    </Screen>
  );
}
