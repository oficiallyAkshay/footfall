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
- `installs_sending` is the installs of the last `window_days` days, `active_installs` those of the last 7 days.
- A daily event read also adds `diag_schema` and `diag_extra_fields`.
- Every number is a whole count of zero or more. A number that no event holds yet is left out, never written as 0.
- `daily_reports`, `engine_starts` and `installs_reporting` count the last 30 days. Every other number is over all time, as far back as the events are kept, except `tickets_open`, `outcomes_open`, `pools` and `keys`: the newest value of each install seen in the last 30 days, added up.
- No sum is held back for resting on few installs: product files have no small-group limit. The thresholds in `src/contract/output.md` apply to the other files.
- A new install id (sharing turned off and on again) counts as a new install, so a running total can then be added twice.

## Keys of each product

How a field is totalled: **sum** adds the amounts of each day; **max** takes the highest running total of each install; **latest** takes the newest value of each install. The installs are then added up. Where **latest** names several fields, they are added from that one event: a missing field counts as nothing, and with none of them there is no value.

| Product | Key | From the event field | How |
|---|---|---|---|
| all four that send | `usage.daily_reports` | the daily event | events |
| all four that send | `adoption.installs_reporting` | the daily event | installs, 30 days |
| all four that send | `adoption.unique_users` | any event of the product | installs, all time |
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
| swarmjanitor | `usage.runs` | `usage_daily` `runs` | sum |
| swarmjanitor | `impact.hot_spells_ended` | `usage_daily` `hot_spells_ended` | sum |
| swarmjanitor | `usage.engine_starts` | `engine_started` | events |
| poolshark | `impact.credit_used_usd` | `daily_report` `credit_used_usd`, rounded down to whole dollars. The field is the spend since the oldest of the last three monthly grants, so the highest value is less than the all-time spend | max |
| poolshark | `usage.pools` | `daily_report` `pools` | latest |
| poolshark | `usage.keys` | `daily_report` `keys` | latest |

The events of outcome-factory and ensemble carry no `product` property, so `"untagged": true` in the config reads them by their event names.

## Numbers a website shows that no product sends

The website reads these keys, and no file holds them until a product sends the number.

| Website | Number |
|---|---|
| ensemble | `usage.sessions`: sessions used over all time. `sessions_used` counts the sessions of one day, so adding days counts a session again. |
| swarmjanitor | `impact.gb_saved`: disk space freed. |
| swarmjanitor | `impact.agents_run`: agents run. The field `agents_run` counts acts done on leftover items, not agents. |
| swarmjanitor | `impact.fleet_size_supported`: the biggest fleet of agents. `fleet_size_max` counts processes, not agents. |
| spillproof | `impact.found`, `impact.fixed`, `impact.open`, `usage.checks`, `adoption.repos`, `installs_sending`: spillproof sends nothing, so its file says "no data yet". |
