# The cues on the parents' own pages
**State:** `plan/visual-cues-family-1222`, 22 Dec 2026. Fourth group of ADR 0279 (Nimish: "Yes, use it everywhere").
**Built:** each parent page leads with its tile; a lesson wears its subject's drawing and colour; notices lead with a calendar leaf; what a parent sent shows its subject; links beside the main action are pills with a tile (`components/parent-go.tsx`). Tell the school: a tile on every subject. Clubs: one card per child, each club with its days, cost and one button. Explaining lines are gone.
**Data:** `parentHome` reads a request's type from `ticket`, only for the ids `pii.parent_requests` returned.
**Specs:** u169 and u180 find a club in the child's own card; no check dropped.
**Left:** children, assessments, office, setup.
**Blocked:** none.
