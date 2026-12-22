import { test } from "node:test";
import assert from "node:assert/strict";
import { load } from "../testdata/load.mjs";

const { activate } = await load(import.meta.url);

test("registers the local provider, onboarding fields and localized labels", () => {
  for (const locale of ["en", "ru"]) {
    let provider, list, onboarding;
    const fields = [];
    activate({
      i18n: { locale: () => locale },
      providers: {
        register: (value) => {
          provider = value;
        },
        configureList: (value) => {
          list = value;
        },
      },
      onboarding: {
        configure: (value) => {
          onboarding = value;
        },
        registerField: (value) => fields.push(value),
      },
    });
    assert.equal(provider.id, "studio");
    assert.equal(provider.type, "openai");
    assert.equal(provider.apiBase, "http://127.0.0.1:11434/v1");
    assert.equal(provider.model, "qwen3:8b");
    assert.deepEqual(list.order, ["studio", "anthropic", "openai"]);
    assert.equal(onboarding.fields.studio.apiKey.hidden, true);
    assert.equal(onboarding.fields.studio.model.required, true);
    assert.equal(onboarding.fields.compatible.apiKey.required, true);
    assert.equal(
      onboarding.fields.studio.model.label,
      locale === "ru" ? "Локальная модель" : "Local model",
    );
    assert.deepEqual(
      fields.map((f) => f.id),
      ["workspace-name", "layout"],
    );
    assert.deepEqual(fields[1].options, ["Code", "Chat"]);
  }
});
