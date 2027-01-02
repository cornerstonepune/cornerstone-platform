/**
 * U186 — every name is a link to its one home (ADR 0186, #1257). One registry (lib/entities.ts) says where each kind of
 * thing lives and which right (ADR 0174) opens it; one kit part (components/entity-link.tsx) draws every name with it: a
 * link when the viewer may open the home, plain text when not, `data-entity` either way. The app frame hands the part the
 * viewer's rights. No browser: the registry is a function and the part renders to a string.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { expect, test } from "@playwright/test";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ENTITY_HOMES, homeOf, type EntityKind } from "../lib/entities";
import { EntityLink, EntityRights } from "../components/entity-link";

const ALL = ["children", "fees", "families", "setup", "assessments", "receipts", "tickets"];
const KINDS: EntityKind[] = ["child", "family", "class", "staff", "assessment", "receipt", "ticket"];
const draw = (rights: readonly string[] | null, kind: EntityKind, id: string, name = "Bea Badger") =>
  renderToStaticMarkup(rights ? h(EntityRights, { rights }, h(EntityLink, { kind, id }, name)) : h(EntityLink, { kind, id }, name));

test("1. @core each kind has its one home, with the right that opens it", () => {
  expect(Object.keys(ENTITY_HOMES).sort()).toEqual([...KINDS].sort());
  const id = "0b7c6f9e-1a2b-4c3d-8e9f-001122334455";
  expect(homeOf("child", id, ALL)).toBe(`/growth/${id}`);
  expect(homeOf("family", id, ALL)).toBe(`/setup/families/${id}`); // the family page is its one home (ADR 0337)
  expect(homeOf("class", "1A", ALL)).toBe("/children/1A");
  expect(homeOf("staff", id, ALL)).toBe(`/setup/staff?open=person:${id}`);
  expect(homeOf("assessment", "G1~NUM~2026-12-01~A", ALL)).toBe(`/children/assessments/${encodeURIComponent("G1~NUM~2026-12-01~A")}`);
  expect(homeOf("receipt", "CS/26-27/0042", ALL)).toBe(`/fees/receipts?r=${encodeURIComponent("CS/26-27/0042")}`);
  expect(homeOf("ticket", "77", ALL)).toBe("/children/parents?t=77");
});

test("2. a home is the first the viewer may open; none when they hold no right for it, or there is no id", () => {
  const id = "f1";
  expect(homeOf("family", id, ["families"])).toBe(`/setup/families/${id}`);
  expect(homeOf("family", id, ["fees", "families"])).toBe(`/setup/families/${id}`);
  expect(homeOf("family", id, ["fees"])).toBeNull(); // one home (ADR 0337): every role that holds Fees holds Families
  expect(homeOf("family", id, ["children"])).toBeNull();
  expect(homeOf("child", id, ["fees"])).toBeNull();
  expect(homeOf("staff", id, ["children", "fees"])).toBeNull();
  expect(homeOf("child", "", ALL)).toBeNull();
  expect(homeOf("child", null, ALL)).toBeNull();
});

test("3. @core EntityLink is a link to the home when the viewer may open it, plain text when not; data-entity either way", () => {
  const id = "c-42";
  const linked = draw(["children"], "child", id);
  expect(linked).toMatch(/^<a\b/);
  expect(linked).toContain(`href="/growth/${id}"`);
  expect(linked).toContain('data-entity="child"');
  expect(linked).toContain(">Bea Badger</a>");

  const plain = draw(["fees"], "child", id);
  expect(plain).not.toContain("<a");
  expect(plain).toContain('data-entity="child"');
  expect(plain).toContain("Bea Badger");

  // outside the app frame (a parent's page, a print) nothing is linked
  const bare = draw(null, "child", id);
  expect(bare).not.toContain("<a");
  expect(bare).toContain('data-entity="child"');

  // no id: plain text, never a link to "/growth/"
  expect(draw(["children"], "child", "")).not.toContain("<a");
});

test("4. the part draws no look of its own: no class, style or colour", () => {
  for (const kind of KINDS) {
    const out = draw(ALL, kind, "x1");
    expect(out, kind).not.toMatch(/\sstyle=|#[0-9a-f]{3,6}\b|rgb\(/i);
  }
});

test("5. the app frame hands every page the viewer's rights", () => {
  const frame = readFileSync(path.resolve(__dirname, "../components/app-frame.tsx"), "utf8");
  expect(frame).toMatch(/<EntityRights rights=\{rights\}[\s>]/); // with the school's grades beside them (22ae8d7)
});
