import { isAllowedSite } from '@/lib/allowedSites';
import type { TabInfo } from '@/lib/messages';
import { PhoneIcon } from './Icons';

interface Props {
  product: string;
  /** "Works on these sites": a tab on one of them is the product even if its title does not say so. */
  sites?: readonly string[];
  tab: TabInfo | null;
  needsMicPermission: boolean;
  error?: string;
  ready: boolean;
  onCall: () => void;
  onOpenPermission: () => void;
}

/**
 * True when the tab is on one of the product's sites, or its title names the product
 * ("Sharma Electricals - Customer" on http://localhost:8090 -> true for ERPNext).
 */
export function isProductTab(tab: TabInfo | null, product: string, sites: readonly string[] = []): boolean {
  if (!tab) return false;
  return isAllowedSite(tab.url, sites) || tab.title.toLowerCase().includes(product.toLowerCase());
}

export function IdleView({ product, sites = [], tab, needsMicPermission, error, ready, onCall, onOpenPermission }: Props) {
  const detected = isProductTab(tab, product, sites);
  return (
    <div className="idle">
      <div className="card on-page">
        <span className="muted small">{detected ? `${product} detected on this tab` : 'You are on'}</span>
        <p className="on-page-title">{tab?.title || 'No page yet'}</p>
      </div>

      <button className="btn btn-primary call-button" onClick={onCall} disabled={!ready}>
        <PhoneIcon /> Call {product} support
      </button>
      <p className="muted center">Speaks Hindi, Gujarati, Hinglish, English</p>

      {needsMicPermission && (
        <div className="notice notice-warn" role="status">
          Allow the microphone in the tab that just opened. The call starts by itself once you allow it.{' '}
          <button className="btn-link" onClick={onOpenPermission}>Open it again</button>
        </div>
      )}
      {error && <p className="notice notice-error" role="alert">{error}</p>}

      <ul className="promises muted small">
        <li>Sees the page you are on and points to the right button.</li>
        <li>Changes anything only after you say yes.</li>
        <li>Files a request or connects a person when needed.</li>
      </ul>
    </div>
  );
}
