import path from 'node:path';
import {
  siteConfigSchema,
  siteAccessSchema,
  siteChatSchema,
  siteMcpSchema,
  siteNavigationSchema,
} from 'autocatalog-docs-core';
import type {
  SiteAccessConfig,
  SiteChat,
  SiteConfig,
  SiteMcp,
  SiteMcpAuth,
  SiteNavigation,
} from 'autocatalog-docs-core';
import { z } from 'zod';
/**
 * What the integration decided, read back by the parts Astro loads on their own.
 *
 * `content.config.ts` is evaluated by Astro outside the integration's module
 * graph, so options cannot simply be passed to it. The environment is the seam
 * Astro itself offers, and the events site already uses it.
 */

export interface DocsSiteConfig {
  /** Absolute aggregation root. */
  root: string;
  /** Set only for the single-repo shape: the URL namespace documents sit under. */
  repo: string | undefined;
  /** Repository identity in the shared graph, when it differs from `repo`. */
  repository: string | undefined;
  /** Path to a committed JSON Schema, or undefined for the built-in contract. */
  schemaPath: string | undefined;
  /** Path to the organisation's conventions file, or undefined to find it by convention. */
  conventionsPath: string | undefined;
  /**
   * Repositories outside the root, each read as one: EventCatalog projects
   * `ac site` imported into its own cache, so nobody's checkout is written to.
   */
  sources: Array<string>;
  /** Other sites' composed graphs (their `/catalog.json`), joined without pages. */
  indexes: Array<string>;
  /** Repositories whose documents are left out because one breaks the contract. */
  exclude: Array<string>;
  /** The release each catalog is locked at, as `platform v1.0.0`, by its directory. */
  releases: Record<string, string | undefined>;
  /** Sources `ac site` could not read before the build, such as a repository it could not clone. */
  leftOut: Array<{ name: string; reason: string }>;
  /** The SHA-256 of the lock the site was built from, when it was built from one. */
  lockDigest: string | undefined;
  /** Each service's owning repository, from the lock, when the site is built from one. */
  serviceOwners: Map<string, string> | undefined;
  title: string;
  description: string;
  /** Who the site is for when not the company itself, such as `public`. */
  audience: string | undefined;
  /** The assistant every page offers, when the site has one. */
  chat: SiteChat | undefined;
  /** Who may open each document, decided per request. */
  access: SiteAccessConfig | undefined;
  /** Whether each page offers to copy, view and pin its Markdown. */
  pageActions: boolean;
  /** Scalar in a frame beside the site's sidebar, on the whole page below the header, or in the content column. */
  apiReference: 'frame' | 'full' | 'embedded';
  /** The sidebar's label for the link to an API's reference under its service. */
  apiReferenceLabel: string;
  /** The kinds the home page counts, in order; unset, six chosen for it. */
  homeCounts: Array<string> | undefined;
  /** Pages composed from blocks: `home`, in order. */
  layouts: SiteConfig['layouts'];
  /**
   * Whether a site rendered per request serves its MCP endpoint at `/mcp`. Unset,
   * a site with `access` or an `audience` serves it, as each knows what a reader may open.
   * `{ auth }` serves it to signed-in agents only.
   */
  mcp: SiteMcp | undefined;
  /**
   * Whether a site rendered per request lists and copies its documents for
   * agents though it has no `access` or `audience`.
   */
  llms: boolean;
  navigation: SiteNavigation | undefined;
  /** A server-sent events feed the maps can follow live. */
  live: { url: string; event: string } | undefined;
}

/**
 * Whether a site serves each document's Markdown twin and `llms-full.txt`. A
 * site built ahead does. One rendered per request does with `access` or an
 * `audience`; without either, only its own middleware decides who reads what,
 * and a copy at another address could skip that, so it waits for `"llms": true`.
 */
export function servesDocumentCopies({
  perRequest,
  access,
  audience,
  llms,
}: {
  perRequest: boolean;
  access: boolean;
  audience: string | undefined;
  llms: boolean;
}): boolean {
  return !perRequest || access || audience !== undefined || llms;
}

/**
 * Whether a site serves `/mcp`: only per request, and by default only with
 * `access` or an `audience`. Without either, the site's own middleware decides
 * who reads what, so the endpoint waits for `"mcp": true`.
 */
export function servesMcp(
  { mcp, access, audience }: Pick<DocsSiteConfig, 'mcp' | 'access' | 'audience'>,
  output: string,
): boolean {
  return (
    output === 'server' &&
    (mcp === undefined ? access !== undefined || audience !== undefined : mcp !== false)
  );
}

