# Output contract

This document is the output side of Footfall: the numbers file, State, the exit-code table, the store operations and the library entry points. The adapter side and the config schema are in `adapter.md`. Contract version: `1.9`. The version rule is in `adapter.md`: a version field is a string `major.minor`, a higher or lower minor is accepted, unknown fields are ignored, any other major stops that member.

## Files on the store branch

The store branch (config `store_branch`, default `footfall`; the Action input `branch` overrides it) holds two files. They are always written in one commit. Every other file on the branch is left as it is. The branch is never `main` (`CONFIG_INVALID`) or Clonometer's branch (`SAME_BRANCH`), and Clonometer's files are never written.

## Numbers file

`footfall.numbers.json`, version `1.1`. The widget reads it; the writer reads the previous one on the next run, for the keep rule below and for nothing else. An absent or unreadable previous file, or one of another major, means no prior entries.

| Key | Type | Meaning |
|---|---|---|
| `version` | string | `major.minor`, major `1` |
| `generated` | string | the run date, `YYYY-MM-DD` |
| `footfall_config` | string | the config `version` the run ran under |
| `sources` | object | per source id: `{ "status": "ok" \| "partial" \| "skipped" \| "failed", "code"?: string }` |
| `metrics` | object | per metric name, the entry below. Only fresh metrics appear. The writer puts real numbers and labels first, then floors, each part in the display order (the config `order`, then the preset of the shape, then by metric name in code-unit order), and the bar draws them in file order, so a reader that draws the metrics keeps the member order of the file |

A metric entry:

| Key | Type | Meaning |
|---|---|---|
| `display` | string | the text to show: the real number (`"57"`), the floor (`"< 50"`) or the label text (`"v1.2"`) |
| `label` | string | the display label (config `metrics.<name>.label`, default the plain name below) |
| `kind` | `count` or `label` | the metric kind |
| `exact` | boolean | `true` when `display` is the real value and its bound is exact; `false` for a floor and for a lower bound |
| `as_of` | string | the date of the observation, `YYYY-MM-DD` |
| `stale_after_days` | number | the entry is fresh while `as_of` is at most this many days before the viewing date |
| `bound` | `exact` or `lower` | as the adapter reported it |
| `owner_excluded` | boolean | `true` only when the adapter left the owner's accounts out |
| `source` | string | the id of the source that gave it |
| `hidden` | `true`, optional | the preset of the shape does not list the metric, so the bar leaves it out (never under `custom`, and never for a `json` source, a `posthog` source or an adapter loaded by path); the footer and the totals still read it. The preset file format and the rule are in `adapter.md` (Shapes and presets) |

Default labels: `github.stars` Stars; `github.forks` Forks; `github.watchers` Watchers; `github.contributors` Contributors; `github.releases` Releases; `github.release_downloads` Release downloads; `github.references` Referenced by; `github.clones` Clones, 14 days; `github.page_views` Page views, 14 days; `github.unique_visitors` Unique visitors, 14 days; `github.version` Version; `github.licence` Licence; `github.last_commit` Last commit; `clonometer.clones_7d` Clones, 7 days; `clonometer.clones_total` Clones, all time; `clonometer.unique_cloners` Unique cloners, 14 days; `package.downloads` Downloads; `package.dependent_repos` Dependent repositories; `package.dependent_packages` Dependent packages; `package.latest_version` Latest version; `posthog.installs_sending` Installs sending, 30 days; `posthog.active_installs` Active installs, 7 days; `posthog.installs` Installs, all time; `posthog.users` Users, all time; `posthog.wau` Weekly active users; `posthog.mau` Monthly active users. The other metrics of a `posthog` source are named `posthog.<group>.<key>` (the group is `usage`, `adoption` or `impact`) and take the part of the name after the last dot as any other metric does. Any other metric takes the part of its name after the last dot, with a space for each underscore and a capital first letter (`custom.weekly_signups` gives Weekly signups). No default label holds a dot or an underscore.

