"""`engine curriculum web --strand <S>`: the objective web of one strand, proposed by code, no model (ADR 0223).

Config `curriculum.web` holds the rules: a strand is a subject's units; `lane_rules` put each objective in one idea lane by
its words; in a lane an objective needs the nearest earlier one (earlier grade, or the same grade with smaller numbers);
`cross` says which lanes a lane needs first, at numbers already met; a later objective with the same words and no bigger
numbers is the `same_idea` again (a repeat to look at). Every link is written `proposed` under one `flow_run`; a different
maker checks it. `--check` reads the standing links and reports what must never be true (a loop, a need in a later grade)."""

import re
from collections import defaultdict
from dataclasses import dataclass, field

import typer
from psycopg.types.json import Jsonb

from engine.core import db, history, settings

FLOW = "curriculum.web"
MADE_BY = "code:objective_web v1"
STANDING = ("proposed", "checked")


@dataclass
class Node:
    code: str
    grade: int  # grade.ord
    title: str
    lane: str
    top: int | None  # the largest number it works with, when its words say


@dataclass
class Link:
    from_code: str
    to_code: str
    kind: str
    rule: str


@dataclass
class Web:
    strand: str
    nodes: dict[str, Node] = field(default_factory=dict)
    links: list[Link] = field(default_factory=list)
    no_lane: list[str] = field(default_factory=list)


class NoStrand(ValueError):
    pass


def top_number(title: str) -> int | None:
    """The largest number an objective works with, read from its words (a `4-digit` number is up to 10,000)."""
    t = title.lower().replace(",", "")
    if "4-digit" in t or "10000" in t or "large number" in t:
        return 10000
    if "3-digit" in t or "1000" in t:
        return 1000
    if m := re.search(r"(?:within|up to|to|from 0 to) (\d+)", t):
        return int(m.group(1))
    if "2-digit" in t or "100" in t:
        return 100 if "beyond 100" not in t else 200
    if "20" in re.findall(r"\b\d+\b", t):
        return 20
    return None


def lane_of(title: str, rules: list[list[str]]) -> str | None:
    t = title.lower()
    return next((lane for rx, lane in rules if re.search(rx, t)), None)


def _words(n: Node) -> set[str]:
    return set(re.findall(r"[a-z]{4,}", n.title.lower())) - {"child"}  # every title opens "The child ..."


def _key(n: Node) -> tuple[int, int]:
    return (n.grade, n.top or 0)


def _same_idea(n: Node, before: list[Node], cfg: dict) -> Node | None:
    """The earlier-grade objective `n` repeats: most shared words, and no bigger numbers (or no numbers, more words)."""
    best, score = None, 0.0
    for m in (m for m in before if m.grade < n.grade):
        overlap = len(_words(m) & _words(n)) / max(1, len(_words(m) | _words(n)))
        no_bigger = n.top is not None and m.top is not None and n.top <= m.top
        bar = (
            cfg["same_idea_overlap"]
            if no_bigger
            else cfg["same_idea_overlap_no_range"]
            if n.top is None
            else 2.0
        )
        if overlap >= bar and overlap > score:
            best, score = m, overlap
    return best


def _bigger(m: Node, n: Node) -> bool:
    """`m` works with bigger numbers than `n`: never a step under it, whatever the grades (ADR 0225 fix)."""
    return m.top is not None and n.top is not None and m.top > n.top


def _in_lane(ns: list[Node], cfg: dict) -> list[Link]:
    out: list[Link] = []
    for n in ns:
        before = [
            m
            for m in ns
            if m is not n
            and (m.grade < n.grade or (m.grade == n.grade and (m.top or 0) < (n.top or 0)))
            and not _bigger(m, n)
        ]
        if not before:
            continue
        best = max(_key(m) for m in before)
        out += [
            Link(n.code, m.code, "needs", "the step before it in its own line")
            for m in before
            if _key(m) == best
        ]
        if same := _same_idea(n, before, cfg):
            out.append(Link(n.code, same.code, "same_idea", "the same idea again with no bigger numbers"))
    return out


