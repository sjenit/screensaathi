import { fakeBrowser } from 'wxt/testing/fake-browser';
import { DEFAULT_ALLOWED_SITES } from './allowedSites';
import { DEFAULT_AGENT_URL, loadSettings, saveSettings } from './settings';

describe('settings', () => {
  beforeEach(() => fakeBrowser.reset());

  it('falls back to defaults', async () => {
    expect(await loadSettings()).toEqual({
      agentUrl: DEFAULT_AGENT_URL, product: 'ERPNext', accessKey: '', allowedSites: DEFAULT_ALLOWED_SITES,
    });
  });

  it('persists trimmed values and restores defaults for blanks', async () => {
    await saveSettings({ agentUrl: ' wss://agent.example ', product: '  ', accessKey: ' k3y ', allowedSites: [] });
    expect(await loadSettings()).toEqual({
      agentUrl: 'wss://agent.example', product: 'ERPNext', accessKey: 'k3y', allowedSites: DEFAULT_ALLOWED_SITES,
    });
  });

  it('stores allowed sites as unique origins', async () => {
    await saveSettings({
      agentUrl: '', product: '', accessKey: '',
      allowedSites: ['https://shop.example/admin/', 'https://shop.example', 'http://localhost:8090'],
    });
    expect((await loadSettings()).allowedSites).toEqual(['https://shop.example', 'http://localhost:8090']);
  });
});