A floor carries no value. No file, log line or State key holds a count that is under its threshold.

```json
{
  "version": "1.1",
  "generated": "2026-11-02",
  "footfall_config": "1.0",
  "sources": { "gh": { "status": "ok" } },
  "metrics": {
    "github.stars": { "display": "< 50", "label": "Stars", "kind": "count", "exact": false, "as_of": "2026-11-02", "stale_after_days": 7, "bound": "exact", "owner_excluded": false, "source": "gh" }
  }
}
```

## State

`footfall.state.json`, version `1.0`. It holds flip dates, pending dates and a version field, and no values.

```json
{ "version": "1.0", "flips": { "github.stars": "2026-10-14" }, "pending": { "github.forks": "2026-11-02" } }
```

| Key | Type | Meaning |
|---|---|---|
| `version` | string | `major.minor`, major `1` |
| `flips` | object | metric name to the date (`YYYY-MM-DD`) its count flipped |
| `pending` | object, optional | metric name to the date its count was first at or over `show_at` and has not yet flipped. The key is written only while it holds an entry |

An absent State is a first run. A State that is unreadable, not an object, or of another major halts the run (`STATE_INVALID`, exit 2) before any call.

## Flip fields and the floor display

| Rule | Detail |
|---|---|
| Floor | A `count` under `show_at` is written as `display: "< N"` (N is `show_at`), `exact: false`, with no value. A value of zero is the floor too |
| Real number | A count flips when it is at or over `show_at` on two runs with different dates: the first such run saves a pending date in State and shows the floor, a later run on another date shows the number and saves the flip date, and a run under `show_at` clears the pending date. A first run (no State file, or a State with no flips and no pending dates and no readable previous numbers file) and a count fed by the Clonometer ledger (it only grows) flip on the first run at or over `show_at`. A pending count is written as the floor, never as its value |
| Sticky | A metric with a flip date in State shows its real number on every later run in which it is fresh, even if the count falls under `show_at` |
| Default `show_at` | `github.contributors` 5, `github.watchers` 10, `github.page_views` 50, `github.stars` 50, `github.references` 10, any other count 10. Every shape uses these; a preset holds no threshold. The config key `metrics.<name>.show_at` overrides each |
| Fresh | An entry is fresh while its `as_of` is at most `stale_after_days` before the run date (default 7). A stale metric is left out of the numbers file |
| Keep rule | A flipped count (State holds its flip date) or a label whose source was skipped, failed or partial this run keeps the values of its entry from the previous numbers file until it is stale; `hidden` and its place in the file follow the shape and `order` of the run that keeps it. A source that ran `ok` and no longer emits the metric, or is no longer in the config, loses it. A count with no flip date is outside the keep rule |
| Contributors | `github.contributors` is a count of outside humans. The owner's accounts and bots (accounts of type `Bot`) are left out, and no login is written anywhere: the file holds the count only |

## Store operations

All operations read the branch from `origin` and never touch the working tree. A push is never forced. A run reads the tip of the branch once: `readState` fetches it, `readNumbers` and `write` use that tip, and the writer fetches it again only after a refused push.

