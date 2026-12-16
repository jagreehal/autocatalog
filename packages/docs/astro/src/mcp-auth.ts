// Sign-in for `/mcp`, as the MCP authorization spec has it (RFC 9728): the site
// is the protected resource, and the authorization server it names signs readers
// in. Whether a token is good, and whose it is, the site's `access.reader` says.
import type { SiteMcpAuth } from 'autocatalog-docs-core';
import { docsSiteConfig, mcpAuth } from './config';

/** RFC 9728 Protected Resource Metadata, as `/.well-known/oauth-protected-resource` serves it. */
export interface ProtectedResourceMetadata {
  resource: string;
  resource_name: string;
  authorization_servers: Array<string>;
  bearer_methods_supported: Array<'header'>;
  scopes_supported?: Array<string>;
}

/** How agents sign in to this site's `/mcp`, the address they sign in for, and where its metadata is. */
export interface McpSignIn {
  auth: SiteMcpAuth;
  resource: string;
  metadata: string;
}

/**
 * Where agents reach the site: a configured resource's address, as behind a
 * proxy, else the site's configured address, else the request's.
 */
function publicOrigin(auth: SiteMcpAuth, request: Request, site: string | undefined): string {
  if (auth.resource !== undefined) {
    return new URL(auth.resource).origin;
  }

  return site !== undefined && URL.canParse(site)
    ? new URL(site).origin
    : new URL(request.url).origin;
}

/**
 * The sign-in a site with `mcp.auth` asks for, undefined on any other site.
 * The resource is the configured one, else `/mcp` at the site's configured
 * address, else at the request's.
 */
export function mcpSignIn(request: Request, site: string | undefined): McpSignIn | undefined {
  const auth = mcpAuth(docsSiteConfig());

  if (!auth) {
    return undefined;
  }

  const origin = publicOrigin(auth, request, site);

  const base = import.meta.env.BASE_URL.replace(/\/?$/, '/');

  // Under the site's base path, where its routes are served, so a site mounted
  // at /catalog/ answers it. Clients take the address from the challenge.
  return {
    auth,
    resource: auth.resource ?? new URL(`${base}mcp`, origin).href,
    metadata: new URL(`${base}.well-known/oauth-protected-resource/mcp`, origin).href,
  };
}

export function protectedResourceMetadata(
  { auth, resource }: McpSignIn,
  name: string,
): ProtectedResourceMetadata {
  return {
    resource,
    resource_name: name,
    authorization_servers: auth.authorizationServers,
    bearer_methods_supported: ['header'],
    ...(auth.scopes && { scopes_supported: auth.scopes }),
  };
}

const quote = (value: string) =>
  `"${value.replaceAll('\\', String.raw`\\`).replaceAll('"', String.raw`\"`)}"`;

/**
 * The 401 an agent gets until it signs in: `WWW-Authenticate` names the
 * metadata, which names the server to sign in with. A request that sent a
 * token the site did not take is told the token is the problem.
 */
export function signInChallenge({ auth, metadata }: McpSignIn, request: Request): Response {
  const sentToken = /^Bearer\s+\S/i.test(request.headers.get('authorization') ?? '');
  const scopes = auth.scopes ?? [];

  const params = [
    `resource_metadata=${quote(metadata)}`,
    ...(scopes.length > 0 ? [`scope=${quote(scopes.join(' '))}`] : []),
    ...(sentToken
      ? ['error="invalid_token"', 'error_description="The access token was not accepted"']
      : []),
  ];

  return Response.json(
    {
      error: sentToken ? 'invalid_token' : 'unauthorized',
      message: 'Sign in to read these docs.',
    },
    {
      status: 401,
      headers: {
        'www-authenticate': `Bearer ${params.join(', ')}`,
      },
    },
  );
}
