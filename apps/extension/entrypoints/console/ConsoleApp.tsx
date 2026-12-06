import { useState } from 'react';
import type { CallRecord } from '@/lib/console/api';
import { CallDetail } from '@/components/console/CallDetail';
import { CallsTable } from '@/components/console/CallsTable';
import { FrictionList } from '@/components/console/FrictionList';
import { KpiRow } from '@/components/console/KpiRow';
import { useConsoleData } from './useConsoleData';

export function ConsoleApp() {
  const data = useConsoleData();
  const [selected, setSelected] = useState<CallRecord | null>(null);
  const [detailError, setDetailError] = useState<string | null>(null);

  const select = (id: string) => {
    data.loadCall(id).then(
      (call) => { setSelected(call); setDetailError(null); },
      (e: unknown) => setDetailError(e instanceof Error ? e.message : String(e)),
    );
  };

  return (
    <div className="console">
      <header className="console-head">
        <div>
          <h1><span className="brand-mark" aria-hidden />ScreenSaathi console</h1>
          <p className="muted small">Product team view · {data.base ?? 'loading…'}</p>
        </div>
        <button className="btn" onClick={data.refresh} disabled={data.loading}>{data.loading ? 'Loading…' : 'Refresh'}</button>
      </header>

      {data.error && <p className="notice notice-error" role="alert">{data.error}</p>}
      {data.stats && <KpiRow stats={data.stats} />}

      <section className="card">
        <h2 className="section-title">Calls</h2>
        <CallsTable calls={data.calls} selected={selected?.call_id ?? null} onSelect={select} />
      </section>

      {detailError && <p className="notice notice-error" role="alert">{detailError}</p>}
      {selected && <CallDetail call={selected} />}

      <section className="card">
        <h2 className="section-title">Friction reports</h2>
        <FrictionList items={data.friction} />
      </section>
    </div>
  );
}
