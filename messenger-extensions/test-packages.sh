#!/usr/bin/env bash
set -euo pipefail
root="$(cd "$(dirname "$0")/.." && pwd)"
export PACKAGE_DIR="$root/build/messenger-extensions"
cd "$root/../coddy-agent"
# Go only allows the host module to import its internal package loader.
dir=$(mktemp -d ./messenger-test-XXXXXXXX)
trap 'rm -rf -- "$dir"' EXIT
cp "$root/messenger-extensions/testdata/packages_test.go" "$dir/"
go test -count=1 -v "$dir"
