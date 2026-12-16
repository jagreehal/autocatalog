// Which repository declares each resource and relationship, so another
// repository's fragment adds evidence to a fact and cannot redefine it.
import { resourceKey, relationshipKey, isJsonObject, RESOURCE_GRAPH_FILE } from 'autocatalog-core';
import type {
  CatalogResource,
  ResourceGraph,
  CatalogRelationship,
  JsonValue,
} from 'autocatalog-core';

/** An observation only adds evidence; a declaration or an owner says what the resource is. */
const declares = (entry: CatalogResource | CatalogRelationship): boolean => {
  const provenance = 'ref' in entry ? entry.provenance.default : entry.provenance;

  return (
    ('owner' in entry && entry.owner !== undefined) ||
    (provenance !== 'observed' && provenance !== 'inferred')
  );
};

/** Everything but the evidence, with keys in one order, for comparing two definitions. */
const withoutEvidence = ({
  evidence: _evidence,
  ...entry
}: CatalogResource | CatalogRelationship) =>
  JSON.stringify(entry, (_key, value: JsonValue) =>
    isJsonObject(value)
      ? Object.fromEntries(Object.entries(value).toSorted(([a], [b]) => a.localeCompare(b)))
      : value,
  );

export function claim(
  declarations: Map<string, Set<string>>,
  {
    repository,
    graph,
    declaredOnly = false,
  }: { repository: string; graph: ResourceGraph; declaredOnly?: boolean },
): void {
  const entries: Array<[string, CatalogResource | CatalogRelationship]> = [
    ...graph.resources.map((resource): [string, CatalogResource] => [
      resourceKey(resource.ref),
      resource,
    ]),
    ...graph.relationships.map((edge): [string, CatalogRelationship] => [
      relationshipKey(edge),
      edge,
    ]),
  ];

  for (const [key, entry] of entries) {
    if (declaredOnly && !declares(entry)) {
      continue;
    }

    declarations.set(key, (declarations.get(key) ?? new Set()).add(repository));
  }
}

/**
 * What one repository's resources.json may contribute to facts other
 * repositories declared: its runtime evidence, never a different definition
 * or owner. A contradicting declaration quarantines the fragment, as a
 * contradicting event does. The first declaration in sorted order stands.
 */
// The first repository to declare a datastore keeps it, as for events. An
// ownership registry could name which repository may declare which datastore.
export function guardFragment(
  composed: ResourceGraph,
  fragment: { repository: string; graph: ResourceGraph },
  declarations: Map<string, Set<string>>,
): ResourceGraph {
  const resources = new Map(
    composed.resources.map((resource) => [resourceKey(resource.ref), resource]),
  );

  const relationships = new Map(
    composed.relationships.map((edge) => [relationshipKey(edge), edge]),
  );

  function guard<T extends CatalogResource | CatalogRelationship>(
    key: string,
    incoming: T,
    existing: T | undefined,
  ): T {
    const owners = declarations.get(key);

    if (!existing || !owners || owners.has(fragment.repository)) {
      return incoming;
    }

    if (declares(incoming) && withoutEvidence(incoming) !== withoutEvidence(existing)) {
      throw new Error(
        `${RESOURCE_GRAPH_FILE} redefines ${key}, which ${[...owners].toSorted().join(', ')} declares`,
      );
    }

    return { ...existing, evidence: incoming.evidence };
  }

  return {
    ...fragment.graph,
    resources: fragment.graph.resources.map((resource) => {
      const key = resourceKey(resource.ref);

      return guard(key, resource, resources.get(key));
    }),
    relationships: fragment.graph.relationships.map((edge) => {
      const key = relationshipKey(edge);

      return guard(key, edge, relationships.get(key));
    }),
  };
}
