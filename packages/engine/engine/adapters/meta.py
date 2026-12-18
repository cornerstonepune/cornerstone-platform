"""The only module that talks to Meta's WhatsApp Cloud API directly (ADR 0243: messages to parents).

Chatwoot owns the parents' chats (adapters/chatwoot.py); this module does the two things Chatwoot cannot: ask Meta to
approve a message as a template, and send that template to a parent who has not written in the last 24 hours. A parent's
reply still lands in Chatwoot, as any message to the number does.

Settings: WHATSAPP_TOKEN (the system user's token), WHATSAPP_WABA_ID (the business account), WHATSAPP_PHONE_ID (the
parents' number), META_APP_ID (the app, for the sample file a template with a picture or PDF needs). One unset →
`configured` is False and nothing is called. Neither the token, a phone nor a message's words is ever logged or put in
an error.

From Meta's Graph API documentation (developers.facebook.com, WhatsApp Business Management and Cloud API), as read
16 Dec 2026, NOT verified against Meta live (the first test send to Nimish is the proof):
- a template:  POST /{waba}/message_templates {name, language, category, components} → {id, status, category}
- its state:   GET /{template id}?fields=status,rejected_reason → {status: APPROVED|PENDING|REJECTED|…}
- a sample:    POST /{app}/uploads?file_name&file_length&file_type → {id}; POST /{id} (header file_offset: 0, the bytes)
               → {h}: the `header_handle` a template with a picture or PDF header needs
- a file:      POST /{phone}/media (multipart: messaging_product=whatsapp, type, file) → {id}, usable for 30 days
- a send:      POST /{phone}/messages {messaging_product, to, type: template, template: {name, language: {code},
               components}} → {messages: [{id}]}
"""

import os
from collections.abc import Mapping
from dataclasses import dataclass

import httpx

GRAPH = "https://graph.facebook.com/v23.0"
TIMEOUT_S = 30
ENV = ("WHATSAPP_TOKEN", "WHATSAPP_WABA_ID", "WHATSAPP_PHONE_ID", "META_APP_ID")


class MetaError(Exception):
    """Meta refused or did not answer: what, and the HTTP status; never a token, a phone or words. Meta's own reason
    (`error.error_user_msg` or `error.message`, cut to 160 characters) is kept in `reason` for a refusal: it names the
    rule a template broke, which the writer needs."""

    def __init__(self, message: str, status: int | None = None, reason: str | None = None):
        super().__init__(message)
        self.status = status
        self.reason = reason


@dataclass
class Meta:
    Error = (
        MetaError  # callers outside adapters catch `meta.Error` (School stands on Core: no adapter import)
    )
    token: str | None
    waba: str | None
    phone: str | None
    app: str | None
    client: httpx.Client | None = None

    @classmethod
    def from_env(cls, env: Mapping[str, str] | None = None) -> "Meta":
        env = os.environ if env is None else env
        token, waba, phone, app = ((env.get(n) or "").strip() or None for n in ENV)
        return cls(token=token, waba=waba, phone=phone, app=app)

    @property
    def configured(self) -> bool:
        return all((self.token, self.waba, self.phone, self.app))

    def _call(self, method: str, path: str, what: str, **kw) -> dict:
        if not self.configured:
            raise MetaError("WhatsApp sending is not set up")
        client = self.client or httpx.Client(timeout=TIMEOUT_S)
        headers = {"Authorization": f"Bearer {self.token}", **kw.pop("headers", {})}
        try:
            r = client.request(method, f"{GRAPH}/{path}", headers=headers, timeout=TIMEOUT_S, **kw)
        except httpx.HTTPError as e:
            raise MetaError(f"meta did not answer {what} ({type(e).__name__})") from None
        finally:
            if self.client is None:
                client.close()
        try:
            got = r.json()
        except ValueError:
            got = {}
        if not r.is_success:
            err = got.get("error") or {}
            reason = str(err.get("error_user_msg") or err.get("message") or "")[:160] or None
            raise MetaError(
                f"meta refused {what} (HTTP {r.status_code})", status=r.status_code, reason=reason
            )
        return got

    def sample_handle(self, name: str, mime: str, body: bytes) -> str:
        """The `header_handle` of a sample file, for a template whose header is a picture or a PDF."""
        up = self._call(
            "POST",
            f"{self.app}/uploads",
            "the sample upload",
            params={"file_name": name, "file_length": len(body), "file_type": mime},
        )
        done = self._call(
            "POST",
            up["id"],
            "the sample file",
            headers={"file_offset": "0", "Authorization": f"OAuth {self.token}"},
            content=body,
        )
        return done["h"]

    def submit_template(self, name: str, components: list[dict]) -> tuple[str, str]:
        """Asks Meta to approve a marketing template in English → (its id, its status as Meta says it, upper case)."""
        got = self._call(
            "POST",
            f"{self.waba}/message_templates",
            "the template",
            json={"name": name, "language": "en", "category": "MARKETING", "components": components},
        )
        return str(got["id"]), str(got.get("status") or "PENDING").upper()

    def template_status(self, template_id: str) -> tuple[str, str | None]:
        """→ (status upper case, Meta's reason for a refusal or None)."""
        got = self._call(
            "GET", template_id, "the template's state", params={"fields": "status,rejected_reason"}
        )
        reason = got.get("rejected_reason")
        return str(got.get("status") or "").upper(), (
            str(reason)[:160] if reason and reason != "NONE" else None
        )

    def upload_media(self, name: str, mime: str, body: bytes) -> str:
        """Puts a file on the number for sends → its media id (Meta keeps it 30 days)."""
        got = self._call(
            "POST",
            f"{self.phone}/media",
            "the file",
            data={"messaging_product": "whatsapp", "type": mime},
            files={"file": (name, body, mime)},
        )
        return str(got["id"])

    def send_template(
        self,
        to: str,
        name: str,
        header: dict | None,
        body: list[str] | None = None,
        language: str = "en",
    ) -> str:
        """Sends an approved template to `to` (digits with the country code, e.g. 9198…) → Meta's message id.
        `header`: None, or {"type": "image"|"document", "id": media id, "filename": …} for a picture or PDF header.
        `body`: the template's {{1}}, {{2}}… values in order (staff nudges, ADR 0260), none for a template with no values."""
        components = []
        if header:
            media = {"id": header["id"]}
            if header["type"] == "document":
                media["filename"] = header.get("filename") or "file.pdf"
            components.append(
                {"type": "header", "parameters": [{"type": header["type"], header["type"]: media}]}
            )
        if body:
            components.append({"type": "body", "parameters": [{"type": "text", "text": v} for v in body]})
        got = self._call(
            "POST",
            f"{self.phone}/messages",
            "the message",
            json={
                "messaging_product": "whatsapp",
                "to": to,
                "type": "template",
                "template": {"name": name, "language": {"code": language}, "components": components},
            },
        )
        return str(got["messages"][0]["id"])
