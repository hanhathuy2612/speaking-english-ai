import { useEffect, useState } from 'react';
import { api } from '../../api/http';
import type { HistorySession, HistoryTurn } from '../../api/types';
import { ReplayButton } from '../../components/ReplayButton';
import { Chip } from '../../components/ui';

/** The answers of one past session, each with its recording and NOTE (docs/features/session-history.md). */
export function SessionDetail({ session }: { session: HistorySession }) {
  const [turns, setTurns] = useState<HistoryTurn[] | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let live = true;
    api<HistoryTurn[]>(`/api/history/sessions/${session.id}/turns`)
      .then((data) => live && setTurns(data))
      .catch((e: unknown) => live && setError(e instanceof Error ? e.message : String(e)));
    return () => {
      live = false;
    };
  }, [session.id]);

  const recorded = turns?.filter((t) => t.audio_url).length ?? 0;
  const spoken = turns?.filter((t) => t.source === 'voice').length ?? 0;

  return (
    <div className="session-detail">
      {error && <p>Chưa tải được câu trả lời: {error}</p>}
      {!error && turns === null && <p className="muted">Đang tải…</p>}
      {turns && spoken > recorded && (
        <p className="muted small">
          {recorded ? `Còn ${spoken - recorded} lượt nói` : 'Các lượt nói của buổi này'} không còn file ghi âm (chỉ lưu
          khi SAVE_AUDIO_DIR được đặt trong .env).
        </p>
      )}
      <ol>
        {turns?.map((t) => (
          <li key={t.id}>
            <p className="turn-question" lang="en">
              {t.question}
            </p>
            <p className="turn-answer" lang="en">
              {t.answer}
            </p>
            <div className="chips">
              <ReplayButton src={t.audio_url ?? undefined} />
              {t.source === 'text' && <Chip>Gõ chữ</Chip>}
              {t.unclear ? <Chip tone="warning">AI chưa trả lời (nghe chưa rõ hoặc chưa phải tiếng Anh)</Chip> : null}
              {t.wpm_speaking != null && <Chip>{t.wpm_speaking} từ/phút</Chip>}
            </div>
            {t.note && (
              <div className="turn-note">
                <p className="small">Cách nói tự nhiên hơn</p>
                <p lang="en">{t.note}</p>
              </div>
            )}
          </li>
        ))}
      </ol>
    </div>
  );
}
