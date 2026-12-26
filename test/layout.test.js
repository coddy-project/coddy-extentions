// @vitest-environment node
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";

const catalog = readFileSync("README.md", "utf8");
for (const root of [".", "api-v4", "api-v5", "messenger-extensions"]) {
  for (const name of readdirSync(root)) {
    const dir = join(root, name);
    if (!existsSync(join(dir, "manifest.json"))) continue;
    test(`${dir} owns its tests`, () => {
      expect(readdirSync(dir)).toContainEqual(
        expect.stringMatching(/(?:\.test\.[jt]s|\.node\.mjs|_test\.go)$/),
      );
    });
    test(`${dir} has a catalog entry and a local preview`, () => {
      const link = root === "." ? name : `${root}/${name}`;
      expect(catalog).toContain(`](${link}/)`);
      const guide = readFileSync(join(dir, "README.md"), "utf8");
      const images = [...guide.matchAll(/!\[[^\]]*\]\(([^)]+)\)/g)];
      expect(images.length).toBeGreaterThan(0);
      for (const [, file] of images) {
        expect(existsSync(join(dir, file)), file).toBe(true);
      }
    });
  }
}
