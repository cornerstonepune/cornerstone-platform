# ruff: noqa: F811  (the fixture `school` is imported, then named by each test)
"""Hidden: a check reads its own school only, and a resolved list line or a resolved leaver counts as dealt with
(engine/family/check.py). Made-up rows, rolled back."""

from engine.family import check
from tests.test_family_check import _one, _verdicts, school  # noqa: F401


def test_another_schools_children_never_change_a_verdict(school):
    c = school["c"]
    other = _one(c, "insert into tenant (slug, name) values ('f1h-other', 'Other') returning id")
    _one(c, "insert into child (tenant_id, band) values (%s, 'G1') returning id", other)
    assert all(ok for ok, _ in _verdicts(c).values())


def test_a_child_the_office_marked_as_not_in_the_file_is_not_counted_in_the_school(school):
    c, t = school["c"], school["t"]
    gone = _one(c, "insert into child (tenant_id, band) values (%s, 'G1') returning id", t)
    c.execute(
        "insert into pii.family_exception (tenant_id, child_id, first_name, reason) values (%s, %s, 'Made', 'not_in_file')",
        (t, gone),
    )
    ok, line = check.run(c, "one-family")
    assert not ok, "an open line is not dealt with yet: " + line
    c.execute(
        "update pii.family_exception set resolved_at = now(), resolved_by = 'office', resolved_note = 'left in May'"
        " where child_id = %s",
        (gone,),
    )
    assert all(ok for ok, _ in _verdicts(c).values())
