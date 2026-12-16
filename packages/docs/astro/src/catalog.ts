import fs from 'node:fs';
import { withCodeowners } from './codeowned';
import path from 'node:path';
import {
  createAgentsResourceGraph,
  publishesAgentCatalog,
  loadCatalog as loadAgentsCatalog,
} from 'autocatalog-agents-core';
import type { GraphEvent } from 'autocatalog-agents-core';
import {
  AUTOCATALOG_GRAPH_SPEC,
  assertPathSegment,
  buildServices,
  apiServiceProblem,
  createEndpointGraph,
  declaredApiService,
  createEventResourceGraph,
  createResourceGraphComposer,
  isEventCatalogResource,
  loadRepositoryEvents,
  findCatalogRoots,
  resourceKey,
  summarizeResourceGraph,
  readResourceGraph,
  mergeArchitectureGraphs,
  earlierVersions,
  architectureConflicts,
  relationshipKey,
  COMPONENTS_FILE,
  CONSUMES_FILE,
  createConsumerResourceGraph,
  linkEndpointCalls,
  mergeConsumerGraph,
  withGateways,
  withNetworkPolicies,
  withoutCallerFields,
  withLinkedCalls,
  readConsumerDeclarations,
  readDeclarationsFile,
  createComponentResourceGraph,
  resolveReferences,
  parseResourceGraph,
  analyzeDelivery,
  deliveryEvents,
  RESOURCE_GRAPH_FILE,
} from 'autocatalog-core';
import type {
  LoadedEvent,
  RepositoryCalls,
  ResourceGraph,
  ResourceGraphSummary,
  RepositoryReferences,
  BehindReference,
  ConsumerDeclaration,
  DeliveryReport,
} from 'autocatalog-core';
import {
  buildDocsManifest,
  invalidDocuments,
  createDescribesRelationships,
  createDocsResourceGraph,
  DocsManifestError,
  headCommit,
  readDocs,
  resolveDocKinds,
  readDesigns,
  glossaryGraph,
  readDomainModel,
  readOverviews,
  overviewTargets,
  flowWorkflow,
  checkLifecycles,
  flowNotes,
  readFlowEvidence,
  readFlows,
} from 'autocatalog-docs-core';
import type {
  BuildDocsManifestOptions,
  Doc,
  DocKind,
  DocsManifest,
  Design,
  DomainModel,
  Flow,
  Overview,
  FlowEvidence,
  FlowNote,
  WorkflowRuns,
} from 'autocatalog-docs-core';
import { apiPath, repositoryApis, servicesForApi } from './apis';
import type { CatalogApi } from './apis';
import { repositorySpecifications } from './specifications';
import type { CatalogSpecification } from './specifications';
import { publishedKinds, RESERVED_SEGMENTS } from './kinds';
import { catalogModels, modelPath } from './data-models';
import type { CatalogModel } from './data-models';
import { termAnchor } from './model';
import { docsSiteConfig } from './config';
import { scannedModels } from './model-scans';
import { claim, guardFragment } from './resource-claims';

/** A repository whose own catalog would not compile, and why. */
export interface RepositoryFailure {
  repository: string;
  /** Which convention failed to compile: the repository's events, agents or API specs, or its name. */
  source: 'docs' | 'events' | 'agents' | 'resources' | 'consumers' | 'components' | 'apis' | 'name';
  message: string;
}

/** A current event, with the repository that published it. */
export interface CatalogEvent {
  repository: string;
  event: LoadedEvent;
}

