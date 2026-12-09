"""Whole-number arithmetic for the `lesson` skill, without `eval`: code's answers, never a model's."""

import re

OPS = {"−": "-", "–": "-", "×": "*", "x": "*", "X": "*", "÷": "/"}
TOKEN = re.compile(r"\s*(\d+|[-+*/()×xX÷−–])")
FRAGMENT = set("+-−–×*÷/□_?")
EQUATION = re.compile(r"((?:\d|\()[\d\s+\-−–×xX*÷/()]*?)\s*=\s*(\d+(?:\s*r\s*\d+)?)(?![\d])", re.I)


def _tokens(expr: str) -> list[str]:
    out, pos, text = [], 0, expr.strip()
    while pos < len(text):
        m = TOKEN.match(text, pos)
        if not m:
            raise ValueError(f"cannot read {expr!r}")
        out.append(OPS.get(m.group(1), m.group(1)))
        pos = m.end()
    return out


class _Parser:
    def __init__(self, tokens: list[str]):
        self.tokens, self.pos = tokens, 0

    def peek(self) -> str:
        return self.tokens[self.pos] if self.pos < len(self.tokens) else ""

    def take(self) -> str:
        self.pos += 1
        return self.tokens[self.pos - 1]

    def atom(self) -> int:
        t = self.peek()
        if t == "-":
            self.take()
            return -self.atom()
        if t.isdigit():
            return int(self.take())
        if t != "(":
            raise ValueError(f"unexpected {t!r}")
        self.take()
        v = self.total()
        if self.peek() != ")":
            raise ValueError("missing )")
        self.take()
        return v

    def term(self) -> int:
        v = self.atom()
        while self.peek() in ("*", "/"):
            op, w = self.take(), self.atom()
            if op == "*":
                v *= w
            elif w == 0 or v % w:
                raise ValueError(f"{v} ÷ {w} does not divide exactly")
            else:
                v //= w
        return v

    def total(self) -> int:
        v = self.term()
        while self.peek() in ("+", "-"):
            op, w = self.take(), self.term()
            v = v + w if op == "+" else v - w
        return v


def _parse(tokens: list[str]) -> int:
    p = _Parser(tokens)
    v = p.total()
    if p.pos != len(tokens):
        raise ValueError(f"unexpected {p.peek()!r}")
    return v


def evaluate(expr: str, remainder: bool = False) -> str:
    """The answer to `expr` as text; ValueError when it cannot be read or a division is inexact.
    With `remainder`, a lone `a ÷ b` that does not divide exactly gives "q r R"."""
    tokens = _tokens(expr)
    if remainder and len(tokens) == 3 and tokens[1] == "/" and tokens[0].isdigit() and tokens[2].isdigit():
        a, b = int(tokens[0]), int(tokens[2])
        if b and a % b:
            return f"{a // b} r {a % b}"
    return str(_parse(tokens))


def wrong_equations(text: str, remainder: bool = False) -> list[str]:
    """Every `<expr> = <number>` in `text` that is not true, quoted as found. What cannot be read is left alone."""
    bad = []
    for m in EQUATION.finditer(text or ""):
        if (
            text[: m.start()].rstrip()[-1:] in FRAGMENT
        ):  # the tail of a longer sum, such as "400 + □ + 7 = 427"
            continue
        try:
            right = evaluate(m.group(1), remainder)
        except ValueError:
            continue
        if right != " r ".join(re.split(r"\s*r\s*", m.group(2).lower())):
            bad.append(f"{m.group(1).strip()} = {m.group(2)}")
    return bad
