import { useEffect, useState } from 'react';
import type { useMic } from '../hooks/useMic';
import { fmtClock } from '../lib/check';
import { MicIcon, StopIcon } from './Icons';
import { LiveRhythm } from './Rhythm';

type Mic = ReturnType<typeof useMic>;

/**
 * The big microphone button: it says what a tap does ("Bấm để nói", "Dừng và gửi"), so the turn is clear
 * without reading the status line. `off`: not your turn, `label` then says what you are waiting for.
 */
export function MicButton({
  mic,
  label = 'Bấm để nói',
  stopLabel = 'Dừng và gửi',
  off = mic.disabled,
  quiet = false,
}: {
  mic: Mic;
  label?: string;
  stopLabel?: string;
  off?: boolean;
  quiet?: boolean; // a second try: the outlined style, next to a more important button
}) {
  const { phase } = mic;
  const blocked = phase === 'closing' || (phase === 'idle' && off);
  const text =
    phase === 'recording'
      ? stopLabel
      : phase === 'opening'
        ? 'Đang mở micro…'
        : phase === 'closing'
          ? 'Đang gửi…'
          : label;
  const cls = ['mic', phase === 'recording' && 'rec', phase === 'opening' && 'opening', quiet && 'quiet'];
  return (
    <button type="button" className={cls.filter(Boolean).join(' ')} aria-disabled={blocked} {...mic.buttonProps}>
      {phase === 'recording' ? <StopIcon /> : <MicIcon size={24} />}
      <span>{text}</span>
    </button>
  );
}

/** Seconds since this appeared: shown only while recording. */
function Clock() {
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    const start = Date.now();
    const timer = setInterval(() => setSeconds((Date.now() - start) / 1000), 250);
    return () => clearInterval(timer);
  }, []);
  return <span className="clock">{fmtClock(seconds)}</span>;
}

/** Live strip and clock while recording; nothing otherwise. */
export function MicMeter({ mic }: { mic: Mic }) {
  if (mic.phase !== 'recording') return null;
  return (
    <div className="mic-meter">
      <LiveRhythm stream={mic.stream()} />
      <Clock />
    </div>
  );
}
