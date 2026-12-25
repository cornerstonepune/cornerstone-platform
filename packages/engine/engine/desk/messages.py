"""Messages to parents (ADR 0243): the engine's half. The website writes a message and an Owner approves it (the doors of
supabase/migrations/20270427090000_parent_messages.sql); this module

- asks Meta to approve a message's WhatsApp text as a template, and reads back whether it did (`tick`);
- sends a test to the writer's own phone and email, which is the first of the three gates (`send_test`);
- sends what an approval queued, a few each minute, within the day's WhatsApp and email caps (`tick`).

The words are a little Markdown (**bold**, _italic_, "- " and "1. " lists, [words](https://…) links), turned here into
an email's HTML and plain text and into WhatsApp's own marks. An address is read from `pii.parent` at the moment it is
used and is never logged, stored elsewhere or put in an error.

An email's words may hold {parent} and {link} (ADR 0300): each parent's first name and own link, filled in as it is sent.
"""

import html
import logging
import re

from engine.core import db

log = logging.getLogger("engine.messages")

BATCH = 25  # each way, each tick (a minute): 133 WhatsApp messages take about six minutes
MAIL_DAY = 1500  # emails in any 24 hours, under Google Workspace's 2,000 a user a day
FOOTER = "Cornerstone School"

_BOLD = re.compile(r"\*\*(.+?)\*\*")
_ITALIC = re.compile(r"(?<![\w*])_(.+?)_(?![\w*])")
_LINK = re.compile(r"\[([^\]]+)\]\((https://[^\s)]+)\)")
_URL = re.compile(
    r"(?<![\"'(>])(https://[^\s<]*[^\s<.,;:!?)*_])"
)  # not the full stop or the ** after an address
_BULLET = re.compile(r"^\s*[-*] (.*)$")
_NUMBER = re.compile(r"^\s*\d+[.)] (.*)$")


def to_whatsapp(md: str) -> str:
    """WhatsApp's own marks: *bold*, _italic_, lists as typed; a link as its words then the address."""
    out = _LINK.sub(lambda m: f"{m.group(1)}: {m.group(2)}", md)
    return _BOLD.sub(lambda m: f"*{m.group(1)}*", out).strip()


def to_text(md: str) -> str:
    """Plain words for an email reader that shows no HTML."""
    out = _LINK.sub(lambda m: f"{m.group(1)} ({m.group(2)})", md)
    out = _BOLD.sub(lambda m: m.group(1), out)
    return _ITALIC.sub(lambda m: m.group(1), out).strip()


_OWN = re.compile(r"\{(parent|link)\}")


def has_own(m: dict) -> bool:
    """Whether a message's words change with each parent."""
    return bool(_OWN.search(m["body"]))


def filled(m: dict, first_name: str | None, link: str | None) -> dict:
    """The message with one parent's name and link in its words; marks in a name would change the words, so they go."""
    said = {"parent": re.sub(r"[*_\[\]]", "", first_name or "").strip() or "Parent", "link": link or ""}
    return {**m, "body": _OWN.sub(lambda hit: said[hit.group(1)], m["body"])}


def _inline(line: str) -> str:
    s = html.escape(line, quote=False)
    s = _LINK.sub(lambda m: f'<a href="{html.escape(m.group(2))}">{m.group(1)}</a>', s)
    s = _URL.sub(lambda m: f'<a href="{m.group(1)}">{m.group(1)}</a>', s)
    s = _BOLD.sub(lambda m: f"<strong>{m.group(1)}</strong>", s)
    return _ITALIC.sub(lambda m: f"<em>{m.group(1)}</em>", s)


def to_html(md: str) -> str:
    """The words as HTML: paragraphs on blank lines, a line break inside one, "- " and "1. " lines as lists."""
    blocks, para, items, kind = [], [], [], None

    def flush():
        nonlocal para, items, kind
        if para:
            blocks.append("<p>" + "<br>".join(_inline(x) for x in para) + "</p>")
        if items:
            blocks.append(f"<{kind}>" + "".join(f"<li>{_inline(x)}</li>" for x in items) + f"</{kind}>")
        para, items, kind = [], [], None

    for line in md.strip().splitlines():
        b, n = _BULLET.match(line), _NUMBER.match(line)
        hit = b or n
        if hit:
            k = "ul" if b else "ol"
            if para or (items and kind != k):
                flush()
            kind = k
            items.append(hit.group(1))
        elif not line.strip():
            flush()
        else:
            if items:
                flush()
            para.append(line)
    flush()
    return "\n".join(blocks)


