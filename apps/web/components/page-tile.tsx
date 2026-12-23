"use client";

import { usePathname } from "next/navigation";
import { useWalk } from "./frame/walk";
import type { Area } from "@/components/cue";
import { Icon, type IconName } from "@/lib/icons";
import { sectionOf, type SectionKey } from "@/lib/menu";

/** Which part of school life each menu line belongs to (ADR 0279): the page wears that colour beside its title. */
const AREA_OF: Record<SectionKey, Area> = {
  today: "teach",
  work: "events",
  chat: "parents",
  tickets: "parents",
  notices: "parents",
  register: "care",
  children: "care",
  families: "care",
  staff: "run",
  timetable: "teach",
  curriculum: "teach",
  assessments: "papers",
  fees: "run",
  leave: "run",
  money: "run",
  stock: "run",
  setup: "run",
};

/** The tile beside a page's title: the drawing the page names, else its menu line's, in the colour of its part of school life. */
export function PageTile({ icon }: { icon?: IconName }) {
  const { sections, lit } = useWalk();
  const own = sectionOf(usePathname() ?? "");
  const key = own?.key ?? lit;
  const drawn = icon ?? own?.icon ?? sections.find((d) => d.key === lit)?.icon;
  if (!drawn) return null;
  return (
    <span data-block="PageTile" data-area={key ? AREA_OF[key] : "run"} className="b-cue" data-big="" aria-hidden="true">
      <Icon name={drawn} size={24} />
    </span>
  );
}
