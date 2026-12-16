// The modules the integration writes for code that runs later, in pages and
// per request: what the build decided, the site's blocks and its header links.
import { createRequire } from 'node:module';
import type { ChatPage } from 'autocatalog-chatbot';
import type { ChatPanelProps } from 'autocatalog-chatbot/react';
import type { SiteAccessConfig, SiteNavLink } from 'autocatalog-docs-core';
import type { PluginOption } from 'vite';

const CHAT_MODULE = 'virtual:autocatalog-chat';

const BUILD_MODULE = 'virtual:autocatalog-docs-build';

const ACCESS_MODULE = 'virtual:autocatalog-access';

const PANEL_MODULE = 'virtual:autocatalog-chat-panel';

const require = createRequire(import.meta.url);

/** The assistant as the build resolved it: its model module, panel and pages. */
interface BuiltChat {
  module: string;
  component: string | undefined;
  pages: Array<ChatPage>;
  panel: ChatPanelProps;
}

/**
 * What the build decided, for code that runs per request: the audience and
 * the assistant's panel for every page, and for the assistant's endpoint the
 * site's model module and the pages it answers from.
 */
export function buildModules(
  chat: BuiltChat | undefined,
  documentsPerRequest: boolean,
  access: SiteAccessConfig | undefined,
): PluginOption {
  // Each module's source, by its id.
  const sources = new Map<string, () => string>([
    [PANEL_MODULE, () => panelSource(chat)],
    [
      ACCESS_MODULE,
      () => {
        if (!access) {
          throw new Error('The site has no access: set access in autocatalog.site.json');
        }

        return [
          `export { default as access } from ${JSON.stringify(access.module)};`,
          `export const denied = ${JSON.stringify(access.denied ?? 'hide')};`,
        ].join('\n');
      },
    ],
    [
      BUILD_MODULE,
      () =>
        [
          `export const chatPanel = ${JSON.stringify(chat?.panel ?? null)};`,
          `export const documentsPerRequest = ${documentsPerRequest};`,
        ].join('\n'),
    ],
    [
      CHAT_MODULE,
      () => {
        if (!chat) {
          throw new Error('The site has no assistant: set chat in autocatalog.site.json');
        }

        return [
          `export { default as options } from ${JSON.stringify(chat.module)};`,
          `export const pages = ${JSON.stringify(chat.pages)};`,
        ].join('\n');
      },
    ],
  ]);

  return {
    name: 'autocatalog-docs-build',
    resolveId: (id) => (sources.has(id) ? `\0${id}` : undefined),
    load: (id) => (id.startsWith('\0') ? sources.get(id.slice(1))?.() : undefined),
  };
}

/** The assistant's panel: the site's own component, or the default. */
function panelSource(chat: BuiltChat | undefined): string {
  return chat?.component === undefined
    ? `export { ChatPanel as default } from ${JSON.stringify(require.resolve('autocatalog-chatbot/react'))};`
    : `export { default } from ${JSON.stringify(chat.component)};`;
}

const BLOCKS_MODULE = 'virtual:autocatalog-docs-blocks';

/** The blocks `extend` adds, as a module of their components by name. */
export function blocksModule(blocks: Record<string, string>): PluginOption {
  const entries = Object.entries(blocks);

  return {
    name: 'autocatalog-docs-blocks',
    resolveId: (id) => (id === BLOCKS_MODULE ? `\0${BLOCKS_MODULE}` : undefined),
    load: (id) =>
      id === `\0${BLOCKS_MODULE}`
        ? [
            ...entries.map(([, file], i) => `import block${i} from ${JSON.stringify(file)};`),
            `export default { ${entries.map(([name], i) => `${JSON.stringify(name)}: block${i}`).join(', ')} };`,
          ].join('\n')
        : undefined,
  };
}

const NAV_MODULE = 'virtual:autocatalog-docs-nav';

/** The header's links as a module, so pages read what the build was given. */
export function navModule(links: Array<SiteNavLink>): PluginOption {
  return {
    name: 'autocatalog-docs-nav',
    resolveId: (id) => (id === NAV_MODULE ? `\0${NAV_MODULE}` : undefined),
    load: (id) =>
      id === `\0${NAV_MODULE}` ? `export default ${JSON.stringify(links)};` : undefined,
  };
}
