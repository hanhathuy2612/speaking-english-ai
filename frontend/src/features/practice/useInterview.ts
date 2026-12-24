import { useCallback, useEffect, useReducer, useRef } from 'react';
import type {
  AnswerStep,
  Metrics,
  RetellResult,
  ServerMessage,
  SessionSummary,
  ShadowResult,
  Speech,
  UnitInfo,
  UnclearReason,
  Topic,
  UnitStatus,
  UnitsResponse,
} from '../../api/types';
import { api } from '../../api/http';
import type { Status } from '../../components/ui';
import { useAudioQueue } from '../../hooks/useAudioQueue';
import { useRecordings } from '../../hooks/useRecordings';
import type { WithAudio } from '../../lib/replay';
import { allUnits, pickUnit } from '../../lib/roadmap';
import { useSessionSocket } from './useSessionSocket';

export type ChatItem =
  | { id: number; kind: 'ai'; turn: number; text: string; audio: string[] } // audio: its sentences, for "Nghe lại"
  | {
      id: number;
      kind: 'me';
      turn: number;
      text: string;
      speech: Speech;
      unclear: UnclearReason | null;
      audio?: string; // object URL of the recording, for "Nghe lại" (spoken answers only)
      note?: string; // the NOTE on this answer, kept next to it when the session moves on
    }
  | { id: number; kind: 'summary'; summary: SessionSummary };

export type InterviewState = {
  topics: Topic[];
  next: UnitStatus | null; // the unit to do next, offered at the end of a session (this one if only its lesson is missing)
  unitId: string;
  unit: UnitInfo | null;
  items: ChatItem[];
  used: number[];
  progress: { q: number; n: number; done: boolean } | null;
  coach: { text: string; retry: boolean; steps: AnswerStep[] } | null;
  shadow: { waiting: boolean; result: WithAudio<ShadowResult> | null };
  retell: { waiting: boolean; result: WithAudio<RetellResult> | null }; // "Trả lời lại dài hơn"
  metrics: Metrics;
  conf: number | null;
  status: Status;
  busy: boolean; // the server is working on what we sent last: no new recording until its turn_done
  waiting: 'me' | 'ai' | null; // whose bubble is on its way: the transcript, or the reply
  speaking: boolean; // the partner's voice is playing
  noteLoading: boolean; // "Nghe câu này" was tapped, its audio has not arrived
  offline: boolean; // connection dropped, reconnecting
  lost: boolean; // reconnected, but the server no longer has this session
  canUndo: boolean;
  turn: number;
  lastMeTurn: number | null; // turn of the last accepted answer, removed on undo
};

const PREPARING: Status = { text: 'Đang chuẩn bị bài…', state: 'busy' };
const READY: Status = { text: 'Sẵn sàng, mời bạn trả lời', state: 'ready' };
const FINISHED: Status = { text: 'Xong buổi này. Xem tổng kết rồi chọn bài tiếp theo.', state: 'ready' };

const initial: InterviewState = {
  topics: [],
  next: null,
  unitId: '',
  unit: null,
  items: [],
  used: [],
  progress: null,
  coach: null,
  shadow: { waiting: false, result: null },
  retell: { waiting: false, result: null },
  metrics: {},
  conf: null,
  status: PREPARING,
  busy: true,
  waiting: 'ai',
  speaking: false,
  noteLoading: false,
  offline: false,
  lost: false,
  canUndo: false,
  turn: 0,
  lastMeTurn: null,
};

type Action =
  | { type: 'topics'; topics: Topic[]; next: UnitStatus | null }
  | { type: 'select'; unitId: string }
  | { type: 'server'; msg: ServerMessage; audio?: string }
  | { type: 'aiSentence'; turn: number; text: string; audio: string | null }
  | { type: 'sent' } // an answer is on its way to the server
  | { type: 'noteLoading'; on: boolean }
  | { type: 'speaking'; on: boolean }
  | { type: 'offline'; offline: boolean }
  | { type: 'lost' }
  | { type: 'status'; status: Status }
  | { type: 'shadowWaiting'; waiting: boolean }
  | { type: 'retellWaiting'; waiting: boolean };

let nextId = 1;
const noShadow = { waiting: false, result: null };
const noRetell = { waiting: false, result: null };

