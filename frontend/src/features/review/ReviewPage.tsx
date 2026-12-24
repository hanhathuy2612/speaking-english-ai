import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { api, playApi, postAudio } from '../../api/http';
import type { ReviewAttempt, ReviewCard, ReviewState } from '../../api/types';
import { AppBar } from '../../components/AppBar';
import { Lead } from '../../components/Lead';
import { CheckIcon, SpeakerIcon, XIcon } from '../../components/Icons';
import { LoadState } from '../../components/LoadState';
import { MicButton, MicMeter } from '../../components/MicButton';
import { Chip, type Status, StatusLine } from '../../components/ui';
import { WordDiff } from '../../components/WordDiff';
import { ReplayButton } from '../../components/ReplayButton';
import { useLoad } from '../../hooks/useLoad';
import { useMic } from '../../hooks/useMic';
import { useRecordings } from '../../hooks/useRecordings';
import type { WithAudio } from '../../lib/replay';
import { fmtDue, localDay } from '../../lib/review';
import '../../styles/review.css';

type Tally = { good: number; again: number; nextDue: string[] };

function Stats({ s }: { s: ReviewState['stats'] }) {
  return (
    <div className="chips review-stats">
      <Chip tone={s.due ? 'warning' : 'success'}>
        {s.due ? `${s.due} thẻ đến hạn hôm nay` : 'Không còn thẻ đến hạn'}
      </Chip>
      <Chip>{s.active} thẻ đang ôn</Chip>
      <Chip tone={s.learned ? 'success' : ''}>{s.learned} thẻ đã thuộc</Chip>
      {s.recall != null && (
        <Chip title="Tỉ lệ bạn chấm 'Nhớ được' trong 30 ngày qua">
          Nhớ được {s.recall}% ({s.reviews} lần ôn)
        </Chip>
      )}
    </div>
  );
}

const KIND_LABEL: Record<ReviewCard['kind'], string> = {
  note: 'Sửa câu đã nói',
  phrase: 'Mẫu câu chưa dùng',
  talk: 'Cụm từ nên học',
};

/** What to say from memory, and what the card shows about it. The answer stays hidden until revealed. */
const ASK: Record<ReviewCard['kind'], { label: string; hint: string }> = {
  note: { label: 'Lần trước bạn nói', hint: 'Nói lại câu này cho đúng và tự nhiên hơn, theo trí nhớ.' },
  phrase: { label: 'Trả lời câu hỏi, có dùng mẫu câu này', hint: '' },
  talk: { label: 'Cụm tiếng Anh có nghĩa', hint: 'Nói cụm đó theo trí nhớ, trong một câu về đề trên.' },
};

function Front({ c, revealed }: { c: ReviewCard; revealed: boolean }) {
  const { label, hint } = ASK[c.kind];
  return (
    <>
      <p className="muted small">
        <span lang="en">{c.unit_title}</span> · {KIND_LABEL[c.kind]}
      </p>
      <p className="review-question" lang="en">
        {c.question}
      </p>
      <div>
        <p className="review-label">{label}</p>
        <p className="review-front" lang={c.kind === 'talk' ? undefined : 'en'}>
          {c.kind === 'phrase' ? c.target : c.said}
        </p>
      </div>
      {hint && !revealed && <p className="muted">{hint}</p>}
    </>
  );
}

/** The back: the better sentence (word by word when spoken), what was heard, and the suggested grade. */
function Back({ c, a, onListen }: { c: ReviewCard; a: WithAudio<ReviewAttempt> | null; onListen: () => void }) {
  return (
    <div className="review-back" aria-live="polite">
      {c.kind !== 'phrase' ? (
        <>
          <p className="review-label">{c.kind === 'talk' ? 'Cụm cần nhớ' : 'Cách nói tự nhiên hơn'}</p>
          {a?.items ? (
            <WordDiff items={a.items} />
          ) : (
            <p className="review-target" lang="en">
              {c.target}
            </p>
          )}
        </>
      ) : (
        a && (
          <p className="review-check">
            <span className={`tick ${a.phrase_used ? 'on' : 'no'}`} aria-hidden>
              {a.phrase_used ? <CheckIcon /> : <XIcon />}
            </span>
            {a.phrase_used ? 'Có dùng mẫu câu' : 'Máy chưa nghe thấy mẫu câu'}
          </p>
        )
      )}
      {a && (
        <p className="muted small">
          Máy nghe được: {a.heard ? <span lang="en">{a.heard}</span> : '(không nghe thấy gì)'}
        </p>
      )}
      {a?.items && (
        <p className="muted small">
          Từ gạch chân là chỗ bạn nói khác. Khác chưa chắc là sai: nếu đúng ý và đúng ngữ pháp thì cứ chấm &quot;Nhớ
          được&quot;.
        </p>
      )}
      <div className="chips">
        <button className="btn" onClick={onListen}>
          <SpeakerIcon size={18} /> Nghe câu mẫu
        </button>
        <ReplayButton src={a?.audio} label="Nghe giọng bạn" />
      </div>
    </div>
  );
}

