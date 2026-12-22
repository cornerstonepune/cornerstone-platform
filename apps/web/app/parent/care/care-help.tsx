import Link from "@/components/link";

/** The way to say something is wrong, at the foot of the daycare and clubs pages (ADR 0284): the "Ask the school" form with "Daycare and
 *  clubs" already picked, so the ticket goes to the office. The words are the ones the WhatsApp message (config `care.invite`) names. */
export function CareHelp() {
  return (
    <p className="mt-[var(--space-4)] flex flex-wrap items-center gap-x-[var(--space-2)] text-[var(--ink-muted)]">
      Something not right?
      <Link href="/parent/send?type=daycare" className="inline-flex min-h-[var(--tap)] items-center underline">
        Report a problem
      </Link>
    </p>
  );
}
