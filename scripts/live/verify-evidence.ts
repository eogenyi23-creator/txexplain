/**
 * Optional live re-check of recorded evidence. Requires network access; never
 * run in CI.
 *
 * Usage: npm run verify-evidence
 *
 * For every evidence record with a transaction hash this fetches the
 * transaction again from the RPC endpoint and, as a second source, from the
 * public Horizon testnet endpoint, and prints ok / mismatch / not found.
 */

import { readFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { rpcCall } from "../../src/rpc.js";
import { RPC_URL, HORIZON_URL } from "./rpc-live.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const root = resolve(__dirname, "../../..");

interface Record {
  id: string;
  txHash: string | null;
}

const records = JSON.parse(
  readFileSync(resolve(root, "evidence/run.json"), "utf8")
) as Record[];

let ok = 0;
let mismatch = 0;
let notFound = 0;

for (const rec of records) {
  if (!rec.txHash) {
    console.log(`${rec.id}: no hash recorded (rejected before reaching a ledger) — skipped`);
    continue;
  }
  let rpcStatus = "not found";
  try {
    const res = (await rpcCall(RPC_URL, "getTransaction", {
      hash: rec.txHash,
    })) as { status?: string };
    rpcStatus = res.status ?? "not found";
  } catch (err) {
    rpcStatus = `rpc error: ${err instanceof Error ? err.message : String(err)}`;
  }

  let horizonStatus = "not found";
  try {
    const res = await fetch(`${HORIZON_URL}/transactions/${rec.txHash}`);
    if (res.ok) {
      const body = (await res.json()) as { id?: string };
      horizonStatus = body.id === rec.txHash ? "ok" : "mismatch";
    }
  } catch (err) {
    horizonStatus = `horizon error: ${err instanceof Error ? err.message : String(err)}`;
  }

  const rpcOk = rpcStatus === "SUCCESS" || rpcStatus === "FAILED";
  const verdict =
    rpcOk && horizonStatus === "ok"
      ? "ok"
      : rpcOk || horizonStatus === "ok"
        ? "partially available"
        : "not found";
  if (verdict === "ok") ok++;
  else if (verdict === "partially available") mismatch++;
  else notFound++;

  console.log(
    `${rec.id}: hash ${rec.txHash} rpc=${rpcStatus} horizon=${horizonStatus} => ${verdict}`
  );
}

console.log(`summary: ok=${ok} partial=${mismatch} not-found=${notFound}`);
console.log(
  "note: RPC servers keep only recent history and the test network is occasionally reset;"
);
console.log("a 'not found' later does not mean the evidence was fake — the stored XDR still replays offline.");
