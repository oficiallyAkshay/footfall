# Contributing

Thank you for helping. Open an issue before a large change, so we can agree on it first.

## Set up

Footfall needs Node 22 or later and has no runtime dependencies.

```
node --test
npm run lint
```

## Make a change

- Keep a change small and aimed at one outcome.
- Add or update a test for each change in behaviour. Do not edit a test only to make it pass.
- The output rules are in `src/contract/output.md` and the adapter rules in `src/contract/adapter.md`. A change to either needs an issue first.
- Never put a token, key or private address in a file, a commit or an issue.

## Pull requests

Describe what changed and why in plain words. A pull request needs the checks in `.github/workflows/ci.yml` to pass before it merges.

By contributing you agree that your work is under the MIT licence in `LICENSE`.
