/**
 * #1161 (DESIGN.md §0 rule 11, ADR 0153): the kit's ServiceChip. A service (school, daycare, club) is an icon and a word on a
 * neutral chip; the icon is the one tokens.json meanings.service names, and an icon means one thing (the club is a ball, never the
 * activity's drawing). Static: rendered to markup, no browser, no database.
 */
import { test, expect } from "@playwright/test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import tokens from "../design-system/tokens.json";
import { ICONS } from "../lib/icons";
import { ServiceChip, type Service } from "../components/service-chip";

const html = (el: Parameters<typeof renderToStaticMarkup>[0]) => renderToStaticMarkup(el);
const MEMBERS = tokens.meanings.service.members as Record<Service, string>;
const WORDS: Record<Service, string> = { school: "School", daycare: "Daycare", club: "Club" };

test("each service is its icon from tokens.json and its word, on a neutral chip", { tag: "@core" }, () => {
  expect(Object.keys(MEMBERS).sort()).toEqual(["club", "daycare", "school"]);
  for (const [service, icon] of Object.entries(MEMBERS) as [Service, string][]) {
    const h = html(createElement(ServiceChip, { service }));
    expect(h, service).toContain('data-block="ServiceChip"');
    expect(h, service).toContain(`data-service="${service}"`);
    expect(h, service).toContain(`data-icon="${icon}"`);
    expect(h, service).toContain('aria-hidden="true"');
    expect(h, service).toContain(`>${WORDS[service]}<`);
    expect(h, `${service} wears no colour family`).not.toMatch(/data-(stage|tone)=/);
  }
});

test("a chip may carry the thing's own name (a class, a club) and keeps its service's icon", { tag: "@core" }, () => {
  const club = html(createElement(ServiceChip, { service: "club", label: "Taekwondo" }));
  expect(club).toContain(">Taekwondo<");
  expect(club).toContain('data-icon="service-club"');
  expect(club).not.toContain(">Club<");
  const school = html(createElement(ServiceChip, { service: "school", label: "Nursery A" }));
  expect(school).toContain(">Nursery A<");
  expect(school).toContain('data-icon="service-school"');
});

test("an icon means one thing: the three service drawings are their own, and the club is not the activity's", { tag: "@core" }, () => {
  const drawn = ICONS as Record<string, unknown>;
  const mine = Object.values(MEMBERS);
  for (const name of mine) expect(drawn[name], `${name} is in lib/icons.tsx`).toBeDefined();
  expect(new Set(mine.map((n) => drawn[n])).size, "three different drawings").toBe(3);
  for (const [other, icon] of Object.entries(drawn))
    if (!mine.includes(other)) expect(mine.filter((n) => drawn[n] === icon), `${other} shares a service's drawing`).toEqual([]);
  expect(drawn["service-club"]).not.toBe(drawn.activity);
});
