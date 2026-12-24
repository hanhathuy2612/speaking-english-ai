import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router';
import { api, ApiError, postAudio } from '../../api/http';
import type { LessonData, LessonLine, LessonReading, TalkData } from '../../api/types';
import { AppBar } from '../../components/AppBar';
import { BackIcon, BookIcon, CheckIcon, LockIcon, MicIcon, SpeakerIcon, TranslateIcon } from '../../components/Icons';
import { MicButton, MicMeter } from '../../components/MicButton';
import { ReplayButton } from '../../components/ReplayButton';
import { LoadState } from '../../components/LoadState';
import { Chip, type Status, StatusLine } from '../../components/ui';
import { WordDiff } from '../../components/WordDiff';
import { useLoad } from '../../hooks/useLoad';
import { useMic } from '../../hooks/useMic';
import { useRecordings } from '../../hooks/useRecordings';
import { useTeacherVoice } from '../../hooks/useTeacherVoice';
import { afterReading, sentenceKeys } from '../../lib/lesson';
import type { WithAudio } from '../../lib/replay';
import '../../styles/practice.css';
import '../../styles/lesson.css';

/** What stays readable above the two fields: the teacher's comments and your readings. The sentence being
 * taught is not in here but in the teacher's field. */
type Item =
  | { id: number; kind: 'teacher'; key: string; line: LessonLine; sentence?: number }
  | { id: number; kind: 'reading'; reading: WithAudio<LessonReading> };

/** ready: waiting for "Sẵn sàng"; read: waiting for a reading; busy: checking one; finished: lesson done. */
type Wait = 'ready' | 'read' | 'busy' | 'finished';

let nextId = 1;

/** Where a lesson comes from: a unit (then a role-play) or a talk lesson (then a two-minute practice talk). */
type Mode = { base: string; practice: string; back: string; backLabel: string; part: string; partSub: string };

function modeFor(unitId?: string, talkId?: string): Mode {
  if (talkId) {
    const id = encodeURIComponent(talkId);
    return {
      base: `/api/talks/${id}`,
      practice: `/talk/${id}/practice`,
      back: '/check',
      backLabel: 'Về trang kiểm tra',
      part: 'Luyện nói 2 phút',
      partSub: 'Bước 2: nói 2 phút theo dàn ý',
    };
  }
  const id = encodeURIComponent(unitId ?? '');
  return {
    base: `/api/lessons/${id}`,
    practice: `/?unit=${id}`,
    back: '/roadmap',
    backLabel: 'Về lộ trình',
    part: 'Đóng vai',
    partSub: 'Bước 2: dùng các câu vừa học',
  };
}

/** Lesson part of a unit (docs/features/lesson.md) or a talk lesson (docs/features/talk-lessons.md):
 * overview, then the teacher's lecture. */
