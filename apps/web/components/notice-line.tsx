import type { ParentNotice } from "@/app/parent/data";
import { EmailWords } from "@/app/(app)/messages/format";
import { GradeChip } from "@/components/grade-chip";

const tile = (iso: string) => {
  const d = new Date(`${iso}T00:00:00Z`);
  return [d.toLocaleDateString("en-GB", { month: "short", timeZone: "UTC" }).replace("Sept", "Sep").toUpperCase(), String(d.getUTCDate())] as const;
};

/** One notice for a parent (ADR 0193): a date tile (an event's day; "NEWS" when it has none), the title, its words (`full`) or the first line. */
export function NoticeLine({ n, full, grade }: { n: ParentNotice; full?: boolean; grade?: (code: string) => string }) {
  const [top, bottom] = n.on_date ? tile(n.on_date) : (["NEWS", ""] as const);
  return (
    <li className="flex items-start gap-[var(--space-3)]">
      <span className="grid w-[calc(var(--space-7)+var(--space-3))] shrink-0 justify-items-center rounded-[var(--radius-control)] bg-[var(--kind-activity-bg)] py-[var(--space-1)] text-[length:var(--text-label)] leading-tight text-[var(--kind-activity)]" aria-hidden="true">
        {top}
        {bottom ? <b className="text-[length:var(--text-title-small)]">{bottom}</b> : null}
      </span>
      <span className="grid min-w-0 flex-1 gap-[var(--space-1)]">
        <strong>{n.title}</strong>
        {full ? (
          <span className="text-[var(--ink-muted)]">
            <EmailWords md={n.body} />
          </span>
        ) : (
          <span className="truncate text-[var(--ink-muted)]">{n.body.split("\n")[0].replace(/\*\*|(?<![\w*])_|_(?![\w*])/g, "")}</span>
        )}
        {n.file_name ? (
          <a href={`/parent/notices/${n.id}/file`} className="text-[var(--link)]" data-notice-file="">
            📎 {n.file_name}
          </a>
        ) : null}
        {full && n.grades && grade ? (
          <span className="flex flex-wrap gap-[var(--space-1)]">
            {n.grades.map((c) => (
              <GradeChip key={c} grade={c} label={grade(c)} />
            ))}
          </span>
        ) : null}
      </span>
    </li>
  );
}
