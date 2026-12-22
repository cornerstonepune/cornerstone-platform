import Link from "@/components/link";
import type { Area } from "@/components/cue";
import { Icon, type IconName } from "@/lib/icons";

export type Door = { title: string; icon: IconName; area: Area; line: string; href: string };

/** The ways into a part of the school (ADR 0279): one big target each, a tile, its name, and where it stands now or what it holds. */
export function Doors({ doors }: { doors: readonly Door[] }) {
  return (
    <div data-block="Doors" className="b-doors">
      {doors.map((d) => (
        <Link key={d.title} href={d.href} aria-label={`Open ${d.title}`} className="b-door">
          <span data-area={d.area} className="b-cue" data-big="" aria-hidden="true">
            <Icon name={d.icon} size={24} />
          </span>
          <span className="b-door-t">
            <b>{d.title}</b>
            <span>{d.line}</span>
          </span>
        </Link>
      ))}
    </div>
  );
}
