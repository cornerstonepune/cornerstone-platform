// A child's or a class's name on this page, drawn through EntityLink (ADR 0186): a link to its one home when the viewer's rights open it.
import { EntityLink } from "@/components/entity-link";

export const ChildLink = ({ id, name, inside }: { id: string; name: string; inside?: boolean }) => (
  <EntityLink kind="child" id={id} inside={inside}>
    {name}
  </EntityLink>
);

export const ClassLink = ({ id, name, inside }: { id: string; name: string; inside?: boolean }) => (
  <EntityLink kind="class" id={id} inside={inside}>
    {name}
  </EntityLink>
);