def propose(nodes: dict[str, Node], cfg: dict) -> list[Link]:
    """The links the rules give, in a fixed order; pure, so a test can hold it."""
    lanes = dict(cfg["lanes"])
    by: dict[str, list[Node]] = defaultdict(list)
    for n in sorted(nodes.values(), key=lambda n: n.code):
        by[n.lane].append(n)
    out = [x for ns in by.values() for x in _in_lane(ns, cfg)]
    floor = cfg["smallest_range"]
    gap = cfg.get(
        "cross_grade_gap", 99
    )  # how many grades back a lane leans on another; further back, its own lane carries it
    for n in sorted(nodes.values(), key=lambda n: n.code):
        for lane in cfg["cross"].get(n.lane, []):
            cand = [
                m
                for m in by[lane]
                if 0 <= n.grade - m.grade <= gap
                and (n.top is None or m.top is None or m.top <= max(n.top, floor))
            ]
            if cand:
                m = max(cand, key=_key)
                out.append(Link(n.code, m.code, "needs", f"{lanes[lane].lower()} first"))
    seen: set[tuple[str, str, str]] = set()
    return [x for x in out if (k := (x.from_code, x.to_code, x.kind)) not in seen and not seen.add(k)]


def faults(nodes: dict[str, Node], links: list[Link]) -> dict[str, list[str]]:
    """What must never be true of a web: a need in a later grade, a loop of needs, an objective with no link."""
    needs = [x for x in links if x.kind == "needs"]
    later = [
        f"{x.from_code} needs {x.to_code}"
        for x in needs
        if x.to_code in nodes and x.from_code in nodes and nodes[x.to_code].grade > nodes[x.from_code].grade
    ]
    adj: dict[str, list[str]] = defaultdict(list)
    for x in needs:
        adj[x.from_code].append(x.to_code)
    loops: list[str] = []
    state: dict[str, int] = {}

    def walk(u: str) -> None:  # 1 = on the path, 2 = done
        state[u] = 1
        for v in adj[u]:
            if state.get(v) == 1:
                loops.append(f"{u} -> {v}")
            elif v not in state:
                walk(v)
        state[u] = 2

    for u in sorted(adj):
        if u not in state:
            walk(u)
    linked = {x.from_code for x in links} | {x.to_code for x in links}
    return {"later_grade": later, "loops": loops, "no_link": sorted(c for c in nodes if c not in linked)}


def build(conn: db.Conn, t: db.Id, strand: str) -> Web:
    cfg = settings.config(conn, "curriculum.web", tenant=t) or {}
    s = (cfg.get("strands") or {}).get(strand)
    if not s:
        raise NoStrand(
            f"no strand {strand!r} in config curriculum.web (have {sorted(cfg.get('strands') or {})})"
        )
    rows = conn.execute(
        "select lo.code, lo.title, g.ord from learning_objective lo join grade g on g.tenant_id = lo.tenant_id and g.code = lo.band"
        " where lo.tenant_id = %s and lo.subject_code = %s and lo.unit_code = any(%s) and not lo.retired"
        " and lo.kind = 'academic' and not (lo.code = any(%s)) order by lo.code",
        (t, s["subject"], s["units"], s.get("leave_out") or []),
    ).fetchall()
    w = Web(strand)
    for r in rows:
        lane = lane_of(r["title"], cfg["lane_rules"])
        if lane is None:
            w.no_lane.append(r["code"])
            continue
        w.nodes[r["code"]] = Node(r["code"], r["ord"], r["title"], lane, top_number(r["title"]))
    w.links = propose(w.nodes, cfg)
    return w


def standing(conn: db.Conn, t: db.Id, codes: list[str], statuses: tuple[str, ...] = STANDING) -> list[Link]:
    rows = conn.execute(
        "select from_code, to_code, kind, rule from objective_link where tenant_id = %s and status = any(%s)"
        " and (from_code = any(%s) or to_code = any(%s)) order by from_code, to_code, kind",
        (t, list(statuses), codes, codes),
    ).fetchall()
    return [Link(r["from_code"], r["to_code"], r["kind"], r["rule"]) for r in rows]


