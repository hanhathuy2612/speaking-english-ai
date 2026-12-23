import { type ReactNode, useCallback, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router';
import { api, playApi, postAudio } from '../../api/http';
import type { DrillBest, DrillResult, DrillSet, DrillState } from '../../api/types';
import { AppBar } from '../../components/AppBar';
import { Lead } from '../../components/Lead';
import { SpeakerIcon } from '../../components/Icons';
import { LoadState } from '../../components/LoadState';
import { MicButton, MicMeter } from '../../components/MicButton';
import { Chip, type Status, StatusLine } from '../../components/ui';
import { WordDiff } from '../../components/WordDiff';
import { ReplayButton } from '../../components/ReplayButton';
import { useLoad } from '../../hooks/useLoad';
import { useMic } from '../../hooks/useMic';
import { useRecordings } from '../../hooks/useRecordings';
import { bestTone, isNewBest, markFocus, passedCount } from '../../lib/drills';
import type { WithAudio } from '../../lib/replay';
import '../../styles/sounds.css';

const accuracyTone = (acc: number | null) => (acc == null ? '' : acc >= 90 ? 'success' : 'warning');

function SetButton({ s, active, onPick }: { s: DrillSet; active: boolean; onPick: () => void }) {
  const passed = passedCount(s.sentences, s.best);
  return (
    <li>
      <button className="set-btn" onClick={onPick} aria-pressed={active}>
        <b>{s.title}</b>
        <span className="small">
          {s.id === 'mine' ? `${s.sentences.length} câu` : `Đã đo trên giọng bạn: ${s.measured}`}
        </span>
        {s.accuracy == null ? (
          <span className="small">Chưa tập</span>
        ) : (
          // Two different numbers, both labelled: sentences passed at least once (best reading), and the
          // recent level that the stage gate uses (last attempts, mistakes included).
          <span className="chips">
            <Chip tone={passed === s.sentences.length ? 'success' : ''}>
              Đạt {passed}/{s.sentences.length} câu
            </Chip>
            <Chip
              tone={accuracyTone(s.accuracy)}
              title={`Từ trọng tâm đúng trong ${s.attempts} lần đọc gần nhất của nhóm`}
            >
              Gần đây đúng {s.accuracy}%
            </Chip>
          </span>
        )}
      </button>
    </li>
  );
}

type Fresh = WithAudio<DrillResult> & { newBest: boolean; first: boolean };

/** "14/10 16:03" from a local ISO time (history stores local time without a zone). */
const fmtDate = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)} ${iso.slice(11, 16)}`;

function Result({ r, head }: { r: WithAudio<DrillResult>; head?: ReactNode }) {
  if (!r.heard) return <p>Máy không nghe thấy gì. Kiểm tra micro rồi thử lại.</p>;
  return (
    <div className="drill-result" aria-live="polite">
      {head && <div className="drill-result-head">{head}</div>}
      <WordDiff items={r.items} />
      <div className="chips">
        <Chip tone={r.focus_correct === r.focus_total ? 'success' : 'warning'}>
          Từ trọng tâm: đúng {r.focus_correct}/{r.focus_total}
        </Chip>
        <Chip tone={r.correct === r.total ? 'success' : ''}>
          Cả câu: đúng {r.correct}/{r.total} từ
        </Chip>
        <ReplayButton src={r.audio} label="Nghe giọng bạn" />
      </div>
      <p className="muted small">
        Máy nghe được: <span lang="en">{r.heard}</span>
      </p>
    </div>
  );
}

export function SoundsPage() {
  const [params, setParams] = useSearchParams();
  const [data, setData] = useState<DrillState | null>(null);
  const [index, setIndex] = useState(0);
  const [result, setResult] = useState<Fresh | null>(null);
  const keepRecording = useRecordings();
  const [status, setStatus] = useState<Status>({ text: '', state: '' });
  const [scoring, setScoring] = useState(false);
  const audio = useRef<HTMLAudioElement | null>(null);

  const load = useCallback(async () => {
    const fresh = await api<DrillState>('/api/drills');
    // Keep the sentences already on screen: the personal set changes as you read, and the
    // position in it should not jump while you practise. Only the stats are refreshed.
    setData((old) =>
      old
        ? {
            ...fresh,
            sets: fresh.sets.map((s) => ({
              ...s,
              sentences: old.sets.find((o) => o.id === s.id)?.sentences ?? s.sentences,
            })),
          }
        : fresh,
    );
  }, []);

  useEffect(() => {
    document.title = 'Luyện phát âm';
    return () => audio.current?.pause();
  }, []);
  const { error, retry } = useLoad(load);

  const set = data?.sets.find((s) => s.id === params.get('set')) ?? data?.sets[0];
  const sentence = set?.sentences[Math.min(index, set.sentences.length - 1)];
  const best: DrillBest | undefined = sentence ? set?.best?.[sentence.id] : undefined;

  const pick = (id: string) => {
    setParams({ set: id }, { replace: true });
    setIndex(0);
    setResult(null);
    setStatus({ text: '', state: '' });
  };

  const goTo = (i: number) => {
    setIndex(i);
    setResult(null);
    setStatus({ text: '', state: '' });
  };
  const go = (step: number) => {
    if (set) goTo((Math.min(index, set.sentences.length - 1) + step + set.sentences.length) % set.sentences.length);
  };

  const listen = (slow: boolean) => {
    if (!set || !sentence) return;
    audio.current?.pause();
    const a = new Audio();
    audio.current = a;
    const url = `/api/drills/${set.id}/${sentence.id}/audio${slow ? '?slow=1' : ''}`;
    void playApi(a, url, () => audio.current === a).catch(() =>
      setStatus({ text: 'Không phát được câu mẫu.', state: 'error' }),
    );
  };

  const submit = async (blob: Blob) => {
    if (!set || !sentence) return;
    const previous = best; // before this reading: is the new one better?
    setScoring(true);
    setStatus({ text: 'Đang nhận dạng…', state: 'busy' });
    try {
      const r = await postAudio<DrillResult>(`/api/drills/${set.id}/${sentence.id}`, blob);
      setResult({ ...r, audio: keepRecording(blob), newBest: !!r.heard && isNewBest(r, previous), first: !previous });
      setStatus({ text: '', state: '' });
      void load().catch(() => {}); // only the numbers of the sets: the result is already on screen
    } catch (e) {
      setStatus({ text: `Không chấm được: ${e instanceof Error ? e.message : e}`, state: 'error' });
    } finally {
      setScoring(false);
    }
  };

  const mic = useMic({
    disabled: scoring || !sentence,
    onStart: () => {
      audio.current?.pause();
      setResult(null);
      setStatus({ text: 'Đang mở micro…', state: 'busy' });
    },
    onRecording: () => setStatus({ text: 'Đang ghi âm', state: 'recording' }),
    onRecorded: (blob) => void submit(blob),
    onTooShort: () => setStatus({ text: 'Ghi âm quá ngắn, hãy đọc hết rồi mới bấm dừng.', state: 'warn' }),
    onError: (msg) => setStatus({ text: `Không mở được micro: ${msg}`, state: 'error' }),
  });

  const position = set ? Math.min(index, set.sentences.length - 1) : 0;
  return (
    <>
      <AppBar />
      <main className="page sounds">
        <div>
          <h1>Luyện phát âm</h1>
          <Lead summary="Nghe câu mẫu, bấm micro và đọc to. App chấm các từ in đậm.">
            Mỗi nhóm nhắm vào một lỗi máy đã đo được trên giọng bạn. Nghe câu mẫu, bấm micro (hoặc giữ phím Space) và
            đọc to. App so từng từ với câu mẫu và chấm riêng các <strong>từ trọng tâm</strong> (in đậm). Máy nhận dạng
            đôi khi tự &quot;sửa&quot; từ gần đúng, nên đạt 100% chưa chắc là phát âm chuẩn, nhưng sai thì gần như chắc
            chắn là chưa rõ.
          </Lead>
          {data && (
            <p className="muted sounds-recent">
              {data.recent.accuracy == null
                ? 'Chưa có lần đọc nào.'
                : `${data.recent.attempts} lần đọc gần nhất (mọi nhóm, tính cả lần sai): đúng ${data.recent.accuracy}% từ trọng tâm. Mục tiêu qua giai đoạn: từ 90%.`}
            </p>
          )}
        </div>

        {!data && <LoadState error={error} onRetry={retry} />}
        {data && !data.enabled && <p>Lịch sử đang tắt (DATABASE_URL để trống), kết quả sẽ không được lưu.</p>}

        {data && set && (
          <div className="sounds-split">
            <ul className="set-list" aria-label="Các nhóm âm">
              {data.sets.map((s) => (
                <SetButton key={s.id} s={s} active={s.id === set.id} onPick={() => pick(s.id)} />
              ))}
            </ul>

            <div className="drill">
              <section className="box" aria-labelledby="drill-title">
                <div className="box-in">
                  <div className="drill-head">
                    <h2 id="drill-title">{set.title}</h2>
                    {sentence && (
                      <span className="muted small">
                        Câu {position + 1}/{set.sentences.length}
                      </span>
                    )}
                  </div>
                  {set.sentences.length > 1 && (
                    <ol className="drill-dots" aria-label="Các câu trong nhóm">
                      {set.sentences.map((x, i) => {
                        const b = set.best?.[x.id];
                        const tone = bestTone(b);
                        const on = i === position;
                        return (
                          <li key={x.id}>
                            <button
                              className={`drill-dot${tone ? ` ${tone}` : ''}${on ? ' on' : ''}`}
                              onClick={() => goTo(i)}
                              disabled={mic.recording}
                              aria-current={on ? 'step' : undefined}
                              aria-label={`Câu ${i + 1}: ${
                                b ? `tốt nhất đúng ${b.focus_correct}/${b.focus_total} từ trọng tâm` : 'chưa đọc'
                              }`}
                            >
                              {i + 1}
                            </button>
                          </li>
                        );
                      })}
                    </ol>
                  )}

                  {!sentence && (
                    <p>
                      Chưa có câu nào. Khi bạn đọc sai một câu ở phòng tập (nói lại câu mẫu) hoặc ở các nhóm khác, câu
                      đó sẽ hiện ở đây.
                    </p>
                  )}
                  {sentence && (
                    <>
                      {/* After a reading the same sentence is shown word by word below. */}
                      {!result?.heard && (
                        <p className="drill-sentence" lang="en">
                          {markFocus(sentence.text, sentence.focus).map((w, i) => (
                            <span key={i} className={w.focus ? 'focus' : undefined}>
                              {w.text}{' '}
                            </span>
                          ))}
                        </p>
                      )}
                      {result && (
                        <Result
                          r={result}
                          head={
                            result.newBest ? (
                              <Chip tone="success">
                                {result.first ? 'Lần đọc đầu tiên của câu này' : 'Kết quả tốt nhất mới'}
                              </Chip>
                            ) : (
                              best && (
                                <span className="muted small">
                                  Chưa vượt lần tốt nhất: đúng {best.focus_correct}/{best.focus_total} từ trọng tâm,{' '}
                                  {best.correct}/{best.total} từ cả câu
                                </span>
                              )
                            )
                          }
                        />
                      )}
                      <div className="chips">
                        <button className="btn" onClick={() => listen(false)} disabled={mic.recording}>
                          <SpeakerIcon size={18} /> Nghe mẫu
                        </button>
                        <button className="btn btn-ghost" onClick={() => listen(true)} disabled={mic.recording}>
                          Nghe chậm
                        </button>
                        <button
                          className="btn btn-ghost drill-prev"
                          onClick={() => go(-1)}
                          disabled={mic.recording || set.sentences.length < 2}
                        >
                          Câu trước
                        </button>
                      </div>
                    </>
                  )}
                </div>

                {sentence && (
                  <div className={`you${scoring ? '' : ' live'}`}>
                    <StatusLine
                      status={
                        status.text
                          ? status
                          : { text: result ? 'Đọc lại, hoặc sang câu tiếp' : 'Đọc to câu trên', state: '' }
                      }
                    />
                    <MicMeter mic={mic} />
                    <div className="mic-row">
                      <MicButton
                        mic={mic}
                        label={scoring ? 'Đang nghe câu của bạn' : result ? 'Đọc lại' : 'Bấm để đọc'}
                      />
                      <button
                        className="mic-side"
                        onClick={() => go(1)}
                        disabled={mic.recording || set.sentences.length < 2}
                      >
                        Câu tiếp
                      </button>
                    </div>
                  </div>
                )}
              </section>
              <p className="muted">{set.tip}</p>

              {sentence && !result && best && (
                <Result
                  r={{ ...best, audio: best.audio_url ?? undefined }}
                  head={
                    <>
                      <h3>Lần đọc tốt nhất của bạn</h3>
                      <span className="muted small">
                        {fmtDate(best.created_at)}, đã đọc {best.attempts} lần
                      </span>
                    </>
                  }
                />
              )}
            </div>
          </div>
        )}
      </main>
    </>
  );
}
