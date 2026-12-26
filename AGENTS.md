# Footfall setup for a coding assistant

Footfall counts adoption numbers for a public repository and shows them in a bar on a page. It is a GitHub Action plus plain files. It has no package and no LLM.

## Set it up in the target repository

Setup is a pair: Clonometer and Footfall, in one consumer workflow. Do all four steps.

1. Add the workflow as `.github/workflows/footfall.yml`. Ask the owner to store a fine-grained token for that repository, with Administration read and Contents write, as the secret `TRAFFIC_TOKEN`. Replace `RELEASE_COMMIT` with the full commit of a tagged Footfall release, and `CLONOMETER_COMMIT` with the full commit of a tagged Clonometer release. Take each commit from its release page: the Footfall release page (https://github.com/oficiallyAkshay/footfall/releases) and the Clonometer release page (https://github.com/oficiallyAkshay/clonometer/releases) name the commit of each tag (`RELEASING.md`).

```yaml
name: footfall
on:
  schedule: [{cron: "17 3 * * *"}]
  workflow_dispatch:
permissions:
  contents: write
concurrency:
  group: footfall-consumer
  cancel-in-progress: false
jobs:
  clonometer:
    runs-on: ubuntu-latest
    steps:
      - uses: oficiallyAkshay/clonometer@CLONOMETER_COMMIT
        with:
          token: ${{ secrets.TRAFFIC_TOKEN }}
          runs-per-day: 1
  footfall:
    needs: clonometer
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1
      - uses: oficiallyAkshay/footfall@RELEASE_COMMIT
        env:
          TRAFFIC_TOKEN: ${{ secrets.TRAFFIC_TOKEN }}
```

2. Create `footfall.config.json` at the root, with the target's own `owner/name`. The config rules are in `src/contract/adapter.md` and `src/contract/output.md`. The store branch is `footfall` unless the config sets `store_branch`. The run refuses `main` and the Clonometer branch (`badges` unless the config sets `clonometer_branch`) as the store branch, so never use `badges` or `main`. With another store branch, set `data-branch` to the same name on the bar in step 3: the bar reads the `footfall` branch unless `data-branch` is set.

```json
{
  "version": "1.1",
  "repository": "owner/name",
  "sources": [
    { "id": "github", "adapter": "github", "secrets": { "token": "TRAFFIC_TOKEN" } },
    { "id": "clonometer", "adapter": "clonometer" }
  ]
}
```

3. Show the bar. Copy `src/widget/`, `src/core/contract.js` and `src/core/flip.js` into the site, keeping the two folders side by side. Without the two `src/core/` files the bar does not load. Then put `<div data-footfall data-repo="owner/name"></div>` where the bar goes and load the copied `src/widget/shell.js` as a module. Pick `data-theme="light"`, `"dark"` or `"custom"`; custom colours use the four `--footfall-*` properties in `README.md`.

4. Check the first run. Ask the owner to run the `footfall` workflow once by hand (Actions tab, `footfall`, Run workflow). Setup is done when that run is green and `footfall.numbers.json` exists on the store branch.

## Action inputs

| Input | Meaning |
|---|---|
| `config` | path of the config file, default `footfall.config.json` |
| `branch` | store branch, overrides `store_branch` |
| `repair` | `forget:<metric>` or `reset-state` |

## Work on this repository

Run no full test suite on your machine: CI runs it on every pull request. Run `npm run lint`, and only the test file you are writing, by path, with `node --test <file>`. The rules for a change, the changed-line rule among them, are in `CONTRIBUTING.md`. Do not add a runtime dependency, a skill folder or an LLM call.
