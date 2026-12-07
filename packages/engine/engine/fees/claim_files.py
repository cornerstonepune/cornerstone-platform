"""Where a payment claim's screenshot is kept (SO-care frame 6, ticket #1136; ADR 0169): the engine box's own disk,
under the gitignored `data/` folder, as a money claim's bill (`data/receipts`) and a lesson's photo (`data/voice`) are.

The file is named by the claim's `screenshot_id` alone, `data/claims/<screenshot id>.<ext>`: no name, no family, no
reference in the path. Only the id is in the database (`pii.payment_claim.screenshot_id`). The file never enters git
(`.gitignore` holds `data/`), a log, an error's words or a URL. The office reads it through the engine (#1137).

A claim is filed first (`pii.parent_claim_payment`, by the site); its screenshot follows. A claim whose file never
arrived still stands: the office checks it against the bank by its reference."""

import uuid
from pathlib import Path

from engine.core import db

ROOT = db.REPO_ROOT / "data" / "claims"
TYPES = {".jpg", ".png", ".webp", ".heic", ".pdf"}  # ".jpeg" is kept as ".jpg"
MOST = 5 * 2**20  # "one image, under 5 MB" (SO-care frame 6)


class Refused(Exception):
    """A screenshot not kept, with words that name no file, family or reference, and the HTTP code."""

    def __init__(self, words: str, status: int = 422):
        super().__init__(words)
        self.status = status


def is_photo_or_pdf(data: bytes) -> bool:
    """A JPEG, PNG, WebP, HEIC or PDF by its first bytes: a file named .png that is something else is refused."""
    raise NotImplementedError


def path_of(screenshot_id: uuid.UUID, ext: str) -> Path:
    """`ROOT/<screenshot id><ext>`; an ending not in TYPES (after ".jpeg" → ".jpg") is refused (415)."""
    raise NotImplementedError


def keep(conn: db.Conn, claim_id: uuid.UUID, data: bytes, ext: str) -> None:
    """Keeps one claim's screenshot at `path_of(<the claim's screenshot_id>, ext)`, reading ROOT when called. Refused: no
    such claim (404); the claim already has its file, under any ending (409, never overwritten); over MOST (413); empty,
    or not a photo or a PDF by its ending or its first bytes (415)."""
    raise NotImplementedError
