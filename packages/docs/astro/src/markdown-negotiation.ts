// Which representation a request asks for, by its Accept header (RFC 9110,
// section 12.5.1). Kept apart from the middleware so it runs without Astro.

interface Range {
  type: string;
  q: number;
}

function ranges(accept: string): Array<Range> {
  return accept.split(',').flatMap((part) => {
    const [type, ...params] = part.split(';').map((piece) => piece.trim().toLowerCase());

    if (type === undefined || type === '') {
      return [];
    }

    const q = params.find((param) => param.startsWith('q='));
    const quality = q === undefined ? 1 : Number(q.slice(2));

    return [{ type, q: Number.isFinite(quality) ? Math.min(Math.max(quality, 0), 1) : 0 }];
  });
}

/**
 * Whether a request would rather have Markdown than HTML. Markdown has to be
 * named: `*\/*` or `text/*` alone means a browser, which gets HTML. HTML takes
 * the quality of the most specific range that matches it. A tie goes to
 * Markdown, as only a client that reads it names it.
 */
export function prefersMarkdown(accept: string | null | undefined): boolean {
  if (accept === null || accept === undefined || accept === '') {
    return false;
  }

  const listed = ranges(accept);
  const markdown = listed.find((range) => range.type === 'text/markdown')?.q ?? 0;

  if (markdown === 0) {
    return false;
  }

  const html =
    ['text/html', 'text/*', '*/*']
      .map((type) => listed.find((range) => range.type === type))
      .find(Boolean)?.q ?? 0;

  return markdown >= html;
}

/**
 * The twin a page answers with in Markdown: `/orders/runbook/` is
 * `/orders/runbook.md`, and `/events/payment.completed` is
 * `/events/payment.completed.md`. None for the home page or a Markdown file.
 * Any other address that has no twin answers with its HTML.
 */
export function markdownTwinOf(pathname: string, base: string): string | undefined {
  const root = base.replace(/\/?$/, '/');
  const page = pathname.replace(/\/$/, '');

  if (!pathname.startsWith(root) || page.length < root.length || page.endsWith('.md')) {
    return undefined;
  }

  return `${page}.md`;
}
