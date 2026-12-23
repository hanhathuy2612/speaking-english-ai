"""WebSocket wrapper: a sentence's JSON and its audio frame always go out together, and frames survive a
dropped connection (docs/architecture.md, "Nối lại khi mất kết nối")."""

from __future__ import annotations

import asyncio
import secrets
from collections import deque

from fastapi import WebSocket, WebSocketDisconnect

KEPT_FRAMES = 60  # a turn is about 10-15 frames; older ones are only needed by a page that lost several turns


class Conn:
    """The learner's end of a session. The socket behind it can be replaced: a turn that is still running
    when the phone locks or the Wi-Fi drops finishes normally, and attach() sends what was missed."""

    def __init__(self, ws: WebSocket | None) -> None:
        self.id = secrets.token_urlsafe(16)  # sent in "started"; the page resumes with it
        self.ws = ws
        self.lock = asyncio.Lock()
        self.sent = 0  # frames since the session opened, the page counts them too
        self.kept: deque[dict | bytes] = deque(maxlen=KEPT_FRAMES)

    async def json(self, data: dict) -> None:
        async with self.lock:
            await self._frame(data)

    async def audio(self, text: str, audio: bytes | None, role: str = "ai") -> None:
        """One spoken sentence. Without audio (TTS failed) the page still shows the text."""
        async with self.lock:
            await self._frame({"type": "sentence", "text": text, "role": role, "audio": bool(audio)})
            if audio:
                await self._frame(audio)

    async def attach(self, ws: WebSocket, received: int, hello: dict) -> bool:
        """Continue on a new socket: `hello` first, then every frame after the `received` ones the page
        already has. False when those frames are no longer kept."""
        async with self.lock:
            missed = self.sent - received
            if not 0 <= missed <= len(self.kept):
                return False
            old, self.ws = self.ws, ws
            await self._send(hello)
            for frame in list(self.kept)[len(self.kept) - missed :]:
                await self._send(frame)
        if old is not None and old is not ws:
            try:
                await old.close()  # a half-open socket the server had not noticed yet
            except (RuntimeError, WebSocketDisconnect):
                pass
        return True

    async def _frame(self, frame: dict | bytes) -> None:
        self.sent += 1
        self.kept.append(frame)
        await self._send(frame)

    async def _send(self, frame: dict | bytes) -> None:
        if self.ws is None:
            return
        try:
            await (self.ws.send_bytes(frame) if isinstance(frame, bytes) else self.ws.send_json(frame))
        except (RuntimeError, WebSocketDisconnect):
            self.ws = None  # gone: keep the frames until the page comes back
