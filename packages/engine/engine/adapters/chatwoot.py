"""The only module that talks to the school's Chatwoot (the parent desk's inbox, ADR 0147 item 4).

Chatwoot owns the school's WhatsApp number; the engine only labels a chat, assigns it to a team, puts a message or a
private note into it, and finds (or opens) a parent's chat. The key is CHATWOOT_API_TOKEN (a user's access token,
Profile Settings); neither it, a phone, a label nor a message's words is ever logged or put in an error.

Checked against Chatwoot's Application API reference, 7 Dec 2026:
- labels, read:   https://developers.chatwoot.com/api-reference/conversations/list-labels
- labels, set:    https://developers.chatwoot.com/api-reference/conversations/add-labels  (overwrites the list)
- assign a team:  https://developers.chatwoot.com/api-reference/conversation-assignments/assign-conversation
- a message:      https://developers.chatwoot.com/api-reference/messages/create-new-message  (`private` = a note)
- find a contact: https://developers.chatwoot.com/api-reference/contacts/search-contacts
- their chats:    https://developers.chatwoot.com/api-reference/contacts/contact-conversations
- open a chat:    https://developers.chatwoot.com/api-reference/conversations/create-new-conversation
Auth: header `api_access_token` (every version; `Authorization: Bearer` exists only from v4.19).
Not verified against a running Chatwoot: that search by digits finds a WhatsApp contact, and that a WhatsApp contact's
`phone_number` is `+91…`.
"""

import os
from dataclasses import dataclass

import httpx

TIMEOUT_S = 15
ENV = ("CHATWOOT_URL", "CHATWOOT_ACCOUNT_ID", "CHATWOOT_API_TOKEN", "CHATWOOT_INBOX_ID")


class ChatwootError(Exception):
    """Chatwoot refused or did not answer. Says what and the HTTP status, never a phone, a token or words."""


@dataclass(frozen=True)
class Chatwoot:
    base_url: str  # e.g. https://desk.example.org, no trailing slash
    account_id: int
    token: str
    inbox_id: int  # the school's WhatsApp inbox
    client: httpx.Client | None = None

    @classmethod
    def from_env(cls) -> "Chatwoot":
        """From CHATWOOT_URL, CHATWOOT_ACCOUNT_ID, CHATWOOT_API_TOKEN, CHATWOOT_INBOX_ID; a missing or empty one →
        ChatwootError("<NAME> is not set"). The URL loses a trailing '/'; the two ids are ints."""
        v = {}
        for name in ENV:
            v[name] = os.environ.get(name, "").strip()
            if not v[name]:
                raise ChatwootError(f"{name} is not set")
        try:
            account, inbox = int(v["CHATWOOT_ACCOUNT_ID"]), int(v["CHATWOOT_INBOX_ID"])
        except ValueError:
            raise ChatwootError("CHATWOOT_ACCOUNT_ID and CHATWOOT_INBOX_ID must be numbers") from None
        return cls(v["CHATWOOT_URL"].rstrip("/"), account, v["CHATWOOT_API_TOKEN"], inbox)

    def _call(
        self, method: str, path: str, what: str, *, params: dict | None = None, json: dict | None = None
    ):
        url = f"{self.base_url}/api/v1/accounts/{self.account_id}{path}"
        client = self.client or httpx.Client(timeout=TIMEOUT_S)
        try:
            r = client.request(
                method,
                url,
                params=params,
                json=json,
                headers={"api_access_token": self.token},
                timeout=TIMEOUT_S,
            )
        except httpx.HTTPError as e:
            raise ChatwootError(f"chatwoot did not answer ({type(e).__name__})") from None
        finally:
            if self.client is None:
                client.close()
        if not r.is_success:
            raise ChatwootError(f"chatwoot refused {what} (HTTP {r.status_code})")
        try:
            return r.json()
        except ValueError:
            raise ChatwootError(f"chatwoot sent an unreadable answer to {what}") from None

    def labels(self, conversation: int) -> list[str]:
        """GET /api/v1/accounts/{account}/conversations/{conversation}/labels → its `payload`."""
        return self._call("GET", f"/conversations/{conversation}/labels", "reading labels")["payload"]

    def set_labels(self, conversation: int, labels: list[str]) -> None:
        """POST …/conversations/{conversation}/labels, body {"labels": labels}. Chatwoot replaces the chat's labels."""
        self._call("POST", f"/conversations/{conversation}/labels", "setting labels", json={"labels": labels})

    def assign_team(self, conversation: int, team: int) -> None:
        """POST …/conversations/{conversation}/assignments, body {"team_id": team}."""
        self._call("POST", f"/conversations/{conversation}/assignments", "the team", json={"team_id": team})

    def send(self, conversation: int, text: str, *, private: bool) -> None:
        """POST …/conversations/{conversation}/messages, body {"content": text, "message_type": "outgoing",
        "private": private}. private=True is a note only the school's agents see."""
        self._call(
            "POST",
            f"/conversations/{conversation}/messages",
            "the message",
            json={"content": text, "message_type": "outgoing", "private": private},
        )

    def find_conversation(self, phone: str) -> int | None:
        """The chat in the school's inbox of the parent whose ten-digit number is `phone` → its id, or None.

        1. GET …/contacts/search?q=<phone>: the first contact in `payload` whose `phone_number`, digits only, is
           "91" + phone. None → None.
        2. Its `contact_inboxes` entry with `inbox.id == inbox_id` → `source_id`. None → None.
        3. GET …/contacts/{contact}/conversations: of `payload` with `inbox_id == inbox_id`, the highest `id` whose
           `status` is "open", else the highest `id` of any status.
        4. None there → POST …/conversations, body {"source_id", "inbox_id", "contact_id"} → its `id` (no message)."""
        found = self._call("GET", "/contacts/search", "the contact search", params={"q": phone})["payload"]
        contact = next(
            (
                c
                for c in found
                if "".join(ch for ch in c.get("phone_number") or "" if ch.isdigit()) == "91" + phone
            ),
            None,
        )
        if contact is None:
            return None
        source = next(
            (ci["source_id"] for ci in contact["contact_inboxes"] if ci["inbox"]["id"] == self.inbox_id), None
        )
        if source is None:
            return None
        chats = self._call("GET", f"/contacts/{contact['id']}/conversations", "the contact's chats")[
            "payload"
        ]
        mine = [c for c in chats if c["inbox_id"] == self.inbox_id]
        pool = [c for c in mine if c["status"] == "open"] or mine
        if pool:
            return max(c["id"] for c in pool)
        made = self._call(
            "POST",
            "/conversations",
            "opening a chat",
            json={"source_id": source, "inbox_id": self.inbox_id, "contact_id": contact["id"]},
        )
        return made["id"]