| Operation | Signature | Rule |
|---|---|---|
| `readState` | `(branch?: string) => Promise<State \| null>` | the State on the branch (`branch` defaults to `footfall`); `null` on a first run (no branch or no file). A State that cannot be read comes back as an object without a `version`, so `run` halts with `STATE_INVALID` (exit 2). The return type is `State` with `version` possibly missing |
| `readNumbers` | `(branch?: string) => Promise<NumbersFile \| null>` | optional; the previous numbers file on the branch (`branch` defaults to `footfall`), or `null` when none can be read. `run` uses it to tell a first run from a later one; a writer without it has no previous file |
| `write` | `(input: WriteInput) => Promise<Status[] \| void>` | builds the numbers file from `input.entries`, `input.statuses` and the previous numbers file, then writes it and `input.state` to `input.config.store_branch` in one commit, and returns the skipped sources that left no entry in the file it wrote (`run` uses them for the warning lines; a writer that returns nothing names none). A push that is not a fast-forward is retried once on the new tip; a second refusal or any other refusal throws, with the first line of the git error (credentials in a URL masked) in the message, and `run` ends with `STORE_FAILED` (exit 3) |
| `forgetFlip` | `(metric: string, opts?: { branch?: string }) => Promise<{ changed: boolean }>` | deletes the flip key of that metric from State in one commit. An absent State, or a metric with no flip key, changes nothing. A State that is unreadable or of another major throws `STATE_INVALID`; use `resetState` |
| `resetState` | `(opts?: { branch?: string }) => Promise<void>` | replaces the State with `{ "version": "1.0", "flips": {} }`. It leaves the numbers file as it is, so the next run is a first run only when no readable numbers file exists; otherwise it uses the two-run rule |

`branch` in `forgetFlip` and `resetState` defaults to `footfall`, never to the config's `store_branch`. A caller whose config sets another `store_branch` passes it as `branch`; without it the repair acts on the `footfall` branch. The Action always passes the resolved store branch, and so does `run` for `readState`, `readNumbers` and `write`. Both repairs are reached through the Stable Action input `repair`.

Types used above:

| Type | Shape |
|---|---|
| `NumbersFile` | `{ version: string, generated: string, footfall_config: string, sources: { [id: string]: { status: string, code?: string } }, metrics: { [metric: string]: object } }`, as the Numbers file tables above give each key |
| `State` | `{ version: string, flips: { [metric: string]: string }, pending?: { [metric: string]: string } }`, each flip and pending a `YYYY-MM-DD` date |
| `WriteInput` | `{ date: string, config: Config, view?: object, statuses: Status[], entries: Entry[], state: State }`. `view` is the display step of the run (the preset of the shape): it says which metrics the bar hides and the order of the file; without it nothing is hidden and the file is in metric name order. `date` is the run date, `config` is the loaded config of `adapter.md`; `run` loads it with the Action input `branch` applied, so `config.store_branch` is already the resolved store branch; `config.shape` is the resolved shape and `config.sources` also holds the source the preset added. A caller of `write` that passes a config with no `shape` gets `custom` |
| `Status` | `{ id: string, status: "ok" \| "partial" \| "skipped" \| "failed", code?: string, hard: boolean, message?: string }`. `hard` is true when the code causes exit 4. The numbers file keeps `status` and `code` only |
| `Entry` | `{ metric: string, label: string, kind: "count" \| "label", display: string, exact: boolean, value?: number, show_at?: number, flipped_at?: string, as_of: string, stale_after_days: number, bound: "exact" \| "lower", owner_excluded: boolean, scope: string, source: string }`. `value` is present only when the real number shows; `show_at` only for a count. `value`, `show_at`, `flipped_at` and `scope` are not written to the numbers file |
| `RunResult` | `{ exit: 0 \| 1 \| 2 \| 3 \| 4, published: boolean, statuses: Status[], entries: Entry[], log: string[], code?: string }`. `code` is the error code that stopped the run, when one did. `statuses` and `entries` are empty when the run stopped before any source ran |

A field of these types that is written to the numbers file or to State follows the Stable mark of that file; the Experimental mark of a type covers only what is not written.

`STORE_FAILED` (exit 3) is also the code when the writer does not load or `readState` throws. The run then ends before any source runs, with `RunResult.code` set and `statuses` and `entries` empty.

`forgetFlip` holds only while the value stays under its `show_at`; a metric still over it flips again unless `show_at` is raised first. The next run drops the metric's entry, because an entry is kept only while State holds its flip date.

## Library entry points

