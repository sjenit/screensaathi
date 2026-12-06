import { defineConfig } from 'wxt';

export default defineConfig({
  modules: ['@wxt-dev/module-react'],
  manifest: {
    name: 'ScreenSaathi',
    description: 'Voice support agent that sees your screen and helps in Hindi, Gujarati, Hinglish and English.',
    permissions: ['sidePanel', 'tabs', 'activeTab', 'scripting', 'storage'],
    host_permissions: ['<all_urls>'],
    action: { default_title: 'ScreenSaathi' },
    icons: { 16: 'icon/16.png', 32: 'icon/32.png', 48: 'icon/48.png', 128: 'icon/128.png' },
  },
});
