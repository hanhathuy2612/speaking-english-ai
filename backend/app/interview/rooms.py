"""Open practice sessions, kept for a while after their connection drops so the page can continue them.

In memory only: a server restart ends them. See docs/architecture.md, "Nối lại khi mất kết nối".
"""

from __future__ import annotations

import asyncio
import time
from dataclasses import dataclass, field

from app.interview.session import Session
from app.utils.ws import Conn

KEEP_S = 30 * 60  # how long a session waits for its learner


@dataclass
class Room:
    user_id: int
    conn: Conn
    session: Session | None = None
    inputs: int = 0  # messages received from the page, so it knows which ones to send again
    lock: asyncio.Lock = field(default_factory=asyncio.Lock)  # one turn at a time, also across two sockets
    left_at: float | None = None  # when the connection dropped (None: connected)


_rooms: dict[str, Room] = {}


def open_room(user_id: int, conn: Conn) -> Room:
    now = time.monotonic()
    for key, room in list(_rooms.items()):
        if room.left_at is not None and now - room.left_at > KEEP_S:
            del _rooms[key]
    room = _rooms[conn.id] = Room(user_id, conn)
    return room


def find_room(key: object, user_id: int) -> Room | None:
    """The learner's own session; someone else's id finds nothing."""
    room = _rooms.get(key) if isinstance(key, str) else None
    if room is None or room.user_id != user_id or room.session is None:
        return None
    if room.left_at is not None and time.monotonic() - room.left_at > KEEP_S:
        del _rooms[room.conn.id]
        return None
    return room


def leave_room(room: Room, for_good: bool) -> None:
    if for_good or room.session is None:
        _rooms.pop(room.conn.id, None)
    else:
        room.left_at = time.monotonic()
