import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';

// Each test imports the endpoint afresh and builds a catalog: under a full
// parallel run that cold start can take longer than the default five seconds.
vi.setConfig({ testTimeout: 30_000 });

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

const toolRequest = (
  tool: string,
  args: Record<string, string>,
  origin?: string,
  url = 'https://docs.example.com/mcp',
) =>
  new Request(url, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      accept: 'application/json, text/event-stream',
      'mcp-protocol-version': '2025-06-18',
      ...(origin && { origin }),
    },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: { name: tool, arguments: args },
    }),
  });

const searchRequest = (query: string, origin?: string) =>
  toolRequest('search_docs', { query }, origin);

/** Two guides, one open to everyone and one only for payments staff. */
async function helpCentre(root: string) {
  await fs.mkdir(path.join(root, 'help/docs'), { recursive: true });
  await fs.writeFile(
    path.join(root, 'help/docs/open.md'),
    '---\ntitle: Refunds open\nowner: support\n---\n\nRefunds take five days.\n',
  );
  await fs.writeFile(
    path.join(root, 'help/docs/paid.md'),
    '---\ntitle: Refunds paid\nowner: support\naccess: [payments]\n---\n\nRefunds for payments staff.\n',
  );

  vi.stubEnv('AUTOCATALOG_DOCS_ROOT', root);
  vi.stubEnv('AUTOCATALOG_SITE_ACCESS', JSON.stringify({ module: 'site/access.ts' }));
  vi.stubEnv('AUTOCATALOG_DOCS_OPEN', JSON.stringify(['help/open']));
}

it('answers each reader from the documents that reader may open', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'autocatalog-mcp-route-'));

  try {
    await helpCentre(root);

    const { serveMcp, notAllowed } = await import('../src/pages/mcp');
    const { readerView } = await import('../src/reader-view');

    const search = async () => {
      const response = await serveMcp(searchRequest('refunds'));

      return JSON.stringify(await response.json());
    };

    const signedOut = await search();

    expect(signedOut).toContain('Refunds open');
    expect(signedOut).not.toContain('Refunds paid');
    expect(await readerView.run({ canRead: () => true }, search)).toContain('Refunds paid');

    const stream = notAllowed();

    expect(stream.status).toBe(405);
    expect(stream.headers.get('allow')).toBe('POST, OPTIONS');
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

it('refuses another origin unless the site is for an audience, which any origin may call', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'autocatalog-mcp-origin-'));

  vi.stubEnv('AUTOCATALOG_DOCS_ROOT', root);
  vi.stubEnv('AUTOCATALOG_SITE_AUDIENCE', '');

  const { serveMcp } = await import('../src/pages/mcp');

  const refused = await serveMcp(searchRequest('refunds', 'https://elsewhere.example'));

  expect(refused.status).toBe(403);

  const own = await serveMcp(searchRequest('refunds', 'https://docs.example.com'));

  expect(own.status).toBe(200);
  expect(own.headers.get('access-control-allow-origin')).toBeNull();

  vi.stubEnv('AUTOCATALOG_SITE_AUDIENCE', 'public');

  const open = await serveMcp(searchRequest('refunds', 'https://elsewhere.example'));

  expect(open.status).toBe(200);
  expect(open.headers.get('access-control-allow-origin')).toBe('*');
  await fs.rm(root, { recursive: true, force: true });
});

it('takes the site’s own pages behind a proxy that ends TLS', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'autocatalog-mcp-proxy-'));

  vi.stubEnv('AUTOCATALOG_DOCS_ROOT', root);
  vi.stubEnv('AUTOCATALOG_SITE_AUDIENCE', '');

  const { serveMcp } = await import('../src/pages/mcp');

  // The browser is on https; the server sees the request as http.
  const proxied = toolRequest(
    'search_docs',
    { query: 'refunds' },
    'https://docs.example.com',
    'http://docs.example.com/mcp',
  );

  expect((await serveMcp(proxied.clone(), 'https://docs.example.com')).status).toBe(200);
  expect((await serveMcp(proxied, undefined)).status).toBe(403);
  await fs.rm(root, { recursive: true, force: true });
});

