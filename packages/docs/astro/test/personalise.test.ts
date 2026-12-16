import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';
import { z } from 'zod';

vi.setConfig({ testTimeout: 30_000 });

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

/** A site's own tags: `<x-name>` for the reader's name, `<x-staff>` for staff only. */
const personalise = (text: string, reader: { name: string; staff: boolean } | undefined) =>
  text
    .replaceAll(/<x-name>(.*?)<\/x-name>/g, (_, fallback: string) => reader?.name ?? fallback)
    .replaceAll(/<x-staff>([\s\S]*?)<\/x-staff>/g, (_, inner: string) =>
      reader?.staff === true ? inner : '',
    );

const sam = { name: 'Sam', staff: false };
const alex = { name: 'Alex', staff: true };

const viewAs = (reader: typeof sam | undefined) => ({
  canRead: () => true,
  personalise: (text: string) => personalise(text, reader),
});

async function helpCentre(root: string) {
  await fs.mkdir(path.join(root, 'help/docs'), { recursive: true });
  await fs.writeFile(
    path.join(root, 'help/docs/claims.md'),
    [
      '---',
      'title: Filing a claim',
      'owner: support',
      '---',
      '',
      'Hello <x-name>there</x-name>, claims take five days.',
      '',
      '<x-staff>Approve claims from the finance queue.</x-staff>',
      '',
    ].join('\n'),
  );

  vi.stubEnv('AUTOCATALOG_DOCS_ROOT', root);
  vi.stubEnv('AUTOCATALOG_SITE_ACCESS', JSON.stringify({ module: 'site/access.ts' }));
  vi.stubEnv('AUTOCATALOG_DOCS_OPEN', JSON.stringify(['help/claims']));
}

const toolRequest = (tool: string, args: Record<string, string>) =>
  new Request('https://docs.example.com/mcp', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      accept: 'application/json, text/event-stream',
      'mcp-protocol-version': '2025-06-18',
    },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: { name: tool, arguments: args },
    }),
  });

async function withSite(run: (root: string) => Promise<void>) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'autocatalog-personalise-'));

  try {
    await helpCentre(root);
    await run(root);
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
}

it('gives each reader their own copy of a document in the catalog every copy reads', () =>
  withSite(async () => {
    const { docsCatalog } = await import('../src/site-catalog');
    const { readerView } = await import('../src/reader-view');

    const body = async (reader: typeof sam | undefined) =>
      (await readerView.run(viewAs(reader), () => docsCatalog())).docs[0]?.body ?? '';

    expect(await body(sam)).toContain('Hello Sam, claims take five days.');
    expect(await body(sam)).not.toContain('finance queue');
    expect(await body(alex)).toContain('Hello Alex');
    expect(await body(alex)).toContain('Approve claims from the finance queue.');
    expect(await body(undefined)).toContain('Hello there');
    expect(await body(undefined)).not.toContain('<x-');
  }));

it('answers MCP with the reader’s own text, never another reader’s, when requests interleave', () =>
  withSite(async () => {
    const { serveMcp } = await import('../src/pages/mcp');
    const { readerView } = await import('../src/reader-view');

    const read = (reader: typeof sam) =>
      readerView.run(viewAs(reader), async () =>
        JSON.stringify(
          await (await serveMcp(toolRequest('read_page', { url: '/help/claims/' }))).json(),
        ),
      );

    const search = (reader: typeof sam) =>
      readerView.run(viewAs(reader), async () =>
        JSON.stringify(
          await (await serveMcp(toolRequest('search_docs', { query: 'claims' }))).json(),
        ),
      );

    const [samReads, alexReads, samSearches] = await Promise.all([
      read(sam),
      read(alex),
      search(sam),
    ]);

    expect(samReads).toContain('Hello Sam');
    expect(samReads).not.toContain('finance queue');
    expect(samReads).not.toContain('<x-staff>');
    expect(alexReads).toContain('Approve claims from the finance queue.');
    expect(samSearches).not.toContain('finance queue');
  }));

it('serves the Markdown twin as the reader’s own, even when the route was given the document', () =>
  withSite(async () => {
    const { serveDocTwin } = await import('../src/doc-twin');
    const { fullCatalog } = await import('../src/site-catalog');
    const { readerView } = await import('../src/reader-view');

    const raw = (await fullCatalog()).docs[0];

    const twin = (reader: typeof sam) =>
      readerView.run(viewAs(reader), async () => {
        const response = await serveDocTwin({
          props: { doc: raw },
          params: { slug: 'help/claims' },
          site: new URL('https://docs.example.com'),
          locals: { canRead: () => true },
        });

        return response.text();
      });

    expect(await twin(sam)).toContain('Hello Sam');
    expect(await twin(sam)).not.toContain('finance queue');
    expect(await twin(alex)).toContain('finance queue');
  }));

