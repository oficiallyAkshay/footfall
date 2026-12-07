# Footfall setup for a coding assistant

Footfall counts adoption numbers for a public repository and shows them in a bar on a page. It is a GitHub Action plus plain files. It has no package and no LLM.

## Set it up in the target repository

1. Add the consumer workflow. It runs the Action `oficiallyAkshay/footfall` on a schedule with `contents: write` permission. Pin the Action to a full commit of a tagged release.
2. Create `footfall.config.json` at the root of the target repository. The config rules are in `src/contract/adapter.md` and `src/contract/output.md`. The store branch is `footfall` unless the config sets `store_branch`, and it must not be `main`.
3. Load the bar file on the page: put `<div data-footfall data-repo="owner/name"></div>` where the bar goes and load `src/widget/shell.js` as a module. Pick `data-theme="light"`, `"dark"` or `"custom"`; custom colours use the four `--footfall-*` properties in `README.md`.

## Action inputs

| Input | Meaning |
|---|---|
| `config` | path of the config file, default `footfall.config.json` |
| `branch` | store branch, overrides `store_branch` |
| `repair` | `forget:<metric>` or `reset-state` |

## Work on this repository

Run `node --test` before a change is done. Do not add a runtime dependency, a skill folder or an LLM call.
