# Handoff: lesson sheet v1 restored (10 Dec)

- PR 1449 edited `supabase/seed/sheets/NUM/skill.lesson.v1.txt` in place. A sheet version is written once
  (`prompt_sheet.load` skips a file that differs from its stored row), so the edit never reached live, and 5 byte tests
  went red on main (`test_prompt_sheet.py`, `test_prompt_sheet_runtime.py`, skill.lesson and its validate).
- This PR puts v1 back to its stored bytes. Main goes green.
- Next: the 1449 lines as `skill.lesson.v2.txt`. The test helper `_maths_sheet` in tests/test_prompt_sheet.py assumes
  one maths sheet per purpose, so v2 needs a one-line change to an existing test (Nimish's OK first). The prompt row
  stays `active: false` (ADR 0202 drafts). The maker asks with v2 by naming the sheet version (`prompt_sheet.for_run`
  `version=`); that is the lessons thread's code.
