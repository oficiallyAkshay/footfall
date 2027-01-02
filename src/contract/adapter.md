# Adapter contract

This document is the adapter side of Footfall and the config schema. The output side (numbers file, State, store operations) is in `output.md`. Contract version: `1.7`.

## Version rule

Every version field is a string `major.minor`. The field the major check reads for an adapter is its own `api_version`. A higher or lower minor is accepted and unknown fields are ignored. Any other major, a missing version and an unreadable version stop that member. An adapter is skipped, and only that source: its code is `UNSUPPORTED_VERSION`, a hard failure that gives exit 4, and the other sources go on. A config halts the run before any call (`CONFIG_INVALID`, exit 2) and a State halts it the same way (`STATE_INVALID`, exit 2). The supported major is `1`. No two majors are supported side by side.

## Adapter file

A source names its adapter by a built-in id (`github`, `clonometer`, `json`, `ecosystems`, `posthog`) or by a relative file path that starts with `./` or `../` and stays inside the repository. The file has one default export:

```js
export default {
  api_version: '1.0',
  metrics: { 'name.metric': 'count' },          // or a function of the config slice, for the JSON address
  needs: {
    hosts: ['api.example.com'],                 // or a function of the config slice
    files: [],                                  // documentation only; file access is limited to the repository root
    secrets: [{ name: 'token', host: 'api.example.com', required: false /* , auth: 'bearer', env: 'INPUT_EXAMPLE' */ }],
  },
  async collect(ctx) { return { status: 'ok', observations: [] }; },
};
```

`collect` returns `{ status, observations, code? }` with status `ok` or `partial`. Only `partial` may carry a `code`, and only one of the codes that leave the run green (`RATE_LIMITED`, `TIMEOUT`, `NOT_FOUND`, `LEDGER_ABSENT`, `FILE_ABSENT`). Any other code on `partial`, and any code on `ok`, fails the source with `BAD_OBSERVATION`. It signals `skipped` and `failed` by throwing an `AdapterError` with a code from the error table whose `Scope` is `source`. A thrown code whose `Scope` is `run`, and any other thrown error, fails the source with `ADAPTER_ERROR`. Metric names are namespaced (`github.stars`): a namespaced name matches `^\w[\w-]*\.[\w.-]+$` (ASCII letters, digits and `_`; `-` after the first character; at least one dot, more allowed; letter case counts). Two sources may not emit one metric: the source that runs later fails with `BAD_OBSERVATION` (exit 4); the earlier source keeps its observations.

## Context

`collect` receives one context and nothing else.

| Member | Type | What it is |
|---|---|---|
| `config` | object | the source's config slice |
| `owners` | string[] | the owner's accounts (config `owner_accounts`, default the repository owner) |
| `isOwner` | `(login: string) => boolean` | true for an owner account; letter case is ignored, as GitHub logins are case-insensitive |
| `repository` | string | `owner/name` |
| `today` | string | the run date, `YYYY-MM-DD` |
| `secrets` | `{ [name]: string }` | the secrets the adapter declared and that are bound, by the config or by the adapter's `env` variable; absent when not bound |
| `http` | client | the only network path (typed operations below) |
| `files` | reader | read-only file access inside the repository root only; the store branch checkout cannot be read |
| `settings` | object | `clonometer_branch` and `clonometer_file` of the config, for the built-in `clonometer` adapter |
| `sleep` | `(ms) => Promise` | a pause the tests can replace |

There is no ledger reader in the context. The built-in `clonometer` adapter reads the ledger itself with `http.getJson` (see Built-in adapters); an adapter loaded by path that wants the clone numbers declares the host `raw.githubusercontent.com` and does the same.

## Typed operations

