// What a reader who followed a dead link most likely wanted. It runs in the
// browser on the 404 page, which a static site builds once for every address.

export interface NotFoundPage {
  title: string;
  href: string;
}

export interface NotFoundHelp {
  /** The nearest page above the missing address, such as an event whose old version was removed. */
  closest?: NotFoundPage | undefined;
  /** Pages whose names share words with the missing address, closest first. */
  matches: Array<NotFoundPage>;
}

/** How many pages named like the address the 404 page lists. */
const SHOWN = 5;

// A version segment names nothing a reader looks for: `v2`, `1.4.0`.
const VERSION = /^v?\d+(?:\.\d+)*$/i;

const withSlash = (href: string) => href.replace(/\/?$/, '/');

const wordsOf = (text: string) =>
  text
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((word) => word.length > 1);

function decoded(pathname: string): string {
  try {
    return decodeURIComponent(pathname);
  } catch {
    return pathname;
  }
}

/**
 * The page a missing address sat under and the pages named like it. A word
 * from the address's last segment counts double: `/events/order-placed/v3/`
 * is about `order placed` more than about events.
 */
export function notFoundHelp(
  pathname: string,
  pages: ReadonlyArray<NotFoundPage>,
  base: string,
): NotFoundHelp {
  const root = withSlash(base).toLowerCase();
  const path = withSlash(decoded(pathname)).toLowerCase();

  // The longest address the missing one starts with.
  const closest = pages.reduce<NotFoundPage | undefined>((best, page) => {
    const href = withSlash(page.href).toLowerCase();
    const under = href !== root && href !== path && path.startsWith(href);

    return under && href.length > (best?.href.length ?? 0) ? page : best;
  }, undefined);

  const segments = (path.startsWith(root) ? path.slice(root.length) : path)
    .split('/')
    .filter((segment) => segment !== '' && !VERSION.test(segment));

  const last = new Set(wordsOf(segments.at(-1) ?? ''));
  const rest = new Set(wordsOf(segments.slice(0, -1).join(' ')).filter((word) => !last.has(word)));

  const scored = pages.flatMap((page) => {
    const named = new Set(wordsOf(`${page.title} ${page.href}`));

    const score =
      [...last].filter((word) => named.has(word)).length * 2 +
      [...rest].filter((word) => named.has(word)).length;

    return page === closest || score === 0 ? [] : [{ page, score }];
  });

  scored.sort((a, b) => b.score - a.score || a.page.title.length - b.page.title.length);

  const matches = scored.slice(0, SHOWN).map(({ page }) => page);

  return closest === undefined ? { matches } : { closest, matches };
}
