import { deadLetterOf } from 'autocatalog-core';
import type { EventFrontmatter, ResourceGraph } from 'autocatalog-core';
import { z } from 'zod';
import { catalogHref } from './view';

/** One messaging destination the catalog can name. */
export interface ChannelRow {
  id: string;
  href: string;
  system?: string | undefined;
  /** Services or events bound to it. */
  bindings: Array<string>;
  source: 'observed' | 'design';
  designHref?: string | undefined;
  /** Where the broker sends what this channel cannot deliver. */
  deadLettersTo?: Array<ChannelLink> | undefined;
  /** What sends its undeliverable messages here: channels, and consumers that declare it. */
  deadLettersFrom?: Array<DeadLetterSource> | undefined;
}

export interface ChannelLink {
  id: string;
  href?: string | undefined;
}

export interface DeadLetterSource extends ChannelLink {
  kind: 'channel' | 'consumer';
  /** Attempts the consumer makes before it gives up, when it declares them. */
  maxAttempts?: number | undefined;
}

interface DesignChannelSource {
  repository: string;
  id: string;
  resources: Array<{ id: string; type: string; name?: string | undefined }>;
}

/** A queue's messaging system, when runtime evidence named one. */
const queueAttributes = z.object({ system: z.string().optional().catch(undefined) });

// Kafka and SQS can each have a destination called `orders`.
function queueKey(ref: { namespace?: string | undefined; id: string }): string {
  return ref.namespace ? `${ref.namespace}:${ref.id}` : ref.id;
}

/**
 * Queues observed on the graph plus channels drawn in designs, for the
 * channels browse page.
 */
export function buildChannels(
  graph: ResourceGraph,
  designs: Array<DesignChannelSource>,
  base: string,
): Array<ChannelRow> {
  const byId = new Map<string, ChannelRow>();

  for (const resource of graph.resources) {
    if (resource.ref.kind !== 'queue') {
      continue;
    }

    const key = queueKey(resource.ref);

    const bindings = graph.relationships
      .filter(
        (edge) =>
          edge.type !== 'deadLettersTo' &&
          ((edge.to.kind === 'queue' && queueKey(edge.to) === key) ||
            (edge.from.kind === 'queue' && queueKey(edge.from) === key)),
      )
      .map((edge) => {
        const other = edge.from.kind === 'queue' ? edge.to : edge.from;

        return other.id;
      });

    byId.set(key, {
      id: key,
      href: catalogHref(resource.ref),
      system: queueAttributes.parse(resource.attributes ?? {}).system,
      bindings: [...new Set(bindings)].sort(),
      source: 'observed',
    });
  }

  for (const design of designs) {
    for (const resource of design.resources) {
      if (resource.type !== 'channel') {
        continue;
      }

      // A design names a channel without its system: it joins the one
      // observed queue of that name, and stays its own row when several share it.
      const named = [...byId.values()].filter(
        (row) => row.source === 'observed' && row.id.split(':').at(-1) === resource.id,
      );

      const existing = byId.get(resource.id) ?? (named.length === 1 ? named[0] : undefined);

      if (existing) {
        existing.designHref = `${base}designs/${design.repository}/${design.id}/`;
        continue;
      }

      byId.set(resource.id, {
        id: resource.id,
        href: `${base}channels/${pagePath(channelPath(resource.id))}`,
        bindings: [],
        source: 'design',
        designHref: `${base}designs/${design.repository}/${design.id}/`,
      });
    }
  }

  linkDeadLetters(graph, byId);

  return [...byId.values()].sort((a, b) => a.id.localeCompare(b.id));
}

/** The one channel whose name without its system is `name`; none when several systems share it. */
function onlyNamed<T extends ChannelLink>(rows: Array<T>, name: string): T | undefined {
  const named = rows.filter((row) => row.id.split(':').at(-1) === name);

  return named.length === 1 ? named[0] : undefined;
}

/** A list with `entry` added, unless one of the same id is already there. */
const withEntry = <T extends ChannelLink>(list: Array<T> | undefined, entry: T): Array<T> =>
  list !== undefined && list.some((each) => each.id === entry.id) ? list : [...(list ?? []), entry];

/**
 * Joins each channel to where its dead letters go and where its own come from:
 * the broker's `deadLettersTo` edges, and the dead-letter queues consumers
 * declare in `autocatalog.consumes.json`, which name a queue without its system.
 */