def email_html(title: str, body: str, link: str | None) -> str:
    """The whole email: the school's name, the title, the words, the link as a line of its own, and who sent it."""
    more = f'<p><a href="{html.escape(link)}">Read more</a></p>' if link else ""
    return (
        '<!doctype html><html><body style="font-family:Arial,sans-serif;font-size:15px;line-height:1.5;max-width:600px">'
        f'<p style="font-size:13px">{FOOTER}</p><h2 style="font-size:20px;margin:0 0 12px">{html.escape(title)}</h2>'
        f"{to_html(body)}{more}"
        f'<p style="font-size:12px;margin-top:24px">Sent by {FOOTER}. Reply to this email to reach the school.</p>'
        "</body></html>"
    )


def email_text(title: str, body: str, link: str | None) -> str:
    return (
        f"{title}\n\n{to_text(body)}"
        + (f"\n\nRead more: {link}" if link else "")
        + (f"\n\nSent by {FOOTER}. Reply to this email to reach the school.")
    )


def template_name(message_id) -> str:
    """Meta's name for a message's template: lower case, digits and underscores, one a message."""
    return "cs_msg_" + str(message_id).replace("-", "")[:16]


def template_components(m: dict, handle: str | None) -> list[dict]:
    """What Meta is asked to approve: a header (the title, or the picture or PDF with the title opening the words), the
    words in WhatsApp's marks, the school's name, and a "Read more" button when there is a link."""
    words = to_whatsapp(m["body"])
    comps: list[dict] = []
    if m["file_mime"]:
        fmt = "IMAGE" if m["file_mime"].startswith("image/") else "DOCUMENT"
        comps.append({"type": "HEADER", "format": fmt, "example": {"header_handle": [handle]}})
        words = f"*{m['title']}*\n\n{words}"
    else:
        comps.append({"type": "HEADER", "format": "TEXT", "text": m["title"]})
    comps.append({"type": "BODY", "text": words[:1024]})
    comps.append({"type": "FOOTER", "text": FOOTER})
    if m["link"]:
        comps.append({"type": "BUTTONS", "buttons": [{"type": "URL", "text": "Read more", "url": m["link"]}]})
    return comps


def whatsapp_to(phone: str | None) -> str | None:
    """A parent's number as Meta wants it: 91 and ten digits; None when it is not an Indian mobile number we can read."""
    d = re.sub(r"\D", "", phone or "")
    if len(d) == 10:
        d = "91" + d
    elif len(d) == 11 and d.startswith("0"):
        d = "91" + d[1:]
    return d if re.fullmatch(r"91[6-9]\d{9}", d) else None


# ------------------------------------------------------------------ templates


def _submit(conn, meta, m: dict) -> None:
    name = template_name(m["id"])
    if has_own(m):  # the website refuses this too: WhatsApp sends everyone the same approved words
        conn.execute(
            "update parent_message set template_state = 'rejected', template_reason = %s where id = %s",
            ("a parent's own name and link go by email only", m["id"]),
        )
        return
    try:
        handle = None
        if m["file_mime"]:
            handle = meta.sample_handle(m["file_name"], m["file_mime"], bytes(m["file_body"]))
        tid, status = meta.submit_template(name, template_components(m, handle))
        state = "approved" if status == "APPROVED" else "rejected" if status == "REJECTED" else "submitted"
        conn.execute(
            "update parent_message set template_name = %s, template_id = %s, template_state = %s where id = %s",
            (name, tid, state, m["id"]),
        )
    except meta.Error as no:
        if no.status is None or no.status >= 500 or no.status in (401, 403, 429):
            raise  # Meta or our setting is at fault, not the words: try again next minute
        conn.execute(
            "update parent_message set template_name = %s, template_state = 'rejected', template_reason = %s where id = %s",
            (name, no.reason or str(no), m["id"]),
        )


