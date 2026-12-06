// Request handling for the content script. A re-injected script replaces the old instance (WXT
// invalidates it), so whether the panel asked us to watch is kept on the page's window, which every
// instance of this extension's content script shares.
import type { ContentRequest } from '../messages';
import type { PageSession } from './session';

export interface ContentScriptMemory {
  __screenSaathiWatching?: boolean;
}

export async function handleContentRequest(session: PageSession, req: ContentRequest, memory: ContentScriptMemory): Promise<unknown> {
  switch (req.kind) {
    case 'ping':
      return 'pong';
    case 'get_page':
      return session.getPage();
    case 'watch':
      memory.__screenSaathiWatching = req.enabled;
      session.setWatching(req.enabled);
      return true;
    case 'command':
      return session.runCommand(req.command);
  }
}

/** A new instance picks up watching where the replaced one left off. */
export function resumeWatching(session: PageSession, memory: ContentScriptMemory): void {
  if (memory.__screenSaathiWatching) session.setWatching(true);
}
