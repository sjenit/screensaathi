// "Works on these sites": the call reads and acts only on tabs whose origin is in this list.
import type { PageMap } from './protocol';

export const DEFAULT_ALLOWED_SITES: readonly string[] = (import.meta.env.WXT_ALLOWED_SITES || 'http://localhost:8090')
  .split(',').map((s: string) => s.trim()).filter(Boolean);

export const OFF_SITE_ERROR = 'ScreenSaathi is not allowed on this site';

/** "https://a.example/x/" -> "https://a.example"; null for anything that is not an http(s) URL. */
export function siteOrigin(url: string): string | null {
  try {
    const parsed = new URL(url.trim());
    return parsed.protocol === 'http:' || parsed.protocol === 'https:' ? parsed.origin : null;
  } catch {
    return null;
  }
}

export function isAllowedSite(url: string, allowed: readonly string[]): boolean {
  const origin = siteOrigin(url);
  return origin !== null && allowed.some((site) => siteOrigin(site) === origin);
}

/** Splits the settings field on commas and line breaks. */
export function parseSiteList(text: string): string[] {
  return text.split(/[\s,]+/).filter(Boolean);
}

export function invalidSites(entries: readonly string[]): string[] {
  return entries.filter((entry) => siteOrigin(entry) === null);
}

/** Unique origins of the valid entries; the defaults when nothing valid is left. */
export function normalizeSites(entries: readonly string[]): string[] {
  const origins = [...new Set(entries.map(siteOrigin).filter((o): o is string => o !== null))];
  return origins.length > 0 ? origins : [...DEFAULT_ALLOWED_SITES];
}

/** What the agent sees of a tab on any other site: its origin only (no path, query or content). */
export function offSitePage(url: string, now = Date.now()): PageMap {
  return { url: siteOrigin(url) ?? '', title: '', headings: [], elements: [], capturedAt: now };
}