export function ReviewPage() {
  const [params] = useSearchParams();
  const session = params.get('session');
  const [data, setData] = useState<ReviewState | null>(null);
  const [queue, setQueue] = useState<ReviewCard[]>([]);
  const [pos, setPos] = useState(0);
  const [attempt, setAttempt] = useState<WithAudio<ReviewAttempt> | null>(null);
  const keepRecording = useRecordings();
  const [revealed, setRevealed] = useState(false);
  const [status, setStatus] = useState<Status>({ text: '', state: '' });
  const [busy, setBusy] = useState(false);
  const [tally, setTally] = useState<Tally>({ good: 0, again: 0, nextDue: [] });
  const requeued = useRef(new Set<number>());
  const audio = useRef<HTMLAudioElement | null>(null);

  const load = useCallback(async () => {
    const res = await api<ReviewState>(`/api/review${session ? `?session=${encodeURIComponent(session)}` : ''}`);
    setData(res);
    setQueue(res.cards);
    setPos(0);
    setAttempt(null);
    setRevealed(false);
    setTally({ good: 0, again: 0, nextDue: [] });
    requeued.current.clear();
  }, [session]);

  useEffect(() => {
    document.title = 'Ôn tập';
    return () => audio.current?.pause();
  }, []);
  const { error, retry } = useLoad(load);

  const card = queue[pos];
  const finished = data !== null && pos >= queue.length;

  const submit = async (blob: Blob) => {
    if (!card) return;
    setBusy(true);
    setStatus({ text: 'Đang nhận dạng…', state: 'busy' });
    try {
      const res = await postAudio<ReviewAttempt>(`/api/review/${card.id}/attempt`, blob);
      setAttempt({ ...res, audio: keepRecording(blob) });
      setRevealed(true);
      setStatus({ text: '', state: '' });
    } catch (e) {
      setStatus({ text: `Không nhận dạng được: ${e instanceof Error ? e.message : e}`, state: 'error' });
    } finally {
      setBusy(false);
    }
  };

  const mic = useMic({
    spaceKey: !!card && !revealed, // with the answer on screen, Space presses the focused button as usual
    disabled: busy,
    onStart: () => audio.current?.pause(),
    onRecording: () => setStatus({ text: 'Đang ghi âm', state: 'recording' }),
    onRecorded: (blob) => void submit(blob),
    onTooShort: () => setStatus({ text: 'Ghi âm quá ngắn, hãy nói hết rồi mới bấm dừng.', state: 'warn' }),
    onError: (msg) => setStatus({ text: `Không mở được micro: ${msg}`, state: 'error' }),
  });

  const next = () => {
    setPos((p) => p + 1);
    setAttempt(null);
    setRevealed(false);
    setStatus({ text: '', state: '' });
  };

  const grade = async (result: 'good' | 'again') => {
    if (!card) return;
    setBusy(true);
    try {
      const body = {
        result,
        heard: attempt?.heard ?? null,
        correct: attempt?.correct ?? null,
        total: attempt?.total ?? null,
      };
      const { due } = await api<{ due: string }>(`/api/review/${card.id}/grade`, { body });
      setTally((t) => ({ ...t, [result]: t[result] + 1, nextDue: [...t.nextDue, due] }));
      // A forgotten card comes back once more at the end of this round.
      if (result === 'again' && !requeued.current.has(card.id)) {
        requeued.current.add(card.id);
        setQueue((q) => [...q, card]);
      }
      next();
    } catch (e) {
      setStatus({ text: `Không lưu được: ${e instanceof Error ? e.message : e}`, state: 'error' });
    } finally {
      setBusy(false);
    }
  };

  const suspend = async () => {
    if (!card || !confirm('Bỏ thẻ này? Thẻ sẽ không xuất hiện trong các lần ôn sau.')) return;
    try {
      await api(`/api/review/${card.id}/suspend`, { method: 'POST' });
    } catch (e) {
      setStatus({ text: `Chưa bỏ được thẻ: ${e instanceof Error ? e.message : e}`, state: 'error' });
      return;
    }
    setQueue((q) => q.filter((c, i) => i <= pos || c.id !== card.id));
    next();
  };

  const listen = () => {
    if (!card) return;
    audio.current?.pause();
    const a = new Audio();
    audio.current = a;
    void playApi(a, `/api/review/${card.id}/audio`, () => audio.current === a).catch(() =>
      setStatus({ text: 'Không phát được câu mẫu.', state: 'error' }),
    );
  };

  const today = localDay();

  const suggest = attempt?.suggest ?? 'again';
  return (
    <>
      <AppBar />
      <main className="page narrow review">
        <div>
          <h1>{session ? 'Ôn lỗi của buổi này' : 'Ôn tập hôm nay'}</h1>
          <Lead summary="Nói lại theo trí nhớ trước, rồi mới xem đáp án.">
            Mỗi câu bạn được sửa và mỗi mẫu câu bạn bỏ sót thành một thẻ. Hãy nói lại theo trí nhớ trước, rồi mới xem
            đáp án, vì nhớ ra được mới là học thật. Nhớ được thì thẻ quay lại sau 1, 3, 7, 14, 30 ngày; chưa nhớ thì ôn
            lại ngày mai. Bạn tự chấm; app chỉ gợi ý bằng mức trùng từ với câu mẫu, không dùng AI chấm.
          </Lead>
          {data && <Stats s={data.stats} />}
        </div>

        {(!data || error) && <LoadState error={error} onRetry={retry} cards={1} />}
        {data && !data.enabled && <p>Lịch sử đang tắt (DATABASE_URL để trống), nên chưa có thẻ ôn nào.</p>}

        {card && (
          <>
            <section className="box" aria-label="Thẻ ôn">
              <div className="box-in">
                <div className="review-progress">
                  <span>
                    Thẻ {pos + 1}/{queue.length}
                    {card.reviews > 0 && `, đã ôn ${card.reviews} lần`}
                  </span>
                  <span className="steps-bar" aria-hidden>
                    {queue.map((_, i) => (
                      <i key={i} className={i < pos ? 'on' : i === pos ? 'now' : undefined} />
                    ))}
                  </span>
                </div>
                <Front c={card} revealed={revealed} />
                {revealed && <Back c={card} a={attempt} onListen={listen} />}
              </div>

              <div className={`you${busy ? '' : ' live'}`}>
                {revealed ? (
                  <>
                    <p className="mic-status">Bạn tự chấm nhé</p>
                    {/* The suggested grade (from the objective checks) is the filled one. */}
                    <div className="mic-row">
                      <button
                        className={`mic${suggest === 'again' ? '' : ' quiet'}`}
                        onClick={() => void grade('again')}
                        disabled={busy}
                      >
                        Chưa nhớ
                      </button>
                      <button
                        className={`mic${suggest === 'good' ? '' : ' quiet'}`}
                        onClick={() => void grade('good')}
                        disabled={busy}
                      >
                        Nhớ được
                      </button>
                    </div>
                    <button
                      className="btn btn-ghost"
                      onClick={() => (setAttempt(null), setRevealed(false))}
                      disabled={busy}
                    >
                      Nói lại lần nữa
                    </button>
                    {status.text && <StatusLine status={status} />}
                  </>
                ) : (
                  <>
                    <StatusLine status={status.text ? status : { text: 'Nói theo trí nhớ', state: '' }} />
                    <MicMeter mic={mic} />
                    <div className="mic-row">
                      <MicButton mic={mic} label={busy ? 'Đang nghe câu của bạn' : 'Bấm để nói'} />
                    </div>
                    <button
                      className="btn btn-ghost"
                      onClick={() => setRevealed(true)}
                      disabled={busy || mic.recording}
                    >
                      Không nhớ, xem đáp án
                    </button>
                  </>
                )}
              </div>
            </section>
            <button className="btn btn-ghost review-suspend" onClick={() => void suspend()} disabled={busy}>
              Bỏ thẻ này
            </button>
          </>
        )}

        {finished && (
          <section className="card review-done" aria-live="polite">
            {queue.length === 0 ? (
              <>
                <h2>{session ? 'Buổi này không có câu nào cần ôn' : 'Hôm nay không còn thẻ nào đến hạn'}</h2>
                <p>
                  {session
                    ? 'Các câu trả lời của buổi này không có NOTE khác với câu bạn nói.'
                    : 'Thẻ mới sinh ra sau mỗi buổi tập ở phòng tập. Quay lại ngày mai nhé.'}
                </p>
              </>
            ) : (
              <>
                <h2>Xong lượt ôn</h2>
                <p>
                  Nhớ được {tally.good} lần, cần ôn lại {tally.again} lần.
                  {tally.nextDue.length > 0 && ` Thẻ gần nhất quay lại ${fmtDue([...tally.nextDue].sort()[0], today)}.`}
                </p>
              </>
            )}
            <div className="chips">
              {!session && data && data.stats.due > data.cards.length && (
                <button className="btn btn-primary" onClick={retry}>
                  Ôn tiếp
                </button>
              )}
              {session && (
                <Link className="btn btn-primary" to="/review">
                  Ôn các thẻ đến hạn
                </Link>
              )}
              <Link className="btn" to="/">
                Về phòng tập
              </Link>
            </div>
          </section>
        )}
      </main>
    </>
  );
}
