-- Button sweep, 11 Dec 2026: parents of Playgroup, Nursery and K1 children saw "No days marked yet this month" although the school's
-- attendance report holds their days. pii.parent_days (20270311090000) counts a report row only when its program is a key of
-- `attendance.program_grades`, and that setting named only K2 and Grade 1-4. The report's own pre-primary program names are added here,
-- each to the grade `school_class.grade_code` holds (K1, N, PG). Daycare stays out: a care day is not a school day.
-- `program_grades` also lets the attendance loader match a child by first name within the grade (CP-43); for these programs it matched by
-- full name only until now. A key a school has set already keeps its value (the setting's own keys win over the ones added here).
update config
set value = '{"Playgroup": "PG", "Nursery (Neev)": "N", "Nursery (Gurukul)": "N", "K1 (Neev)": "K1", "K1 (Gurukul)": "K1", "K1": "K1"}'::jsonb || value,
    updated_at = now()
where key = 'attendance.program_grades';
