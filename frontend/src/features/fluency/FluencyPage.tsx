import { useCallback, useEffect, useRef, useState } from 'react';
import { api, postAudio } from '../../api/http';
import type { FluencyResult, FluencyRun, FluencyState } from '../../api/types';
import { AppBar } from '../../components/AppBar';
import { Lead } from '../../components/Lead';
import { LoadState } from '../../components/LoadState';
import { Recorder } from '../../components/Recorder';
import type { Status } from '../../components/ui';
import { ReplayButton } from '../../components/ReplayButton';
import { Rhythm } from '../../components/Rhythm';
import { useLoad } from '../../hooks/useLoad';
import { useMic } from '../../hooks/useMic';
import { useRecordings } from '../../hooks/useRecordings';
import { fmtClock } from '../../lib/check';
import { roundDelta } from '../../lib/fluency';
import { fmtDate, fmtNum } from '../../lib/format';
import type { WithAudio } from '../../lib/replay';
import '../../styles/talk.css';
import '../../styles/fluency.css';

const ROUND_TIPS = [
  'Kể trọn câu chuyện, có mở đầu, các ý chính và kết. Không cần vội.',
  'Kể lại đúng nội dung vừa rồi, giữ đủ các ý, nhưng gọn và nhanh hơn.',
  'Lần cuối: vẫn đủ ý, nói liền một mạch. Những câu đã nói hai lần giờ sẽ ra nhanh hơn.',
];

/** The three rounds as boxes as long as their time limits: each fills up with what was said. */
function Rounds({ rounds, limits, now }: { rounds: WithAudio<FluencyResult>[]; limits: number[]; now: number | null }) {
  const speed = roundDelta(rounds, 'wpm_speaking');
  const pauses = roundDelta(rounds, 'hesitations_per_100');
  return (
    <div className="rounds">
      <ol aria-label="Ba lần kể">
        {limits.map((l, i) => {
          const r = rounds[i];
          return (
            <li key={l} aria-current={i === now ? 'step' : undefined}>
              <div className="round-head">
                <b>
                  Lần {i + 1}, {l / 60} phút
                </b>
                {r && (
                  <span className="muted small">
                    {fmtClock(r.duration_s)}, {fmtNum(r.wpm_speaking)} từ/phút khi nói, {fmtNum(r.hesitations_per_100)}{' '}
                    ngập ngừng / 100 từ
                  </span>
                )}
              </div>
              <div className="round-row">
                <div className="round-box" style={{ width: `${(l / limits[0]) * 100}%` }}>
                  {r && <Rhythm beats={r.beats} span={l} long />}
                </div>
              </div>
              {r && <ReplayButton src={r.audio} label={`Nghe lại lần ${i + 1}`} />}
            </li>
          );
        })}
      </ol>
      {rounds.length > 0 && (
        <p className="strip-note">Mỗi khối là một đoạn nói liền. Khoảng trống là lúc bạn dừng quá 0,7 giây.</p>
      )}
      {(speed || pauses) && (
        <p>
          Từ/phút khi nói: <b className={speed?.tone}>{speed?.text ?? 'chưa so được'}</b>. Ngập ngừng / 100 từ:{' '}
          <b className={pauses?.tone}>{pauses?.text ?? 'chưa so được'}</b>.
        </p>
      )}
    </div>
  );
}