export function LessonPage() {
  const { unitId, talkId } = useParams();
  const mode = modeFor(unitId, talkId);
  const [data, setData] = useState<LessonData | TalkData | null>(null);
  const [missing, setMissing] = useState(false);
  const [lecture, setLecture] = useState(false);
  const [items, setItems] = useState<Item[]>([]);
  const [current, setCurrent] = useState('intro'); // key of the line in the teacher's field
  const [wait, setWait] = useState<Wait>('ready');
  const [status, setStatus] = useState<Status>({ text: '', state: '' });
  const sentence = useRef(0); // sentence being taught
  const attempts = useRef(0); // readings of that sentence so far
  const voice = useTeacherVoice(mode.base);
  const keepRecording = useRecordings();
  const chat = useRef<HTMLDivElement>(null);

  const { error, retry } = useLoad(
    useCallback(async () => {
      try {
        setData(await api<LessonData>(mode.base));
      } catch (e) {
        if (!(e instanceof ApiError && e.status === 404)) throw e; // no connection is not "no lesson"
        setMissing(true);
      }
    }, [mode.base]),
  );

  useEffect(() => {
    if (data) document.title = `${data.title} · Bài học`;
  }, [data]);

  useEffect(() => {
    chat.current?.scrollTo({ top: chat.current.scrollHeight, behavior: 'smooth' });
  }, [items]);

  const teacher = (key: string, extra: Partial<Extract<Item, { kind: 'teacher' }>> = {}): Item => ({
    id: nextId++,
    kind: 'teacher',
    key,
    line: data!.lines[key],
    ...extra,
  });

  /** Teach sentence `i`, or finish the lesson after the last one. */
  const teach = (i: number) => {
    const d = data!;
    sentence.current = i;
    attempts.current = 0;
    if (i < d.sentences.length) {
      setCurrent(`s${i}`);
      voice.enqueue(sentenceKeys(i));
      setWait('read');
      setStatus({ text: 'Đến lượt bạn, đọc câu in đậm', state: 'ready' });
      return;
    }
    setCurrent('outro');
    voice.enqueue(['outro']);
    setWait('finished');
    setStatus({ text: `Bạn đã học xong ${d.sentences.length} câu`, state: '' });
    void api<{ finished: number }>(`${mode.base}/finish`, { method: 'POST' })
      .then((r) => setData((x) => (x ? { ...x, finished: r.finished } : x)))
      .catch(() => {});
  };

  const start = () => {
    setLecture(true);
    setItems([]);
    setCurrent('intro');
    setWait('ready');
    setStatus({ text: 'Sẵn sàng thì bắt đầu', state: '' });
    voice.playNow('intro'); // inside the tap: unlocks audio on mobile browsers
  };

  const ready = () => {
    voice.stop();
    voice.enqueue(['vocab']);
    teach(0);
  };

  const onRecorded = async (blob: Blob) => {
    if (wait !== 'read' || !data) return;
    const i = sentence.current;
    setWait('busy');
    setStatus({ text: 'Đang nghe bạn đọc…', state: 'busy' });
    const audio = keepRecording(blob);
    let reading: LessonReading;
    try {
      reading = await postAudio<LessonReading>(`${mode.base}/read/${i}`, blob);
    } catch (e) {
      setWait('read');
      setStatus({ text: `Lỗi: ${e instanceof Error ? e.message : e}`, state: 'error' });
      return;
    }
    if (!reading.heard) {
      setWait('read');
      setStatus({ text: 'Không nghe rõ, hãy đọc lại gần micro hơn.', state: 'warn' });
      return;
    }
    attempts.current += 1;
    const outcome = afterReading(reading.compare.accuracy, attempts.current);
    // The first reading of a sentence is headed by how to use it.
    const taught = attempts.current === 1 ? [teacher(`s${i}`, { sentence: i })] : [];
    setItems((xs) => [
      ...xs,
      ...taught,
      { id: nextId++, kind: 'reading', reading: { ...reading, audio } },
      teacher(outcome),
    ]);
    if (outcome === 'retry') {
      voice.enqueue(['retry', `say${i}`]);
      setWait('read');
      setStatus({ text: 'Nghe lại rồi bấm micro để đọc lần nữa', state: 'ready' });
      return;
    }
    voice.enqueue([outcome]);
    teach(i + 1);
  };

  const mic = useMic({
    onStart: voice.stop,
    onRecorded: (blob) => void onRecorded(blob),
    onTooShort: () => setStatus({ text: 'Ghi âm quá ngắn. Đọc hết câu rồi mới bấm dừng.', state: 'warn' }),
    onError: (msg) => setStatus({ text: `Không mở được micro: ${msg}`, state: 'error' }),
    spaceKey: lecture && wait === 'read',
    disabled: wait !== 'read',
  });

  useEffect(() => {
    if (mic.phase === 'recording') setStatus({ text: 'Đang ghi âm', state: 'recording' });
  }, [mic.phase]);

  if (missing) {
    return (
      <>
        <AppBar />
        <main className="page narrow">
          <h1>{talkId ? 'Không tìm thấy bài giảng này' : 'Bài này chưa có bài giảng'}</h1>
          <div className="chips">
            {!talkId && (
              <Link className="btn btn-primary" to={mode.practice}>
                Vào phần luyện tập
              </Link>
            )}
            <Link className="btn" to={mode.back}>
              {mode.backLabel}
            </Link>
          </div>
        </main>
      </>
    );
  }
  if (!data)
    return (
      <>
        <AppBar />
        <main className="page narrow">
          <LoadState error={error} onRetry={retry} />
        </main>
      </>
    );
  if (!lecture)
    return (
      <>
        <AppBar />
        <Overview data={data} mode={mode} onStart={start} onPlay={voice.playNow} speaking={voice.speaking} />
      </>
    );

  const total = data.sentences.length;
  const step = Math.min(sentence.current, total); // sentences done
  const taught = current.startsWith('s') ? data.sentences[sentence.current] : null;
  const line = data.lines[current];
  const speaking = voice.speaking !== null && mic.phase === 'idle';
  const yourTurn = wait !== 'busy' && !speaking;
  return (
    <>
      <AppBar tabs={false} />
      <div className="room lecture">
        <header className="room-head">
          <button
            className="icon-btn"
            aria-label="Về trang tổng quan bài"
            onClick={() => {
              mic.cancel();
              voice.stop();
              setLecture(false);
            }}
          >
            <BackIcon />
          </button>
          <div className="room-title">
            <p className="lecture-title" lang="en">
              {data.title}
            </p>
            <p className="muted small">Bài học</p>
          </div>
          {wait !== 'ready' && (
            <span className="muted small">
              {wait === 'finished' ? `Xong ${total} câu` : `Câu ${step + 1}/${total}`}
            </span>
          )}
          <div className="steps-bar" aria-hidden>
            {data.sentences.map((x, i) => (
              <i key={x.say} className={i < step ? 'on' : i === step && wait !== 'ready' ? 'now' : undefined} />
            ))}
          </div>
        </header>

        <div className="chat" ref={chat}>
          <div className="chat-log" aria-live="polite">
            <section className="lecture-vocab">
              <h2>Từ vựng của bài</h2>
              <ul>
                {data.vocab.map((w, i) => (
                  <li key={w.word}>
                    <button className="btn btn-ghost" onClick={() => voice.playNow(`w${i}`)} disabled={mic.recording}>
                      <SpeakerIcon size={18} />
                      <span lang="en">{w.word}</span>
                    </button>
                    <span className="muted small">{w.vi}</span>
                  </li>
                ))}
              </ul>
            </section>
            {items.map((it) =>
              it.kind === 'reading' ? (
                <Reading key={it.id} r={it.reading} />
              ) : (
                <TeacherLine key={it.id} item={it} data={data} onPlay={voice.playNow} off={mic.recording} />
              ),
            )}
          </div>
        </div>

        <div className="duo">
          <TeacherField
            key={current}
            line={line}
            sentence={taught}
            live={speaking}
            onPlay={() => voice.playNow(current)}
            off={mic.recording}
          />
          <section className={`you${yourTurn ? ' live' : ''}`}>
            <StatusLine
              status={
                mic.phase === 'opening'
                  ? { text: 'Đang mở micro…', state: 'busy' }
                  : speaking && wait === 'read' && status.state === 'ready'
                    ? { text: 'Nghe giáo viên trước nhé', state: '' }
                    : status
              }
            />
            <MicMeter mic={mic} />
            <div className="mic-row">
              {wait === 'ready' ? (
                <button className="mic" onClick={ready}>
                  Sẵn sàng
                </button>
              ) : wait === 'finished' ? (
                <Link className="mic" to={mode.practice}>
                  <MicIcon size={24} />
                  {talkId ? 'Luyện nói 2 phút' : 'Bắt đầu đóng vai'}
                </Link>
              ) : (
                <MicButton mic={mic} label={wait === 'busy' ? 'Đang nghe câu của bạn' : 'Bấm để đọc'} />
              )}
            </div>
            {wait === 'finished' && (
              <button className="btn btn-ghost" onClick={start}>
                Học lại bài giảng
              </button>
            )}
          </section>
        </div>
      </div>
    </>
  );
}

