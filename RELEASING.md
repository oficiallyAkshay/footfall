# Releasing Footfall

Footfall ships no package. A release is a tag and a GitHub release. Nothing is sent to npm or any other registry.

## How a release is made

1. Open the Actions tab, choose the `release` workflow and run it by hand with the version, for example `v1.0.0`. Nothing else starts it.
2. The workflow (`.github/workflows/release.yml`) uses only the built-in `GITHUB_TOKEN`. It creates the tag at the commit it ran on and a GitHub release with generated notes, then starts the `pages` workflow on `main`, which deploys the site. Its job runs only on `main`: a run started from any other branch does nothing. It also stops when the version does not look like `v1.0.0`, or when that tag already sits on another commit.

## How people use a release

Users reference the Action by the full commit of the release, not by the tag name:

```yaml
- uses: oficiallyAkshay/footfall@<full commit of the release>
```

The release page names that commit.

## Rules

- No `npm publish`, and no secret other than `GITHUB_TOKEN`.
- Every action in a workflow is pinned to a full commit.
- Read `.github/workflows/release.yml` before a release: it must hold no `npm publish`, no secret other than `GITHUB_TOKEN`, and only actions pinned to a full commit.
