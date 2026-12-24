# Handoff: words and links the first-time users missed (24 Dec 2026)

- The first-time users' walk on the finished console (docs/ux/nav): 58 of 74 jobs reached, 45 of 74 before the work. The missed jobs were walked three
  more times each, to tell a misleading word from bad luck.
- Changed (ADR 0293, Since): Bank tally is Bank statement; Stock has a door on School setup and a link on the Catalogue; an educator's Notes offers the
  notes to parents that wait to be signed, and keeps the My jobs tab.
- Left as it is: approving the home assessments. Every walk looked in Curriculum › Sign-off for "practice sheets"; the word the school uses is for its
  educators to say (the one-hour sheet), not for a model.
- The marking was not touched. Some misses did arrive in the walker's own words (the open job form, the family's window, tomorrow on the timetable);
  they still count as misses.

## The nightly of 24 Dec: four browser tests red after the menu work, four causes

New spec files (u290 to u296) changed which files share a runner, and with that whose leftover rows a test meets.

- u72 (axe): a real fault, there since the count was drawn on the Messages icon and seen only when a ticket waits. The number was text inside the link,
  outside its name (WCAG 2.5.3). It is drawn from `data-n` now; its words stay the link's description. u236 and u262 read the number from there.
- u34: a real weakness. "Children assessed" on the curriculum's skills re-read every answer for each child and skill: 0.8 s on live, past the 10 s limit on a
  test database with many children. The answers are read once now (3.2 s to 0.02 s locally), and the rows are the same on live (34 of 34).
- u31 leaned on another spec's papers for its second topic: it makes its own two and takes them away.
- u213 waited for "n more" under the table, which a grade with ten papers or fewer does not have (#1834 fixed it the same way; its lines stand).
- u15's walk of every card took 28.8 of its 30 seconds: it has the time its neighbour has.
- u180 (one paid bar on the parent's home, a block a year since #1832) came right with #1834.
- u65 looked for the clash row by the name a finished clash has (`clash`, in Done), so its check of the clash's own class and fortnight had never run. It finds
  the waiting row now (`school-clash`), and that check passes. It also showed that "Timetable drafts to approve" on My day had no way on: it opens the first
  waiting fortnight, where a draft is approved.
