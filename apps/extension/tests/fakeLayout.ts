// Test helper: fake layout for DOMs without a layout engine.
import type { LayoutProbe } from '@/lib/page/extract';

export const fakeLayout: LayoutProbe = (el) => ({
  hasBox: !el.closest('[data-test-nobox]'),
  inViewport: !el.closest('[data-test-offscreen]'),
});
