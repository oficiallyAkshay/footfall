<h1 align="center"><img src="assets/wordmark.svg" alt="Footfall" width="320"></h1>

<p align="center"><b>Open source impact numbers, for every kind of repository.</b></p>

<p align="center">
  <a href="https://github.com/oficiallyAkshay/clonometer"><img alt="Clones of this repository, last seven days and all time" src="https://img.shields.io/badge/dynamic/json?url=https://raw.githubusercontent.com/oficiallyAkshay/footfall/badges/clones.json&query=$.badge&label=clones" height="44"></a>
</p>
<p align="center">
  <a href="https://github.com/oficiallyAkshay/footfall/blob/footfall/footfall.numbers.json"><img alt="Footfall's own numbers: clones, unique cloners, releases and stars" src="https://raw.githubusercontent.com/oficiallyAkshay/footfall/footfall/own-bar.svg" width="560" style="max-width: 100%;"></a>
</p>

Libraries, skills, Actions, prompts and templates. Collected for you, shown when they are credible.

For indie developers who want to market their work gently. The tool teaches what makes a repository valuable and gives a quick, modular start.

## Set it up

Footfall is a GitHub Action plus a library function, and no package is needed. Setup is a pair: [Clonometer](https://github.com/oficiallyAkshay/clonometer) and Footfall, in one consumer workflow.

**1. Add the workflow** as `.github/workflows/footfall.yml` in your public repository. Store a fine-grained token for that repository, with Administration read and Contents write, as the secret `TRAFFIC_TOKEN`. Replace `RELEASE_COMMIT` with the full commit of a tagged Footfall release, and `CLONOMETER_COMMIT` with the full commit of a tagged Clonometer release.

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

**2. Add the config** as `footfall.config.json` at the root, with your own `owner/name`. The numbers go to the `footfall` branch. To use another, set `store_branch` in the config and `data-branch` to the same name on the bar; `main` and `badges` (the Clonometer branch) are refused.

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

**3. Show the bar.** Copy `src/widget/`, `src/core/contract.js` and `src/core/flip.js` into your site, keeping the two folders side by side. Then add this to a page:

```html
<div data-footfall data-repo="owner/name"></div>
<script type="module" src="src/widget/shell.js"></script>
```

**One line instead of step 3.** Load the bar from a pinned release commit (v1.0.13), with no copy:

```html
<div data-footfall data-repo="owner/name"></div><script type="module" src="https://cdn.jsdelivr.net/gh/oficiallyAkshay/footfall@c04f12c2adba9e5c04cc849a4f8ca532906abac0/src/widget/shell.js"></script>
```

To update, take the full commit of a newer release from the [release page](https://github.com/oficiallyAkshay/footfall/releases).

Or tell your coding assistant to set it up from [AGENTS.md](AGENTS.md).

Footfall uses no LLM.

The same run is the library function `run`, in [src/run.js](src/run.js).

## The numbers file

Each run writes `footfall.numbers.json` to the `footfall` branch of your repository, with a State file, `footfall.state.json`, in the same commit.

| Key | Holds |
|---|---|
| `version` | the version of the file format |
| `generated` | the date of the run |
| `footfall_config` | the version of your config |
| `sources` | for each source: `ok`, `partial`, `skipped` or `failed`, with a code when there is one |
| `metrics` | one entry for each fresh metric |

| Key of a metric entry | Holds |
|---|---|
| `display` | the text to show |
| `label` | the name to show with it |
| `kind` | the type of the value |
| `exact` | whether `display` is the real value with an exact bound |
| `as_of` | the date of the observation |
| `stale_after_days` | how many days the entry stays fresh |
| `bound` | `exact` or `lower`, as the source reported it |
| `owner_excluded` | whether your own accounts were left out |
| `source` | the source that gave it |
| `hidden` | present when the bar leaves the metric out |

The full format is in [the output contract](src/contract/output.md).

## The floor

A count under its threshold shows as `< N`, where N is the threshold. The file, the State file and the log never hold the count behind a floor.

From the threshold on, the real number shows once two runs on different dates have seen it there. A first run and the Clonometer ledger counts show it at once. A number that has shown stays shown while it is fresh, even if the count falls.

| Metric | Threshold |
|---|---|
| Stars | 50 |
| Page views | 50 |
| Watchers | 10 |
| Code search | 10 |
| Contributors | 5 |
| Any other count | 10 |

Set `show_at` for a metric under `metrics` in the config to change its threshold.

## Metrics

| Source | Metrics |
|---|---|
| GitHub | stars, forks, watchers, contributors, clones, page views, unique visitors, release count, release downloads |
| Code search | repositories of other accounts that name yours in workflow files |
| Clonometer ledger | clones in the last seven days, clones since tracking began, unique cloners |
| [ecosyste.ms](https://ecosyste.ms) | package downloads |
| [PostHog](https://posthog.com) | the numbers of one product: the default set (installs, users, weekly and monthly active users, active installs, installs sending) and the usage, adoption and impact numbers the config lists |
| Your own JSON | any number or text at an address or in a file |

Clones, page views, unique visitors and code search need the token. Release downloads show once a release carries files. A published library or command-line tool gets its package downloads without any config.

For your own JSON, add a source to the config. No code is needed.

```json
{ "id": "installs", "adapter": "json", "config": { "url": "https://example.com/stats.json", "path": "installs.total", "metric": "custom.installs", "kind": "count", "show_at": 100 } }
```

Use `file` in place of `url` to read a file in your repository.

For the numbers of a product that sends events to PostHog, add a `posthog` source. The config holds the product, its project and its numbers, each with its group (`usage`, `adoption` or `impact`). It names no secret.

```json
{ "id": "product", "adapter": "posthog", "config": { "product": "gadget", "project": 12345, "numbers": [{ "key": "runs", "group": "usage", "event": "run", "of": "events" }] } }
```

Give the read key to the Action as its `posthog-key` input, set from a secret of your workflow (`posthog-key: ${{ secrets.POSTHOG_READ_KEY }}`). The numbers go to `footfall.numbers.json` as `posthog.installs_sending`, `posthog.active_installs` and `posthog.<group>.<key>`, with the same floor, State and stale rules as every other number. Events with `is_test` true and events of other products are left out. A product with no events gives no number, never a zero, and a product with no install id (`"no_install_id": true`) has no install counts.

A `posthog` source that names only its product and project publishes the default set. Each default has one counting rule; an *install* is an install id that sent the daily event, a *user* is a person behind any event, so one user can have many installs. Events with `is_test` true and events of other products are left out.

| Metric | Label | Counts |
|---|---|---|
| `posthog.installs` | Installs, all time | install ids that sent the daily event, at any time |
| `posthog.users` | Users, all time | people that sent any event, at any time |
| `posthog.wau` | Weekly active users | people that sent any event in 7 days |
| `posthog.mau` | Monthly active users | people that sent any event in 30 days |
| `posthog.active_installs` | Active installs, 7 days | install ids that sent any event in 7 days |
| `posthog.installs_sending` | Installs sending, 30 days | install ids that sent any event in 30 days |

Add your own numbers in `numbers`, rename a label with `metrics`, or turn a default off with `"default_off": ["mau"]`. A default the events cannot support is left out, never shown as zero: with `no_install_id` none of the six is published. The keys of a number are in [the adapter contract](src/contract/adapter.md).

For a new adapter, add a file to your repository and give its relative path, starting with `./`, as the `adapter` of a source. Its default export has `api_version`, `metrics`, `needs` and `collect`. The rules are in [the adapter contract](src/contract/adapter.md).

## Exit codes

| Code | Meaning |
|---|---|
| 0 | ok |
| 1 | nothing collected, nothing written |
| 2 | invalid input or State, the run stops before any call |
| 3 | store failure |
| 4 | published with hard failures, the run ends red |

When several apply, the order is 2, 3, 1, 4, 0.

## State repair

The State file remembers which counts have shown their real number. Two repairs change it.

| Repair | `repair` value | Library function | Use it when |
|---|---|---|---|
| Forget one flip | `forget:github.stars`, or another metric name | `forgetFlip` | a metric should go back to its floor |
| Reset the State | `reset-state` | `resetState` | a run halts with `STATE_INVALID` |

1. To forget a flip while the count is still at or over its threshold, first raise `show_at` for that metric.
2. Under the Footfall step of your workflow, add `with:` and the `repair` value.
3. Run the workflow by hand. A repair run does the repair only and collects nothing.
4. Remove the `repair` value.
5. Run the workflow again.

The two library functions are in [src/output/index.js](src/output/index.js). They work on the checkout named by `FOOTFALL_STORE_DIR` and on the `footfall` branch unless you pass `branch`.

## The bar

The bar shows each metric as a value over its name. A floor shows in the accent colour. A metric older than its `stale_after_days` is hidden. When every metric is stale, the bar shows one line, `Numbers not updated since <generated>.`, with the date the numbers file was made. No date shows unless the element has `data-show-date`.

Themes: `data-theme="light"`, `data-theme="dark"` or `data-theme="custom"`. With no `data-theme`, the bar follows the page's colour scheme. All themes print the same markup and differ only in colour values.

Your own colours need no script. Set these four CSS custom properties on the page or on any parent of the bar. They win over the colours of every theme.

| Property | Sets |
|---|---|
| `--footfall-surface` | the background |
| `--footfall-ink` | the text |
| `--footfall-accent` | the floor numbers |
| `--footfall-line` | the border and the dividers |

```css
:root { --footfall-surface: #fffaf0; --footfall-ink: #222; --footfall-accent: #c2410c; --footfall-line: #e7dcc8; }
```

With `data-theme="custom"` an unset property takes the page's text colour, no background and a faint line.

### Which metrics show

Footfall reads your files to find the shape of the repository: library, skill, GitHub Action, prompt pack, template or command-line tool.

- The shape picks the metrics on the bar and their order.
- Real numbers show ahead of floors.
- When no shape fits, the bar shows every metric your sources give.
- Set `shape` in `footfall.config.json` to choose it yourself (`custom` shows every metric), and `order` to put metrics first.

### The footer

The same widget draws the family footer: the product name, Clones (all time), Views, Forks, a star button and a small "Powered by Footfall" link. Add `data-shape="footer"` to the widget tag and load the same module. No extra stylesheet is needed.

```html
<div data-footfall data-shape="footer" data-repo="owner/name" data-name="Example"></div>
<script type="module" src="src/widget/shell.js"></script>
```

To hide the credit link, add `data-credit="off"`:

```html
<div data-footfall data-shape="footer" data-repo="owner/name" data-name="Example" data-credit="off"></div>
```

| Footer field | Metric |
|---|---|
| Clones | `clonometer.clones_total` |
| Views | `github.page_views` |
| Forks | `github.forks` |
| Star count | `github.stars` |

A field shows a floor only when the numbers file gives it. A field whose metric is missing or stale is left out. When the numbers file cannot be read, the footer shows `Numbers: could not load`, with no number and no star count. When every field is stale, it shows `Numbers not updated since <generated>.` the same way. The footer takes its colours and type from the page through `--k-ink`, `--k-mute`, `--k-line`, `--k-panel` and `--k-font`.

`data-shape` is only this widget attribute. It is not the repository shape of `footfall.config.json`.

### Impact cards and the impact section

Two more shapes draw the product numbers a `posthog` source writes. Those metrics are named `<source>.<group>.<key>` (`posthog.impact.tickets_done`), and the group is `usage`, `adoption` or `impact`. A metric of no group (`github.stars`) is left out of both shapes. The keys of each product are in [docs/products.md](docs/products.md).

```html
<div data-footfall data-shape="cards" data-repo="owner/name"></div>
<div data-footfall data-shape="section" data-repo="owner/name"></div>
<script type="module" src="src/widget/shell.js"></script>
```

- **Cards** (`data-shape="cards"`) show the few strongest numbers, four by default (`data-limit` sets it), each as a value over its label. Impact numbers come first, then adoption, then usage; `data-order="usage,impact"` sets another order, and a group you leave out follows in the default order. Inside a group the numbers keep the order of the file, which is the `order` of the config. A floor (`< 10`) is never a card, and a number older than its `stale_after_days` is skipped, so the next one takes its place.
- **Section** (`data-shape="section"`) draws every group with its title, usage first, then adoption, then impact (`data-order` changes it), and every fresh number of it. The section paints no panel of its own: its titles sit on the page and only its cards and lines carry the surface. A floor shows in the accent colour with the text mark `at least` before its number, in the same accent colour. A group with no fresh number is left out.
- **States.** A file with no product number shows `No numbers yet.` When every product number is stale, one line shows `Numbers not updated since <date>.`, the date written as `Nov 1, 2026`. When the file cannot be read, one line shows `Numbers: could not load`. The cards also show `No numbers yet.` when only floors are left.

The style is plain on purpose. The bar's four colour properties (`--footfall-surface`, `--footfall-ink`, `--footfall-accent`, `--footfall-line`) colour both shapes, and the bar, its themes and its markup are unchanged.

| Style control | Values |
|---|---|
| `data-theme` | `light`, `dark`, `custom`; none follows the page's colour scheme |
| `data-density` | `compact`, `roomy`; none is the default spacing |
| `data-layout` | `list` puts one number on each line |
| `data-align` | `center` centres the text of each number |

| CSS custom property | Sets | Default |
|---|---|---|
| `--footfall-gap` | the space between numbers | `12px` |
| `--footfall-radius` | the corner radius | `8px` |
| `--footfall-pad` | the space inside a number | `12px 16px` |
| `--footfall-value-size` | the size of a value | `1.5rem` |
| `--footfall-card-min` | the least width of a number before the row wraps | `8rem` |

```css
.my-numbers { --footfall-radius: 2px; --footfall-value-size: 2rem; --footfall-accent: #c2410c; }
```

### Draw your own from the file

The numbers file is `footfall.numbers.json` on the store branch (`footfall`), at `https://raw.githubusercontent.com/<owner>/<name>/footfall/footfall.numbers.json`. A page can read it with no script of ours.

| Key | Meaning |
|---|---|
| `version` | `major.minor`; accept major `1`, ignore any other |
| `generated` | the run date, `YYYY-MM-DD` |
| `metrics` | one entry for each metric name, in the display order of the file |
| `metrics.<name>.display` | the text to show: a number, a floor (`< 10`) or a label |
| `metrics.<name>.label` | the label to show under it |
| `metrics.<name>.kind` | `count` or `label` |
| `metrics.<name>.as_of` | the date of the number, `YYYY-MM-DD` |
| `metrics.<name>.stale_after_days` | the entry is stale when `as_of` is more than this many days before today |

To draw a group, take the metrics whose name is `<source>.<group>.<key>`, leave out a stale one, show a `display` that starts with `< ` as a floor and never as a number, and print the `label` under the `display`. Print text with `textContent`, not as markup. The full table is in [the output contract](src/contract/output.md).

### Totals

The totals script, [scripts/totals.mjs](scripts/totals.mjs), adds the numbers files of the repositories listed in [totals.config.json](totals.config.json) and writes `site/totals.json`. A floor adds zero, and a total under its threshold shows as a floor. Until a run has read a numbers file, the site shows "collecting" and no figure. The rules are in [the output contract](src/contract/output.md).

The Pages workflow runs the script before each deploy: once a week, on Monday, on each merge that changes the site or the totals, and by hand. The site gets the file that run writes, with no pull request; the committed file ships only when no listed repository can be read.

## Product numbers

The `posthog` adapter (see Metrics) reads the same numbers for one repository into its own numbers file. The central job below is unchanged and a later change removes it.

A daily job (`.github/workflows/products.yml`) reads PostHog with the read-only secret `POSTHOG_READ_KEY` and writes `products/<product>.json` on the `footfall` branch. A file holds counts only: installs sending and active installs (not for a product whose events carry no install id), and the usage, adoption and impact numbers that `products.config.json` lists. It never holds an install id, an address or a place. Events with `is_test` true and events of other products are left out. A product with no events gets a file with the status `no data yet`, never zeros. After each read the same workflow writes `products/published.json`: how many product files have data and are under 36 hours old. It also writes `posthog-coverage.json` on the same branch: `at`, `products_published`, `products_fault_ready` (the newest report event has `diag_schema` 1 or more and no field outside the product's `fields` list), `products_numbers_complete` (the file holds every number the config lists) and, for each product, the reason it misses a count. Each run renews the time on every one of these files, even when its numbers are the same, so none is older than one run interval plus the run time.

## Security and limits

- Every number is a lower bound.
- Stars and clones include the owner. Clone counts also include CI and bots.
- A paused schedule is not a failed run. Nothing turns red, and numbers leave the bar once they are stale, after 7 days by default, and the bar then says since when the numbers are not updated.
- Footfall is for public repositories.

Footfall is free to use under the [MIT licence](LICENSE).

## Tests

CI runs the full suite on every pull request. A change runs `npm run lint` and its own test file, for example `node --test path/to/the.test.js`.