| Operation | Signature | Rule |
|---|---|---|
| `http.get` | `(url: string, opts?: { secret?: string, headers?: object, timeoutMs?: number }) => Promise<Response>` | https only; the host must be in `needs.hosts`; a redirect is followed only inside the same host (at most 5); the named secret is attached, in the scheme its declaration names (see Auth schemes), only to the host it is bound to |
| `http.post` | `(url: string, opts?: { secret?: string, headers?: object, body?: string, timeoutMs?: number }) => Promise<Response>` | like `get`, and a redirect is never followed: any redirect answer is `REDIRECT_FOREIGN`, so the body never leaves for another address |
| `http.getJson` | `(url, opts?) => Promise<any>` | like `get`; checks in this order: 429, or 403 with `x-ratelimit-remaining: 0`, is `RATE_LIMITED`; any other 401 or 403 is `SECRET_REJECTED` when the request named a secret and `BAD_RESPONSE` when it did not; 404 is `NOT_FOUND`; any other failure or an unreadable body is `BAD_RESPONSE`; an abort or a timeout of the request is `TIMEOUT`, and any other network failure (unknown host, refused connection, certificate error) is `BAD_RESPONSE` |
| `files.readText` | `(path: string) => Promise<string>` | read only; no absolute path, no `..`, no symlink out of the root (`PATH_ESCAPE`); an absent file is `FILE_ABSENT` |
| `files.readJson` | `(path: string) => Promise<any>` | like `readText`; a file that is not JSON is `BAD_RESPONSE` |

### Where a secret comes from

A secret declaration names the secret (`name`) and its host (`host`: a host name, or a function of the config slice, as `hosts` is). The config binds the secret to an environment variable in `secrets` (see Config schema). A declaration may also carry `env`, the name of the environment variable that holds the secret when the config binds none: the config then names no secret at all. A secret with `env` is read from that variable; a variable that is empty or absent skips the source with `SECRET_MISSING` when the declaration is `required`. The logger replaces the value of an `env` secret with `***` from the moment it is read, as it does for any bound secret.

`timeoutMs` in the options of `http.get` and `http.post` sets the wait for one answer in milliseconds (the default is 15000, or the `timeoutMs` option of `run` when it is given); a request that waits longer is `TIMEOUT`.

### Auth schemes

Version 1 carries the bearer token only: the header `authorization: Bearer <secret>`. A secret declaration may carry `auth: 'bearer'` or leave `auth` out. The secret goes only to the host in its declaration; a redirect to another host is refused, so the secret never leaves it.