function linkDeadLetters(graph: ResourceGraph, byId: Map<string, ChannelRow>): void {
  for (const edge of graph.relationships) {
    // RabbitMQ dead-letters to an exchange; other brokers to a queue.
    if (edge.type === 'deadLettersTo') {
      linkBrokerDeadLetters(byId, queueKey(edge.from), queueKey(edge.to));
      continue;
    }

    const declared = edge.type === 'consumes' ? deadLetterOf(edge) : undefined;

    if (declared) {
      linkDeclaredDeadLetters(byId, edge.to.id, declared);
    }
  }
}

function linkBrokerDeadLetters(byId: Map<string, ChannelRow>, from: string, to: string): void {
  const source = byId.get(from);
  const target = byId.get(to);

  if (source) {
    source.deadLettersTo = withEntry(source.deadLettersTo, { id: to, href: target?.href });
  }

  if (target) {
    target.deadLettersFrom = withEntry(target.deadLettersFrom, {
      id: from,
      href: source?.href,
      kind: 'channel',
    });
  }
}

function linkDeclaredDeadLetters(
  byId: Map<string, ChannelRow>,
  consumer: string,
  declared: { queue: string; maxAttempts?: number | undefined },
): void {
  const target = byId.get(declared.queue) ?? onlyNamed([...byId.values()], declared.queue);

  if (target) {
    target.deadLettersFrom = withEntry(target.deadLettersFrom, {
      id: consumer,
      kind: 'consumer',
      maxAttempts: declared.maxAttempts,
    });
  }
}

/**
 * A channel's page path. An EventBridge rule or Service Bus subscription is
 * named `parent/child`, so each segment is encoded and the slash kept. A name
 * with an empty, `.` or `..` segment, or a backslash, has no page: it would
 * be written outside `channels/`.
 */
export function channelPath(id: string): string | undefined {
  const segments = id.split('/');

  if (id.includes('\\') || segments.some((segment) => ['', '.', '..'].includes(segment))) {
    return undefined;
  }

  return segments.map(encodeURIComponent).join('/');
}

/** A channel page's path below `channels/`, or the list itself when it has none. */
const pagePath = (segment: string | undefined) => (segment ? `${segment}/` : '');

/** What the runtime snapshots saw land in one dead-letter channel. */
export interface ObservedDeadLetters {
  count: number;
  /** Why, most common first. */
  reasons: Array<{ reason: string; count: number }>;
  /** When the newest snapshot that counted them was taken. */
  generatedAt: string;
}

/** The names a snapshot may give a channel: its id, and its name without the system when no other system shares it. */
function namesOf(channelId: string, channels: Array<ChannelLink>): Set<string> {
  const short = channelId.split(':').at(-1) ?? channelId;

  return new Set(onlyNamed(channels, short)?.id === channelId ? [channelId, short] : [channelId]);
}

/**
 * The deliveries snapshots report as dead-lettered into this channel, from
 * every event's consumer outcomes. A reason names its queue without the
 * system, as a consumer declares it, so it counts only when no other system
 * has a channel of that name.
 */
export function observedDeadLetters(
  observations: Array<
    Pick<NonNullable<EventFrontmatter['observed']>, 'snapshot' | 'consumerOutcomes'> | undefined
  >,
  channelId: string,
  channels: Array<ChannelLink>,
): ObservedDeadLetters | undefined {
  const named = namesOf(channelId, channels);

  const reasons = new Map<string, number>();
  let generatedAt = '';

  for (const observed of observations) {
    const landed = (observed?.consumerOutcomes ?? [])
      .flatMap((outcome) => outcome.deadLetterReasons ?? [])
      .filter((reason) => reason.queue !== undefined && named.has(reason.queue));

    for (const reason of landed) {
      reasons.set(reason.reason, (reasons.get(reason.reason) ?? 0) + reason.count);
    }

    if (observed && landed.length > 0 && observed.snapshot.generatedAt > generatedAt) {
      generatedAt = observed.snapshot.generatedAt;
    }
  }

  if (reasons.size === 0) {
    return undefined;
  }

  const sorted = [...reasons].map(([reason, count]) => ({ reason, count }));

  return {
    count: sorted.reduce((sum, each) => sum + each.count, 0),
    reasons: sorted.sort((a, b) => b.count - a.count),
    generatedAt,
  };
}

export function channelById(channels: Array<ChannelRow>, id: string): ChannelRow | undefined {
  return channels.find((channel) => channel.id === id);
}
