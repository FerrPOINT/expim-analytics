import { useEffect, useState } from 'react';

export function useResource<T>(load: (signal: AbortSignal) => Promise<T>) {
  const [data, setData] = useState<T>();
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setData(undefined); setError('');
    void load(controller.signal).then(result => {
      if (!controller.signal.aborted) setData(result);
    }).catch((e: unknown) => {
      if (!controller.signal.aborted) setError(e instanceof Error ? e.message : 'Не удалось загрузить данные');
    });
    return () => controller.abort();
  }, [load, attempt]);
  return { data, error, retry: () => setAttempt(n => n + 1) };
}

export function ResourceStatus({ error, retry }: { error: string; retry: () => void }) {
  return error
    ? <div className="error" role="alert">{error} <button className="text-button" onClick={retry}>Повторить</button></div>
    : <p className="empty" role="status">Загрузка данных…</p>;
}
