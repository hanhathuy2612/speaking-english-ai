import { useCallback, useEffect, useRef } from 'react';
import type { ClientMessage, ServerMessage } from '../../api/types';
import { accessToken, AUTH_EXPIRED } from '../../api/http';
import { reconnectDelay, unsent, type Outgoing } from '../../lib/reconnect';

type Options = {
  /** Every frame of the session in order, exactly once: a JSON string, or the MP3 of the sentence before it. */
  onFrame: (frame: string | Blob) => void;
  onOffline: (offline: boolean) => void;
  /** Reconnected, but the server no longer has the session (it restarted, or too long away). */
  onLost: () => void;
};

const KEPT = 8; // messages kept to send again: more than one turn ever needs

/**
 * The practice WebSocket (docs/architecture.md). A dropped connection (phone locked, Wi-Fi changed) is
 * opened again and the session goes on where it was: each side counts what it received, the server
 * repeats the frames we missed and we repeat the messages it missed, so no recording is lost.
 */
export function useSessionSocket(options: Options) {
  const cb = useRef(options);
  cb.current = options;
  const ws = useRef<WebSocket | null>(null);
  const live = useRef(false); // logged in, and the session (if any) is attached to this socket
  const room = useRef<string | null>(null);
  const received = useRef(0);
  const sent = useRef(0);
  const outbox = useRef<Outgoing[]>([]);

  const transmit = (msg: ClientMessage | Blob) => ws.current!.send(msg instanceof Blob ? msg : JSON.stringify(msg));

  /** Send now, or as soon as the connection is back. */
  const send = useCallback((msg: ClientMessage | Blob) => {
    sent.current += 1;
    outbox.current = [...outbox.current, { n: sent.current, msg }].slice(-KEPT);
    if (live.current && ws.current?.readyState === WebSocket.OPEN) transmit(msg);
  }, []);

  useEffect(() => {
    const url = `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`;
    let done = false;
    let tries = 0;
    let timer: number | undefined;

    /** The server knows nothing of us yet: number the waiting messages from 1 and send them all. */
    const fresh = () => {
      room.current = null;
      received.current = 0;
      outbox.current = outbox.current.map(({ msg }, i) => ({ n: i + 1, msg }));
      sent.current = outbox.current.length;
      goLive(0);
    };

    const goLive = (inputs: number) => {
      tries = 0;
      live.current = true;
      cb.current.onOffline(false);
      unsent(outbox.current, inputs).forEach((o) => transmit(o.msg));
    };

    const connect = () => {
      timer = undefined;
      const sock = new WebSocket(url);
      ws.current = sock;
      sock.onopen = async () => {
        // A browser WebSocket cannot carry a header: the token is the first message.
        let token: string | null;
        try {
          token = await accessToken();
        } catch {
          sock.close(); // the token could not be renewed because the network is down again: retry
          return;
        }
        if (sock.readyState !== WebSocket.OPEN) return;
        if (!token) {
          window.dispatchEvent(new Event(AUTH_EXPIRED));
          return;
        }
        sock.send(JSON.stringify({ type: 'auth', token }));
        if (room.current) sock.send(JSON.stringify({ type: 'resume', room: room.current, received: received.current }));
        else fresh();
      };
      sock.onmessage = (e: MessageEvent<string | Blob>) => {
        if (sock !== ws.current) return;
        if (typeof e.data === 'string' && !live.current) {
          const m = JSON.parse(e.data) as ServerMessage; // the first answer after "resume"
          if (m.type !== 'resumed') return;
          if (m.ok) return goLive(m.inputs);
          outbox.current = []; // answers to a session that is gone
          fresh();
          cb.current.onLost();
          return;
        }
        received.current += 1;
        if (typeof e.data === 'string' && !room.current) {
          const m = JSON.parse(e.data) as ServerMessage;
          if (m.type === 'started') room.current = m.room;
        }
        cb.current.onFrame(e.data);
      };
      sock.onclose = (e) => {
        if (done || sock !== ws.current) return;
        live.current = false;
        if (e.code === 4401) {
          window.dispatchEvent(new Event(AUTH_EXPIRED)); // login gone: back to /login
          return;
        }
        cb.current.onOffline(true);
        timer = window.setTimeout(connect, reconnectDelay(tries++));
      };
    };

    /** The phone was unlocked or the network is back: do not sit out the delay. */
    const now = () => {
      if (timer === undefined || document.visibilityState === 'hidden') return;
      clearTimeout(timer);
      connect();
    };

    connect();
    window.addEventListener('online', now);
    document.addEventListener('visibilitychange', now);
    return () => {
      done = true;
      clearTimeout(timer);
      window.removeEventListener('online', now);
      document.removeEventListener('visibilitychange', now);
      ws.current?.close(1000); // left on purpose: the server drops the session
      live.current = false;
      room.current = null;
    };
  }, []);

  return { send };
}
