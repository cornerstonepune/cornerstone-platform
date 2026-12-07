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
        raise NotImplementedError

    def labels(self, conversation: int) -> list[str]:
        """GET /api/v1/accounts/{account}/conversations/{conversation}/labels → its `payload`."""
        raise NotImplementedError

    def set_labels(self, conversation: int, labels: list[str]) -> None:
        """POST …/conversations/{conversation}/labels, body {"labels": labels}. Chatwoot replaces the chat's labels."""
        raise NotImplementedError

    def assign_team(self, conversation: int, team: int) -> None:
        """POST …/conversations/{conversation}/assignments, body {"team_id": team}."""
        raise NotImplementedError

    def send(self, conversation: int, text: str, *, private: bool) -> None:
        """POST …/conversations/{conversation}/messages, body {"content": text, "message_type": "outgoing",
        "private": private}. private=True is a note only the school's agents see."""
        raise NotImplementedError

    def find_conversation(self, phone: str) -> int | None:
        """The chat in the school's inbox of the parent whose ten-digit number is `phone` → its id, or None.

        1. GET …/contacts/search?q=<phone>: the first contact in `payload` whose `phone_number`, digits only, is
           "91" + phone. None → None.
        2. Its `contact_inboxes` entry with `inbox.id == inbox_id` → `source_id`. None → None.
        3. GET …/contacts/{contact}/conversations: of `payload` with `inbox_id == inbox_id`, the highest `id` whose
           `status` is "open", else the highest `id` of any status.
        4. None there → POST …/conversations, body {"source_id", "inbox_id", "contact_id"} → its `id` (no message)."""
        raise NotImplementedError
