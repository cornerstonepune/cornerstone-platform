"""The walk's three members of staff on a staging school (ADR 0275): founder (the grants a founder holds on live), coordinator and educator
(class teacher of the class with the most children), each signing in with WALK_PASSWORD, made per run by bin/ci-walk.
Works on the made-up school and on the masked copy of live alike; run again, it only resets their passwords.
    DATABASE_URL=… WALK_PASSWORD=… uv run --project packages/engine python deploy/staging/walk_logins.py"""

import os
import sys

from engine.core import db, settings
from engine.core.staff import NODE_DEFAULT_N, give_role, put, staff_hash

FOUNDER = ("coordinator", "head", "owner")  # what a founder holds on live: with fewer, some of their everyday jobs have no door
WALKERS = {  # email: (name, role, the grants held)
    "walk.founder@example.test": ("Walk Founder", "coordinator", FOUNDER),
    "walk.coordinator@example.test": ("Walk Coordinator", "coordinator", ("coordinator",)),
}
EDUCATOR = "walk.educator@example.test"


def main() -> None:
    password = os.environ.get("WALK_PASSWORD", "")
    if len(password) < 10 or "supabase" in os.environ.get("DATABASE_URL", ""):
        sys.exit("WALK_PASSWORD (10+ characters) and a staging database (never Supabase) are needed")
    with db.connect() as conn:
        n = int(settings.threshold(conn, "password.scrypt_n", NODE_DEFAULT_N))
        # Nimish's own staging sign-in, demo.founder: here with a throwaway password (its hash rides in the dump every PR
        # runner fetches); staging.yml sets his real one on the server after each reseed (deploy.sh, demo_founder.hash)
        walkers = {**WALKERS, "demo.founder@example.test": ("Demo Founder", "coordinator", FOUNDER)}
        for email, (name, role, grants) in walkers.items():
            secret = os.urandom(24).hex() if email.startswith("demo.") else password
            put(
                conn,
                {
                    "email": email,
                    "name": name,
                    "role": role,
                    "password": staff_hash(secret, os.urandom(16).hex(), n),
                },
            )
            for held in grants:
                try:
                    give_role(conn, email, held, email)
                except ValueError as e:  # held already, from an earlier run
                    if "already" not in str(e):
                        raise
        # The educator walks as the class teacher of the biggest class, their own grants, timetable and notes: one class
        # holds one class educator, so the walk takes that person's sign-in (on a made-up or masked school, never live).
        teacher = conn.execute(
            "select g.staff_id, sc.label from staff_role_grant g join school_class sc on sc.id = g.school_class_id"
            " join staff s on s.id = g.staff_id and s.active"
            " where g.role_code = 'class_teacher' and (g.valid_to is null or g.valid_to >= current_date)"
            " order by (select count(*) from child_now c where c.active and c.section = sc.label) desc limit 1"
        ).fetchone()
        if teacher is None:
            sys.exit("no class has a class teacher: the educator has no one to walk as")
        conn.execute(  # an earlier run's educator, if the biggest class has another teacher now
            "update pii.staff set email = 'walked.' || staff_id || '@example.test' where email = %s and staff_id <> %s",
            (EDUCATOR, teacher["staff_id"]),
        )
        conn.execute(
            "update pii.staff set email = %s, password_hash = %s where staff_id = %s",
            (EDUCATOR, staff_hash(password, os.urandom(16).hex(), n), teacher["staff_id"]),
        )
        conn.commit()
    print(f"walkers: {', '.join(WALKERS)}, {EDUCATOR} (class teacher of {teacher['label']})")


if __name__ == "__main__":
    main()
