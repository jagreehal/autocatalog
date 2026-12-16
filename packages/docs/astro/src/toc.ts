/** A table-of-contents entry as Starlight's route data has it. */
export interface TocEntry {
  depth: number;
  slug: string;
  text: string;
  children: Array<TocEntry>;
}

/**
 * The contents without a page's own first heading when it says what
 * Starlight's first entry already does: a page that opens with
 * `## Overview` lists "Overview" once. Starlight's entry stays, since it is the
 * one that goes back to the top.
 */
export function withoutRepeatedOverview<Entry extends TocEntry>(items: Array<Entry>): Array<Entry> {
  const [top, first, ...rest] = items;

  if (top?.slug !== '_top' || !first) {
    return items;
  }

  if (first.text.trim().toLowerCase() !== top.text.trim().toLowerCase()) {
    return items;
  }

  // Its subheadings keep their place, one level up.
  // SAFETY: an entry's children are entries of the same contents, so of the same type.
  return [top, ...(first.children as Array<Entry>), ...rest];
}

/** Starlight's "On this page", on wide screens and narrow ones. */
const CONTENTS = /<(starlight-toc|mobile-starlight-toc)\b[\s\S]*?<\/\1>/g;

const LI = /<li\b[^>]*>|<\/li>/g;

/** An attribute value as written, read back as text. */
const unescape = (value: string) =>
  value
    .replaceAll(/&#x([\da-f]+);/gi, (_, hex: string) =>
      String.fromCodePoint(Number.parseInt(hex, 16)),
    )
    .replaceAll(/&#(\d+);/g, (_, decimal: string) => String.fromCodePoint(Number(decimal)))
    .replaceAll('&quot;', '"')
    .replaceAll('&amp;', '&');

/** The entries of one contents list that link to no element of the page, as ranges to cut. */
function deadEntries(list: string, ids: ReadonlySet<string>): Array<[number, number]> {
  const open: Array<number> = [];
  const dead: Array<[number, number]> = [];

  for (const tag of list.matchAll(LI)) {
    if (!tag[0].startsWith('</')) {
      open.push(tag.index);
      continue;
    }

    const start = open.pop() ?? 0;
    const end = tag.index + tag[0].length;
    // An entry's own link comes before any list of its subheadings.
    const target = /<a\b[^>]*?\shref="#([^"]*)"/.exec(list.slice(start, end))?.[1];

    if (target !== undefined && !ids.has(unescape(target))) {
      dead.push([start, end]);
    }
  }

  // An entry inside one already cut goes with it.
  return dead.filter(([start, end]) => !dead.some(([s, e]) => s < start && end <= e));
}

/** An entry's link and its label: `<a href="#id"><span>label</span>`. */
const ENTRY = /<a\b[^>]*?\shref="#[^"]*"[^>]*>\s*<span\b[^>]*>[\s\S]*?<\/span>/g;

/**
 * The page with "On this page" matching its headings. Starlight builds the
 * contents from the document's source, and personalisation can take a heading,
 * or words in one, out of the page. An entry whose heading is gone goes, with
 * its subheadings, and the rest read as their headings do.
 */
export function contentsMatchingPage(html: string): string {
  // Headings only: page chrome, such as a card in the footer, can reuse a removed heading's id.
  const headings = new Map(
    [...html.matchAll(/<h([1-6])\b[^>]*?\sid="([^"]*)"[^>]*>([\s\S]*?)<\/h\1>/gi)].map(
      ([, , id, inner]) => [unescape(id ?? ''), (inner ?? '').replaceAll(/<[^>]*>/g, '').trim()],
    ),
  );

  const ids = new Set(headings.keys());

  // Each entry is labelled as its heading now reads, since personalisation may
  // have taken words out of it. "Overview" names the page, not its title.
  const relabelled = (list: string) =>
    list.replaceAll(ENTRY, (entry) => {
      const id = unescape(/\shref="#([^"]*)"/.exec(entry)?.[1] ?? '');
      const label = headings.get(id);

      return id === '_top' || label === undefined
        ? entry
        : entry.replace(
            /(<span\b[^>]*>)[\s\S]*?(<\/span>)$/,
            (_, open: string, close: string) => `${open}${label}${close}`,
          );
    });

  return html.replaceAll(CONTENTS, (list) =>
    relabelled(
      deadEntries(list, ids).reduceRight(
        (kept, [start, end]) => kept.slice(0, start) + kept.slice(end),
        list,
      ),
    ),
  );
}
