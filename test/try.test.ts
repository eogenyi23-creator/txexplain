/**
 * Tests for the one-command try-it script (npm run try).
 *
 * Runs the built script as a child process, offline: the script only reads
 * committed example envelopes and stored evidence.
 */

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const root = resolve(__dirname, "../..");

describe("npm run try", () => {
  it("exits 0 and prints the example explanation plus a matching evidence hash", () => {
    const run = spawnSync(
      process.execPath,
      [resolve(root, "dist/scripts/try-it.js")],
      { cwd: root, encoding: "utf8" }
    );
    assert.equal(run.status, 0, `stderr: ${run.stderr}`);
    const out = run.stdout ?? "";
    assert.match(out, /Example: examples\/payment\.xdr/);
    assert.match(out, /Pay 10 XLM to GDV4…Q5AU\./);
    assert.match(out, /Evidence hash check/);
    assert.match(out, /recomputed hash matches the stored evidence record/);
    assert.match(out, /Stored txHash    : [0-9a-f]{64}/);
    assert.match(out, /Recomputed hash  : [0-9a-f]{64}/);
  });
});
