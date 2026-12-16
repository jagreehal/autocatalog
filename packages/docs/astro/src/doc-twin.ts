import type { APIContext, APIRoute } from 'astro';
import { docsCatalog } from './site-catalog';
import type { DocProps } from './paths';
import { docTwin, pageUrl } from './twins';
import { docPage, entryId } from './ui/lib/docs';

/**
 * A document as raw Markdown, at its page's URL with `.md`. Agents ask for
 * Markdown when they can get it; a static site cannot negotiate content, so
 * the `.md` URL offers it. Per request, the access rule decides, whatever path
 * reached it.
 */
export const docTwinRoute: APIRoute<Partial<DocProps>> = (context) => serveDocTwin(context);

/** What the twin reads of a request. */
export type DocTwinRequest = Pick<APIContext<Partial<DocProps>>, 'props' | 'params' | 'site'> & {
  locals: Pick<App.Locals, 'canRead'>;
};

export async function serveDocTwin({
  props,
  params,
  site,
  locals,
}: DocTwinRequest): Promise<Response> {
  const catalog = await docsCatalog();

  // Always the catalog's copy, which is this reader's own: see `docsCatalog`.
  const wanted = props.doc?.id;

  const doc = catalog.docs.find((each) =>
    wanted === undefined
      ? entryId(each.id) === params.slug || docPage(each.id) === params.slug
      : each.id === wanted,
  );

  if (!doc || (locals.canRead && !locals.canRead(doc))) {
    return new Response('Not found\n', {
      status: 404,
      headers: { 'content-type': 'text/plain; charset=utf-8' },
    });
  }

  const base = import.meta.env.BASE_URL.replace(/\/?$/, '/');

  return new Response(docTwin(doc, catalog.manifest, pageUrl(site, base, `${docPage(doc.id)}/`)), {
    headers: { 'content-type': 'text/markdown; charset=utf-8' },
  });
}
