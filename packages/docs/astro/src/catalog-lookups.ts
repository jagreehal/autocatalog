// Questions pages ask of the catalog: when a file last changed, what a
// repository defines, and who produces or consumes an event.
import path from 'node:path';
import { resourceKey } from 'autocatalog-core';
import type { LoadedEvent, CatalogResource, ResourceRef } from 'autocatalog-core';
import { lastChanged } from 'autocatalog-docs-core';
import { docsSiteConfig } from './config';
import type { ShellLink } from './shell';
import { catalogHref } from './view';
import type { CatalogEvent, DocsCatalog } from './catalog';

/**
 * When a file or folder a page is built from last changed, by git. Null when
 * git cannot say, or the path sits outside the site's root, as a discovered
 * catalog does.
 */
export function changedAt(absolute: string): string | null {
  if (changes.has(absolute)) {
    return changes.get(absolute) ?? null;
  }

  const { root } = docsSiteConfig();
  const file = path.relative(root, absolute).split(path.sep).join('/');
  const iso = !file || file.startsWith('..') ? null : lastChanged(root, file);

  changes.set(absolute, iso);

  return iso;
}

// A resource's page and the home page's recent list ask about the same files.
const changes = new Map<string, string | null>();

/** A file named from its repository's root, as specs, entities and data products are. */
export function repositoryFileChangedAt(
  catalog: Pick<DocsCatalog, 'repositoryRoots'>,
  { repository, file }: { repository: string; file: string },
  changed = changedAt,
): string | null {
  const dir = catalog.repositoryRoots[repository];

  return dir === undefined ? null : changed(path.join(dir, file));
}

/** An event's date: its committed folder's, else the file it was discovered from. */
export function eventChangedAt(
  catalog: Pick<DocsCatalog, 'graph' | 'repositoryRoots'>,
  { repository, event }: CatalogEvent,
  changed = changedAt,
): string | null {
  const committed = changed(event.folder.path);

  if (committed !== null) {
    return committed;
  }

  const { domain, id } = event.frontmatter;

  const file = catalog.graph.resources.find(
    ({ ref }) =>
      ref.kind === 'event' && ref.namespace === `${repository}/${domain}` && ref.id === id,
  )?.source?.file;

  return file === undefined
    ? null
    : repositoryFileChangedAt(catalog, { repository, file }, changed);
}

// Every document page asks this question, so the answer is grouped once per
// build rather than scanning the whole graph per render.
const definedByRepository = new WeakMap<DocsCatalog, Map<string, Array<CatalogResource>>>();

export function resourcesDefinedByRepository(
  catalog: DocsCatalog,
  repository: string,
): Array<CatalogResource> {
  let index = definedByRepository.get(catalog);

  if (!index) {
    const byKey = new Map(
      catalog.graph.resources.map((resource) => [resourceKey(resource.ref), resource]),
    );

    index = new Map();

    for (const relationship of catalog.graph.relationships) {
      if (relationship.type !== 'defines' || relationship.from.kind !== 'repository') {
        continue;
      }

      const resource = byKey.get(resourceKey(relationship.to));

      if (!resource) {
        continue;
      }

      const bucket = index.get(relationship.from.id);

      if (bucket) {
        bucket.push(resource);
      } else {
        index.set(relationship.from.id, [resource]);
      }
    }

    definedByRepository.set(catalog, index);
  }

  return index.get(repository) ?? [];
}

/** An Agent or Tool, named `kind/id`, linked to its entry in the Catalog. */
const link = (ref: ResourceRef): ShellLink => ({
  label: `${ref.kind}/${ref.id}`,
  kind: 'agent',
  href: catalogHref(ref),
});

// Services produce and consume events too; those are already on the page.
const isAgentSystem = (ref: { kind: string }) => ref.kind === 'agent' || ref.kind === 'tool';

export interface EventParticipants {
  producers: Array<ShellLink>;
  consumers: Array<ShellLink>;
}

/**
 * Who touches one event beyond what its own manifest names: Agents and Tools
 * that declare they produce or consume it, named `kind/id`, and services that
 * another repository declares consume it. None has a page of its own, so each
 * links to its entry in the Catalog, as a document about it does.
 */
export function eventParticipants(
  catalog: DocsCatalog,
  repository: string,
  event: LoadedEvent,
): EventParticipants {
  const namespace = `${repository}/${event.frontmatter.domain}`;
  const out: EventParticipants = { producers: [], consumers: [] };
  const listed = new Set(event.frontmatter.consumers);

  const isThisEvent = (ref: { kind: string; namespace?: string; id: string }) =>
    ref.kind === 'event' && ref.namespace === namespace && ref.id === event.frontmatter.id;

  // A consumer of this event the page does not already list.
  const consumer = (to: ResourceRef): ShellLink | undefined => {
    if (isAgentSystem(to)) {
      return link(to);
    }

    return to.kind === 'service' && !listed.has(to.id)
      ? { label: to.id, kind: 'service', href: catalogHref(to) }
      : undefined;
  };

  for (const { type, from, to } of catalog.graph.relationships) {
    // produces runs producer → event, consumes runs event → consumer.
    if (type === 'produces' && isThisEvent(to) && isAgentSystem(from)) {
      out.producers.push(link(from));
      continue;
    }

    const consuming = type === 'consumes' && isThisEvent(from) ? consumer(to) : undefined;

    if (consuming) {
      out.consumers.push(consuming);
    }
  }

  return out;
}
