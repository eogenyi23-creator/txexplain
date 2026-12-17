/**
 * txexplain — public API
 */

export { explainEnvelope } from "./explain-envelope.js";
export { previewInvoke } from "./preview-invoke.js";
export { checkEnvelope } from "./check.js";
export { explainFailure, decodeResultXdr, parseContractError } from "./explain-failure.js";

export type {
  ExplainResult,
  FeeBumpExplainResult,
  OperationSummary,
  RiskFlag,
  Severity,
  PreviewResult,
  PreviewError,
  FailureResult,
  FailureEntry,
  CheckResult,
  CheckFinding,
  CheckOptions,
  ExplainOptions,
  PreviewOptions,
  FailureOptions,
  RpcCallFn,
} from "./types.js";
