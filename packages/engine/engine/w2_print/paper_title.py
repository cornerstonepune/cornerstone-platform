"""What a paper says at its top: its kind's words, or the educator's own name for it (ADR 0247, 0249), and how it was
chosen. Pure: no database, no page."""

HOW = {"focus": "chosen from their own checked papers", "custom": "chosen by their educator"}
# What the paper says it is, at the top of the page: a paper chosen from a child's graph is the one sent home
# (Nimish, 2026-09-24: "it needs to be explicitly written as home assessment").
# Nimish, 2026-09-27: "The home assessment part reads as 'home assessment.'" A paper an educator chooses instead of
# the proposed one is a different home assessment, so both say so; the week label says who chose it.
TITLE = "Home assessment"
# A paper the maker makes for the class (goal m3-the-maker) says so instead: it is sat in class, not sent home.
TITLES = {"practice": "Class practice", "assessment": "Class assessment", "evaluation": "Evaluation"}

# The educator's own name for a paper (Nimish, 17 Dec 2026: "if there is a custom name that they want to give to some kind of an
# assessment ... whatever type of the assessment is what comes on the printable paper"; ADR 0249): one line, short enough for the top.
OWN_TITLE_MAX = 60


def own_title(title):
    """→ the educator's own name for a paper, tidied, or None. Refuses one that cannot sit on one line at the top."""
    t = " ".join((title or "").split())
    if not t:
        return None
    if len(t) > OWN_TITLE_MAX:
        raise ValueError(f"a paper's own name is at most {OWN_TITLE_MAX} letters: this one has {len(t)}")
    return t


def heading(kind, areas, name, how=None, own=None):
    """→ (the paper's title, the line under it): what a child's paper says at its top — a home assessment, the
    class's practice, assessment or evaluation, or the educator's own name for it (`own`) — and who chose it."""
    title = own or TITLES.get(kind, TITLE)
    return f"{title}: " + " · ".join(areas), f"{name or title} · {title}, {how or HOW[kind]}"
