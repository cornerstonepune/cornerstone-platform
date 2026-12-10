# 2026-12-10 B7: trail wraps a long page name
- Live sweep 23:20 IST: /feedback at 390 scored 11 (P13, 1 text cut off at a box edge): the trail truncated "Report a problem or suggest something".
- Fix: the trail's current-page name wraps to two lines instead of being cut (components/trail.tsx). Local probe: /feedback 390 11 -> 12/12; the other B7 pages are unchanged.
