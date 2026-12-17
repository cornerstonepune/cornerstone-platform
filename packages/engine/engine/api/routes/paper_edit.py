"""A child's paper reviewed, a question removed or added, and the paper approved, over HTTP
(goals/paper_review_add_remove.yaml). Thin: the rules are `w2_print.edit_paper`."""

from typing import Annotated, Any

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field, field_validator, model_validator

from engine.api.deps import get_conn, require_engine_key
from engine.w2_print import edit_others, edit_paper
from engine.w3_read import leave_out

router = APIRouter(dependencies=[Depends(require_engine_key)])


class Edit(BaseModel):
    by: str
    item_id: str = Field(pattern=r"^[0-9a-f-]{36}$")
    at: int | None = None  # where an added question goes, 1 the first; the end when not said


def _once(v: list[str]) -> list[str]:
    if len(set(v)) != len(v):
        raise ValueError("each one is named once")
    return v


class Remove(BaseModel):
    by: str
    item_ids: list[Annotated[str, Field(pattern=r"^[0-9a-f-]{36}$")]] = Field(min_length=1, max_length=40)

    once = field_validator("item_ids")(_once)

    @model_validator(mode="before")
    @classmethod
    def one_is_a_list_of_one(cls, v: Any) -> Any:
        """The website of before sends `item_id`: read as a list of it while the two are released one after the other."""
        if isinstance(v, dict) and "item_id" in v and "item_ids" not in v:
            return {**v, "item_ids": [v["item_id"]]}
        return v


class Others(BaseModel):
    by: str
    qrs: list[Annotated[str, Field(pattern=r"^CS[0-9A-F]{6}$")]] = Field(min_length=1)

    once = field_validator("qrs")(_once)


class By(BaseModel):
    by: str


def _said(run):
    """The edit's answer, or its refusal in words: 404 no such paper or question, 423 a paper that may not change
    (printed, replaced, a library worksheet), 409 an edit past a limit."""
    try:
        return run()
    except LookupError as e:
        raise HTTPException(status_code=404, detail=str(e)) from None
    except PermissionError as e:
        raise HTTPException(status_code=423, detail=str(e)) from None
    except ValueError as e:
        raise HTTPException(status_code=409, detail=str(e)) from None


@router.get("/paper/{qr}/review")
def paper_review(qr: str, conn=Depends(get_conn, scope="function")) -> dict:
    """The paper's questions in order, what it covers, its state and whether it may change. Writes nothing."""
    return _said(lambda: edit_paper.review(conn, qr))


@router.get("/paper/{qr}/bank")
def paper_bank(
    qr: str,
    topic: str | None = None,
    skill: str | None = None,
    level: str | None = None,
    kind: str | None = None,
    conn=Depends(get_conn, scope="function"),
) -> dict:
    """The add dropdowns' options, each narrowing the next. Writes nothing."""
    return _said(lambda: edit_paper.bank(conn, qr, topic, skill, level, kind))


@router.post("/paper/{qr}/remove")
def paper_remove(qr: str, body: Remove, conn=Depends(get_conn, scope="function")) -> dict:
    return _said(lambda: edit_paper.remove(conn, qr, body.item_ids, body.by))


@router.get("/paper/{qr}/others")
def paper_others(qr: str, conn=Depends(get_conn, scope="function")) -> dict:
    """The change the edit that made this copy was, and the other children's copies that can take it. Writes nothing."""
    return _said(lambda: edit_others.others(conn, qr))


@router.post("/paper/{qr}/others")
def paper_apply_to_others(qr: str, body: Others, conn=Depends(get_conn, scope="function")) -> dict:
    """The same change on each copy named: all of them, or none."""
    return _said(lambda: edit_others.apply_to_others(conn, qr, body.qrs, body.by))


@router.post("/paper/{qr}/add")
def paper_add(qr: str, body: Edit, conn=Depends(get_conn, scope="function")) -> dict:
    return _said(lambda: edit_paper.add(conn, qr, body.item_id, body.by, body.at))


@router.post("/paper/{qr}/approve")
def paper_approve(qr: str, body: By, conn=Depends(get_conn, scope="function")) -> dict:
    return _said(lambda: edit_paper.approve(conn, qr, body.by))


class Name(BaseModel):
    by: str
    key: str = Field(
        pattern=r"^(practice|assessment|evaluation|focus|custom|earlier)~[^~]{0,60}~[^~]{0,20}~.{0,2000}$"
    )
    name: str = Field(max_length=120)


@router.post("/assessment/name")
def assessment_name(body: Name, conn=Depends(get_conn, scope="function")) -> dict:
    """The name an educator gives an assessment, by the website's key for it; the newest stands, the older are kept."""
    return _said(lambda: edit_paper.name(conn, body.key, body.name, body.by))


_KEY = r"^(practice|assessment|evaluation|focus|custom|earlier)~[^~]{0,60}~[^~]{0,20}~.{0,2000}$"
_UUID = r"^[0-9a-f-]{36}$"


class LeaveOut(BaseModel):
    by: str
    key: str = Field(pattern=_KEY)
    answer: str = Field(pattern=_UUID)
    also: list[str] = []
    why: str
    words: str


@router.post("/assessment/leave-out")
def assessment_leave_out(body: LeaveOut, conn=Depends(get_conn, scope="function")) -> dict:
    """A question (and the boxes named) left out of an assessment's marks, for every child's paper of it."""
    return _said(
        lambda: leave_out.leave_out(conn, body.key, body.answer, body.also, body.why, body.words, body.by)
    )


class PutBack(BaseModel):
    by: str
    key: str = Field(pattern=_KEY)
    answer: str = Field(pattern=_UUID)


@router.post("/assessment/put-back")
def assessment_put_back(body: PutBack, conn=Depends(get_conn, scope="function")) -> dict:
    """A question left out put back into the marks."""
    return _said(lambda: leave_out.put_back(conn, body.key, body.answer, body.by))
