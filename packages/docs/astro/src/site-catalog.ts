// The catalog a site's pages read: built once, then filtered and personalised
// for the reader each request renders for.
import { parse } from 'devalue';
import { z } from 'zod';
import { readableCatalog } from './access';
import type { AccessDoc } from './access';
import { personalisedDoc, personalisedManifest, readerView } from './reader-view';
import { docPage } from './ui/lib/docs';
import { designsChangedAt } from './dev-signals';
import { audienceReader, catalogForAudience } from './audience';
import { docsSiteConfig } from './config';
import type { DocsSiteConfig } from './config';
import { buildDocsCatalog } from './catalog';
import type { DocsCatalog, BuildDocsCatalogOptions } from './catalog';

/**
 * The catalog a site publishes: everything, or for a site with an audience,
 * only what that audience may read.
 */
export async function buildSiteCatalog(
  site: DocsSiteConfig,
  options: BuildDocsCatalogOptions = {},
): Promise<DocsCatalog> {
  const { root, repo, repository, schemaPath, conventionsPath, audience } = site;

  const catalog = await buildDocsCatalog(root, {
    repo,
    repository,
    schemaPath,
    conventionsPath,
    ...audienceReader(audience),
    ...options,
  });

  const published = withPageUrls(catalog);

  return audience === undefined ? published : catalogForAudience(published);
}

/**
 * Each document in the graph linked where its page is: without the repository's
 * name on a site that publishes it at the root (`atRoot`).
 */
function withPageUrls(catalog: DocsCatalog): DocsCatalog {
  if ((process.env.AUTOCATALOG_DOCS_ROOT_REPO ?? '') === '') {
    return catalog;
  }

  const resources = catalog.graph.resources.map((resource) =>
    resource.ref.kind === 'document' && (resource.url ?? '') !== ''
      ? {
          ...resource,
          url: `/${docPage(`${resource.ref.namespace}/${resource.ref.id}`)
            .split('/')
            .map((segment) => encodeURIComponent(segment))
            .join('/')}`,
        }
      : resource,
  );

  return { ...catalog, graph: { ...catalog.graph, resources } };
}

let cached: Promise<DocsCatalog> | undefined;

let cachedAt = 0;

/**
 * The catalog the pages are built from, as the reader a page renders for may
 * see it on a site with `access`: their documents only. Outside a request, such
 * as in `getStaticPaths`, it is what a signed-out reader may open.
 */
export async function docsCatalog(): Promise<DocsCatalog> {
  const catalog = await fullCatalog();
  const store = readerView.getStore();
  const canRead = store?.canRead ?? openToEveryone();
  const readable = canRead ? readableCatalog(catalog, canRead) : catalog;
  const personalise = store?.personalise;

  // Every copy of a document reads from here (its Markdown twin, llms-full.txt,
  // MCP), so each one is the reader's own, and text meant for others stays here.
  return personalise
    ? {
        ...readable,
        docs: readable.docs.map((doc) => personalisedDoc(doc, personalise)),
        manifest: personalisedManifest(readable.manifest, personalise),
      }
    : readable;
}

/**
 * The guides a signed-out reader may open, from the build that tried the
 * access rule. A site with `access` whose build could not try it has none.
 */
function openToEveryone(): ((doc: AccessDoc) => boolean) | undefined {
  if ((process.env.AUTOCATALOG_SITE_ACCESS ?? '') === '') {
    return undefined;
  }

  const open = new Set(
    z
      .array(z.string())
      .catch([])
      .parse(JSON.parse(process.env.AUTOCATALOG_DOCS_OPEN ?? '[]')),
  );

  return (doc) => open.has(doc.id);
}

/** A snapshot this build wrote with `catalogSnapshot`, read back as the catalog it holds. */
const snapshotCatalog = z.custom<DocsCatalog>(
  (value) =>
    z
      .looseObject({ docs: z.array(z.unknown()), manifest: z.record(z.string(), z.unknown()) })
      .safeParse(value).success,
  'not a catalog snapshot',
);

/** Every document, whoever is reading: for the access rule itself. */
export function fullCatalog(): Promise<DocsCatalog> {
  // A server build carries the catalog it was built from, so a deployment
  // answers without the repositories beside it. See `catalogSnapshot`.
  const snapshot = import.meta.env.AUTOCATALOG_CATALOG;

  if (snapshot !== undefined && snapshot !== '') {
    cached ??= Promise.resolve(snapshotCatalog.parse(parse(snapshot)));

    return cached;
  }

  // `ac site` dev: a design changed on disk since this catalog was read.
  if (designsChangedAt() > cachedAt) {
    cached = undefined;
  }

  if (!cached) {
    cachedAt = Date.now();

    const building = buildSiteCatalog(docsSiteConfig());

    cached = building;

    // A build that fails is not kept, so the next request tries again. Callers
    // still get the rejection from `building` itself.
    building.catch(() => {
      if (cached === building) {
        cached = undefined;
      }
    });
  }

  return cached;
}