function reducer(s: InterviewState, a: Action): InterviewState {
  switch (a.type) {
    case 'topics':
      return { ...s, topics: a.topics, next: a.next };
    case 'select':
      return { ...s, unitId: a.unitId, status: PREPARING, busy: true, waiting: null, noteLoading: false, lost: false };
    case 'sent':
      return { ...s, busy: true, status: { text: 'Đang gửi…', state: 'busy' } };
    case 'noteLoading':
      return { ...s, noteLoading: a.on };
    case 'speaking':
      return s.speaking === a.on ? s : { ...s, speaking: a.on };
    case 'offline':
      return { ...s, offline: a.offline };
    case 'lost':
      return { ...s, offline: false, lost: true, busy: false, waiting: null, noteLoading: false, canUndo: false };
    case 'status':
      return { ...s, status: a.status };
    case 'shadowWaiting':
      return { ...s, shadow: { ...s.shadow, waiting: a.waiting } };
    case 'retellWaiting':
      return { ...s, retell: { ...s.retell, waiting: a.waiting } };
    case 'aiSentence': {
      // The interviewer's text appears sentence by sentence as the audio starts playing.
      const i = s.items.findIndex((it) => it.kind === 'ai' && it.turn === a.turn);
      const audio = a.audio ? [a.audio] : [];
      if (i < 0) {
        const it: ChatItem = { id: nextId++, kind: 'ai', turn: a.turn, text: a.text, audio };
        return { ...s, waiting: null, items: [...s.items, it] };
      }
      const items = [...s.items];
      const it = items[i] as Extract<ChatItem, { kind: 'ai' }>;
      items[i] = { ...it, text: `${it.text} ${a.text}`, audio: [...it.audio, ...audio] };
      return { ...s, waiting: null, items };
    }
    case 'server':
      return onServer(s, a.msg, a.audio);
  }
}

/** `audio`: object URL of the recording a transcript, shadow_result or retell_result came from. */
function onServer(s: InterviewState, m: ServerMessage, audio?: string): InterviewState {
  switch (m.type) {
    case 'started':
      return {
        ...s,
        unit: m.unit,
        items: [],
        progress: null,
        waiting: 'ai',
        used: [],
        coach: null,
        shadow: noShadow,
        retell: noRetell,
        canUndo: false,
        turn: 0,
        lastMeTurn: null,
      };
    case 'status':
      return {
        ...s,
        // Reading the NOTE again or answering again shows its result in the coach card, not as a message.
        waiting: m.msg === 'thinking' ? 'ai' : s.shadow.waiting || s.retell.waiting ? null : 'me',
        status: { text: m.msg === 'transcribing' ? 'Đang nhận dạng giọng nói…' : 'AI đang trả lời…', state: 'busy' },
      };
    case 'transcript': {
      const turn = s.turn + 1;
      const me = { id: nextId++, kind: 'me' as const, turn, text: m.text, speech: m.speech, unclear: m.reason, audio };
      if (m.unclear) {
        return {
          ...s,
          turn,
          waiting: null,
          items: [...s.items, me],
          conf: m.conf,
          canUndo: false,
          status: {
            text: m.reason === 'not_english' ? 'Hãy trả lời bằng tiếng Anh nhé.' : 'Máy nghe chưa rõ, bạn nói lại nhé.',
            state: 'warn',
          },
        };
      }
      return {
        ...s,
        turn,
        waiting: 'ai',
        lastMeTurn: turn,
        items: [...s.items, me],
        used: m.used,
        conf: m.conf,
        canUndo: false,
        coach: null,
        shadow: noShadow,
        retell: noRetell,
      };
    }
    case 'undone':
      return {
        ...s,
        items: s.items.filter(
          (it) => it.kind !== 'summary' && !('turn' in it && it.turn === s.lastMeTurn && s.lastMeTurn !== null),
        ),
        lastMeTurn: null,
        used: m.used,
        coach: null,
        shadow: noShadow,
        retell: noRetell,
        status: { text: 'Đã bỏ lượt vừa rồi. Hãy trả lời lại.', state: 'ready' },
      };
    case 'progress':
      return { ...s, progress: { q: m.q, n: m.n, done: m.done } };
    case 'summary': {
      const { type: _type, ...summary } = m;
      return {
        ...s,
        items: [...s.items.filter((it) => it.kind !== 'summary'), { id: nextId++, kind: 'summary', summary }],
      };
    }
    case 'note':
      return m.text
        ? {
            ...s,
            coach: { text: m.text, retry: m.retry, steps: m.steps ?? [] },
            shadow: noShadow,
            retell: noRetell,
            items: s.items.map((it) => (it.kind === 'me' && it.turn === s.lastMeTurn ? { ...it, note: m.text } : it)),
          }
        : s;
    case 'shadow_result': {
      const { type: _type, ...result } = m;
      return { ...s, shadow: { waiting: false, result: { ...result, audio } } };
    }
    case 'retell_result': {
      const { type: _type, ...result } = m;
      return { ...s, retell: { waiting: false, result: { ...result, audio } } };
    }
    case 'metrics': {
      const { type: _type, ...metrics } = m;
      return { ...s, metrics };
    }
    case 'turn_done':
      return {
        ...s,
        busy: false,
        waiting: null,
        canUndo: !!m.can_undo,
        // What this turn had to say (an error, "nghe chưa rõ") stays readable until the next answer.
        status: s.status.state !== 'busy' ? s.status : s.progress?.done ? FINISHED : READY,
      };
    case 'error':
      return { ...s, noteLoading: false, waiting: null, status: { text: m.msg, state: 'error' } };
    case 'sentence':
    case 'resumed':
      return s; // handled outside the reducer
  }
}

