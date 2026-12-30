#!/bin/sh
# Save the product files of a store clone to the footfall branch.
# Usage: save-store.sh <store folder> <remote address>
# The store writer (src/output) makes one commit and retries once on a moved branch; see scripts/save-products.mjs.
set -eu
exec node "$(dirname "$0")/save-products.mjs" "$@"
