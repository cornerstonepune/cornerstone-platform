import Link from "@/components/link";
import { Card } from "@/components/cards";
import { ActionLink } from "@/components/ui/action";
import { ICON_SIZE, Icon } from "@/lib/icons";
import type { KCard, Lane } from "./kanban-board";
import { STATES, StatusChip, type Tone } from "./status-chip";

// Work in stages as one real grid (ADR 0213, P3): the lanes a board drew side by side are groups of rows in one table, each under a row
// that names the stage, its icon and how many it holds. A row is one piece of work: what (a link that opens it on the right), where, how
// many, and its one next step as a typed action. A stage with nothing in it is left out while another holds something
// (ADR 0279); with nothing anywhere each says so in its own row. Same `Lane`/`KCard` data as the
// board, so a page changes one import; the hooks a page's tests read stay (`[data-lane]` round the rows, `[data-kcard]` on the link).
const LOOK: Record<Tone, string> = { ok: "ok", wait: "wait", act: "late", quiet: "quiet" };

// `cap` keeps a long stage to its first rows with a "Show all" row (`more` is that stage's address), so the page stays short (P6);
// `wide` lets the grid take the page's width, so a title never wraps beside empty room (P3).
export function LaneTable({ label, lanes, where = "Class", many = "How many", quietChips, cap, more, wide }: { label: string; lanes: readonly Lane[]; where?: string; many?: string; quietChips?: boolean; cap?: number; more?: (lane: string) => string; wide?: boolean }) {
  return (
    <div data-block="LaneTable" className={wide ? undefined : "dt-fit"} style={wide ? undefined : ({ "--table-fit": "calc(55rem + 2px)" } as React.CSSProperties)}>
      <Card flush>
        <div className="data-table" tabIndex={0}>
          <table className="grid list steady b-lanes" aria-label={label}>
            <colgroup>
              <col />
              <col className="b-lane-where" />
              <col className="b-lane-many" />
              <col className="b-lane-next" />
            </colgroup>
            <thead>
              <tr>
                <th scope="col" className="a-left">What</th>
                <th scope="col" className="a-left">{where}</th>
                <th scope="col" className="a-right num">{many}</th>
                <th scope="col" className="a-left">Next</th>
              </tr>
            </thead>
            {(lanes.some((l) => l.cards.length) ? lanes.filter((l) => l.cards.length) : lanes).map((l) => {
              const s = STATES[l.state];
              return [
                <tbody key={`${l.key}-h`} data-lane-head={l.key}>
                  <tr className="under b-lane-row" data-state={LOOK[s.tone]}>
                    <th scope="rowgroup" colSpan={4}>
                      <h3>
                        <Icon name={s.icon} size={ICON_SIZE.table} />
                        {l.label}
                        <span className="b-count b-num">{l.count}</span>
                      </h3>
                    </th>
                  </tr>
                </tbody>,
                <tbody key={l.key} data-lane={l.key} aria-label={l.label}>
                  {l.cards.length ? (
                    l.cards.slice(0, cap ?? l.cards.length).map((c) => <Row key={c.key} c={c} quiet={!!quietChips && c.state === l.state && !c.note && !c.words} />)
                  ) : (
                    <tr className="under">
                      <td colSpan={4} className="b-lane-empty">
                        {l.empty}
                      </td>
                    </tr>
                  )}
                  {cap !== undefined && more && l.cards.length > cap ? (
                    <tr className="under" data-lane-more={l.key}>
                      <td colSpan={4} className="b-lane-empty">
                        <Link href={more(l.key)}>Show all {l.cards.length}</Link>
                      </td>
                    </tr>
                  ) : null}
                </tbody>,
              ];
            })}
          </table>
        </div>
      </Card>
    </div>
  );
}

function Row({ c, quiet }: { c: KCard; quiet: boolean }) {
  return (
    <tr className="b-kitem" data-selected={c.selected ? "" : undefined}>
      <td data-label="What" className="a-left">
        <Link
          href={c.href}
          scroll={c.openKey ? false : undefined}
          className="b-krow"
          data-kcard=""
          data-kind={c.kind}
          data-open-key={c.openKey}
          aria-current={c.selected ? "true" : undefined}
          aria-controls={c.selected ? "detail-panel" : undefined}
          {...c.attrs}
        >
          {c.title}
        </Link>
        {quiet ? null : (
          <>
            {" "}
            <StatusChip state={c.state} note={c.note} words={c.words} compact round />
          </>
        )}
      </td>
      <td data-label="Where" className="a-left">{c.sub}</td>
      <td data-label="How many" className="a-right num">
        <span className="b-progress">{c.progress ?? ""}</span>
      </td>
      <td data-label="" className="act a-left">
        {c.action ? (
          c.action.kind ? (
            <ActionLink kind={c.action.kind} small href={c.action.href} className="b-kact" {...c.action.attrs}>
              {c.action.label}
            </ActionLink>
          ) : (
            <Link href={c.action.href} className="btn secondary b-kact" {...c.action.attrs}>
              {c.action.label}
            </Link>
          )
        ) : null}
      </td>
    </tr>
  );
}
