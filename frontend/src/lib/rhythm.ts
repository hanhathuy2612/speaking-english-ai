import type { Beat } from '../api/types';

/** Same limit as LONG_PAUSE_S in backend/app/utils/parsing.py: longer than this counts as a long pause. */
export const LONG_PAUSE_S = 0.7;
const MIN_WORD_S = 0.08; // Whisper gives some short words no length at all; they still need a visible block

export type Segment = { kind: 'word' | 'pause'; seconds: number };

/** What the rhythm strip draws: one block per word, one dotted stretch per long pause. */
export function segments(beats: Beat[], from = 0): Segment[] {
  const out: Segment[] = [];
  let end = from;
  for (const [s, e] of beats) {
    if (s - end > LONG_PAUSE_S) out.push({ kind: 'pause', seconds: s - end });
    out.push({ kind: 'word', seconds: Math.max(e - s, MIN_WORD_S) });
    end = Math.max(end, e);
  }
  return out;
}

/** Whole stretches of speech between long pauses, for talks too long to draw word by word. */
export function stretches(beats: Beat[]): Segment[] {
  const merged: Beat[] = [];
  for (const [s, e] of beats) {
    const last = merged.at(-1);
    if (last && s - last[1] <= LONG_PAUSE_S) last[1] = Math.max(last[1], e);
    else merged.push([s, e]);
  }
  return segments(merged);
}

export const beatsLength = (beats: Beat[]) => beats.at(-1)?.[1] ?? 0;

export const longPauses = (beats: Beat[]) => segments(beats).filter((x) => x.kind === 'pause').length;

export type RhythmRow = { from: number; segments: Segment[]; width: number }; // width: 0 to 1, part of `span`

/** A long talk cut into rows of `span` seconds, so 250 words stay readable on a phone. */
export function rhythmRows(beats: Beat[], span: number): RhythmRow[] {
  const rows: RhythmRow[] = [];
  for (let from = 0; from <= beatsLength(beats); from += span) {
    const inRow = beats.filter(([s]) => s >= from && s < from + span);
    const end = inRow.at(-1)?.[1] ?? from;
    rows.push({ from, segments: segments(inRow, from), width: Math.min(1, (end - from) / span) });
  }
  return rows;
}

const QUIET_START = 0.004; // first guess of the background noise (RMS)
const ABOVE_NOISE = 2.5;

export type LiveState = { noise: number; segments: Segment[]; quiet: number };
export const liveStart: LiveState = { noise: QUIET_START, segments: [], quiet: 0 };

/**
 * The strip while recording: `level` is the loudness (RMS) of the last `dt` seconds. It cannot know words
 * yet, so a block is a stretch of voice between two short silences. The voice limit follows the background
 * noise: phone microphones record without auto gain here and are quiet (hooks/useMic.ts).
 */
export function pushLevel(state: LiveState, level: number, dt: number): LiveState {
  const noise = level < state.noise ? level : state.noise * 0.995 + level * 0.005;
  const last = state.segments.at(-1);
  if (level < Math.max(noise * ABOVE_NOISE, 0.002)) {
    const quiet = state.quiet + dt;
    if (!last || quiet <= LONG_PAUSE_S) return { noise, segments: state.segments, quiet };
    const pause: Segment = { kind: 'pause', seconds: quiet };
    const before = last.kind === 'pause' ? state.segments.slice(0, -1) : state.segments;
    return { noise, segments: [...before, pause], quiet };
  }
  // A syllable follows without a break: the same block grows, up to about the length of a long word.
  if (last?.kind === 'word' && state.quiet === 0 && last.seconds < 0.6) {
    const grown: Segment = { kind: 'word', seconds: last.seconds + dt };
    return { noise, segments: [...state.segments.slice(0, -1), grown], quiet: 0 };
  }
  return { noise, segments: [...state.segments, { kind: 'word', seconds: dt }], quiet: 0 };
}