def _poll(conn, meta, m: dict) -> None:
    status, reason = meta.template_status(m["template_id"])
    if status == "APPROVED":
        conn.execute("update parent_message set template_state = 'approved' where id = %s", (m["id"],))
    elif status in ("REJECTED", "DISABLED", "PAUSED"):
        conn.execute(
            "update parent_message set template_state = 'rejected', template_reason = %s where id = %s",
            (reason or status.lower(), m["id"]),
        )


# ------------------------------------------------------------------ sending

_media: dict[
    str, str
] = {}  # a message's file on Meta, by message id: uploaded once per engine run (Meta keeps it 30 days)


def _header(meta, m: dict) -> dict | None:
    if not m["file_mime"]:
        return None
    key = str(m["id"])
    if key not in _media:
        _media[key] = meta.upload_media(m["file_name"], m["file_mime"], bytes(m["file_body"]))
    kind = "image" if m["file_mime"].startswith("image/") else "document"
    return {"type": kind, "id": _media[key], "filename": m["file_name"]}


def _own_words(own, m: dict, first_name: str | None, send_id=None) -> tuple[dict, str | None]:
    """The message in one parent's words → it, and why it cannot go (None: it can). Raises `own.Error` when the website,
    which makes the links, did not answer."""
    if "{link}" not in m["body"]:
        return filled(m, first_name, None), None
    link = own.link(send_id)
    return filled(m, first_name, link), None if link else "no phone number on record, so no link of their own"


def _email(mail, m: dict, to: str, reply_to: str | None) -> str | None:
    attach = (m["file_name"], m["file_mime"], bytes(m["file_body"])) if m["file_mime"] else None
    return mail.send_one(
        to,
        m["title"],
        email_text(m["title"], m["body"], m["link"]),
        email_html(m["title"], m["body"], m["link"]),
        attach,
        reply_to,
    )


def _email_one(mail, own, m: dict, q: dict, reply_to: str | None) -> str | None:
    """One queued email in its parent's own words → why it was not sent (None: sent)."""
    if not q["email"]:
        return "no email address"
    mine, why = _own_words(own, m, q["first_name"], q["id"])
    return why or _email(mail, mine, q["email"], reply_to)


def _whatsapp(meta, m: dict, phone: str | None) -> str | None:
    to = whatsapp_to(phone)
    if to is None:
        return "not a mobile number WhatsApp can reach"
    try:
        meta.send_template(to, m["template_name"], _header(meta, m))
        return None
    except meta.Error as no:
        return (no.reason or str(no))[:200]


MESSAGE = """select id, tenant_id, title, body, link, channels, state, template_name, template_id, template_state,
                    file_name, file_mime, file_body from parent_message"""


def send_test(
    conn,
    tenant,
    message_id,
    staff_id,
    phone: str | None,
    email: str | None,
    meta,
    mail,
    own,
    reply_to: str | None = None,
) -> dict[str, str | None]:
    """Sends a draft to the writer's own phone and email → each way tried and why it failed (None: sent). The message is
    `tested` (gate one) only when every way it goes by was sent here. WhatsApp waits for Meta's approval of the words.
    Where the words hold a parent's own link, the test carries a sample that opens nobody's page."""
    m = conn.execute(MESSAGE + " where id = %s and tenant_id = %s", (message_id, tenant)).fetchone()
    if m is None:
        raise LookupError("no such message")
    if m["state"] != "draft":
        raise ValueError("this message was already approved or stopped")
    said: dict[str, str | None] = {}
    if "email" in m["channels"]:
        try:
            mine, _ = _own_words(own, m, None)
            said["email"] = (
                _email(mail, mine, email, reply_to) if email else "give an email address for the test"
            )
        except own.Error as no:
            said["email"] = f"the parents' links cannot be made: {no}"
    if "whatsapp" in m["channels"]:
        if m["template_state"] != "approved":
            said["whatsapp"] = {
                "rejected": "WhatsApp refused these words: write the message again",
            }.get(
                m["template_state"] or "",
                "WhatsApp has not approved these words yet: test again in a few minutes",
            )
        else:
            said["whatsapp"] = _whatsapp(meta, m, phone) if phone else "give a phone number for the test"
    if all(v is None for v in said.values()):
        conn.execute(
            "update parent_message set tested_at = now(), tested_by = %s where id = %s and tested_at is null",
            (staff_id, message_id),
        )
    return said


