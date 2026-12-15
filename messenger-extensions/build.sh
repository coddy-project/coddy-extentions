#!/usr/bin/env bash
set -euo pipefail

root="$(cd "$(dirname "$0")/.." && pwd)"
out="$root/build/messenger-extensions"
python="${PYTHON:-python3}"
mkdir -p "$out"

supported=(max yandex vkteams viber express express-botx bitrix24 command-example)
packages=("$@")
if [ "${#packages[@]}" -eq 0 ]; then
  packages=("${supported[@]}")
fi

for name in "${packages[@]}"; do
  if [[ ! "$name" =~ ^[a-z0-9-]+$ || " ${supported[*]} " != *" $name "* ]]; then
    echo "Unknown messenger package: $name" >&2
    exit 1
  fi
  echo "building $name"
  pkg="$root/messenger-extensions/$name"
  stage="$out/$name"
  mkdir -p "$stage"
  (
    cd "$pkg"
    GOOS=wasip1 GOARCH=wasm CGO_ENABLED=0 GOWORK=off GOFLAGS= \
      go build -trimpath -buildvcs=false -buildmode=c-shared -ldflags="-s -w" -o "$stage/backend.wasm" .
  )
  cp "$pkg/manifest.json" "$stage/manifest.json"
  assets=(manifest.json backend.wasm)
  if [ -f "$pkg/mincifry-root.crt" ]; then
    cp "$pkg/mincifry-root.crt" "$stage/mincifry-root.crt"
    assets+=(mincifry-root.crt)
  fi
  (
    cd "$stage"
    # The host approves the ZIP digest, so timestamps must not change it.
    "$python" - "../$name.zip" "${assets[@]}" <<'PYTHON'
import sys
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo

with ZipFile(sys.argv[1], "w") as archive:
    for name in sys.argv[2:]:
        archive.writestr(ZipInfo(name), Path(name).read_bytes(), ZIP_DEFLATED)
PYTHON
  )
done

echo "packages are in $out"
