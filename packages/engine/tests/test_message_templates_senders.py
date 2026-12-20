"""Message templates, second batch (ADR 0258): the parent sign-in link, the late ticket email and the two staff password
emails read the school's template, and the seeded words are exactly the words each sent before."""

import pytest

from engine.core import settings, templates


def test_the_sign_in_link_says_what_it_said_before():
    from engine.desk import router

    assert router.link_words("https://site.test/parent", "tok") == (
        "Open your family's page: https://site.test/parent?token=tok\nThe link works once, for 10 minutes."
    )
    edited = {**templates.seeded("sign_in_link.whatsapp"), "body": "Your page: {link}"}
    assert (
        router.link_words("https://site.test/parent", "tok", edited)
        == "Your page: https://site.test/parent?token=tok"
    )


def test_the_late_ticket_email_reads_the_schools_template():
    from engine.desk import escalate

    t = {"id": "abc", "level": 3, "level_label": "Soon", "type_label": None, "class_label": None}
    subject, body = escalate.alert(t, 5, 1, None)
    assert subject == "Level 3 parent ticket waiting 5 min"
    assert body == (
        "A level 3 (Soon) parent ticket has had no reply for 5 min past its deadline.\n"
        "Type: not sorted yet\nClass: the office's\nReminder: 1\n"
    )
    edited = {**templates.seeded("ticket_late.email"), "subject": "Late: level {level}"}
    assert escalate.alert(t, 5, 1, None, edited)[0] == "Late: level 3"


@pytest.mark.parametrize(
    ("key", "why", "minutes", "subject"),
    [
        (
            "staff_first_password.email",
            "You have been added to the Cornerstone assessment site as staff. Set your password here:",
            "seven days",
            "Set your Cornerstone password",
        ),
        (
            "staff_reset_password.email",
            "Someone asked to set a new password for your Cornerstone assessment account. Set it here:",
            "an hour",
            "Set a new Cornerstone password",
        ),
    ],
)
def test_the_staff_password_emails_say_what_they_said_before(key: str, why: str, minutes: str, subject: str):
    """The same words as apps/web/lib/password-actions.ts `seeded()` (the web's fallback while the row is missing)."""
    link = "https://site.test/login/link?token=t"
    got = templates.render(templates.seeded(key), {"link": link, "minutes": minutes})
    assert got == (
        subject,
        "\n".join(
            [
                why,
                "",
                link,
                "",
                f"The link works once and runs out in {minutes}.",
                "If you did not ask for this, nothing has changed: ignore this email and tell the educator coordinator.",
                "",
                "Cornerstone assessment — staff only",
            ]
        ),
    )


def test_every_template_says_who_it_goes_to_and_its_sample_fills_it():
    for row in settings.seed("config.json", "config"):
        if not row["key"].startswith(templates.PREFIX):
            continue
        t = row["value"]
        # push: the staff evening note (ADR 0267)
        assert t["to"] in {"Parents", "Staff"} and t["channel"] in {"email", "whatsapp", "push"}
        assert set(t["sample"]) == set(t["fills"]), row["key"]
        subject, body = templates.render(t, t["sample"])
        assert "{" not in body and "{" not in (subject or ""), row["key"]
        assert templates.problems(t, t.get("subject"), t["body"]) == [], row["key"]
