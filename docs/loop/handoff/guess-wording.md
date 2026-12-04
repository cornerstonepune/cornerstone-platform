# The second reader's guess is said as a guess
**State:** built on `plan/guess-wording`, 4 Dec 2026. One sentence in `apps/web/lib/reading-words.ts` and the test that reads it; no rule, reader, prompt or row changes.
**Why:** Nimish, 4 Dec 2026: "Yes, reword it". An educator saw "The second reader ... reads it as 12" on an empty box and took it as the system's reading; the person chose Blank, which is what was saved.
**Evidence:** on live, 21 settled answers where the first reader saw ink but no number and the second reader offered a number; 6 were confirmed blank.
**Change:** "A guess from the handwriting model, shown N of the child's own answers: X. Check the outlined box in the picture; if it is empty, choose Blank." The one-click button is unchanged.
**Tests:** `s4-validation-queue.spec.ts` "second reader's guess" and "two readers disagree" pass locally. The file's first test fails locally only because its scan image is not on this machine.
**Blocked:** none.
