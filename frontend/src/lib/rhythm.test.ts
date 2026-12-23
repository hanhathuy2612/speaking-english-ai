import { describe, expect, it } from 'vitest';
import type { Beat } from '../api/types';
import { liveStart, longPauses, pushLevel, rhythmRows, segments, stretches } from './rhythm';

const beats: Beat[] = [
  [0, 0.4],
  [0.5, 0.9],
  [2.1, 2.1], // after a 1.2 s pause; Whisper gave this word no length
];

describe('segments', () => {
  it('draws a block per word and a gap only for pauses over 0.7 s', () => {
    expect(segments(beats).map((x) => x.kind)).toEqual(['word', 'word', 'pause', 'word']);
    expect(segments(beats)[2].seconds).toBeCloseTo(1.2);
    expect(segments(beats)[3].seconds).toBeGreaterThan(0);
    expect(longPauses(beats)).toBe(1);
    expect(segments([])).toEqual([]);
  });
});

describe('stretches', () => {
  it('joins the words between two long pauses', () => {
    const kinds = stretches(beats).map((x) => x.kind);
    expect(kinds).toEqual(['word', 'pause', 'word']);
    expect(stretches(beats)[0].seconds).toBeCloseTo(0.9);
    expect(beats[0]).toEqual([0, 0.4]); // the input is not changed
  });
});

describe('rhythmRows', () => {
  it('cuts a long talk into rows and keeps only the part of a pause that is in the row', () => {
    const rows = rhythmRows([[0, 1], [28, 29], [33, 34]], 30); // prettier-ignore
    expect(rows.map((r) => r.from)).toEqual([0, 30]);
    expect(rows[1].segments).toEqual([
      { kind: 'pause', seconds: 3 },
      { kind: 'word', seconds: 1 },
    ]);
    expect(rows[1].width).toBeCloseTo(4 / 30);
  });
});

describe('pushLevel', () => {
  const run = (levels: number[]) => levels.reduce((s, l) => pushLevel(s, l, 0.1), liveStart);
  const quiet = (n: number) => Array<number>(n).fill(0.001);

  it('starts a new block after a short silence and shows a long one as a pause', () => {
    const s = run([...quiet(3), 0.05, 0.05, ...quiet(2), 0.05, ...quiet(9), 0.05]);
    expect(s.segments.map((x) => x.kind)).toEqual(['word', 'word', 'pause', 'word']);
  });

  it('hears a quiet phone microphone', () => {
    expect(run([...quiet(3), 0.006]).segments).toHaveLength(1);
  });

  it('draws nothing before the first word', () => {
    expect(run(quiet(30)).segments).toEqual([]);
  });
});
