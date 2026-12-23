import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { api, postAudio } from '../../api/http';
import type { CheckReport, CheckRow, CheckState } from '../../api/types';
import { AppBar } from '../../components/AppBar';
import { Lead } from '../../components/Lead';
import { CheckIcon, XIcon } from '../../components/Icons';
import { LoadState } from '../../components/LoadState';
import { Recorder } from '../../components/Recorder';
import type { Status } from '../../components/ui';
import { ReplayButton } from '../../components/ReplayButton';
import { LongRhythm } from '../../components/Rhythm';
import { useLoad } from '../../hooks/useLoad';
import { useMic } from '../../hooks/useMic';
import { useRecordings } from '../../hooks/useRecordings';
import { criterionValue, fmtClock } from '../../lib/check';
import type { WithAudio } from '../../lib/replay';
import { fmtNum, latestWithDelta } from '../../lib/format';
import { Heard, StuckList, TalkRow } from '../talk/TalkParts';
import { CheckLearn } from './CheckLearn';
import '../../styles/check.css';

const MAX_SECONDS = 150; // stop automatically a little after the 2-minute target

function Result({ r, onNext }: { r: WithAudio<CheckReport>; onNext: () => void }) {
  return (
    <section className="check-part" aria-live="polite">
      <h2 className="check-title">
        Đạt {r.passed}/{r.criteria.length} tiêu chí
      </h2>
      {!r.measurable && (
        <p className="check-warn">
          Cần nói ít nhất 30 giây bằng tiếng Anh thì app mới tính tốc độ và ngập ngừng. Hãy thử lại và nói lâu hơn.
        </p>
      )}
      <LongRhythm beats={r.beats} />
      <ul className="criteria">
        {r.criteria.map((c) => (
          <li key={c.key}>
            <span className={`tick ${c.passed ? 'on' : 'no'}`} aria-hidden>
              {c.passed ? <CheckIcon /> : <XIcon />}
            </span>
            <span>
              {c.label}
              <span className="sr-only">{c.passed ? ': đạt' : ': chưa đạt'}</span>
            </span>
            <span className="criterion-value">{criterionValue(c)}</span>
          </li>
        ))}
      </ul>
      <div className="chips">
        <ReplayButton src={r.audio} label="Nghe lại bài nói" />
        <button className="btn" onClick={onNext}>
          Làm đề khác
        </button>
      </div>
      <div>
        <h3>Chỗ bạn ngập ngừng giữa câu ({r.stuck.length})</h3>
        <StuckList points={r.stuck} />
      </div>
      <Heard words={r.words} text={r.text} />
      {r.talk && (
        <p>
          Đây là dạng đề <strong>{r.talk.title_vi.toLowerCase()}</strong>. Bài giảng{' '}
          <Link to={`/talk/${r.talk.id}`}>{r.talk.title_vi}</Link> dạy dàn ý 2 phút và các câu nối ý cho dạng đề này.
        </p>
      )}
    </section>
  );
}

