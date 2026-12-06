import { useCallback, useEffect, useState } from 'react';
import { AgentApi, type CallRecord, type Friction, type Stats } from '@/lib/console/api';
import { loadSettings } from '@/lib/settings';
import { httpBaseUrl } from '@/lib/urls';

export interface ConsoleData {
  base: string | null;
  stats: Stats | null;
  calls: CallRecord[];
  friction: Friction[];
  error: string | null;
  loading: boolean;
  refresh: () => void;
  loadCall: (id: string) => Promise<CallRecord>;
}

export function useConsoleData(): ConsoleData {
  const [api, setApi] = useState<AgentApi | null>(null);
  const [base, setBase] = useState<string | null>(null);
  const [stats, setStats] = useState<Stats | null>(null);
  const [calls, setCalls] = useState<CallRecord[]>([]);
  const [friction, setFriction] = useState<Friction[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    loadSettings().then(({ agentUrl, accessKey }) => {
      const httpBase = httpBaseUrl(agentUrl);
      setBase(httpBase);
      setApi(new AgentApi(httpBase, accessKey));
    }, (e: unknown) => setError(String(e)));
  }, []);

  const fetchAll = useCallback(() => {
    if (!api) return;
    Promise.all([api.stats(), api.calls(), api.friction()])
      .then(([s, c, f]) => {
        setStats(s);
        setCalls(c);
        setFriction(f);
        setError(null);
      })
      .catch((e: unknown) => setError(e instanceof Error ? e.message : String(e)))
      .finally(() => setLoading(false));
  }, [api]);

  useEffect(fetchAll, [fetchAll]);

  const refresh = useCallback(() => {
    setLoading(true);
    fetchAll();
  }, [fetchAll]);

  const loadCall = useCallback(async (id: string) => {
    if (!api) throw new Error('Agent URL not loaded yet');
    return api.call(id);
  }, [api]);

  return { base, stats, calls, friction, error, loading, refresh, loadCall };
}
