// RFC 9728 Protected Resource Metadata for `/mcp`: which authorization server
// signs agents in. Served on a site with `mcp.auth`, at the well-known root and
// at the endpoint's path after it, as clients ask for either.
import type { APIRoute } from 'astro';
import { docsSiteConfig } from '../config';
import { mcpSignIn, protectedResourceMetadata } from '../mcp-auth';

export const prerender = false;

export function serveMetadata(request: Request, site: string | undefined): Response {
  const signIn = mcpSignIn(request, site);

  if (!signIn) {
    return new Response('Not found\n', { status: 404 });
  }

  return Response.json(protectedResourceMetadata(signIn, docsSiteConfig().title), {
    headers: { 'access-control-allow-origin': '*', 'cache-control': 'public, max-age=300' },
  });
}

export const GET: APIRoute = ({ request }) => serveMetadata(request, import.meta.env.SITE);
