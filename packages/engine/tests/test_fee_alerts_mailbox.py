"""ADR 0231 item 1 (amended 17 Dec 2026, #1655): payments@ read as the school's service account when no token is set."""

import base64
import json

import httpx
import pytest
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import rsa

from engine.adapters import gmail

MAILBOX = "payments@school.example"
TOKENS = {
    "ALERTS_GMAIL_CLIENT_ID": "cid",
    "ALERTS_GMAIL_CLIENT_SECRET": "csecret",
    "ALERTS_GMAIL_TOKEN": "refresh",
}


def a_key_file() -> str:
    key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    pem = key.private_bytes(
        serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8, serialization.NoEncryption()
    ).decode()
    return json.dumps({"client_email": "reader@project.example", "private_key": pem})


def claims(jwt: str) -> dict:
    part = jwt.split(".")[1]
    return json.loads(base64.urlsafe_b64decode(part + "=" * (-len(part) % 4)))


class Google:
    """Google's sign-in and Gmail, as far as the reader asks: records each sign-in's form."""

    def __init__(self, sign_in_status: int = 200):
        self.sign_ins: list[dict] = []
        self.status = sign_in_status

    def __call__(self, req: httpx.Request) -> httpx.Response:
        if req.url.host == "oauth2.googleapis.com":
            form = dict(httpx.QueryParams(req.content.decode()))
            self.sign_ins.append(form)
            if self.status != 200:
                return httpx.Response(
                    self.status, json={"error": "unauthorized_client", "key": form.get("assertion")}
                )
            return httpx.Response(200, json={"access_token": "at", "expires_in": 3600})
        if req.url.path.endswith("/messages"):
            return httpx.Response(200, json={"messages": [{"id": "m1"}]})
        raw = base64.urlsafe_b64encode(b"Subject: x\r\n\r\nhi").decode()
        return httpx.Response(200, json={"raw": raw})


def test_the_service_account_reads_the_named_mailbox():
    google = Google()
    mail = gmail.from_env({"GOOGLE_SERVICE_ACCOUNT_JSON": a_key_file()}, mailbox=MAILBOX)
    assert mail is not None
    mail.client = httpx.Client(transport=httpx.MockTransport(google))
    assert mail.ids("newer_than:3d") == ["m1"]
    assert mail.raw("m1").endswith(b"hi")
    assert len(google.sign_ins) == 1  # one sign-in serves the run
    form = google.sign_ins[0]
    assert form["grant_type"] == "urn:ietf:params:oauth:grant-type:jwt-bearer"
    said = claims(form["assertion"])
    assert said["sub"] == MAILBOX
    assert said["iss"] == "reader@project.example"
    assert said["scope"] == "https://www.googleapis.com/auth/gmail.modify"


def test_the_key_file_may_be_base64():
    encoded = base64.b64encode(a_key_file().encode()).decode()
    assert gmail.from_env({"GOOGLE_SERVICE_ACCOUNT_JSON": encoded}, mailbox=MAILBOX) is not None


def test_a_token_when_set_wins():
    google = Google()
    mail = gmail.from_env({**TOKENS, "GOOGLE_SERVICE_ACCOUNT_JSON": a_key_file()}, mailbox=MAILBOX)
    assert mail is not None
    mail.client = httpx.Client(transport=httpx.MockTransport(google))
    mail.ids("q")
    assert google.sign_ins[0]["grant_type"] == "refresh_token"


@pytest.mark.parametrize(
    "env, mailbox",
    [
        ({}, MAILBOX),
        ({"GOOGLE_SERVICE_ACCOUNT_JSON": "not a key"}, MAILBOX),
        ({"GOOGLE_SERVICE_ACCOUNT_JSON": "KEY"}, None),
        ({"GOOGLE_SERVICE_ACCOUNT_JSON": "KEY"}, "  "),
    ],
)
def test_no_key_or_no_mailbox_is_no_mailbox(env, mailbox):
    if env.get("GOOGLE_SERVICE_ACCOUNT_JSON") == "KEY":
        env = {"GOOGLE_SERVICE_ACCOUNT_JSON": a_key_file()}
    assert gmail.from_env(env, mailbox=mailbox) is None


def test_a_refused_sign_in_names_the_step_not_the_key():
    mail = gmail.from_env({"GOOGLE_SERVICE_ACCOUNT_JSON": a_key_file()}, mailbox=MAILBOX)
    assert mail is not None
    mail.client = httpx.Client(transport=httpx.MockTransport(Google(sign_in_status=401)))
    with pytest.raises(gmail.GmailError) as no:
        mail.ids("q")
    text = str(no.value)
    assert "401" in text and "sign-in" in text
    assert "PRIVATE" not in text and MAILBOX not in text and "reader@" not in text
