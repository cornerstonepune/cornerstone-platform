"""A question's picture is drawn once, and one at a time (22 Dec 2026: ten browsers at once held the engine for minutes)."""

import threading
import time
from concurrent.futures import ThreadPoolExecutor
from contextlib import contextmanager

from engine.w1_bank import question


def test_pictures_are_drawn_one_at_a_time_and_only_once(monkeypatch):
    running, most, drawings = 0, 0, 0
    count = threading.Lock()

    @contextmanager
    def browser():
        nonlocal running, most, drawings
        with count:
            running, drawings = running + 1, drawings + 1
            most = max(most, running)
        time.sleep(0.02)
        yield _Playwright()
        with count:
            running -= 1

    monkeypatch.setattr(question, "sync_playwright", browser)
    question.drawn.cache_clear()
    try:
        with ThreadPoolExecutor(10) as ten:
            assert set(ten.map(question.drawn, [f"<p>{n}</p>" for n in range(10)])) == {b"png"}
        assert (most, drawings) == (1, 10)
        question.drawn("<p>3</p>")
        assert drawings == 10
    finally:
        question.drawn.cache_clear()


class _Playwright:
    """Stands in for Playwright, its browser, its tab and the block on it."""

    @property
    def chromium(self):
        return self

    def launch(self):
        return self

    def new_page(self, **_):
        return self

    def set_content(self, _):
        pass

    def locator(self, _):
        return self

    def screenshot(self):
        return b"png"

    def close(self):
        pass
