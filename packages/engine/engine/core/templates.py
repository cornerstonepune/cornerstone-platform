"""Message templates (ADR 0258, Nimish 18 Dec 2026: "every communication that goes from the system should have a template
associated with it"). A template is the words of one message the system sends: its subject (email only) and body, with
{placeholders} the sender fills. It is a `config` row `message.<key>`, seeded once from `supabase/seed/config.json` with
today's words and then owned by the school (a founder edits it on Notices › Templates); a load never writes over an edit.

Rules, the same in `apps/web/lib/templates.ts`:
- `{name}` is replaced by the sender's value for `name`; a line that is only `{name}` with an empty value is left out
  (the fee reminder's pay line when there is no link);
- a template may use only the placeholders its row lists in `fills`, and must keep every one in `needs`."""

import re
from typing import Any

from engine.core import db, settings

PREFIX = "message."
PLACE = re.compile(r"\{([a-z_]+)\}")


def seeded(key: str) -> dict[str, Any]:
    """A template as the seed holds it: today's words, for a sender with no database at hand (tests, a preview)."""
    for row in settings.seed("config.json", "config"):
        if row["key"] == PREFIX + key:
            return row["value"]
    raise LookupError(f"no template {key}")


def get(conn: db.Conn, key: str, tenant: db.Id | None = None) -> dict[str, Any]:
    """The school's template `key`; the seeded one while the school has none yet."""
    got: Any = settings.config(conn, PREFIX + key, tenant=tenant)
    if isinstance(got, dict) and isinstance(got.get("body"), str):  # pyright: ignore[reportUnknownMemberType]
        return dict[str, Any](got)  # pyright: ignore[reportUnknownArgumentType]
    return seeded(key)


def fill(text: str, values: dict[str, Any]) -> str:
    """`text` with each known {name} replaced; a line holding only an empty placeholder is dropped."""
    out: list[str] = []
    for line in text.split("\n"):
        alone = PLACE.fullmatch(line.strip())
        if alone and alone.group(1) in values and str(values[alone.group(1)]) == "":
            continue
        out.append(PLACE.sub(lambda m: str(values[m.group(1)]) if m.group(1) in values else m.group(0), line))
    return "\n".join(out)


def render(t: dict[str, Any], values: dict[str, Any]) -> tuple[str | None, str]:
    """→ (subject or None, body) of template `t` filled with `values`."""
    subject = t.get("subject")
    return (fill(subject, values) if isinstance(subject, str) else None), fill(t["body"], values)


def problems(t: dict[str, Any], subject: str | None, body: str) -> list[str]:
    """Why an edit of `t` cannot be saved, in words; [] when it can."""
    fills = set(t.get("fills", {}))
    used = set(PLACE.findall(subject or "")) | set(PLACE.findall(body))
    said = [f"{{{x}}} is not something this message can fill in." for x in sorted(used - fills)]
    said += [f"Keep {{{x}}}: the message needs it." for x in t.get("needs", []) if x not in used]
    if not body.strip():
        said.append("Give it words.")
    if t.get("channel") == "email" and not (subject or "").strip():
        said.append("Give the email a subject.")
    return said
