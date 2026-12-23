import { useCallback, useEffect, useState } from 'react';

/** Runs a page's first load, and again on `retry` when it failed. Pair with <LoadState>. */
export function useLoad(load: () => Promise<unknown>) {
  const [error, setError] = useState('');
  const retry = useCallback(() => {
    setError('');
    load().catch((e: unknown) => setError(e instanceof Error ? e.message : String(e)));
  }, [load]);
  useEffect(retry, [retry]);
  return { error, retry };
}
