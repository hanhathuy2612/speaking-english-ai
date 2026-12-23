import type { Metrics, UnitInfo } from '../../api/types';
import { CheckIcon, ChevronIcon } from '../../components/Icons';

const TIMING: [keyof Metrics, string][] = [
  ['stt_ms', 'Nhận dạng giọng nói'],
  ['llm_first_ms', 'Chữ đầu tiên của AI'],
  ['first_audio_ms', 'Âm thanh đầu tiên'],
  ['total_ms', 'Cả lượt'],
];

const seconds = (ms?: number) => (ms ? `${(ms / 1000).toFixed(1)} giây` : '-');

/** The unit's target phrases, ticked once said. */
export function Phrases({ phrases, used }: { phrases: { say: string }[]; used: number[] }) {
  return (
    <ul className="phrases">
      {phrases.map((p, i) => (
        <li key={p.say}>
          <span className={`tick${used.includes(i) ? ' on' : ''}`} aria-hidden>
            <CheckIcon />
          </span>
          <span lang="en">{p.say}</span>
          {used.includes(i) && <span className="sr-only">(đã dùng)</span>}
        </li>
      ))}
    </ul>
  );
}

/** Goal, target phrases and timings: a column on wide screens, a bottom sheet on narrow ones. */
export function Sidebar({
  unit,
  used,
  metrics,
  conf,
}: {
  unit: UnitInfo | null;
  used: number[];
  metrics: Metrics;
  conf: number | null;
}) {
  const phrases = unit?.phrases ?? [];
  return (
    <div className="sidebar">
      <section>
        <h2>Mục tiêu</h2>
        <p className="muted">{unit?.goal}</p>
      </section>
      <section>
        <h2>
          Mẫu câu {used.length}/{phrases.length}
        </h2>
        <Phrases phrases={phrases} used={used} />
      </section>
      <details className="tech">
        <summary>
          Chỉ số kỹ thuật
          <ChevronIcon />
        </summary>
        <dl>
          {TIMING.map(([k, label]) => (
            <div key={k}>
              <dt>{label}</dt>
              <dd>{seconds(metrics[k])}</dd>
            </div>
          ))}
          <div>
            <dt>Độ tin cậy nhận dạng</dt>
            <dd>{conf == null ? '-' : conf.toFixed(2)}</dd>
          </div>
        </dl>
        {unit?.stt && <p title="Cấu hình nhận dạng giọng nói đang chạy">{unit.stt}</p>}
      </details>
    </div>
  );
}
