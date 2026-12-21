"""Exercise the API 4 ZIPs with the sibling Coddy checkout's internal loader."""

import os
from pathlib import Path
import shutil
import subprocess
import tempfile


HERE = Path(__file__).resolve().parent
HOST = HERE.parent.parent / "coddy-agent"


def main():
    # Go permits imports from internal/ only inside the host module.
    with tempfile.TemporaryDirectory(prefix="v4-test-", dir=HOST) as work:
        shutil.copyfile(HERE / "testdata/examples_test.go", Path(work) / "examples_test.go")
        subprocess.run(
            ["go", "test", "-count=1", "-v", "./" + Path(work).name],
            cwd=HOST, check=True,
            env=dict(os.environ, GOWORK="off",
                     CODDY_EXAMPLE_DIR=str(HERE.parent / "build/extensions-v4"),
                     CODDY_MANIFEST_SCHEMA=str(HERE.parent / "manifest.schema.json")),
        )


if __name__ == "__main__":
    main()