def _templates(conn, tenant, meta, done: dict[str, int]) -> None:
    """WhatsApp words Meta has not seen are asked for, and those it is reading are read back."""
    for m in conn.execute(
        MESSAGE
        + """ where tenant_id = %s and state = 'draft' and 'whatsapp' = any (channels)
                                       and template_state is null order by created_at limit 5""",
        (tenant,),
    ).fetchall():
        _submit(conn, meta, m)
        done["submitted"] += 1
    for m in conn.execute(
        MESSAGE + " where tenant_id = %s and template_state = 'submitted' limit 20", (tenant,)
    ).fetchall():
        _poll(conn, meta, m)
        done["polled"] += 1


def tick(conn, tenant, meta, mail, own, reply_to: str | None = None, commit: bool = True) -> dict[str, int]:
    """One minute's work: templates asked for and read back, then up to BATCH queued sends each way within the day's caps,
    then messages with nothing left queued marked sent → counts of each. `commit`: each send is committed as it
    happens (False only in a test's rolled-back transaction). `own` gives a parent's own link; while the website does not
    answer, the sends that need one wait for the next minute."""
    done = {"submitted": 0, "polled": 0, "email": 0, "whatsapp": 0, "failed": 0, "finished": 0}
    if meta.configured:
        _templates(conn, tenant, meta, done)
    caps = {
        "email": MAIL_DAY
        - db.one(
            conn,
            """select count(*)::int as n from parent_message_send where tenant_id = %s
                  and channel = 'email' and state = 'sent' and sent_at > now() - interval '24 hours'""",
            (tenant,),
        )["n"],
        "whatsapp": db.one(conn, "select internal.whatsapp_left(%s) as n", (tenant,))["n"],
    }
    ready = {"email": mail.configured, "whatsapp": meta.configured}
    for way in ("email", "whatsapp"):
        room = min(BATCH, caps[way]) if ready[way] else 0
        if room <= 0:
            continue
        queued = conn.execute(
            """select s.id, s.message_id, pp.email, pp.phone, pp.first_name from parent_message_send s
               join parent_message m on m.id = s.message_id and m.state = 'sending'
               join pii.parent pp on pp.parent_id = s.parent_id
               where s.tenant_id = %s and s.channel = %s and s.state = 'queued' order by s.created_at limit %s""",
            (tenant, way, room),
        ).fetchall()
        messages: dict = {}
        waiting: set = set()  # messages whose links the website could not make this minute
        for q in queued:
            m = messages.get(q["message_id"]) or db.one(conn, MESSAGE + " where id = %s", (q["message_id"],))
            messages[q["message_id"]] = m
            if m["id"] in waiting:
                continue
            try:
                why = (
                    _email_one(mail, own, m, q, reply_to)
                    if way == "email"
                    else _whatsapp(meta, m, q["phone"])
                )
            except own.Error as no:
                log.warning("a message with each parent's own link waits: %s", no)
                waiting.add(m["id"])
                continue
            conn.execute(
                """update parent_message_send set state = %s, error = %s, sent_at = case when %s then now() end,
                   updated_at = now() where id = %s""",
                ("failed" if why else "sent", why, why is None, q["id"]),
            )
            done["failed" if why else way] += 1
            if commit:  # each send is a fact the moment it happens: a crash never sends it twice
                conn.commit()
    finished = conn.execute(
        """update parent_message m set state = 'sent' where m.tenant_id = %s and m.state = 'sending'
           and not exists (select from parent_message_send s where s.message_id = m.id and s.state = 'queued')""",
        (tenant,),
    )
    done["finished"] = finished.rowcount
    return done
