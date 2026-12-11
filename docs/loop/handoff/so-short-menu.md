# Handoff: SO-short-menu (the menu is short, ADR 0216)

Date: 2026-12-11. Nimish: "the menu has become too long". Card 02:14 UTC: "Build it as shown".

## Done
- Plan: ADR 0216, drawing design/wireframes/SO-short-menu.html, spec edits (tests/menu.ts SECTIONS/GROUPS/MINE; u171 2,3,4,6,8;
  u174 5; u123 4,5; u74 Timetable rules).
- Build: lib/menu.ts `railFor` (folds `tabOf` sections into their line: Parents = Families + Parent tickets + Notices),
  `mineFor` (Leave, Claims, Stock), `RAIL_GROUPS` (Teaching, Office). Rail + tab bar read RAIL_GROUPS; walk lights a line for its
  folded sections. Person menu: MineLinks + one Setup link + labelled Help (SETUP_LINKS removed). Parents tabs:
  components/frame/parents-tabs.tsx via layout.tsx in /setup/families, /children/parents, /notices. Roles and access preview
  shows rail groups + "Their own (person's menu)".

## Next
- Merge on green, check live (rail lines per role, Parents tabs, person's menu).
- Mock shots: /mnt/project-files/menu-short/.