export interface DocsCatalog {
  docs: Array<Doc>;
  /** Current events from every repository whose catalog compiled, for their pages. */
  events: Array<CatalogEvent>;
  /**
   * Earlier versions, for their history pages: a committed catalog's
   * `versioned/` folders, or the declared versions in the history of
   * discovered contracts.
   */
  history: Array<CatalogEvent>;
  /** The OpenAPI documents each repository commits, each with a reference page. */
  apis: Array<CatalogApi>;
  /** Every other specification each repository commits (WSDL, XML Schema, AsyncAPI…), each with a page. */
  specifications: Array<CatalogSpecification>;
  /** The tables and collections each repository defines, each with a page. */
  models: Array<CatalogModel>;
  /** The business processes each repository declares under flows/, each with a page. */
  flows: Array<Flow>;
  /** Documents attached to a flow or one of its steps, whatever their kind. */
  flowNotes: Array<FlowNote>;
  /** Each repository's committed comparison of its flows with code and runtime. */
  flowEvidence: Map<string, FlowEvidence>;
  /** The architecture each repository proposes under designs/, each with a page. */
  designs: Array<Design>;
  /** Where each repository in the graph is on disk, by name: where `ac site` dev saves a design. */
  repositoryRoots: Record<string, string>;
  /** Each domain's glossary, and the entities, data products, teams and users repositories describe. */
  model: DomainModel;
  /** The text at the top of domain, service and system pages, from each repository's `overviews/`. */
  overviews: Array<Overview>;
  manifest: DocsManifest;
  /** The document kinds with at least one document, each with an index page. */
  kinds: Array<DocKind>;
  graph: ResourceGraph;
  summary: ResourceGraphSummary;
  /** Repositories quarantined from the graph, shown rather than swallowed. */
  failures: Array<RepositoryFailure>;
  /** Services that declare they read an earlier release than the newest. */
  behind: Array<BehindReference>;
  /** Repositories whose runtime snapshot was read, whatever it matched. */
  snapshots: Array<string>;
  /** The workflow runs each repository's runtime snapshot recorded. */
  workflows: Array<WorkflowRuns>;
  /**
   * Delivery routes across every repository: one team's broker configuration,
   * another's events and a third's consumer declarations make one route.
   */
  delivery: DeliveryReport;
  /**
   * What the build must say out loud: each quarantine, and each `about:` target
   * left out. Returned rather than printed, because one build compiles the
   * catalog more than once (configuration, then prerender), and a warning
   * repeated reads as two problems.
   */
  warnings: Array<string>;
}

export type BuildDocsCatalogOptions = BuildDocsManifestOptions;

/**
 * Build the one graph the documentation site publishes. Filesystem layout is
 * the Adapter: every `docs/`, `events/` and `contracts/`, in sibling checkouts
 * or in a monorepo's packages, joins through the same inferred Repository
 * resource, without fuzzy name matching.
 */
