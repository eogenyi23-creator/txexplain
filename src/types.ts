/**
 * Core types for txexplain.
 */

export type Severity = "info" | "warn" | "danger";

export interface RiskFlag {
  code: string;
  severity: Severity;
  message: string;
}

export interface OperationSummary {
  kind: string;
  sentence: string;
  details: Record<string, unknown>;
  flags: RiskFlag[];
  sourceOverride?: string | undefined;
}

export interface ExplainResult {
  network: string;
  source: string;
  fee: string;
  memo: string;
  timeBounds: { minTime: string | null; maxTime: string | null } | null;
  operations: OperationSummary[];
  flags: RiskFlag[];
}

export interface FeeBumpExplainResult {
  kind: "fee-bump";
  feeSource: string;
  baseFee: string;
  inner: ExplainResult;
  flags: RiskFlag[];
}

// Preview types

export interface ArgDecoded {
  type: string;
  value: unknown;
}

export interface AuthEntry {
  address: string;
  function: string;
  args: unknown[];
  hasSubInvocations: boolean;
  subInvocations: AuthEntry[];
}

export interface LedgerFootprint {
  readOnly: number;
  readWrite: number;
}

export interface SimFees {
  minResourceFee: string;
  instructions?: number;
  readBytes?: number;
  writeBytes?: number;
}

export interface SimEvent {
  type: string;
  contractId?: string;
  topics: unknown[];
  data: unknown;
}

export interface PreviewResult {
  ok: true;
  contractAddress: string;
  functionName: string;
  args: ArgDecoded[];
  auth: AuthEntry[];
  footprint: LedgerFootprint;
  fees: SimFees;
  events: SimEvent[];
}

export interface PreviewError {
  ok: false;
  reason: string;
  failure?: FailureResult;
}

// Failure types

export interface FailureEntry {
  code: string;
  sentence: string;
  hint: string;
}

export interface ContractErrorEntry {
  category: string;
  code: string;
  sentence: string;
}

export interface FailureResult {
  state: "explained";
  transactionCode: FailureEntry;
  operationResults: FailureEntry[];
  contractErrors: ContractErrorEntry[];
  raw: string;
  /** Present when the top-level result is a fee-bump wrapper. */
  innerResult?: FailureResult;
}

export interface NotFinalResult {
  state: "not_final";
  status: "PENDING" | "NOT_FOUND";
  message: string;
}

// Options

export interface ExplainOptions {
  networkPassphrase: string;
}

export interface PreviewOptions {
  rpcUrl: string;
  networkPassphrase: string;
  rpcCallOverride?: RpcCallFn;
}

export interface FailureOptions {
  rpcUrl?: string;
  rpcCallOverride?: RpcCallFn;
}

export type RpcCallFn = (
  url: string,
  method: string,
  params: unknown
) => Promise<unknown>;

// Check types

export interface CheckFinding {
  code: string;
  severity: "info" | "warn" | "danger";
  sentence: string;
  detail: Record<string, unknown>;
}

export interface CheckOptions {
  rpcUrl: string;
  networkPassphrase: string;
  rpcCallOverride?: RpcCallFn;
  baseFeeStroops?: number;
  baseReserveStroops?: number;
}

export interface CheckResult {
  findings: CheckFinding[];
}
