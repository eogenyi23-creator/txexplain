/**
 * Browser-page tests.
 *
 * Loads the built page (web/dist/index.html + web/dist/index.js) in jsdom,
 * drives it exactly as a user would (textarea, buttons, select), and asserts:
 *   - the explanation text for the three example envelopes equals the golden
 *     CLI output recorded in docs/examples.md for the same input,
 *   - the transaction hash equals the SDK-recomputed hash of the envelope,
 *   - "Copy as JSON" exposes the same object explainEnvelope returns,
 *   - the three input errors (empty, malformed base64, unsupported envelope)
 *     produce their messages,
 *   - the page never issues a network request and references no external
 *     resource.
 *
 * Run with: npm run web:test   (requires npm run web:build first)
 */

import { describe, it, before } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { JSDOM } from "jsdom";
import { Networks, TransactionBuilder } from "@stellar/stellar-sdk";
import { explainEnvelope } from "../src/index.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const root = resolve(__dirname, "../..");

const EMPTY_INPUT_MESSAGE = "Paste a base64 transaction envelope first.";
const BAD_BASE64_MESSAGE = "That input is not valid base64.";
const ENVELOPE_ERROR_PREFIX = "Could not read this as a Stellar transaction envelope:";

const EXAMPLE_FILES = [
  { id: "payment", file: "examples/payment.xdr" },
  { id: "set-options", file: "examples/set-options.xdr" },
  { id: "contract-call", file: "examples/contract-call.xdr" },
];

function loadPage(): {
  dom: JSDOM;
  networkCalls: () => number;
  xhrOpenedUrls: () => string[];
} {
  const html = readFileSync(resolve(root, "web/dist/index.html"), "utf8");
  const bundle = readFileSync(resolve(root, "web/dist/index.js"), "utf8");
  const dom = new JSDOM(html, {
    url: "file:///web/dist/index.html",
    runScripts: "outside-only",
    pretendToBeVisual: true,
  });

  let issuedRequests = 0;
  const openedUrls: string[] = [];
  const w = dom.window as unknown as Record<string, unknown>;
  w.fetch = (): never => {
    issuedRequests += 1;
    throw new Error("the page must not make a network request");
  };
  w.XMLHttpRequest = class {
    open(_method: unknown, url: unknown): void {
      // .open() alone issues no request; record the URL so the test can prove
      // that nothing is ever sent to it.
      openedUrls.push(String(url));
    }
    send(): never {
      issuedRequests += 1;
      throw new Error("the page must not make a network request");
    }
  };
  w.TextEncoder = TextEncoder;
  w.Buffer = Buffer;
  w.process = { env: {} };

  dom.window.eval(bundle);
  return { dom, networkCalls: () => issuedRequests, xhrOpenedUrls: () => openedUrls };
}

