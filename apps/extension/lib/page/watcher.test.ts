import { watchPage } from './watcher';
import { OVERLAY_HOST_ID } from './dom';

const flush = () => new Promise((r) => setTimeout(r, 0));

describe('watchPage', () => {
  beforeEach(() => {
    document.body.innerHTML = '<main><p>hi</p></main>';
  });

  it('debounces DOM changes into one mutation event', async () => {
    const onChange = vi.fn();
    const w = watchPage(document, { onChange, debounceMs: 30 });
    document.body.append(document.createElement('div'));
    await flush();
    document.body.append(document.createElement('div'));
    await new Promise((r) => setTimeout(r, 60));
    expect(onChange).toHaveBeenCalledExactlyOnceWith('mutation');
    w.stop();
  });

  it('ignores its own id stamps and overlay host', async () => {
    const onChange = vi.fn();
    const w = watchPage(document, { onChange, debounceMs: 10 });
    document.querySelector('p')!.setAttribute('data-ss-id', 'ss-1');
    const host = document.createElement('div');
    host.id = OVERLAY_HOST_ID;
    document.documentElement.append(host);
    host.append(document.createElement('span'));
    await new Promise((r) => setTimeout(r, 40));
    expect(onChange).not.toHaveBeenCalled();
    host.remove();
    w.stop();
  });

  it('reports SPA navigation as navigation even with DOM churn', async () => {
    const onChange = vi.fn();
    const w = watchPage(document, { onChange, debounceMs: 20, urlPollMs: 5 });
    history.pushState({}, '', '/reports');
    document.body.append(document.createElement('div'));
    await new Promise((r) => setTimeout(r, 60));
    expect(onChange).toHaveBeenCalledExactlyOnceWith('navigation');
    w.stop();
  });

  it('stops cleanly', async () => {
    const onChange = vi.fn();
    watchPage(document, { onChange, debounceMs: 5 }).stop();
    document.body.append(document.createElement('div'));
    await new Promise((r) => setTimeout(r, 20));
    expect(onChange).not.toHaveBeenCalled();
  });
});
