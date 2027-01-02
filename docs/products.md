# Product files

`scripts/products.mjs` writes `products/<name>.json` on the `footfall` branch once a day (`src/products.js`, `products.config.json`). The product websites read these files.

## Shape

```json
{
  "version": "1.0",
  "product": "<name>",
  "generated": "2026-01-01T00:00:00.000Z",
  "status": "ok",
  "window_days": 30,
  "installs_sending": 0,
  "active_installs": 0,
  "usage": {},
  "adoption": {},
  "impact": {}
}
```

- With no events the file holds `version`, `product`, `generated` and `"status": "no data yet"` only.
- `installs_sending` is the installs of the last `window_days` days, `active_installs` those of the last 7 days. A product whose events carry no install id (spillproof) has neither.
- A read of the newest report event also adds `diag_schema` and `diag_extra_fields`.
- Every number is a whole count of zero or more. A total that no event holds yet is left out, never written as 0. A count of events or installs can be 0.
- `daily_reports`, `engine_starts` and `installs_reporting` count the last 30 days. `daily_reports` counts report events, which swarmjanitor sends hourly, so it is not a count of days. Every other number is over all time, as far back as the events are kept, except `tickets_open`, `outcomes_open`, `pools` and `keys`: the newest value of each install seen in the last 30 days, added up. spillproof's `open_leaks` and `repos_protected` are covered below.
- No sum is held back for resting on few installs: product files have no small-group limit. The thresholds in `src/contract/output.md` apply to the other files.
- A new install id (sharing turned off and on again) counts as a new install, so a running total can then be added twice.

## Keys of each product

How a field is totalled: **sum** adds the amounts of each report; **max** takes the highest running total of each install; **latest** takes the newest value of each install. The installs are then added up. Where **latest** names several fields, they are added from that one event: a missing field counts as nothing, and with none of them there is no value.

The report event (`daily_event` in the config) is `daily_usage` for outcome-factory, `daily_summary` for ensemble, `usage_hourly` for swarmjanitor, `daily_report` for poolshark and `daily` for spillproof.

Every spillproof event has a new random id, so installs are never counted by id (`"no_install_id": true`). `installs` counts `installed` events. `open_leaks` and `repos_protected` add up the values in the `daily` events of the newest day that holds the event, taking each install to send at most one a day; an install that sent none that day is not in them. The newest day may be a partial day (today so far), so the number can rise during the day as more installs report.

| Product | Key | From the event field | How |
|---|---|---|---|
| all but spillproof | `usage.daily_reports` | the report event | events |
| all but spillproof | `adoption.installs_reporting` | the report event | installs, 30 days |
| all but spillproof | `adoption.unique_users` | any event of the product | installs, all time |
| outcome-factory | `impact.tickets_done` | `daily_usage` `totals.tickets.done` | max |
| outcome-factory | `impact.outcomes_done` | `daily_usage` `outcomes.done` | max |
| outcome-factory | `usage.pull_requests` | `daily_usage` `pull_requests.opened` | max |
| outcome-factory | `usage.runs_total` | `daily_usage` `totals.runs.total` | max |
| outcome-factory | `usage.runs_failed` | `daily_usage` `totals.runs.failed` | max |
| outcome-factory | `usage.tickets_open` | `daily_usage` `tickets.by_stage.new`, `.ready`, `.running`, `.waiting` | latest |
| outcome-factory | `usage.outcomes_open` | `daily_usage` `outcomes.open` | latest |
| ensemble | `usage.messages_sent` | `daily_summary` `sends_by_thumbs_up` | sum |
| ensemble | `usage.minutes_talked` | `daily_summary` `narrated_minutes` | sum |
| ensemble | `usage.active_minutes` | `daily_summary` `active_minutes` | sum |
| ensemble | `usage.sessions` | `daily_summary` `sessions_used` | sum |
| swarmjanitor | `usage.runs` | `usage_hourly` `runs` | sum |
| swarmjanitor | `impact.hot_spells_ended` | `usage_hourly` `hot_spells_ended` | sum |
| swarmjanitor | `impact.agents_run` | `usage_hourly` `agents_run` | sum |
| swarmjanitor | `impact.fleet_size_supported` | `usage_hourly` `fleet_size_max` | max |
| swarmjanitor | `impact.gb_saved` | `usage_hourly` `gb_freed` | sum |
| swarmjanitor | `usage.engine_starts` | `engine_started` | events |
| poolshark | `impact.credit_used_usd` | `daily_report` `credit_used_usd`, rounded down to whole dollars. The field is the spend since the oldest of the last three monthly grants, so the highest value is less than the all-time spend | max |
| poolshark | `usage.pools` | `daily_report` `pools` | latest |
| poolshark | `usage.keys` | `daily_report` `keys` | latest |
| spillproof | `adoption.installs` | `installed` | events, all time |
| spillproof | `usage.runs` | `daily` `runs` | sum |
| spillproof | `impact.finds` | `daily` `finds` | sum |
| spillproof | `impact.fixed` | `daily` `fixed` | sum |
| spillproof | `impact.open_leaks` | `daily` `open_leaks` | latest, the newest day that holds the event |
| spillproof | `adoption.repos_protected` | `daily` `repos_protected` | latest, the newest day that holds the event |

The events of outcome-factory and ensemble carry no `product` property, so `"untagged": true` in the config reads them by their event names.

## Numbers a website reads that no file holds

The website reads these keys, and no file holds them under that name.

| Website | Number |
|---|---|
| spillproof | `impact.found`, `impact.open`, `usage.checks`, `adoption.repos`, `installs_sending`: the file gives these counts as `impact.finds`, `impact.open_leaks`, `usage.runs`, `adoption.repos_protected` and `adoption.installs`. |

## The daily drill

`.github/workflows/planted.yml` runs once a day (`scripts/planted.mjs`, `src/planted.js`). It runs the posthog adapter against 12 planted answers: an install id, an e-mail, an address, a place, a path, a free-text value, an unknown key, a negative, a fraction, a count under its floor, a test event and another product's event. It writes `status/planted.json` on the `footfall` branch: `{ "writtenAt": "<time>", "items": [{ "name": "<item>", "ok": true }] }`, with exactly those 12 names. `ok` is `false` when the planted value reached the file. A run that fails writes `ok: false` for every item, and a reader counts a missing item as published, so also `false`.
