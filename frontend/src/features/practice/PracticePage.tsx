import { type FormEvent, useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { AppBar } from '../../components/AppBar';
import { BackIcon, BookIcon, KeyboardIcon, SpeakerIcon } from '../../components/Icons';
import { MicButton, MicMeter } from '../../components/MicButton';
import { Sheet } from '../../components/Sheet';
import { type Status, StatusLine } from '../../components/ui';
import { useMic } from '../../hooks/useMic';
import '../../styles/practice.css';
import { Chat } from './Chat';
import { CoachCard } from './CoachCard';
import { Sidebar } from './Sidebar';
import { type ChatItem, useInterview } from './useInterview';

const OPENING: Status = { text: 'Đang mở micro… hãy cho phép nếu trình duyệt hỏi', state: 'busy' };
const RECORDING: Status = { text: 'Đang ghi âm', state: 'recording' };
const SENDING: Status = { text: 'Đang gửi…', state: 'busy' };
const OFFLINE: Status = { text: 'Mất kết nối, đang nối lại… Buổi tập vẫn được giữ.', state: 'warn' };
const LOST: Status = { text: 'Máy chủ không còn giữ buổi này. Bắt đầu lại bài để tập tiếp.', state: 'warn' };

/** The question waiting for an answer: the partner's last message, unless it was answered already. */
function openQuestion(items: ChatItem[]) {
  const i = items.findLastIndex((it) => it.kind === 'ai');
  const answered = items.slice(i + 1).some((it) => it.kind === 'me' && !it.unclear);
  const it = items[i];
  return it?.kind === 'ai' && !answered ? it : null;
}

export function PracticePage() {
  const [params, setParams] = useSearchParams();
  const { state, actions } = useInterview(params.get('unit'));
  const { unit, progress, coach, shadow, retell } = state;
  const saying = shadow.waiting || retell.waiting;
  const finished = !!progress?.done;
  const [typing, setTyping] = useState(false); // the text box is hidden until asked for
  const [goals, setGoals] = useState(false); // narrow screens: goal and phrases open in a bottom sheet
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    document.title = 'Phòng tập nói';
  }, []);

  const mic = useMic({
    // One answer at a time; after the last question only "Nói lại" and "Trả lời lại" still record.
    disabled: state.busy || state.lost || (finished && !saying),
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

  const onTyped = (e: FormEvent) => {
    e.preventDefault();
    const text = input.current?.value.trim();
    if (!text || !input.current || state.busy || state.lost || finished) return;
    actions.sendText(text);
    input.current.value = '';
  };

  const done = progress ? (finished ? progress.n : progress.q - 1) : 0;
  const unitStatus = state.topics.flatMap((t) => t.units).find((u) => u.id === unit?.id);
  const lessonFirst = !!unit?.lesson && unitStatus?.lesson_done === 0;
  const phrases = unit?.phrases ?? [];
  const fresh = !state.items.some((it) => it.kind === 'me');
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

  // While re-saying the note or answering again, the note may be scrolled away: keep the target in sight.
  const target = !coach
    ? null
    : shadow.waiting
      ? { label: 'Đọc lại câu mẫu', lines: [coach.text] }
      : retell.waiting
        ? { label: 'Trả lời lại, thêm các ý', lines: (retell.result?.steps ?? coach.steps).map((st) => st.say) }
        : null;
  useEffect(() => {
    if (saying) setTyping(false); // re-saying is spoken only (a typed message is always an answer)
  }, [saying]);

  // The two fields: the solid one has the turn (docs/features/frontend.md).
  const partner = unit?.partner ?? 'Người phỏng vấn';
  const over = finished && !saying; // nothing left to answer: the summary gets the room
  const question = over ? null : openQuestion(state.items);
  const past = state.items.filter((it) => it !== question);
  const themLive = mic.phase === 'idle' && !state.lost && (state.speaking || state.waiting === 'ai');
  const yourTurn = !state.busy && !state.lost && !!unit;
  // After the last question the fields make room for the summary, unless there is something to say or a problem.
  const showFields = !over || state.lost || status.state === 'warn' || status.state === 'error';
  const problem = state.lost || (!unit && state.status.state === 'error');
  const micLabel = !unit
    ? 'Đang chuẩn bị bài'
    : state.waiting === 'ai'
      ? `Đợi ${partner.toLowerCase()} trả lời`
      : state.busy
        ? 'Đang nghe câu của bạn'
        : 'Bấm để nói';
  const tryPhrase = phrases.find((_, i) => !state.used.includes(i));

  return (
    <>
      <AppBar />
      <div className="room">
        <header className="room-head">
          <Link className="icon-btn" to="/roadmap" aria-label="Về lộ trình">
            <BackIcon />
          </Link>
          <div className="room-title">
            <select
              className="unit-picker"
              lang="en"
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
            <p className="muted small" aria-live="polite">
              {progress && (finished ? `Xong ${progress.n}/${progress.n} câu` : `Câu hỏi ${progress.q}/${progress.n}`)}
            </p>
          </div>
          {unit?.lesson && (
            <Link className="btn lesson-link" to={`/lesson/${encodeURIComponent(unit.id)}`}>
              <BookIcon size={18} />
              Bài giảng
            </Link>
          )}
          {unit && (
            <button className="btn goals-btn" onClick={() => setGoals(true)} aria-haspopup="dialog">
              Mẫu câu {state.used.length}/{phrases.length}
            </button>
          )}
          {progress && (
            <div className="steps-bar" aria-hidden>
              {Array.from({ length: progress.n }, (_, i) => (
                <i key={i} className={i < done ? 'on' : i === done ? 'now' : undefined} />
              ))}
            </div>
          )}
        </header>

        <div className="room-middle">
          <Chat
            unit={unit}
            items={past}
            lessonFirst={lessonFirst}
            hearing={state.waiting === 'me'}
            lastMeTurn={state.lastMeTurn}
            onUndo={state.canUndo && !state.busy && !state.lost && mic.phase === 'idle' ? actions.undo : undefined}
            onReplay={mic.phase === 'idle' ? actions.replay : undefined}
            next={state.next}
            unitId={state.unitId}
            onOpenUnit={openUnit}
            onRestart={() => unit && openUnit(unit.id)}
            hasResult={!!shadow.result || !!retell.result}
            coachKey={coach ? `${coach.text}|${!!shadow.result}|${!!retell.result}` : ''}
            coach={
              coach
                ? (said) => (
                    <CoachCard
                      said={said}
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
                : undefined
            }
          />
          {!fresh && <aside className="room-aside">{sidebar}</aside>}
        </div>

        {showFields && (
          <div className={`duo${over || saying ? ' solo' : ''}`}>
            {!over && !saying && (
              <section className={`them${themLive ? ' live' : ''}`} aria-live="polite">
                <div className="them-who">
                  <span>{partner}</span>
                  {!!question?.audio.length && (
                    <button
                      type="button"
                      className="icon-btn"
                      onClick={() => actions.replay(question.audio)}
                      disabled={mic.phase !== 'idle'}
                      aria-label="Nghe lại câu hỏi"
                    >
                      <SpeakerIcon size={22} />
                    </button>
                  )}
                </div>
                {question ? (
                  <p className="them-line" lang="en">
                    {question.text}
                  </p>
                ) : (
                  <p className="them-line waiting-dots" aria-hidden>
                    …
                  </p>
                )}
              </section>
            )}
            <section className={`you${yourTurn && !over && !themLive ? ' live' : ''}`}>
              <StatusLine status={status} />
              <MicMeter mic={mic} />
              {target && (
                <div className="you-target">
                  <div>
                    <p className="small">{target.label}</p>
                    {target.lines.map((line) => (
                      <p key={line} lang="en">
                        {line}
                      </p>
                    ))}
                  </div>
                  <button className="btn btn-ghost" onClick={cancelSaying}>
                    Hủy
                  </button>
                </div>
              )}
              {!target && yourTurn && !over && tryPhrase && (
                <p className="you-try">
                  Thử dùng: <span lang="en">{tryPhrase.say}</span>
                </p>
              )}
              {typing && !over && !problem && (
                <form className="you-type" onSubmit={onTyped}>
                  <input
                    ref={input}
                    className="input"
                    lang="en"
                    placeholder="Type your answer"
                    autoComplete="off"
                    enterKeyHint="send"
                    aria-label="Gõ câu trả lời"
                  />
                  <button className="btn btn-primary" disabled={state.busy}>
                    Gửi
                  </button>
                </form>
              )}
              {problem ? (
                <div className="mic-row">
                  <button
                    className="mic"
                    onClick={() => (state.lost && unit ? openUnit(unit.id) : void actions.open())}
                  >
                    {state.lost ? 'Bắt đầu lại bài này' : 'Thử lại'}
                  </button>
                </div>
              ) : (
                !over && (
                  <div className="mic-row">
                    <MicButton mic={mic} label={micLabel} />
                    {!saying && (
                      <button
                        className="mic-side"
                        aria-pressed={typing}
                        aria-label="Gõ câu trả lời"
                        title="Gõ câu trả lời"
                        onClick={() => setTyping((t) => !t)}
                      >
                        <KeyboardIcon size={24} />
                      </button>
                    )}
                  </div>
                )
              )}
              {!over && !problem && mic.phase === 'idle' && <p className="key-hint">Hoặc giữ phím Space để nói</p>}
            </section>
          </div>
        )}
      </div>
      <Sheet open={goals} onClose={() => setGoals(false)} title={unit?.title ?? 'Mẫu câu'}>
        {sidebar}
        {unit?.lesson && (
          <Link className="btn sheet-lesson" to={`/lesson/${encodeURIComponent(unit.id)}`}>
            <BookIcon size={18} />
            Xem bài giảng
          </Link>
        )}
      </Sheet>
    </>
  );
}
