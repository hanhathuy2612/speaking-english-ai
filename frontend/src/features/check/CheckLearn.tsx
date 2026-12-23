import { useState } from 'react';
import { api, postAudio } from '../../api/http';
import type { CheckReport, CheckReviewData, RetryResult } from '../../api/types';
import { Recorder } from '../../components/Recorder';
import { ReplayButton } from '../../components/ReplayButton';
import { LongRhythm } from '../../components/Rhythm';
import type { Status } from '../../components/ui';
import { useRecordings } from '../../hooks/useRecordings';
import { fmtClock } from '../../lib/check';
import { splitUnsure } from '../../lib/talks';
import type { WithAudio } from '../../lib/replay';
import { CompareRows, StuckList, useTalkRecorder } from '../talk/TalkParts';

/**
 * Learning from a check after it was scored (docs/features/talk-lessons.md): an AI review of your own
 * talk, review cards for the phrases you lacked, and the same question again. The check's numbers
 * never change, and the question is not given in later checks once you studied it.
 */
export function CheckLearn({ report }: { report: CheckReport }) {
  const [review, setReview] = useState<CheckReviewData | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const ask = async () => {
    setLoading(true);
    setError('');
    try {
      setReview(await api<CheckReviewData>(`/api/check/${report.id}/review`, { body: {} }));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  };

  if (!review)
    return (
      <section className="check-part">
        <h2>Học từ bài nói này</h2>
        <p className="muted">
          AI viết lại bài nói của bạn cho tự nhiên (giữ nguyên ý của bạn), gợi ý cách nói tiếp ở từng chỗ bí, và chọn ra
          các cụm từ nên học. Kết quả kiểm tra ở trên không đổi. Sau khi ôn, đề này sẽ không ra lại trong bài kiểm tra,
          để lần kiểm tra sau vẫn là đề bạn chưa chuẩn bị.
        </p>
        {error && <p className="form-error">{error}</p>}
        <div>
          <button className="btn btn-primary" disabled={loading} onClick={() => void ask()}>
            {loading ? 'AI đang soạn… (khoảng nửa phút)' : 'Học từ bài nói này'}
          </button>
        </div>
      </section>
    );

  return (
    <>
      <section className="check-part" aria-live="polite">
        <h2>Cách nói tự nhiên hơn</h2>
        <p className="check-better" lang="en">
          {splitUnsure(review.better, review.unsure ?? []).map((part, i) =>
            part.unsure ? (
              <mark key={i} className="check-unsure" title="Có vẻ AI tự thêm ý này">
                {part.text}
              </mark>
            ) : (
              <span key={i}>{part.text}</span>
            ),
          )}
        </p>
        {!!review.unsure?.length && (
          <p className="check-warn">
            Phần gạch chân có vẻ là ý AI tự thêm, không có trong bài nói của bạn. Đừng học thuộc phần đó, chỉ học cách
            nối câu.
          </p>
        )}
        {review.added_facts.length > 0 && (
          <p className="check-warn">
            AI có thêm chi tiết bạn không nói ({review.added_facts.join(', ')}). Khi nói lại, hãy dùng chi tiết thật của
            bạn.
          </p>
        )}
        {review.stuck.length > 0 && (
          <>
            <h3>Chỗ bạn bí, và cách nói tiếp</h3>
            <StuckList points={review.stuck} />
          </>
        )}
        <Phrases checkId={report.id!} phrases={review.phrases} />
      </section>
      <Retry report={report} />
    </>
  );
}

function Phrases({ checkId, phrases }: { checkId: number; phrases: CheckReviewData['phrases'] }) {
  const [picked, setPicked] = useState<string[]>(phrases.map((p) => p.say));
  const [done, setDone] = useState('');
  const add = async () => {
    try {
      const r = await api<{ added: number }>(`/api/check/${checkId}/cards`, { body: { phrases: picked } });
      setDone(
        r.added ? `Đã thêm ${r.added} thẻ. Ôn ở trang Ôn tập, theo lịch 1, 3, 7… ngày.` : 'Các cụm này đã có thẻ rồi.',
      );
    } catch (e) {
      setDone(e instanceof Error ? e.message : String(e));
    }
  };
  return (
    <>
      <h3>Cụm từ nên học</h3>
      <ul className="check-phrases">
        {phrases.map((p) => (
          <li key={p.say}>
            <label className="check-row">
              <input
                type="checkbox"
                checked={picked.includes(p.say)}
                onChange={(e) => setPicked(e.target.checked ? [...picked, p.say] : picked.filter((x) => x !== p.say))}
              />
              <span lang="en">{p.say}</span>
              <span className="muted small">{p.vi}</span>
            </label>
          </li>
        ))}
      </ul>
      {done ? (
        <p className="form-ok">{done}</p>
      ) : (
        <div>
          <button className="btn" disabled={!picked.length} onClick={() => void add()}>
            Thêm {picked.length} cụm vào thẻ ôn
          </button>
        </div>
      )}
    </>
  );
}

function Retry({ report }: { report: CheckReport }) {
  const [result, setResult] = useState<WithAudio<RetryResult> | null>(null);
  const [scoring, setScoring] = useState(false);
  const [failed, setFailed] = useState<Blob | null>(null); // a recording that was not scored, to send again
  const [status, setStatus] = useState<Status>({ text: '', state: '' });
  const keepRecording = useRecordings();

  const submit = async (blob: Blob) => {
    setScoring(true);
    setFailed(null);
    setStatus({ text: 'Đang nhận dạng và đo…', state: 'busy' });
    try {
      const r = await postAudio<RetryResult>(`/api/check/${report.id}/retry`, blob);
      setResult({ ...r, audio: keepRecording(blob) });
      setStatus({ text: '', state: '' });
    } catch (e) {
      setFailed(blob);
      setStatus({ text: `Không chấm được: ${e instanceof Error ? e.message : e}`, state: 'error' });
    } finally {
      setScoring(false);
    }
  };
  const { mic, elapsed } = useTalkRecorder((blob) => void submit(blob), setStatus);

  return (
    <section className="check-part">
      <h2>Nói lại đề này</h2>
      <p className="muted">
        Nói lại cả đề, dùng các cụm vừa học. Lần này chỉ là luyện tập: không tính vào bài kiểm tra.
      </p>
      <div className="box">
        <div className="box-in">
          <p className="prompt" lang="en">
            {report.prompt.text}
          </p>
        </div>
        <Recorder
          recording={mic.recording}
          disabled={scoring}
          elapsed={elapsed}
          goal={120}
          goalLabel={`Mục tiêu ${fmtClock(120)}.`}
          status={status.text ? status : { text: 'Dùng các cụm vừa học', state: '' }}
          onToggle={() => {
            if (!mic.recording) setResult(null);
            mic.toggle();
          }}
          onResend={failed && !scoring && !mic.recording ? () => void submit(failed) : undefined}
        />
      </div>
      {result && (
        <div aria-live="polite" className="check-part">
          <LongRhythm beats={result.beats} />
          <CompareRows now={result} before={result.first} beforeLabel="lần kiểm tra" />
          <h3>Chỗ còn ngập ngừng</h3>
          <StuckList points={result.stuck} />
          <ReplayButton src={result.audio} label="Nghe lại lần nói này" />
        </div>
      )}
    </section>
  );
}
