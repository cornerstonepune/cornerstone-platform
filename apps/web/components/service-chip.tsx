/** @jsxImportSource react */
// A service (school, daycare, club) is an icon and a word on a neutral chip (DESIGN.md §0 rule 11; tokens.json meanings.service):
// never a colour of its own. The icon is named by tokens.json (`service-school`, `service-daycare`, `service-club`) and drawn in
// lib/icons.tsx; an icon means one thing, so the club is a ball, never the activity's drawing. The word is the service's own
// ("School", "Daycare", "Club") unless the caller passes the thing's name (a class "Nursery A", a club "Taekwondo").
import type { ReactNode } from "react";
import tokens from "../design-system/tokens.json";
import { ICON_SIZE, Icon, type IconName } from "@/lib/icons";

export type Service = keyof typeof tokens.meanings.service.members;

const WORDS: Record<Service | "bus", string> = { school: "School", daycare: "Daycare", club: "Club", bus: "Bus" };

/** The bus takes the menu's own drawing of it. */
export function ServiceChip({ service, label }: { service: Service | "bus"; label?: string }): ReactNode {
  const icon = service === "bus" ? "transport" : (tokens.meanings.service.members[service] as IconName);
  return (
    <span data-block="ServiceChip" data-service={service} className="b-svc">
      <Icon name={icon} size={ICON_SIZE.table} />
      {label ?? WORDS[service]}
    </span>
  );
}

export type TicketKind = keyof typeof tokens.meanings.ticket.members;
const TICKET_WORDS: Record<TicketKind, string> = { absence: "Absence", concern: "Concern", grievance: "Grievance" };

/** A parent's request kind (absence, concern, grievance): an icon and a word on the same neutral chip (tokens.json meanings.ticket). Its state is a StatusChip beside it. */
export function TicketChip({ kind }: { kind: TicketKind }): ReactNode {
  const icon = tokens.meanings.ticket.members[kind] as IconName;
  return (
    <span data-block="TicketChip" data-ticket={kind} className="b-svc">
      <Icon name={icon} size={ICON_SIZE.table} />
      {TICKET_WORDS[kind]}
    </span>
  );
}
