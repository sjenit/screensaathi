// Content-script side of a call: page maps, change pushes, and command execution.
import type { Command, PageMap } from '../protocol';
import type { CommandOutcome } from '../messages';
import { executeSteps } from './actions';
import { findBySsId } from './dom';
import { IdStamper, extractPageMap, type LayoutProbe } from './extract';
import type { Overlay } from './highlight';
import { waitForQuiet } from './settle';
import { watchPage, type ChangeReason, type PageWatcher } from './watcher';

export interface PageSessionDeps {
  overlay: Overlay;
  /** Called with a changed page map (duplicates suppressed). */
  push: (reason: ChangeReason, page: PageMap) => void;
  layout?: LayoutProbe;
  stepDelayMs?: number;
  settle?: (doc: Document) => Promise<void>;
  debounceMs?: number;
}

export interface PageSession {
  getPage(): PageMap;
  setWatching(enabled: boolean): void;
  runCommand(command: Command): Promise<CommandOutcome>;
}

/** Page identity without the timestamp, used to suppress duplicate pushes. */
function signature(page: PageMap): string {
  const { capturedAt: _ignored, ...rest } = page;
  return JSON.stringify(rest);
}

export function createPageSession(doc: Document, deps: PageSessionDeps): PageSession {
  const stamper = new IdStamper(doc);
  const settle = deps.settle ?? ((d: Document) => waitForQuiet(d));
  let watcher: PageWatcher | null = null;
  let lastSignature = '';

  const snapshot = (): PageMap => {
    const page = extractPageMap(doc, { stamper, layout: deps.layout });
    lastSignature = signature(page);
    return page;
  };

  const onChange = (reason: ChangeReason) => {
    const page = extractPageMap(doc, { stamper, layout: deps.layout });
    const sig = signature(page);
    if (sig === lastSignature) return;
    lastSignature = sig;
    deps.push(reason, page);
  };

  const failed = (error: string): CommandOutcome => ({ ok: false, error, page: snapshot() });

  return {
    getPage: snapshot,

    setWatching(enabled) {
      if (enabled && !watcher) watcher = watchPage(doc, { onChange, debounceMs: deps.debounceMs });
      if (!enabled && watcher) {
        watcher.stop();
        watcher = null;
      }
    },

    async runCommand(command) {
      switch (command.kind) {
        case 'read_page':
          return { ok: true, page: snapshot() };
        case 'clear_highlight':
          deps.overlay.clear();
          return { ok: true, page: snapshot() };
        case 'highlight': {
          const el = findBySsId(doc, command.element_id);
          if (!el) return failed(`Element ${command.element_id} is not on the page any more`);
          deps.overlay.show(el, command.message);
          return { ok: true, page: snapshot() };
        }
        case 'execute': {
          deps.overlay.clear();
          const results = await executeSteps(doc, command.steps, {
            delayMs: deps.stepDelayMs,
            flash: (el) => deps.overlay.flash(el),
          });
          await settle(doc);
          const firstError = results.find((r) => !r.ok)?.error;
          return { ok: !firstError, ...(firstError ? { error: firstError } : {}), results, page: snapshot() };
        }
      }
    },
  };
}
