import { notFound } from "next/navigation";
import { TaughtAs } from "@/components/taught-as";
import Link from "@/components/link";
import { Screen } from "@/components/app-frame";
import { ChildTabs } from "../tabs";
import { childBar, childName } from "../child-bar";
import { DataTable } from "@/components/data-table";
import { EntityLink } from "@/components/entity-link";
import { FilterBar } from "@/components/filter-bar";
import { NotYours } from "@/components/not-yours";
import { StatTiles } from "@/components/stat-tile";
import { StatusChip } from "@/components/status-chip";
import { requireStaff } from "@/lib/auth";
import { deadline } from "@/lib/deadline";
import { childHeader, misconceptionNames } from "@/lib/queries";
import {
  childMap,
  mapSubjectLabel,
  objectiveOverTime,
  unlinkedAnswers,
  type MapObjective,
  type ObjectiveDay,
} from "@/lib/queries-child-map";
import { reachOf } from "@/lib/reach";
import { levels } from "@/lib/levels";
import { needRight } from "@/lib/rights";
import { childSection, isMine } from "@/lib/scope";
import { colourState } from "@/lib/state-scale";
import { childStates, type States } from "@/lib/states";
import type { Column } from "@/lib/ux-rules";
import { ObjectiveDialog } from "./objective-dialog";

// A child's map (ADR 0197 item 4, drawing SO-child-map): every objective of the grade's maths in teaching order, each with
// what the child's answers say on it, and one objective over time in a dialog. Only answers whose question kind has a live
// link to an objective colour it; the rest are counted once, under the map, and nowhere else.

type Props = {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | undefined>>;
};

type Row = MapObjective & {
  at: MapObjective["levels"][number] | undefined;
  answers: number;
  repeating: string | null;
};
// a row by its state's colour (ADR 0212: "got it, confirm next paper" is green, as secure is), never by a state's name
type Kind = "green" | "working" | "few" | "unseen";

function rowOf(o: MapObjective, level: string | undefined): Row {
  const ls = level ? o.levels.filter((l) => l.difficulty === level) : o.levels;
  const at = ls[ls.length - 1]; // the highest level answered: where the child is working now
  return {
    ...o,
    at,
    answers: ls.reduce((n, l) => n + l.n_answers, 0),
    repeating: ls.find((l) => l.repeating)?.repeating ?? null,
  };
}

function kindOf(r: Row, states: States): Kind {
  if (!r.at) return "unseen";
  const s = states.of(r.at.state);
  return !s.enough ? "few" : s.colour === "green" ? "green" : "working";
}