/** How agents sign in to `/mcp`, when the site asks them to. */
export function mcpAuth({ mcp }: Pick<DocsSiteConfig, 'mcp'>): SiteMcpAuth | undefined {
  return mcp === undefined || mcp === true || mcp === false ? undefined : mcp.auth;
}

export function docsSiteConfig(): DocsSiteConfig {
  return {
    // '..' is the aggregating shape: a site in its own repository reading the
    // sibling repositories checked out beside it.
    root: process.env.AUTOCATALOG_DOCS_ROOT ?? '..',
    repo: process.env.AUTOCATALOG_DOCS_REPO || undefined,
    repository: process.env.AUTOCATALOG_DOCS_REPOSITORY || undefined,
    schemaPath: process.env.AUTOCATALOG_DOCS_SCHEMA || undefined,
    conventionsPath: process.env.AUTOCATALOG_DOCS_CONVENTIONS || undefined,
    sources: (process.env.AUTOCATALOG_DOCS_SOURCES ?? '').split(path.delimiter).filter(Boolean),
    indexes: (process.env.AUTOCATALOG_DOCS_INDEXES ?? '').split(path.delimiter).filter(Boolean),
    exclude: (process.env.AUTOCATALOG_DOCS_EXCLUDE ?? '').split(path.delimiter).filter(Boolean),
    releases: JSON.parse(process.env.AUTOCATALOG_DOCS_RELEASES ?? '{}'),
    leftOut: z
      .array(z.object({ name: z.string(), reason: z.string() }))
      .parse(JSON.parse(process.env.AUTOCATALOG_DOCS_LEFT_OUT ?? '[]')),
    lockDigest: process.env.AUTOCATALOG_DOCS_LOCK_DIGEST || undefined,
    serviceOwners: process.env.AUTOCATALOG_DOCS_SERVICE_OWNERS
      ? new Map(
          Object.entries(
            z
              .record(z.string(), z.string())
              .parse(JSON.parse(process.env.AUTOCATALOG_DOCS_SERVICE_OWNERS)),
          ),
        )
      : undefined,
    title: process.env.AUTOCATALOG_DOCS_TITLE ?? 'Documentation',
    audience: process.env.AUTOCATALOG_SITE_AUDIENCE || undefined,
    pageActions: process.env.AUTOCATALOG_SITE_PAGE_ACTIONS !== 'false',
    llms: process.env.AUTOCATALOG_SITE_LLMS === 'true',
    // `true`, `false`, or `{ "auth": … }` as JSON.
    mcp: process.env.AUTOCATALOG_SITE_MCP
      ? siteMcpSchema.parse(JSON.parse(process.env.AUTOCATALOG_SITE_MCP))
      : undefined,
    // A frame keeps the site's navigation beside Scalar's own, for readers inside and out.
    apiReference:
      process.env.AUTOCATALOG_SITE_API_REFERENCE === 'full' ||
      process.env.AUTOCATALOG_SITE_API_REFERENCE === 'embedded'
        ? process.env.AUTOCATALOG_SITE_API_REFERENCE
        : 'frame',
    apiReferenceLabel: process.env.AUTOCATALOG_SITE_API_REFERENCE_LABEL || 'Scalar',
    homeCounts: process.env.AUTOCATALOG_SITE_HOME_COUNTS
      ? z.array(z.string()).parse(JSON.parse(process.env.AUTOCATALOG_SITE_HOME_COUNTS))
      : undefined,
    layouts: process.env.AUTOCATALOG_SITE_LAYOUTS
      ? siteConfigSchema.shape.layouts.parse(JSON.parse(process.env.AUTOCATALOG_SITE_LAYOUTS))
      : undefined,
    access: process.env.AUTOCATALOG_SITE_ACCESS
      ? siteAccessSchema.parse(JSON.parse(process.env.AUTOCATALOG_SITE_ACCESS))
      : undefined,
    chat: process.env.AUTOCATALOG_SITE_CHAT
      ? siteChatSchema.parse(JSON.parse(process.env.AUTOCATALOG_SITE_CHAT))
      : undefined,
    navigation: process.env.AUTOCATALOG_SITE_NAVIGATION
      ? siteNavigationSchema.parse(JSON.parse(process.env.AUTOCATALOG_SITE_NAVIGATION))
      : undefined,
    description:
      process.env.AUTOCATALOG_DOCS_DESCRIPTION ??
      'Documentation committed beside the code it describes, aggregated into one index.',
    live: process.env.AUTOCATALOG_DOCS_LIVE_URL
      ? {
          url: process.env.AUTOCATALOG_DOCS_LIVE_URL,
          // EventSource's default event name.
          event: process.env.AUTOCATALOG_DOCS_LIVE_EVENT || 'message',
        }
      : undefined,
  };
}