| Entry point | From | What it does |
|---|---|---|
| `run(opts)` | `src/run.js` | loads the config, runs every source, applies the flip rules, hands the entries to the writer. Options: `config`, `env`, `root`, `fetch`, `timeoutMs`, `branch` (the Action input), `today`, `sleep`, `writer`, and the wiring the core does not name: `adapters` (built-in id to module), `shapes`, `arrange`, `detected` and `added`. Without `adapters` a built-in id in the config is `CONFIG_INVALID`; the Action script supplies them through `run` of `src/action.js`, the entry point to use. Returns a `RunResult` |
| `createWriter(opts)` | `src/output/index.js` | the writer for the checkout in `opts.dir`: `readState`, `readNumbers`, `write`, `forgetFlip`, `resetState` |
| `readState`, `readNumbers`, `write`, `forgetFlip`, `resetState` | `src/output/index.js` | the same operations on the checkout named by the environment variable `FOOTFALL_STORE_DIR`. Without it they throw: a store is chosen on purpose, and `run` without a `writer` ends with exit 3 |
| `render(numbers, today, options?)` | `src/widget/render.js` | the bar's pure part: the numbers file in, an HTML string out. Options: `theme` (`light`, `dark`, `custom`; none follows the page's colour scheme) and `showDate`. A metric with no `label`, or with a label equal to its metric name (a file written before the default labels), shows its default label. Empty for an unknown schema major, and it leaves out a metric marked `hidden` and a metric older than its `stale_after_days`; when every metric it could show is stale, it shows one line, `Numbers not updated since <generated>.` |
| `footer(numbers, today, options?)` | `src/widget/footer.js` | the footer shape's pure part: the numbers file (or `null` when it could not be read) in, an HTML string out. Clones from `clonometer.clones_total`, Views from `github.page_views`, Forks from `github.forks`, stars from `github.stars`; a field shows a floor only when the file gives it, and a missing or stale field is left out; an unreadable file shows `Numbers: could not load`, with no number and no star count; when every field the file gives is stale, it shows `Numbers not updated since <generated>.` the same way. Options: `name`, `repo` (the star link) and `credit` (`false` drops the credit link) |
| `main(env, cwd, out)` | `src/action.js` | the Action script; returns the exit code |
| `mount(doc, fetchFn, today)` | `src/widget/shell.js` | the page shell: `(Document, fetch, string) => Promise<void>`. It reads the NumbersFile from the element's one address and draws it with `render`, or with `footer` for `data-shape="footer"`; a file that cannot be read gives `render` nothing to show and `footer` `null` |
| `collectTotals(config, today, fetchFn, out)` | `src/totals.js` | `(TotalsConfig, string, fetch, console) => Promise<{ files: NumbersFile[], totals: object }>`: reads the NumbersFile of each listed repository's public store branch over https; `npm run totals` is its caller |

## Totals file

`site/totals.json`, version `1.0`. `npm run totals` (`src/totals.js`) writes it from the repositories listed in `totals.config.json`: it reads `footfall.numbers.json` from each listed repository's public store branch and sends nothing. Only a listed repository counts; each is public and not a fork. A repository that cannot be read (absent, not JSON, another major) is skipped and logged; the run exits 0 while at least one repository was read, and exits 1 and leaves the file as it is when none was (the page then takes its figures from the kept file, and a kept file that is not a totals file exits 2); it then also writes one line to the job summary (`GITHUB_STEP_SUMMARY`) that says the wall is unchanged and why. An invalid config exits 2.

The Pages workflow (`.github/workflows/pages.yml`, once a week, on each deploy and by hand) runs it before it uploads `site/`, so the deployed file is the one that run writes; the committed file ships only when no listed repository can be read. Nothing is committed.

Collecting shape: until a run has written the file, the committed file holds `version`, `generated` (the date the file was made) and, for each total, `label`, `window` and `rule` only: no `display`, `exact` or `value`. A reader treats a file in which no total has a `value` as collecting and shows no figure. The wall in `site/index.html` then shows "collecting", and shows the `generated` date in both cases.

