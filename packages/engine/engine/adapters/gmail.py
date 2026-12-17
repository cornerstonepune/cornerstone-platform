"""One Gmail mailbox, read only (ADR 0231 item 1): the school's `payments@`, where the bank's credit alerts land.

Two ways in (item 1, amended 17 Dec 2026): a refresh token for that one mailbox (`ALERTS_GMAIL_CLIENT_ID`,
`ALERTS_GMAIL_CLIENT_SECRET`, `ALERTS_GMAIL_TOKEN`), which wins when set; else the school's service account
(`GOOGLE_SERVICE_ACCOUNT_JSON`) acting as config `fees.alerts.mailbox`. The code only lists and reads messages. Nothing here logs a message, a subject or
a token."""

import base64
import os
import time
from collections.abc import Mapping
from dataclasses import dataclass, field

import httpx

from engine.adapters import mail

TOKEN_URL = "https://oauth2.googleapis.com/token"
API = "https://gmail.googleapis.com/gmail/v1/users/me"
TIMEOUT_S = 20
DELEGATED_SCOPE = "https://www.googleapis.com/auth/gmail.modify"  # the account's only Gmail read scope
ENV = ("ALERTS_GMAIL_CLIENT_ID", "ALERTS_GMAIL_CLIENT_SECRET", "ALERTS_GMAIL_TOKEN")


@dataclass
class Gmail:
    client_id: str = ""
    client_secret: str = ""
    refresh_token: str = ""
    client: httpx.Client | None = None
    account: dict | None = field(default=None, repr=False, kw_only=True)
    mailbox: str | None = field(default=None, repr=False, kw_only=True)
    _token: str | None = field(default=None, init=False, repr=False)
    _expires: float = field(default=0.0, init=False, repr=False)

    def ids(self, query: str) -> list[str]:
        """Every message id the mailbox's search `query` finds, all pages (Gmail's `messages.list`, `q=query`,
        `pageToken`). An access token is fetched from Google's sign-in (refresh token or service account) once per `Gmail` object
        and reused by `ids` and `raw` until it is within a minute of its `expires_in` (one sign-in per run, not one
        per message). Any answer
        that is not 200 raises `GmailError` naming only the step and the status, never the body."""
        found: list[str] = []
        page: str | None = None
        while True:
            params = {"q": query, **({"pageToken": page} if page else {})}
            got = self._get("/messages", "listing messages", params)
            found += [m["id"] for m in got.get("messages", [])]
            page = got.get("nextPageToken")
            if not page:
                return found

    def raw(self, message_id: str) -> bytes:
        """The message exactly as it arrived (`messages.get`, `format=raw`, base64url-decoded), so its DKIM signature
        can be checked byte for byte. A non-200 answer raises `GmailError` as `ids` does."""
        got = self._get(f"/messages/{message_id}", "reading a message", {"format": "raw"})
        try:
            return base64.urlsafe_b64decode(got["raw"] + "=" * (-len(got["raw"]) % 4))
        except (KeyError, TypeError, ValueError):
            raise GmailError("gmail sent an unreadable message") from None

    def _send(self, client: httpx.Client, method: str, url: str, what: str, **kw):
        try:
            r = client.request(method, url, timeout=TIMEOUT_S, **kw)
        except httpx.HTTPError as e:
            raise GmailError(f"gmail did not answer {what} ({type(e).__name__})") from None
        if r.status_code != 200:
            raise GmailError(f"gmail refused {what} (HTTP {r.status_code})")
        try:
            return r.json()
        except ValueError:
            raise GmailError(f"gmail sent an unreadable answer to {what}") from None

    def _access(self, client: httpx.Client) -> str:
        if self._token and time.monotonic() < self._expires - 60:
            return self._token
        if self.account and self.mailbox:
            try:
                signed = mail.assertion(self.account, self.mailbox, time.time(), scope=DELEGATED_SCOPE)
            except Exception:
                raise GmailError("the service account's key could not sign") from None
            url = self.account.get("token_uri") or TOKEN_URL
            form = {"grant_type": "urn:ietf:params:oauth:grant-type:jwt-bearer", "assertion": signed}
        else:
            url = TOKEN_URL
            form = {
                "client_id": self.client_id,
                "client_secret": self.client_secret,
                "refresh_token": self.refresh_token,
                "grant_type": "refresh_token",
            }
        got = self._send(client, "POST", url, "the sign-in", data=form)
        token = got.get("access_token")
        if not token:
            raise GmailError("gmail's sign-in gave no access token")
        expires = got.get("expires_in")
        self._token = token
        self._expires = time.monotonic() + (expires if isinstance(expires, int | float) else 0)
        return token

    def _get(self, path: str, what: str, params: dict):
        client = self.client or httpx.Client(timeout=TIMEOUT_S)
        try:
            auth = {"Authorization": f"Bearer {self._access(client)}"}
            return self._send(client, "GET", API + path, what, params=params, headers=auth)
        finally:
            if self.client is None:
                client.close()


class GmailError(RuntimeError):
    """Gmail or Google's sign-in said no: the message names the step and the HTTP status only."""


def from_env(env: Mapping[str, str] = os.environ, mailbox: str | None = None) -> Gmail | None:
    """The mailbox from the three `ENV` variables when all are set (they win). Else, ADR 0231 item 1 as amended
    17 Dec 2026 (#1655): the school's service account (`GOOGLE_SERVICE_ACCOUNT_JSON`, read by `mail.account_from`, the
    JSON or its base64) acting as `mailbox` (config `fees.alerts.mailbox`): its sign-in posts a JWT from
    `mail.assertion` with `sub` = mailbox and scope `DELEGATED_SCOPE` (grant type jwt-bearer) to the key's token URI,
    once per object, as the token path does; a refusal raises `GmailError` naming the step and status only. No usable
    key, or a blank mailbox → None."""
    cid, secret, token = (env.get(n, "").strip() for n in ENV)
    if cid and secret and token:
        return Gmail(cid, secret, token)
    account = mail.account_from(env.get("GOOGLE_SERVICE_ACCOUNT_JSON"))
    box = mailbox.strip() if isinstance(mailbox, str) else ""
    return Gmail(account=account, mailbox=box) if account and box else None
