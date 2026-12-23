import { type ReactNode, useEffect, useRef } from 'react';
import { Link } from 'react-router';
import type { SessionSummary, Speech, UnitInfo, UnitStatus } from '../../api/types';
import { BookIcon, SpeakerIcon, UndoIcon } from '../../components/Icons';
import { ReplayButton } from '../../components/ReplayButton';
import { Rhythm } from '../../components/Rhythm';
import { Chip } from '../../components/ui';
import { beatsLength } from '../../lib/rhythm';
import { unitLink } from '../../lib/roadmap';
import { NoteText } from './CoachCard';
import { Phrases } from './Sidebar';
import type { ChatItem, InterviewState } from './useInterview';

type Me = Extract<ChatItem, { kind: 'me' }>;
type Ai = Extract<ChatItem, { kind: 'ai' }>;

/** "15 từ, 121 từ/phút khi nói, 1 lần ngắt dài": the numbers under the strip. */
function speechLine(s: Speech): string {
  const parts = [`${s.words} từ`];
  if (s.wpm_speaking == null) parts.push('câu ngắn, chưa tính tốc độ');
  else {
    // The rate with the pauses only differs when there were pauses.
    const withPauses = s.wpm !== s.wpm_speaking ? ` (${s.wpm} nếu tính cả lúc ngắt)` : '';
    parts.push(`${s.wpm_speaking} từ/phút khi nói${withPauses}`);
  }
  parts.push(`${s.long_pauses} lần ngắt dài`);
  return parts.join(', ');
}

const MIN_SPAN = 12; // seconds a full-width strip stands for, unless an answer of this session was longer
const spanOf = (items: ChatItem[]) =>
  Math.max(MIN_SPAN, ...items.map((it) => (it.kind === 'me' ? beatsLength(it.speech?.beats ?? []) : 0)));

function Asked({ item, partner, onReplay }: { item: Ai; partner: string; onReplay?: (urls: string[]) => void }) {
  return (
    <div className="asked">
      <p className="who-them">{partner}</p>
      <p lang="en">{item.text}</p>
      {item.audio.length > 0 && (
        <button
          type="button"
          className="icon-btn sm"
          onClick={() => onReplay?.(item.audio)}
          disabled={!onReplay}
          aria-label={`Nghe lại lời ${partner.toLowerCase()}`}
        >
          <SpeakerIcon size={18} />
        </button>
      )}
    </div>
  );
}

function Answer({ item, span, onUndo, note }: { item: Me; span: number; onUndo?: () => void; note?: ReactNode }) {
  return (
    <div className={`answer${item.unclear ? ' unclear' : ''}`} data-answer>
      <p className="who-you">Bạn nói</p>
      <p className="said" lang="en">
        {item.text}
      </p>
      {item.unclear && (
        <p>
          <Chip tone="warning">
            {item.unclear === 'not_english'
              ? 'Chưa phải tiếng Anh, AI chưa trả lời'
              : 'Máy nghe chưa rõ, AI chưa trả lời'}
          </Chip>
        </p>
      )}
      {item.speech?.words > 0 && (
        <>
          <Rhythm beats={item.speech.beats} span={span} />
          <p className="muted small">{speechLine(item.speech)}</p>
        </>
      )}
      {item.speech?.low_conf?.length > 0 && (
        <p className="small">
          Máy nghe chưa chắc: <span lang="en">{item.speech.low_conf.join(', ')}</span>
        </p>
      )}
      {(item.audio || onUndo) && (
        <div className="answer-actions">
          <ReplayButton src={item.audio} label="Nghe lại" />
          {onUndo && (
            <button type="button" className="btn btn-ghost btn-sm" onClick={onUndo}>
              <UndoIcon size={18} />
              Máy nghe sai, nói lại
            </button>
          )}
        </div>
      )}
      {note}
    </div>
  );
}

type End = { next: UnitStatus | null; unitId: string; onOpenUnit: (id: string) => void; onRestart: () => void };

function Summary({ s, answers, next, unitId, onOpenUnit, onRestart }: { s: SessionSummary; answers: Me[] } & End) {
  const stats: [string, string][] = [
    [`${s.questions}`, `câu hỏi, trong ${s.turns} lượt`],
    [`${s.phrases_used.length}/${s.phrases_used.length + s.phrases_missed.length}`, 'mẫu câu đã dùng'],
  ];
  if (s.wpm != null) stats.push([`${s.wpm_speaking}`, 'từ/phút khi nói']);
  if (s.spoken_turns) stats.push([`${s.long_pauses}`, `lần ngắt dài, ${s.spoken_turns} lượt nói`]);
  const phrases = [...s.phrases_used, ...s.phrases_missed].map((say) => ({ say }));
  const strips = answers.filter((a) => a.speech?.beats?.length);
  const span = spanOf(answers);
  return (
    <section className="summary" data-summary>
      <h2>Tổng kết buổi này</h2>
      <div className="figures">
        {stats.map(([value, label]) => (
          <div key={label}>
            <p className="figure-value">{value}</p>
            <p className="figure-label">{label}</p>
          </div>
        ))}
      </div>
      {strips.length > 0 && (
        <div className="summary-strips">
          {strips.map((a) => (
            <Rhythm key={a.id} beats={a.speech.beats} span={span} />
          ))}
          <p className="strip-note">
            Mỗi hàng là một câu trả lời, mỗi khối là một từ. Chỗ chấm là lúc bạn dừng quá 0,7 giây.
          </p>
        </div>
      )}
      {phrases.length > 0 && (
        <div>
          <h3>Mẫu câu của bài</h3>
          <Phrases phrases={phrases} used={s.phrases_used.map((_, i) => i)} />
        </div>
      )}
      <div className="note-row">
        {s.session_id != null && (
          <Link className="btn btn-primary" to={`/review?session=${s.session_id}`}>
            Ôn lỗi của buổi này
          </Link>
        )}
        {next &&
          (next.lesson ? (
            <Link className="btn" to={unitLink(next)}>
              {/* The same unit is still next when only its lesson is missing. */}
              {next.id === unitId ? 'Học bài giảng để hoàn thành bài này' : `Bài tiếp theo: ${next.title}`}
            </Link>
          ) : (
            next.id !== unitId && (
              <button className="btn" onClick={() => onOpenUnit(next.id)}>
                Bài tiếp theo: {next.title}
              </button>
            )
          ))}
        <button className="btn btn-ghost" onClick={onRestart}>
          Tập lại bài này
        </button>
        <Link className="btn btn-ghost" to="/history">
          Xem tiến bộ
        </Link>
      </div>
    </section>
  );
}

