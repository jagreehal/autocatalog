import { describe, expect, it } from 'vitest';
import { AUTOCATALOG_GRAPH_SPEC } from 'autocatalog-core';
import type {
  CatalogRelationship,
  CatalogResource,
  JsonObject,
  ResourceGraph,
  ResourceRef,
} from 'autocatalog-core';
import { buildChannels, channelPath, observedDeadLetters } from '../src/channels';

const graph = (
  resources: ResourceGraph['resources'],
  relationships: ResourceGraph['relationships'] = [],
): ResourceGraph => ({ spec: AUTOCATALOG_GRAPH_SPEC, resources, relationships });

const queue = (ref: ResourceRef<'queue'>, attributes: JsonObject = {}): CatalogResource => ({
  ref,
  title: ref.id,
  tags: [],
  provenance: { default: 'observed', fields: {} },
  needsReview: false,
  attributes,
});

const edge = (
  type: CatalogRelationship['type'],
  from: ResourceRef,
  to: ResourceRef,
): CatalogRelationship => ({ type, from, to, provenance: 'observed', needsReview: false });

describe('buildChannels', () => {
  it('lists observed queues with bindings and design-only channels', () => {
    const rows = buildChannels(
      graph(
        [queue({ kind: 'queue', id: 'payments.captured' }, { system: 'kafka' })],
        [
          edge(
            'publishes',
            { kind: 'service', id: 'PaymentService' },
            { kind: 'queue', id: 'payments.captured' },
          ),
        ],
      ),
      [
        {
          repository: 'orders',
          id: 'checkout',
          resources: [{ id: 'orders.placed', type: 'channel', name: 'orders.placed' }],
        },
      ],
      '/',
    );

    expect(rows).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: 'payments.captured',
          system: 'kafka',
          bindings: ['PaymentService'],
          source: 'observed',
        }),
        expect.objectContaining({
          id: 'orders.placed',
          source: 'design',
          designHref: '/designs/orders/checkout/',
        }),
      ]),
    );
  });
});

describe('buildChannels with namespaced queues', () => {
  it('keeps same-named destinations in different systems apart', () => {
    const rows = buildChannels(
      graph(
        [
          queue({ kind: 'queue', namespace: 'kafka', id: 'orders' }, {}),
          queue({ kind: 'queue', namespace: 'sqs', id: 'orders' }, {}),
        ],
        [
          edge(
            'publishes',
            { kind: 'service', id: 'Checkout' },
            { kind: 'queue', namespace: 'kafka', id: 'orders' },
          ),
          edge(
            'consumes',
            { kind: 'queue', namespace: 'sqs', id: 'orders' },
            { kind: 'service', id: 'Billing' },
          ),
        ],
      ),
      [],
      '/',
    );

    expect(rows.map((row) => [row.id, row.bindings])).toEqual([
      ['kafka:orders', ['Checkout']],
      ['sqs:orders', ['Billing']],
    ]);
  });
});

describe('channelPath', () => {
  it('gives no page to a name that would be written outside channels/', () => {
    for (const id of ['../../catalog', 'a/../b', 'a//b', '.', String.raw`a\b`, '/a']) {
      expect(channelPath(id)).toBeUndefined();
    }
  });

  it('keeps the slash in a rule or subscription name, so its page is reachable', () => {
    expect(channelPath('eventbridge-rule:default/refunds to ledger')).toBe(
      'eventbridge-rule%3Adefault/refunds%20to%20ledger',
    );
  });
});

/** One snapshot's observation, with one consumer's dead-lettered deliveries. */
const observed = (
  generatedAt: string,
  reasons: Array<{ reason: string; queue?: string; count: number }>,
) => ({
  snapshot: { spec: 'x', generatedAt },
  consumerOutcomes: [{ consumer: 'Shipping', count: 10, deadLetterReasons: reasons }],
});

