import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router';
import { api } from '../../api/http';
import type { HistorySession } from '../../api/types';
import { useUser } from '../../auth/AuthContext';
import { AppBar } from '../../components/AppBar';
import { ChevronIcon, TrashIcon } from '../../components/Icons';
import { LoadState } from '../../components/LoadState';
import { Chip } from '../../components/ui';
import { useLoad } from '../../hooks/useLoad';
import { type Delta, fmtDate, fmtNum, latestWithDelta } from '../../lib/format';
import '../../styles/history.css';
import { LineChart } from './LineChart';
import { SessionDetail } from './SessionDetail';

function Figure({ label, value, unit = '', delta }: { label: string; value: string; unit?: string; delta?: Delta }) {
  return (
    <div>
      <p className="figure-value">
        {value} {unit && <span className="figure-unit">{unit}</span>}
      </p>
      <p className="figure-name">{label}</p>
      <p className={`figure-delta${delta?.tone ? ` ${delta.tone}` : ''}`}>{delta?.text}</p>
    </div>
  );
}

function Figures({ sessions }: { sessions: HistorySession[] }) {
  const completed = sessions.filter((s) => s.completed).length;
  const spoken = sessions.reduce((a, s) => a + s.spoken_turns, 0);
  const words = sessions.reduce((a, s) => a + s.words, 0);
  return (
    <section className="figures" aria-label="Tóm tắt">
      <Figure label="buổi tập" value={`${sessions.length}`} delta={{ text: `${completed} buổi làm đủ câu hỏi` }} />
      <Figure label="lượt nói bằng giọng" value={`${spoken}`} delta={{ text: `${words} từ đã nói` }} />
    </section>
  );
}

/** One measure: its latest value, the change since the first session, and the line over all sessions. */
function Trend({
  sessions,
  field,
  title,
  text,
  unit,
  lowerIsBetter = false,
  max,
  none,
}: {
  sessions: HistorySession[];
  field: 'wpm_speaking' | 'pauses_per_100_words' | 'shadow_accuracy';
  title: string;
  text: string;
  unit: string;
  lowerIsBetter?: boolean;
  max?: number;
  none?: string;
}) {
  const { value, delta } = latestWithDelta(
    sessions.map((s) => s[field]),
    lowerIsBetter,
  );
  return (
    <figure className="trend">
      <figcaption>
        <h2>{title}</h2>
        <Figure
          label={text}
          value={fmtNum(value)}
          unit={value == null ? '' : unit}
          delta={value == null && none ? { text: none } : delta}
        />
      </figcaption>
      <LineChart sessions={sessions} field={field} unit={unit} max={max} />
    </figure>
  );
}

type ListProps = {
  sessions: HistorySession[];
  openId: number | null;
  onOpen: (s: HistorySession) => void;
  onDelete: (s: HistorySession) => void;
};

function sessionLine(s: HistorySession): string {
  const parts = [
    `${s.spoken_turns}/${s.turns} lượt nói bằng giọng`,
    `${fmtNum(s.wpm_speaking)} từ/phút khi nói`,
    `${fmtNum(s.pauses_per_100_words)} ngắt dài / 100 từ`,
    `${s.phrases_used}/${s.phrase_total} mẫu câu`,
  ];
  if (s.shadow_accuracy != null) parts.push(`nói lại đúng ${s.shadow_accuracy}% (${s.shadow_attempts} lần)`);
  return parts.join(', ');
}

