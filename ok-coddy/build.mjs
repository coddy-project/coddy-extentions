#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";

const here = path.dirname(fileURLToPath(import.meta.url));
const srcDir = path.join(here, "src");
const importRe = /^\s*import\s+([\s\S]*?)\s+from\s+["'](\.[^"']+)["']\s*;?\s*$/gm;

function loadGraph(entryAbs) {
  const visited = new Set();
  const ordered = [];
  function visit(file) {
    if (visited.has(file)) return;
    visited.add(file);
    const code = fs.readFileSync(file, "utf8");
    for (const match of code.matchAll(importRe)) {
      const dep = path.resolve(path.dirname(file), match[2]);
      if (!fs.existsSync(dep)) throw new Error(`Missing import ${match[2]} from ${file}`);
      visit(dep);
    }
    ordered.push({ file, code });
  }
  visit(entryAbs);
  return ordered;
}

const chunks = [];
const seen = new Map();
for (const { file, code } of loadGraph(path.join(srcDir, "main.js"))) {
  let body = code.replace(importRe, "");
  const declRe = /^(?:export\s+)?(?:async\s+function\s+|function\s+|class\s+|const\s+|let\s+)([A-Za-z_$][\w$]*)/gm;
  for (const m of body.matchAll(declRe)) {
    if (seen.has(m[1])) throw new Error(`Duplicate top-level name "${m[1]}"`);
    seen.set(m[1], file);
  }
  body = body.replace(/^export\s+default\s+/gm, "");
  body = body.replace(/^export\s+(?=(async\s+)?(function|class|const|let)\b)/gm, "");
  body = body.replace(/^\s*export\s*\{[^}]*\}(?:\s*from\s*["'][^"']+["'])?\s*;?\s*$/gm, "");
  chunks.push(`// ---- ${path.relative(here, file)} ----\n${body.trim()}\n`);
}
const bundle = `${chunks.join("\n")}\nexport { activate };\n`;
fs.writeFileSync(path.join(here, "main.js"), bundle);
const check = path.join(here, "main.check.mjs");
fs.writeFileSync(check, bundle);
execFileSync(process.execPath, ["--check", check], { stdio: "inherit" });
fs.rmSync(check);
console.log("Bundled ok-coddy/main.js:", bundle.length, "bytes");
