import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router';
import { api } from '../../api/http';
import type { CheckRow, Stage, Topic, UnitStatus } from '../../api/types';
import { AppBar } from '../../components/AppBar';
import { Lead } from '../../components/Lead';
import { BookIcon, CheckIcon, ChevronIcon, LockIcon, MicIcon, TargetIcon, XIcon } from '../../components/Icons';
import { LoadState } from '../../components/LoadState';
import { Chip } from '../../components/ui';
import { useLoad } from '../../hooks/useLoad';
import { fmtClock } from '../../lib/check';
import { fmtDate, fmtNum } from '../../lib/format';
import { unitLink, unitState } from '../../lib/roadmap';
import { requirementText } from '../../lib/stages';
import '../../styles/roadmap.css';

const STATE_CHIP = {
  done: { tone: 'success', text: 'Hoàn thành' },
  started: { tone: 'warning', text: 'Đang tập dở' },
  new: { tone: '', text: 'Chưa tập' },
} as const;

const STAGE_CHIP = {
  passed: { tone: 'success', text: 'Đã qua' },
  current: { tone: 'warning', text: 'Đang học' },
  locked: { tone: '', text: 'Chưa mở' },
} as const;

const PRACTICE = {
  drills: {
    to: '/sounds',
    title: 'Luyện phát âm',
    text: 'Năm nhóm câu nhắm vào các lỗi đã đo trên giọng bạn, cộng nhóm câu bạn từng đọc sai.',
    action: 'Mở trang Phát âm',
  },
  fluency: {
    to: '/fluency',
    title: 'Nói dài 4–3–2',
    text: 'Kể cùng một chuyện ba lần trong 4, 3 rồi 2 phút; app đo tốc độ và ngập ngừng từng lần.',
    action: 'Mở trang Nói dài',
  },
} as const;

const roomLink = (u: UnitStatus) => `/?unit=${encodeURIComponent(u.id)}`;

/** What to do now, in the two fields: the next unit, or the stage's own exercise when no unit is open. */
function Hero({ unit, stage }: { unit?: UnitStatus; stage?: Stage }) {
  const practice = stage?.practice && PRACTICE[stage.practice];
  if (unit) {
    const learn = unit.lesson && !unit.lesson_done;
    return (
      <section className="hero" aria-label="Bài tiếp theo">
        <div className="them live">
          <p className="them-who">Bài tiếp theo</p>
          <p className="them-line" lang="en">
            {unit.title}
          </p>
          <p className="soft">{unit.goal}</p>
        </div>
        <div className="you live">
          <p className="mic-status">
            {learn ? 'Học trước các câu nên dùng' : unit.lesson ? 'Bạn đã học bài giảng' : `${unit.questions} câu hỏi`}
          </p>
          {learn ? (
            <Link className="mic" to={unitLink(unit)}>
              <BookIcon size={24} />
              Học bài giảng
            </Link>
          ) : (
            <Link className="mic" to={roomLink(unit)}>
              <MicIcon size={24} />
              Bắt đầu đóng vai
            </Link>
          )}
          {unit.lesson && (
            <Link className="btn btn-ghost" to={learn ? roomLink(unit) : unitLink(unit)}>
              {learn ? 'Vào đóng vai luôn' : 'Xem lại bài giảng'}
            </Link>
          )}
        </div>
      </section>
    );
  }
  // Every open unit is done: the stage's exercise, or the check that opens the next stage.
  const step =
    practice && stage.requirements.some((r) => !r.met && r.kind !== 'check')
      ? practice
      : stage?.requirements.some((r) => !r.met && r.kind === 'check')
        ? {
            to: '/check',
            title: 'Làm bài kiểm tra nói',
            text: 'Đạt mức của giai đoạn này thì giai đoạn sau mở ra.',
            action: 'Làm bài kiểm tra',
          }
        : null;
  if (!step) return null;
  return (
    <section className="hero" aria-label="Bước tiếp theo">
      <div className="them live">
        <p className="them-who">Bước tiếp theo</p>
        <p className="them-line">{step.title}</p>
        <p className="soft">{step.text}</p>
      </div>
      <div className="you live">
        <Link className="mic" to={step.to}>
          <MicIcon size={24} />
          {step.action}
        </Link>
      </div>
    </section>
  );
}

