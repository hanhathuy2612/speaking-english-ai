import type { ClientMessage } from '../api/types';

/** A message to the practice server and its number in the session, counted from 1. */
export type Outgoing = { n: number; msg: ClientMessage | Blob };

/** What the server has not received yet: it got the first `inputs` messages. */
export const unsent = (outbox: Outgoing[], inputs: number): Outgoing[] => outbox.filter((o) => o.n > inputs);

/** Wait before reconnect attempt `tries` (0-based): 0.5 s, then doubling up to 8 s. */
export const reconnectDelay = (tries: number): number => Math.min(8000, 500 * 2 ** tries);
