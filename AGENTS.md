# Footfall setup for a coding assistant

Footfall counts adoption numbers for a public repository and shows them in a bar on a page. It is a GitHub Action plus plain files. It has no package and no LLM.

## Set it up in the target repository

Follow the setup in [README.md](README.md#set-it-up): the workflow, the config and the bar. This file holds no copy of it, so the two cannot drift.

Four things the README leaves to you:

- Ask the owner to store the fine-grained token as the secret `TRAFFIC_TOKEN`. Never ask for its value.
- Take the commit of each tagged release from its release page, for Footfall (https://github.com/oficiallyAkshay/footfall/releases) and for Clonometer (https://github.com/oficiallyAkshay/clonometer/releases) (`RELEASING.md`).
- Never use `main` or `badges` as the store branch. The config rules are in `src/contract/adapter.md` and `src/contract/output.md`.
- Ask the owner to run the `footfall` workflow once by hand (Actions tab, `footfall`, Run workflow). Setup is done when that run is green and `footfall.numbers.json` exists on the store branch.

## Action inputs

| Input | Meaning |
|---|---|
| `config` | path of the config file, default `footfall.config.json` |
| `branch` | store branch, overrides `store_branch` |
| `repair` | `forget:<metric>` or `reset-state` |
| `posthog-key` | the PostHog read key, only for a `posthog` source: set it from `secrets.POSTHOG_READ_KEY` in the workflow; the config names no secret |

## Work on this repository

Run no full test suite on your machine: CI runs it on every pull request. Run `npm run lint`, and only the test file you are writing, by path, with `node --test <file>`. The rules for a change, the changed-line rule among them, are in `CONTRIBUTING.md`. Do not add a runtime dependency, a skill folder or an LLM call.
Release notes: every change needs a change file under .shipsheet/changes/; see https://github.com/outcome-factory/shipsheet#readme