export async function buildDocsCatalog(
  root: string,
  options: BuildDocsCatalogOptions = {},
): Promise<DocsCatalog> {
  // A repository with a document that breaks the contract has its documents
  // left out, and is named, rather than failing every team's build.
  const invalidDocs = invalidDocuments(root, options);
  const withoutInvalid = { ...options, exclude: [...invalidDocs.keys()] };
  const docs = readDocs(root, withoutInvalid);
  const manifest = documentsManifest(root, withoutInvalid);
  // Left out of a repository without quarantining it, such as an unreadable snapshot.
  const notes: Array<string> = [];

  const roots = findCatalogRoots(root, {
    name: options.repo,
    repository: options.repository,
    onWarning: (message) => notes.push(message),
  });

  // Only the root can carry an identity that is not its name.
  const identities = new Map(
    roots.flatMap(({ name, repository, duplicateOf }) =>
      duplicateOf === undefined ? [[name, repository] as const] : [],
    ),
  );

  const composer = createResourceGraphComposer();

  const docsGraph = createDocsResourceGraph(docs, manifest, { repositories: identities });
  composer.add(docsGraph);

  // Which repositories declared each resource and relationship, so one
  // repository's resources.json can add to another's facts but not rewrite them.
  const declarations = new Map<string, Set<string>>();
  claim(declarations, { repository: 'docs/', graph: docsGraph });

  const failures: Array<RepositoryFailure> = [...invalidDocs].map(([repository, messages]) => ({
    repository,
    source: 'docs',
    message: messages.join('; '),
  }));

  const resourceFragments: Array<{
    repository: string;
    repositoryRoot: string;
    graph: ResourceGraph;
  }> = [];

  const events: Array<CatalogEvent> = [];
  const history: Array<CatalogEvent> = [];
  const apis: Array<CatalogApi> = [];
  const specifications: Array<CatalogSpecification> = [];

  // Compiled per repository, and a repository that will not compile is
  // quarantined rather than allowed to fail everyone's build. The refusal to
  // publish something partial still applies — it applies in the repository that
  // owns the mistake, where `ac docs check` and `ac validate` gate the merge.
  // Here the honest answer is to show which repository is missing and why.
  // A fragment contradicting one composed before it is quarantined the same
  // way: the later repository is left out, never the whole site.
  const quarantine = async (
    repository: string,
    source: RepositoryFailure['source'],
    compile: () => Promise<ResourceGraph>,
  ): Promise<ResourceGraph | undefined> => {
    try {
      const graph = await compile();
      composer.add(graph);
      claim(declarations, { repository, graph });

      return graph;
    } catch (error) {
      failures.push({
        repository,
        source,
        message: error instanceof Error ? error.message : String(error),
      });

      return undefined;
    }
  };

  // Repositories from outside the root, such as EventCatalog projects `ac site`
  // imported into its cache: each one repository, named by its folder.
  const { sources, indexes, serviceOwners } = docsSiteConfig();
  const taken = new Set(roots.map(({ repository }) => repository));

  const extra = sources.map((dir) => {
    const folder = path.basename(dir);
    // The command names these folders, not a team: one named like the site's
    // own pages publishes beside it rather than being left out.
    const name = RESERVED_SEGMENTS.has(folder) ? `${folder}-eventcatalog` : folder;

    if (name !== folder) {
      notes.push(`${folder} publishes as ${name}: /${folder}/ is one of the site's own pages`);
    }

    const duplicateOf = taken.has(name) ? '' : undefined;

    taken.add(name);

    return {
      name,
      repository: name,
      dir,
      path: dir,
      nested: [],
      ...(duplicateOf !== undefined && { duplicateOf }),
    };
  });

  // Sorted, so which of two contradicting repositories is quarantined does not
  // depend on the order the filesystem lists them in.
  const found = [...roots, ...extra]
    .map((catalogRoot) => ({
      ...catalogRoot,
      name: catalogRoot.repository,
      repositoryRoot: catalogRoot.dir,
    }))
    .sort((a, b) => a.name.localeCompare(b.name) || a.path.localeCompare(b.path));

  // A repository's name is the first segment of its pages' addresses, so one
  // named like a page the site already has, or like another folder found
  // first, is left out until it is renamed.
  const repositories: typeof found = [];

  for (const candidate of found) {
    const { name, path: where, duplicateOf } = candidate;

    if (RESERVED_SEGMENTS.has(name)) {
      failures.push({
        repository: name,
        source: 'name',
        message: `/${name}/ is one of the site's own pages; rename the repository's folder to publish it`,
      });
    } else if (duplicateOf !== undefined) {
      failures.push({
        repository: name,
        source: 'name',
        message: `${where} and ${duplicateOf || 'the root'} both publish as ${name}; rename one folder to publish both`,
      });
    } else {
      repositories.push(candidate);
    }
  }

  const kinds = publishedKinds(
    resolveDocKinds(root, options.conventionsPath).kinds,
    manifest,
    new Set([...docs.map((doc) => doc.repo), ...repositories.map(({ name }) => name)]),
  );

  // Every repository's events first, so an agent in one repository can name an
  // event another publishes and the edge lands on that exact Event resource.
  const graphEvents: Array<GraphEvent> = [];
  // Earlier versions, for a reference whose range picks one.
  const earlier: Array<ResourceGraph> = [];
  const snapshots: Array<string> = [];
  const workflows: Array<WorkflowRuns> = [];
  const brokerGraphs: Array<ResourceGraph> = [];
  const deliveryConsumers: Array<ConsumerDeclaration> = [];

  for (const { name, repositoryRoot, nested } of repositories) {
    let resourceGraph: ResourceGraph | undefined;

    try {
      resourceGraph =
        (await readResourceGraph(repositoryRoot)) ??
        (await scannedModels({ name, repositoryRoot, nested }, root, notes));

      if (resourceGraph) {
        resourceFragments.push({ repository: name, repositoryRoot, graph: resourceGraph });
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);

      failures.push({
        repository: name,
        source: 'resources',
        // The reader names the file and what is wrong with it.
        message,
      });
    }

    const eventsRoot = path.join(repositoryRoot, 'events');
    let loaded: Array<LoadedEvent> = [];

    const graph = await quarantine(name, 'events', async () => {
      loaded = await loadRepositoryEvents(repositoryRoot, {
        ownersWithin: root,
        exclude: nested,
        history: true,
        onWarning: (message) => notes.push(`${name}: ${message}`),
        onSnapshot: () => snapshots.push(name),
        onWorkflows: (runs) =>
          workflows.push(...runs.map((workflow) => ({ repository: name, workflow }))),
      });
      assertPathSegment(repositoryRoot, 'repository', name);
      loaded.forEach(assertRouteSegments);

      // Services are inferred from producers and consumers, and each gets a page.
      for (const service of buildServices(loaded).values()) {
        assertPathSegment(eventsRoot, 'service', service.name);
      }

      return createEventResourceGraph(loaded, { repository: name, urls: false });
    });

    // Kept only once the repository composed, so a quarantined catalog has no
    // pages either.
    if (!graph) {
      continue;
    }

    for (const event of loaded) {
      (event.folder.isVersioned ? history : events).push({ repository: name, event });
    }

    earlier.push(earlierVersions(loaded, name));

    if (resourceGraph) {
      brokerGraphs.push(resourceGraph);
    }

    // A malformed consumes file is reported where consumers are joined, below.
    deliveryConsumers.push(...(await readConsumerDeclarations(repositoryRoot).catch(() => [])));

    for (const resource of graph.resources.filter(isEventCatalogResource)) {
      graphEvents.push({
        ref: resource.ref,
        domain: resource.attributes.domain,
        id: resource.ref.id,
        repository: name,
      });
    }
  }

  const quarantined = new Set(
    failures.flatMap((failure) => (failure.source === 'events' ? [failure.repository] : [])),
  );

  for (const { name, repositoryRoot } of repositories) {
    if (!quarantined.has(name)) {
      try {
        assertPathSegment(repositoryRoot, 'repository', name);
        apis.push(
          ...(await repositoryApis(name, repositoryRoot, (message) => notes.push(message))),
        );
        specifications.push(
          ...repositorySpecifications(name, repositoryRoot, (message) => notes.push(message)),
        );
      } catch (error) {
        failures.push({
          repository: name,
          source: 'apis',
          message: error instanceof Error ? error.message : String(error),
        });
      }
    }

    await quarantine(
      name,
      'components',
      async () =>
        (await createComponentResourceGraph(name, repositoryRoot, { ownersWithin: root })) ?? {
          spec: AUTOCATALOG_GRAPH_SPEC,
          resources: [],
          relationships: [],
        },
    );

    if (publishesAgentCatalog(repositoryRoot)) {
      await quarantine(name, 'agents', async () =>
        createAgentsResourceGraph(await loadAgentsCatalog(repositoryRoot), {
          repository: name,
          urls: false,
          events: graphEvents,
        }),
      );
    }
  }

  // A sidecar naming a service no event mentions links to nothing; said, not linked.
  const services = new Set(buildServices(events.map(({ event }) => event)).keys());

  for (const spec of specifications) {
    for (const service of spec.services.filter((name) => !services.has(name))) {
      notes.push(
        `${spec.repository}: ${spec.file} names service ${service}, which no event produces or consumes`,
      );
    }
  }

  // What a repository says it consumes of the events every repository publishes,
  // so a producer elsewhere learns who it would break. Merged rather than
  // composed: a service or edge the producer's events already name is the same
  // one, and the declaration adds only what is missing.
  const consumerFragments: Array<ResourceGraph> = [];

  for (const { name, repositoryRoot } of repositories) {
    if (!fs.existsSync(path.join(repositoryRoot, CONSUMES_FILE))) {
      continue;
    }

    try {
      consumerFragments.push(
        createConsumerResourceGraph(await readConsumerDeclarations(repositoryRoot), {
          repository: name,
          events: graphEvents,
          onWarning: (message) => notes.push(`${name}: ${message}`),
        }),
      );
    } catch (error) {
      failures.push({
        repository: name,
        source: 'consumers',
        message: error instanceof Error ? error.message : String(error),
      });
    }
  }

  // Drawn once every Adapter has composed, because a document may be about
  // anything they define. One naming nothing here — a typo, or a repository
  // quarantined above — is left out and said out loud; `ac docs check` is what
  // fails the merge for it.
  let composed = composer.graph();
  // The repository each table and collection is read from, for its page.
  const modelRepositories = new Map<string, { repository: string; repositoryRoot: string }>();

  for (const fragment of resourceFragments) {
    try {
      const guarded = guardFragment(composed, fragment, declarations);
      // Merging keeps one side of a contested schema or owner for review, which
      // is right inside one repository's scan and wrong across repositories.
      const contested = architectureConflicts(composed, guarded);

      if (contested.length) {
        throw new Error(`${RESOURCE_GRAPH_FILE}: ${contested.join('; ')}`);
      }
      composed = mergeArchitectureGraphs(composed, guarded);
      claim(declarations, { ...fragment, declaredOnly: true });

      for (const resource of fragment.graph.resources) {
        const key = resourceKey(resource.ref);

        if (!modelRepositories.has(key)) {
          modelRepositories.set(key, fragment);
        }
      }
    } catch (error) {
      failures.push({
        repository: fragment.repository,
        source: 'resources',
        message: error instanceof Error ? error.message : String(error),
      });
    }
  }

  for (const api of apis) {
    const failed = (message: string) =>
      failures.push({
        repository: api.repository,
        source: 'apis',
        message: `${api.file}: ${message}`,
      });

    try {
      const problem = apiServiceProblem(api.document);

      if (problem) {
        failed(problem);
      }

      const declared = declaredApiService(api.document);

      // With a lock, a spec serves only a service the lock pins to its repository.
      const services = servicesForApi(api, events, serviceOwners);

      if (declared && services.length === 0) {
        failed(
          `x-autocatalog.service names ${declared}, which the lock does not pin to ${api.repository}, so no service exposes its operations`,
        );
      }

      // A service a spec names gets a page, so its name is a path too.
      for (const service of services) {
        assertPathSegment(api.file, 'service', service);
      }

      // Pages show what the graph holds, the lock applied.
      api.services = services;

      composed = mergeConsumerGraph(
        composed,
        createEndpointGraph({ ...api, services, url: apiPath(api) }, failed),
      );
    } catch (error) {
      failed(error instanceof Error ? error.message : String(error));
    }
  }

  // Last, so a declaration only fills gaps: every repository's own resources
  // and events are in place first, and none of them can be pre-empted by
  // another repository naming the same service as a consumer.
  composed = consumerFragments.reduce(mergeConsumerGraph, composed);

  // Other sites' graphs, joined without pages: their resources and edges fill
  // in what this site does not have, and never replace what it does. Joined
  // first, so a reference here can resolve to something only they publish.
  for (const file of indexes) {
    try {
      const joined = parseResourceGraph(JSON.parse(fs.readFileSync(file, 'utf8')));
      const have = new Set(composed.relationships.map(relationshipKey));

      // Only what this site lacks: an edge it already has keeps its own attributes.
      composed = mergeConsumerGraph(composed, {
        ...joined,
        relationships: joined.relationships.filter((edge) => !have.has(relationshipKey(edge))),
      });
    } catch (error) {
      notes.push(
        `${path.basename(file)}: not joined (${error instanceof Error ? error.message : String(error)})`,
      );
    }
  }

  // References by id to what another repository owns (EventCatalog's `sends`
  // and `receives`), resolved once against everything composed, the indexes
  // included. One that names nothing, or more than one thing, is said and left out.
  const references: Array<RepositoryReferences> = [];
  const calls: Array<RepositoryCalls> = [];

  for (const { name, repositoryRoot } of repositories) {
    if (quarantined.has(name)) {
      continue;
    }

    const declared = await readDeclarationsFile(repositoryRoot).catch(() => undefined);

    if (declared && declared.receives.length + declared.sends.length > 0) {
      references.push({ repository: name, receives: declared.receives, sends: declared.sends });
    }

    if (declared?.calls.length) {
      calls.push({ repository: name, calls: declared.calls });
    }
  }

  const resolved = resolveReferences(composed, references, mergeArchitectureGraphs(...earlier));

  notes.push(...resolved.unresolved);
  composed = mergeConsumerGraph(composed, resolved.graph);

  // Fields on a call to an endpoint count only from a declaration its owner made.
  composed = withoutCallerFields(composed);

  const called = linkEndpointCalls(composed, calls, { owners: serviceOwners });

  notes.push(...called.unresolved, ...called.unverified);
  composed = withLinkedCalls(composed, called.graph);

  const composedRepositories = repositories.flatMap(({ name, repositoryRoot }) =>
    quarantined.has(name) ? [] : [{ repository: name, dir: repositoryRoot }],
  );

  // Gateways last: they expose endpoints, which must all be in place.
  composed = await withGateways(composed, composedRepositories, (message) => notes.push(message));

  // Calls and gateway exposure, checked against who the network lets reach whom.
  await withNetworkPolicies(composed, composedRepositories, (message) => notes.push(message));

  // Owners from each repository's CODEOWNERS, for everything composed from it.
  composed = await withCodeowners(
    composed,
    composedRepositories.map(({ repository, dir }) => ({ name: repository, root: dir })),
    apis,
    root,
    modelRepositories,
  );

  const about = createDescribesRelationships(docs, composed.resources, {
    repositories: identities,
  });

  composed = mergeArchitectureGraphs(composed, {
    spec: AUTOCATALOG_GRAPH_SPEC,
    resources: [],
    relationships: about.relationships,
  });

  const enrolled = repositories
    .filter(({ name }) => !quarantined.has(name))
    .map(({ name, repositoryRoot }) => ({ repository: name, dir: repositoryRoot }));

  // Read against the whole composed catalog, so a flow or design can cross repositories.
  const flows = readFlows(enrolled, composed);

  const designs = readDesigns(enrolled, composed);

  const schemas = new Map(
    events.map(({ repository, event }) => [
      `${repository}/${event.frontmatter.domain}/${event.frontmatter.id}`,
      event.schema,
    ]),
  );

  const {
    failures: modelFailures,
    warnings: modelWarnings,
    ...model
  } = readDomainModel(enrolled, composed, {
    schemaOf: (event) => schemas.get(`${event.ref.namespace}/${event.ref.id}`),
  });

  // Domain, service and system overviews, matched against the composed
  // catalog: what no repository declares is left out with a warning.
  const overviewsRead = readOverviews(
    enrolled,
    overviewTargets(composed.resources, {
      service: events.flatMap(({ event }) => [
        ...event.frontmatter.producers,
        ...event.frontmatter.consumers,
      ]),
      system: designs.designs.flatMap((design) =>
        design.resources.flatMap((resource) =>
          resource.type === 'system' || resource.type === 'external-system' ? [resource.id] : [],
        ),
      ),
    }),
  );

  // The words teams use, joined to what implements them: how an agent gets from
  // "customer onboarding" to the services and events behind it.
  composed = mergeArchitectureGraphs(
    composed,
    glossaryGraph(model.glossaries, (domain, term) => `/glossary/#${termAnchor(domain, term)}`),
  );

  const lifecycleCheck = checkLifecycles(flows.flows, model.entities);
  const notesOnFlows = flowNotes(docs, flows.flows);

  failures.sort((a, b) =>
    `${a.repository}/${a.source}`.localeCompare(`${b.repository}/${b.source}`),
  );

  // Said out loud during the build as well as shown on the page: a quarantine
  // nobody is told about is the silent partial catalog this project exists to
  // refuse.
  const warnings = [
    ...about.failures.map((failure) => `${failure}, so it is missing from the graph`),
    ...flows.failures.map((failure) => `${failure}, so it is left out`),
    ...designs.failures.map((failure) => `${failure}, so it is left out`),
    ...modelFailures.map((failure) => `${failure}, so it is left out`),
    ...overviewsRead.failures.map((failure) => `${failure}, so it is left out`),
    ...overviewsRead.warnings,
    ...flows.warnings,
    ...flows.flows.flatMap((flow) => {
      const { ambiguous } = flowWorkflow(flow, workflows);

      return ambiguous.length > 1
        ? [
            `${flow.repository}/${flow.file}: ${ambiguous.join(' and ')} each record a workflow it could be, so its runs are not shown; name one with workflow:`,
          ]
        : [];
    }),
    ...modelWarnings,
    ...lifecycleCheck.failures,
    ...lifecycleCheck.warnings,
    ...notesOnFlows.warnings,
    ...failures.map((failure) =>
      failure.source === 'name'
        ? `${failure.repository} is missing from the graph — ${failure.message}`
        : `${failure.repository}: its ${failureSource(failure)} did not compile and is missing from the graph — ${failure.message}`,
    ),
    ...notes,
  ];

  // The commit each repository was read at, added after composition: every
  // Adapter emits the same minimal Repository fact, and only the site knows
  // which checkout it read.
  const commits = new Map(
    options.includeDates === false
      ? []
      : repositories.map(({ name, repositoryRoot }) => [name, headCommit(repositoryRoot)]),
  );

  // A model's page is its url, so the map and the Catalog link to it as they
  // do to a document.
  const models = catalogModels(composed, modelRepositories);
  const modelPages = new Map(models.map((model) => [resourceKey(model.resource.ref), model]));

  const graph: ResourceGraph = {
    ...composed,
    resources: composed.resources.map((resource) => {
      const commit = resource.ref.kind === 'repository' ? commits.get(resource.ref.id) : null;
      const model = modelPages.get(resourceKey(resource.ref));

      if (model) {
        return { ...resource, url: modelPath(model) };
      }

      return commit ? { ...resource, source: { repo: resource.ref.id, ref: commit } } : resource;
    }),
  };

  return {
    docs,
    events: events.sort((a, b) => a.event.frontmatter.id.localeCompare(b.event.frontmatter.id)),
    history,
    apis,
    specifications,
    flows: flows.flows,
    flowNotes: notesOnFlows.notes,
    flowEvidence: new Map(
      enrolled.flatMap(({ repository, dir }) => {
        const evidence = readFlowEvidence(dir);

        return evidence ? [[repository, evidence] as const] : [];
      }),
    ),
    designs: designs.designs,
    repositoryRoots: Object.fromEntries(enrolled.map(({ repository, dir }) => [repository, dir])),
    model,
    overviews: overviewsRead.overviews,
    models: models.map((model) => ({
      ...model,
      resource: { ...model.resource, url: modelPath(model) },
    })),
    manifest,
    kinds,
    graph,
    summary: summarizeResourceGraph(graph),
    failures,
    behind: resolved.behind,
    snapshots,
    workflows,
    delivery: analyzeDelivery({
      graph: mergeArchitectureGraphs(...brokerGraphs),
      events: deliveryEvents(events.map(({ event }) => event)),
      consumers: deliveryConsumers,
    }),
    warnings,
  };
}

