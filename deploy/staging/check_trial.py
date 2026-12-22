"""Run inside the staging engine after a run by hand (staging.yml), on made-up input only: are the two things a person tries first,
speaking a note and scanning a paper, working on this server? Prints what was heard and read; exit 1 when either gives nothing."""

import sys
import time
from pathlib import Path

import cv2
import numpy as np

from engine.adapters import digits, speech


def heard() -> str:
    clip = Path("/app/data/check_trial.wav")
    try:
        return speech.transcribe(clip.read_bytes(), clip.name, []).transcript.strip()
    except (OSError, speech.SpeechError) as e:
        print(f"::warning::speech to words: {e}")
        return ""


def read() -> str:
    page = np.full((160, 420, 3), 255, np.uint8)
    cv2.putText(page, "42", (120, 115), cv2.FONT_HERSHEY_SIMPLEX, 3, (30, 30, 30), 6)
    try:
        return " ".join(w["text"] for w in digits.read(cv2.imencode(".png", page)[1].tobytes())["words"])
    except digits.ReaderStopped as e:
        print(f"::warning::reading a scan: {e}")
        return ""
    finally:
        digits.stop()


if __name__ == "__main__":
    ok = True
    for what, do in (("speech to words", heard), ("reading a scan", read)):
        t = time.monotonic()
        got = do()
        print(f"{what}: {got!r} in {time.monotonic() - t:.0f} s")
        ok = ok and bool(got)
    sys.exit(0 if ok else 1)
