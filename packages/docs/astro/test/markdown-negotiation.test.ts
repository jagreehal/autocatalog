import { describe, expect, it } from 'vitest';
import { markdownTwinOf, prefersMarkdown } from '../src/markdown-negotiation';

describe('prefersMarkdown', () => {
  it('serves Markdown only to a client that names it', () => {
    expect(prefersMarkdown('text/markdown')).toBe(true);
    expect(prefersMarkdown('text/markdown, text/html')).toBe(true);
    expect(prefersMarkdown('text/html;q=0.9, text/markdown')).toBe(true);
    expect(prefersMarkdown('text/markdown;q=0.5, text/html')).toBe(false);
    expect(prefersMarkdown('text/html,application/xhtml+xml,*/*;q=0.8')).toBe(false);
    expect(prefersMarkdown('*/*')).toBe(false);
    expect(prefersMarkdown('text/markdown;q=0')).toBe(false);
    expect(prefersMarkdown(null)).toBe(false);
  });

  it('ranks HTML by the most specific range that matches it', () => {
    // text/html at 0.1 outranks the */* above it.
    expect(prefersMarkdown('text/markdown;q=0.5, text/html;q=0.1, */*')).toBe(true);
    expect(prefersMarkdown('text/markdown;q=0.5, text/*;q=0.8')).toBe(false);
    expect(prefersMarkdown('TEXT/MARKDOWN; Q=0.9, */*;q=0.5')).toBe(true);
  });
});

describe('markdownTwinOf', () => {
  it("names a page's twin under the site's base", () => {
    expect(markdownTwinOf('/orders/runbook/', '/')).toBe('/orders/runbook.md');
    expect(markdownTwinOf('/docs/events/OrderPlaced', '/docs')).toBe('/docs/events/OrderPlaced.md');
  });

  it('reads a dotted name as a page, as an event id is, with or without its slash', () => {
    expect(markdownTwinOf('/events/orders/payments/payment.completed/', '/')).toBe(
      '/events/orders/payments/payment.completed.md',
    );
    expect(markdownTwinOf('/events/orders/payments/payment.completed', '/')).toBe(
      '/events/orders/payments/payment.completed.md',
    );
  });

  it('leaves the home page, Markdown files and other bases alone', () => {
    expect(markdownTwinOf('/', '/')).toBeUndefined();
    expect(markdownTwinOf('/docs/', '/docs/')).toBeUndefined();
    expect(markdownTwinOf('/orders/runbook.md', '/')).toBeUndefined();
    expect(markdownTwinOf('/other/page/', '/docs/')).toBeUndefined();
  });
});
