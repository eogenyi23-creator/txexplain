/**
 * CLI tests: run the built CLI as a child process and check exit codes and
 * text output. The only network endpoint used is a loopback HTTP server
 * started inside the test itself — no external calls are made.
 */

import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { createServer, type Server } from "node:http";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import {
  txPayment,
  txAccountMerge,
  txChangeTrustUnlimited,
  txInvokeContract,
  txNoExpiry,
  resultXdrFailed,
} from "./fixtures/fixtures.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
// test files compile to dist/test/, so the repo root is two levels up
const root = resolve(__dirname, "../..");
const cli = resolve(root, "dist/src/cli.js");

/**
 * Runs the CLI as a child process and resolves when it exits.
 *
 * This must stay asynchronous: a synchronous spawn (spawnSync) would block
 * this process's event loop and starve the loopback RPC server below, which
 * deadlocks the hash-command tests.
 */
function runCli(args: string[]): Promise<{ status: number | null; stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    const child: ChildProcessWithoutNullStreams = spawn(process.execPath, [cli, ...args]);
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (c: Buffer) => { stdout += c.toString(); });
    child.stderr.on("data", (c: Buffer) => { stderr += c.toString(); });
    child.on("error", reject);
    child.on("close", (code) => resolve({ status: code, stdout, stderr }));
  });
}

let server: Server;
let serverStatus = "PENDING";
let serverUrl = "";

before(async () => {
  server = createServer((req, res) => {
    let body = "";
    req.on("data", (chunk) => { body += chunk; });
    req.on("end", () => {
      let id = 1;
      try {
        const parsed = JSON.parse(body) as { id?: number };
        if (typeof parsed.id === "number") id = parsed.id;
      } catch {
        // keep default id
      }
      res.setHeader("Content-Type", "application/json");
      res.end(JSON.stringify({
        jsonrpc: "2.0",
        id,
        result: { status: serverStatus },
      }));
    });
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", () => done()));
  const addr = server.address();
  if (addr && typeof addr === "object") {
    serverUrl = `http://127.0.0.1:${addr.port}`;
  }
});

after(async () => {
  await new Promise<void>((done) => server.close(() => done()));
});

describe("CLI — tx command", () => {
  it("exits 0 and explains a payment", async () => {
    const r = await runCli(["tx", txPayment(), "--network", "testnet"]);
    assert.equal(r.status, 0, `stderr: ${r.stderr}`);
    assert.match(r.stdout, /Pay 10 XLM/);
  });

  it("prints 'no start limit' for min time 0 and an ISO date for max time", async () => {
    const r = await runCli(["tx", txPayment(), "--network", "testnet"]);
    assert.equal(r.status, 0);
    assert.match(r.stdout, /Valid from : no start limit/);
    assert.match(r.stdout, /Valid to   : \d{4}-\d{2}-\d{2}T/);
  });

  it("prints 'no expiry' for max time 0", async () => {
    const r = await runCli(["tx", txNoExpiry(), "--network", "testnet"]);
    assert.equal(r.status, 0);
    assert.match(r.stdout, /Valid to   : no expiry/);
    assert.match(r.stdout, /Valid from : 1970-01-01T00:01:40\.000Z/);
  });

  it("uses [DANGER] for danger severity in text output", async () => {
    const r = await runCli(["tx", txAccountMerge(), "--network", "testnet"]);
    assert.equal(r.status, 0);
    assert.match(r.stdout, /\[DANGER\] \[ACCOUNT_MERGE\]/);
  });

  it("uses [WARN] for warn severity in text output", async () => {
    const r = await runCli(["tx", txChangeTrustUnlimited(), "--network", "testnet"]);
    assert.equal(r.status, 0);
    assert.match(r.stdout, /\[WARN\] \[UNKNOWN_ASSET_TRUSTLINE\]/);
  });

  it("uses [INFO] for info severity in text output", async () => {
    const r = await runCli(["tx", txInvokeContract(), "--network", "testnet"]);
    assert.equal(r.status, 0);
    assert.match(r.stdout, /\[INFO\] \[CONTRACT_CALL\]/);
  });

  it("--json prints minTime/maxTime as null when unset", async () => {
    const r = await runCli(["tx", txPayment(), "--network", "testnet", "--json"]);
    assert.equal(r.status, 0);
    const parsed = JSON.parse(r.stdout) as {
      timeBounds: { minTime: string | null; maxTime: string | null };
    };
    assert.equal(parsed.timeBounds.minTime, null);
    assert.ok(typeof parsed.timeBounds.maxTime === "string");
  });

  it("exits 2 on garbage XDR", async () => {
    const r = await runCli(["tx", "NOT_XDR_AT_ALL", "--network", "testnet"]);
    assert.equal(r.status, 2);
  });
});

describe("CLI — result command", () => {
  it("exits 0 and explains a failed payment result", async () => {
    const r = await runCli(["result", resultXdrFailed("payment", "paymentUnderfunded")]);
    assert.equal(r.status, 0);
    assert.match(r.stdout, /txFailed/);
    assert.match(r.stdout, /paymentUnderfunded/);
  });
});

describe("CLI — hash command exit codes", () => {
  it("exits 4 with a message when the transaction is PENDING", async () => {
    serverStatus = "PENDING";
    const r = await runCli(["hash", "abc123", "--rpc", serverUrl]);
    assert.equal(r.status, 4, `stderr: ${r.stderr}`);
    assert.match(r.stdout, /PENDING/);
  });

  it("exits 4 with a message when the transaction is NOT_FOUND", async () => {
    serverStatus = "NOT_FOUND";
    const r = await runCli(["hash", "abc123", "--rpc", serverUrl]);
    assert.equal(r.status, 4);
    assert.match(r.stdout, /not found/i);
  });

  it("exits 4 and prints state not_final in --json for PENDING", async () => {
    serverStatus = "PENDING";
    const r = await runCli(["hash", "abc123", "--rpc", serverUrl, "--json"]);
    assert.equal(r.status, 4);
    const parsed = JSON.parse(r.stdout) as { state: string; status: string };
    assert.equal(parsed.state, "not_final");
    assert.equal(parsed.status, "PENDING");
  });

  it("exits 3 on an unreachable RPC endpoint", async () => {
    const r = await runCli(["hash", "abc123", "--rpc", "http://127.0.0.1:1"]);
    assert.equal(r.status, 3);
  });
});
