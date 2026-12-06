// Side panel context: the page link, the active tab, and saved settings.
import { useCallback, useEffect, useState } from 'react';
import type { TabInfo } from '../messages';
import { loadSettings, saveSettings, type Settings } from '../settings';
import { createPageLink, type PageLink } from './pageLink';

export function usePageLink(): { link: PageLink | null; error: string | null } {
  const [link, setLink] = useState<PageLink | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    createPageLink().then(setLink, (e: unknown) => setError(String(e)));
  }, []);
  return { link, error };
}

/** The tab the customer is looking at, kept fresh as they switch tabs or navigate. */
export function useActiveTab(link: PageLink | null): TabInfo | null {
  const [tab, setTab] = useState<TabInfo | null>(null);
  useEffect(() => {
    if (!link) return undefined;
    const refresh = () => link.activeTab().then(setTab, () => setTab(null));
    refresh();
    return link.onEvent((event) => {
      if (event.kind === 'tab_activated' || event.kind === 'tab_loaded' || event.kind === 'page_changed') refresh();
    });
  }, [link]);
  return tab;
}

export function useSettings(): { settings: Settings | null; save: (s: Settings) => Promise<void> } {
  const [settings, setSettings] = useState<Settings | null>(null);
  useEffect(() => {
    void loadSettings().then(setSettings);
  }, []);
  const save = useCallback(async (next: Settings) => {
    await saveSettings(next);
    setSettings(await loadSettings());
  }, []);
  return { settings, save };
}