Config keys: `version`, `repositories` (unique `owner/name` list), `store_branch` (default `footfall`), `clonometer_branch` (default `badges`; it only refuses a store branch of that name) and `thresholds`, one key per floor total, each a whole number of 1 or more: `contributors` 5, `watchers` 10, `page_views` 50, `stars` 50, `referenced_by` 10 (the defaults). A key left out takes its default, so the shipped config holds none.

| Rule | Detail |
|---|---|
| Add | A fresh numeric `display` adds at face value. A floor (`< N`) adds zero. An entry past its `stale_after_days` is dropped |
| Floor | A floor total whose sum is under its threshold is written as `display: "< N"`, `exact: false`, with no `value` |
| Fields | Each total: `label`, `window`, `rule`, `display` (`1.0k` from 1000 up, `1.0M` from 1000000 up), `exact` and, when shown, `value`. `exact` is false when a floor or a lower bound went into the sum. A total with no counted input and no floor text is a bare cell in any written file: `label`, `window` and `rule` only, with no `display` or `exact`, and the page shows it as collecting |
| Repositories | The count of listed repositories that had at least one fresh count; its `rule` names how many the config lists ("of 9 listed") |
| Contributors | A per-repository sum, not de-duplicated across repositories; the owner and bots are left out, and no login appears |

| Total key | Metric added | Label |
|---|---|---|
| `repositories` | none | Repositories |
| `clones_total` | `clonometer.clones_total` | Clones since tracking began |
| `clones_7d` | `clonometer.clones_7d` | Clones, last 7 days |
| `unique_cloners` | `clonometer.unique_cloners` | Unique cloners, last 14 days |
| `release_downloads` | `github.release_downloads` | Release downloads |
| `releases` | `github.releases` | Releases |
| `contributors` | `github.contributors` | Contributors counted |
| `watchers` | `github.watchers` | Watchers counted |
| `page_views` | `github.page_views` | Page views counted, last 14 days |
| `stars` | `github.stars` | Stars counted |
| `referenced_by` | `github.references` | Referenced by, counted |

Clone counts include CI and bot clones.

## Action

Inputs: `config` (path of the config file, default `footfall.config.json`), `branch` (overrides `store_branch`), `repair` (`forget:<metric>` or `reset-state`), `posthog-key` (the read key of a `posthog` source; a workflow sets it from its own secret, the config names no secret, and the key reaches no log line, no numbers file and no error text). The resolved store branch is checked against `clonometer_branch` after `branch` is applied (`SAME_BRANCH`, exit 2). With `repair` the Action runs that one function instead of the sources and exits 0 on success; a bad `repair` value (exit 2, no error code) or a State that is unreadable or of another major (for `forget:`, `STATE_INVALID`, exit 2) stops with exit 2, and a store failure exits 3. `reset-state` clears a run halted by `STATE_INVALID` only; a bad `repair` value is fixed by correcting the input, and `CONFIG_INVALID` and `SAME_BRANCH` by correcting the config or the `branch` input. The job needs `contents: write` to push the store branch. A resolved store branch of `main` stops the run before any call (`CONFIG_INVALID`, exit 2).

## Exit codes

When several apply, the most severe ends the run, in the order 2, 3, 1, 4, 0.

| Code | Meaning |
|---|---|
| 0 | ok |
| 1 | nothing collected |
| 2 | invalid input or state; the run stops before any call |
| 3 | store failure |
| 4 | published with hard failures; the run publishes what it has, then ends red |

Whether the files are written is stated once, per error code, in the next table.

### One row per error code

`Exit` is the exit code the code causes (4 is a hard failure; 0 leaves the run green). `Written` says whether the run writes the files.

Whatever its code, in a run that writes the files, every source whose status is not `ok` also gets one warning line after the write, `::warning::source <id>: <status> <code>` (no code when the source has none). A skipped source that leaves no entry in the numbers file (none kept from the previous file, none from this run) has `, no entry left` at the end of its line. The Action also writes each warning line to the job summary (`GITHUB_STEP_SUMMARY`). The exit code and the files do not change.

