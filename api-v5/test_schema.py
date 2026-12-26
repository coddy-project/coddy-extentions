"""Check every portable manifest and exercise invalid variants in CI."""
import json
from pathlib import Path
from unittest import TestCase, main

from jsonschema import Draft202012Validator

HERE = Path(__file__).resolve().parent
SCHEMA = Draft202012Validator(json.loads((HERE.parent / "manifest.schema.json").read_text("utf-8")))


class ManifestTests(TestCase):
    def test_examples(self):
        for path in HERE.glob("*/manifest.json"):
            with self.subTest(path=path):
                data = json.loads(path.read_text("utf-8"))
                SCHEMA.validate(data)
                views = data["views"]
                self.assertLessEqual(len(views.get("panels", [])) + len(views.get("recommendations", [])), 32)

    def test_controller_and_events(self):
        data = json.loads((HERE / "flightdeck/manifest.json").read_text("utf-8"))
        views = data["views"]
        entry = views.pop("entry")
        self.assertFalse(SCHEMA.is_valid(data))
        views["entry"] = entry
        views["panels"][0]["events"].append("tool.misspelled")
        self.assertFalse(SCHEMA.is_valid(data))


if __name__ == "__main__":
    main()
