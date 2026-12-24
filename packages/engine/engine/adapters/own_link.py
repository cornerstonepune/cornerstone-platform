"""The only module that asks the console's website for a parent's own link (ADR 0300).

A parent's lasting link (ADR 0298) is worked out by the website from a secret only the website holds, so the engine cannot
make one: it asks, a send at a time, naming the queued send and never the parent. The website answers only for a send an
Owner approved that is still waiting. A link is never logged, stored or put in an error.
"""

import os
from dataclasses import dataclass

import httpx

TIMEOUT_S = 20


class OwnLinkError(Exception):
    """The website did not answer, or refused the engine: nothing is known about the parent, so the send waits."""


@dataclass
class OwnLinks:
    Error = OwnLinkError  # the desk catches `own.Error`: it may not import an adapter
    site: str | None
    key: str | None
    client: httpx.Client | None = None

    @classmethod
    def from_env(cls, site: str | None) -> "OwnLinks":
        """`site`: the console's address (`desk.escalate.site_url`)."""
        return cls(site=site, key=(os.environ.get("ENGINE_KEY") or "").strip() or None)

    def link(self, send_id=None) -> str | None:
        """The link of the parent this queued send goes to; None when the school has no number for them, so they have no
        link. With no send: a sample address that opens nobody's page, for a test."""
        if not (self.site and self.key):
            raise OwnLinkError("the engine does not know the console's address")
        body = {"send": str(send_id) if send_id else None}
        client = self.client or httpx.Client(timeout=TIMEOUT_S)
        try:
            r = client.post(f"{self.site}/api/own-link", json=body, headers={"X-Engine-Key": self.key})
        except httpx.HTTPError as no:
            raise OwnLinkError(f"the console did not answer ({type(no).__name__})") from None
        finally:
            if self.client is None:
                client.close()
        if r.status_code != 200:
            raise OwnLinkError(f"the console refused it (HTTP {r.status_code})")
        try:
            return r.json()["link"]
        except (ValueError, KeyError, TypeError):
            raise OwnLinkError("the console's answer could not be read") from None
