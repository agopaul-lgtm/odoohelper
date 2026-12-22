import { useCallback, useEffect, useState } from 'react';

export async function api<T = any>(path: string, method = 'GET', body?: unknown): Promise<T> {
  const res = await fetch(`/api${path}`, {
    method, credentials: 'same-origin',
    headers: { 'x-requested-with': 'academy', ...(body !== undefined ? { 'content-type': 'application/json' } : {}) },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const detail = Array.isArray(data.details) ? ` (${data.details.map((d: any) => `${d.field}: ${d.message}`).join('; ')})` : '';
    throw new Error((data.error ?? `Request failed (${res.status})`) + detail);
  }
  return data as T;
}

export function useApi<T = any>(path: string | null) {
  const [data, setData] = useState<T>();
  const [error, setError] = useState('');
  const [tick, setTick] = useState(0);
  useEffect(() => { setData(undefined); }, [path]);
  useEffect(() => {
    if (!path) return;
    let live = true;
    setError('');
    api<T>(path).then((d) => live && setData(d), (e) => live && setError(e.message));
    return () => { live = false; };
  }, [path, tick]);
  return { data, error, reload: useCallback(() => setTick((t) => t + 1), []) };
}
