# Handoff: check table reads as the paper

- Nimish, on a live G3 paper: "this table looks very cluttered and incorrect as well … whats this 3504 and 700 and some weird serial numbering ?"
- Each row now shows the box's own sum as printed ("8 × 438 = 3504"), built in `paperAnswers` from the box's label, the spec's text, or a op b; the separate "Right answer" column is gone.
- A question with several boxes labels them 4a to 4d (`step`, from `result_order`); `qLabel` carries it, so the sign-off bar and messages say "4a" too.
- A guessed-at row's full sentence moved from a line under the row into the Why cell (hover and screen reader); tests locate it there.
- Checked: the query on the live G3 paper gives 1 "792 × 6 =", 2 "8 × 438 =", 4a "6 × 5 =" … 4d "436 × 5 =", 9 "2 × 2 × 8 =". tsc (only the two known LayoutProps errors from missing generated types), lint clean. Browser tests: CI.
