"""Made-up bank alert e-mails for the alert reader's tests (ADR 0231): a key made per test run, signed with dkimpy, and
the DNS answer that publishes it. No real bank, account, name or number."""

import base64
from datetime import date
from decimal import Decimal
from email.message import EmailMessage

import dkim
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import rsa

from engine.fees import tally

BANK = "bank.example"
SELECTOR = b"alerts"


def a_key() -> tuple[bytes, bytes]:
    """(private key PEM, the DNS TXT record that publishes its public half)."""
    k = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    pem = k.private_bytes(
        serialization.Encoding.PEM,
        serialization.PrivateFormat.TraditionalOpenSSL,
        serialization.NoEncryption(),
    )
    pub = k.public_key().public_bytes(
        serialization.Encoding.DER, serialization.PublicFormat.SubjectPublicKeyInfo
    )
    return pem, b"v=DKIM1; k=rsa; p=" + base64.b64encode(pub)


SCHOOL = "accounts@school.example"  # the inbox the bank alerts for the school's account
ACCOUNT = "XX1234"  # the school's account as the bank masks it


def a_message(
    body: str, *, sender: str = f"alerts@{BANK}", to: str = SCHOOL, account: str = ACCOUNT
) -> bytes:
    m = EmailMessage()
    m["From"] = sender
    m["To"] = to
    m["Subject"] = "Transaction alert"
    m["Date"] = "Mon, 14 Jun 2027 10:00:00 +0530"
    m["Message-ID"] = "<made-up@bank.example>"
    m.set_content(f"{body}\nA/c {account}")
    return m.as_bytes().replace(b"\n", b"\r\n")


def signed(
    raw: bytes, pem: bytes, domain: str = BANK, *, headers=(b"from", b"to", b"subject", b"date"), length=False
) -> bytes:
    sig = dkim.sign(raw, SELECTOR, domain.encode(), pem, include_headers=list(headers), length=length)
    return sig + raw


def dns(records: dict[str, bytes]):
    """A dnsfunc for dkimpy: `records` by domain; the name asked is `<selector>._domainkey.<domain>.`."""

    def get_txt(name, *args, **kwargs):
        n = name.decode() if isinstance(name, bytes) else name
        for domain, txt in records.items():
            if n.rstrip(".") == f"{SELECTOR.decode()}._domainkey.{domain}":
                return txt
        return None

    return get_txt


def a_reader(on: date, amount: str, reference: str):
    """A stand-in for the bank's format (the real one waits for a sample): reads any message whose body says CREDIT
    and names the school's account."""

    def read(raw: bytes, account: str) -> tally.BankLine | None:
        if b"CREDIT" not in raw or f"A/c {account}".encode() not in raw:
            return None
        return tally.BankLine(on, Decimal(amount), f"UPI/{reference}/made-up", reference)

    return read


class Box:
    """A mailbox in memory: `ids` returns every message, whatever the query."""

    def __init__(self, *messages: bytes):
        self.messages = {f"m{i}": m for i, m in enumerate(messages)}

    def ids(self, query: str) -> list[str]:
        return list(self.messages)

    def raw(self, message_id: str) -> bytes:
        return self.messages[message_id]