function UnitRow({ u, next }: { u: UnitStatus; next: boolean }) {
  const st = unitState(u);
  const chip = STATE_CHIP[st];
  return (
    <li>
      <Link className={`unit-row${next ? ' next' : ''}`} to={unitLink(u)}>
        <span className={`tick${st === 'done' ? ' on' : ''}`} aria-hidden>
          <CheckIcon />
        </span>
        <span className="row-main">
          <span className="unit-title" lang="en">
            {u.title}
          </span>
          <span className="muted small">{u.goal}</span>
          <span className="muted small">
            {u.lesson ? `Bài giảng + ${u.questions} câu hỏi` : `${u.questions} câu hỏi`}
            {u.sessions > 0 && `, đã tập ${u.sessions} lần, gần nhất ${fmtDate(u.last_at!, false)}`}
          </span>
        </span>
        <Chip tone={next ? 'warning' : chip.tone}>{next ? 'Bài tiếp theo' : chip.text}</Chip>
      </Link>
    </li>
  );
}

function TopicBlock({ t, nextId }: { t: Topic; nextId: string | null }) {
  const done = t.units.filter((u) => u.done).length;
  return (
    <div>
      <div className="topic-head">
        <h3>{t.title}</h3>
        <span className="muted small">
          {done}/{t.units.length} bài
        </span>
      </div>
      <p className="muted small">{t.description}</p>
      <ul className="unit-list">
        {t.units.map((u) => (
          <UnitRow key={u.id} u={u} next={u.id === nextId} />
        ))}
      </ul>
    </div>
  );
}

function StageSection({ s, index, nextId }: { s: Stage; index: number; nextId: string | null }) {
  const chip = STAGE_CHIP[s.status];
  const locked = s.status === 'locked';
  const checkMissing = s.requirements.some((r) => r.kind === 'check' && !r.met);
  const practice = s.practice && PRACTICE[s.practice];
  const units = s.topics.flatMap((t) => t.units);
  return (
    <details className="stage" open={s.status === 'current'}>
      <summary>
        <span className={`num-box ${s.status}`} aria-hidden>
          {s.status === 'passed' ? <CheckIcon size={18} width={3} /> : locked ? <LockIcon size={18} /> : index + 1}
        </span>
        <span className="row-main">
          <h2>
            Giai đoạn {index + 1}: {s.title}
          </h2>
          <span className="muted small">
            {units.length
              ? `${units.filter((u) => u.done).length}/${units.length} bài đã hoàn thành`
              : practice && practice.title}
          </span>
        </span>
        <Chip tone={chip.tone}>{chip.text}</Chip>
        <ChevronIcon size={20} />
      </summary>

      <div className="stage-body">
        <p className="stage-goal">{s.goal}</p>
        {s.requirements.length > 0 && (
          <div>
            <h3>{s.status === 'passed' ? 'Tiêu chí của giai đoạn' : 'Để qua giai đoạn này'}</h3>
            <ul className="criteria">
              {s.requirements.map((r, i) => {
                const { label, value } = requirementText(r);
                return (
                  <li key={i}>
                    <span className={`tick ${r.met ? 'on' : 'no'}`} aria-hidden>
                      {r.met ? <CheckIcon /> : <XIcon />}
                    </span>
                    <span>
                      {label}
                      <span className="sr-only">{r.met ? ': đạt' : ': chưa đạt'}</span>
                    </span>
                    <span className="criterion-value">{value}</span>
                  </li>
                );
              })}
            </ul>
            {s.status === 'current' && checkMissing && (
              <Link className="btn stage-link" to="/check">
                <TargetIcon size={18} />
                Làm bài kiểm tra nói
              </Link>
            )}
          </div>
        )}
        {practice && (
          <div>
            <h3>{practice.title}</h3>
            <p className="muted">{practice.text}</p>
            <Link className="btn stage-link" to={practice.to}>
              {practice.action}
            </Link>
          </div>
        )}
        {locked && units.length > 0 && <p className="muted">Giai đoạn này chưa mở, nhưng bạn vẫn tập trước được.</p>}
        {s.topics.map((t) => (
          <TopicBlock key={t.id} t={t} nextId={nextId} />
        ))}
      </div>
    </details>
  );
}

