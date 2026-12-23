# Handoff: a side panel keeps its "Saved" message (23 Dec 2026)

- Found by the whole suite on a large school (u74): after a save in a side panel's tab the form could close and its message vanish. The save itself was stored.
- Cause: the server sends a tab's body as a reference once the payload passes a size, and `Children.toArray` in `PanelTabs` names a reference by place and not by key. A save that made the page longer changed the name, so React rebuilt the tab.
- Fix: `components/detail-panel-client.tsx` draws the bodies as they were given. Guard: `packages/engine/tests/test_panel_tabs.py`.
- Proof on a local production build: 26 saves at sizes around the switch lost the message 10 times before and 0 of 52 times after.
- Also here: `u37` opens More filters before it reads Subject and Week (ADR 0295); it runs nightly.
