/**
 * Golden-file tests: compares computed JSON output against stored snapshots.
 *
 * To regenerate: npm run update-golden
 * Tests fail if output drifts from the stored files.
 *
 * The case list and serialiser are shared with scripts/update-golden.ts via
 * test/fixtures/golden-cases.ts so the two cannot drift apart.
 */

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { GOLDEN_CASES, serialise } from "./fixtures/golden-cases.js";
import * as fixturesModule from "./fixtures/fixtures.js";
import {
  resultXdr,
  resultXdrFailed,
  resultXdrFeeBumpInnerFailedOps,
} from "./fixtures/fixtures.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
// test files compile to dist/test/ so go up two levels to reach project root
const goldenDir = resolve(__dirname, "../../test/fixtures/golden");

describe("golden tests", () => {
  for (const { name, compute } of GOLDEN_CASES) {
    it(`${name} matches golden file`, () => {
      const got = serialise(compute());
      const path = resolve(goldenDir, `${name}.json`);
      assert.ok(existsSync(path), `Golden file missing: ${name}.json — run npm run update-golden`);
      const want = readFileSync(path, "utf8");
      assert.equal(got, want);
    });
  }

  it("each fixture produces the same XDR on two consecutive calls (determinism)", () => {
    for (const { name, compute } of GOLDEN_CASES) {
      const a = serialise(compute());
      const b = serialise(compute());
      assert.equal(a, b, `${name} produced different output on two consecutive calls`);
    }
  });

  it("every tx fixture serialises to identical base64 XDR on two consecutive builds", () => {
    const fixtures = fixturesModule as Record<string, unknown>;
    for (const [name, value] of Object.entries(fixtures)) {
      if (!name.startsWith("tx") || typeof value !== "function") continue;
      const build = value as () => string;
      const a = build();
      const b = build();
      assert.equal(a, b, `fixture ${name} produced different XDR on two consecutive builds`);
      assert.ok(a.length > 0, `fixture ${name} produced empty XDR`);
    }
  });

  it("result-XDR fixtures are deterministic on two consecutive builds", () => {
    const codes = ["txBadSeq", "txTooLate", "txNoAccount", "txMalformed"];
    for (const code of codes) {
      const r1 = resultXdr(code);
      const r2 = resultXdr(code);
      assert.equal(r1, r2, `resultXdr(${code}) is not deterministic`);
    }
    const f1 = resultXdrFailed("payment", "paymentUnderfunded");
    const f2 = resultXdrFailed("payment", "paymentUnderfunded");
    assert.equal(f1, f2, "resultXdrFailed is not deterministic");
    const fb1 = resultXdrFeeBumpInnerFailedOps("payment", "paymentUnderfunded");
    const fb2 = resultXdrFeeBumpInnerFailedOps("payment", "paymentUnderfunded");
    assert.equal(fb1, fb2, "fee-bump inner-failed fixture is not deterministic");
  });
});
