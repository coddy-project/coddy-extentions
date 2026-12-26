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

    def test_permissions_and_surfaces(self):
        def example():
            return json.loads((HERE / "context-monitor/manifest.json").read_text("utf-8"))

        for permission in ("views.render", "views.commands", "usage.read"):
            with self.subTest(permission=permission):
                data = example()
                data["permissions"].remove(permission)
                self.assertFalse(SCHEMA.is_valid(data))

        data = example()
        data["views"]["panels"][0]["renderer"].pop("uses")
        self.assertFalse(SCHEMA.is_valid(data))
        for surface, other in (("web", "cli"), ("cli", "web")):
            data = example()
            panel = data["views"]["panels"][0]
            panel.update(surfaces=[surface], default_surfaces=[other])
            self.assertFalse(SCHEMA.is_valid(data))
            panel["default_surfaces"] = [surface]
            self.assertTrue(SCHEMA.is_valid(data))
            data["views"]["surfaces"] = [other]
            self.assertFalse(SCHEMA.is_valid(data))

    def test_backend_required_for_wasm(self):
        data = json.loads((HERE / "filetree/manifest.json").read_text("utf-8"))
        data.pop("backend")
        self.assertFalse(SCHEMA.is_valid(data))

    def test_combined_contribution_limit(self):
        data = json.loads((HERE / "context-monitor/manifest.json").read_text("utf-8"))
        card = json.loads((HERE / "capture/manifest.json").read_text("utf-8"))
        data["permissions"].extend(card["permissions"])
        views = data["views"]
        panel = views["panels"][0]
        recommendation = card["views"]["recommendations"][0]
        for count in (1, 16, 31):
            with self.subTest(panels=count):
                views["panels"] = [
                    dict(panel, id=f"panel-{i}", command=f"show-{i}") for i in range(count)
                ]
                views["recommendations"] = [
                    dict(recommendation, id=f"card-{i}") for i in range(32 - count)
                ]
                self.assertTrue(SCHEMA.is_valid(data))
                views["recommendations"].append(dict(recommendation, id="extra"))
                self.assertFalse(SCHEMA.is_valid(data))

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
