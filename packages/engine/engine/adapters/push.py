"""The only module that sends Web Push (ADR 0237: phone alerts for parent tickets).

`VAPID_PRIVATE_KEY` is the school's VAPID private key, base64url, as `npx web-push generate-vapid-keys` prints it (the
public half goes to the website as NEXT_PUBLIC_VAPID_PUBLIC_KEY); `VAPID_SUBJECT` is a contact, `mailto:` or `https:`.
Either unset → `configured` is False and `send` sends nothing ("off"). The library is pywebpush (encryption RFC 8291,
VAPID RFC 8292). A device's address or keys and an alert's words are never logged or put in an error.
"""

import json
import logging
import os
from collections.abc import Mapping
from typing import Any

from pywebpush import WebPushException, webpush

log = logging.getLogger("engine.push")
KEY_ENV = "VAPID_PRIVATE_KEY"
SUBJECT_ENV = "VAPID_SUBJECT"
TIMEOUT_S = 3  # a slow push service must not hold the webhook or the tick
TTL_S = 4 * 3600  # an alert older than a school morning is no longer worth showing


class Push:
    def __init__(self, key: str | None, subject: str | None) -> None:
        self._key = (key or "").strip()
        self._subject = (subject or "").strip()

    @classmethod
    def from_env(cls, env: Mapping[str, str] | None = None) -> "Push":
        env = os.environ if env is None else env
        return cls(env.get(KEY_ENV), env.get(SUBJECT_ENV))

    @property
    def configured(self) -> bool:
        return bool(self._key) and self._subject.startswith(("mailto:", "https://"))

    def send(self, device: Mapping[str, str], payload: Mapping[str, Any]) -> str:
        """One alert to one device → "sent", "gone" (the push service no longer knows it: 404 or 410), "failed" or
        "off" (not configured)."""
        if not self.configured:
            return "off"
        try:
            webpush(
                {
                    "endpoint": device["endpoint"],
                    "keys": {"p256dh": device["p256dh"], "auth": device["auth"]},
                },
                json.dumps(payload),
                vapid_private_key=self._key,
                vapid_claims={"sub": self._subject},
                timeout=TIMEOUT_S,
                ttl=TTL_S,
            )
            return "sent"
        except WebPushException as no:
            status = getattr(no.response, "status_code", None)
            if status in (404, 410):
                return "gone"
            log.warning("a phone alert was refused (%s)", status)
            return "failed"
        except Exception as no:  # a bad key, the network: the ticket's own work must go on
            log.warning("a phone alert failed (%s)", type(no).__name__)
            return "failed"
