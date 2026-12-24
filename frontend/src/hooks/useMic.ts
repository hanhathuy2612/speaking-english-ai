import { useCallback, useEffect, useRef, useState } from 'react';
import { micProblem } from '../lib/mic';
import { stopReplay } from '../lib/replay';

const MIN_BYTES = 3000; // shorter recordings are almost always an accidental tap
/** Keep recording a little after the stop tap: people tap while still saying the last word. */
const TAIL_MS = 350;
/**
 * Plain microphone capture, like a phone's recorder app. With the browser defaults (echo cancellation,
 * noise suppression, auto gain) Chrome on Android records like a voice call: quiet (peaks around -18 to
 * -27 dBFS measured), noise suppression softens final /s/ /t/ (the very sounds the drills score), and an
 * open call-style microphone can lower playback volume. Echo cancellation is not needed: playback is
 * stopped whenever recording starts.
 */
const AUDIO: MediaTrackConstraints = { echoCancellation: false, noiseSuppression: false, autoGainControl: false };

type Options = {
  onRecorded: (blob: Blob) => void;
  /** Right at the tap, before the microphone is ready: stop playback, clear the last result. */
  onStart?: () => void;
  /** The recorder really runs: only now say "recording" and start a clock. */
  onRecording?: () => void;
  onTooShort?: () => void;
  onError?: (message: string) => void;
  /** Hold Space to talk (ignored while typing in a form field). */
  spaceKey?: boolean;
  /** Ignore the button and the Space key (an answer is being processed). start() still works. */
  disabled?: boolean;
};

/** opening: waiting for the microphone (or the permission question); closing: the last TAIL_MS of a recording. */
export type MicPhase = 'idle' | 'opening' | 'recording' | 'closing';

/** A short vibration on phones that support it, so you feel recording start and stop. */
const buzz = (ms: number) => navigator.vibrate?.(ms);

/**
 * Microphone recording with MediaRecorder (webm/opus).
 * The button is tap to start, tap again to send (easier than holding on a phone); Space is still held to talk.
 *
 * The microphone stays open while the page is visible: opening it takes a few hundred ms on a phone, and
 * words said in that time were lost (measured on drill recordings: the first words of a sentence missing).
 * `recording` only turns true once the recorder really runs, so the red button means "speak now".
 */
export function useMic({
  onRecorded,
  onStart,
  onRecording,
  onTooShort,
  onError,
  spaceKey = true,
  disabled = false,
}: Options) {
  const [phase, setPhase] = useState<MicPhase>('idle');
  const holding = useRef(false);
  const attempt = useRef(0); // a newer start() makes one still waiting for the microphone give up
  const closing = useRef(false);
  const recorder = useRef<MediaRecorder | null>(null);
  const discard = useRef(false); // set by cancel(): the next stop drops the recording
  const stream = useRef<MediaStream | null>(null);
  // Keep the latest callbacks without re-binding listeners on every render.
  const cb = useRef({ onRecorded, onStart, onRecording, onTooShort, onError });
  cb.current = { onRecorded, onStart, onRecording, onTooShort, onError };
  const blocked = useRef(disabled);
  blocked.current = disabled;

  const release = useCallback(() => {
    stream.current?.getTracks().forEach((t) => t.stop());
    stream.current = null;
  }, []);

  const openStream = useCallback(async () => {
    const live = stream.current?.getAudioTracks().some((t) => t.readyState === 'live');
    if (!live) stream.current = await navigator.mediaDevices.getUserMedia({ audio: AUDIO });
    return stream.current!;
  }, []);

  const start = useCallback(async () => {
    if (holding.current || closing.current) return;
    holding.current = true;
    const mine = ++attempt.current;
    setPhase('opening');
    stopReplay(); // do not record your own playback
    cb.current.onStart?.();
    try {
      const s = await openStream();
      if (!holding.current || mine !== attempt.current) return; // stopped while the microphone was opening
      const mime = MediaRecorder.isTypeSupported('audio/webm;codecs=opus') ? 'audio/webm;codecs=opus' : '';
      const rec = new MediaRecorder(s, mime ? { mimeType: mime } : undefined);
      const chunks: Blob[] = [];
      rec.ondataavailable = (e) => chunks.push(e.data);
      rec.onstart = () => {
        setPhase('recording');
        buzz(30);
        cb.current.onRecording?.();
      };
      rec.onstop = () => {
        closing.current = false;
        recorder.current = null; // also when the browser ended it (microphone unplugged)
        holding.current = false;
        setPhase('idle');
        if (discard.current) {
          discard.current = false;
          return;
        }
        const blob = new Blob(chunks, { type: rec.mimeType });
        if (blob.size < MIN_BYTES) cb.current.onTooShort?.();
        else cb.current.onRecorded(blob);
      };
      rec.start();
      recorder.current = rec;
    } catch (err) {
      if (mine !== attempt.current) return;
      holding.current = false;
      setPhase('idle');
      cb.current.onError?.(micProblem(err, window.isSecureContext));
    }
  }, [openStream]);

  const stop = useCallback(() => {
    holding.current = false;
    const rec = recorder.current;
    if (!rec) {
      if (!closing.current) setPhase('idle'); // the microphone was still opening
      return;
    }
    recorder.current = null;
    closing.current = true;
    setPhase('closing');
    buzz(15);
    setTimeout(() => rec.state !== 'inactive' && rec.stop(), TAIL_MS);
  }, []);

  /** Stop without sending: the recording is dropped (a microphone still opening is simply abandoned). */
  const cancel = useCallback(() => {
    if (closing.current) discard.current = true; // stopped, but not handed over yet
    if (!holding.current) return;
    discard.current = !!recorder.current;
    stop();
  }, [stop]);

  // Close the microphone when the page is hidden (phone locked, another app) or left.
  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState === 'hidden' && !holding.current) release();
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      release();
    };
  }, [release]);

  useEffect(() => {
    if (!spaceKey) return;
    const typing = () => ['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName ?? '');
    const down = (e: KeyboardEvent) => {
      if (e.code !== 'Space' || typing()) return;
      e.preventDefault(); // also while blocked or repeating: Space must not press the focused button or scroll
      if (!e.repeat && !blocked.current) void start();
    };
    const up = (e: KeyboardEvent) => {
      if (e.code !== 'Space' || typing()) return;
      e.preventDefault();
      stop();
    };
    document.addEventListener('keydown', down);
    document.addEventListener('keyup', up);
    return () => {
      document.removeEventListener('keydown', down);
      document.removeEventListener('keyup', up);
    };
  }, [spaceKey, start, stop]);

  /** Tap to start, tap again to stop. A tap while the microphone is still opening cancels it. */
  const toggle = useCallback(() => {
    if (holding.current) stop();
    else if (!blocked.current) void start();
  }, [start, stop]);
  const buttonProps = { onClick: toggle };
  /** The open microphone, for the live strip (components/Rhythm.tsx). */
  const live = useCallback(() => stream.current, []);

  return { phase, disabled, recording: phase === 'recording', start, stop, cancel, toggle, buttonProps, stream: live };
}