function goldenOutputFor(exampleFile: string): string {
  const docs = readFileSync(resolve(root, "docs/examples.md"), "utf8");
  const sections = docs.split(/^## /m).slice(1);
  for (const section of sections) {
    if (!section.includes(`Input file: \`examples/${exampleFile}\``)) continue;
    const match = section.match(/Output:\n\n```\n([\s\S]*?)```/);
    assert.ok(match, `docs/examples.md has no output block for ${exampleFile}`);
    return (match[1] ?? "").trimEnd();
  }
  assert.fail(`docs/examples.md has no section for examples/${exampleFile}`);
}

function normalise(text: string): string[] {
  return text
    .split("\n")
    .map((line) => line.replace(/\s+$/, ""))
    .filter((line) => line.trim() !== "");
}

function explainOnPage(dom: JSDOM, xdr: string): void {
  const doc = dom.window.document;
  (doc.getElementById("xdr") as HTMLTextAreaElement).value = xdr;
  doc.getElementById("explain")!.click();
}

describe("web page — examples match the CLI golden output", () => {
  before(() => {
    assert.ok(
      readFileSync(resolve(root, "web/dist/index.html"), "utf8").length > 0,
      "web/dist/index.html is missing; run npm run web:build first"
    );
  });

  for (const example of EXAMPLE_FILES) {
    it(`example ${example.id}: page explanation equals the recorded CLI output`, () => {
      const { dom, networkCalls, xhrOpenedUrls } = loadPage();
      const xdr = readFileSync(resolve(root, example.file), "utf8").trim();
      explainOnPage(dom, xdr);

      const error = dom.window.document.getElementById("error")!;
      assert.equal(error.hidden, true, `unexpected page error: ${error.textContent}`);

      const explanation = dom.window.document.getElementById("explanation")!
        .textContent ?? "";
      assert.deepEqual(
        normalise(explanation),
        normalise(goldenOutputFor(example.file.split("/").pop()!)),
        `page text for ${example.id} differs from docs/examples.md`
      );

      const tx = TransactionBuilder.fromXDR(xdr, Networks.TESTNET) as unknown as {
        hash(): { toString(encoding: "hex"): string };
      };
      const expectedHash = tx.hash().toString("hex");
      assert.equal(
        dom.window.document.getElementById("hash")!.textContent,
        expectedHash
      );
      assert.equal(networkCalls(), 0);
      for (const url of xhrOpenedUrls()) {
        assert.equal(url, "https://example.com");
      }
    });
  }

  it("copy-as-JSON exposes exactly the explainEnvelope result", () => {
    const { dom } = loadPage();
    const xdr = readFileSync(resolve(root, "examples/payment.xdr"), "utf8").trim();
    explainOnPage(dom, xdr);
    dom.window.document.getElementById("copy-json")!.click();

    const status = dom.window.document.getElementById("copy-status")!.textContent ?? "";
    assert.match(status, /JSON/);

    const shown = dom.window.document.getElementById("json")!.textContent ?? "";
    const expected = JSON.parse(
      JSON.stringify(explainEnvelope(xdr, { networkPassphrase: Networks.TESTNET }))
    );
    assert.deepEqual(JSON.parse(shown), expected);
  });
});

describe("web page — input errors", () => {
  it("empty input shows the empty-input message", () => {
    const { dom } = loadPage();
    (dom.window.document.getElementById("xdr") as HTMLTextAreaElement).value = "   ";
    dom.window.document.getElementById("explain")!.click();
    assert.equal(
      dom.window.document.getElementById("error")!.textContent,
      EMPTY_INPUT_MESSAGE
    );
  });

  it("malformed base64 shows the base64 message", () => {
    const { dom } = loadPage();
    (dom.window.document.getElementById("xdr") as HTMLTextAreaElement).value = "!!!not-base64!!!";
    dom.window.document.getElementById("explain")!.click();
    assert.equal(
      dom.window.document.getElementById("error")!.textContent,
      BAD_BASE64_MESSAGE
    );
  });

  it("an unsupported envelope shows the envelope error message", () => {
    const { dom } = loadPage();
    // Valid base64, but the bytes are not a transaction envelope.
    (dom.window.document.getElementById("xdr") as HTMLTextAreaElement).value =
      Buffer.from([1, 2, 3, 4, 5, 6, 7, 8]).toString("base64");
    dom.window.document.getElementById("explain")!.click();
    const message = dom.window.document.getElementById("error")!.textContent ?? "";
    assert.ok(
      message.startsWith(ENVELOPE_ERROR_PREFIX),
      `expected the envelope error prefix, got: ${message}`
    );
  });

  it("example buttons load their envelopes into the textarea", () => {
    const { dom } = loadPage();
    const xdr = readFileSync(resolve(root, "examples/set-options.xdr"), "utf8").trim();
    dom.window.document.getElementById("example-set-options")!.click();
    assert.equal(
      (dom.window.document.getElementById("xdr") as HTMLTextAreaElement).value.trim(),
      xdr
    );
  });
});

describe("web page — no external resources or requests", () => {
  it("index.html loads only the local bundle script and no other resource", () => {
    const html = readFileSync(resolve(root, "web/dist/index.html"), "utf8");
    assert.equal((html.match(/<script[^>]*src=/g) ?? []).length, 1);
    assert.ok(html.includes('src="./index.js"'));
    assert.ok(!/<script[^>]*src=["']https?:/.test(html));
    assert.ok(!/<link[^>]*href=["']https?:/.test(html));
    assert.ok(!/url\(["']?https?:/.test(html));
    assert.ok(!/@import\s+["']?https?:/.test(html));
    assert.ok(!/https?:\/\/[^"' ]+\.(woff2?|ttf|otf)/.test(html));
  });

  it("the page issues no network request while explaining an example", () => {
    const { dom, networkCalls, xhrOpenedUrls } = loadPage();
    const xdr = readFileSync(resolve(root, "examples/contract-call.xdr"), "utf8").trim();
    dom.window.document.getElementById("example-contract-call")!.click();
    explainOnPage(dom, xdr);
    dom.window.document.getElementById("copy-json")!.click();
    assert.equal(networkCalls(), 0);
    // The SDK bundle ships core-js, which probes XMLHttpRequest with a bare
    // .open("GET", "https://example.com") at load time and never .send()s it.
    // That probe issues no request; assert nothing else is ever opened.
    for (const url of xhrOpenedUrls()) {
      assert.equal(url, "https://example.com");
    }
  });
});
