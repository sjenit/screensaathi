import { useState, type FormEvent } from 'react';
import { invalidSites, parseSiteList } from '@/lib/allowedSites';
import type { Settings } from '@/lib/settings';
import { callSocketUrl } from '@/lib/urls';

interface Props {
  settings: Settings;
  onSave: (s: Settings) => Promise<void>;
  onClose: () => void;
}

export function SettingsDrawer({ settings, onSave, onClose }: Props) {
  const [agentUrl, setAgentUrl] = useState(settings.agentUrl);
  const [product, setProduct] = useState(settings.product);
  const [accessKey, setAccessKey] = useState(settings.accessKey);
  const [sites, setSites] = useState(settings.allowedSites.join('\n'));
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    try {
      callSocketUrl(agentUrl, product || 'x');
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      return;
    }
    const allowedSites = parseSiteList(sites);
    const bad = invalidSites(allowedSites);
    if (bad.length > 0) {
      setError(`Each site must start with http:// or https:// (check ${bad.join(', ')})`);
      return;
    }
    await onSave({ agentUrl, product, accessKey, allowedSites });
    onClose();
  };

  return (
    <form className="card drawer" onSubmit={submit} aria-label="Settings">
      <h2 className="card-title">Settings</h2>
      <div className="field">
        <label htmlFor="agent-url">Agent URL</label>
        <input id="agent-url" value={agentUrl} onChange={(e) => setAgentUrl(e.target.value)} placeholder="ws://localhost:8080" />
      </div>
      <div className="field">
        <label htmlFor="product">Product name</label>
        <input id="product" value={product} onChange={(e) => setProduct(e.target.value)} placeholder="ERPNext" />
      </div>
      <div className="field">
        <label htmlFor="access-key">Access key</label>
        <input id="access-key" type="password" autoComplete="off" value={accessKey}
          onChange={(e) => setAccessKey(e.target.value)} placeholder="Only for a deployed agent" />
      </div>
      <div className="field">
        <label htmlFor="allowed-sites">Works on these sites</label>
        <textarea id="allowed-sites" rows={3} spellCheck={false} value={sites}
          onChange={(e) => setSites(e.target.value)} placeholder="http://localhost:8090" />
        <span className="muted small">One per line or comma separated. Other tabs stay private.</span>
      </div>
      {error && <p className="notice notice-error" role="alert">{error}</p>}
      <div className="row-end">
        <button type="button" className="btn" onClick={onClose}>Cancel</button>
        <button type="submit" className="btn btn-primary">Save</button>
      </div>
    </form>
  );
}
