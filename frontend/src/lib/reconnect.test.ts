import { expect, test } from 'vitest';
import { reconnectDelay, unsent } from './reconnect';

test('only messages the server did not get are sent again, in order', () => {
  const outbox = [
    { n: 3, msg: { type: 'undo' as const } },
    { n: 4, msg: { type: 'retell' as const } },
    { n: 5, msg: { type: 'text' as const, text: 'hi' } },
  ];
  expect(unsent(outbox, 3).map((o) => o.n)).toEqual([4, 5]);
  expect(unsent(outbox, 5)).toEqual([]);
});

test('reconnecting starts quickly and backs off to 8 seconds', () => {
  expect([0, 1, 4, 10].map(reconnectDelay)).toEqual([500, 1000, 8000, 8000]);
});
