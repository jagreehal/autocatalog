// What Starlight renders as text, such as the title, the summary and the
// sidebar's labels, is escaped on the page, so `personalise` cannot find its
// tags there. These parts of the route are personalised before the page renders.
import type { StarlightRouteData } from '@astrojs/starlight/route-data';
import { z } from 'zod';

type SidebarEntry = StarlightRouteData['sidebar'][number];

type Personalise = (text: string) => string;

/** A page's entry, as far as the text it shows: its title and summary, and the body it compares the summary with. */
const shownEntry = z.looseObject({
  body: z.string().optional(),
  data: z.looseObject({
    title: z.string(),
    description: z.string().optional(),
    summary: z.string().optional(),
  }),
});

/** The parts of a route that show the reader text, personalised. */
export interface PersonalisedRoute extends Pick<
  StarlightRouteData,
  'head' | 'sidebar' | 'pagination'
> {
  entry: z.infer<typeof shownEntry>;
}

/** The route's page title, summary, head, sidebar and pagination, as this reader should read them. */
export function personalisedRoute(
  route: Pick<StarlightRouteData, 'head' | 'sidebar' | 'pagination'> & { entry: unknown },
  personalise: Personalise,
): PersonalisedRoute {
  const entry = shownEntry.parse(route.entry);
  const { data } = entry;
  const { prev, next } = route.pagination;

  return {
    // A copy: the collection's entry is shared by every reader.
    entry: {
      ...entry,
      ...(entry.body !== undefined && { body: personalise(entry.body) }),
      data: {
        ...data,
        title: personalise(data.title),
        ...(data.description !== undefined && { description: personalise(data.description) }),
        ...(data.summary !== undefined && { summary: personalise(data.summary) }),
      },
    },
    head: route.head.map((tag) => {
      const content = z.string().safeParse(tag.attrs?.content);

      return {
        ...tag,
        ...(tag.content !== undefined && { content: personalise(tag.content) }),
        ...(content.success && { attrs: { ...tag.attrs, content: personalise(content.data) } }),
      };
    }),
    sidebar: labelled(route.sidebar, personalise),
    pagination: {
      prev: prev && { ...prev, label: personalise(prev.label) },
      next: next && { ...next, label: personalise(next.label) },
    },
  };
}

function labelled(entries: Array<SidebarEntry>, personalise: Personalise): Array<SidebarEntry> {
  return entries.map((entry) =>
    entry.type === 'link'
      ? { ...entry, label: personalise(entry.label) }
      : {
          ...entry,
          label: personalise(entry.label),
          entries: labelled(entry.entries, personalise),
        },
  );
}
