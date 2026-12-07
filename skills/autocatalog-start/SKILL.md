---
name: autocatalog-start
description: Work out which kind of catalog a repository needs (docs only, events only, both, one of many repositories, or a public site) and hand off to the skill that builds it. Use when the user asks to get started with autocatalog, set it up, or asks which skill or setup fits their situation.
---

# /autocatalog-start

This skill picks the path and hands over. It writes no files. The skill you hand off to does the work.

## 1. Look before you ask

From the repository root, check what is already there:

| Look for                                                                      | It means                                             |
| ----------------------------------------------------------------------------- | ---------------------------------------------------- |
| `contracts/`, or `.json` schemas, OpenAPI, `.avsc` or `.proto` files anywhere | events from files                                    |
| Zod or Pydantic models for messages                                           | events from code                                     |
| `docs/` with markdown                                                         | documentation                                        |
| `events/`                                                                     | a committed catalog: re-scan it, do not hand-edit it |
| `autocatalog.site.json`                                                       | a site already configured                            |
| `autocatalog.lock.json`, or no application code at all                        | the repository that builds the company site          |
| `agents/`, `tools/` or `policies/`                                            | an agent catalog                                     |

Run `ac docs check` when `docs/` exists: it names the contract in force and whether the company's contract is visible from here.

## 2. Ask only what the disk cannot tell you

Ask at most two questions, and only those the files leave open:

1. Does this repository stand alone, or is it one of several that publish to one company site?
2. Who reads the site: people inside the company, or the public?

## 3. Hand off

| Situation                                   | Hand off to                                                     | First command              | Example to show                               |
| ------------------------------------------- | --------------------------------------------------------------- | -------------------------- | --------------------------------------------- |
| Docs only, one repository                   | `/autocatalog-docs`                                             | `ac site . --dev`          | `examples/event-storming`                     |
| Docs for the public, or behind sign-in      | `/autocatalog-docs-enroll`, its `autocatalog.site.json` section | `ac site . --dev`          | `examples/public-api`, `examples/help-centre` |
| Events, no catalog yet                      | `/autocatalog-bootstrap`                                        | `ac scan . --out ./events` | `examples/storefront`                         |
| Events, a catalog exists                    | `/autocatalog-scan`, then `/autocatalog-drift`                  | `ac scan . --out ./events` | `examples/storefront`                         |
| Events and docs in one repository           | `/autocatalog-bootstrap`, then `/autocatalog-docs`              | `ac scan . --out ./events` | `examples/docs-demo`                          |
| One of many repositories                    | `/autocatalog-docs-enroll`, path A                              | `ac docs check`            | `examples/federation`                         |
| The repository that builds the company site | `/autocatalog-docs-enroll`, path B                              | `ac federation status`     | `examples/federation`                         |
| An agent catalog                            | `/autocatalog-agents-add`                                       |                            |                                               |

`storefront`, `public-api` and `event-storming` are live at `https://jagreehal.github.io/autocatalog/examples/<name>/`. Link the live site when you show one.

Tell the user which row they are in and why, in one sentence naming the files you saw. Then run the first command and continue with that skill.

## Anti-patterns

- **Writing config to match a template.** The site reads the repository's shape from disk. A config file copied from an example describes that example.
- **Asking what the files already answer.** A repository with `contracts/` has events; do not ask whether it does.
- **Standing up a company index from an application repository.** That creates a second contract the other repositories then have to reconcile. Path B belongs in the repository that only builds the site.
- **Hand-writing `events/`.** The scan generates it. A missing event means the source needs fixing, which `/autocatalog-bootstrap` covers.
