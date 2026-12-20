# Handoff: impeccable + taste + Apple-design pass (ADR 0270), 20 Dec

Batch 1 (PR 1745, merged): kit CSS: bare icon on filled action buttons, quiet zeros (DataTable/StatTile `data-zero`), browser
surfaces on tokens, prefers-reduced-transparency and prefers-contrast.
Batch 2 (this PR): page by page on live. "Sep" not "Sept" in every short date; "—" for a register not taken; the ticket change log in
plain words; Approve lines only when a line waits; stranded back buttons gone on Upload papers and Notes; Read and sign as a sign button.
Tool: docs/ux/ui-audit.js (`__uiAudit(window)`: h1, eyebrow, primaries, mixed actions, tiny text, caps, dashed boxes, empties,
icon-only controls, sideways scroll, paise, date styles, jargon). Run it in Nimish's signed-in Chrome, one page at a time, 3 s apart.
Findings and what was left: /mnt/project-files/ui-elevate/findings.md. Shots: /mnt/project-files/ui-elevate/{before,after}/.
Left (tests pin words, needs DS-kit re-approval, or another thread): see findings.md "Left".
