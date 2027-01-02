# Releasing Footfall

Footfall ships no package. A release is a tag and a GitHub release. Nothing is sent to npm or any other registry.

## How a release is made

No release waits for a schedule and no person raises a version. Each pull request decides whether it is a release, and the merge cuts it.

1. A file users run is one the Action loads: `action.yml`, `src/action.js`, `src/run.js`, `src/products.js` and the files under `src/adapters/`, `src/core/`, `src/output/`, `src/presets/` and `src/widget/` (the README tells users to load or copy the widget). `src/totals.js` and `src/contract/` are never run by users, so they are not release code. A pull request that changes one of them, compared with the newest release tag, is a release. A pull request that changes only words, tests or workflow files is not.
2. Every pull request runs one job, `release due` (`.github/workflows/release-due.yml`). It prints a note when the pull request is a release and none when it is not. It needs no write access and is not a required check.
3. A push to `main` starts the `release` workflow (`.github/workflows/release.yml`). It makes the same decision with the same code (`scripts/release-due.mjs`). When a release is due, Shipsheet creates the tag and the GitHub release, with notes made from the change files under `.shipsheet/changes/`, then the workflow starts the `pages` workflow on `main`, which deploys the site. The version is the newest release tag with its patch number raised by one.
4. Two merges close together never overlap: runs go one at a time. A later run compares with the newest release tag, so it covers what an earlier run missed, and a repeated run at a released commit does nothing.
5. A start by hand stays possible: run the `release` workflow from the Actions tab. Leave the version empty to release only when a release is due. A version given by hand makes a release due, and Shipsheet sets the version.

The workflow uses only the built-in `GITHUB_TOKEN`. Its job runs only on `main`: a run started from any other branch does nothing. It also stops when a given version does not look like `v1.0.0`, or when that tag already sits on another commit.

## How people use a release

Users reference the Action by the full commit of the release, not by the tag name:

```yaml
- uses: oficiallyAkshay/footfall@<full commit of the release>
```

The release page names that commit: the notes name that commit. A pull request that changes a file users run adds a change file, and the `shipsheet` check fails it without one.

## Rules

- No `npm publish`, and no secret other than `GITHUB_TOKEN`.
- Every action in a workflow is pinned to a full commit.
- Read `.github/workflows/release.yml` before a release: it must hold no `npm publish`, no secret other than `GITHUB_TOKEN`, and only actions pinned to a full commit.
