"""One Gmail mailbox, read only (ADR 0231 item 1): the school's `payments@`, where the bank's credit alerts land.

The engine holds a refresh token for that one mailbox (scope `gmail.readonly`), never a domain-wide key: the token can
read this mailbox and nothing else. Secrets come from the environment (the engine server's deploy secrets):
`ALERTS_GMAIL_CLIENT_ID`, `ALERTS_GMAIL_CLIENT_SECRET`, `ALERTS_GMAIL_TOKEN`. Nothing here logs a message, a subject or
a token."""

import os
from collections.abc import Mapping
from dataclasses import dataclass

import httpx

TOKEN_URL = "https://oauth2.googleapis.com/token"
API = "https://gmail.googleapis.com/gmail/v1/users/me"
TIMEOUT_S = 20
ENV = ("ALERTS_GMAIL_CLIENT_ID", "ALERTS_GMAIL_CLIENT_SECRET", "ALERTS_GMAIL_TOKEN")


@dataclass
class Gmail:
    client_id: str
    client_secret: str
    refresh_token: str
    client: httpx.Client | None = None

    def ids(self, query: str) -> list[str]:
        """Every message id the mailbox's search `query` finds, all pages (Gmail's `messages.list`, `q=query`,
        `pageToken`). An access token is fetched from `TOKEN_URL` (grant_type=refresh_token) once per `Gmail` object
        and reused by `ids` and `raw` until it is within a minute of its `expires_in` (one sign-in per run, not one
        per message). Any answer
        that is not 200 raises `GmailError` naming only the step and the status, never the body."""
        raise NotImplementedError

    def raw(self, message_id: str) -> bytes:
        """The message exactly as it arrived (`messages.get`, `format=raw`, base64url-decoded), so its DKIM signature
        can be checked byte for byte. A non-200 answer raises `GmailError` as `ids` does."""
        raise NotImplementedError


class GmailError(RuntimeError):
    """Gmail or Google's sign-in said no: the message names the step and the HTTP status only."""


def from_env(env: Mapping[str, str] = os.environ) -> Gmail | None:
    """The mailbox from the three `ENV` variables, or None when any is missing or blank."""
    raise NotImplementedError
