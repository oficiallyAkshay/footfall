# Token matrix

Recorded 2026-11-02 by one `workflow_dispatch` run in this private repository. The job used its own `GITHUB_TOKEN` with the default `contents: read` permission, except where a row says otherwise. The default workflow permission of this repository is `read`.

| Call | Result with the job's own token | Needs a secret |
|---|---|---|
| Repository payload, a public repository | works (200) | no |
| Repository payload, this private repository | works (200) | no |
| Forks list, a public repository | works (200) | no |
| Releases list, a public repository | works (200) | no |
| Stargazers with `starred_at`, a public repository | refused (403, "Resource not accessible by integration") | yes |
| Traffic clones, a public repository the job does not own | refused (403, same message) | yes |
| Traffic clones, this repository | refused (403, same message) | yes |
| Code search | works (200) with the job's token; not measured without a token | yes |
| Dependents page (HTML), no token | works (200) | no |
| Raw ledger file, no token | works (200) | no |
| Rate limit, job token | core 5000 per hour, search 30 per minute | no |

Notes:

- Code search answered 429 once when it was called twice in a row. A pause of 65 seconds before the call returned 200. An adapter must space its search calls.
- Stargazer dates and traffic need a token with more rights than the job token has. A source that needs them declares its secret.
- The recorded code search response is in `code-search.json`. Every hit was a repository of the owner, so the first run has no outside reference.

Push test under this repository's ruleset:

| Push | Permission | Result |
|---|---|---|
| To a branch other than `main` | `contents: read` | refused |
| To a branch other than `main` | `contents: write` | ok |
| To `main` | `contents: write` | refused (the ruleset requires a pull request) |

A store branch on this repository therefore needs `contents: write` in its job, and it must never be `main`.
