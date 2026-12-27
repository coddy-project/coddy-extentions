"""Generate the portable renderer permission checks in manifest.schema.json."""

import json
from pathlib import Path


def permissions(schema, items):
    if "$ref" in items:
        target = schema
        for part in items["$ref"][2:].split("/"):
            target = target[int(part)] if isinstance(target, list) else target[part]
        yield from permissions(schema, target)
    else:
        yield from items.get("enum", [])
        for choice in items.get("anyOf", []):
            yield from permissions(schema, choice)


def grants(schema):
    # JSON Schema cannot compare the contents of two arrays directly.
    items = schema["oneOf"][4]["properties"]["permissions"]["items"]
    for name in sorted(set(permissions(schema, items))):
        contains = {"contains": {"const": name}}
        uses = {"required": ["uses"], "properties": {"uses": contains}}
        panel = {"properties": {"renderer": uses}}
        yield {
            "if": {"properties": {"views": {"anyOf": [
                {"required": ["panels"], "properties": {"panels": {"contains": panel}}},
                {"required": ["renderers"], "properties": {"renderers": {"contains": uses}}},
            ]}}},
            "then": {"required": ["permissions"], "properties": {"permissions": contains}},
        }


if __name__ == "__main__":
    path = Path(__file__).resolve().parents[1] / "manifest.schema.json"
    text = path.read_text("utf-8")
    start = text.index('      "allOf": [', text.index('    "viewGrants": {'))
    end = text.index('    "viewTarget": {', start)
    rules = ",\n".join("        " + json.dumps(rule) for rule in grants(json.loads(text)))
    output = text[:start] + '      "allOf": [\n' + rules + '\n      ]\n    },\n' + text[end:]
    json.loads(output)
    path.write_text(output, encoding="utf-8", newline="\n")
