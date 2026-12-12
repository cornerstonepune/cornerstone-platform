import { BulkSteps } from "@/components/bulk-steps";
import { Crumbs } from "@/components/crumbs";
import { EmptyState } from "@/components/empty-state";
import { NotForYou } from "@/components/not-for-you";
import { SectionTabs } from "@/components/section-tabs";
import { requireStaff } from "@/lib/auth";
import { SPECS } from "@/lib/bulk-kinds";
import { mayBulk, type CheckState, type SaveState } from "@/lib/bulk-send";

type Act<S> = (prev: S, form: FormData) => Promise<S>;
type Kind = "objectives" | "activities";
const HERE = "/setup/curriculum/upload";
const TABS = [
  { href: HERE, label: "Objectives" },
  { href: `${HERE}/activities`, label: "Activities" },
] as const;

/** Whether this person may upload (the engine's rule: a coordinator), asked before a file is chosen; null when the engine does not answer. */
export async function mayUpload(kind: Kind) {
  const me = await requireStaff();
  return mayBulk(kind, me.email);
}

export const notForYou = (kind: Kind) => <NotForYou stage={SPECS[kind].stage} title="Uploading curriculum" who="coordinators" back={{ href: SPECS[kind].back.href, label: "Back to Curriculum" }} />;

export const trail = (kind: Kind) => <Crumbs parts={[SPECS[kind].back]} here={SPECS[kind].title} />;

// The body of both curriculum uploads (SO-bulk-upload, ADR 0220): two tabs, Objectives and Activities, then the template and the file. Each page
// draws its own Screen and has checked the Curriculum right; the engine refuses anyone but a coordinator again at every step.
export function UploadBody({ kind, may, here, check, save }: { kind: Kind; may: boolean | null; here: string; check: Act<CheckState>; save: Act<SaveState> }) {
  return (
    <>
      <div className="mb-[var(--space-3)]">
        <SectionTabs part="curriculum-upload" label="What to upload" tabs={TABS} />
      </div>
      {may === null ? <EmptyState>The engine did not answer. Try again in a minute.</EmptyState> : <BulkSteps spec={SPECS[kind]} here={here} check={check} save={save} />}
    </>
  );
}
