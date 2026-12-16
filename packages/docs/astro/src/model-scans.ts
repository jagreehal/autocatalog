// The data models, commands and broker configuration a repository's source
// declares, read without running it, for a repository that commits no resources.json.
import path from 'node:path';
import {
  mergeArchitectureGraphs,
  scanDeliveryResources,
  architectureConfig,
  loadCodeowners,
  readOptionalResourceJson,
  resolveResourceOwnership,
  scanCommandResources,
  scanModelResources,
} from 'autocatalog-core';
import type { ResourceGraph } from 'autocatalog-core';

/**
 * A repository that commits no resources.json still gets its data models: the
 * passive model scan `ac resources scan` runs, which parses source without
 * running it, with owners from its CODEOWNERS. Only a scan that found a table
 * or collection is kept, so a repository without models adds nothing to the graph.
 */
export async function scannedModels(
  {
    name: repository,
    repositoryRoot,
    nested,
  }: { name: string; repositoryRoot: string; nested: Array<string> },
  ownersWithin: string,
  notes: Array<string>,
): Promise<ResourceGraph | undefined> {
  const { graph, errors } = await modelScan(path.resolve(repositoryRoot), ownersWithin, nested);

  for (const error of errors) {
    notes.push(`${repository}: ${error}`);
  }

  return graph.resources.some(
    ({ ref }) =>
      ['table', 'collection', 'command'].includes(ref.kind) ||
      // A broker's exchanges, topics, queues and subscriptions, from its configuration.
      ref.kind === 'queue',
  )
    ? graph
    : undefined;
}

type ModelScan = Promise<{ graph: ResourceGraph; errors: Array<string> }>;

declare global {
  // Configuring the site and rendering its pages each build the catalog, from
  // separately loaded copies of this module, so the scans are kept on the process.
  var autocatalogModelScans: Map<string, ModelScan> | undefined;
}

globalThis.autocatalogModelScans ??= new Map<string, ModelScan>();

const modelScans = globalThis.autocatalogModelScans;

/** One scan per repository checkout per process. */
function modelScan(root: string, ownersWithin: string, nested: Array<string>): ModelScan {
  const key = JSON.stringify([root, nested]);
  const known = modelScans.get(key);

  if (known) {
    return known;
  }

  const scan = (async () => {
    const config = architectureConfig.parse(
      (await readOptionalResourceJson(path.join(root, '.autocatalog', 'config.json'), { root })) ??
        {},
    );

    const { graph, errors } = await scanModelResources({
      root,
      // Packages below publish their own models.
      exclude: nested,
      service: config.service,
      datastore: config.datastore,
      database: config.database,
    });

    const commands = await scanCommandResources({ root, exclude: nested });

    const delivery = await scanDeliveryResources({
      root,
      exclude: nested,
      environment: config.environment,
    });

    const owned = resolveResourceOwnership(
      mergeArchitectureGraphs(graph, commands.graph, delivery.graph),
      {
        ...config.ownership,
        claims: [],
        codeowners: await loadCodeowners(root, ownersWithin),
      },
    );

    return {
      graph: owned.graph,
      errors: [
        ...errors.map((error) => `data models were not scanned: ${error}`),
        ...commands.errors.map((error) => `commands were not scanned: ${error}`),
        ...delivery.errors.map((error) => `broker configuration was not scanned: ${error}`),
      ],
    };
  })();

  modelScans.set(key, scan);

  return scan;
}
