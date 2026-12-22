import type { ReactNode } from "react";
import { Tip } from "@/components/tip";

// A section of a page (ADR 0213, P5 + P6): a heading, how many it holds, what it is for behind its ⓘ (ADR 0279; a
// `why` that says a figure of its own comes as a node and is seen), and a link at the right; then its
// content on the page's white, in no box. A section is how a rich page stays clear without a card around every part (the samples'
// `.sec`, design/wireframes/SO-ux-kit.html). `label` names it as a region for a screen reader (and a test); `id` makes it a link target.
// A titled box that floats or groups a form is still `Card`; a list, a table or a strip of days is a Section.
export function Section({ title, count, why, aside, label, id, children }: { title: ReactNode; count?: number | string; why?: ReactNode; aside?: ReactNode; label?: string; id?: string; children: ReactNode }) {
  return (
    <section className="b-sec" aria-label={label} id={id} data-block="Section">
      <div className="b-sec-h">
        <h2>{title}</h2>
        {count !== undefined ? <span className="b-sec-n">{count}</span> : null}
        {typeof why === "string" && why ? <Tip term={typeof title === "string" ? title : (label ?? "this")}>{why}</Tip> : why ? <span className="b-sec-why">{why}</span> : null}
        {aside ? <span className="b-sec-aside">{aside}</span> : null}
      </div>
      <div className="b-sec-b">{children}</div>
    </section>
  );
}