| Code | Exit | Written | Annotation |
|---|---|---|---|
| `RATE_LIMITED` | 0 | yes | source status line |
| `TIMEOUT` | 0 | yes | source status line |
| `NOT_FOUND` | 0 | yes | source status line |
| `LEDGER_ABSENT` | 0 | yes | source status line |
| `FILE_ABSENT` | 0 | yes | source status line |
| `SECRET_MISSING` | 4 | yes | source status line and job annotation |
| `SECRET_REJECTED` | 4 | yes | source status line and job annotation |
| `UNSUPPORTED_VERSION` | 4 | yes | source status line and job annotation |
| `SCHEMA_CHANGED` | 4 | yes | source status line and job annotation |
| `BAD_RESPONSE` | 4 | yes | source status line and job annotation |
| `BAD_KIND` | 4 | yes | source status line and job annotation |
| `BAD_OBSERVATION` | 4 | yes | source status line and job annotation |
| `HOST_NOT_DECLARED` | 4 | yes | source status line and job annotation |
| `INSECURE_URL` | 4 | yes | source status line and job annotation |
| `REDIRECT_FOREIGN` | 4 | yes | source status line and job annotation |
| `PATH_ESCAPE` | 4 | yes | source status line and job annotation |
| `ADAPTER_LOAD` | 4 | yes | source status line and job annotation |
| `ADAPTER_ERROR` | 4 | yes | source status line and job annotation |
| `CONFIG_INVALID` | 2 | no | job annotation |
| `SAME_BRANCH` | 2 | no | job annotation |
| `STATE_INVALID` | 2 | no | job annotation |
| `STORE_FAILED` | 3 | no | job annotation |
| `NOTHING_COLLECTED` | 1 | no | job annotation |

A source-level code gives exit 0 or 4 only when at least one source returned an observation (a source that ends on a hard code keeps no observation, so for exit 0 that source may be the one with a soft code); when no source returned any observation, the run ends with `NOTHING_COLLECTED` (exit 1) and nothing is written.

### One row per result status

| Status | Effect on the run | In the numbers file |
|---|---|---|
| `ok` | none | `sources.<id>.status` is `ok`; its metrics appear |
| `partial` | none; not a hard failure | `partial`, with the soft code when there is one; the metrics it gave appear and the rest follow the keep rule |
| `skipped` | exit 4 only for `SECRET_MISSING`, `SECRET_REJECTED` and `UNSUPPORTED_VERSION`; otherwise none | `skipped` and its code; the metrics follow the keep rule |
| `failed` | exit 4 | `failed` and its code; the metrics follow the keep rule |

## Stability

| Member | Mark |
|---|---|
| numbers file `footfall.numbers.json`: its keys, `version` and the floor display | Stable |
| State `footfall.state.json`: `version`, `flips` and the optional `pending` | Stable |
| the flip rules and the keep rule | Stable |
| exit codes 0 to 4, the error-code rows and the result-status rows | Stable |
| the repair functions `forgetFlip` and `resetState` (consumers: the Action input `repair` and a library caller) | Stable |
| the store operations `readState`, `readNumbers`, `write` and the types `State`, `NumbersFile`, `WriteInput`, `Status`, `Entry`, `RunResult` (each has one consumer, `run` or the Action) | Stable |
| the Action inputs `config`, `branch`, `repair`, `posthog-key` | Stable |
| `run`, `createWriter`, `render`, `footer`, `mount`, `collectTotals` and `main` as library entry points | Stable |
| the default `show_at` values, the contributors count and the totals file | Stable |

The freeze rule is the one in `adapter.md`: one freeze covers both documents. After it, a change to a Stable member bumps its version and runs the contract-lock review again on this document, and an unknown major is skipped or halts.
