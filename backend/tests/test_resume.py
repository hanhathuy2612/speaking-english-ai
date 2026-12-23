"""A practice session outlives its connection, and a failed voice never hides the text (no real STT/LLM/TTS)."""

from __future__ import annotations

import asyncio

import pytest
from fastapi import WebSocketDisconnect

from app.interview import rooms
from app.interview.rooms import find_room, leave_room, open_room
from app.interview.session import Session
from app.interview.turn import run_turn
from app.services import history, llm, tts
from app.utils.ws import KEPT_FRAMES, Conn


class FakeSocket:
    def __init__(self) -> None:
        self.frames: list = []
        self.alive = True
        self.closed = False

    async def send_json(self, data: dict) -> None:
        if not self.alive:
            raise WebSocketDisconnect(1006)
        self.frames.append(data)

    send_bytes = send_json

    async def close(self) -> None:
        self.closed = True


HELLO = {"type": "resumed", "ok": True, "inputs": 0}


def test_frames_missed_while_offline_are_sent_once_on_the_new_socket():
    async def run():
        first, second = FakeSocket(), FakeSocket()
        conn = Conn(first)
        await conn.json({"n": 1})
        await conn.audio("Hi.", b"mp3")  # two frames: the JSON and its audio
        first.alive = False
        await conn.json({"n": 2})
        await conn.json({"n": 3})
        assert conn.ws is None  # dropped quietly, the turn that is running goes on
        assert await conn.attach(second, 2, HELLO)  # the page got {"n": 1} and the sentence, not its audio
        await conn.json({"n": 4})
        assert second.frames == [HELLO, b"mp3", {"n": 2}, {"n": 3}, {"n": 4}]

    asyncio.run(run())


def test_attach_takes_over_a_half_open_socket_and_refuses_what_it_cannot_replay():
    async def run():
        first, second = FakeSocket(), FakeSocket()
        conn = Conn(first)
        for n in range(KEPT_FRAMES + 5):
            await conn.json({"n": n})
        assert not await conn.attach(second, 2, HELLO)  # too far behind
        assert not await conn.attach(second, conn.sent + 1, HELLO)  # not a count of this session
        assert conn.ws is first and second.frames == []
        assert await conn.attach(second, conn.sent, HELLO)
        assert conn.ws is second and first.closed

    asyncio.run(run())


def test_rooms_belong_to_their_learner_and_expire(monkeypatch):
    monkeypatch.setattr(rooms, "_rooms", {})
    clock = [100.0]
    monkeypatch.setattr(rooms.time, "monotonic", lambda: clock[0])
    room = open_room(1, Conn(None))
    assert find_room(room.conn.id, 1) is None  # nothing started yet
    room.session = Session(unit={})
    assert find_room(room.conn.id, 1) is room
    assert find_room(room.conn.id, 2) is None and find_room(None, 1) is None
    leave_room(room, for_good=False)
    clock[0] += rooms.KEEP_S - 1
    assert find_room(room.conn.id, 1) is room
    clock[0] += 2
    assert find_room(room.conn.id, 1) is None

    left = open_room(1, Conn(None))
    left.session = Session(unit={})
    leave_room(left, for_good=True)
    assert rooms._rooms == {}


UNIT = {
    "id": "u",
    "title": "U",
    "scenario": "A chat.",
    "closing": "Bye.",
    "phrases": [{"say": "I worked on ...", "match": ["i worked on"]}],
    "questions": [
        {"ask": "What do you do?", "simple": "Your job?", "phrases": [0], "steps": []},
        {"ask": "Why do you like it?", "simple": "Why?", "phrases": [0], "steps": []},
    ],
}


@pytest.fixture
def one_turn(monkeypatch):
    """Play one typed answer; returns the frames the page got."""

    async def reply(_messages):
        for part in ("RETRY: no\nSAY: Good. ", "Nice work.\nASK: NEXT\n", "NOTE: I worked on a payment service."):
            yield part

    monkeypatch.setattr(llm, "stream_reply", reply)
    monkeypatch.setattr(history, "start_session", lambda *_: 1)
    monkeypatch.setattr(history, "add_turn", lambda *_: 1)

    def play(voice) -> list:
        monkeypatch.setattr(tts, "tts_bytes", voice)
        monkeypatch.setattr(tts, "_cache", {})

        async def run() -> list:
            sock = FakeSocket()
            s = Session(unit=UNIT, user_id=1, asked="What do you do?")
            await run_turn(Conn(sock), s, "I work on payment service", 0.0, None, {})
            assert s.note_audio is not None
            await s.note_audio[1]
            return sock.frames

        return asyncio.run(run())

    return play


def spoken(frames: list) -> list[str]:
    return [f["text"] for f in frames if isinstance(f, dict) and f["type"] == "sentence"]


SAID = ["Good.", "Nice work.", "Why do you like it?"]


def test_sentences_are_synthesized_together_but_sent_in_order(one_turn):
    running, peak = 0, 0

    async def voice(text, *_):
        nonlocal running, peak
        running += 1
        peak = max(peak, running)
        await asyncio.sleep(0.05 if text == "Good." else 0.01)  # the first one is the slowest
        running -= 1
        return text.encode()

    frames = one_turn(voice)
    assert spoken(frames) == SAID and peak > 1
    assert [f for f in frames if isinstance(f, bytes)] == [t.encode() for t in SAID]


def test_the_question_is_still_shown_when_the_voice_fails(one_turn):
    async def voice(*_):
        raise RuntimeError("unreachable")

    frames = one_turn(voice)
    assert spoken(frames) == SAID
    assert all(f["audio"] is False for f in frames if f["type"] == "sentence")
    assert [f["type"] for f in frames if f["type"] in ("error", "turn_done")] == ["error", "turn_done"]


def test_a_dropped_connection_is_continued_on_a_new_one(mysql, monkeypatch):
    from fastapi.testclient import TestClient

    from app.interview import units as catalog
    from app.main import app
    from app.services import accounts, stt

    async def voice(*_):
        return b"mp3"

    monkeypatch.setattr(tts, "tts_bytes", voice)
    monkeypatch.setattr(stt, "load", lambda: None)
    accounts.create_user("me@example.com", "Me", "password1")
    accounts.create_user("other@example.com", "Other", "password1")
    with TestClient(app) as client:

        def auth(email: str) -> dict:
            r = client.post("/api/auth/login", json={"email": email, "password": "password1"})
            return {"type": "auth", "token": r.json()["access_token"]}

        with client.websocket_connect("/ws") as ws:
            ws.send_json(auth("me@example.com"))
            ws.send_json({"type": "start", "unit": next(iter(catalog.units_by_id))})
            started = ws.receive_json()
            ws.close(code=1005)

        def resume(email: str) -> list:
            with client.websocket_connect("/ws") as ws:
                ws.send_json(auth(email))
                ws.send_json({"type": "resume", "room": started["room"], "received": 1})
                got = [ws.receive_json()]
                if got[0]["ok"]:
                    got += [ws.receive_json(), ws.receive_json(), ws.receive_bytes(), ws.receive_json()]
                ws.close(code=1005)
                return got

        assert resume("other@example.com") == [{"type": "resumed", "ok": False, "inputs": 0}]
        hello, progress, sentence, audio, done = resume("me@example.com")
        assert hello == {"type": "resumed", "ok": True, "inputs": 1}
        assert (progress["type"], sentence["type"], audio, done["type"]) == ("progress", "sentence", b"mp3", "turn_done")
