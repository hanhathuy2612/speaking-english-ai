import { useEffect, useState } from 'react';
import { api, postAudio } from '../../api/http';
import type { BenchItem } from '../../api/types';
import { AppBar } from '../../components/AppBar';
import { CheckIcon } from '../../components/Icons';
import { MicButton, MicMeter } from '../../components/MicButton';
import { Chip, type Status, StatusLine } from '../../components/ui';
import { useMic } from '../../hooks/useMic';
import '../../styles/bench.css';

/** Read-aloud page: records each sentence with its known reference for scripts/stt_bench.py. */
export function BenchPage() {
  const [items, setItems] = useState<BenchItem[]>([]);
  const [idx, setIdx] = useState(0);
  const [status, setStatus] = useState<Status>({ text: '', state: '' });

  useEffect(() => {
    document.title = 'Đọc theo câu mẫu';
    void (async () => {
      const list = await api<BenchItem[]>('/api/bench');
      setItems(list);
      const first = list.findIndex((x) => !x.done);
      setIdx(first < 0 ? 0 : first);
    })();
  }, []);

  const doneCount = items.filter((x) => x.done).length;
  const allDone = items.length > 0 && doneCount === items.length;

  useEffect(() => {
    if (items.length)
      setStatus({ text: allDone ? 'Đã thu đủ. Có thể chạy scripts/stt_bench để đo.' : 'Sẵn sàng', state: 'ready' });
  }, [allDone, items.length]);

  const mic = useMic({
    onRecorded: async (blob) => {
      const i = idx;
      await postAudio(`/api/bench/${i}`, blob);
      const next = items.map((x, k) => (k === i ? { ...x, done: true } : x));
      setItems(next);
      const nextIdx = next.findIndex((x, k) => k > i && !x.done);
      setIdx(nextIdx >= 0 ? nextIdx : Math.min(i + 1, next.length - 1));
      setStatus({ text: 'Đã lưu. Đọc câu tiếp theo.', state: 'ready' });
    },
    onTooShort: () => setStatus({ text: 'Thu quá ngắn, hãy đọc hết câu rồi mới bấm dừng.', state: 'warn' }),
    onError: (msg) => setStatus({ text: `Không mở được micro: ${msg}`, state: 'error' }),
    onRecording: () => setStatus({ text: 'Đang ghi âm', state: 'recording' }),
  });

  return (
    <>
      <AppBar />
      <main className="page narrow bench">
        <div>
          <h1>Đọc theo câu mẫu</h1>
          <p className="lead">
            Đọc tự nhiên như khi nói chuyện, không cần chậm hay cố phát âm chuẩn. Kết quả dùng để đo độ chính xác nhận
            dạng giọng nói.
          </p>
        </div>

        <section className="box">
          <div className="box-in">
            <div className="chips">
              <span className="eyebrow">{items.length > 0 && `Câu ${idx + 1}/${items.length}`}</span>
              <Chip tone={allDone ? 'success' : ''}>
                Đã thu {doneCount}/{items.length}
              </Chip>
            </div>
            <p className="bench-current" lang="en">
              {items[idx]?.text}
            </p>
          </div>
          <div className="you live">
            <StatusLine status={status} />
            <MicMeter mic={mic} />
            <div className="mic-row">
              <MicButton mic={mic} label="Bấm để đọc" stopLabel="Dừng và lưu" />
            </div>
          </div>
        </section>

        <section>
          <h2>Tất cả câu</h2>
          <p className="muted small">Bấm một câu để thu lại.</p>
          <ol className="bench-list">
            {items.map((it, i) => (
              <li key={it.text}>
                <button aria-current={i === idx} onClick={() => setIdx(i)}>
                  <span className={`tick${it.done ? ' on' : ''}`} aria-hidden>
                    <CheckIcon />
                  </span>
                  <span lang="en">{it.text}</span>
                  {it.done && <span className="sr-only">(đã thu)</span>}
                </button>
              </li>
            ))}
          </ol>
        </section>
      </main>
    </>
  );
}
