import type { DocsManifest } from 'autocatalog-docs-core';
import { resourceKey } from 'autocatalog-core';
import type { ResourceRef } from 'autocatalog-core';
import { catalogId, day, docHref } from './ui/lib/docs';
import type { DocListItem } from './ui/lib/docs';

export { day, docHref, type DocListItem };

/** The shape a content-collection entry has to satisfy to be listed. */
export interface DocEntry {
  id: string;
  data: { title: string; owner?: string; tags?: Array<string>; related?: Array<string> };
}

/**
 * Project collection entries into what the templates render.
 *
 * Kept as a plain function over plain data so the same call serves the index,
 * the llms.txt route and the tests, and so none of them import `astro:content`
 * to be exercised.
 */
export function listItems(entries: Array<DocEntry>, manifest: DocsManifest): Array<DocListItem> {
  return entries
    .map((entry) => {
      const id = catalogId(entry.id);
      const record = manifest[id];

      return {
        id,
        repo: id.split('/')[0] ?? '',
        // The manifest's, which is the reader's own on a personalised site.
        title: record?.title ?? entry.data.title,
        owner: record?.owner ?? entry.data.owner ?? '',
        updated: record?.updated ?? null,
        tags: entry.data.tags ?? [],
        ...(record?.kind && { kind: record.kind }),
        ...(record?.status && { status: record.status }),
        ...(record?.date && { date: record.date }),
      };
    })
    .sort((a, b) => a.id.localeCompare(b.id));
}

/** Repositories in name order, each with the documents it publishes. */
export function groupByRepo(items: Array<DocListItem>): Array<[string, Array<DocListItem>]> {
  return group(items, (item) => [item.repo]);
}

/** Tags in name order. Documents without tags simply do not appear. */
export function groupByTag(items: Array<DocListItem>): Array<[string, Array<DocListItem>]> {
  return group(items, (item) => item.tags);
}

function group(
  items: Array<DocListItem>,
  keysOf: (item: DocListItem) => Array<string>,
): Array<[string, Array<DocListItem>]> {
  const grouped = new Map<string, Array<DocListItem>>();

  for (const item of items) {
    for (const key of keysOf(item)) {
      const bucket = grouped.get(key);

      if (bucket) {
        bucket.push(item);
      } else {
        grouped.set(key, [item]);
      }
    }
  }

  return [...grouped].sort(([a], [b]) => a.localeCompare(b));
}

/** Stable in-page identity for any resource in the composed Catalog. */
export function catalogAnchor(ref: ResourceRef): string {
  return `resource-${encodeURIComponent(resourceKey(ref))}`;
}

/** Where a skill or plugin is read: its row on the skills page. */
export const skillHref = (base: string, resource: { ref: ResourceRef }) =>
  `${base}skills/#${catalogAnchor(resource.ref)}`;

/** Link from any shell surface into the composed Catalog inventory. */
export function catalogHref(ref: ResourceRef): string {
  return `${import.meta.env.BASE_URL.replace(/\/$/, '')}/catalog#${catalogAnchor(ref)}`;
}

/** A cross-repository edge, resolved to a readable title where one is known. */
export interface DocLink {
  id: string;
  title: string;
  repo: string;
  /** False when the target is not in this checkout, so the link cannot render. */
  resolved: boolean;
}

export function toLinks(ids: Array<string>, manifest: DocsManifest): Array<DocLink> {
  return ids.map((id) => ({
    id,
    // An unpublished target still shows: hiding it would make a broken edge
    // look like no edge, and `ac docs check` is what fails the build for it.
    title: manifest[id]?.title ?? id,
    repo: id.split('/')[0] ?? '',
    resolved: id in manifest,
  }));
}