it('keeps readers apart when their requests arrive together', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'autocatalog-mcp-together-'));

  try {
    await helpCentre(root);

    const { serveMcp } = await import('../src/pages/mcp');
    const { readerView } = await import('../src/reader-view');

    const answer = async (tool: string, args: Record<string, string>) =>
      JSON.stringify(await (await serveMcp(toolRequest(tool, args))).json());

    const staff = () =>
      readerView.run({ canRead: () => true }, () => answer('search_docs', { query: 'refunds' }));

    const visitor = () => answer('search_docs', { query: 'refunds' });
    const visitorReads = () => answer('read_page', { url: '/help/paid/' });

    // Interleaved, so one reader's request is in flight while the other's runs.
    const readers = [staff, visitor, visitorReads, staff, visitor, visitorReads];
    const answers = await Promise.all(readers.map((reader) => reader()));

    for (const [n, text] of answers.entries()) {
      if (readers[n] === staff) {
        expect(text).toContain('Refunds paid');
      }

      if (readers[n] === visitor) {
        expect(text).not.toContain('Refunds paid');
      }

      if (readers[n] === visitorReads) {
        expect(text).toContain('No page at /help/paid/');
        expect(text).not.toContain('Refunds for payments staff');
      }
    }
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

it('answers a failure with a JSON-RPC error no cache keeps', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'autocatalog-mcp-fails-'));

  try {
    const notAFolder = path.join(root, 'file');

    await fs.writeFile(notAFolder, '');
    vi.stubEnv('AUTOCATALOG_DOCS_ROOT', notAFolder);

    const { serveMcp } = await import('../src/pages/mcp');

    vi.spyOn(console, 'error').mockImplementation(() => undefined);

    const failed = await serveMcp(searchRequest('refunds'));

    expect(failed.status).toBe(500);
    expect(failed.headers.get('cache-control')).toBe('private, no-store');
    expect(await failed.json()).toEqual({
      jsonrpc: '2.0',
      error: { code: -32_603, message: 'Internal server error' },
      id: null,
    });
  } finally {
    vi.restoreAllMocks();
    await fs.rm(root, { recursive: true, force: true });
  }
});

