#!/usr/bin/env bash
set -euo pipefail

root="$(cd "$(dirname "$0")/.." && pwd)"
out="$root/build/messenger-extensions"
python="${PYTHON:-python3}"
mkdir -p "$out"

packages=("$@")
if [ "${#packages[@]}" -eq 0 ]; then
  packages=(max yandex vkteams viber express express-botx bitrix24 command-example)
fi

for name in "${packages[@]}"; do
  echo "building $name"
  pkg="$root/messenger-extensions/$name"
  stage="$out/$name"
  mkdir -p "$stage"
  (
    cd "$pkg"
    GOOS=wasip1 GOARCH=wasm CGO_ENABLED=0 GOWORK=off GOFLAGS= \
      go build -buildmode=c-shared -ldflags="-s -w" -o "$stage/backend.wasm" .
  )
  cp "$pkg/manifest.json" "$stage/manifest.json"
  assets=(manifest.json backend.wasm)
  if [ -f "$pkg/mincifry-root.crt" ]; then
    cp "$pkg/mincifry-root.crt" "$stage/mincifry-root.crt"
    assets+=(mincifry-root.crt)
  fi
  (
    cd "$stage"
    "$python" -m zipfile -c "../$name.zip" "${assets[@]}"
  )
done

echo "packages are in $out"
