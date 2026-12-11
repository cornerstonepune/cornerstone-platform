"""Every engine request leaves one line, and an error leaves where it happened, never its message (engine/api/request_log.py)."""

import json
import logging

from fastapi import FastAPI
from fastapi.testclient import TestClient

from engine.api.request_log import RequestLog


def _app() -> FastAPI:
    app = FastAPI()

    @app.get("/children/{child_id}")
    def child(child_id: str) -> dict:
        return {"ok": True}

    @app.get("/boom/{child_id}")
    def boom(child_id: str) -> dict:
        raise ValueError(f"Asha Rao {child_id}")  # a message that names a child must never reach the log

    app.add_middleware(RequestLog)
    return app


def _lines(caplog) -> list[dict]:
    return [json.loads(r.getMessage()) for r in caplog.records if r.name == "engine.request"]


def test_a_request_is_one_line_by_its_route_pattern_with_its_id_returned(caplog):
    caplog.set_level(logging.INFO, logger="engine.request")
    answer = TestClient(_app()).get("/children/abc-123?name=Asha", headers={"x-request-id": "web-7f3a"})
    assert answer.status_code == 200
    assert answer.headers["x-request-id"] == "web-7f3a"
    [line] = _lines(caplog)
    assert line["route"] == "/children/{child_id}" and line["status"] == 200 and line["rid"] == "web-7f3a"
    assert "abc-123" not in json.dumps(line) and "Asha" not in json.dumps(line)


def test_an_error_is_logged_by_type_and_frames_never_by_its_message(caplog):
    caplog.set_level(logging.INFO, logger="engine.request")
    answer = TestClient(_app(), raise_server_exceptions=False).get("/boom/xyz-9")
    assert answer.status_code == 500
    [line] = _lines(caplog)
    assert line["error"] == "ValueError" and line["status"] == 500 and line["route"] == "/boom/{child_id}"
    assert any("boom" in f for f in line["frames"])
    assert "Asha" not in json.dumps(line) and "xyz-9" not in json.dumps(line)


def test_a_made_up_request_id_is_not_trusted():
    answer = TestClient(_app()).get("/children/a", headers={"x-request-id": "<script>"})
    assert answer.headers["x-request-id"] != "<script>"
