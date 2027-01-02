# Contributing

Thank you for helping. Open an issue before a large change, so we can agree on it first.

## Set up

Footfall needs Node 22 or later and has no runtime dependencies.

```
npm run lint
node --test path/to/the.test.js
```

CI runs the full suite on every pull request. A change runs lint and the test file it adds or edits, and does not run the full suite on your machine.

## Make a change

- Keep a change small and aimed at one outcome.
- Add a change file under `.shipsheet/changes/` to each pull request that changes a file users run. Shipsheet writes the release notes from these files, and its check fails the pull request without one. The fields are in the Shipsheet change file reference.
- Add or update a test for each change in behaviour. Do not edit a test only to make it pass.
- The changed-line rule: on a pull request, CI fails when a changed line of a `.js` file under `src/` is not run by any test. `src/action.js` and `src/widget/shell.js` are exempt.
- The output rules are in `src/contract/output.md` and the adapter rules in `src/contract/adapter.md`. A change to either needs an issue first.
- A change to a pin must show the old commit inside the new one: run `git merge-base --is-ancestor <old commit> <new commit>` and say in the pull request that it passed.
- Never put a token, key or private address in a file, a commit or an issue.

## Pull requests

Describe what changed and why in plain words. Until Shipsheet reads change files in releases, the pull request description also carries the same kind, title and note as its change file, as `Kind:`, `Title:` and `Note:` lines. A change file that a release must pick up by itself names its pull request with `pull: <number>`. A pull request needs the checks in `.github/workflows/ci.yml`, `.github/workflows/repo-checks.yml` and `.github/workflows/shipsheet.yml` (the Shipsheet check) to pass before it merges. In the second, zizmor, actionlint, Spillproof, osv-scanner, lychee and knip block the merge; jscpd and agnix only warn.

By contributing you agree that your work is under the MIT licence in `LICENSE`.
