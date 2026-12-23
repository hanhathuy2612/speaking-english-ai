import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router';
import { api, postAudio } from '../../api/http';
import type { TalkData, TalkPracticeResult } from '../../api/types';
import { AppBar } from '../../components/AppBar';
import { LoadState } from '../../components/LoadState';
import { Recorder } from '../../components/Recorder';
import { ReplayButton } from '../../components/ReplayButton';
import { LongRhythm } from '../../components/Rhythm';
import type { Status } from '../../components/ui';
import { useLoad } from '../../hooks/useLoad';
import { useRecordings } from '../../hooks/useRecordings';
import { fmtClock } from '../../lib/check';
import type { WithAudio } from '../../lib/replay';
import { nextPrompt } from '../../lib/talks';
import { CompareRows, FrameList, Heard, StuckList, TalkRow, useTalkRecorder } from './TalkParts';
import '../../styles/check.css';

const GOAL = 120;

/** Two-minute practice talks after a talk lesson (docs/features/talk-lessons.md): the talk's own
 * prompts, the frame on screen, measured like a check but stored as practice. */
export function TalkPracticePage() {
  const { talkId = '' } = useParams();
  const [talk, setTalk] = useState<TalkData | null>(null);
  const [promptId, setPromptId] = useState('');
  const [result, setResult] = useState<WithAudio<TalkPracticeResult> | null>(null);
  const [scoring, setScoring] = useState(false);
  const [failed, setFailed] = useState<Blob | null>(null); // a recording that was not scored, to send again
  const [status, setStatus] = useState<Status>({ text: '', state: '' });
  const keepRecording = useRecordings();

  const load = useCallback(async () => {
    const t = await api<TalkData>(`/api/talks/${encodeURIComponent(talkId)}`);
    setTalk(t);
    return t;
  }, [talkId]);

  const { error, retry } = useLoad(
    useCallback(async () => {
      const t = await load();
      const seen = t.attempts.map((a) => a.prompt_id);
      setPromptId(nextPrompt(t.practice, seen).id);
    }, [load]),
  );

  useEffect(() => {
    if (talk) document.title = `${talk.title_vi} · Luyện nói`;
  }, [talk]);

  const submit = async (blob: Blob) => {
    setScoring(true);
    setFailed(null);
    setStatus({ text: 'Đang nhận dạng và đo…', state: 'busy' });
    try {
      const url = `/api/talks/${encodeURIComponent(talkId)}/practice/${encodeURIComponent(promptId)}`;
      const res = await postAudio<TalkPracticeResult>(url, blob);
      setResult({ ...res, audio: keepRecording(blob) });
      setStatus({ text: '', state: '' });
      void load().catch(() => {});
    } catch (e) {
      setFailed(blob);
      setStatus({ text: `Không chấm được: ${e instanceof Error ? e.message : e}`, state: 'error' });
    } finally {
      setScoring(false);
    }
  };

  const { mic, elapsed } = useTalkRecorder((blob) => void submit(blob), setStatus);

  if (!talk)
    return (
      <>
        <AppBar />
        <main className="page narrow check">
          <LoadState error={error} onRetry={retry} />
        </main>
      </>
    );

  const prompt = talk.practice.find((p) => p.id === promptId) ?? talk.practice[0];
  const busy = mic.recording || scoring;

  return (
    <>
      <AppBar />
      <main className="page narrow check">
        <div>
          <h1>Luyện nói 2 phút: {talk.title_vi.toLowerCase()}</h1>
          <p className="lead">
            Nói 2 phút theo dàn ý bên dưới. Đây là đề luyện, không phải đề kiểm tra: kết quả chỉ để bạn so với lần
            trước, không tính vào bài kiểm tra hay lộ trình. <Link to={`/talk/${talk.id}`}>Học lại bài giảng</Link>
          </p>
        </div>

        <section className="box">
          <div className="box-in">
            <div className="prompt-head">
              <b>Đề luyện</b>
              <button
                className="btn btn-ghost"
                disabled={busy}
                onClick={() => {
                  setResult(null);
                  setFailed(null); // it answered the old prompt
                  setPromptId(
                    nextPrompt(
                      talk.practice,
                      talk.attempts.map((a) => a.prompt_id),
                      promptId,
                    ).id,
                  );
                }}
              >
                Đổi đề
              </button>
            </div>
            <p className="prompt" lang="en">
              {prompt.text}
            </p>
            <p className="muted">{prompt.hint}</p>
            <FrameList steps={result ? result.steps : talk.frame} />
          </div>
          <Recorder
            recording={mic.recording}
            disabled={scoring}
            elapsed={elapsed}
            goal={GOAL}
            goalLabel={`Mục tiêu ${fmtClock(GOAL)}.`}
            status={status.text ? status : { text: 'Đi lần lượt theo dàn ý', state: '' }}
            onToggle={() => {
              if (!mic.recording) setResult(null);
              mic.toggle();
            }}
            onResend={failed && !busy ? () => void submit(failed) : undefined}
          />
        </section>

        {result && (
          <section className="check-part" aria-live="polite">
            <h2 className="check-title">
              Đủ {result.steps.filter((s) => s.done).length}/{result.steps.length} bước dàn ý
            </h2>
            {!result.measurable && (
              <p className="check-warn">
                Cần nói ít nhất 30 giây bằng tiếng Anh thì app mới tính tốc độ và ngập ngừng.
              </p>
            )}
            <LongRhythm beats={result.beats} />
            <CompareRows now={result} before={result.previous} beforeLabel="lần trước" />
            <ReplayButton src={result.audio} label="Nghe lại bài nói" />
            <div>
              <h3>Chỗ bạn ngập ngừng giữa câu</h3>
              <StuckList points={result.stuck} />
            </div>
            <Heard words={result.words} text={result.text} />
          </section>
        )}

        {talk.attempts.length > 0 && (
          <section>
            <h2>Các lần luyện</h2>
            <ul className="rows">
              {[...talk.attempts].reverse().map((a) => (
                <TalkRow
                  key={a.id}
                  t={a}
                  result={`${a.steps_done}/${a.steps_total} bước`}
                  all={a.steps_done === a.steps_total}
                />
              ))}
            </ul>
          </section>
        )}
      </main>
    </>
  );
}