describe('sign-in', () => {
  const auth = { authorizationServers: ['https://auth.example.com'], scopes: ['docs:read'] };

  const site = async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'autocatalog-mcp-auth-'));

    await helpCentre(root);
    vi.stubEnv('AUTOCATALOG_SITE_MCP', JSON.stringify({ auth }));

    return root;
  };

  it('asks an agent nobody signed in to sign in, naming where', async () => {
    const root = await site();

    try {
      const { signInRequired } = await import('../src/pages/mcp');

      const refused = signInRequired(searchRequest('refunds'), undefined);

      expect(refused?.status).toBe(401);
      expect(refused?.headers.get('cache-control')).toBe('private, no-store');
      expect(refused?.headers.get('www-authenticate')).toBe(
        'Bearer resource_metadata="https://docs.example.com/.well-known/oauth-protected-resource/mcp", scope="docs:read"',
      );
      expect(JSON.stringify(await refused?.json())).not.toContain('Refunds');
    } finally {
      await fs.rm(root, { recursive: true, force: true });
    }
  });

  it('advertises the metadata under the base path the site is served at', async () => {
    const root = await site();

    try {
      vi.stubEnv('BASE_URL', '/catalog/');

      const { signInRequired } = await import('../src/pages/mcp');
      const { serveMetadata } = await import('../src/pages/oauth-protected-resource');

      const challenge = signInRequired(searchRequest('refunds'), undefined);

      // Astro serves the site's routes under its base, so that is where the metadata must be.
      expect(challenge?.headers.get('www-authenticate')).toContain(
        'resource_metadata="https://docs.example.com/catalog/.well-known/oauth-protected-resource/mcp"',
      );

      const metadata = serveMetadata(
        new Request('https://docs.example.com/catalog/.well-known/oauth-protected-resource/mcp'),
        undefined,
      );

      expect(await metadata.json()).toMatchObject({
        resource: 'https://docs.example.com/catalog/mcp',
      });
    } finally {
      await fs.rm(root, { recursive: true, force: true });
    }
  });

  it('lets a browser client on another origin read the challenge on a site for an audience', async () => {
    const root = await site();

    try {
      vi.stubEnv('AUTOCATALOG_SITE_AUDIENCE', 'public');

      const { signInRequired } = await import('../src/pages/mcp');

      const challenge = signInRequired(
        searchRequest('refunds', 'https://inspector.example'),
        undefined,
      );

      expect(challenge?.headers.get('access-control-allow-origin')).toBe('*');
      expect(challenge?.headers.get('access-control-expose-headers')).toContain('www-authenticate');
    } finally {
      await fs.rm(root, { recursive: true, force: true });
    }
  });

  it('says the token is the problem when one was sent and the reader module refused it', async () => {
    const root = await site();

    try {
      const { signInRequired } = await import('../src/pages/mcp');
      const request = searchRequest('refunds');

      request.headers.set('authorization', 'Bearer expired');

      const refused = signInRequired(request, undefined);

      expect(refused?.status).toBe(401);
      expect(refused?.headers.get('www-authenticate')).toContain('error="invalid_token"');
    } finally {
      await fs.rm(root, { recursive: true, force: true });
    }
  });

  it('challenges when access.reader returned null, not only when it returned undefined', async () => {
    const root = await site();

    try {
      const { handleMcpPost } = await import('../src/pages/mcp');

      // Auth helpers often return null for nobody; that must still be a 401 under mcp.auth.
      const refused = await handleMcpPost(searchRequest('refunds'), { reader: null });

      expect(refused.status).toBe(401);
      expect(refused.headers.get('www-authenticate')).toContain('resource_metadata=');
    } finally {
      await fs.rm(root, { recursive: true, force: true });
    }
  });

  it('leaves a signed-in agent to the endpoint, which answers as the reader the module returned', async () => {
    const root = await site();

    try {
      const { serveMcp } = await import('../src/pages/mcp');
      const { readerView } = await import('../src/reader-view');

      const answer = await readerView.run({ canRead: () => true }, () =>
        serveMcp(searchRequest('refunds')),
      );

      expect(answer.status).toBe(200);
      expect(JSON.stringify(await answer.json())).toContain('Refunds paid');
    } finally {
      await fs.rm(root, { recursive: true, force: true });
    }
  });

  it('publishes metadata naming the authorization server, at the configured address', async () => {
    const root = await site();

    try {
      const { serveMetadata } = await import('../src/pages/oauth-protected-resource');

      const metadata = serveMetadata(
        new Request('http://internal:4321/.well-known/oauth-protected-resource/mcp'),
        'https://docs.example.com',
      );

      expect(metadata.status).toBe(200);
      expect(await metadata.json()).toEqual({
        resource: 'https://docs.example.com/mcp',
        resource_name: 'Documentation',
        authorization_servers: ['https://auth.example.com'],
        bearer_methods_supported: ['header'],
        scopes_supported: ['docs:read'],
      });

      vi.stubEnv('AUTOCATALOG_SITE_MCP', 'true');

      expect(
        serveMetadata(
          new Request('https://docs.example.com/.well-known/oauth-protected-resource'),
          undefined,
        ).status,
      ).toBe(404);
    } finally {
      await fs.rm(root, { recursive: true, force: true });
    }
  });

  it('points the challenge at the configured resource’s address behind a proxy', async () => {
    const root = await site();

    try {
      vi.stubEnv(
        'AUTOCATALOG_SITE_MCP',
        JSON.stringify({
          auth: {
            authorizationServers: ['https://auth.example.com'],
            resource: 'https://docs.example.com/mcp',
            scopes: ['docs:read'],
          },
        }),
      );

      const { signInRequired } = await import('../src/pages/mcp');

      // The proxy sends the request to an internal address; `resource` names the public one.
      const refused = signInRequired(
        toolRequest('search_docs', { query: 'refunds' }, undefined, 'http://internal:4321/mcp'),
        undefined,
      );

      expect(refused?.headers.get('www-authenticate')).toContain(
        'resource_metadata="https://docs.example.com/.well-known/oauth-protected-resource/mcp"',
      );
    } finally {
      await fs.rm(root, { recursive: true, force: true });
    }
  });

  it('answers tools with page URLs at the configured resource’s origin, not the proxy’s', async () => {
    const root = await site();

    try {
      vi.stubEnv(
        'AUTOCATALOG_SITE_MCP',
        JSON.stringify({
          auth: {
            authorizationServers: ['https://auth.example.com'],
            resource: 'https://docs.example.com/mcp',
            scopes: ['docs:read'],
          },
        }),
      );

      const { serveMcp } = await import('../src/pages/mcp');
      const { readerView } = await import('../src/reader-view');

      // Behind a proxy, the request arrives at an internal address.
      const answer = await readerView.run({ canRead: () => true }, () =>
        serveMcp(
          toolRequest('search_docs', { query: 'refunds' }, undefined, 'http://internal:4321/mcp'),
        ),
      );

      const body = JSON.stringify(await answer.json());

      expect(body).toContain('https://docs.example.com/');
      expect(body).not.toContain('http://internal:4321');
    } finally {
      await fs.rm(root, { recursive: true, force: true });
    }
  });
});
