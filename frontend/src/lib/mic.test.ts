import { expect, test } from 'vitest';
import { micProblem } from './mic';

const named = (name: string) => Object.assign(new Error('Permission denied'), { name });

test('a blocked, missing or busy microphone says what to do', () => {
  expect(micProblem(named('NotAllowedError'))).toContain('cho phép micro');
  expect(micProblem(named('NotFoundError'))).toContain('Cắm micro');
  expect(micProblem(named('NotReadableError'))).toContain('ứng dụng khác');
});

test('plain http has no microphone at all', () => {
  expect(micProblem(new TypeError("reading 'getUserMedia'"), false)).toContain('https://');
});

test('anything else keeps its own message', () => {
  expect(micProblem(new Error('boom'))).toBe('boom');
});
