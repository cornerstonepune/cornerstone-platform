"""The only module that sends the school's email (ADR 0233 item 9: the parent tickets' alerts; ADR 0243: messages to
parents, as PARENT_MAIL_FROM).

Gmail's API, as a service account with domain-wide delegation: `GOOGLE_SERVICE_ACCOUNT_JSON` is the account's key file
(the JSON as Google gives it, or the same base64-encoded), `TICKET_ALERT_FROM` the Workspace user it sends as (the
account must be authorised for the scope https://www.googleapis.com/auth/gmail.send in the admin console). Either one
unset or unreadable → `configured` is False and `send` sends nothing and returns 0: email is off, and the desk says so.
Neither the key, a token, an address nor a message's words is ever logged or put in an error.

Checked against Google's documentation, 14 Dec 2026:
- the token: https://developers.google.com/identity/protocols/oauth2/service-account (a JWT signed RS256 with the
  account's private key, claims iss, sub, scope, aud, iat, exp, posted to the token URI as an `urn:ietf:params:oauth:
  grant-type:jwt-bearer` assertion → `access_token`, valid an hour)
- the send: https://developers.google.com/gmail/api/reference/rest/v1/users.messages/send (POST
  gmail/v1/users/me/messages/send, body {"raw": the RFC 2822 message, base64url})
Not verified against Google live: the whole round trip (it needs the school's account and its delegation).
"""

import base64
import json
import logging
import os
import time
from collections.abc import Mapping
from email.message import EmailMessage
from typing import Any

import httpx
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import padding, rsa

log = logging.getLogger("engine.mail")
KEY_ENV = "GOOGLE_SERVICE_ACCOUNT_JSON"
FROM_ENV = "TICKET_ALERT_FROM"
SCOPE = "https://www.googleapis.com/auth/gmail.send"
TOKEN_URI = "https://oauth2.googleapis.com/token"
SEND_URL = "https://gmail.googleapis.com/gmail/v1/users/me/messages/send"
TIMEOUT_S = 15


def _b64(raw: bytes) -> str:
    return base64.urlsafe_b64encode(raw).rstrip(b"=").decode()


def account_from(raw: str | None) -> dict[str, Any] | None:
    """The key file from its setting: the JSON itself, or its base64; with a `client_email` and a `private_key`, else None."""
    text = (raw or "").strip()
    if not text:
        return None
    try:
        if not text.startswith("{"):
            text = base64.b64decode(text, validate=True).decode()
        account = json.loads(text)
    except ValueError:
        return None
    ok = isinstance(account, dict) and account.get("client_email") and account.get("private_key")
    return account if ok else None


def assertion(account: Mapping[str, Any], sender: str, now: float, scope: str = SCOPE) -> str:
    """The signed JWT Google trades for a token: the account acting as `sender`, for `scope` (default: send), for an hour."""
    head = _b64(json.dumps({"alg": "RS256", "typ": "JWT"}).encode())
    claims = _b64(
        json.dumps(
            {
                "iss": account["client_email"],
                "sub": sender,
                "scope": scope,
                "aud": account.get("token_uri") or TOKEN_URI,
                "iat": int(now),
                "exp": int(now) + 3600,
            }
        ).encode()
    )
    key = serialization.load_pem_private_key(account["private_key"].encode(), password=None)
    if not isinstance(key, rsa.RSAPrivateKey):
        raise ValueError("the service account's key is not an RSA key")
    signed = key.sign(f"{head}.{claims}".encode(), padding.PKCS1v15(), hashes.SHA256())
    return f"{head}.{claims}.{_b64(signed)}"


class Mail:
    """`send(to, subject, body)` → how many of the addresses were sent to. See the module's words."""

    def __init__(
        self, account: dict[str, Any] | None, sender: str | None, client: httpx.Client | None = None
    ):
        self.account = account
        self.sender = (sender or "").strip() or None
        self.client = client or httpx.Client(timeout=TIMEOUT_S)
        self._token: str | None = None

    @classmethod
    def from_env(cls, env: Mapping[str, str] | None = None, sender_env: str = FROM_ENV) -> "Mail":
        """`sender_env`: the setting naming who it sends as (TICKET_ALERT_FROM for alerts, PARENT_MAIL_FROM for messages to
        parents, ADR 0243)."""
        env = os.environ if env is None else env
        return cls(account_from(env.get(KEY_ENV)), env.get(sender_env))

    @property
    def configured(self) -> bool:
        return self.account is not None and self.sender is not None

    def _access_token(self) -> str:
        if self._token is None:
            assert self.account is not None and self.sender is not None
            got = self.client.post(
                self.account.get("token_uri") or TOKEN_URI,
                data={
                    "grant_type": "urn:ietf:params:oauth:grant-type:jwt-bearer",
                    "assertion": assertion(self.account, self.sender, time.time()),
                },
            )
            got.raise_for_status()
            self._token = got.json()["access_token"]
        assert self._token is not None
        return self._token

    def send(self, to: list[str], subject: str, body: str) -> int:
        """One message to each address, from `TICKET_ALERT_FROM`; an address Google refuses is not counted and the rest
        still go. Not configured → nothing is sent, 0."""
        if not self.configured or not to:
            return 0
        sent = 0
        for address in dict.fromkeys(to):
            msg = EmailMessage()
            msg["From"], msg["To"], msg["Subject"] = self.sender, address, subject
            msg.set_content(body)
            try:
                got = self.client.post(
                    SEND_URL,
                    headers={"Authorization": f"Bearer {self._access_token()}"},
                    json={"raw": _b64(msg.as_bytes())},
                )
                got.raise_for_status()
                sent += 1
            except (httpx.HTTPError, ValueError, KeyError) as no:
                status = getattr(getattr(no, "response", None), "status_code", None)
                log.warning("an alert email was not sent (%s, status %s)", type(no).__name__, status)
        return sent

    def send_one(
        self,
        to: str,
        subject: str,
        text: str,
        html: str | None = None,
        attachment: tuple[str, str, bytes] | None = None,
        reply_to: str | None = None,
    ) -> str | None:
        """One message to one address (ADR 0243: a message to parents): plain words, the same as HTML when given, and one
        attachment (name, mime, bytes) → None when sent, else why in a few words (never the address or the words)."""
        if not self.configured:
            return "email is not set up"
        msg = EmailMessage()
        msg["From"], msg["To"], msg["Subject"] = self.sender, to, subject
        if reply_to:
            msg["Reply-To"] = reply_to
        msg.set_content(text)
        if html:
            msg.add_alternative(html, subtype="html")
        if attachment:
            name, mime, body = attachment
            main, sub = mime.split("/", 1)
            msg.add_attachment(body, maintype=main, subtype=sub, filename=name)
        try:
            got = self.client.post(
                SEND_URL,
                headers={"Authorization": f"Bearer {self._access_token()}"},
                json={"raw": _b64(msg.as_bytes())},
            )
            got.raise_for_status()
            return None
        except (httpx.HTTPError, ValueError, KeyError) as no:
            status = getattr(getattr(no, "response", None), "status_code", None)
            log.warning("a message to a parent was not emailed (%s, status %s)", type(no).__name__, status)
            return f"Google refused it (HTTP {status})" if status else "Google did not answer"
