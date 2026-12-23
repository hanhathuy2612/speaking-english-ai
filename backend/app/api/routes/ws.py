"""WebSocket /ws: one practice session, which survives a dropped connection. Protocol: docs/architecture.md."""

from __future__ import annotations

import asyncio
import json
import time
import traceback

from app.core.config import STT_CHECK_LANGUAGE, STT_VOCAB
from app.interview.rooms import Room, find_room, leave_room, open_room
from app.interview.session import Session, progress
from app.interview.retell import handle_retell
from app.interview.shadow import handle_shadow
from app.interview.turn import handle_user_input, start_session
from app.interview.units import units_by_id
from app.services import history, stt, tokens, tts
from app.utils.ws import Conn
from fastapi import APIRouter, WebSocket, WebSocketDisconnect

router = APIRouter()

AUTH_TIMEOUT_S = 10


async def _ws_user(ws: WebSocket) -> dict | None:
    """Browsers cannot set headers on a WebSocket, so the first message carries the access token:
    {"type": "auth", "token": "<jwt>"}."""
    try:
        data = json.loads(await asyncio.wait_for(ws.receive_text(), AUTH_TIMEOUT_S))
    except (asyncio.TimeoutError, ValueError, KeyError, WebSocketDisconnect):
        return None
    if not isinstance(data, dict) or data.get("type") != "auth":
        return None
    return tokens.access_user(data.get("token"))


@router.websocket("/ws")
async def ws_endpoint(ws: WebSocket) -> None:
    await ws.accept()
    user = await _ws_user(ws)
    if not user:
        await ws.close(code=4401, reason="login required")  # the page sends the user to /login
        return
    room: Room | None = None
    code = 1006
    try:
        while True:
            msg = await ws.receive()
            if msg["type"] == "websocket.disconnect":
                code = msg.get("code") or 1006
                break
            data = json.loads(msg["text"]) if msg.get("text") is not None else None
            if data is not None and data.get("type") == "resume":
                room = await _resume(ws, user, data)
                continue
            if room is None:
                room = open_room(user["id"], Conn(ws))
            room.inputs += 1
            async with room.lock:
                await _on_message(room, user, data, msg.get("bytes"))
    except WebSocketDisconnect as e:
        code = e.code
    finally:
        if room and (room.conn.ws is ws or room.conn.ws is None):  # not taken over by a newer connection
            # 1000: the page closed the socket itself (left the practice room), nothing to continue. A lost
            # connection is not 1000 (uvicorn reports it as 1005 or 1006).
            leave_room(room, for_good=room.conn.ws is ws and code == 1000)
            room.conn.ws = None


async def _resume(ws: WebSocket, user: dict, data: dict) -> Room | None:
    """The page lost its connection: continue the same session on this one."""
    room = find_room(data.get("room"), user["id"])
    received = data.get("received")
    if room and isinstance(received, int):
        if await room.conn.attach(ws, received, {"type": "resumed", "ok": True, "inputs": room.inputs}):
            room.left_at = None
            return room
    await ws.send_json({"type": "resumed", "ok": False, "inputs": 0})
    return None


async def _on_message(room: Room, user: dict, data: dict | None, audio: bytes | None) -> None:
    try:
        if data is not None:
            room.session = await _on_text(room.conn, user, room.session, data)
        elif audio is not None and room.session:
            await _on_audio(room.conn, room.session, audio)
    except Exception:  # noqa: BLE001  (database down, ...): end this turn, keep the session
        traceback.print_exc()
        await room.conn.json({"type": "error", "msg": "Máy chủ gặp lỗi ở lượt này, bạn thử lại nhé."})
        await room.conn.json({"type": "turn_done", "can_undo": False})


async def _on_text(conn: Conn, user: dict, session: Session | None, data: dict) -> Session | None:
    kind = data.get("type")
    if kind == "start" and data.get("unit") in units_by_id:
        return await start_session(conn, units_by_id[data["unit"]], user["id"])
    if kind == "text" and session and data.get("text", "").strip():
        session.retell = False  # a typed message is always an interview answer
        await handle_user_input(
            conn, session, data["text"].strip(), [], time.monotonic(), None
        )
    elif kind == "undo" and session:
        if session.prev is not None:
            history.delete_turn(session.last_turn_id)
            session.restore(session.prev)
            session.prev, session.last_turn_id = None, None
            session.retell_base, session.retell = None, False
            history.set_completed(session.history_id, session.done)
            await conn.json({"type": "undone", "used": sorted(session.used)})
            await conn.json(progress(session))
        await conn.json({"type": "turn_done", "can_undo": False})
    elif kind == "shadow" and session and data.get("text", "").strip():
        session.shadow_target = data["text"].strip()  # the next recording is a shadowing attempt
    elif kind == "retell" and session and session.retell_base:
        session.retell = True  # the next recording answers the last question again
    elif kind == "say_it" and data.get("text", "").strip():
        await _say_note(conn, session, data["text"].strip())
    return session


async def _say_note(conn: Conn, session: Session | None, text: str) -> None:
    ready = session.note_audio if session else None
    audio = await ready[1] if ready and ready[0] == text else None  # synthesized when the NOTE was written
    if audio is None:
        audio = await tts.try_tts(text)
    if audio is None:
        await conn.json({"type": "error", "msg": "Chưa tạo được giọng đọc, bạn thử lại sau ít giây."})
        return
    await conn.audio(text, audio, role="model")


async def _on_audio(conn: Conn, session: Session, data: bytes) -> None:
    t0 = time.monotonic()
    await conn.json({"type": "status", "msg": "transcribing"})
    path = stt.save_recording(data)
    # No vocabulary prompt when shadowing: it would bias Whisper towards the reference words
    # and hide exactly the pronunciation mistakes we want to show.
    prompt = "" if session.shadow_target else f"{STT_VOCAB} {session.unit.get('vocab', '')}".strip()
    try:
        check = STT_CHECK_LANGUAGE and not session.shadow_target  # shadowing reads English text
        result = await asyncio.to_thread(stt.transcribe, path, prompt, check)
    except Exception as e:  # noqa: BLE001
        stt.finish_recording(path, None)
        print(f"STT failed: {e}")
        await conn.json({"type": "error", "msg": "Không nhận dạng được bản ghi này, bạn nói lại nhé."})
        await conn.json({"type": "turn_done", "can_undo": False})
        return
    stt.finish_recording(path, result["text"])
    t_stt = time.monotonic()
    print(
        f"STT logprob={result['avg_logprob']} no_speech={result['no_speech']} "
        f"lang={result['language']}: {result['text']}"
    )
    if not result["text"]:
        session.shadow_target, session.retell = None, False
        await conn.json(
            {"type": "error", "msg": "Không nghe rõ, hãy nói lại gần micro hơn."}
        )
        await conn.json({"type": "turn_done", "can_undo": session.prev is not None})
        return
    if session.shadow_target:
        await handle_shadow(conn, session, result, round((t_stt - t0) * 1000))
        return
    if session.retell:
        await handle_retell(conn, session, result, round((t_stt - t0) * 1000))
        return
    result["recording"] = stt.kept_name(path)  # stored with the turn, for "Nghe lại" later
    await handle_user_input(
        conn, session, result["text"], result["words"], t0, t_stt, result
    )
