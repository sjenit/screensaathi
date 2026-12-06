import { AgentApi } from './api';

describe('AgentApi', () => {
  it('fetches from the http base', async () => {
    const fetcher = vi.fn(async () => new Response(JSON.stringify({ calls: 3 }), { status: 200 }));
    const api = new AgentApi('http://localhost:8080', '', fetcher);
    expect(await api.stats()).toEqual({ calls: 3 });
    await api.call('c/1');
    expect(fetcher).toHaveBeenLastCalledWith('http://localhost:8080/api/calls/c%2F1', { headers: {} });
  });

  it('sends the access key as a bearer token and explains a 401', async () => {
    const fetcher = vi.fn(async () => new Response('', { status: 401 }));
    await expect(new AgentApi('http://x', 'k3y', fetcher).stats()).rejects.toThrow('needs an access key');
    expect(fetcher).toHaveBeenCalledWith('http://x/api/stats', { headers: { Authorization: 'Bearer k3y' } });
  });

  it('reports HTTP and network errors clearly', async () => {
    await expect(new AgentApi('http://x', '', async () => new Response('', { status: 404 })).call('nope'))
      .rejects.toThrow('/api/calls/nope failed: HTTP 404');
    await expect(new AgentApi('http://x', '', async () => { throw new TypeError('Failed to fetch'); }).friction())
      .rejects.toThrow('Cannot reach the agent at http://x');
  });
});
