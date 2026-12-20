# 0270 · The kit after the impeccable, taste and Apple-design pass

Date: 2026-12-20 · Status: accepted (Nimish asked for the pass, 20 Dec 2026: "use impeccable, and taste skills on our current interface; and also apply ... apple-design")
Goal: none, kit-level CSS; proved by u160 (static), test_design_scale and a live look at 1440 and 390 px

## Decision
One critique round of the live console and parent console against three skills (impeccable 4.9 in `.claude/skills/impeccable`,
taste-skill 2.6 `leonxlnx/taste-skill` workspace/operations parts, `emilkowalski/skills` apple-design), then four kit changes:
- **A filled action button shows its icon bare** (`.b-act-primary .b-act-i`): the pale tile inside Pay, Record a payment and Check me in
  read as a sticker on a disabled button. Outlined buttons keep their tinted tile (that tile carries the action's colour).
- **Zero is quiet.** A DataTable number cell whose value is 0 or ₹0 (and that has no tone) gets `data-zero` and is drawn in ink-faint at
  weight 400; a StatTile whose count is 0 gets `data-zero` and loses its state colour ("0 notes to confirm" was green). Counts that need
  someone now stand out (taste, operations: tell zero apart).
- **Browser surfaces take the tokens**: text selection (highlight), caret (action), tick boxes (action), scrollbars (ink 16%).
- **The person's system settings are honoured** (Apple, reduced motion and accessibility): `prefers-reduced-transparency` makes the glass
  table head and the open panel's blur solid; `prefers-contrast: more` firms card, tile and button edges and muted text to full ink.

## Kept, against a skill, because a standing rule of Nimish's wins
- The eyebrow above a page title (impeccable bans it): Nimish's 11 Nov rule keeps it when it says more than the title; 10+ specs pin it.
- Inter + Geist (impeccable flags both as overused): ADR 0153, his 7 Dec choice; Operate surfaces allow a familiar sans.
- Boxed table cells (taste prefers quieter grids): his 10 Dec "embossed" choice.
- The h1 tracking (Apple: about -0.02em on large text; ours -0.01em at 26 px) changes tokens.json and with it the approved DS-kit page,
  so it waits for his re-approval of DS-kit.

## Consequences
Every DataTable and StatTile on every page, console and parent, picks up quiet zeros with no page change. A cell drawn by `cell` is
never marked (its value may be a meaningful ₹0, such as "₹0 paid" against a late fee).