function TranslateButton({ on, onToggle }: { on: boolean; onToggle: () => void }) {
  return (
    <button
      className="icon-btn"
      aria-label={on ? 'Ẩn bản dịch' : 'Dịch sang tiếng Việt'}
      title={on ? 'Ẩn bản dịch' : 'Dịch sang tiếng Việt'}
      aria-pressed={on}
      onClick={onToggle}
    >
      <TranslateIcon size={20} />
    </button>
  );
}

/** The teacher's side: how a sentence is used, then the sentence to read. */
function TeacherField({
  line,
  sentence,
  live,
  onPlay,
  off,
}: {
  line: LessonLine;
  sentence: LessonData['sentences'][number] | null;
  live: boolean;
  onPlay: () => void;
  off: boolean;
}) {
  const [vi, setVi] = useState(false);
  return (
    <section className={`them${live ? ' live' : ''}`} aria-live="polite">
      <div className="them-who">
        <span>Giáo viên</span>
        <span className="lecture-tools">
          {line.vi && <TranslateButton on={vi} onToggle={() => setVi(!vi)} />}
          <button className="icon-btn" aria-label="Nghe lại câu của giáo viên" onClick={onPlay} disabled={off}>
            <SpeakerIcon size={22} />
          </button>
        </span>
      </div>
      {sentence ? (
        <>
          <p className="lecture-use" lang="en">
            {sentence.use}
          </p>
          <p className="them-line" lang="en">
            <strong>{sentence.say}</strong>
          </p>
        </>
      ) : (
        <p className="them-line" lang="en">
          {line.en}
        </p>
      )}
      {vi && line.vi && <p>{line.vi}</p>}
    </section>
  );
}

