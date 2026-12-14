"""Which page of a child's paper each of its photographs is, as a person said (ADR 0226): where the engine could not tell a
copy's photographs apart (`copies._placing`), a person names each one's page; the word is kept on the file's run, as a
page given to a child is (`inbox.give`), and the file is read again with the pages where they said."""

import json
from pathlib import Path


def placed(pages: list[int], order: dict[int, int], n: int) -> tuple[list[int], list[int], list[dict]] | None:
    """(the file's pages to read, the paper's page each is, each page named for more than one photograph) for a copy
    holding `pages` of a paper of `n` pages, as a person said: a photograph they said is none of its pages is read by
    nobody, a page named twice is read from the later photograph. None where they named no page of it."""
    at: dict[int, list[int]] = {}
    for f in pages:
        p = order.get(f, 0)
        if 1 <= p <= n:
            at.setdefault(p, []).append(f)
    ps = sorted(at)
    return (
        ([at[p][-1] for p in ps], ps, [{"page": p, "file_pages": at[p]} for p in ps if len(at[p]) > 1])
        if at
        else None
    )


def said(conn, name: str) -> dict[str, dict[int, int]]:
    """{code: {the file's page: the paper's page, 0 for none}} a person said of a copy whose photographs the engine could
    not tell apart, on any run of the file, the latest word standing (ADR 0226)."""
    from engine.w3_read import inbox  # here, not at the top: inbox reads through copies, which imports this

    out = {}
    for r in conn.execute(
        f"select result -> 'ordered' as said from flow_run where flow = %s and {inbox._FILE} = %s"
        " and result ? 'ordered' order by started_at",
        (inbox.FLOW, name),
    ):
        out |= {w["code"]: {int(f): int(p) for f, p in w["order"].items()} for w in r["said"]}
    return out


def say(conn, run_id, code: str, pages: dict[int, int], by: str) -> Path:
    """A person says which page of a child's paper each of its photographs is, where the engine could not tell them
    apart (ADR 0226): kept on the run, and the file returned to be read again with the pages where they said."""
    from engine.w3_read import inbox  # as in `said`

    run = conn.execute(
        f"select status, tenant_id, result, {inbox._FILE} as file from flow_run where id = %s and flow = %s for update",
        (run_id, inbox.FLOW),
    ).fetchone()
    if not run:
        raise inbox.Refused(404, "no such scan")
    if run["status"] == "running":
        raise inbox.Refused(409, "this scan is still being read: put the pages in order once it is read")
    copy = next(
        (
            c
            for c in (run["result"] or {}).get("copies") or []
            if c.get("code") == code
            and (c.get("unplaced") or "could not be told apart" in (c.get("why") or ""))
        ),
        None,
    )
    if copy is None:
        raise inbox.Refused(
            409, "no paper in this file waits for its pages to be put in order under that code"
        )
    if set(pages) != set(copy["pages"]):
        raise inbox.Refused(400, "say which page each photo of the paper is")
    of = copy.get("of") or 99
    if any(not 0 <= p <= of for p in pages.values()) or not any(pages.values()):
        raise inbox.Refused(400, f"pick a page from 1 to {of} for at least one photo")
    path = inbox._file_to_read(conn, run, run_id)
    word = {"code": code, "order": {str(f): p for f, p in pages.items()}, "by": by}
    conn.execute(
        "update flow_run set status = 'running', error = null, finished_at = null, updated_at = now(),"
        " result = result || jsonb_build_object('ordered', coalesce(result -> 'ordered', '[]'::jsonb) || %s::jsonb)"
        " where id = %s",
        (json.dumps([word]), run_id),
    )
    return path
