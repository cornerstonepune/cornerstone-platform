// A child's or a class's name as a link to their page (ADR 0190 item 8, ADR 0186). Until EntityLink (components/entity-link.tsx, PR 1261) is on
// main these two are the one place the markup is written: when it lands, each is a one-line swap to <EntityLink kind=… id=…>.
import Link from "@/components/link";

export const ChildLink = ({ id, name }: { id: string; name: string }) => (
  <Link href={`/growth/${id}`} data-entity="child">
    {name}
  </Link>
);

export const ClassLink = ({ id, name }: { id: string; name: string }) => (
  <Link href={`/children/${id}`} data-entity="class">
    {name}
  </Link>
);
