import { callSocketUrl, httpBaseUrl } from './urls';

describe('agent urls', () => {
  it('builds the call socket URL with the product query', () => {
    expect(callSocketUrl('ws://localhost:8080', 'ERPNext')).toBe('ws://localhost:8080/ws/call?product=ERPNext');
    expect(callSocketUrl('https://agent.run.app/', 'My Product')).toBe('wss://agent.run.app/ws/call?product=My+Product');
    expect(callSocketUrl('wss://a.run.app', 'B', 'k3y')).toBe('wss://a.run.app/ws/call?product=B&token=k3y');
  });

  it('derives the REST base from the socket URL', () => {
    expect(httpBaseUrl('ws://localhost:8080')).toBe('http://localhost:8080');
    expect(httpBaseUrl('wss://agent.run.app/')).toBe('https://agent.run.app');
  });

  it('rejects unsupported schemes', () => {
    expect(() => httpBaseUrl('ftp://x')).toThrow(/Agent URL/);
    expect(() => callSocketUrl('not a url', 'x')).toThrow();
  });
});
