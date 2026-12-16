/**
 * Demo script: explains a bundled sample transaction.
 * Run with: npm run demo:real
 * This generates the transaction internally so no network call is needed.
 */

import {
  TransactionBuilder,
  Keypair,
  Networks,
  Operation,
  Asset,
  Account,
  Claimant,
} from "@stellar/stellar-sdk";
import { explainEnvelope } from "./explain-envelope.js";

function buildSampleTransaction(): string {
  const issuerKp = Keypair.random();
  const userKp = Keypair.random();
  const user2Kp = Keypair.random();

  const src = new Account(userKp.publicKey(), "12345");
  const usdcAsset = new Asset("USDC", issuerKp.publicKey());

  const tx = new TransactionBuilder(src, {
    fee: "1000",
    networkPassphrase: Networks.TESTNET,
  })
    .addOperation(
      Operation.payment({
        destination: user2Kp.publicKey(),
        asset: Asset.native(),
        amount: "42.5",
      })
    )
    .addOperation(
      Operation.changeTrust({
        asset: usdcAsset,
        limit: "10000",
      })
    )
    .addOperation(
      Operation.payment({
        destination: user2Kp.publicKey(),
        asset: usdcAsset,
        amount: "100",
      })
    )
    .addOperation(
      Operation.createClaimableBalance({
        asset: Asset.native(),
        amount: "5",
        claimants: [new Claimant(user2Kp.publicKey())],
      })
    )
    .setTimeout(300)
    .build();

  return tx.toXDR();
}

const xdr = buildSampleTransaction();
console.log("Sample transaction XDR (first 80 chars):", xdr.slice(0, 80) + "...\n");

const result = explainEnvelope(xdr, { networkPassphrase: Networks.TESTNET });

// Pretty print
console.log("=".repeat(60));
if ("kind" in result) {
  console.log("Fee-bump transaction");
} else {
  console.log(`Network    : ${result.network}`);
  console.log(`Source     : ${result.source}`);
  console.log(`Fee        : ${result.fee}`);
  console.log(`Memo       : ${result.memo}`);
  console.log();
  console.log(`Operations (${result.operations.length}):`);
  for (const [i, op] of result.operations.entries()) {
    console.log(`  ${i + 1}. ${op.sentence}`);
    if (op.flags.length > 0) {
      for (const f of op.flags) {
        const icon = f.severity === "danger" ? "🚨" : f.severity === "warn" ? "⚠️" : "ℹ️";
        console.log(`     ${icon} [${f.code}] ${f.message}`);
      }
    }
  }

  if (result.flags.length > 0) {
    console.log("\nTransaction-level flags:");
    for (const f of result.flags) {
      const icon = f.severity === "danger" ? "🚨" : f.severity === "warn" ? "⚠️" : "ℹ️";
      console.log(`  ${icon} [${f.code}] ${f.message}`);
    }
  }
}
console.log("=".repeat(60));
