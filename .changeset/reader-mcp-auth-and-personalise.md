---
'autocatalog-chatbot': patch
'autocatalog-docs-astro': minor
'autocatalog-docs-core': minor
'autocatalog-cli': minor
---

Personalised documents and MCP sign-in.

- `access` takes `personalise(text, reader)`. The server applies it to every copy of a document: pages, listings, Markdown twins, `llms-full.txt`, `/mcp` and the assistant.
- `"mcp": { "auth": { "authorizationServers": [...] } }` asks agents to sign in to `/mcp` with your authorization server, as the MCP authorization spec describes, and serves `/.well-known/oauth-protected-resource`. `access.reader` reads the token and decides who the agent reads as.
