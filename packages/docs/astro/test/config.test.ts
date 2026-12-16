import { afterEach, describe, expect, it, vi } from 'vitest';
import { docsSiteConfig, mcpAuth, servesDocumentCopies, servesMcp } from '../src/config';

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('apiReference', () => {
  it('frames the reference beside the site’s navigation, for readers inside and out', () => {
    vi.stubEnv('AUTOCATALOG_SITE_API_REFERENCE', '');

    for (const audience of ['', 'public']) {
      vi.stubEnv('AUTOCATALOG_SITE_AUDIENCE', audience);
      expect(docsSiteConfig().apiReference).toBe('frame');
    }
  });

  it('calls the link to a reference Scalar, unless the site names it', () => {
    vi.stubEnv('AUTOCATALOG_SITE_API_REFERENCE_LABEL', '');
    expect(docsSiteConfig().apiReferenceLabel).toBe('Scalar');

    vi.stubEnv('AUTOCATALOG_SITE_API_REFERENCE_LABEL', 'API reference');
    expect(docsSiteConfig().apiReferenceLabel).toBe('API reference');
  });

  it('is what the site says, whoever reads it', () => {
    vi.stubEnv('AUTOCATALOG_SITE_AUDIENCE', 'public');
    vi.stubEnv('AUTOCATALOG_SITE_API_REFERENCE', 'embedded');

    expect(docsSiteConfig().apiReference).toBe('embedded');

    vi.stubEnv('AUTOCATALOG_SITE_AUDIENCE', '');
    vi.stubEnv('AUTOCATALOG_SITE_API_REFERENCE', 'full');

    expect(docsSiteConfig().apiReference).toBe('full');
  });
});

/** `mcp` with sign-in asking for these scopes, as the build passes it. */
const withScopes = (scopes: Array<string>) =>
  JSON.stringify({ auth: { authorizationServers: ['https://auth.example.com'], scopes } });

describe('mcp', () => {
  const access = { module: 'site/access.ts' };

  it('serves /mcp by default only on a server site that knows what each reader may open', () => {
    expect(servesMcp({ mcp: undefined, access, audience: undefined }, 'server')).toBe(true);
    expect(servesMcp({ mcp: undefined, access: undefined, audience: 'public' }, 'server')).toBe(
      true,
    );
    expect(servesMcp({ mcp: undefined, access: undefined, audience: undefined }, 'server')).toBe(
      false,
    );
    expect(servesMcp({ mcp: true, access: undefined, audience: undefined }, 'static')).toBe(false);
  });

  it('is what the site says on a server site', () => {
    expect(servesMcp({ mcp: true, access: undefined, audience: undefined }, 'server')).toBe(true);
    expect(servesMcp({ mcp: false, access, audience: 'public' }, 'server')).toBe(false);
  });

  it('reads the setting from the build, unset when the site names none', () => {
    vi.stubEnv('AUTOCATALOG_SITE_MCP', '');
    expect(docsSiteConfig().mcp).toBeUndefined();

    vi.stubEnv('AUTOCATALOG_SITE_MCP', 'true');
    expect(docsSiteConfig().mcp).toBe(true);

    vi.stubEnv('AUTOCATALOG_SITE_MCP', 'false');
    expect(docsSiteConfig().mcp).toBe(false);
  });

  it('serves /mcp to signed-in agents when the site names an authorization server', () => {
    const auth = { authorizationServers: ['https://auth.example.com'] };

    vi.stubEnv('AUTOCATALOG_SITE_MCP', JSON.stringify({ auth }));

    const config = docsSiteConfig();

    expect(mcpAuth(config)).toEqual(auth);
    expect(servesMcp({ ...config, access, audience: undefined }, 'server')).toBe(true);
    expect(mcpAuth({ mcp: true })).toBeUndefined();

    vi.stubEnv('AUTOCATALOG_SITE_MCP', JSON.stringify({ auth: { authorizationServers: [] } }));
    expect(() => docsSiteConfig()).toThrow('Too small');
  });

  it('refuses a scope that could not sit in a WWW-Authenticate header', () => {
    vi.stubEnv('AUTOCATALOG_SITE_MCP', withScopes(['docs:read', 'api://acme/docs.read']));
    expect(mcpAuth(docsSiteConfig())?.scopes).toEqual(['docs:read', 'api://acme/docs.read']);

    for (const bad of ['docs\nread', 'docs read', 'say "hi"', String.raw`back\slash`, '']) {
      vi.stubEnv('AUTOCATALOG_SITE_MCP', withScopes([bad]));
      expect(() => docsSiteConfig()).toThrow('not an OAuth scope token');
    }
  });
});

describe('servesDocumentCopies', () => {
  it('serves twins built ahead, and per request only where the site knows who reads', () => {
    const site = { perRequest: true, access: false, audience: undefined, llms: false };

    expect(servesDocumentCopies({ ...site, perRequest: false })).toBe(true);
    expect(servesDocumentCopies({ ...site, access: true })).toBe(true);
    expect(servesDocumentCopies({ ...site, audience: 'public' })).toBe(true);
    expect(servesDocumentCopies(site)).toBe(false);
    expect(servesDocumentCopies({ ...site, llms: true })).toBe(true);
  });
});
