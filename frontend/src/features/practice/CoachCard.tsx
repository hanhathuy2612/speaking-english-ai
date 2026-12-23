import type { ReactNode } from 'react';
import type { AnswerStep, RetellResult as RetellData, ShadowResult as ShadowData, Speech } from '../../api/types';
import { CheckIcon, MicIcon, SpeakerIcon, StopIcon } from '../../components/Icons';
import { ReplayButton } from '../../components/ReplayButton';
import { Rhythm } from '../../components/Rhythm';
import { Chip } from '../../components/ui';
import { WordDiff } from '../../components/WordDiff';
import type { MicPhase } from '../../hooks/useMic';
import { markNew } from '../../lib/note';
import type { WithAudio } from '../../lib/replay';
import { beatsLength } from '../../lib/rhythm';

type Result = WithAudio<ShadowData>;
type Retell = WithAudio<RetellData>;

/** The better sentence, with the words that differ from what was said marked. */
export function NoteText({ said, text }: { said: string; text: string }) {
  return (
    <p className="note-text" lang="en">
      {markNew(said, text).map((p, i) => (
        <span key={i}>
          {i > 0 && ' '}
          {p.isNew ? <mark>{p.text}</mark> : p.text}
        </span>
      ))}
    </p>
  );
}

/** This attempt above the first answer, both strips on the same scale. */
function Compared({ now, first }: { now: Speech; first: Speech | null }) {
  const span = Math.max(beatsLength(now.beats ?? []), beatsLength(first?.beats ?? []));
  const pauses = (s: Speech) => `${s.long_pauses} lần ngắt dài`;
  const rate = (s: Speech) => (s.wpm_speaking == null ? null : `${s.wpm_speaking} từ/phút khi nói`);
  const line = (s: Speech) => [`${s.words} từ`, rate(s), pauses(s)].filter(Boolean).join(', ');
  const row = (label: string, s: Speech): ReactNode => (
    <div className="compared">
      <p>
        <b>{label}:</b> {line(s)}
      </p>
      <Rhythm beats={s.beats} span={span} />
    </div>
  );
  return (
    <>
      {first && row('Lần đầu', first)}
      {row('Vừa rồi', now)}
    </>
  );
}

/** Word-by-word result of reading the NOTE aloud (docs/features/shadowing.md). */
function ShadowResult({ r }: { r: Result }) {
  const { correct, total, accuracy, items } = r.compare;
  const pct = Math.round(accuracy * 100);
  return (
    <div className="note-part" data-result aria-live="polite">
      <div className="note-row">
        <h3>Bạn vừa đọc lại</h3>
        <Chip tone={pct >= 90 ? 'success' : 'warning'}>
          {correct === total ? `Đúng hết ${total}/${total} từ` : `Đúng ${correct}/${total} từ (${pct}%)`}
        </Chip>
      </div>
      <WordDiff items={items} />
      {correct !== total && (
        <p className="muted small">
          Gạch chân: máy nghe thành từ khác, chữ nhỏ bên dưới. Gạch ngang: máy không nghe thấy. Dấu +: bạn nói thêm.
        </p>
      )}
      <Compared now={r.speech} first={r.original} />
      <ReplayButton src={r.audio} />
    </div>
  );
}

/** What to add for a longer answer: hint, English starter, and whether it was already said. */
function Steps({ steps }: { steps: AnswerStep[] }) {
  return (
    <ol className="step-list">
      {steps.map((st) => (
        <li key={st.say}>
          <span className={`tick${st.done ? ' on' : ''}`} aria-hidden>
            <CheckIcon />
          </span>
          <span>
            <span className="muted small">{st.hint}</span>
            <span className="step-say" lang="en">
              {st.say}
            </span>
            {st.done && <span className="sr-only">(đã có)</span>}
          </span>
        </li>
      ))}
    </ol>
  );
}

/** The longer answer next to the first one (docs/features/answer-steps.md). */
function RetellResult({ r }: { r: Retell }) {
  const done = r.steps.filter((st) => st.done).length;
  return (
    <div className="note-part" data-result aria-live="polite">
      <div className="note-row">
        <h3>Bạn vừa trả lời lại</h3>
        <Chip tone={r.speech.words > r.original_words ? 'success' : 'warning'}>
          {r.speech.words} từ, lần đầu {r.original_words}
        </Chip>
        <Chip tone={done === r.steps.length ? 'success' : done ? '' : 'warning'}>
          Đủ {done}/{r.steps.length} ý
        </Chip>
      </div>
      <p className="said" lang="en">
        {r.heard}
      </p>
      <Compared now={r.speech} first={r.original} />
      <ReplayButton src={r.audio} />
    </div>
  );
}

