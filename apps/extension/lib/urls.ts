// Agent endpoint helpers. Settings hold the WebSocket base, e.g. ws://localhost:8080.

function parseAgentUrl(agentUrl: string): URL {
  const url = new URL(agentUrl.trim());
  if (!['ws:', 'wss:', 'http:', 'https:'].includes(url.protocol)) {
    throw new Error(`Agent URL must start with ws://, wss://, http:// or https:// (got ${url.protocol})`);
  }
  return url;
}

function withoutTrailingSlash(path: string): string {
  return path.replace(/\/+$/, '');
}

/** ws(s)://host/ws/call?product=...[&token=...] */
export function callSocketUrl(agentUrl: string, product: string, accessKey = ''): string {
  const url = parseAgentUrl(agentUrl);
  url.protocol = url.protocol === 'https:' || url.protocol === 'wss:' ? 'wss:' : 'ws:';
  url.pathname = `${withoutTrailingSlash(url.pathname)}/ws/call`;
  url.search = new URLSearchParams(accessKey ? { product, token: accessKey } : { product }).toString();
  return url.toString();
}

/** http(s) base for the REST API (ws -> http, wss -> https), without a trailing slash. */
export function httpBaseUrl(agentUrl: string): string {
  const url = parseAgentUrl(agentUrl);
  url.protocol = url.protocol === 'wss:' || url.protocol === 'https:' ? 'https:' : 'http:';
  return `${url.origin}${withoutTrailingSlash(url.pathname)}`;
}