it('personalises a document’s HTML page and passes anything else through', async () => {
  const { personalisedPage } = await import('../src/reader-view');

  const page = new Response('<p>Hi <x-name>there</x-name></p><x-staff><p>Queue</p></x-staff>', {
    status: 200,
    headers: { 'content-type': 'text/html; charset=utf-8', 'content-length': '64' },
  });

  const own = await personalisedPage(page, viewAs(sam));

  expect(await own.text()).toBe('<p>Hi Sam</p>');
  expect(own.headers.get('content-length')).toBeNull();
  expect(own.headers.get('content-type')).toContain('text/html');

  const json = new Response('{"name":"<x-name>there</x-name>"}', {
    headers: { 'content-type': 'application/json' },
  });

  expect(await (await personalisedPage(json, viewAs(sam))).text()).toContain('<x-name>');

  const untouched = new Response('<p><x-name>there</x-name></p>', {
    headers: { 'content-type': 'text/html' },
  });

  expect(await personalisedPage(untouched, { canRead: () => true })).toBe(untouched);
});

it('personalises the page title, summary, head and sidebar before Starlight escapes them', async () => {
  const { createElement } = await import('react');
  const { renderToStaticMarkup } = await import('react-dom/server');
  const { personalisedRoute } = await import('../src/personalised-route');
  const { PageTitleChrome } = await import('../src/ui/overrides/PageTitleChrome');

  const staffTitle = 'Filing a claim<x-staff> (staff)</x-staff>';

  const entry = {
    id: 'help/claims',
    data: {
      title: staffTitle,
      summary: '<x-staff>Approve from the finance queue. </x-staff>Claims take five days.',
    },
  };

  const route = personalisedRoute(
    {
      entry,
      head: [
        { tag: 'title', content: staffTitle },
        { tag: 'meta', attrs: { property: 'og:title', content: staffTitle } },
      ],
      sidebar: [
        {
          type: 'group',
          label: 'Help<x-staff> and queues</x-staff>',
          collapsed: false,
          badge: undefined,
          entries: [
            {
              type: 'link',
              label: staffTitle,
              href: '/help/claims/',
              isCurrent: true,
              badge: undefined,
              attrs: {},
            },
          ],
        },
      ],
      pagination: {
        prev: undefined,
        next: {
          type: 'link',
          label: staffTitle,
          href: '/help/claims/',
          isCurrent: false,
          badge: undefined,
          attrs: {},
        },
      },
    },
    (text) => personalise(text, sam),
  );

  // Rendered as text, as Starlight and the header do: escaped, past personalising.
  const header = renderToStaticMarkup(
    createElement(PageTitleChrome, {
      title: route.entry.data.title,
      summary: route.entry.data.summary,
      pills: [],
      actions: [],
      children: createElement('h1', null, route.entry.data.title),
    }),
  );

  const shown = JSON.stringify(route) + header;

  expect(header).toContain('Filing a claim');
  expect(header).toContain('Claims take five days.');
  expect(shown).not.toContain('staff');
  expect(shown).not.toContain('finance queue');
  expect(shown).not.toContain('queues');
  // The collection's entry, shared by every reader, is left as it was.
  expect(entry.data.title).toBe(staffTitle);
});

/** "On this page" as Starlight renders it, wide and narrow, for these entries. */
function starlightPage(
  main: string,
  entries: Array<[string, string, Array<[string, string]>?]>,
): string {
  const list = (items: typeof entries): string =>
    `<ul data-astro-cid-x>${items
      .map(
        ([slug, text, children = []]) =>
          `<li data-astro-cid-x><a href="#${slug}" data-astro-cid-x><span data-astro-cid-x>${text}</span></a>${
            children.length > 0 ? list(children.map(([s, t]) => [s, t])) : ''
          }</li>`,
      )
      .join('')}</ul>`;

  return [
    '<mobile-starlight-toc data-min-h="2" data-max-h="3"><nav><details><div class="dropdown">',
    list(entries),
    '</div></details></nav></mobile-starlight-toc>',
    '<h1 id="_top">Claims</h1>',
    main,
    '<starlight-toc data-min-h="2" data-max-h="3"><nav><h2 id="starlight__on-this-page">On this page</h2>',
    list(entries),
    '</nav></starlight-toc>',
  ].join('\n');
}

const pageResponse = (html: string) =>
  new Response(html, { headers: { 'content-type': 'text/html; charset=utf-8' } });

/** Removes the Staff notes heading and paragraph by their lines, as a site might. */
const staffOnly = (text: string) =>
  text.replaceAll(/^<h2 id="staff-notes">.*\n<p>Staff only\.<\/p>$/gm, '');