function Past({ runs }: { runs: FluencyRun[] }) {
  const done = runs.filter((r) => r.complete);
  if (!done.length) return null;
  const arrow = (vals: (number | null)[]) => vals.map(fmtNum).join(' → ');
  return (
    <section>
      <h2>Các bài đã làm trọn</h2>
      <ul className="rows">
        {[...done].reverse().map((r) => (
          <li key={r.run}>
            <span className="row-date">{fmtDate(r.created_at)}</span>
            <span className="row-main">
              <span className="row-title" lang="en">
                {r.prompt}
              </span>
              <span className="muted small">
                Từ/phút khi nói: {arrow(r.rounds.map((x) => x.wpm_speaking))}. Ngập ngừng / 100 từ:{' '}
                {arrow(r.rounds.map((x) => x.hesitations_per_100))}.
              </span>
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function FluencyPage() {
  const [data, setData] = useState<FluencyState | null>(null);
  const [run, setRun] = useState<string | null>(null);
  const [results, setResults] = useState<WithAudio<FluencyResult>[]>([]);
  const keepRecording = useRecordings();
  const [scoring, setScoring] = useState(false);
  const [failed, setFailed] = useState<Blob | null>(null); // a recording that was not scored, to send again
  const [status, setStatus] = useState<Status>({ text: '', state: '' });
  const [elapsed, setElapsed] = useState(0);
  const startedAt = useRef(0);

  const load = useCallback(async (exclude?: string) => {
    const q = exclude ? `?exclude=${encodeURIComponent(exclude)}` : '';
    setData(await api<FluencyState>(`/api/fluency${q}`));
  }, []);

  useEffect(() => {
    document.title = 'Nói dài 4–3–2';
  }, []);
  const { error, retry } = useLoad(load);

  const limits = data?.rounds ?? [240, 180, 120];
  const finished = results.length >= limits.length;
  const round = Math.min(results.length + 1, limits.length);
  const limit = limits[round - 1];

  const reset = (exclude?: string) => {
    setRun(null);
    setResults([]);
    setFailed(null);
    setElapsed(0);
    setStatus({ text: '', state: '' });
    load(exclude).catch((e) =>
      setStatus({ text: `Chưa đổi được đề: ${e instanceof Error ? e.message : e}`, state: 'error' }),
    );
  };

  const submit = async (blob: Blob) => {
    if (!data) return;
    setScoring(true);
    setFailed(null);
    setStatus({ text: 'Đang nhận dạng và đo…', state: 'busy' });
    try {
      const q = run ? `?run=${run}` : '';
      const r = await postAudio<FluencyResult>(`/api/fluency/${encodeURIComponent(data.prompt.id)}/${round}${q}`, blob);
      setRun(r.run);
      setResults((rs) => [...rs, { ...r, audio: keepRecording(blob) }]);
      setStatus(
        r.measurable
          ? { text: '', state: '' }
          : {
              text: 'Lần này chưa đủ 30 giây tiếng Anh nên chưa tính tốc độ. Bạn có thể thử lại lần này.',
              state: 'warn',
            },
      );
      if (results.length + 1 >= limits.length) {
        void api<FluencyState>('/api/fluency')
          .then((fresh) => setData((d) => (d ? { ...d, runs: fresh.runs } : fresh)))
          .catch(() => {});
      }
    } catch (e) {
      setFailed(blob);
      setStatus({ text: `Không chấm được: ${e instanceof Error ? e.message : e}`, state: 'error' });
    } finally {
      setScoring(false);
    }
  };

  const mic = useMic({
    spaceKey: false,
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
      if (s >= limit) mic.stop(); // the time limit is the point of the exercise
    }, 250);
    return () => clearInterval(id);
  }, [mic.recording, mic.stop, limit]);

  const busy = mic.recording || scoring;

  return (
    <>
      <AppBar />
      <main className="page narrow fluency">
        <div>
          <h1>Nói dài 4–3–2</h1>
          <Lead summary="Kể một chuyện ba lần: 4 phút, 3 phút, rồi 2 phút.">
            Kể cùng một chuyện ba lần, thời gian giảm dần: 4 phút, 3 phút, rồi 2 phút. Lần sau bạn đã có sẵn ý và từ,
            nên sẽ nói nhanh hơn và ít ngập ngừng hơn. App đo từng lần bằng số, không dùng AI chấm. Đề ở đây khác đề của
            bài kiểm tra, để bài kiểm tra luôn là đề bạn chưa luyện.
          </Lead>
        </div>

        {!data && <LoadState error={error} onRetry={retry} />}
        {data && !data.enabled && <p>Lịch sử đang tắt (DATABASE_URL để trống), kết quả sẽ không được lưu.</p>}

        {data && (
          <section className="box">
            <div className="box-in">
              <div className="prompt-head">
                <b>Đề bài</b>
                <button
                  className="btn btn-ghost"
                  onClick={() => reset(data.prompt.id)}
                  disabled={busy || results.length > 0}
                  title={results.length ? 'Làm hết 3 lần với đề này trước' : undefined}
                >
                  Đổi đề
                </button>
              </div>
              <p className="prompt" lang="en">
                {data.prompt.text}
              </p>
              <p className="muted">{data.prompt.hint}</p>
              <Rounds rounds={results} limits={limits} now={finished ? null : results.length} />
              {results.length > 0 && !busy && (
                <button
                  className="btn btn-ghost redo"
                  onClick={() => {
                    setResults((rs) => rs.slice(0, -1));
                    setStatus({ text: '', state: '' });
                  }}
                >
                  Làm lại lần {results.length}
                </button>
              )}
              {!finished && (
                <p>
                  <b>Lần {round}:</b> {ROUND_TIPS[round - 1]}
                </p>
              )}
            </div>
            {finished ? (
              <div className="you">
                <p>
                  Xong cả ba lần. So lần 3 với lần 1: tốc độ nên tăng, ngập ngừng nên giảm. Làm thêm vài đề nữa, rồi làm
                  bài kiểm tra nói để xem phản xạ có chuyển sang đề mới không.
                </p>
                <div className="mic-row">
                  <button className="mic" onClick={() => reset(data.prompt.id)}>
                    Làm đề khác
                  </button>
                </div>
              </div>
            ) : (
              <Recorder
                recording={mic.recording}
                disabled={scoring}
                elapsed={elapsed}
                goal={limit}
                goalLabel={`Tối đa ${fmtClock(limit)}, tự dừng khi hết giờ.`}
                label={`Bắt đầu kể lần ${round}`}
                status={status.text ? status : { text: `Lần ${round} trong ${limits.length}`, state: '' }}
                onToggle={mic.toggle}
                onResend={failed && !busy ? () => void submit(failed) : undefined}
              />
            )}
          </section>
        )}

        {data && <Past runs={data.runs} />}
      </main>
    </>
  );
}
