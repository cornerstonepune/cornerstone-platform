# 0320 — Children opens on the classes, a class on its children

Date: 29 Dec 2026. Status: accepted (Nimish). Changes the Children screen of UI-3b (its one table, its grouping and its side window), ADR 0213's
class sections on it, and what a class's own address opens (ADR 0292).

Goal: none — anyone goes from Children to a class to a child by pressing what they see, and reads on one line a child what that child needs;
`tests/u72-children.spec.ts`, `tests/u35-children-grouped.spec.ts` and `tests/u74-class-views.spec.ts` hold it.

## Why

Nimish, 29 Dec 2026, on the live page: "the table I see does not feel like very useful. Like, there's a class, there's children need help on skill, not seen 2 weeks, parent reports. Like, a children part should start with something more foundational in nature, and then it should be like a tree where you keep on clicking things and it lands at a certain child". He saw it drawn (SO-console-rearranged, Children and Class) and answered "mostly approved" and "yes go ahead".

## What

1. **Children is the classes**, a card each, under their campus: the class, how many children, how many are here today, who teaches it. A press opens the class. A name typed in the box finds the child in any class.
2. **A class has one address**, `/children/<class>`, and opens on its children. The old `/children?cls=<class>` goes there. A person with one class lands in it: there is nothing to choose.
3. **One line a child**: the name (the way to their page), here or away today, what they need help with, their skills, the last note anyone wrote, days away lately, the parent report. A column nobody in view has is not drawn. The bar's three counts are said on the bar, no longer in three columns of their own.
4. **Tags cut the one table**, each with its count: Needs help, No note for 2 weeks (the school's own number of days), Report to finish. They replace "Group by" and "Needs attention". A tag with nobody behind it is not offered.
5. **The other ways to look at a class are tabs beside it**: By skill (the class picture as it was), By topic, Matrix. The class's timetable, tests, message to parents and educator stand on the same line, with Write a note and Take attendance as its two buttons.
6. **A click on a child opens the child.** The window that opened from the Sr. No. is gone from the list; the skill's page keeps its own.

"No note for 2 weeks" replaces "not seen for two weeks". The old one read the register, so it named children who were absent, which Attendance says better; this one names children nobody has written about, which only this page can say. Where a person may not read a child's notes, nothing is said of them.

## What it costs

The list of every child in the school in one table, grouped, is gone; a search still lists children across classes. A class now reads its own children only, not the whole school's, so it opens faster. Each everyday job of `docs/ux/nav` about a child or a class takes as many presses as before.
