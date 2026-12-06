// Agent REST API used by the console page. Shapes mirror services/agent (records.py, stats.py);
// every field is optional so a partial record still renders.

export interface LatencySummary { median?: number | null; p90?: number | null; n?: number }

export interface Stats {
  calls?: number;
  response_latency_ms?: LatencySummary;
  interrupt_stop_ms?: LatencySummary;
  resolutions?: Record<string, number>;
  resolved_without_human_share?: number | null;
  languages_per_call?: number | null;
  languages?: Record<string, number>;
  service_requests?: number;
  handoffs?: number;
  resolve_seconds?: LatencySummary;
  user_turns_per_service_request?: LatencySummary;
  consent?: { approved?: number; declined?: number; cancelled?: number; expired?: number };
}

export interface TranscriptEntry { role: 'user' | 'agent' | 'system'; text: string; at?: number; language?: string | null }

export interface Friction {
  call_id?: string;
  at?: number;
  page: string;
  step: string;
  problem: string;
  suggested_fix: string;
}

export interface CallRecord {
  call_id: string;
  product?: string;
  started_at: number;
  ended_at?: number | null;
  transcript?: TranscriptEntry[];
  metrics?: Record<string, number[]>;
  actions?: Record<string, unknown>[];
  consents?: Record<string, unknown>[];
  languages?: string[];
  service_requests?: Record<string, unknown>[];
  handoff?: Record<string, unknown> | null;
  resolution?: string | null;
  report?: { customer_summary?: string; resolution?: string; friction?: Friction | null; topics?: string[] } | null;
}

export type Fetcher = (url: string, init?: RequestInit) => Promise<Response>;

export class AgentApi {
  constructor(
    private readonly base: string,
    private readonly accessKey = '',
    private readonly fetcher: Fetcher = (u, init) => fetch(u, init),
  ) {}

  stats(): Promise<Stats> {
    return this.get('/api/stats');
  }

  calls(): Promise<CallRecord[]> {
    return this.get('/api/calls');
  }

  call(id: string): Promise<CallRecord> {
    return this.get(`/api/calls/${encodeURIComponent(id)}`);
  }

  friction(): Promise<Friction[]> {
    return this.get('/api/friction');
  }

  private async get<T>(path: string): Promise<T> {
    let res: Response;
    try {
      const headers: Record<string, string> = this.accessKey ? { Authorization: `Bearer ${this.accessKey}` } : {};
      res = await this.fetcher(`${this.base}${path}`, { headers });
    } catch {
      throw new Error(`Cannot reach the agent at ${this.base}. Is it running?`);
    }
    if (res.status === 401) throw new Error('The agent needs an access key. Add it in the side panel settings.');
    if (!res.ok) throw new Error(`${path} failed: HTTP ${res.status}`);
    return (await res.json()) as T;
  }
}
