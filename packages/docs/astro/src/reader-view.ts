import { AsyncLocalStorage } from 'node:async_hooks';
import { isJsonObject } from 'autocatalog-core';
import type { JsonObject, JsonValue } from 'autocatalog-core';
import type { Doc, DocsManifest } from 'autocatalog-docs-core';
import { z } from 'zod';
import type { AccessDoc } from './access';
import { contentsMatchingPage } from './toc';

/** What a page rendering for one reader knows of them. */
export interface ReaderView {
  /** Whether they may open a document. */
  canRead: (doc: AccessDoc) => boolean;
  /** A document's text as they should read it: see `SiteAccess.personalise`. */
  personalise?: ((text: string) => string) | undefined;
}

/**
 * The reader a page is rendering for, on a site with `access`. The access
 * middleware runs each page inside it: the reader's per request, a signed-out
 * reader's for a page built ahead.
 */
export const readerView = new AsyncLocalStorage<ReaderView>();

/**
 * An HTML page as this reader should read it. A document's page renders from
 * its source and the home page from the content collection, not the catalog,
 * so each is personalised once rendered. Anything but HTML passes through: a
 * twin reads the catalog, which already is.
 */
export async function personalisedPage(response: Response, view: ReaderView): Promise<Response> {
  const html = (response.headers.get('content-type') ?? '').includes('text/html');

  if (view.personalise === undefined || !html) {
    return response;
  }

  const headers = new Headers(response.headers);

  // The body changed length; the server sets it again.
  headers.delete('content-length');

  // The contents are cut to match the page as the reader gets it, whatever the callback did.
  return new Response(contentsMatchingPage(view.personalise(await response.text())), {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

/** A document as this reader should read it: its body and each text field of its frontmatter. */
export function personalisedDoc(doc: Doc, personalise: (text: string) => string): Doc {
  return { ...doc, data: personalisedData(doc.data, personalise), body: personalise(doc.body) };
}

/** The manifest with each document's title as this reader should read it, as listings show it. */
export function personalisedManifest(
  manifest: DocsManifest,
  personalise: (text: string) => string,
): DocsManifest {
  return Object.fromEntries(
    Object.entries(manifest).map(([id, entry]) => [
      id,
      { ...entry, title: personalise(entry.title) },
    ]),
  );
}

/** Every piece of text in a document's frontmatter, such as its summary, as the reader should read it. */
function personalisedData(data: JsonObject, personalise: (text: string) => string): JsonObject {
  const each = (value: JsonValue): JsonValue => {
    if (Array.isArray(value)) {
      return value.map((item) => each(item));
    }

    if (isJsonObject(value)) {
      return Object.fromEntries(Object.entries(value).map(([key, inner]) => [key, each(inner)]));
    }

    const text = z.string().safeParse(value);

    return text.success ? personalise(text.data) : value;
  };

  return Object.fromEntries(Object.entries(data).map(([key, value]) => [key, each(value)]));
}

/** A frontmatter field as text, when it is some. */
function text(value: JsonValue | undefined): string | undefined {
  const parsed = z.string().min(1).safeParse(value);

  return parsed.success ? parsed.data : undefined;
}

/** What a refused reader is told of a document. */
export interface Teaser {
  title: string;
  description: string | undefined;
}

/**
 * What a refused reader is told of a document with `denied: "teaser"`: its
 * title and description, personalised as the page would be, so text meant for
 * other readers is not sent with the refusal.
 */
export function teaser(doc: Doc): Teaser {
  const personalise = readerView.getStore()?.personalise;
  const data = personalise ? personalisedData(doc.data, personalise) : doc.data;

  return {
    title: text(data.title) ?? doc.id,
    description: text(data.description) ?? text(data.summary),
  };
}
