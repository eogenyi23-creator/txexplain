/**
 * Regenerates the golden JSON files in test/fixtures/golden/.
 * Run with: npm run update-golden
 * Tests fail if the committed files differ from the generated ones.
 *
 * The case list and serialiser come from test/fixtures/golden-cases.ts so
 * this script and the test suite always compare the same data.
 */

import { writeFileSync, mkdirSync, existsSync, readFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { GOLDEN_CASES, serialise } from "../test/fixtures/golden-cases.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
// scripts are compiled to dist/scripts/ so we need to go up two levels to reach project root
const root = resolve(__dirname, "../..");
const goldenDir = resolve(root, "test/fixtures/golden");

if (!existsSync(goldenDir)) {
  mkdirSync(goldenDir, { recursive: true });
}

const checkMode = process.argv.includes("--check");
let drift = false;

for (const { name, compute } of GOLDEN_CASES) {
  const data = compute();
  const json = serialise(data);
  const path = resolve(goldenDir, `${name}.json`);
  if (checkMode) {
    if (!existsSync(path)) {
      console.error(`Missing golden file: ${name}.json`);
      drift = true;
    } else {
      const existing = readFileSync(path, "utf8");
      if (existing !== json) {
        console.error(`Golden file differs: ${name}.json`);
        drift = true;
      }
    }
  } else {
    writeFileSync(path, json);
    console.log(`Wrote ${name}.json`);
  }
}

if (checkMode) {
  if (drift) {
    console.error("Golden files are stale. Run npm run update-golden to regenerate.");
    process.exit(1);
  }
  console.log("All golden files are up to date.");
}