type Mic = { phase: MicPhase; busy: boolean; off: boolean; toggle: () => void }; // off: the session is gone

/**
 * "Nói lại câu này" / "Trả lời lại dài hơn": the tap starts recording right away and the same button
 * becomes the stop (send) button, so the big microphone is not needed.
 */
function SayButton({
  waiting,
  label,
  primary,
  onBegin,
  mic,
}: {
  waiting: boolean;
  label: string;
  primary: boolean;
  onBegin: () => void;
  mic: Mic;
}) {
  const cls = `btn${primary ? ' btn-primary' : ''}`;
  if (waiting && mic.phase === 'recording')
    return (
      <button className="btn btn-rec" onClick={mic.toggle} aria-label="Đang ghi âm, bấm để gửi">
        <StopIcon size={18} />
        Dừng và gửi
      </button>
    );
  const opening = mic.phase === 'opening';
  if (waiting && (opening || mic.phase === 'closing' || mic.busy))
    return (
      <button className={cls} disabled>
        <MicIcon size={18} />
        {opening ? 'Đang mở micro…' : 'Đang chấm…'}
      </button>
    );
  // Not waiting, or waiting without a recording (a too-short take): tap to record.
  return (
    <button className={cls} onClick={onBegin} disabled={mic.off || mic.busy || mic.phase !== 'idle'}>
      <MicIcon size={18} />
      {waiting ? 'Bấm để nói' : label}
    </button>
  );
}

/** The NOTE on the last answer, with everything to do with it: listen, say it, answer again longer. */
export function CoachCard({
  said,
  coach,
  shadow,
  onPlay,
  loading,
  onShadow,
  retell,
  onRetell,
  onCancel,
  mic,
}: {
  said: string; // the answer the note is about
  coach: { text: string; retry: boolean; steps: AnswerStep[] };
  shadow: { waiting: boolean; result: Result | null };
  onPlay: () => void;
  loading: boolean; // the note's audio is on its way
  onShadow: () => void;
  retell: { waiting: boolean; result: Retell | null };
  onRetell: () => void;
  onCancel: () => void;
  mic: Mic;
}) {
  const steps = retell.result?.steps ?? coach.steps;
  const cancel = (
    <button className="btn btn-ghost" onClick={onCancel}>
      Hủy
    </button>
  );
  return (
    <section className="note" data-note>
      <div className="note-row">
        <h3>{coach.retry ? 'Câu mẫu để bạn nói theo' : 'Cách nói tự nhiên hơn'}</h3>
        {coach.retry && <Chip tone="warning">Chưa đủ ý, hãy trả lời lại</Chip>}
      </div>
      <NoteText said={said} text={coach.text} />
      <div className="note-row">
        <button className="btn" onClick={onPlay} disabled={mic.off || loading || mic.phase !== 'idle'}>
          <SpeakerIcon size={18} />
          {loading ? 'Đang tải…' : 'Nghe câu này'}
        </button>
        {/* With steps below, "Trả lời lại dài hơn" is the main action. */}
        <SayButton
          waiting={shadow.waiting}
          label={shadow.result ? 'Nói lại lần nữa' : 'Nói lại câu này'}
          primary={!steps.length}
          onBegin={onShadow}
          mic={mic}
        />
        {shadow.waiting && cancel}
      </div>
      {shadow.result && <ShadowResult r={shadow.result} />}
      {steps.length > 0 && (
        <div className="note-part">
          <h3>Nói dài hơn: trả lời lại và thêm các ý này</h3>
          <Steps steps={steps} />
          <div className="note-row">
            <SayButton
              waiting={retell.waiting}
              label={retell.result ? 'Trả lời lại lần nữa' : 'Trả lời lại dài hơn'}
              primary
              onBegin={onRetell}
              mic={mic}
            />
            {retell.waiting && cancel}
          </div>
        </div>
      )}
      {retell.result && <RetellResult r={retell.result} />}
    </section>
  );
}
