import type { ReactNode } from "react";

// A section of a page (ADR 0213, P5/P6): a heading, how many it holds, one line on what it is for, and links beside it. No frame of its
// own: what is in it (a grid, a list) is the box. A rich page is a few of these, so a long page always has a heading in sight.
export function Section({ title, count, why, aside, label, id, children, ...data }: { title: ReactNode; count?: number; why?: ReactNode; aside?: ReactNode; label?: string; id?: string; children: ReactNode } & { [k: `data-${string}`]: string | undefined }) {
  return (
    <section data-block="Section" className="b-sec" aria-label={label} id={id} {...data}>
      <div className="b-sec-h">
        <h2>
          {title}
          {count !== undefined ? <span className="b-sec-n">{count}</span> : null}
        </h2>
        {why ? <p className="b-sec-why">{why}</p> : null}
        {aside ? <div className="b-sec-aside">{aside}</div> : null}
      </div>
      {children}
    </section>
  );
}

/** Two sections side by side on a wide screen, one under the other on a narrow one. */
export function Sections({ children }: { children: ReactNode }) {
  return <div className="b-secs">{children}</div>;
}
