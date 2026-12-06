import type { CallControls } from '@/lib/call/useCall';
import { ActivityList } from './ActivityList';
import { ConsentCardView } from './ConsentCardView';
import { MicIcon } from './Icons';
import { LatencyPanel } from './LatencyPanel';
import { MicMeter } from './MicMeter';
import { SourcesList } from './SourcesList';
import { StatusBar } from './StatusBar';
import { TicketCardView } from './TicketCardView';
import { Transcript } from './Transcript';

export function InCallView({ call }: { call: CallControls }) {
  const { state } = call;
  const connecting = state.phase === 'connecting';
  const ending = state.phase === 'ending';
  const pending = state.consents.filter((c) => c.status === 'pending');
  const resolved = state.consents.filter((c) => c.status !== 'pending');
  return (
    <div className="in-call">
      <StatusBar seeing={state.seeing} language={state.language} startedAt={state.startedAt} phase={state.phase} />
      {connecting && <p className="notice notice-ok" role="status">Connecting to support…</p>}
      {ending && <p className="notice notice-ok" role="status">Ending the call and preparing your summary…</p>}
      {state.error && <p className="notice notice-error" role="alert">{state.error}</p>}
      {state.offSite && <p className="notice notice-warn" role="status">ScreenSaathi only works on the sites in Settings</p>}
      {state.pageError && <p className="notice notice-warn" role="status">{state.pageError}</p>}

      {pending.map((c) => <ConsentCardView key={c.actionId} card={c} onDecide={call.decideConsent} />)}

      <div className="conversation">
        <Transcript lines={state.transcript} />
        <ActivityList lines={state.activity} />
      </div>

      {resolved.map((c) => <ConsentCardView key={c.actionId} card={c} onDecide={call.decideConsent} />)}
      {state.tickets.map((t) => <TicketCardView key={`${t.kind}-${t.id}`} ticket={t} />)}
      <SourcesList sources={state.sources} />

      <div className="call-dock">
        <LatencyPanel latency={state.latency} />
        <div className="controls">
          <MicMeter getLevel={call.getLevel} muted={state.muted} />
          <button
            className="btn"
            aria-pressed={state.muted}
            onClick={() => call.setMuted(!state.muted)}
            disabled={ending}
          >
            <MicIcon off={state.muted} /> {state.muted ? 'Unmute' : 'Mute'}
          </button>
          <button className="btn btn-danger end-button" onClick={call.end} disabled={ending}>End call</button>
        </div>
      </div>
    </div>
  );
}
