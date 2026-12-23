import { useCallback, useEffect, useRef } from 'react';

/** `url` null: nothing to hear (the voice failed, or the microphone is open), only `onPlay` runs. */
type Item<M> = { meta: M; url: string | null };

/**
 * Plays audio one item after another. `onPlay(meta)` fires when an item *starts* playing,
 * which is when the practice page shows the interviewer's sentence (text follows the voice).
 * `onBlocked` fires when the browser refuses to play before the first tap on the page.
 * `onIdle` fires when nothing is playing any more.
 * One reused <audio> element: once it has played after a tap, mobile browsers let it play later sentences.
 */
export function useAudioQueue<M>(onPlay: (meta: M) => void, onBlocked?: () => void, onIdle?: () => void) {
  const queue = useRef<Item<M>[]>([]);
  const playing = useRef(false);
  const audio = useRef<HTMLAudioElement | null>(null);
  const seq = useRef(0); // the item now playing: a late event of an earlier one must not skip it
  const cb = useRef({ onPlay, onBlocked, onIdle });
  cb.current = { onPlay, onBlocked, onIdle };

  const playNext = useCallback(() => {
    const token = ++seq.current;
    const item = queue.current.shift();
    playing.current = !!item;
    if (!item) {
      cb.current.onIdle?.();
      return;
    }
    cb.current.onPlay(item.meta);
    if (!item.url) return playNext();
    const a = (audio.current ??= new Audio());
    const next = () => token === seq.current && playNext();
    a.onended = next;
    a.onerror = next;
    a.src = item.url;
    a.play().catch((e: unknown) => {
      if (token !== seq.current) return;
      if (e instanceof DOMException && e.name === 'NotAllowedError') cb.current.onBlocked?.();
      playNext();
    });
  }, []);

  const enqueue = useCallback(
    (meta: M, url: string | null) => {
      queue.current.push({ meta, url });
      if (!playing.current) playNext();
    },
    [playNext],
  );

  /** Stop now. `flush`: still report the items not played yet, so their text is not lost. */
  const stop = useCallback((flush = false) => {
    seq.current++;
    const rest = queue.current;
    queue.current = [];
    playing.current = false;
    audio.current?.pause();
    if (flush) rest.forEach((i) => cb.current.onPlay(i.meta));
    cb.current.onIdle?.();
  }, []);

  useEffect(() => () => stop(), [stop]);

  return { enqueue, stop };
}