def apply(conn: db.Conn, t: db.Id, w: Web, by: str) -> tuple[str, int]:
    """Writes the links not already standing, all `proposed`, under one `flow_run`, and retires the proposed links the rules
    no longer give; returns (run id, rows written)."""
    history.by(conn, f"engine:web {by}")
    have = {(x.from_code, x.to_code, x.kind) for x in standing(conn, t, list(w.nodes))}
    new = [x for x in w.links if (x.from_code, x.to_code, x.kind) not in have]
    run = db.one(
        conn,
        "insert into flow_run (tenant_id, flow, trigger, status, finished_at, request, result)"
        " values (%s, %s, 'cli', 'ok', now(), %s, %s) returning id",
        (
            t,
            FLOW,
            Jsonb({"strand": w.strand, "by": by}),
            Jsonb({"proposed": len(new), "nodes": len(w.nodes)}),
        ),
    )["id"]
    # first, a link the rules no longer give and no one has checked yet goes: retired, never deleted (ADR 0225); retired
    # before the new ones go in, so a new link is never refused for a circle through a link that is going
    gives = {(x.from_code, x.to_code, x.kind) for x in w.links}
    gone = [
        x
        for x in standing(conn, t, list(w.nodes), ("proposed",))
        if (x.from_code, x.to_code, x.kind) not in gives
    ]
    for x in gone:
        conn.execute(
            "update objective_link set status = 'retired' where tenant_id = %s and from_code = %s and to_code = %s"
            " and kind = %s and status = 'proposed'",
            (t, x.from_code, x.to_code, x.kind),
        )
    for x in new:
        conn.execute(
            "insert into objective_link (tenant_id, from_code, to_code, kind, rule, run_id, made_by)"
            " values (%s, %s, %s, %s, %s, %s, %s)",
            (t, x.from_code, x.to_code, x.kind, x.rule, run, MADE_BY),
        )
    conn.execute(
        "update flow_run set result = result || %s where id = %s", (Jsonb({"retired": len(gone)}), run)
    )
    return str(run), len(new)


def _report(w: Web, links: list[Link]) -> None:
    kinds = defaultdict(int)
    for x in links:
        kinds[x.kind] += 1
    typer.echo(f"strand {w.strand}: {len(w.nodes)} objectives, {dict(sorted(kinds.items()))}")
    if w.no_lane:
        typer.echo(f"  no lane (add a lane rule): {', '.join(w.no_lane)}")
    for name, items in faults(w.nodes, links).items():
        typer.echo(f"  {name}: {len(items)}" + (f" {items[:10]}" if items else ""))


def register(app: typer.Typer) -> None:
    @app.command("web")
    def web_(
        strand: str = typer.Option(..., "--strand", help="A strand of config curriculum.web"),
        write: bool = typer.Option(
            False, "--apply", help="Write the proposed links; without it nothing is written"
        ),
        check: bool = typer.Option(
            False, "--check", help="Report on the links already standing, not the rules"
        ),
        by: str = typer.Option("", "--by", help="Who runs it (with --apply)"),
    ) -> None:
        """The objective web of one strand, by code (ADR 0223). No model is called; links are only proposed."""
        if write and not by.strip():
            raise typer.BadParameter("--by is required with --apply: every run keeps who made it")
        with db.connect() as conn:
            t = db.one(conn, "select id from tenant where slug = %s", (db.tenant_slug(),))["id"]
            try:
                w = build(conn, t, strand)
            except NoStrand as x:
                typer.echo(str(x), err=True)
                raise typer.Exit(2) from x
            if check:
                links = standing(conn, t, list(w.nodes))
                _report(w, links)
                if any(faults(w.nodes, links)[k] for k in ("later_grade", "loops")):
                    raise typer.Exit(1)
                return
            _report(w, w.links)
            if not write:
                typer.echo("(dry: nothing recorded)")
                return
            run, n = apply(conn, t, w, by)
            typer.echo(f"run {run}: {n} links proposed")
            conn.commit()
