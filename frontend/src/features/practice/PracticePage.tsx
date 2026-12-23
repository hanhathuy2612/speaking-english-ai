import { type KeyboardEvent, useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { AppBar } from '../../components/AppBar';
import { BookIcon, KeyboardIcon, MicIcon, TargetIcon } from '../../components/Icons';
import { Sheet } from '../../components/Sheet';
import { type Status, StatusLine } from '../../components/ui';
import { useMic } from '../../hooks/useMic';
import '../../styles/practice.css';
import { Chat } from './Chat';
import { CoachCard } from './CoachCard';
import { Sidebar } from './Sidebar';
import { useInterview } from './useInterview';

const OPENING: Status = { text: 'Đang mở micro… hãy cho phép nếu trình duyệt hỏi', state: 'busy' };
const RECORDING: Status = { text: 'Đang ghi âm… bấm lần nữa để gửi', state: 'recording' };
const SENDING: Status = { text: 'Đang gửi…', state: 'busy' };
const OFFLINE: Status = { text: 'Mất kết nối, đang nối lại… Buổi tập vẫn được giữ.', state: 'warn' };
const LOST: Status = { text: 'Máy chủ không còn giữ buổi này. Bắt đầu lại bài để tập tiếp.', state: 'warn' };

export function PracticePage() {
  const [params, setParams] = useSearchParams();
  const { state, actions } = useInterview(params.get('unit'));
  const { unit, progress, coach, shadow, retell } = state;
  const saying = shadow.waiting || retell.waiting;
  const [typing, setTyping] = useState(false); // phones: the text box is hidden until asked for
  const [goals, setGoals] = useState(false); // phones: goal and phrases open in a bottom sheet
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    document.title = 'Phòng tập nói';
  }, []);

  const mic = useMic({
    // One answer at a time; after the last question only "Nói lại" and "Trả lời lại" still record.
    disabled: state.busy || state.lost || (!!progress?.done && !saying),
    onStart: () => actions.setQuiet(true),
    onRecorded: actions.sendRecording,
    onTooShort: () => actions.setStatus({ text: 'Ghi âm quá ngắn. Hãy nói hết câu rồi mới bấm dừng.', state: 'warn' }),
    onError: (msg) => actions.setStatus({ text: `Không mở được micro: ${msg}`, state: 'error' }),
  });

  useEffect(() => {
    if (mic.phase === 'idle') actions.setQuiet(false);
  }, [mic.phase]); // only react to the phase; actions is a new object every render

  const status =
    mic.phase === 'recording'
      ? RECORDING
      : mic.phase === 'opening'
        ? OPENING
        : state.lost
          ? LOST
          : state.offline
            ? OFFLINE
            : mic.phase === 'closing'
              ? SENDING
              : state.status;

  useEffect(() => {
    if (typing) input.current?.focus();
  }, [typing]);

  const onTyped = (e: KeyboardEvent<HTMLInputElement>) => {
    const text = e.currentTarget.value.trim();
    if (e.key !== 'Enter' || !text || state.busy || state.lost || progress?.done) return;
    actions.sendText(text);
    e.currentTarget.value = '';
  };

  const micOff = mic.phase === 'closing' || (mic.phase === 'idle' && mic.disabled);
  const done = progress ? (progress.done ? progress.n : progress.q - 1) : 0;
  const unitStatus = state.topics.flatMap((t) => t.units).find((u) => u.id === unit?.id);
  const lessonFirst = !!unit?.lesson && unitStatus?.lesson_done === 0;
  const phrases = unit?.phrases.length ?? 0;
  const sidebar = <Sidebar unit={unit} used={state.used} metrics={state.metrics} conf={state.conf} />;

  // "Nói lại câu này" / "Trả lời lại dài hơn" record right away: one tap instead of that button and then the mic.
  const beginShadow = () => {
    actions.beginShadow();
    if (!mic.recording) void mic.start();
  };
  const beginRetell = () => {
    actions.beginRetell();
    if (!mic.recording) void mic.start();
  };
  // Cancelling drops the recording: sent after the mode is cleared, it would count as a new answer.
  const cancelSaying = () => {
    mic.cancel();
    actions.cancelSaying();
  };
  const openUnit = (id: string) => {
    mic.cancel();
    actions.startUnit(id);
    setParams({ unit: id }, { replace: true }); // reload keeps the same unit
  };

  // While re-saying the note or answering again, the coach card may be scrolled away: keep the target in sight.
  const target = !coach
    ? null
    : shadow.waiting
      ? { label: 'Đọc lại câu mẫu', text: coach.text }
      : retell.waiting
        ? {
            label: 'Trả lời lại, thêm các ý',
            text: (retell.result?.steps ?? coach.steps).map((st) => st.say).join('  ·  '),
          }
        : null;
  useEffect(() => {
    if (saying) setTyping(false); // re-saying is spoken only (a typed message is always an answer)
  }, [saying]);

  return (
    <div className="app">
      <AppBar>
        <select
          className="select"
          aria-label="Chọn bài tập"
          value={state.unitId}
          onChange={(e) => openUnit(e.target.value)}
        >
          {state.topics.map((t) => (
            // Locked stages stay selectable here (e.g. an interview coming up); the roadmap shows the lock.
            <optgroup key={t.id} label={t.locked ? `${t.title} (chưa mở)` : t.title}>
              {t.units.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.done ? '✓ ' : ''}
                  {u.title}
                </option>
              ))}
            </optgroup>
          ))}
        </select>
        {unit?.lesson && (
          <Link className="btn btn-sm lesson-link" to={`/lesson/${encodeURIComponent(unit.id)}`}>
            <BookIcon size={15} />
            Bài giảng
          </Link>
        )}
        <div className={`progress${progress?.done ? ' done' : ''}`}>
          <span className="progress-text" aria-live="polite">
            {progress &&
              (progress.done ? `Hoàn thành ${progress.n}/${progress.n}` : `Câu hỏi ${progress.q}/${progress.n}`)}
          </span>
          <div className="progress-bar" aria-hidden>
            <span style={{ width: progress ? `${(done / progress.n) * 100}%` : 0 }} />
          </div>
          <button
            className={`btn btn-sm goals-btn${phrases && state.used.length === phrases ? ' all' : ''}`}
            onClick={() => setGoals(true)}
            aria-haspopup="dialog"
          >
            <TargetIcon />
            Mẫu câu {state.used.length}/{phrases}
          </button>
        </div>
        {unit?.stt && (
          <span className="chip stt-chip" title="Cấu hình nhận dạng giọng nói đang chạy">
            {unit.stt}
          </span>
        )}
      </AppBar>

      <div className="layout">
        {sidebar}

        <main className="stage">
          {lessonFirst && unit && state.lastMeTurn === null && (
            <div className="card lesson-first">
              <p>Bài này có bài giảng. Học trước để biết các câu nên dùng khi trả lời.</p>
              <Link className="btn btn-sm btn-primary" to={`/lesson/${encodeURIComponent(unit.id)}`}>
                <BookIcon size={15} />
                Học bài giảng
              </Link>
            </div>
          )}
          <Chat
            items={state.items}
            partner={unit?.partner ?? 'Người phỏng vấn'}
            waiting={state.waiting}
            onUndo={state.canUndo && !state.busy && !state.lost && mic.phase === 'idle' ? actions.undo : undefined}
            onReplay={mic.phase === 'idle' ? actions.replay : undefined}
            next={state.next}
            unitId={state.unitId}
            onOpenUnit={openUnit}
            onRestart={() => unit && openUnit(unit.id)}
            tailResult={!!shadow.result || !!retell.result}
            tailKey={coach ? `${coach.text}|${!!shadow.result}|${!!retell.result}` : ''}
            tail={
              coach && (
                <CoachCard
                  coach={coach}
                  shadow={shadow}
                  onPlay={() => actions.playNote(coach.text)}
                  loading={state.noteLoading}
                  onShadow={beginShadow}
                  onCancel={cancelSaying}
                  retell={retell}
                  onRetell={beginRetell}
                  mic={{ phase: mic.phase, busy: state.busy, off: state.lost, toggle: mic.toggle }}
                />
              )
            }
          />

          <div className="dock">
            {target && (
              <div className="dock-target">
                <div className="dock-target-text">
                  <span className="dock-target-label">{target.label}</span>
                  <span>{target.text}</span>
                </div>
                <button className="btn btn-ghost btn-sm" onClick={cancelSaying}>
                  Hủy
                </button>
              </div>
            )}
            {(state.lost || (!unit && state.status.state === 'error')) && (
              <button
                className="btn btn-primary dock-retry"
                onClick={() => (state.lost && unit ? openUnit(unit.id) : void actions.open())}
              >
                {state.lost ? 'Bắt đầu lại bài này' : 'Thử lại'}
              </button>
            )}
            <div className={`composer card${typing ? ' typing' : ''}`}>
              <button
                className="icon-btn kbd-btn"
                aria-pressed={typing}
                aria-label="Gõ câu trả lời"
                onClick={() => setTyping((t) => !t)}
              >
                <KeyboardIcon />
              </button>
              <button
                className={`mic${mic.recording ? ' rec' : mic.phase === 'opening' ? ' opening' : ''}`}
                aria-label={mic.recording ? 'Đang ghi âm, bấm để gửi' : 'Bấm để nói'}
                aria-disabled={micOff}
                {...mic.buttonProps}
              >
                <MicIcon />
              </button>
              <div className="composer-main">
                <input
                  ref={input}
                  className="input"
                  placeholder="Hoặc gõ câu trả lời rồi nhấn Enter"
                  autoComplete="off"
                  enterKeyHint="send"
                  aria-label="Gõ câu trả lời"
                  onKeyDown={onTyped}
                />
                <div className="composer-foot">
                  <StatusLine status={status} />
                  <span className="hint">Bấm micro để nói (hoặc giữ phím Space)</span>
                </div>
              </div>
            </div>
          </div>
        </main>
      </div>

      <Sheet open={goals} onClose={() => setGoals(false)} title={unit?.title ?? 'Bài tập'}>
        {sidebar}
      </Sheet>
    </div>
  );
}
