"""Build the example ZIPs from the repository root with Python 3 and Go."""
import json
import os
from pathlib import Path
import subprocess
import tempfile
import zipfile

HERE = Path(__file__).resolve().parent
OUT = HERE.parent / "build" / "extensions-v5"


def build(folder):
    manifest = json.loads((folder / "manifest.json").read_text(encoding="utf-8"))
    if manifest["api"] != 5 or manifest["id"] != folder.name:
        raise ValueError(f"Unexpected API or package name in {folder}")
    package = OUT / (manifest["id"] + ".zip")
    with tempfile.TemporaryDirectory() as tmp:
        wasm = Path(tmp) / "main.wasm"
        if "backend" in manifest:
            subprocess.run(
                ["go", "build", "-buildmode=c-shared", "-trimpath", "-buildvcs=false",
                 "-ldflags=-s -w", "-o", str(wasm), "."],
                cwd=folder, check=True,
                env=dict(os.environ, GOOS="wasip1", GOARCH="wasm", CGO_ENABLED="0"),
            )
        views = manifest["views"]
        scripts = {views["entry"]} if views.get("entry") else set()
        for card in views.get("recommendations", []):
            predicate = card.get("predicate", {})
            if predicate.get("kind") == "js":
                scripts.add(predicate["entry"])
        if not scripts <= {"main.js", "predicate.js"}:
            raise ValueError(f"Unexpected script in {folder}")
        files = [folder / "manifest.json", *(folder / name for name in sorted(scripts))]
        if wasm.exists():
            files.append(wasm)
        with zipfile.ZipFile(package, "w") as archive:
            for file in files:
                archive.writestr(zipfile.ZipInfo(file.name), file.read_bytes(),
                                 compress_type=zipfile.ZIP_DEFLATED)
    print(package.relative_to(HERE.parent))


if __name__ == "__main__":
    OUT.mkdir(parents=True, exist_ok=True)
    for manifest in sorted(HERE.glob("*/manifest.json")):
        build(manifest.parent)
