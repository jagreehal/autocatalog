---
title: Quick start
owner: Maintainers
summary: One command from a repository with contracts/ and docs/ to a site.
tags:
  - overview
related:
  - docs/introduction
  - docs/events/zod
---

## Choose your setup

| You have                                    | Start with                                                                                        | Example                                                                                                                                                                                                                                                   |
| ------------------------------------------- | ------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Markdown docs in one repository             | `npx autocatalog site . --dev`                                                                    | [event-storming](https://jagreehal.github.io/autocatalog/examples/event-storming/) · [source](https://github.com/jagreehal/autocatalog/tree/main/examples/event-storming)                                                                                 |
| Docs for the public, or behind sign-in      | `autocatalog.site.json`; see [the company site](/docs/site)                                       | [public-api](https://jagreehal.github.io/autocatalog/examples/public-api/) · [source](https://github.com/jagreehal/autocatalog/tree/main/examples/public-api); sign-in: [source](https://github.com/jagreehal/autocatalog/tree/main/examples/help-centre) |
| Event contracts or models in one repository | `npx autocatalog site . --dev`, or [commit a catalog](#contracts-somewhere-else-commit-a-catalog) | [storefront](https://jagreehal.github.io/autocatalog/examples/storefront/) · [source](https://github.com/jagreehal/autocatalog/tree/main/examples/storefront)                                                                                             |
| Many repositories and one company site      | [Federation](/docs/federation)                                                                    | [storefront](https://jagreehal.github.io/autocatalog/examples/storefront/), eight team repositories in one site · [source](https://github.com/jagreehal/autocatalog/tree/main/examples/federation)                                                        |

With an agent, `/autocatalog-start` reads the repository and picks the row for you.

## One repository

Put event contracts in `contracts/` (JSON Schema, OpenAPI, Avro or protobuf) and
markdown in `docs/`. Then, from the repository root:

```bash
npx autocatalog site . --dev
```

That is the whole setup. You installed nothing and wrote no config, and the site
serves with live reload without touching your repository. One JSON Schema and one
page gave us 24 pages in 13 seconds, after `npx` spent under two minutes on its
first download.

Drop `--dev` to build it instead: it goes to `dist/`, which is build output, so
add `dist/` to `.gitignore` rather than committing it.

Each event gets a page with its schema, examples, and the services that produce
and consume it. Those services get pages too, and `/fields` indexes every field
across every event. You never write a service definition: the pages come from
each event's `producers` and `consumers`. A document whose frontmatter says
`about: [event/orders/order.placed]` is listed on that event's page.

If an event is missing, see what each format needs:
[JSON Schema](/docs/events/json-schema), [OpenAPI](/docs/events/openapi), or
[Avro / protobuf](/docs/events/avro-protobuf).

## Contracts somewhere else: commit a catalog

`ac site` scans only `contracts/`, and never runs your code. If your contracts
live elsewhere in the repository, or are Zod models, scan them and commit the
result:

```bash
npx autocatalog .                          # JSON Schema, OpenAPI, Avro, protobuf anywhere
npx autocatalog . --allow-code-execution   # also Zod; this runs your code
git add events && git commit -m "catalog"
```

The scan writes `events/` (one folder per event, plus `events/llms.txt`) and
says so. Commit it: once `events/` exists, `ac site`, the company site and the
MCP server read it in place of scanning `contracts/`. If you do not commit it,
delete it, or it goes stale and the site keeps showing the old scan. Re-run the
scan whenever a contract changes; the folder is generated, so nobody edits it by
hand. Pydantic models are extracted into `events/` by `autocatalog-py` instead:
see [Zod](/docs/events/zod) and [Pydantic](/docs/events/pydantic).

## Check every pull request

Add this file and a pull request that breaks a consumer fails, naming the
consumers it breaks:

```yaml
# .github/workflows/catalog.yml
name: catalog
on: pull_request
jobs:
  check:
    runs-on: ubuntu-latest
    steps:
      - uses: jagreehal/autocatalog/actions/check@v1
```

It reads the base branch itself, so you commit no catalog. On another CI, run
`npx autocatalog check --base-ref origin/main`. See
[drift gating in CI](/docs/drift-ci).

## Then the company site

To build one site across every repository your company enrols, with your logo
and colours, see [the company site](/docs/site). Other paths in:

autocatalog reads contract files: JSON Schema, OpenAPI, Avro, protobuf. It reads
code directly only through a plugin, and the Zod plugin is the one it ships.
Every other language joins by writing its schemas to files you commit.

| Your contracts live in                  | Read                                                                                |
| --------------------------------------- | ----------------------------------------------------------------------------------- |
| TypeScript, with Zod                    | [Zod](/docs/events/zod), read from your code by a plugin                            |
| Python, with Pydantic                   | [Pydantic](/docs/events/pydantic): `autocatalog-py` writes `events/`, you commit it |
| Rust, Go, Java or .NET                  | [Rust, Go, Java, .NET](/docs/events/other-languages): a test writes the schemas     |
| `.json` schema files in a repo          | [JSON Schema](/docs/events/json-schema)                                             |
| OpenAPI, Avro, or protobuf in a repo    | [OpenAPI](/docs/events/openapi) · [Avro / protobuf](/docs/events/avro-protobuf)     |
| Another repo, AsyncAPI, or EventCatalog | [Importing](/docs/events/importing)                                                 |
