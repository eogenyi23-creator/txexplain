/**
 * Type-checks the TypeScript examples embedded in README.md.
 *
 * Run with: npm run check:readme-examples
 *
 * Extracts every ```typescript fenced block whose code imports from
 * "txexplain", rewrites that import to the compiled source entry point, writes
 * each block to dist/readme-examples/, and compiles them with the same strict
 * compiler options the project uses. Any README example that would not compile
 * fails this script.
 */

import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const root = resolve(__dirname, "../..");

const outDir = resolve(root, "dist/readme-examples");
const tscBin = resolve(root, "node_modules/typescript/bin/tsc");

function extractBlocks(readme: string): string[] {
  const blocks: string[] = [];
  const pattern = /```typescript\n([\s\S]*?)```/g;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(readme)) !== null) {
    const code = match[1] ?? "";
    if (!code.includes('from "txexplain"')) continue;
    blocks.push(code);
  }
  return blocks;
}

function rewriteImport(code: string): string {
  // dist/readme-examples/<file>.ts → repo/src/index.js (resolved by tsc to src/index.ts)
  return code.replace(/from "txexplain";/g, 'from "../../src/index.js";');
}

function main(): void {
  const readme = readFileSync(resolve(root, "README.md"), "utf8");
  const blocks = extractBlocks(readme);
  if (blocks.length === 0) {
    console.error("README.md contains no importable TypeScript example blocks");
    process.exit(1);
  }

  rmSync(outDir, { recursive: true, force: true });
  mkdirSync(outDir, { recursive: true });
  const files: string[] = [];
  blocks.forEach((code, index) => {
    const file = resolve(outDir, `readme-example-${index + 1}.ts`);
    writeFileSync(file, rewriteImport(code));
    files.push(file);
  });

  const args = [
    "--noEmit",
    "--strict",
    "--target", "ES2022",
    "--module", "NodeNext",
    "--moduleResolution", "NodeNext",
    "--skipLibCheck",
    "--noUncheckedIndexedAccess",
    ...files,
  ];
  const run = spawnSync(process.execPath, [tscBin, ...args], {
    cwd: root,
    encoding: "utf8",
  });
  if (run.stdout) process.stdout.write(run.stdout);
  if (run.stderr) process.stderr.write(run.stderr);
  if (run.status !== 0) {
    console.error(`README example type check failed (${blocks.length} block(s))`);
    process.exit(1);
  }
  console.log(`README example type check passed (${blocks.length} block(s)).`);
}

main();