describe('dead-letter channels', () => {
  const orders = { kind: 'queue', namespace: 'rabbitmq:shop', id: 'orders' } as const;
  const dlq = { kind: 'queue', namespace: 'rabbitmq:shop', id: 'orders.dlq' } as const;
  const event = { kind: 'event', namespace: 'shop/orders', id: 'OrderPlaced' } as const;

  const rows = buildChannels(
    graph(
      [queue(orders), queue(dlq)],
      [
        edge('deadLettersTo', orders, dlq),
        edge('consumes', { kind: 'service', id: 'Billing' }, orders),
        {
          ...edge('consumes', event, { kind: 'service', id: 'Shipping' }),
          attributes: { deadLetter: { queue: 'orders.dlq', maxAttempts: 3 } },
        },
      ],
    ),
    [],
    '/',
  );

  const row = (id: string) => rows.find((each) => each.id === id);

  it('links a channel to where its dead letters go, and back', () => {
    expect(row('rabbitmq:shop:orders')).toMatchObject({
      bindings: ['Billing'],
      deadLettersTo: [
        { id: 'rabbitmq:shop:orders.dlq', href: row('rabbitmq:shop:orders.dlq')?.href },
      ],
    });

    expect(row('rabbitmq:shop:orders.dlq')?.bindings).toEqual([]);
    expect(row('rabbitmq:shop:orders.dlq')?.deadLettersFrom).toEqual([
      { id: 'rabbitmq:shop:orders', href: row('rabbitmq:shop:orders')?.href, kind: 'channel' },
      { id: 'Shipping', kind: 'consumer', maxAttempts: 3 },
    ]);
  });

  it('counts what snapshots saw land in a channel, by reason', () => {
    expect(
      observedDeadLetters(
        [
          observed('2026-12-01T00:00:00Z', [
            { reason: 'timeout', queue: 'orders.dlq', count: 2 },
            { reason: 'other queue', queue: 'refunds.dlq', count: 9 },
          ]),
          observed('2026-12-03T00:00:00Z', [
            { reason: 'bad payload', queue: 'rabbitmq:shop:orders.dlq', count: 5 },
            { reason: 'timeout', queue: 'orders.dlq', count: 1 },
          ]),
          undefined,
        ],
        'rabbitmq:shop:orders.dlq',
        rows,
      ),
    ).toEqual({
      count: 8,
      reasons: [
        { reason: 'bad payload', count: 5 },
        { reason: 'timeout', count: 3 },
      ],
      generatedAt: '2026-12-03T00:00:00Z',
    });

    expect(observedDeadLetters([], 'orders.dlq', rows)).toBeUndefined();
  });

  it('keeps the dead-letter exchange RabbitMQ names as a destination', () => {
    const exchange = { kind: 'exchange', namespace: 'rabbitmq:shop', id: 'dead-letters' } as const;

    const [only] = buildChannels(
      graph([queue(orders)], [edge('deadLettersTo', orders, exchange)]),
      [],
      '/',
    );

    expect(only?.deadLettersTo).toEqual([{ id: 'rabbitmq:shop:dead-letters', href: undefined }]);
  });

  it('leaves a queue named without its system unattributed when two systems have it', () => {
    const sqs = { kind: 'queue', namespace: 'sqs:shop', id: 'orders.dlq' } as const;

    const both = buildChannels(
      graph(
        [queue(dlq), queue(sqs)],
        [
          {
            ...edge('consumes', event, { kind: 'service', id: 'Shipping' }),
            attributes: { deadLetter: { queue: 'orders.dlq' } },
          },
        ],
      ),
      [],
      '/',
    );

    expect(both.map((each) => each.deadLettersFrom)).toEqual([undefined, undefined]);
    expect(
      observedDeadLetters(
        [observed('2026-12-01T00:00:00Z', [{ reason: 'timeout', queue: 'orders.dlq', count: 2 }])],
        'rabbitmq:shop:orders.dlq',
        both,
      ),
    ).toBeUndefined();
  });
});
