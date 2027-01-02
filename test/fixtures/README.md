# Fixtures

Every file here is public data or hand-written.

| File | Source | How made |
|---|---|---|
| `clonometer-clones.json` | the public Clonometer numbers file of oficiallyAkshay/clonometer | fetched without a token |
| `repository.json` | GitHub repository payload of oficiallyAkshay/clonometer | fetched without a token |
| `forks.json` | GitHub forks list of oficiallyAkshay/ensemble | fetched without a token; the one fork owner login is replaced by `forker-one`; `ssh_url` keys are removed |
| `releases.json` | GitHub releases list of oficiallyAkshay/clonometer | fetched without a token |
| `code-search.json` | GitHub code search response for the query `"oficiallyAkshay/clonometer" path:.github/workflows`, recorded with the job's own token | the items keep only name, path and repository owner; third-party logins and repository names are replaced by `referrer-N` |
| `footfall-numbers.json` | the public numbers file on the `footfall` branch of oficiallyAkshay/footfall, 2026-12-22 | read from the branch without a token |
| `npm-downloads.json`, `discord-invite.json`, `telemetry.json`, `json-document.json`, `releases-page-1.json`, `releases-page-2.json`, `LICENSE-sample.txt` | paper adapters | hand-written from each documented shape |
| `posthog-answers.json` | the PostHog query answers for a normal product, one with no install id and one with no events | hand-written in the shape of the PostHog query API answer, with made-up counts |
| `impact-numbers.json` | a numbers file with the three product groups (usage, adoption, impact), one floor and one metric of no group, for the impact cards and section tests | hand-written in the shape of the numbers file, with made-up counts |

`token-matrix.md` records which calls need a secret.

No file was fetched with the owner's token.
