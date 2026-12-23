import { fmtClock } from '../lib/check';
import { MicIcon, StopIcon } from './Icons';
import { type Status, StatusLine } from './ui';

type Props = {
  recording: boolean;
  disabled: boolean;
  elapsed: number; // seconds since recording started
  goal: number; // seconds: the bar fills up to this
  goalLabel: string; // e.g. "Mục tiêu 2:00", "Tối đa 4:00"
  label?: string; // what a tap starts
  status: Status;
  onToggle: () => void;
  onResend?: () => void; // the last recording was not scored: send it again instead of speaking again
};

/** The learner's field for long answers (speaking check, 4/3/2 rounds): tap to start, tap to stop. */
export function Recorder({
  recording,
  disabled,
  elapsed,
  goal,
  goalLabel,
  label = 'Bắt đầu nói',
  status,
  onToggle,
  onResend,
}: Props) {
  const pct = Math.min(100, (elapsed / goal) * 100);
  return (
    <div className={`you${disabled ? '' : ' live'}`}>
      <div className="recorder-time">
        <StatusLine status={status} />
        <span className="clock">{fmtClock(elapsed)}</span>
      </div>
      <div className="recorder-bar" aria-hidden>
        <span style={{ width: `${pct}%` }} />
      </div>
      {onResend && (
        <button className="mic resend" onClick={onResend}>
          Gửi lại bản ghi vừa rồi
        </button>
      )}
      <div className="mic-row">
        <button
          className={`mic${recording ? ' rec' : onResend ? ' quiet' : ''}`}
          onClick={onToggle}
          disabled={disabled}
        >
          {recording ? <StopIcon /> : <MicIcon size={24} />}
          {recording ? 'Dừng và gửi' : disabled ? 'Đang đo…' : onResend ? 'Nói lại từ đầu' : label}
        </button>
      </div>
      <p className="recorder-hint">{goalLabel}</p>
    </div>
  );
}
