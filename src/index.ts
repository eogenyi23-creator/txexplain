/**
 * txexplain — public API
 */

export { explainEnvelope } from "./explain-envelope.js";
export { previewInvoke } from "./preview-invoke.js";
export { explainFailure, decodeResultXdr, parseContractError } from "./explain-failure.js";
export {
  checkEnvelope,
  CHECK_CODES,
  CHECK_SEVERITY,
  DEFAULT_BASE_FEE_STROOPS,
  DEFAULT_BASE_RESERVE_STROOPS,
} from "./check.js";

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
  ExplainOptions,
  PreviewOptions,
  FailureOptions,
  RpcCallFn,
} from "./types.js";

export type {
  CheckResult,
  CheckFinding,
  CheckOptions,
  CheckCode,
  CheckSeverity,
} from "./check.js";
