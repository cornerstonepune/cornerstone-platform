import type { ParentNotice } from "@/app/parent/data";
import { EmailWords } from "@/app/(app)/messages/format";
import { CueTile, DayTile } from "@/components/cue";
import { GradeChip } from "@/components/grade-chip";
import { Icon } from "@/lib/icons";

/** One notice for a parent (ADR 0193): the day as a calendar leaf (the notice tile when it has none), the title, its words (`full`) or the first line. */
export function NoticeLine({ n, full, grade }: { n: ParentNotice; full?: boolean; grade?: (code: string) => string }) {
  return (
    <li className="flex items-start gap-[var(--space-3)]">
      {n.on_date ? <DayTile date={n.on_date} /> : <span className="grid w-[var(--tap)] shrink-0 justify-items-center"><CueTile cue="board" quiet /></span>}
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
          <a href={`/parent/notices/${n.id}/file`} className="inline-flex min-h-[var(--tap)] items-center gap-[var(--space-1)] text-[var(--link)]" data-notice-file="">
            <Icon name="form" size={16} />
            {n.file_name}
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
