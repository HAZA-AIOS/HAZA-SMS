import test from "node:test";
import assert from "node:assert/strict";
import { readFile, stat } from "node:fs/promises";

const read = (file) => readFile(new URL(`../${file}`, import.meta.url), "utf8");

test("dashboard defers non-home modules and parallelizes independent setup", async () => {
  const [shell, page] = await Promise.all([
    read("app/DashboardShell.tsx"),
    read("app/page.tsx"),
  ]);

  assert.match(shell, /lazy\(\(\) => import\("\.\/FeesPanel"\)\)/);
  assert.match(shell, /lazy\(\(\) => import\("\.\/BiometricsPanel"\)\)/);
  assert.match(shell, /<Suspense/);
  assert.doesNotMatch(shell, /import FeesPanel from/);
  assert.doesNotMatch(shell, /import BiometricsPanel from/);
  assert.match(
    page,
    /await Promise\.all\(\[[\s\S]*?ensureConfigurationAccess[\s\S]*?ensureFeeAccess/,
  );

  const chunks = await import("node:fs/promises").then(({ readdir }) =>
    readdir(new URL("../dist/client/assets/", import.meta.url)),
  );
  const shellSizes = await Promise.all(
    chunks
      .filter((name) => /^DashboardShell-.*\.js$/.test(name))
      .map(
        async (name) =>
          (
            await stat(
              new URL(`../dist/client/assets/${name}`, import.meta.url),
            )
          ).size,
      ),
  );
  assert.ok(
    shellSizes.some((size) => size < 100_000),
    "a code-split dashboard entry should remain below 100 KB",
  );
});