it('cuts "On this page" to the headings a line-anchored callback left on the page', async () => {
  const { personalisedPage } = await import('../src/reader-view');

  const html = starlightPage(
    [
      '<h2 id="filing">Filing</h2>',
      '<p>Everyone.</p>',
      '<h2 id="staff-notes">Staff notes</h2>',
      '<p>Staff only.</p>',
    ].join('\n'),
    [
      ['_top', 'Overview'],
      ['filing', 'Filing'],
      ['staff-notes', 'Staff notes'],
    ],
  );

  const page = await (
    await personalisedPage(pageResponse(html), { canRead: () => true, personalise: staffOnly })
  ).text();

  expect(page).not.toContain('Staff notes');
  expect(page).not.toContain('#staff-notes');
  expect(page.match(/href="#filing"/g)).toHaveLength(2);
  expect(page.match(/href="#_top"/g)).toHaveLength(2);
});

it('keeps the duplicate heading still on the page and cuts the one taken out, subheadings with it', async () => {
  const { personalisedPage } = await import('../src/reader-view');

  const html = starlightPage(
    [
      '<h2 id="details">Details</h2>',
      '<x-staff><h2 id="details-1">Details</h2><h3 id="queue">Queue &amp; more</h3></x-staff>',
      '<h2 id="paid">Getting paid &amp; more</h2>',
    ].join('\n'),
    [
      ['_top', 'Overview'],
      ['details', 'Details'],
      ['details-1', 'Details', [['queue', 'Queue &amp; more']]],
      ['paid', 'Getting paid &amp; more'],
    ],
  );

  const page = await (await personalisedPage(pageResponse(html), viewAs(sam))).text();

  expect(page).not.toContain('details-1');
  expect(page).not.toContain('Queue');
  expect(page.match(/href="#details"/g)).toHaveLength(2);
  expect(page.match(/href="#paid"/g)).toHaveLength(2);

  // A reader who sees everything gets every entry.
  const all = await (await personalisedPage(pageResponse(html), viewAs(alex))).text();

  expect(all.match(/href="#details-1"/g)).toHaveLength(2);
  expect(all.match(/href="#queue"/g)).toHaveLength(2);
});

it('personalises a document’s frontmatter text too, not only its body', () =>
  withSite(async (root) => {
    await fs.writeFile(
      path.join(root, 'help/docs/claims.md'),
      [
        '---',
        'title: Filing a claim',
        'owner: support',
        'summary: "<x-staff>Staff only summary.</x-staff>Public summary."',
        '---',
        '',
        'Claims take five days.',
        '',
      ].join('\n'),
    );

    const { serveDocTwin } = await import('../src/doc-twin');
    const { fullCatalog } = await import('../src/site-catalog');
    const { readerView } = await import('../src/reader-view');

    const raw = (await fullCatalog()).docs[0];

    const twin = (reader: typeof sam) =>
      readerView.run(viewAs(reader), async () => {
        const response = await serveDocTwin({
          props: { doc: raw },
          params: { slug: 'help/claims' },
          site: new URL('https://docs.example.com'),
          locals: { canRead: () => true },
        });

        return response.text();
      });

    expect(await twin(sam)).toContain('Public summary.');
    expect(await twin(sam)).not.toContain('Staff only summary.');
    expect(await twin(alex)).toContain('Staff only summary.');
  }));

it('personalises what a refused reader is told of a document, as its page would be', async () => {
  const { readerView, teaser } = await import('../src/reader-view');

  const doc = {
    id: 'help/claims',
    repo: 'help',
    file: 'claims.md',
    data: {
      title: 'Filing a claim<x-staff> (staff)</x-staff>',
      summary: '<x-staff>Approve from the finance queue. </x-staff>Claims take five days.',
    },
    body: '',
  };

  const told = (reader: typeof sam) => readerView.run(viewAs(reader), () => teaser(doc));

  expect(told(sam)).toEqual({ title: 'Filing a claim', description: 'Claims take five days.' });
  expect(told(alex).description).toContain('finance queue');
  // A summary taken out entirely is no description at all.
  expect(
    readerView.run(viewAs(sam), () =>
      teaser({ ...doc, data: { title: 'T', summary: '<x-staff>x</x-staff>' } }),
    ),
  ).toEqual({ title: 'T', description: undefined });
});

it('cuts a TOC entry whose heading was removed even when page chrome reuses that id', async () => {
  const { personalisedPage } = await import('../src/reader-view');

  // `## About` is gone from the article; a footer card keeps the id.
  const html = [
    starlightPage('<h2 id="filing">Filing</h2><p>Everyone.</p>', [
      ['_top', 'Overview'],
      ['filing', 'Filing'],
      ['about', 'About'],
    ]),
    '<div class="mt-4"><div id="about"><h2>About</h2></div></div>',
  ].join('\n');

  const page = await (
    await personalisedPage(pageResponse(html), { canRead: () => true, personalise: (text) => text })
  ).text();

  expect(page).not.toContain('href="#about"');
  expect(page.match(/href="#filing"/g)).toHaveLength(2);
});

