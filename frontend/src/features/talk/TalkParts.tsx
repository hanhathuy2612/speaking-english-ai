import { useEffect, useRef, useState } from 'react';
import type { AnswerStep, StuckPoint } from '../../api/types';
import { CheckIcon } from '../../components/Icons';
import { Chip, type Status } from '../../components/ui';
import { useMic } from '../../hooks/useMic';
import { fmtClock } from '../../lib/check';
import { fmtDate, fmtNum } from '../../lib/format';
import { compareTalks } from '../../lib/talks';
import '../../styles/talk.css';

/** Pieces shared by the talk practice page and learning after a check (docs/features/talk-lessons.md). */

export const MAX_SECONDS = 150; // stop automatically a little after the 2-minute target

/** Tap-to-start / tap-to-stop recording of a long talk, with the elapsed time and an automatic stop. */
export function useTalkRecorder(onRecorded: (blob: Blob) => void, setStatus: (s: Status) => void) {
  const [elapsed, setElapsed] = useState(0);
  const startedAt = useRef(0);
  const mic = useMic({
    spaceKey: false,
    onRecording: () => {
      startedAt.current = Date.now();
      setElapsed(0);
      setStatus({ text: 'Đang ghi âm', state: 'recording' });
    },
    onRecorded,
    onTooShort: () => setStatus({ text: 'Ghi âm quá ngắn, hãy thử lại.', state: 'warn' }),
    onError: (msg) => setStatus({ text: `Không mở được micro: ${msg}`, state: 'error' }),
  });
  useEffect(() => {
    if (!mic.recording) return;
    const id = setInterval(() => {
      const s = (Date.now() - startedAt.current) / 1000;
      setElapsed(s);
      if (s >= MAX_SECONDS) mic.stop();
    }, 250);
    return () => clearInterval(id);
  }, [mic.recording, mic.stop]);
  return { mic, elapsed };
}

type Measured = Parameters<typeof compareTalks>[0];

/** Speed, length and hesitation next to an earlier talk ("lần đầu", "lần trước"). */
export function CompareRows({
  now,
  before,
  beforeLabel,
}: {
  now: Measured;
  before: Measured | null;
  beforeLabel: string;
}) {
  return (
    <ul className="talk-compare">
      {compareTalks(now, before).map((r) => (
        <li key={r.label} className={r.better == null ? '' : r.better ? 'up' : 'down'}>
          <span className="talk-compare-label">{r.label}</span>
          <span className="talk-compare-now">{r.now}</span>
          {r.before != null && (
            <span className="talk-compare-before">
              {beforeLabel} {r.before}
            </span>
          )}
        </li>
      ))}
    </ul>
  );
}

/** Where you hesitated inside a sentence, with a way to go on when the review has one. */
export function StuckList({ points }: { points: StuckPoint[] }) {
  if (!points.length) return <p className="muted">Không có chỗ nào ngập ngừng giữa câu. Tốt lắm!</p>;
  return (
    <ol className="rows stuck-list">
      {points.map((p, i) => (
        <li key={i}>
          <Chip tone="warning">{p.pause_s.toString().replace('.', ',')} giây</Chip>
          <span className="row-main">
            <span lang="en">
              {p.before} <b aria-label="(dừng)">…</b> {p.after}
            </span>
            {p.say && (
              <span className="stuck-say">
                Nói tiếp: <span lang="en">{p.say}</span>
              </span>
            )}
          </span>
        </li>
      ))}
    </ol>
  );
}

/** The five-step frame of a talk; after a talk, the steps you said are ticked. */
export function FrameList({ steps }: { steps: (Omit<AnswerStep, 'done'> & { done?: boolean })[] }) {
  return (
    <ol className="talk-frame">
      {steps.map((st) => (
        <li key={st.say}>
          <span className={`tick${st.done ? ' on' : ''}`} aria-hidden>
            <CheckIcon />
          </span>
          <span className="muted small">
            {st.hint}
            {st.done != null && <span className="sr-only">{st.done ? ': đã nói' : ': chưa nói'}</span>}
          </span>
          <span className="talk-frame-say" lang="en">
            {st.say}
          </span>
        </li>
      ))}
    </ol>
  );
}

/** What the machine heard, folded: it is long. */
export function Heard({ words, text }: { words: number; text: string }) {
  return (
    <details className="heard">
      <summary>Máy nghe được ({words} từ)</summary>
      {text ? <p lang="en">{text}</p> : <p>(không nghe được gì)</p>}
    </details>
  );
}

/** One earlier talk (a check, or a practice talk) in a list. */
export function TalkRow({
  t,
  result,
  all,
}: {
  t: {
    created_at: string;
    prompt: string;
    duration_s: number;
    wpm_speaking: number | null;
    hesitations_per_100: number | null;
  };
  result: string;
  all: boolean;
}) {
  return (
    <li>
      <span className="row-date">{fmtDate(t.created_at)}</span>
      <span className="row-main">
        <span className="row-title" lang="en">
          {t.prompt}
        </span>
        <span className="muted small">
          Nói {fmtClock(t.duration_s)}, {fmtNum(t.wpm_speaking)} từ/phút khi nói, {fmtNum(t.hesitations_per_100)} ngập
          ngừng / 100 từ
        </span>
      </span>
      <Chip tone={all ? 'success' : ''}>{result}</Chip>
    </li>
  );
}