Unsupported, and refused when the source runs (`ADAPTER_LOAD`): every other `auth` value, such as a named header or a header with a prefix (Discord's `Bot` scheme, `x-api-key`), a secret in the query string or the body, request signing, and any scheme that needs more than one header. A service that needs one of these cannot be carried by an adapter; it needs a change to the core.

The logger replaces every bound secret with `***` in every log line, status message and summary. A request line holds the host and path only.

## Observation

| Field | Type | Meaning |
|---|---|---|
| `metric` | string | namespaced name, declared in `metrics` |
| `value` | number or string | a non-negative number for `count`, a non-empty string for `label` |
| `kind` | `count` or `label` | any other kind fails the source with `BAD_KIND` |
| `as_of` | string | the date of the observation: a real day, `YYYY-MM-DD`, not after the run date |
| `bound` | `exact` or `lower` | `lower` when the number is a floor of the truth (a capped list, a search) |
| `scope` | string | what the number covers, in plain words |
| `owner_excluded` | boolean | `true` only when the adapter left the owner's accounts out; an aggregate that cannot (traffic, stars) is `false` |

A malformed observation fails the source with `BAD_OBSERVATION`.

## Result statuses

| Status | Meaning |
|---|---|
| `ok` | every call answered |
| `partial` | some metrics were collected and a soft failure (a rate limit, a timeout, not found) stopped the rest; not a hard failure |
| `skipped` | nothing collected, by design or by a soft cause |
| `failed` | nothing collected because the answer could not be trusted |

## Adapters on paper

Four shapes worked through the contract. Each member each one needs is in the context and the typed operations above; none is missing. The third row is a shape of its own (many pages or files reduced to one count); the fourth is carried when the push lands in a file, and not carried when it needs a listener.

| Shape | Example | Members it uses | How it fits |
|---|---|---|---|
| Poll | `github` | `http.getJson`, `needs.hosts`, an optional secret, `sleep` | several calls per run, one observation per metric; a rate limit gives `partial` with `RATE_LIMITED` |
| Bulk, one read | `clonometer` | `http.getJson`, `needs.hosts`, `settings` | one read of a file on another branch; an absent branch gives `LEDGER_ABSENT` |
| Paginated, multi-page or multi-file | release asset downloads (a list of releases read page by page and reduced to one count), or a sum over several report files whose paths the config slice names (the contract has no folder listing, so the adapter never lists a folder) | `http.getJson` once per page (the page number in the URL), or `files.readJson` once per named file; `needs.hosts` or the repository root; `sleep` between pages; `bound: 'lower'` and `scope` when a page cap stops the walk; `owner_excluded` and `isOwner` when it lists accounts; `today` for `as_of` | a rate limit or timeout on page 3 returns `partial` with the code and the pages read so far, as observations that are floors (`bound: 'lower'`); an absent named file gives `FILE_ABSENT`; a page that is not the expected shape gives `BAD_RESPONSE`; one source emits one total, so no per-page metric exists |
| Push, as a file | a telemetry inbox: a file another job writes into the repository | `files.readJson`, `today` for `as_of` | the other job pushes, Footfall reads the file at run time; an absent file gives `FILE_ABSENT`, a path outside the root gives `PATH_ESCAPE`. A source that needs Footfall itself to receive a push (a listener) is not carried: the run is a scheduled job with no listener |


## Error table

One row per code. `Log` is the level of the log line: `info` for a code that leaves the run green, `error` (a job annotation) for every other. `Scope` is how far a code reaches: `source` ends that source only and the other sources go on; `run` ends the whole run. `Exit` is the exit code the code causes (4 is a hard failure; 0 leaves the run green; 1, 2, 3 are run-level codes). `Attempts` is the number of tries the core counts for the source when the code is raised: 1 when the core has already taken one try (a request answered, a file path checked, an adapter result checked, which covers `PATH_ESCAPE`, `BAD_KIND` and `BAD_OBSERVATION`), 0 where the core refuses before it takes any try (a host, a URL, a secret, a version, an adapter load or a run-level check). A retry inside an adapter (the GitHub adapter retries code search once after a 429) or inside the writer (a push that is not a fast-forward, in `output.md`) is not counted here.

Whatever its code, in a run that writes the files, every source whose status is not `ok` also gets one warning line in the run log, `::warning::source <id>: <status> <code>`; a skipped source that leaves no entry in the numbers file (none kept from the previous file, none from this run) has `, no entry left` at the end of its line. The Action prints each as a job warning and writes it to the job summary. The exit code and the write do not change.

The `Status` column is the status when the code is raised as an error. A `partial` result that `collect` returns with one of the codes that leave the run green keeps the status `partial`, and the source is not skipped. Whether the run writes the files is the `Written` column of the matching table in `output.md`; the exit values of the two tables are the same. `STORE_FAILED` writes nothing, as the files go in one commit. A bad Action `repair` value is refused by the Action with exit 2: it is not an error code, so it has no row and gives no `RunResult`.

| Code | Action | Status | Log | Scope | Report | Exit | Attempts |
|---|---|---|---|---|---|---|---|
| `RATE_LIMITED` | skip the source | skipped | info | source | source status line | 0 | 1 |
| `TIMEOUT` | skip the source | skipped | info | source | source status line | 0 | 1 |
| `NOT_FOUND` | skip the source | skipped | info | source | source status line | 0 | 1 |
| `LEDGER_ABSENT` | skip the source (no ledger yet) | skipped | info | source | source status line | 0 | 1 |
| `FILE_ABSENT` | skip the source | skipped | info | source | source status line | 0 | 1 |
| `SECRET_MISSING` | skip the source | skipped | error | source | source status line and job annotation | 4 | 0 |
| `SECRET_REJECTED` | skip the source, no retry | skipped | error | source | source status line and job annotation | 4 | 1 |
| `UNSUPPORTED_VERSION` | skip the source | skipped | error | source | source status line and job annotation | 4 | 0 |
| `SCHEMA_CHANGED` | fail the source | failed | error | source | source status line and job annotation | 4 | 1 |
| `BAD_RESPONSE` | fail the source | failed | error | source | source status line and job annotation | 4 | 1 |
| `BAD_KIND` | fail the source | failed | error | source | source status line and job annotation | 4 | 1 |
| `BAD_OBSERVATION` | fail the source | failed | error | source | source status line and job annotation | 4 | 1 |
| `HOST_NOT_DECLARED` | refuse the request, fail the source | failed | error | source | source status line and job annotation | 4 | 0 |
| `INSECURE_URL` | refuse the request, fail the source | failed | error | source | source status line and job annotation | 4 | 0 |
| `REDIRECT_FOREIGN` | refuse the redirect, fail the source | failed | error | source | source status line and job annotation | 4 | 1 |
| `PATH_ESCAPE` | refuse the file, fail the source | failed | error | source | source status line and job annotation | 4 | 1 |
| `ADAPTER_LOAD` | fail the source | failed | error | source | source status line and job annotation | 4 | 0 |
| `ADAPTER_ERROR` | fail the source | failed | error | source | source status line and job annotation | 4 | 1 |
| `CONFIG_INVALID` | halt before any call | failed | error | run | job annotation | 2 | 0 |
| `SAME_BRANCH` | halt before any call | failed | error | run | job annotation | 2 | 0 |
| `STATE_INVALID` | halt before any call | failed | error | run | job annotation | 2 | 0 |
| `STORE_FAILED` | end the run, publish nothing more | failed | error | run | job annotation | 3 | 1 |
| `NOTHING_COLLECTED` | publish nothing | failed | error | run | job annotation | 1 | 0 |

A hard failure is any `failed` source, a skip for `UNSUPPORTED_VERSION`, and a skip for a secret that is absent (`SECRET_MISSING`: the config binds it, or the adapter marks it `required`) or rejected (`SECRET_REJECTED`). A rate limit, a timeout, an absent file and an absent ledger branch are not hard. A source that hits `SECRET_REJECTED` or any hard code ends at once; its other metrics are not kept.

## Exit codes

| Code | Meaning |
|---|---|
| 0 | ok |
| 1 | nothing collected; nothing is published |
| 2 | invalid input or state; the run stops before any call |
| 3 | store failure |
| 4 | published with hard failures; the run publishes what it has, then ends red |

When several apply, the most severe ends the run, in the order 2, 3, 1, 4, 0.

## Config schema

`footfall.config.json`, version `1.1`.

| Key | Type | Default | Meaning |
|---|---|---|---|
| `version` | string | required | `major.minor`, major `1` |
| `repository` | string | required | `owner/name` |
| `owner_accounts` | string[] | the repository owner | accounts left out of actor lists |
| `store_branch` | string | `footfall` | the branch that holds the numbers; the Action input `branch` overrides it; it may not be `main` (`CONFIG_INVALID`) or equal `clonometer_branch` (`SAME_BRANCH`), both checked after the override |
| `clonometer_branch` | string | `badges` | the Clonometer ledger branch; Footfall only reads it |
| `clonometer_file` | string | `clones.json` | the ledger file on that branch |
| `sources` | object[] | required, non-empty | see below |
| `shape` | string | detected | `library`, `skill`, `github-action`, `prompt-pack`, `template`, `cli` or `custom` (see Shapes and presets); any other value is `CONFIG_INVALID` |
| `order` | string[] | `[]` | namespaced metric names (`namespace.name`), each once, put ahead of the preset order among the real numbers and again among the floors (`output.md`, Numbers file); it orders only: it never adds a metric and never unhides one; anything else is `CONFIG_INVALID` |
| `metrics` | object | `{}` | per metric: `label` (display text, a non-empty string; any other value is `CONFIG_INVALID`; a `json` slice's `label` and `show_at` are checked when they are copied here (see JSON address)), `show_at` (whole number of 1 or more; the count threshold; default the per-metric default listed in `output.md`, else 10), `stale_after_days` (whole number of 1 or more; default 7); `metrics` or an entry of it that is not an object is `CONFIG_INVALID` |

A source: `{ "id": "gh", "adapter": "github", "config": {}, "secrets": { "token": "FOOTFALL_TOKEN" } }`. `id` is unique. `config` is the adapter's slice. `secrets` maps a declared secret name to the name of an environment variable. A declared secret whose variable is empty skips the source with `SECRET_MISSING`; an adapter that marks a secret `required` skips the same way when the config does not name it and its `env` variable, when it has one, is empty or absent.

Each of these is `CONFIG_INVALID` (exit 2, before any call): `sources` empty or not a list; a source `id` that is not unique or holds anything but letters, digits, `_`, `.` and `-`; an `adapter` that is neither a built-in id nor a path that starts with `./` or `../`; a `secrets` value that is not a string; a built-in adapter whose `check` refuses its slice (for `posthog`: no `product` or `project`, a `host` that is not an https address with no path, or a number with a bad `key` (`^[a-z][a-z0-9_]*$`), a repeated `key`, a `default_off` that is not a list of default keys, a `group` other than `usage`, `adoption` or `impact`, an `of` other than `events`, `installs`, `sum`, `max` or `latest`, a total with no `field`, `fields` on any but a `latest` number, or `installs` or `max` with `no_install_id`, or a `posthog` slice that has no number to read (`no_install_id` with no `numbers`), or any other fault of the product's fields, such as a `project` that is not a number or an `event` that is not an event name); and a `json` slice whose `metric` is not `namespace.name`, whose `kind` is not `count` or `label`, whose `path` is not a string, or that gives both or neither of `url` and `file`. `BAD_KIND` and `BAD_OBSERVATION` cover only what an adapter returns when it runs.

### Built-in adapters

| Adapter | Slice | Metrics |
|---|---|---|
| `github` | none; optional secret `token` for traffic | `github.stars`, `github.forks`, `github.watchers`, `github.contributors` (count); `github.releases`, `github.release_downloads` (count; the second only when a published release, not a draft, carries files); `github.references` (count, `lower`, from code search); `github.clones`, `github.page_views`, `github.unique_visitors` (count, 14 days, need `token`, owner visits included); `github.version`, `github.licence`, `github.last_commit` (label) |
| `clonometer` | none | `clonometer.clones_7d`, `clonometer.clones_total`, `clonometer.unique_cloners` (count; read from the ledger file on its own branch, never written: an absent branch is `LEDGER_ABSENT`; the integer `schema` 1 is accepted and any other value is `SCHEMA_CHANGED`; a non-numeric field is `BAD_RESPONSE`; a `BAD_RESPONSE` or `TIMEOUT` from the file host is read once more after a 5 second `sleep`, and a second one fails the read) |
| `json` | `url` or `file`, `path`, `metric`, `kind`, optional `label`, `show_at`, `scope` | the one metric named in `metric` |
| `posthog` | `product` (lowercase name, the value of the `product` property of its events), `project` (PostHog project number), and optional `numbers`, `default_off`, `host` (an https address with no path, default `https://us.posthog.com`), `no_install_id`, `untagged` and `daily_event`. The key is the Action input `posthog-key`, so the config names no secret (a config binding in `secrets` still wins) | The default set (count; see *The default product metrics* below; none when `no_install_id` is `true`): `posthog.installs_sending`, `posthog.active_installs`, `posthog.installs`, `posthog.users`, `posthog.wau` and `posthog.mau`; and, for each entry of `numbers`, `posthog.<group>.<key>` (count). A number is `{ key, group, event, of, field, all_time }`: `group` is `usage`, `adoption` or `impact`; `of` is `events` (how many were sent), `installs` (how many installs sent one; `event` may be left out) or, with a `field` (a property name; `latest` may take `fields`, a list, in its place), `sum`, `max` or `latest`. Each install gives one value, and the values are added up: `sum` adds the field over all time, `max` takes the highest over all time, and `latest` takes the newest value of the last 30 days. With `no_install_id` no value can be told apart by install, so `latest` adds the values of the newest day that holds the event. A count of events or installs is of the last 30 days unless it says `all_time`; a total ignores `all_time`. A total is rounded down to a whole count; a total that no event holds, or that is not a number of zero or more, is left out. Events with `is_test` true and events of other products are left out; with `untagged` set, an event with no `product` property counts when its name is the `daily_event` (default `daily`) or the `event` of a listed number. It reads the PostHog query API with `http.post` (60000 ms for each answer) and refuses the answer (`BAD_OBSERVATION`) when the numbers file would hold anything but whole counts of zero or more: an install id, an address or a place cannot reach it. A product with no events is `NOT_FOUND` (skipped): it gives no number, never a zero for no data. A `401` or `403` is `SECRET_REJECTED`, a `404` is `NOT_FOUND`, a `429` is `RATE_LIMITED`; an answer that comes too slowly is `TIMEOUT`, a redirect is `REDIRECT_FOREIGN`, and any other status, an unreadable answer or an answer with no result row is `BAD_RESPONSE`, and the read fails whole: the source is skipped or failed, and the numbers file keeps the entries that the keep rule of `output.md` keeps. `as_of` is the run date and the time of the product file is its midnight, so two runs on one day and one set of answers give the same numbers file and State. The metrics are never hidden by a shape |
| `ecosystems` | `registry` (for example `npmjs.org`), `package`, optional `repository` (`owner/name`: a package whose repository address is not that GitHub repository (an address that starts, after an optional `git+`, with `https://`, `http://`, `git://`, `ssh://git@` or `git@` and then the host `github.com` or `www.github.com`; letter case, a `.git` ending and anything after `owner/name` that starts with `/`, `?` or `#` are ignored), is `NOT_FOUND`) | `package.downloads` (`lower`), `package.dependent_repos`, `package.dependent_packages` (count); `package.latest_version` (label); read from packages.ecosyste.ms |

The `ecosystems` adapter needs all three counts (`package.downloads`, `package.dependent_repos`, `package.dependent_packages`). When any of them is missing or not a number it emits nothing, `package.latest_version` included: the code is `NOT_FOUND` (the numbers are not there yet) when the slice has `repository`, and `BAD_RESPONSE` when it does not.

The GitHub adapter leaves the owner's accounts out of `github.forks`, `github.contributors` and `github.references`, and bots (accounts of type `Bot`) out of `github.contributors`. It pauses 65 seconds and retries once when code search answers 429.

### JSON address (custom metrics, no code)

```json
{ "id": "news", "adapter": "json", "config": { "url": "https://example.com/stats.json", "path": "metrics.newsletter.subscribers", "metric": "custom.newsletter", "kind": "count", "label": "Newsletter", "show_at": 100 } }
```

`path` is dot-separated keys. Exactly one of `url` (https; its host is the one declared host) or `file` (inside the repository) is given. A `count` value must be a number; a `label` value must be a non-empty string. `label` and `show_at` are copied into the `metrics` entry of the metric key by key: a key that the entry already has is kept.

## Shapes and presets

The shape of a repository picks which metrics the bar shows and in what order. The config key `shape` wins. Without it the run detects the shape from the checked-out files only, never from the network. A run that passes the config and State checks logs `shape <name> (<reason>)`; the reason is plain words for a person and no part of the contract. The first row that holds wins.

| Shape | Holds when |
|---|---|
| `github-action` | `action.yml` or `action.yaml` at the root |
| `template` | `cookiecutter.json`, `copier.yml` or `copier.yaml` at the root |
| `cli` or `library` | a package manifest at the root with a name: `package.json`, `pyproject.toml` (`[project]` or `[tool.poetry]`) or `Cargo.toml` (`[package]`), taken in this order, published ones before private ones. `cli` when that manifest has a non-empty `bin` entry (`package.json`), an entry under one of the table headers `[project.scripts]`, `[project.gui-scripts]` or `[tool.poetry.scripts]` (an inline or dotted `scripts` key is not read), or a `[[bin]]` table or `src/main.rs` (Cargo); else `library`. A private manifest (`"private": true`, `publish = false`) counts only when it declares a command |
| `skill` | `SKILL.md` at the root or in `skills/<name>/`, and no non-empty `prompts/` folder |
| `prompt-pack` | a non-empty `prompts/` folder, and no skill file |
| `custom` | no row above, or both a skill file and a non-empty `prompts/` folder; the run goes on |

A preset is the file `src/presets/<shape>.js`. It exports `groups` (below), `rank` (the place of its rule in the table above; the lowest rank is asked first) and `detect`, the function that returns the reason when the repository has the shape. A new shape is one new file. The files ship with Footfall and are not read from the repository it counts, so they carry no version field and no rule for a bad one. Until the first release a change to them needs no bump (see Stability).

| Key | Type | Meaning |
|---|---|---|
| `groups` | { `source`: string, `metrics`: string[] }[] | the metrics the shape lists, in display order. `source` is `github`, `releases`, `code-search`, `clonometer`, `registry` or `json`; it names the group and changes nothing, except `json`. The `json` group lists no name: it stands, at its place in the order, for the metric of every `json` source the config names, in config order. Of the shapes, only `library` and `cli` have `registry` |

A preset chooses and orders; it never changes the flip rules and holds no threshold: every shape uses the default `show_at` values of `output.md`, defined once in `src/core/contract.js`. A metric of a `github`, `clonometer` or `ecosystems` source that the shape does not list stays in the numbers file marked `hidden`, and its flip date stays in State. A metric of a `json` source, of a `posthog` source or of an adapter loaded by path is never hidden. `custom` hides nothing.

What the repository holds now turns metrics on; no date does. In a `library` or `cli` with a published manifest and no `ecosystems` source in the config, the run adds the source `footfall-package` (adapter `ecosystems`; the registry `npmjs.org`, `pypi.org` or `crates.io` from the manifest kind; the name from the first published manifest; `repository` set). It runs last, and not at all when another source already gave a `package.` metric or a source has that id. Release downloads turn on when a published release carries files (see Built-in adapters).

## Flip rules

A `count` under `show_at` becomes the floor `< N`, with no value. A zero is the floor. At or over `show_at` on two runs with different dates (output.md gives the exceptions) the real number shows and `flipped_at` is saved; later runs show the real number even if the count falls. A `label` has no threshold. A metric is fresh while `as_of` is at most `stale_after_days` before the run date.

## Stability

| Member | Mark |
|---|---|
| config file `footfall.config.json` and its schema, the `shape` names included | Stable |
| the preset files, their format and the shape detection rules (consumers: `run` and the writer) | Stable |
| exit codes 0 to 4 and their order | Stable |
| kinds `count` and `label` | Stable |
| the version format `major.minor` | Stable |
| the store branch name and the Action input `branch` that overrides it | Stable |
| adapter file, context, typed operations, observation fields, result statuses and the error table | Stable |
| the `auth` member of a secret declaration (version 1: `'bearer'` only) | Stable |
| the `env` member of a secret declaration and the `timeoutMs` option of `http.get` and `http.post` | Stable |

The freeze rule: one freeze covers this document and `output.md` together, and it passes when the contract-lock review finds no major in either. Before the freeze each document changes in its own ticket. After it, a change to a Stable member bumps its version and runs the review again on the changed document, and an unknown major is skipped or halts: no two majors are supported side by side. The version bumped is the contract version at the top of the changed document, and also the version field of a file whose keys or key meanings change. Before the first release the bump is a minor one, a new default or a new refusal included. A new error code is a minor change: the `code` in the numbers file is information only, and a reader ignores a code it does not know.

## Handoff to the writer

`run` loads the writer from `src/output/index.js`. The writer exports `readState(branch)` (the previous State, or `null` on a first run), optionally `readNumbers(branch)` (the previous numbers file, or `null`; `run` uses it to tell a first run from a later one) and `write({ date, config, view, statuses, entries, state })`, which returns the skipped sources that left no entry in the file it wrote. The entries already carry the flip result: a floor has no `value`. State read by `run` is `{ version, flips: { metric: 'YYYY-MM-DD' }, pending?: { metric: 'YYYY-MM-DD' } }`; `run` always passes the resolved store branch (config `store_branch` after the `branch` override) to `readState` and `readNumbers`, and `write` goes to that same branch; `run` halts with exit 2 on a State of another major. The numbers file, State and store operations are defined in `output.md`.

### The default product metrics

A `posthog` source whose events carry an install id emits these six numbers with no `numbers` entry. Each has one name, one label, one scope and one counting rule. An *install* is one install id (`distinct_id`) that sent the daily event (`daily_event`, default `daily`): one copy of the product. A *user* is one person (`person_id`, the PostHog person that the ids of one human merge into) behind any event of the product: one person can run many installs, so users are not installs. Events with `is_test` true and events of other products are left out from every count.

| Metric | Label | Counts |
|---|---|---|
| `posthog.installs` | Installs, all time | distinct install ids that sent the daily event, at any time |
| `posthog.users` | Users, all time | distinct people that sent any event, at any time |
| `posthog.wau` | Weekly active users | distinct people that sent any event in the last 7 days |
| `posthog.mau` | Monthly active users | distinct people that sent any event in the last 30 days |
| `posthog.active_installs` | Active installs, 7 days | distinct install ids that sent any event in the last 7 days |
| `posthog.installs_sending` | Installs sending, 30 days | distinct install ids that sent any event in the last 30 days |

A repository adds its own numbers on top (`numbers`), renames a label with `metrics.<name>.label`, and turns a default off with `default_off`, a list of the last parts of the names above (`["mau", "installs_sending"]`). All six are counts, so the floor and flip rules of `output.md` apply to each. A default the events cannot support is left out, never shown as zero: with `no_install_id` true none of the six is read (no id can be told apart, so no install, user or active count is true), and `installs`, `users`, `wau` and `mau` are left out when their count is 0, for example when the product sends no daily event. The four counts of installs-all-time, users, WAU and MAU are read with one more query of the source; with all four in `default_off` that query is not sent.
