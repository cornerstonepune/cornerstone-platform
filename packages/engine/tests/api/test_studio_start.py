"""Starting a curriculum from the library (#1397, drawing s2): `POST /studio/builds` makes one build (subject + grade +
source + strands) and runs steps 3 to 5 (write objectives, link to the framework, order into units) in the background,
then stops at gate 1. `GET /studio/library` gives the wizard its choices from rows, and `GET /studio/start/estimate`
prices steps 3 to 5 by code before anything is made. The model is faked at its adapter; the website's calls and the
background work share the test's transaction, rolled back. The rows are tests/studio_start_rows.py's."""

import os

import pytest

from tests import studio_start_rows as lib
from tests.studio_runs import H, _lead, _priced, _step
from tests.studio_runs import (
    engine as engine,  # the fixture: the website's calls and the work on the test's transaction
)

pytestmark = pytest.mark.skipif(not os.getenv("DATABASE_URL"), reason="needs DATABASE_URL (see .env.example)")


def _begin(client, email, **over):
    body = {"actor": email, "subject": "NUM", "grade": lib.GRADE, "source_kind": "framework", "source_ref": lib.FW,
            "strands": [], **over}  # fmt: skip
    return client.post("/studio/builds", headers=H, json=body)


def _home(client, email):
    got = client.get("/studio/builds", headers=H, params={"actor": email})
    assert got.status_code == 200, got.text
    return {b["id"]: b for b in got.json()["builds"]}


def test_starting_from_a_framework_in_the_library_makes_one_build_with_its_source_and_strands(engine, monkeypatch):
    client, conn = engine
    lib.a_library(conn)
    lib.model(monkeypatch)
    lead = _lead(conn)
    got = _begin(client, lead, strands=[lib.STRANDS[0]])
    assert got.status_code == 202, got.text
    made = _home(client, lead)[got.json()["build"]]
    assert (made["subject"], made["grade"], made["source_kind"], made["source_ref"], made["strands"]) == (
        "NUM",
        lib.GRADE,
        "framework",
        lib.FW,
        [lib.STRANDS[0]],
    )