function Sessions({ sessions, openId, onOpen, onDelete }: ListProps) {
  return (
    <section>
      <h2>Các buổi tập</h2>
      <ul className="sessions">
        {[...sessions].reverse().map((s) => (
          <li key={s.id} className={s.id === openId ? 'open' : undefined}>
            <div className="session-row">
              <button className="session-open" aria-expanded={s.id === openId} onClick={() => onOpen(s)}>
                <span className="row-date">{fmtDate(s.started_at)}</span>
                <span className="row-main">
                  <span className="row-title" lang="en">
                    {s.unit_title}
                  </span>
                  <span className="muted small">{sessionLine(s)}</span>
                </span>
                <Chip tone={s.completed ? 'success' : ''}>{s.completed ? 'Hoàn thành' : 'Dở dang'}</Chip>
                <ChevronIcon size={20} />
              </button>
              <button
                className="icon-btn"
                aria-label={`Xóa buổi tập ${fmtDate(s.started_at)}`}
                title="Xóa buổi tập"
                onClick={() => onDelete(s)}
              >
                <TrashIcon size={18} />
              </button>
            </div>
            {s.id === openId && <SessionDetail session={s} />}
          </li>
        ))}
      </ul>
    </section>
  );
}

export function HistoryPage() {
  const admin = useUser().role === 'admin'; // /bench is an admin tool
  const [data, setData] = useState<{ enabled: boolean; sessions: HistorySession[] } | null>(null);
  const [openId, setOpenId] = useState<number | null>(null);

  const load = useCallback(async () => {
    setData(await api<{ enabled: boolean; sessions: HistorySession[] }>('/api/history/sessions'));
  }, []);

  useEffect(() => {
    document.title = 'Tiến bộ luyện nói';
  }, []);
  const { error, retry } = useLoad(load);

  const onDelete = async (s: HistorySession) => {
    if (!confirm(`Xóa buổi tập ${fmtDate(s.started_at)} (${s.unit_title})? Không thể hoàn tác.`)) return;
    await api(`/api/history/sessions/${s.id}`, { method: 'DELETE' });
    if (s.id === openId) setOpenId(null);
    retry();
  };

  const sessions = data?.sessions ?? [];
  const message = !data
    ? null
    : !data.enabled
      ? 'Lịch sử đang tắt (DATABASE_URL trong .env để trống).'
      : !sessions.length
        ? 'Chưa có buổi tập nào. Hãy vào Phòng tập và trả lời vài câu, kết quả sẽ hiện ở đây.'
        : null;

  return (
    <>
      <AppBar />
      <main className="page history">
        <div>
          <h1>Tiến bộ luyện nói</h1>
          <p className="lead">
            Tính trên các lượt trả lời bằng giọng nói, máy nghe rõ. Tốc độ chỉ tính câu từ 10 từ trở lên.
          </p>
        </div>

        {!data && <LoadState error={error} onRetry={retry} cards={3} />}
        {message && <p>{message}</p>}

        {!message && sessions.length > 0 && (
          <>
            <Figures sessions={sessions} />
            <section className="trends">
              <Trend
                sessions={sessions}
                field="wpm_speaking"
                title="Tốc độ khi nói"
                text="Buổi gần nhất. Cao hơn là trôi chảy hơn."
                unit="từ/phút"
              />
              <Trend
                sessions={sessions}
                field="pauses_per_100_words"
                title="Ngắt dài"
                text="Số lần dừng quá 0,7 giây, buổi gần nhất. Thấp hơn là tốt hơn."
                unit="lần / 100 từ"
                lowerIsBetter
              />
              <Trend
                sessions={sessions}
                field="shadow_accuracy"
                title="Đọc đúng câu mẫu"
                text="Từ máy nghe đúng khi nói lại, buổi gần nhất. Cao hơn là phát âm rõ hơn."
                unit="%"
                max={100}
                none="Chưa có lần nói lại câu mẫu nào"
              />
            </section>
            <Sessions
              sessions={sessions}
              openId={openId}
              onOpen={(s) => setOpenId((id) => (id === s.id ? null : s.id))}
              onDelete={onDelete}
            />
          </>
        )}
        {admin && (
          <p className="muted small">
            Máy nghe sai nhiều từ bạn nói đúng? Đo lại độ chính xác nhận dạng ở trang{' '}
            <Link to="/bench">Đo nhận dạng</Link>.
          </p>
        )}
      </main>
    </>
  );
}
