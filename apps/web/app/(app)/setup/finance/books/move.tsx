"use client";

import { useState } from "react";
import { EditWindow, FIELD, LABEL } from "@/components/edit-window";
import { Button } from "@/components/ui/button";
import { Icon } from "@/lib/icons";
import type { Entity } from "../data";
import { useWindow } from "../use-window";
import { BUSINESSES, type Business } from "../words";
import { moveLine } from "./actions";
import type { Campus, Line } from "./data";

/** A line's Move: its business, campus and legal entity, with the why the database asks for. */
export function MoveLine({ line, campuses, entities }: { line: Line; campuses: Campus[]; entities: Entity[] }) {
  const [business, setBusiness] = useState<Business>(line.business);
  const [campus, setCampus] = useState(line.campus_id ?? "");
  const [entity, setEntity] = useState(line.entity_id ?? "");
  const w = useWindow((why) => moveLine(line.source, line.id, business, campus, entity, why));
  const name = (list: { id: string; name: string }[], id: string) => list.find((x) => x.id === id)?.name ?? "not said";
  const changes = [
    ...(business !== line.business ? [`From ${BUSINESSES[line.business].name} to ${BUSINESSES[business].name}`] : []),
    ...(campus !== (line.campus_id ?? "") ? [`Campus: ${name(campuses, line.campus_id ?? "")} becomes ${name(campuses, campus)}`] : []),
    ...(entity !== (line.entity_id ?? "") ? [`Legal entity: ${name(entities, line.entity_id ?? "")} becomes ${name(entities, entity)}`] : []),
  ];
  const choice = (label: string, value: string, set: (v: string) => void, options: { id: string; name: string }[], none?: string) => (
    <label className={LABEL}>
      {label}
      <select value={value} onChange={(e) => set(e.target.value)} className={FIELD}>
        {none ? <option value="">{none}</option> : null}
        {options.map((o) => (
          <option key={o.id} value={o.id}>
            {o.name}
          </option>
        ))}
      </select>
    </label>
  );
  return (
    <>
      <Button type="button" variant="outline" onClick={w.show} data-move={line.id}>
        <Icon name="moved" size={16} />
        Move
        <span className="sr-only">: {line.words}</span>
      </Button>
      <EditWindow {...w.window} title={line.words} changes={changes} confirmLabel="Yes, move it" whyNeeded="Why: the contract, bill or bank account it follows">
        {choice("Business", business, (v) => setBusiness(v as Business), Object.entries(BUSINESSES).map(([id, b]) => ({ id, name: b.name })))}
        {choice("Campus", campus, setCampus, campuses, "Not said")}
        {choice("Legal entity", entity, setEntity, entities, "Not said")}
      </EditWindow>
    </>
  );
}
