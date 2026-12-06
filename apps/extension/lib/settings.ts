// User settings persisted in extension storage.
import { storage } from '#imports';
import { DEFAULT_ALLOWED_SITES, normalizeSites } from './allowedSites';

// Build-time defaults (WXT_AGENT_URL, WXT_ALLOWED_SITES) let a release build point at a deployed agent.
export const DEFAULT_AGENT_URL: string = import.meta.env.WXT_AGENT_URL || 'ws://localhost:8080';
export const DEFAULT_PRODUCT = 'ERPNext';

export const agentUrlSetting = storage.defineItem<string>('local:agentUrl', { fallback: DEFAULT_AGENT_URL });
export const productSetting = storage.defineItem<string>('local:productName', { fallback: DEFAULT_PRODUCT });
/** Shared access key for a deployed agent (its ACCESS_TOKEN). Empty for local dev. */
export const accessKeySetting = storage.defineItem<string>('local:accessKey', { fallback: '' });
/** Origins the call may read and act on ("Works on these sites"). */
export const allowedSitesSetting = storage.defineItem<string[]>('local:allowedSites', { fallback: [...DEFAULT_ALLOWED_SITES] });

export interface Settings {
  agentUrl: string;
  product: string;
  accessKey: string;
  allowedSites: readonly string[];
}

export async function loadSettings(): Promise<Settings> {
  const [agentUrl, product, accessKey, allowedSites] = await Promise.all([
    agentUrlSetting.getValue(), productSetting.getValue(), accessKeySetting.getValue(), allowedSitesSetting.getValue(),
  ]);
  return { agentUrl, product, accessKey, allowedSites };
}

export async function saveSettings(s: Settings): Promise<void> {
  await Promise.all([
    agentUrlSetting.setValue(s.agentUrl.trim() || DEFAULT_AGENT_URL),
    productSetting.setValue(s.product.trim() || DEFAULT_PRODUCT),
    accessKeySetting.setValue(s.accessKey.trim()),
    allowedSitesSetting.setValue(normalizeSites(s.allowedSites)),
  ]);
}