/** A teacher line that is over: the sentence that was taught, or the comment on a reading. */
function TeacherLine({
  item,
  data,
  onPlay,
  off,
}: {
  item: Extract<Item, { kind: 'teacher' }>;
  data: LessonData;
  onPlay: (key: string) => void;
  off: boolean;
}) {
  const [vi, setVi] = useState(false);
  const s = item.sentence != null ? data.sentences[item.sentence] : null;
  return (
    <div className={`lecture-past${s ? ' taught' : ''}`}>
      <div>
        {s && <p className="who-them">Câu {item.sentence! + 1}</p>}
        <p lang="en">{s ? s.use : item.line.en}</p>
        {vi && item.line.vi && <p className="small">{item.line.vi}</p>}
      </div>
      {item.line.vi && <TranslateButton on={vi} onToggle={() => setVi(!vi)} />}
      <button
        className="icon-btn"
        aria-label="Nghe lại câu của giáo viên"
        onClick={() => onPlay(item.key)}
        disabled={off}
      >
        <SpeakerIcon size={18} />
      </button>
    </div>
  );
}

function Reading({ r }: { r: WithAudio<LessonReading> }) {
  const { correct, total, accuracy } = r.compare;
  const pct = Math.round(accuracy * 100);
  return (
    <div className="lecture-reading">
      <p className="who-you">Bạn đọc</p>
      <WordDiff items={r.compare.items} />
      <div className="chips">
        <Chip tone={pct >= 80 ? 'success' : 'warning'}>
          {correct === total ? `Đúng hết ${total}/${total} từ` : `Đúng ${correct}/${total} từ`}
        </Chip>
        <ReplayButton src={r.audio} />
      </div>
    </div>
  );
}

function Overview({
  data,
  mode,
  onStart,
  onPlay,
  speaking,
}: {
  data: LessonData | TalkData;
  mode: Mode;
  onStart: () => void;
  onPlay: (key: string) => void;
  speaking: string | null;
}) {
  const learned = data.finished > 0;
  const speaker = (key: string, label: string) => (
    <button className={`icon-btn${speaking === key ? ' on' : ''}`} onClick={() => onPlay(key)} aria-label={label}>
      <SpeakerIcon size={20} />
    </button>
  );
  return (
    <main className="page narrow lesson">
      <div>
        <Link className="btn btn-ghost lesson-back" to={mode.back}>
          <BackIcon />
          {mode.backLabel}
        </Link>
        <h1 lang="en">{data.title}</h1>
        <p className="lead">{data.goal}</p>
        {learned && (
          <Chip tone="success">
            <CheckIcon size={10} /> Đã học bài giảng
          </Chip>
        )}
      </div>

      <div className="lesson-parts">
        <button className="lesson-part them live" onClick={onStart}>
          <BookIcon size={26} />
          <span>
            <b>Bài học</b>
            {learned ? 'Học lại từng câu' : `Bước 1: ${data.sentences.length} câu, ${data.vocab.length} từ vựng`}
          </span>
        </button>
        {learned ? (
          <Link className="lesson-part you live" to={mode.practice}>
            <MicIcon size={26} />
            <span>
              <b>{mode.part}</b>
              {mode.partSub}
            </span>
          </Link>
        ) : (
          <div className="lesson-part locked" aria-disabled>
            <LockIcon size={24} />
            <span>
              <b>{mode.part}</b>
              Học xong bài giảng để mở
            </span>
          </div>
        )}
      </div>

      {'frame' in data && (
        <section>
          <h2>Dàn ý 2 phút</h2>
          <ol className="rows lesson-frame">
            {data.frame.map((st, i) => (
              <li key={st.say}>
                <span className="num-box">{i + 1}</span>
                <span className="row-main">
                  <span className="lesson-say" lang="en">
                    {st.say}
                  </span>
                  <span className="muted small">{st.hint}</span>
                </span>
              </li>
            ))}
          </ol>
        </section>
      )}

      <div className="lesson-lists">
        <section>
          <h2>Câu cần học</h2>
          <ol className="rows">
            {data.sentences.map((s, i) => (
              <li key={s.say}>
                {speaker(`say${i}`, 'Nghe câu này')}
                <span className="row-main">
                  <span className="lesson-say" lang="en">
                    {s.say}
                  </span>
                  <span className="muted small">{s.use_vi}</span>
                </span>
              </li>
            ))}
          </ol>
        </section>
        <section>
          <h2>Từ vựng</h2>
          <ul className="rows">
            {data.vocab.map((w, i) => (
              <li key={w.word}>
                {speaker(`w${i}`, `Nghe từ ${w.word}`)}
                <span className="row-main">
                  <span className="lesson-say" lang="en">
                    {w.word}
                  </span>
                  <span className="muted small">{w.vi}</span>
                </span>
              </li>
            ))}
          </ul>
        </section>
      </div>
      <p className="muted">
        {'frame' in data
          ? 'Sau phần bài học, bạn nói 2 phút về một đề luyện theo dàn ý trên. Đề luyện không bao giờ là đề kiểm tra.'
          : `Sau phần bài học, ${data.partner.toLowerCase()} sẽ hỏi bạn các câu liên quan. Hãy dùng lại những câu vừa học.`}
      </p>
    </main>
  );
}
