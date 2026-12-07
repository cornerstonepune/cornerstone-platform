/** @jsxImportSource react */
// A service (school, daycare, club) is an icon and a word on a neutral chip (DESIGN.md §0 rule 11; tokens.json meanings.service):
// never a colour of its own. The icon is named by tokens.json (`service-school`, `service-daycare`, `service-club`) and drawn in
// lib/icons.tsx; an icon means one thing, so the club is a ball, never the activity's drawing. The word is the service's own
// ("School", "Daycare", "Club") unless the caller passes the thing's name (a class "Nursery A", a club "Taekwondo").
import type { ReactNode } from "react";
import tokens from "../design-system/tokens.json";

export type Service = keyof typeof tokens.meanings.service.members;

export function ServiceChip({ service, label }: { service: Service; label?: string }): ReactNode {
  // TODO(#1161): <span data-block="ServiceChip" data-service={service} className="b-svc"> the service's icon
  // (<Icon name={tokens.meanings.service.members[service]} size={ICON_SIZE.table} />) and `label ?? the service's word` </span>;
  // neutral (no data-stage, no data-tone); its look in components/blocks.css, tokens only.
  void service;
  void label;
  throw new Error("not implemented");
}