export default async function ChildMapPage({ params, searchParams }: Props) {
  await needRight("children");
  const me = await requireStaff();
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  if (!isMine(await reachOf(me), await deadline(childSection(id))))
    return <NotYours what="This child's class" />;
  const q = await searchParams;
  const [{ order: LEVELS }, subjectLabel] = await Promise.all([levels(), mapSubjectLabel()]);
  const level = LEVELS.includes(q.level ?? "") ? q.level : undefined;
  const child = await deadline(childHeader(id, me.email));
  if (!child) notFound();
  const [map, unlinked, states, names, days] = await deadline(
    Promise.all([
      childMap(id, child.band),
      unlinkedAnswers(id),
      childStates(),
      misconceptionNames(id),
      q.lo
        ? objectiveOverTime(id, q.lo)
        : Promise.resolve([] as ObjectiveDay[]),
    ]),
  );
  const name = child.first_name;
  const here = `/growth/${id}/map${level ? `?level=${level}` : ""}`;
  const open = (code: string) =>
    `/growth/${id}/map?${new URLSearchParams({ ...(level ? { level } : {}), lo: code })}`;
  const rows = map.map((o) => rowOf(o, level));
  const count = (k: Kind) => rows.filter((r) => kindOf(r, states) === k).length;
  const units = [...new Set(rows.map((r) => r.unit))];
  const total = rows.reduce((n, r) => n + r.answers, 0);
  const chosen = q.lo ? rows.find((r) => r.code === q.lo) : undefined;

  const chip = (r: Row) =>
    r.at ? (
      <StatusChip
        state={colourState(states.of(r.at.state).colour)}
        words={states.of(r.at.state).words}
        compact
      />
    ) : (
      <StatusChip state="notSeenYet" words="not seen yet" compact />
    );
  const columns: Column<Row>[] = [
    {
      key: "objective",
      label: "Objective",
      keep: true,
      value: (r) => r.title,
      cell: (r) => (
        <TaughtAs title={r.title} taught={r.taught_as}>
          {r.answers ? (
            <Link href={open(r.code)} scroll={false}>
              {r.title}
            </Link>
          ) : null}
        </TaughtAs>
      ),
    },
    {
      key: "state",
      label: "State",
      status: true,
      keep: true,
      width: "11rem",
      value: (r) => r.at?.state ?? "unseen",
      cell: chip,
    },
    {
      key: "level",
      label: "Level",
      width: "7rem",
      value: (r) => r.at?.difficulty ?? null,
    },
    {
      key: "answers",
      label: "Answers",
      num: true,
      keep: true,
      width: "6rem",
      value: (r) => r.answers,
    },
    {
      key: "mistake",
      label: "Repeating mistake",
      value: (r) => (r.repeating ? (names[r.repeating] ?? r.repeating) : null),
    },
  ];
  const dayColumns: Column<ObjectiveDay>[] = [
    { key: "day", label: "Date", width: "7rem", value: (d) => d.day },
    { key: "paper", label: "Paper", value: (d) => d.paper },
    { key: "level", label: "Level", width: "7rem", value: (d) => d.difficulty },
    {
      key: "right",
      label: "Right",
      num: true,
      width: "6rem",
      value: (d) => `${d.right} of ${d.n}`,
    },
    {
      key: "mistakes",
      label: "Mistake named",
      value: (d) => d.mistakes.map((m) => names[m] ?? m).join(", ") || null,
    },
  ];

  const bar = await childBar(child, me, true);
  return (
    <Screen
      stage={`Children · ${child.section}`}
      title={`${childName(child)} · ${subjectLabel ? `${subjectLabel} map` : "Map"}`}
      heading={
        <EntityLink kind="child" id={id}>
          {childName(child)}
        </EntityLink>
      }
      purpose="Every answer under the objective it tests, in teaching order."
      action={<>{bar.note}{bar.links}</>}
      next={null}
    >
      <ChildTabs id={id} current="map" />
      {bar.banner}
      <div className="grid gap-5">
        <StatTiles
          label={`${name}'s maths objectives`}
          stats={[
            {
              n: count("green"),
              line: `of ${rows.length} ${states.colours.green.count_words}`,
              tone: "ok",
              id: "green",
            },
            {
              n: count("working"),
              line: states.colours.amber.count_words,
              tone: "wait",
              id: "working",
            },
            {
              n: rows.filter((r) => r.repeating).length,
              line: "repeating a mistake",
              tone: "act",
              id: "repeating",
            },
            {
              n: count("unseen"),
              line: "not seen yet",
              tone: "quiet",
              id: "unseen",
            },
            { n: total, line: "answers", id: "answers" },
          ]}
        />
        <FilterBar
          action={`/growth/${id}/map`}
          filters={[]}
          segments={{
            name: "level",
            label: "Level",
            all: { value: "", label: "All levels" },
            options: LEVELS.map((l) => ({ value: l, label: l })),
            value: level,
          }}
        />
        {rows.length ? (
          // one table, a fold a unit in teaching order: the units the child has answers in open, the rest closed
          <DataTable
            label={`${name}'s maths objectives`}
            columns={columns}
            rows={rows}
            rowKey={(r) => r.code}
            extras={{ attrs: (r) => ({ "data-lo": r.code }) }}
            limit={rows.length}
            more={{ page: 1, href: () => here }}
            dense
            folds={units.map((u, i) => {
              const mine = rows.filter((r) => r.unit === u);
              const secure = mine.filter(
                (r) => kindOf(r, states) === "green",
              ).length;
              return {
                key: u,
                open: mine.some((r) => r.at),
                rows: mine,
                head: (
                  <span data-unit={u}>
                    {i + 1} · {u}{" "}
                    <span className="b-muted">
                      {mine.some((r) => r.at)
                        ? `${secure} of ${mine.length} ${states.colours.green.count_words}`
                        : `${mine.length} objectives, not seen yet`}
                    </span>
                  </span>
                ),
              };
            })}
          />
        ) : null}
        {!rows.length ? (
          <p className="text-body">
            No maths objectives are set for {child.band} yet.
          </p>
        ) : null}
        <p data-testid="unlinked" className="text-label">
          {unlinked.n ? (
            <>
              {unlinked.n} of{" "}
              <EntityLink kind="child" id={id} inside>
                {name}
              </EntityLink>
              &apos;s answers (from {unlinked.papers} paper
              {unlinked.papers === 1 ? "" : "s"}) are on questions not yet
              linked to an objective: they count nowhere on this map until
              their links are signed.
            </>
          ) : (
            <>
              Every one of{" "}
              <EntityLink kind="child" id={id} inside>
                {name}
              </EntityLink>
              &apos;s answers is on a question linked to an objective.
            </>
          )}
        </p>
      </div>
      {q.lo ? (
        <ObjectiveDialog
          back={here}
          title={chosen ? chosen.title : "Objective"}
        >
          {chosen ? (
            <div className="grid gap-3">
              <p className="text-body">
                {chip(chosen)} · {chosen.answers} answer
                {chosen.answers === 1 ? "" : "s"} · {chosen.unit}
              </p>
              <DataTable
                label={`${name}'s answers on ${chosen.title}`}
                columns={dayColumns}
                rows={days}
                rowKey={(d) => `${d.day}|${d.paper}|${d.difficulty}`}
                limit={Math.max(1, days.length)}
                more={{ page: 1, href: () => here }}
                dense
              />
            </div>
          ) : (
            <p className="text-body">
              This objective is not one of {name}&apos;s grade&apos;s.
            </p>
          )}
        </ObjectiveDialog>
      ) : null}
    </Screen>
  );
}
