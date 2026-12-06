// An agent that asks for a page with `Accept: text/markdown` gets its Markdown
// twin at the page's own address, so it needs no `.md` convention to find it.
import { defineMiddleware } from 'astro:middleware';
import { documentTwinsServed } from './document-twins';
import { markdownTwinOf, prefersMarkdown } from './markdown-negotiation';

export const onRequest = defineMiddleware(async (context, next) => {
  const { request } = context;

  if (context.isPrerendered || !['GET', 'HEAD'].includes(request.method)) {
    return next();
  }

  const twin = documentTwinsServed()
    ? markdownTwinOf(context.url.pathname, import.meta.env.BASE_URL)
    : undefined;

  if (twin === undefined) {
    return next();
  }

  // The rewrite runs every middleware again for the twin, so access decides
  // what this reader may read just as it does for the HTML.
  const markdown = prefersMarkdown(request.headers.get('accept'))
    ? await context.rewrite(twin)
    : undefined;

  // A page without a twin answers with its HTML.
  const response = markdown && markdown.status !== 404 ? markdown : await next();

  response.headers.append('vary', 'Accept');

  return response;
});
