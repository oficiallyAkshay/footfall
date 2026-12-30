#!/bin/sh
# Save the product files of a store clone to the footfall branch.
# Usage: save-store.sh <store folder> <remote address>
# One commit when a file changed. When the branch moved since the clone, the commit is put on the
# new tip and pushed once more. A conflict or a second refusal exits non-zero and pushes nothing.
set -eu
store=$1
url=$2
cd "$store"
git add products posthog-coverage.json
if git diff --cached --quiet; then echo "no change"; exit 0; fi
git -c user.name=footfall -c user.email=footfall@users.noreply.github.com commit --quiet -m "Product numbers $(date -u +%Y-%m-%dT%H:%MZ)"
if ! git push --quiet "$url" HEAD:refs/heads/footfall; then
  # the branch moved since the clone: put the commit on its new tip and push once more
  git fetch --quiet --depth 1 "$url" footfall
  if ! git -c user.name=footfall -c user.email=footfall@users.noreply.github.com rebase --quiet --onto FETCH_HEAD HEAD~1; then
    git rebase --abort || true
    echo "the commit conflicts with the moved branch" >&2
    exit 1
  fi
  git push --quiet "$url" HEAD:refs/heads/footfall
fi
