"""Text-to-speech with edge-tts (MP3). Swap point: changing TTS only touches tts_bytes().

If the new TTS returns WAV/PCM, change the Blob `type` in frontend/src/features/practice/useInterview.ts (currently audio/mpeg).
"""

from __future__ import annotations

import asyncio

import edge_tts

from app.core import config

_cache: dict[tuple[str, str, str], bytes] = {}  # fixed lines (questions, drills...): synthesized once
TIMEOUT_S = 10  # practice room: past this the sentence is shown without a voice
SLOW_RATE = "-30%"  # pronunciation drills: "listen slowly"


async def tts_bytes(text: str, rate: str | None = None, voice: str | None = None) -> bytes:
    out = bytearray()
    stream = edge_tts.Communicate(text, voice or config.TTS_VOICE, rate=rate or config.TTS_RATE)
    async for chunk in stream.stream():
        if chunk["type"] == "audio":
            out.extend(chunk["data"])
    return bytes(out)


async def cached_tts(text: str, rate: str | None = None, voice: str | None = None) -> bytes:
    key = (text, rate or config.TTS_RATE, voice or config.TTS_VOICE)
    if key not in _cache:
        _cache[key] = await tts_bytes(text, rate, voice)
    return _cache[key]


async def try_tts(text: str, cached: bool = False) -> bytes | None:
    """The audio, or None when edge-tts is unreachable: the caller then shows the text without a voice."""
    try:
        return await asyncio.wait_for(cached_tts(text) if cached else tts_bytes(text), TIMEOUT_S) or None
    except Exception as e:  # noqa: BLE001
        print(f"TTS failed: {e!r}")
        return None


async def prewarm(unit: dict) -> None:
    """Pre-synthesize a unit's fixed lines; runs in the background when a unit starts."""
    questions = unit["questions"]
    texts = [q["ask"] for q in questions[1:]] + [unit["closing"]] + [q["simple"] for q in questions]
    for text in texts:
        try:
            await cached_tts(text)
        except Exception:  # noqa: BLE001  (retried on real use)
            pass