/** Before the first answer: who you talk to, what to use, and the lesson when it was not studied yet. */
function Intro({ unit, lessonFirst }: { unit: UnitInfo; lessonFirst: boolean }) {
  return (
    <section className="intro">
      <div>
        <h1>Bạn nói chuyện với {unit.partner.toLowerCase()}</h1>
        <p className="lead">{unit.goal}</p>
      </div>
      {lessonFirst && (
        <div className="note lesson-first">
          <p>Bài này có bài giảng. Học trước để biết các câu nên dùng khi trả lời.</p>
          <Link className="btn btn-primary" to={`/lesson/${encodeURIComponent(unit.id)}`}>
            <BookIcon size={18} />
            Học bài giảng
          </Link>
        </div>
      )}
      {unit.phrases.length > 0 && (
        <div>
          <h2>Mẫu câu nên dùng trong buổi này</h2>
          <Phrases phrases={unit.phrases} used={[]} />
        </div>
      )}
    </section>
  );
}

/**
 * What was said so far. The question waiting for an answer is not here but in the partner's field below
 * (PracticePage). `coach` is the interactive NOTE card, placed under the last answer; earlier answers keep
 * their NOTE as plain text. `coachKey` changes when the card grows, `hasResult` when it shows a result.
 */
export function Chat({
  unit,
  items,
  lessonFirst,
  hearing,
  lastMeTurn,
  onUndo,
  onReplay,
  coach,
  coachKey,
  hasResult,
  ...end
}: {
  unit: UnitInfo | null;
  items: ChatItem[];
  lessonFirst: boolean;
  hearing: boolean; // the last recording is being transcribed
  lastMeTurn: InterviewState['lastMeTurn'];
  onUndo?: () => void;
  onReplay?: (urls: string[]) => void;
  coach?: (said: string) => ReactNode;
  coachKey: string;
  hasResult: boolean;
} & End) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const chat = ref.current;
    if (!chat) return;
    // The start of what is new: the summary, or whichever comes last of the answers and their results.
    const marks = chat.querySelectorAll<HTMLElement>('[data-answer], [data-result]');
    const summary = hasResult ? null : chat.querySelector<HTMLElement>('[data-summary]');
    const target = summary ?? marks[marks.length - 1];
    const top = target ? target.getBoundingClientRect().top - chat.getBoundingClientRect().top + chat.scrollTop : 0;
    chat.scrollTo({ top: Math.max(0, top - 20) });
  }, [items, hearing, coachKey]); // coach is a new function every render, coachKey says when the card changed

  const answers = items.filter((it): it is Me => it.kind === 'me' && !it.unclear);
  const span = spanOf(items);
  const partner = unit?.partner ?? 'Người phỏng vấn';
  const summary = items.find((it) => it.kind === 'summary');
  return (
    <div className="chat" ref={ref}>
      <div className="chat-log" aria-live="polite">
        {unit && !items.some((it) => it.kind === 'me') && !hearing && <Intro unit={unit} lessonFirst={lessonFirst} />}
        {items.map((it) => {
          if (it.kind === 'summary') return null; // last, below: the closing words may still arrive after it
          if (it.kind === 'ai') return <Asked key={it.id} item={it} partner={partner} onReplay={onReplay} />;
          const last = it.turn === lastMeTurn;
          const past = it.note && (
            <div className="note">
              <h3>Cách nói tự nhiên hơn</h3>
              <NoteText said={it.text} text={it.note} />
            </div>
          );
          return (
            <Answer
              key={it.id}
              item={it}
              span={span}
              onUndo={last ? onUndo : undefined}
              note={last && coach ? coach(it.text) : past}
            />
          );
        })}
        {hearing && (
          <div className="answer" data-answer aria-hidden>
            <p className="who-you">Bạn nói</p>
            <p className="said waiting-dots">…</p>
          </div>
        )}
        {summary?.kind === 'summary' && <Summary s={summary.summary} answers={answers} {...end} />}
      </div>
    </div>
  );
}