/** Talk lessons: how to speak for two minutes on each kind of question (docs/features/talk-lessons.md). */
function Talks({ talks }: { talks: CheckState['talks'] }) {
  return (
    <section>
      <h2>Học cách nói 2 phút</h2>
      <p className="muted">
        Mỗi dạng đề có một bài giảng: giáo viên dạy dàn ý 5 bước và các câu nối ý, bạn đọc theo, rồi luyện nói 2 phút
        với đề luyện riêng (không bao giờ là đề kiểm tra).
      </p>
      <ul className="rows">
        {talks.map((t) => (
          <li key={t.id} className="talk-row">
            <span className="row-main">
              <b>{t.title_vi}</b>
              <span className="muted small">{t.goal}</span>
              <span className="muted small">
                {t.finished ? 'Đã học bài giảng' : 'Chưa học'}
                {t.practiced > 0 && `, ${t.practiced} lần luyện`}
              </span>
            </span>
            <Link className="btn" to={`/talk/${t.id}`}>
              {t.finished ? 'Học lại' : 'Học'}
            </Link>
            {t.finished > 0 && (
              <Link className="btn btn-primary" to={`/talk/${t.id}/practice`}>
                Luyện nói
              </Link>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

function Past({ checks }: { checks: CheckRow[] }) {
  if (!checks.length) return null;
  const since = (key: 'wpm_speaking' | 'hesitations_per_100') =>
    latestWithDelta(
      checks.map((c) => c[key]),
      key === 'hesitations_per_100',
      'lần đầu',
    );
  const speed = since('wpm_speaking');
  const pauses = since('hesitations_per_100');
  return (
    <section>
      <h2>Các lần kiểm tra</h2>
      <p className="muted">
        Tốc độ khi nói gần nhất: <strong>{fmtNum(speed.value)} từ/phút</strong> ({speed.delta.text}). Ngập ngừng giữa
        câu / 100 từ: <strong>{fmtNum(pauses.value)}</strong> ({pauses.delta.text}).
      </p>
      <ul className="rows">
        {[...checks].reverse().map((c) => (
          <TalkRow key={c.id} t={c} result={`${c.passed}/${c.total}`} all={c.passed === c.total} />
        ))}
      </ul>
    </section>
  );
}

export function CheckPage() {
  const [data, setData] = useState<CheckState | null>(null);
  const [result, setResult] = useState<WithAudio<CheckReport> | null>(null);
  const keepRecording = useRecordings();
  const [scoring, setScoring] = useState(false);
  const [failed, setFailed] = useState<Blob | null>(null); // a recording that was not scored, to send again
  const [status, setStatus] = useState<Status>({ text: '', state: '' });
  const [elapsed, setElapsed] = useState(0);
  const startedAt = useRef(0);

  const load = useCallback(async (exclude?: string) => {
    const q = exclude ? `?exclude=${encodeURIComponent(exclude)}` : '';
    setData(await api<CheckState>(`/api/check${q}`));
  }, []);

  useEffect(() => {
    document.title = 'Kiểm tra nói';
  }, []);
  const { error, retry } = useLoad(load);

  const changePrompt = () => {
    setResult(null);
    setFailed(null); // it answered the old prompt
    load(data?.prompt.id).catch((e) =>
      setStatus({ text: `Chưa đổi được đề: ${e instanceof Error ? e.message : e}`, state: 'error' }),
    );
  };

  const submit = async (blob: Blob) => {
    if (!data) return;
    setScoring(true);
    setFailed(null);
    setStatus({ text: 'Đang nhận dạng và đo…', state: 'busy' });
    try {
      const report = await postAudio<CheckReport>(`/api/check/${encodeURIComponent(data.prompt.id)}`, blob);
      setResult({ ...report, audio: keepRecording(blob) });
      setStatus({ text: '', state: '' });
      // Refresh the list of past checks but keep the current prompt on screen.
      void api<CheckState>('/api/check')
        .then((fresh) => setData((d) => (d ? { ...d, checks: fresh.checks } : fresh)))
        .catch(() => {});
    } catch (e) {
      setFailed(blob);
      setStatus({ text: `Không chấm được: ${e instanceof Error ? e.message : e}`, state: 'error' });
    } finally {
      setScoring(false);
    }
  };

  const mic = useMic({
    spaceKey: false,
    onStart: () => setResult(null),
    onRecording: () => {
      startedAt.current = Date.now();
      setElapsed(0);
      setStatus({ text: 'Đang ghi âm', state: 'recording' });
    },
    onRecorded: (blob) => void submit(blob),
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

  const target = data?.targets.seconds ?? 120;
  const busy = mic.recording || scoring;

  return (
    <>
      <AppBar />
      <main className="page narrow check">
        <div>
          <h1>Kiểm tra nói</h1>
          <Lead summary="Nói liền 2 phút về một đề chưa chuẩn bị. App chỉ đo bằng số.">
            App đo thời lượng, tốc độ, số lần ngập ngừng giữa câu, và bạn có nói toàn tiếng Anh không; không dùng AI
            chấm. Lần đầu là bài đầu vào; làm lại sau mỗi giai đoạn để xem tiến bộ.
          </Lead>
        </div>

        {!data && <LoadState error={error} onRetry={retry} />}
        {data && !data.enabled && <p>Lịch sử đang tắt (DATABASE_URL để trống), kết quả sẽ không được lưu.</p>}

        {data && (
          <section className="box">
            <div className="box-in">
              <div className="prompt-head">
                <b>Đề bài</b>
                <button className="btn btn-ghost" onClick={changePrompt} disabled={busy}>
                  Đổi đề
                </button>
              </div>
              <p className="prompt" lang="en">
                {data.prompt.text}
              </p>
              <p className="muted">{data.prompt.hint}</p>
            </div>
            <Recorder
              recording={mic.recording}
              disabled={scoring}
              elapsed={elapsed}
              goal={target}
              goalLabel={`Mục tiêu ${fmtClock(target)}.`}
              status={status.text ? status : { text: 'Nghĩ vài giây rồi bắt đầu', state: '' }}
              onToggle={mic.toggle}
              onResend={failed && !busy ? () => void submit(failed) : undefined}
            />
          </section>
        )}

        {result && <Result r={result} onNext={changePrompt} />}
        {result?.id != null && <CheckLearn key={result.id} report={result} />}
        {data && data.talks.length > 0 && <Talks talks={data.talks} />}
        {data && <Past checks={data.checks} />}
      </main>
    </>
  );
}