/** Cards due today and the speaking check: the placement test first, then the latest result. */
function Today({ due, checks }: { due: number; checks: CheckRow[] }) {
  const last = checks[checks.length - 1];
  return (
    <div className="today">
      <section aria-label="Ôn tập">
        <span className="figure-value">{due}</span>
        <div className="row-main">
          <b>{due ? 'thẻ ôn đến hạn hôm nay' : 'thẻ ôn đến hạn, bạn đã ôn hết'}</b>
          <p className="muted small">Câu bạn từng được sửa và mẫu câu chưa dùng</p>
        </div>
        <Link className="btn" to="/review">
          Ôn tập
        </Link>
      </section>
      <section aria-label="Bài kiểm tra nói">
        <span className="figure-value">{last ? `${last.passed}/${last.total}` : '0'}</span>
        <div className="row-main">
          <b>{last ? 'tiêu chí kiểm tra đã đạt' : 'bài kiểm tra nói đã làm'}</b>
          <p className="muted small">
            {last
              ? `${fmtDate(last.created_at, false)}: nói ${fmtClock(last.duration_s)}, ${fmtNum(last.wpm_speaking)} từ/phút khi nói, ${fmtNum(last.hesitations_per_100)} lần ngập ngừng / 100 từ`
              : 'Nói 2 phút về một đề chưa chuẩn bị để lấy số đo ban đầu.'}
          </p>
        </div>
        <Link className={`btn${last ? '' : ' btn-primary'}`} to="/check">
          {last ? 'Kiểm tra lại' : 'Bắt đầu'}
        </Link>
      </section>
    </div>
  );
}

export function RoadmapPage() {
  const [stages, setStages] = useState<Stage[] | null>(null);
  const [nextId, setNextId] = useState<string | null>(null);
  const [checks, setChecks] = useState<CheckRow[] | null>(null);
  const [due, setDue] = useState(0);

  useEffect(() => {
    document.title = 'Lộ trình luyện nói';
  }, []);

  // All together: what sits above the stages would push them down if it came later.
  const { error, retry } = useLoad(
    useCallback(async () => {
      const [data, check, review] = await Promise.all([
        api<{ stages: Stage[]; next_unit: string | null }>('/api/stages'),
        api<{ checks: CheckRow[] }>('/api/check'),
        api<{ due: number }>('/api/review/count'),
      ]);
      setStages(data.stages);
      setNextId(data.next_unit);
      setChecks(check.checks);
      setDue(review.due);
    }, []),
  );

  const passed = stages?.filter((s) => s.status === 'passed').length ?? 0;
  const next = stages?.flatMap((s) => s.topics.flatMap((t) => t.units)).find((u) => u.id === nextId);

  return (
    <>
      <AppBar />
      <main className="page roadmap">
        <div>
          <div className="roadmap-head">
            <h1>Lộ trình luyện nói</h1>
            {stages && (
              <span className="muted">
                Đã qua {passed}/{stages.length} giai đoạn
              </span>
            )}
          </div>
          <Lead summary="Năm giai đoạn, đi lần lượt. Đạt đủ tiêu chí thì mở giai đoạn sau.">
            Một giai đoạn chỉ mở khi giai đoạn trước đạt đủ tiêu chí, và tiêu chí là số đo: bài đã hoàn thành, độ chính
            xác khi đọc, kết quả bài kiểm tra nói. Mức kiểm tra tăng dần qua từng giai đoạn, tới mức đích ở giai đoạn 4.
            Cần luyện gấp một bài chưa mở (ví dụ sắp phỏng vấn) thì vẫn chọn được ở Phòng tập.
          </Lead>
        </div>
        {!stages && <LoadState error={error} onRetry={retry} cards={3} />}
        {stages && <Hero unit={next} stage={stages.find((s) => s.status === 'current')} />}
        {checks && <Today due={due} checks={checks} />}
        {stages && (
          <div>
            {stages.map((s, i) => (
              <StageSection key={s.id} s={s} index={i} nextId={nextId} />
            ))}
          </div>
        )}
      </main>
    </>
  );
}
