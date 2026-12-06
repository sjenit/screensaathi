import { DEFAULT_ALLOWED_SITES, invalidSites, isAllowedSite, normalizeSites, offSitePage, parseSiteList, siteOrigin } from './allowedSites';

const SITES = ['http://localhost:8090', 'https://erp.example'];

describe('allowed sites', () => {
  it('reduces an entry to its http(s) origin, ignoring paths and trailing slashes', () => {
    expect(siteOrigin('http://localhost:8090/')).toBe('http://localhost:8090');
    expect(siteOrigin(' https://ERP.example/settings?x=1 ')).toBe('https://erp.example');
    expect(siteOrigin('localhost:8090')).toBeNull(); // parses as scheme "localhost:", opaque origin
    expect(siteOrigin('file:///tmp/a.html')).toBeNull();
    expect(siteOrigin('chrome://extensions')).toBeNull();
    expect(siteOrigin('not a url')).toBeNull();
  });

  it('matches a tab only when its origin (scheme, host and port) is in the list', () => {
    expect(isAllowedSite('http://localhost:8090/settings', SITES)).toBe(true);
    expect(isAllowedSite('https://erp.example/invoices/42', ['https://erp.example/'])).toBe(true);
    expect(isAllowedSite('https://mail.google.com/mail/u/0', SITES)).toBe(false);
    expect(isAllowedSite('http://localhost:3001/', SITES)).toBe(false);
    expect(isAllowedSite('https://localhost:8090/', SITES)).toBe(false);
    expect(isAllowedSite('http://erp.example.evil.com/', ['http://erp.example'])).toBe(false);
  });

  it('never matches opaque origins, even against a malformed entry', () => {
    expect(isAllowedSite('file:///tmp/a.html', ['localhost:8090'])).toBe(false);
    expect(isAllowedSite('', SITES)).toBe(false);
    expect(isAllowedSite('about:blank', ['about:blank'])).toBe(false);
  });

  it('parses a comma or newline separated list', () => {
    expect(parseSiteList(' http://localhost:8090,\nhttps://a.example\n\n , ')).toEqual(['http://localhost:8090', 'https://a.example']);
    expect(parseSiteList('')).toEqual([]);
  });

  it('reports entries that are not http(s) sites', () => {
    expect(invalidSites(['http://localhost:8090', 'localhost:8090', 'ftp://x'])).toEqual(['localhost:8090', 'ftp://x']);
  });

  it('normalizes a list to unique origins and falls back to the defaults when empty', () => {
    expect(normalizeSites(['http://localhost:8090/', 'http://localhost:8090/x', 'bad'])).toEqual(['http://localhost:8090']);
    expect(normalizeSites([])).toEqual(DEFAULT_ALLOWED_SITES);
    expect(DEFAULT_ALLOWED_SITES).toEqual(['http://localhost:8090']);
  });

  it('sends only the origin of other sites: no path, query or content', () => {
    expect(offSitePage('https://mail.google.com/mail/u/0?msg=7#inbox', 7)).toEqual({
      url: 'https://mail.google.com', title: '', headings: [], elements: [], capturedAt: 7,
    });
  });
});