type AudioMeta = { text: string; role: 'ai' | 'model' | 'replay'; turn: number; audio: string | null };

/** The interview session: protocol state, audio playback and actions. The connection itself is in useSessionSocket. */
export function useInterview(requestedUnit: string | null) {
  const [state, dispatch] = useReducer(reducer, initial);
  const pending = useRef<Omit<AudioMeta, 'audio'> | null>(null);
  // Mirrors state.turn but is updated synchronously per message, because audio frames of a turn
  // can arrive before React re-renders.
  const turnRef = useRef(0);
  const keep = useRecordings();
  const lastRecording = useRef<string | null>(null); // recording waiting for its transcript
  const starting = useRef(true); // until "started": what still arrives belongs to the previous unit
  const quiet = useRef(false); // the microphone is open: show sentences, do not play them
  const noteAudio = useRef(new Map<string, string>()); // NOTE -> its audio, so listening again is instant

  const audio = useAudioQueue<AudioMeta>(
    (meta) => {
      dispatch({ type: 'speaking', on: meta.role !== 'model' }); // the NOTE is not the partner speaking
      if (meta.role === 'ai') dispatch({ type: 'aiSentence', turn: meta.turn, text: meta.text, audio: meta.audio });
    },
    () =>
      dispatch({
        type: 'status',
        status: { text: 'Trình duyệt chưa cho tự phát tiếng. Bấm nút loa để nghe câu hỏi.', state: 'warn' },
      }),
    () => dispatch({ type: 'speaking', on: false }),
  );

  const speak = (meta: Omit<AudioMeta, 'audio'>, data: Blob | null) => {
    const url = data && keep(new Blob([data], { type: 'audio/mpeg' }));
    if (meta.role === 'model') {
      dispatch({ type: 'noteLoading', on: false });
      if (url) noteAudio.current.set(meta.text, url);
    }
    audio.enqueue({ ...meta, audio: url }, quiet.current ? null : url);
  };

  /** Topics with their practice status, and the unit to do next. */
  const loadUnits = useCallback(async () => {
    const { topics, next_unit } = await api<UnitsResponse>('/api/units');
    const nextId = pickUnit(topics, null, next_unit);
    dispatch({ type: 'topics', topics, next: allUnits(topics).find((u) => u.id === nextId && !u.done) ?? null });
    return { topics, next_unit };
  }, []);

  const socket = useSessionSocket({
    onFrame: (frame) => {
      if (typeof frame !== 'string') {
        // binary frame = MP3 for the sentence announced just before
        if (pending.current) speak(pending.current, frame);
        pending.current = null;
        return;
      }
      const msg = JSON.parse(frame) as ServerMessage;
      if (msg.type === 'started') {
        starting.current = false;
        turnRef.current = 0;
        noteAudio.current.clear();
      }
      if (starting.current) return;
      if (msg.type === 'sentence') {
        const meta = { text: msg.text, role: msg.role, turn: turnRef.current };
        if (msg.audio) pending.current = meta;
        else speak(meta, null);
        return;
      }
      if (msg.type === 'transcript') turnRef.current += 1;
      if (msg.type === 'transcript' || msg.type === 'shadow_result' || msg.type === 'retell_result') {
        // The answer to the recording sent last: keep it for "Nghe lại".
        dispatch({ type: 'server', msg, audio: lastRecording.current ?? undefined });
        lastRecording.current = null;
        return;
      }
      dispatch({ type: 'server', msg });
      if (msg.type === 'summary') void loadUnits().catch(() => {}); // this unit may be done now
    },
    onOffline: (offline) => dispatch({ type: 'offline', offline }),
    onLost: () => dispatch({ type: 'lost' }),
  });
  const { send } = socket;

  const startUnit = useCallback(
    (unitId: string) => {
      audio.stop();
      starting.current = true;
      pending.current = null;
      dispatch({ type: 'select', unitId });
      send({ type: 'start', unit: unitId });
    },
    [audio.stop, send],
  );

  /** First load: pick the unit and start it. Also behind "Thử lại" when the server did not answer. */
  const open = useCallback(async () => {
    dispatch({ type: 'status', status: PREPARING });
    try {
      const { topics, next_unit } = await loadUnits();
      const first = pickUnit(topics, requestedUnit, next_unit);
      if (first) startUnit(first);
      else dispatch({ type: 'status', status: { text: 'Chưa có bài nào để tập.', state: 'warn' } });
    } catch (e) {
      const why = e instanceof Error ? e.message : String(e);
      dispatch({ type: 'status', status: { text: `Chưa tải được bài: ${why}`, state: 'error' } });
    }
  }, [loadUnits, startUnit]); // requestedUnit is only read on the first load; switching units uses startUnit

  useEffect(() => void open(), [open]);

  const sendText = (text: string) => {
    audio.stop(true);
    dispatch({ type: 'shadowWaiting', waiting: false }); // a typed message is always an interview answer
    dispatch({ type: 'retellWaiting', waiting: false });
    dispatch({ type: 'sent' });
    lastRecording.current = null;
    send({ type: 'text', text });
  };

  /** A shadowing or retell attempt is announced right before its audio, so the server neither
   * treats it as a new answer nor moves on. */
  const sendRecording = (blob: Blob) => {
    dispatch({ type: 'sent' });
    lastRecording.current = keep(blob);
    if (state.shadow.waiting && state.coach) send({ type: 'shadow', text: state.coach.text });
    else if (state.retell.waiting) send({ type: 'retell' });
    send(blob);
  };

  const actions = {
    open,
    startUnit,
    sendText,
    sendRecording,
    /** The microphone opens or closes: while it is open nothing is played, but every sentence is shown. */
    setQuiet: (on: boolean) => {
      quiet.current = on;
      if (on) audio.stop(true);
    },
    undo: () => {
      audio.stop();
      dispatch({ type: 'sent' });
      send({ type: 'undo' });
    },
    /** Hear a message of the AI again. */
    replay: (urls: string[]) => {
      audio.stop(true);
      urls.forEach((url) => audio.enqueue({ text: '', role: 'replay', turn: 0, audio: url }, url));
    },
    playNote: (text: string) => {
      audio.stop(true);
      const known = noteAudio.current.get(text);
      if (known) return audio.enqueue({ text, role: 'model', turn: 0, audio: known }, known);
      dispatch({ type: 'noteLoading', on: true });
      send({ type: 'say_it', text });
    },
    setStatus: (status: Status) => dispatch({ type: 'status', status }),
    beginShadow: () => {
      dispatch({ type: 'retellWaiting', waiting: false });
      dispatch({ type: 'shadowWaiting', waiting: true });
    },
    beginRetell: () => {
      dispatch({ type: 'shadowWaiting', waiting: false });
      dispatch({ type: 'retellWaiting', waiting: true });
    },
    cancelSaying: () => {
      dispatch({ type: 'shadowWaiting', waiting: false });
      dispatch({ type: 'retellWaiting', waiting: false });
      dispatch({ type: 'status', status: state.progress?.done ? FINISHED : READY });
    },
  };

  return { state, actions };
}
