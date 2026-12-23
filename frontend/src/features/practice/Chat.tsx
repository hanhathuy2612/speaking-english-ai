import { type ReactNode, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import type { SessionSummary, Speech, UnitStatus } from '../../api/types';
import { CheckIcon, SpeakerIcon, UndoIcon } from '../../components/Icons';
import { ReplayButton } from '../../components/ReplayButton';
import { Chip, type Tone } from '../../components/ui';
import { unitLink } from '../../lib/roadmap';
import type { ChatItem, InterviewState } from './useInterview';

/** One short line ("15 từ · 121 từ/phút"); tap it for every number. */
function SpeechChips({ speech }: { speech: Speech }) {
  const [open, setOpen] = useState(false);
  if (!speech?.words) return null;
  const parts = [`${speech.words} từ`];
  if (speech.wpm_speaking != null) parts.push(`${speech.wpm_speaking} từ/phút`);
  if (speech.long_pauses > 0) parts.push(`${speech.long_pauses} lần ngắt dài`);
  const details: string[] = [];
  if (speech.wpm == null) details.push('Câu ngắn, chưa tính tốc độ');
  else {
    details.push(`Khi nói ${speech.wpm_speaking} từ/phút`);
    // Only differs from the speaking rate when there were pauses.
    if (speech.wpm !== speech.wpm_speaking) details.push(`Tính cả ngắt ${speech.wpm} từ/phút`);
  }
  details.push(`${speech.long_pauses} lần ngắt dài`);
  return (
    <>
      <button
        type="button"
        className={`chip chip-btn${speech.long_pauses > 2 ? ' chip-warning' : ''}`}
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
      >
        {parts.join(' · ')}
      </button>
      {speech.low_conf.length > 0 && <Chip tone="warning">Máy nghe chưa chắc: {speech.low_conf.join(', ')}</Chip>}
      {open && details.map((d) => <Chip key={d}>{d}</Chip>)}
    </>
  );
}

function Message({
  item,
  partner,
  onUndo,
  onReplay,
}: {
  item: Extract<ChatItem, { kind: 'ai' | 'me' }>;
  partner: string;
  onUndo?: () => void;
  onReplay?: (urls: string[]) => void;
}) {
  const me = item.kind === 'me';
  return (
    <div className={`msg ${item.kind}${me && item.unclear ? ' unclear' : ''}`}>
      {!me && (
        <div className="avatar" aria-hidden>
          AI
        </div>
      )}
      <div className="msg-body">
        <div className="who">{me ? 'Bạn' : partner}</div>
        <div className="bubble">{item.text}</div>
        {!me && item.audio.length > 0 && (
          <div className="meta">
            <button
              type="button"
              className="btn btn-ghost replay"
              onClick={() => onReplay?.(item.audio)}
              disabled={!onReplay}
              aria-label={`Nghe lại lời ${partner.toLowerCase()}`}
            >
              <SpeakerIcon size={14} />
              Nghe lại
            </button>
          </div>
        )}
        {me && (
          <div className="meta">
            {item.unclear && (
              <Chip tone="warning">
                {item.unclear === 'not_english'
                  ? 'Chưa phải tiếng Anh, AI chưa trả lời'
                  : 'Máy nghe chưa rõ, AI chưa trả lời'}
              </Chip>
            )}
            <ReplayButton src={item.audio} />
            {onUndo && (
              <button type="button" className="btn btn-ghost btn-sm undo-btn" onClick={onUndo}>
                <UndoIcon />
                Máy nghe sai, nói lại
              </button>
            )}
            <SpeechChips speech={item.speech} />
          </div>
        )}
      </div>
    </div>
  );
}

/** Keeps the place of a message that is on its way, so the wait shows where the answer will be. */
function Waiting({ who, partner }: { who: 'me' | 'ai'; partner: string }) {
  return (
    <div className={`msg ${who} waiting`}>
      {who === 'ai' && (
        <div className="avatar" aria-hidden>
          AI
        </div>
      )}
      <div className="msg-body">
        <div className="who">{who === 'me' ? 'Bạn' : partner}</div>
        {/* The status line already says this to screen readers. */}
        <div className="bubble dots" aria-hidden>
          <span />
          <span />
          <span />
        </div>
      </div>
    </div>
  );
}

type End = { next: UnitStatus | null; unitId: string; onOpenUnit: (id: string) => void; onRestart: () => void };

function SummaryCard({ s, next, unitId, onOpenUnit, onRestart }: { s: SessionSummary } & End) {
  const stats: [string, string][] = [
    [`${s.questions}`, `câu hỏi, trong ${s.turns} lượt`],
    [`${s.phrases_used.length}/${s.phrases_used.length + s.phrases_missed.length}`, 'mẫu câu đã dùng'],
  ];
  if (s.wpm != null) stats.push([`${s.wpm_speaking}`, 'từ/phút khi nói']);
  if (s.spoken_turns) stats.push([`${s.long_pauses}`, `lần ngắt dài / ${s.spoken_turns} lượt nói`]);
  const row = (label: string, items: string[], tone: Tone) =>
    items.length > 0 && (
      <div className="summary-row">
        <p className="eyebrow">{label}</p>
        <div className="chips">
          {items.map((t) => (
            <Chip key={t} tone={tone}>
              {t}
            </Chip>
          ))}
        </div>
      </div>
    );
  return (
    <section className="card summary">
      <h2>
        <span style={{ color: 'var(--success)', display: 'inline-flex' }}>
          <CheckIcon size={18} width={2.5} />
        </span>
        <span>Tổng kết phiên</span>
      </h2>
      <div className="stats">
        {stats.map(([value, label]) => (
          <div className="stat" key={label}>
            <div className="stat-value">{value}</div>
            <div className="stat-label">{label}</div>
          </div>
        ))}
      </div>
      {row('Đã dùng', s.phrases_used, 'success')}
      {row('Chưa dùng', s.phrases_missed, '')}
      <div className="summary-actions">
        {s.session_id != null && (
          <Link className="btn btn-sm btn-primary" to={`/review?session=${s.session_id}`}>
            Ôn lỗi của buổi này
          </Link>
        )}
        {next &&
          (next.lesson ? (
            <Link className="btn btn-sm" to={unitLink(next)}>
              {/* The same unit is still next when only its lesson is missing. */}
              {next.id === unitId ? 'Học bài giảng để hoàn thành bài này' : `Bài tiếp theo: ${next.title}`}
            </Link>
          ) : (
            next.id !== unitId && (
              <button className="btn btn-sm" onClick={() => onOpenUnit(next.id)}>
                Bài tiếp theo: {next.title}
              </button>
            )
          ))}
        <button className="btn btn-sm" onClick={onRestart}>
          Tập lại bài này
        </button>
        <Link className="btn btn-sm" to="/history">
          Xem tiến bộ qua các buổi
        </Link>
      </div>
    </section>
  );
}

/**
 * The conversation. `tail` (the coach card) follows the last message and scrolls with it, so it never
 * covers the conversation on a phone; `tailKey` changes when the tail grows, to scroll it into view.
 */
export function Chat({
  items,
  partner,
  waiting,
  onUndo,
  onReplay,
  tail,
  tailKey,
  tailResult,
  ...end
}: {
  items: ChatItem[];
  partner: string;
  waiting: InterviewState['waiting'];
  onUndo?: () => void;
  onReplay?: (urls: string[]) => void;
  tail?: ReactNode;
  tailKey?: string;
  tailResult?: boolean; // it shows a result the learner just asked for: scroll down to it
} & End) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const chat = ref.current;
    if (!chat) return;
    // To the end, except when the coach card just came and is tall (phones): the question to answer stays
    // on screen above it.
    const ask = tail && !tailResult ? [...chat.querySelectorAll<HTMLElement>('.msg.ai')].at(-1) : undefined;
    const end = chat.scrollHeight - chat.clientHeight;
    chat.scrollTo({ top: ask ? Math.min(end, ask.offsetTop - chat.offsetTop - 12) : end });
  }, [items, waiting, tailKey]); // tail is a new element every render, tailKey says when it changed
  // "Máy nghe sai, nói lại" belongs to the last accepted answer: that is the one undo removes.
  const lastMe = onUndo ? items.findLast((it) => it.kind === 'me' && !it.unclear) : undefined;
  return (
    <div className="chat" ref={ref}>
      <div className="chat-log" aria-live="polite">
        {items.map((it) =>
          it.kind === 'summary' ? (
            <SummaryCard key={it.id} s={it.summary} {...end} />
          ) : (
            <Message
              key={it.id}
              item={it}
              partner={partner}
              onUndo={it === lastMe ? onUndo : undefined}
              onReplay={onReplay}
            />
          ),
        )}
        {waiting && <Waiting who={waiting} partner={partner} />}
      </div>
      {tail}
    </div>
  );
}
