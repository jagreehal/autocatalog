import type { APIRoute } from 'astro';
import { readableCatalog } from '../access';
import { docsCatalog } from '../site-catalog';
import { docsSiteConfig } from '../config';
import { modelMarkdown } from '../data-models';
import { eventPath } from '../event-path';
import { renderLlmsFullTxt } from '../llms';
import { componentRows } from '../page-models';
import { docPage } from '../ui/lib/docs';
import { componentTwin, docTwin, eventSource, eventTwin, pageUrl } from '../twins';

export const GET: APIRoute = async ({ site, locals }) => {
  const config = docsSiteConfig();
  // With `access`, this renders per request with what this reader may open.
  const catalog = readableCatalog(await docsCatalog(), locals.canRead);
  const base = import.meta.env.BASE_URL.replace(/\/?$/, '/');

  // Documents by id, then events, as llms.txt lists them; then data models.
  const docs = [...catalog.docs]
    .sort((a, b) => a.id.localeCompare(b.id))
    .map((doc) => docTwin(doc, catalog.manifest, pageUrl(site, base, `${docPage(doc.id)}/`)));

  const events = catalog.events.map((entry) =>
    eventTwin(entry, { source: eventSource(entry), url: pageUrl(site, base, eventPath(entry)) }),
  );

  const models = catalog.models.map((model) =>
    modelMarkdown(catalog, model, { base, url: (page) => pageUrl(site, base, page) }),
  );

  const components = componentRows(catalog, base).map((component) =>
    componentTwin(component, pageUrl(site, base, component.path)),
  );

  return new Response(
    renderLlmsFullTxt({
      title: config.title,
      description: config.description,
      twins: [...docs, ...events, ...components, ...models],
    }),
    { headers: { 'content-type': 'text/plain; charset=utf-8' } },
  );
};
