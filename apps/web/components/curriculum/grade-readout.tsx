import Link from "@/components/link";
import { ActionLink } from "@/components/ui/action";
import type { GradeLine } from "@/lib/curriculum-map";

// The grade row read out in plain sentences (Nimish, 19 Dec 2026: "unit signed 0/23, everything 6/118 ... what does this mean? What am I
// to do with this?"). Under the grades grid, for the grade that is open: how many objectives are ready to teach, then each gap as one
// line with how many it touches, what it means and the next step, biggest gap first. A step with no gap says nothing; numbers come from
// the same grade row the grid shows, so the sentences and the grid never disagree.

const say = (n: number) => n.toLocaleString("en-IN");
const objs = (n: number) => `${say(n)} ${n === 1 ? "objective" : "objectives"}`;

type Gap = { key: string; n: number; line: (one: boolean) => string; filter?: string; next: { href: string; words: string; kind: "make" | "sign" } };

export function GradeReadout({ g, name, subject, gapAt }: { g: GradeLine; name: string; subject: string; gapAt: (gap: string) => string }) {
  const of = g.objectives;
  const all: Gap[] = [
    { key: "unit", n: of - g.inUnit, line: (one) => (one ? "is in no unit, so it is never planned into a week." : "are in no unit, so they are never planned into a week."), next: { href: "/setup/curriculum/studio", words: "Order them into units in the Studio", kind: "make" } },
    { key: "cambridge", n: of - g.cambridge, line: (one) => `${one ? "has" : "have"} no Cambridge line, so nobody has checked ${one ? "it" : "them"} against the framework.`, filter: "cambridge", next: { href: "/setup/curriculum/sign-off", words: "Sign Cambridge links", kind: "sign" } },
    { key: "lesson", n: of - g.lesson, line: (one) => `${one ? "has" : "have"} no live lesson, so an educator has nothing to teach ${one ? "it" : "them"} from.`, filter: "lesson", next: { href: "/setup/curriculum?view=review&kind=lessons", words: "Sign lessons waiting", kind: "sign" } },
    { key: "questions", n: of - g.questions, line: (one) => `${one ? "is" : "are"} short of questions at one level or more, so a paper cannot test ${one ? "it" : "them"} fairly yet.`, filter: "questions", next: { href: "/setup/curriculum/studio", words: "Make questions in the Studio", kind: "make" } },
  ];
  const gaps = all.filter((x) => x.n > 0).sort((a, b) => b.n - a.n);
  const unsigned = g.units - g.signed;

  return (
    <div className="b-cmap-read" data-block="GradeReadout" data-grade={g.grade} aria-label={`What the ${name} numbers mean`}>
      <p className="b-cmap-read-head">
        <b>
          {name} {subject}: {say(g.whole)} of {objs(of)} ready to teach.
        </b>{" "}
        {g.whole === of ? "Every objective has its unit, Cambridge line, lesson and questions." : "Ready means in a unit, with a Cambridge line, a live lesson and enough questions. What stands in the way:"}
      </p>
      {gaps.length || unsigned ? (
        <ol className="b-cmap-read-list">
          {gaps.map((x) => (
            <li key={x.key} data-gap-line={x.key}>
              <span>
                <b>{objs(x.n)}</b> {x.line(x.n === 1)}{" "}
                {x.filter ? (
                  <Link href={gapAt(x.filter)} className="b-cmap-read-see">
                    See which
                  </Link>
                ) : null}
              </span>
              <ActionLink kind={x.next.kind} small href={x.next.href}>
                {x.next.words}
              </ActionLink>
            </li>
          ))}
          {unsigned ? (
            <li data-gap-line="signed">
              <span>
                <b>
                  {say(unsigned)} of {say(g.units)} units
                </b>{" "}
                {unsigned === 1 ? "is" : "are"} not signed: the subject&rsquo;s signer has not yet confirmed their objectives and order. This counts units, not objectives.
              </span>
              <ActionLink kind="sign" small href="/setup/curriculum/studio">
                Sign units in the Studio
              </ActionLink>
            </li>
          ) : null}
        </ol>
      ) : null}
      <p className="b-cmap-read-foot">
        Assessed ({say(g.assessed)} of {say(of)}) counts objectives a child&rsquo;s checked answer has reached. It grows by itself as papers are checked; nothing to do.
      </p>
    </div>
  );
}
