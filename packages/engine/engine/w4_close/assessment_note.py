"""The assessment note (ADR 0182): a parent's note on one child's assessment, in three bulleted parts, written by a model
from that assessment's facts alone and held to them as the parent report's words are (`parent_report.py`,
`parent_check.py`); edited or rewritten on an educator's ask, kept as a new `parent_note` row naming its assessment,
approved one by one or all at once. Skeleton: the builder of #1251 fills it in."""

from engine.adapters import llm
from engine.core import db

PURPOSE = "assessment_note"
REWRITE = "assessment_note_rewrite"

__all__ = ["PURPOSE", "REWRITE", "llm", "db"]


def facts(conn, child_id, key):
    raise NotImplementedError


def check(f, d):
    raise NotImplementedError


def draft(conn, child_id, key, ask=None):
    raise NotImplementedError


def keep(conn, child_id, key, got):
    raise NotImplementedError


def latest(conn, child_id, key):
    raise NotImplementedError


def edit(conn, child_id, key, note_id, words, by):
    raise NotImplementedError


def rewrite(conn, child_id, key, note_id, part, ask_text, by, ask=None):
    raise NotImplementedError


def approve_all(conn, key, by):
    raise NotImplementedError
