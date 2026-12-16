import type {
  SiteConfig,
  SiteMcp,
  SiteNavigationInput,
  SiteNavLink,
  SITE_THEMES,
} from 'autocatalog-docs-core';
import type { SiteAccess } from './access';

/** How a site configures the integration, in astro.config beside or instead of autocatalog.site.json. */
export interface AutocatalogDocsOptions {
  /**
   * Aggregation root, relative to the Astro project root.
   *
   * Defaults to `..`: a docs site in its own repository, reading the sibling
   * repositories checked out beside it. Point it at a directory containing
   * `docs/` instead to publish one repository's own documentation.
   */
  root?: string;
  /**
   * Name for the single-repository shape, when the root's directory name is not
   * the repository name. Otherwise the shape is detected from disk.
   *
   * This is the URL namespace every document sits under, because a document's
   * id is its address: `docs/runbook` is published at `/docs/runbook`.
   */
  repo?: string;
  /**
   * Repository identity in the shared resource graph, when it differs from the
   * URL namespace above.
   *
   * A project site already served from `/<repo>/` does not want that name
   * repeated in every path, so `repo` is often a shorter word than the
   * repository is called. The graph joins Documents, Events and Agents on
   * repository identity, so it needs the real name rather than the pretty one.
   */
  repository?: string;
  /** Committed JSON Schema the frontmatter must satisfy. */
  schema?: string;
  /**
   * The organisation's document kinds. Omit and the site finds
   * `contracts/autocatalog.conventions.json` the way it finds the contract.
   */
  conventions?: string;
  /**
   * A folder of the site's own pages and API routes, laid out as `src/pages/`
   * is. For a site `ac site` builds, which has no `src/pages/` to put them in.
   */
  pages?: string;
  /** One sentence describing what is aggregated here, used on / and llms.txt. */
  description?: string;
  /** An accent colour by name. A site's own `customCss` goes further. */
  theme?: (typeof SITE_THEMES)[number];
  /** Groups to show in place of the catalog's own. */
  navigation?: SiteNavigationInput;
  /**
   * Build for readers outside the company, such as `public`: only documents
   * naming them, and the API references without `x-internal` operations.
   */
  audience?: string;
  /**
   * How each OpenAPI reference is laid out. `frame`, the default, keeps the
   * site's header and sidebar and gives Scalar the rest of the page in a
   * frame, with its own sidebar, search and request client. `full` gives
   * Scalar the whole page below the header; `embedded` sets it inside the
   * content column.
   */
  apiReference?: 'frame' | 'full' | 'embedded';
  /** What the sidebar calls the link to an API's reference under its service: `Scalar` by default. */
  apiReferenceLabel?: string;
  /** The kinds the home page counts, in order: six chosen for it by default. */
  homeCounts?: Array<string>;
  /** Pages composed from blocks: `home`, in order. Unset, the home page is as built. */
  layouts?: SiteConfig['layouts'];
  /** Blocks a layout can name beyond the built-in ones: an Astro component's path by name. */
  blocks?: Record<string, string>;
  /**
   * The MCP endpoint at `/mcp` on a site with `output: 'server'`, where agents
   * search its pages and read its APIs' operations. On by default with `access`
   * or an `audience`; `true` serves it on any server site, `false` leaves it out.
   * `{ auth }` serves it to agents signed in by your authorization server only.
   */
  mcp?: SiteMcp;
  /**
   * Lists the documents in `llms.txt`, and serves their Markdown twins and
   * `llms-full.txt`, on a site with `output: 'server'` and neither `access` nor
   * an `audience`. Set it when the site's middleware does not gate documents.
   */
  llms?: true;
  /**
   * A server-sent events URL the maps follow in their live mode: each frame's
   * JSON names the event that fired (`{ "name": "order.placed", "producer"? }`).
   * `event` is the SSE event name frames arrive under; `message` by default.
   */
  live?: { url: string; event?: string };
  /**
   * Favicon path under the site's `public/` directory. Defaults to
   * `/favicon.svg` (shipped with `ac site`). A Starlight `favicon` already set
   * on the site wins over this.
   */
  favicon?: string;
  /** The site's own words for its interface, by Starlight's translation key. */
  strings?: Record<string, string>;
  /** The site's sections, in the rail beside the sidebar and atop the menu on a phone. `[]` names none. */
  nav?: Array<SiteNavLink>;
  /**
   * Who may open each document, per request, on a site with `output: 'server'`:
   * `module` default-exports `SiteAccess`, and `denied` is what a closed
   * document answers with, `hide` (a 404) or `teaser` (its title, a 403).
   */
  /**
   * Publish the one repository's documents at the site's root, without its
   * name: `docs/labels/start.md` at `/labels/start/`. Ids keep the name.
   * A site for an `audience` with one repository does this unless `false`.
   */
  atRoot?: boolean;
  access?: {
    module: string;
    denied?: 'hide' | 'teaser';
    /**
     * The module, loaded with `loadSiteAccess` at the top of astro.config.mjs.
     * Given, the build prints what each of its sample `readers` may open.
     */
    rule?: SiteAccess<unknown>;
  };
}

/**
 * Read every enrolled repository's `docs/` instead of one `src/content/docs`.
 *
 * Everything a documentation site needs and nothing here is opinionated about —
 * search, navigation, keyboard and screen-reader support, dark mode,
 * translations — stays Starlight's. This plugin supplies what Starlight has no
 * opinion about: where the documents come from, who owns each one, when git
 * last saw it change, and which documents point at it.
 */
