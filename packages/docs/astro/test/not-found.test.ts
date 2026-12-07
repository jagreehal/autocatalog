import { describe, expect, it } from 'vitest';
import { notFoundHelp } from '../src/not-found';

const pages = [
  { title: 'OrderPlaced', href: '/events/orders/order-placed/' },
  { title: 'OrderCancelled', href: '/events/orders/order-cancelled/' },
  { title: 'Order placed runbook', href: '/orders/runbook/' },
  { title: 'Payments', href: '/services/payments/' },
  { title: 'Home', href: '/' },
];

describe('notFoundHelp', () => {
  it('points a removed version to the page it sat under', () => {
    const help = notFoundHelp('/events/orders/order-placed/v3/', pages, '/');

    expect(help.closest?.href).toBe('/events/orders/order-placed/');
    expect(help.matches.map((page) => page.href)).not.toContain('/events/orders/order-placed/');
  });

  it('suggests pages named like the last segment first', () => {
    const help = notFoundHelp('/orders/order-placed-old/', pages, '/');

    expect(help.closest).toBeUndefined();
    expect(help.matches.map((page) => page.href).slice(0, 2)).toEqual([
      '/events/orders/order-placed/',
      '/orders/runbook/',
    ]);
    expect(help.matches.map((page) => page.href)).not.toContain('/services/payments/');
  });

  it('reads the address under a base, encoded, and never offers the home page', () => {
    const based = pages.map((page) => ({ ...page, href: `/docs${page.href}` }));
    const help = notFoundHelp('/docs/services/payments/2.0.0', based, '/docs');

    expect(help.closest?.href).toBe('/docs/services/payments/');
    expect(notFoundHelp('/nothing-like-it/', pages, '/')).toEqual({ matches: [] });
    expect(notFoundHelp('/%E0%A4%A/', pages, '/').matches).toEqual([]);
  });
});
