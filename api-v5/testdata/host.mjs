import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const ui = {
  Text: (text) => ({ text }),
  Row: (children) => ({ children }),
  Column: (children) => ({ children }),
  Button: (label, action) => ({ label, action }),
  Input: (label, action, props) => ({ label, action, ...props }),
  Progress: (value) => ({ value }),
  Sparkline: (values) => ({ values }),
};

export async function controller(url) {
  const { views } = JSON.parse(readFileSync(new URL("manifest.json", url)));
  const { activate } = await import(new URL(views.entry, url));
  const handlers = new Map();
  activate({
    ui,
    views: { register: (id, factory) => handlers.set(id, factory) },
  });
  const create = handlers.get(views.panels[0].renderer.handler);
  assert.equal(typeof create, "function");
  return create({});
}

export async function predicate(url) {
  const { views } = JSON.parse(readFileSync(new URL("manifest.json", url)));
  const { predicate } = views.recommendations[0];
  const { registerRecommendations } = await import(
    new URL(predicate.entry, url)
  );
  const handlers = new Map();
  registerRecommendations((id, fn) => handlers.set(id, fn));
  return handlers.get(predicate.handler);
}
