"""Check every portable manifest and exercise invalid variants in CI."""
import json
from pathlib import Path
from unittest import TestCase, main

from jsonschema import Draft202012Validator

from view_grants import grants

HERE = Path(__file__).resolve().parent
SCHEMA = Draft202012Validator(json.loads((HERE.parent / "manifest.schema.json").read_text("utf-8")))


class ManifestTests(TestCase):
    def test_generated_view_grants(self):
        self.assertEqual(SCHEMA.schema["$defs"]["viewGrants"]["allOf"],
                         list(grants(SCHEMA.schema)), "run python api-v5/view_grants.py")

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

    def test_renderer_surface_must_cover_the_panel(self):
        for client, other in (("web", "cli"), ("cli", "web")):
            data = json.loads((HERE / "context-monitor/manifest.json").read_text("utf-8"))
            panel = data["views"]["panels"][0]
            panel["renderer"]["surfaces"] = [client]
            self.assertFalse(SCHEMA.is_valid(data))
            panel["surfaces"] = [other]
            self.assertFalse(SCHEMA.is_valid(data))
            panel["surfaces"] = [client]
            self.assertTrue(SCHEMA.is_valid(data))
            del panel["surfaces"]
            data["views"]["surfaces"] = [client]
            self.assertTrue(SCHEMA.is_valid(data))

    def test_all_renderer_grants_and_unicode_title(self):
        data = json.loads((HERE / "context-monitor/manifest.json").read_text("utf-8"))
        panel = data["views"]["panels"][0]
        panel.pop("command")
        data["permissions"].remove("views.commands")
        panel["title"] = "я" * 128
        self.assertTrue(SCHEMA.is_valid(data))
        panel["title"] += "я"
        self.assertFalse(SCHEMA.is_valid(data))
        panel["title"] = "Test"
        for permission in ["views.commands", "views.recommend", "process.exec", "ui.page"]:
            panel["renderer"]["uses"] = ["usage.read", permission]
            self.assertFalse(SCHEMA.is_valid(data))
            data["permissions"].append(permission)
            self.assertTrue(SCHEMA.is_valid(data))
            data["permissions"].pop()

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
