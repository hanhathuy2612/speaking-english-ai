import { useEffect, useState } from 'react';
import type { Beat } from '../api/types';
import { fmtClock } from '../lib/check';
import {
  beatsLength,
  type LiveState,
  liveStart,
  longPauses,
  pushLevel,
  rhythmRows,
  type Segment,
  segments,
  stretches,
} from '../lib/rhythm';

function Blocks({ items }: { items: Segment[] }) {
  return items.map((x, i) => <i key={i} className={x.kind} style={{ flexGrow: x.seconds }} />);
}

const label = (beats: Beat[]) => `Nhịp nói: ${beats.length} từ, ${longPauses(beats)} lần ngắt dài`;

/**
 * "Vạch nhịp nói": one block per word, as long as the word took, and dots where the speaker stopped for
 * more than 0.7 s. `span` is the number of seconds a full-width strip stands for, so strips next to each
 * other can be compared. `long`: a talk of minutes, one block per stretch of speech instead of per word.
 */
export function Rhythm({ beats, span, long = false }: { beats?: Beat[]; span?: number; long?: boolean }) {
  if (!beats?.length) return null;
  const width = span ? Math.min(1, beatsLength(beats) / span) : 1;
  return (
    <div
      className={`strip${long ? ' dense' : ''}`}
      role="img"
      aria-label={label(beats)}
      style={{ width: `${width * 100}%` }}
    >
      <Blocks items={long ? stretches(beats) : segments(beats)} />
    </div>
  );
}

const ROW_S = 30;

/** The strip of a long talk: one row for every 30 seconds. */
export function LongRhythm({ beats }: { beats?: Beat[] }) {
  if (!beats?.length) return null;
  return (
    <figure className="strip-rows">
      <div role="img" aria-label={label(beats)}>
        {rhythmRows(beats, ROW_S).map((r) => (
          <div key={r.from} className="strip-row">
            <span>{fmtClock(r.from)}</span>
            <div className="strip" style={{ width: `${r.width * 100}%` }}>
              <Blocks items={r.segments} />
            </div>
          </div>
        ))}
      </div>
      <figcaption>Mỗi khối là một từ, mỗi hàng là 30 giây. Chỗ chấm là lúc bạn dừng quá 0,7 giây.</figcaption>
    </figure>
  );
}

const TICK_MS = 100;
const MAX_BLOCKS = 28; // the latest ones, about the width of a phone

/** The strip growing while you speak: shows that the microphone hears you. Only drawn, never stored. */
export function LiveRhythm({ stream }: { stream: MediaStream | null }) {
  const [state, setState] = useState<LiveState>(liveStart);
  useEffect(() => {
    if (!stream) return;
    const ctx = new AudioContext();
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 2048;
    const source = ctx.createMediaStreamSource(stream);
    source.connect(analyser);
    const data = new Float32Array(analyser.fftSize);
    const timer = setInterval(() => {
      if (ctx.state !== 'running') return; // the browser did not allow it: no strip, recording is not affected
      analyser.getFloatTimeDomainData(data);
      const rms = Math.sqrt(data.reduce((sum, x) => sum + x * x, 0) / data.length);
      setState((s) => pushLevel(s, rms, TICK_MS / 1000));
    }, TICK_MS);
    return () => {
      clearInterval(timer);
      source.disconnect();
      void ctx.close();
    };
  }, [stream]);
  return (
    <div className="strip live" aria-hidden>
      {state.segments.slice(-MAX_BLOCKS).map((x, i) => (
        <i key={i} className={x.kind} style={{ width: `${Math.max(3, x.seconds * 28)}px` }} />
      ))}
    </div>
  );
}
