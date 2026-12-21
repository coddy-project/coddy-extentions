#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
out=build/extensions/notes-tasks
mkdir -p "$out"
node_modules/.bin/esbuild notes-tasks/main.js --bundle --format=esm --platform=browser --outfile="$out/main.js"
cp notes-tasks/{manifest.json,style.css} "$out/"
cp node_modules/marked/LICENSE "$out/marked-license.txt"
cp node_modules/dompurify/LICENSE "$out/dompurify-license.txt"
cd "$out"
python3 -m zipfile -c ../notes-tasks.zip manifest.json main.js style.css marked-license.txt dompurify-license.txt