it('does not leave staff-only heading text in "On this page" when the heading itself stays', async () => {
  const { personalisedPage } = await import('../src/reader-view');

  // Starlight labels the entry from the heading's text, tags dropped and words kept.
  const html = starlightPage(
    '<h2 id="notes">Notes <x-staff>for staff</x-staff></h2><p>Everyone.</p>',
    [
      ['_top', 'Overview'],
      ['notes', 'Notes for staff'],
    ],
  );

  const page = await (await personalisedPage(pageResponse(html), viewAs(sam))).text();

  expect(page).toContain('id="notes"');
  expect(page).toContain('Notes');
  expect(page).not.toContain('for staff');
});

it('lists kind-index rows under each document’s personalised title, not the raw manifest', () =>
  withSite(async (root) => {
    await fs.mkdir(path.join(root, 'help/docs/adr'), { recursive: true });
    await fs.writeFile(
      path.join(root, 'help/docs/adr/0001-claims.md'),
      [
        '---',
        'title: "Claims<x-staff> (staff)</x-staff>"',
        'owner: support',
        'status: accepted',
        'date: 2026-03-14',
        '---',
        '',
        'Claims take five days.',
        '',
      ].join('\n'),
    );
    vi.stubEnv('AUTOCATALOG_DOCS_OPEN', JSON.stringify(['help/adr/0001-claims']));

    const { docsCatalog } = await import('../src/site-catalog');
    const { kindIndexProps } = await import('../src/kinds');
    const { readerView } = await import('../src/reader-view');

    const catalog = await readerView.run(viewAs(sam), () => docsCatalog());
    const [adr] = catalog.kinds;

    expect(adr?.id).toBe('adr');
    expect(catalog.docs[0]?.data.title).toBe('Claims');

    const page = kindIndexProps(catalog, adr!);

    expect(page.rows.map((row) => row.title)).toEqual(['Claims']);
    expect(page.rows[0]?.title).not.toContain('staff');
  }));

it('lists each document in llms.txt under its personalised title, not the raw content-collection entry', () =>
  withSite(async (root) => {
    await fs.writeFile(
      path.join(root, 'help/docs/claims.md'),
      [
        '---',
        'title: "Filing a claim<x-staff> (staff)</x-staff>"',
        'owner: support',
        '---',
        '',
        'Claims take five days.',
        '',
      ].join('\n'),
    );

    const { docsCatalog } = await import('../src/site-catalog');
    const { listItems } = await import('../src/view');
    const { renderLlmsTxt } = await import('../src/llms');
    const { readerView } = await import('../src/reader-view');

    // As llms.txt.ts lists them: collection entries, titled from the reader's manifest.
    const raw = [
      {
        id: 'help/claims',
        data: { title: 'Filing a claim<x-staff> (staff)</x-staff>', owner: 'support' },
      },
    ];

    const listed = await readerView.run(viewAs(sam), async () => {
      const catalog = await docsCatalog();

      return renderLlmsTxt({
        title: 'Help',
        description: 'Docs.',
        base: 'https://docs.example.com',
        items: listItems(raw, catalog.manifest),
      });
    });

    expect(listed).toContain('[Filing a claim]');
    expect(listed).not.toContain('<x-');
    expect(listed).not.toContain('staff');
  }));

it('personalises entry.body so PageTitle can omit a summary that only repeats the opening', async () => {
  const { personalisedRoute } = await import('../src/personalised-route');
  const { plainText } = await import('autocatalog-chatbot');

  // PageTitle.astro hides a summary that repeats the body's opening.
  const body = 'Hello <x-name>there</x-name>, claims take five days.\n\nMore detail.';
  const summary = 'Hello <x-name>there</x-name>, claims take five days.';

  const route = personalisedRoute(
    {
      entry: { id: 'help/claims', data: { title: 'Claims', summary }, body },
      head: [],
      sidebar: [],
      pagination: { prev: undefined, next: undefined },
    },
    (text) => personalise(text, sam),
  );

  const opening = plainText(route.entry.data.summary ?? '').replace(/…$/, '');
  const openingBody = plainText(z.object({ body: z.string() }).parse(route.entry).body);

  expect(opening).toBe('Hello Sam, claims take five days.');
  expect(
    openingBody.startsWith(opening) && !/[\p{L}\p{N}]/u.test(openingBody.charAt(opening.length)),
  ).toBe(true);
});