/** What a quarantined repository failed to compile, as the file or folder its owners would open. */
export const failureSource = (failure: RepositoryFailure) =>
  failure.source === 'resources'
    ? RESOURCE_GRAPH_FILE
    : failure.source === 'components'
      ? COMPONENTS_FILE
      : failure.source === 'consumers'
        ? CONSUMES_FILE
        : failure.source === 'apis'
          ? 'contracts/'
          : failure.source === 'name'
            ? 'repository name'
            : failure.source === 'docs'
              ? 'docs/'
              : `${failure.source}/ catalog`;

/**
 * A document breaking the frontmatter contract fails the build, as `ac docs
 * check` fails the merge, and the build says which document and why: the
 * person reading it is fixing a file, not a count.
 */
function documentsManifest(root: string, options: BuildDocsCatalogOptions): DocsManifest {
  try {
    return buildDocsManifest(root, options);
  } catch (error) {
    if (!(error instanceof DocsManifestError)) {
      throw error;
    }
    throw new Error(`${error.message}:\n  ${error.failures.join('\n  ')}`, { cause: error });
  }
}

/**
 * An event's repository, domain, id and version, and each service it names,
 * become directories of the built site, so one that could climb out of its page
 * (`..`, a slash) or names nothing is refused, and the repository quarantined
 * with the reason.
 */
function assertRouteSegments(event: LoadedEvent): void {
  const { domain, id, version } = event.frontmatter;

  assertPathSegment(event.folder.path, 'domain', domain);
  assertPathSegment(event.folder.path, 'id', id);
  assertPathSegment(event.folder.path, 'version', version);
}
