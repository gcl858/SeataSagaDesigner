import type { SagaGraph, SimulationResult } from '../saga/types';

export type ValidationMode = 'OFF' | 'WARN' | 'STRICT';

export interface VirtualProjectFile {
  /** Normalized POSIX relative path inside the feature/project directory, e.g. `specs/external/foo.yaml`. */
  path: string;
  content: string;
}

export interface SkippedProjectFile {
  path: string;
  reason: 'unsupported-extension' | 'too-large' | 'file-limit';
}

export interface MockRule {
  id: string;
  name?: string;
  when: string;
  httpcode?: number;
  statusCode?: number;
  status?: number;
  delayMs?: number;
  headers?: Record<string, string>;
  body?: unknown;
  sourceFile?: string;
  enabled?: boolean;
}

export interface RuleIncludeError {
  file: string;
  includeRef: string;
  reason: string;
  kind: 'traversal' | 'missing' | 'invalid-format' | 'parse-error';
}

export interface SpecParseError {
  file: string;
  message: string;
  isInternal: boolean;
  featureId?: string;
}

export interface OpenApiFieldDescriptor {
  name: string;
  in: 'path' | 'query' | 'header' | 'body';
  type: string;
  required: boolean;
  nullable?: boolean;
  description?: string;
  example?: unknown;
  enum?: unknown[];
  pattern?: string;
  minLength?: number;
  maxLength?: number;
  minimum?: number;
  maximum?: number;
}

export interface LoadedOpenApiOperation {
  opId: string;
  hasExplicitOperationId: boolean;
  method: string;
  path: string;
  basePath: string;
  specFile: string;
  specTitle?: string;
  rulesFile?: string;
  rulesFiles: string[];
  ruleDiscoveryMode?: 'explicit-include' | 'convention' | 'inline' | 'none';
  ruleIncludeRefs: string[];
  ruleIncludeErrors: RuleIncludeError[];
  spec: Record<string, unknown>;
  operation: Record<string, unknown>;
  parameters: Record<string, unknown>[];
  rules: MockRule[];
  isInternal: boolean;
  /** True when synthesized automatically for a project that has statelang/*.saga.yaml without specs/internal/*.yaml */
  isSyntheticDirect?: boolean;
  workflowId?: string;
  businessKeyField?: string;
  businessKeyMode?: string;
  queryMode?: string;
  businessKeyParam?: string;
  featureId: string;
  summary?: string;
  description?: string;
}

export interface LoadedStateLangEntry {
  id: string;
  role: 'parent' | 'child' | string;
  file: string;
  layoutFile?: string;
  content: string;
  format: 'yaml' | 'json';
  graph: SagaGraph;
  rawDefinition: Record<string, unknown>;
}

export interface DiscoveredJavaBean {
  beanName: string;
  className: string;
  file: string;
  methods: string[];
  isBusinessRuleValidator: boolean;
  validatorWorkflowIds: string[];
}

export interface LoadedMockPluginFile {
  file: string;
  content: string;
  discoveredBeans: string[];
}

export interface ReconciliationHostProfile {
  hostId: string;
  label: string;
  format: string;
  keyColumn: string;
  amountColumn: string;
  statusColumn: string;
  successValues: string[];
  reversedValues: string[];
}

export interface ReconciliationProfile {
  file: string;
  featureId: string;
  workflowId: string;
  businessKeyField: string;
  cutoffToleranceDays: number;
  hosts: ReconciliationHostProfile[];
}

export interface LoadedFeatureMeta {
  id: string;
  name: string;
  version: string;
  enabled: boolean;
  owner?: string;
  domain?: string;
  engine?: string;
  featureYamlPath?: string;
  businessKeyField?: string;
  businessKeyFields: string[];
  businessKeyMode?: string;
  alertStatuses: string[];
}

export interface LoadedProjectBundle {
  sourceLabel: string;
  loadedAt: string;
  feature: LoadedFeatureMeta;
  files: VirtualProjectFile[];
  skippedFiles?: SkippedProjectFile[];
  internalOps: LoadedOpenApiOperation[];
  externalOps: LoadedOpenApiOperation[];
  stateLangs: LoadedStateLangEntry[];
  rootMachineName: string | null;
  machineGraphs: Record<string, SagaGraph>;
  mockPluginFiles: LoadedMockPluginFile[];
  javaBeans: DiscoveredJavaBean[];
  reconciliationProfiles: ReconciliationProfile[];
  scenariosFile?: { path: string; content: string };
  specParseErrors: SpecParseError[];
  warnings: string[];
}

export interface ValidationErrorItem {
  field: string;
  error_code: string;
  message: string;
}

export interface OpenApiValidationResult {
  isValid: boolean;
  errors: ValidationErrorItem[];
}

export interface SpelExplainNode {
  expression: string;
  nodeType: string;
  result: unknown;
  children?: SpelExplainNode[];
  error?: string;
}

export interface SpelSentinelVariant {
  body: Record<string, unknown>;
  path: Record<string, string>;
  query: Record<string, string>;
  headers: Record<string, string>;
}

export interface SpelRuleInspection {
  valid: boolean;
  error?: string;
  isAlwaysTrue: boolean;
  sentinels: Record<string, unknown>;
  /** All distinct sentinel combinations across `||` (OR) branches, including `#path`, `#query`, and `#headers`. */
  sentinelVariants?: SpelSentinelVariant[];
}

export type ChaosOverrideMode =
  | 'NORMAL'
  | 'FORCE_HTTP'
  | 'FORCE_DELAY'
  | 'FORCE_BUSINESS_FAIL'
  | 'FORCE_RULE';

export interface ChaosOverride {
  /** '*' for global, operationId, or 'METHOD /path' */
  key: string;
  mode: ChaosOverrideMode;
  httpCode?: number;
  delayMs?: number;
  ruleIndex?: number;
  message?: string;
  body?: unknown;
  headers?: Record<string, string>;
}

export interface TrafficLogEntry {
  id: string;
  timestamp: string;
  method: string;
  path: string;
  opId: string;
  origin: 'entry-api' | 'saga-internal' | 'mock-tester' | 'scenario-runner';
  requestHeaders?: Record<string, string>;
  requestBody: unknown;
  pathParams?: Record<string, string>;
  queryParams?: Record<string, string>;
  responseStatus: number;
  responseBody: unknown;
  responseHeaders?: Record<string, string>;
  matchedRuleIndex: number | null;
  matchedRuleName?: string;
  overrideApplied?: string;
  latencyMs: number;
  validationWarnings?: ValidationErrorItem[];
  correlationId?: string;
  executionId?: string;
  sagaMachineName?: string;
  sagaStateName?: string;
}

export interface DryRunRuleResult {
  index: number;
  ruleId: string;
  name?: string;
  when: string;
  enabled: boolean;
  status: 'MATCHED' | 'MISS' | 'ERROR' | 'DISABLED';
  httpcode: number;
  delayMs: number;
  renderedBody?: unknown;
  error?: string;
  explainTrace?: SpelExplainNode;
}

export interface ProjectSimConfig {
  validationMode: ValidationMode;
  maskPiiInLogs: boolean;
  maxJournalSize: number;
  openApiSuccessCodes: string[];
  remoteMockUrl: string;
  enableMockJsPlugins: boolean;
  /** Optional custom JSON return stubs for missing Java beans (`beanName.methodName` -> JSON value). */
  customBeanStubs: Record<string, unknown>;
}

export type ExecutionStatusCode = 'RU' | 'SU' | 'FA' | 'UN' | 'SK';

export interface L3StepJournalEntry {
  id: string;
  executionId: string;
  instanceId: string;
  machineName: string;
  businessKey: string | null;
  correlationId: string | null;
  stepName: string;
  stepType: string;
  phase: 'forward' | 'compensation' | 'terminal';
  forwardStepName?: string;
  status: 'COMMITTED' | 'FAILED' | 'UNCONFIRMED' | 'SKIPPED';
  engineStatus: ExecutionStatusCode;
  inputData?: unknown;
  outputData?: unknown;
  errorMessage?: string;
  durationMs: number;
  timestamp: string;
  trafficLogId?: string;
  externalOpId?: string;
}

export interface SagaInstanceRecord {
  id: string;
  machineName: string;
  businessKey: string | null;
  parentId: string | null;
  correlationId: string | null;
  status: ExecutionStatusCode;
  compensationStatus: ExecutionStatusCode | null;
  isRunning: boolean;
  startedAt: string;
  endedAt: string | null;
  durationMs: number;
  startParams: Record<string, unknown>;
  endParams: Record<string, unknown>;
  context: Record<string, unknown>;
  crashedAtNode?: { machineName: string; nodeId: string };
  error?: { code?: string; message: string };
  simulationResult?: SimulationResult;
}

export interface L2RejectedRecord {
  id: string;
  workflowId: string;
  businessKey: string | null;
  correlationId: string | null;
  inputData: Record<string, unknown>;
  errors: ValidationErrorItem[];
  httpCode: number;
  errorCode: string;
  message: string;
  timestamp: string;
}

export interface BusinessLockEntry {
  key: string;
  workflowId: string;
  lockType: string;
  targetKey: string;
  businessKey: string;
  ownerSeq: string;
  status: 'LOCKED' | 'COMMITTED';
  createdAt: string;
  updatedAt: string;
}

export interface OpsAlertRecord {
  id: string;
  workflowId: string;
  businessKey: string;
  sequenceNumber: string;
  finalStatus: string;
  severity: 'P0' | 'P1' | 'P2';
  message: string;
  extra: unknown;
  createdAt: string;
}

export type ExceptionCaseStatus = 'OPEN' | 'PENDING_APPROVAL' | 'RESOLVED' | 'REJECTED';

export interface ExceptionCaseRecord {
  id: string;
  workflowId: string;
  businessKey: string;
  sequenceNumber: string;
  finalStatus: string;
  severity: 'P0' | 'P1' | 'P2';
  status: ExceptionCaseStatus;
  message: string;
  proposedAction?: 'COMPENSATE' | 'FORWARD' | 'MANUAL_CLOSE';
  makerId?: string;
  makerNote?: string;
  checkerId?: string;
  checkerNote?: string;
  createdAt: string;
  updatedAt: string;
  history: Array<{
    timestamp: string;
    actor: string;
    action: string;
    note?: string;
  }>;
}

export type EntryExecutionOrigin = 'entry-api' | 'scenario-runner' | 'live-server' | 'imported';

export interface EntryExecutionScenarioMeta {
  scenarioId: string;
  scenarioName: string;
  stepId?: string;
}

export interface EntryExecutionResponse {
  executionId: string;
  timestamp: string;
  origin?: EntryExecutionOrigin;
  crashAtNode?: string;
  scenarioMeta?: EntryExecutionScenarioMeta;
  operation: {
    opId: string;
    method: string;
    path: string;
    resolvedPath: string;
    workflowId?: string;
    queryMode?: string;
  };
  request: {
    pathParams: Record<string, string>;
    queryParams: Record<string, string>;
    headers: Record<string, string>;
    body: unknown;
  };
  httpStatus: number;
  responseHeaders: Record<string, string>;
  responseBody: unknown;
  latencyMs: number;
  correlationId: string;
  businessKey?: string;
  instanceId?: string;
  idempotentReplay?: boolean;
  simulationResult?: SimulationResult;
  externalTraffic: TrafficLogEntry[];
  validationErrors?: ValidationErrorItem[];
}

export interface ExecutionHistoryEntry {
  executionId: string;
  seqNo: number;
  timestamp: string;
  origin: EntryExecutionOrigin;
  pinned: boolean;
  label?: string;
  note?: string;
  scenarioMeta?: EntryExecutionScenarioMeta;
  crashAtNode?: string;
  /** Derived fast-filter summary fields */
  finalStatus: string;
  engineStatus?: string;
  spelErrorCount: number;
  stepCount: number;
  hasError: boolean;
  hasCompensation: boolean;
  hasSimulationTrace: boolean;
  execution: EntryExecutionResponse;
}

export interface ExecutionHistorySnapshotFile {
  schemaVersion: 1;
  exportedAt: string;
  projectId: string;
  projectName: string;
  sourceLabel?: string;
  entries: ExecutionHistoryEntry[];
}

export interface StructuredDiffEntry {
  path: string;
  kind: 'added' | 'removed' | 'changed' | 'unchanged';
  before?: unknown;
  after?: unknown;
}

export interface StepPathDiffRow {
  index: number;
  status: 'same' | 'modified' | 'diverged' | 'only-base' | 'only-target';
  isFirstDivergence: boolean;
  baseStep?: {
    stepIndex: number;
    stepNumber: number;
    machineName: string;
    nodeId: string;
    nodeName: string;
    nodeType: string;
    phase: string;
    status: string;
    httpStatus?: number;
    spelErrorCount: number;
    durationMs?: number;
  };
  targetStep?: {
    stepIndex: number;
    stepNumber: number;
    machineName: string;
    nodeId: string;
    nodeName: string;
    nodeType: string;
    phase: string;
    status: string;
    httpStatus?: number;
    spelErrorCount: number;
    durationMs?: number;
  };
  differences: string[];
}

export interface ExternalCallDiffRow {
  index: number;
  status: 'same' | 'changed' | 'only-base' | 'only-target';
  base?: TrafficLogEntry;
  target?: TrafficLogEntry;
  differences: string[];
}

export interface ExecutionDiffReport {
  base: ExecutionHistoryEntry;
  target: ExecutionHistoryEntry;
  metrics: {
    httpStatusChanged: boolean;
    finalStatusChanged: boolean;
    engineStatusChanged: boolean;
    latencyDeltaMs: number;
    stepCountDelta: number;
    spelErrorDelta: number;
    externalCallDelta: number;
  };
  requestPathDiff: StructuredDiffEntry[];
  requestQueryDiff: StructuredDiffEntry[];
  requestHeadersDiff: StructuredDiffEntry[];
  requestBodyDiff: StructuredDiffEntry[];
  responseBodyDiff: StructuredDiffEntry[];
  finalContextDiff: StructuredDiffEntry[];
  stepRows: StepPathDiffRow[];
  firstDivergenceIndex: number | null;
  externalCallRows: ExternalCallDiffRow[];
}

export interface BodyMatcher {
  exists?: boolean;
  equals?: unknown;
  notEquals?: unknown;
  contains?: string;
  matches?: string;
  gte?: number;
  lte?: number;
  lengthGte?: number;
}

export interface ScenarioStepExpectation {
  httpStatus?: number;
  httpStatusIn?: number[];
  headers?: Record<string, string>;
  body?: Record<string, unknown>;
  finalCaseStatus?: string;
  sqlite?: {
    l3CorrelationId?: string;
    l3BusinessKey?: string;
    l3CountGte?: number;
    l3AllCommitted?: boolean;
    l3HasCompensation?: {
      forwardStepName: string;
      status: string;
    };
    exceptionCaseExists?: string;
    lockStatus?: {
      key: string;
      equals: string;
      workflowId?: string;
      lockType?: string;
    };
    isBusinessLocked?: {
      workflowId: string;
      lockType: string;
      key: string;
      equals: boolean;
    };
    reconViewContains?: {
      view: string;
      businessKey: string;
    };
  };
}

export interface ScenarioStepDefinition {
  id: string;
  role?: 'setup' | 'main' | 'verify';
  type: 'http' | 'query' | 'chaos' | 'admin_four_eyes';
  operationId?: string;
  method?: string;
  path?: string;
  pathParams?: Record<string, string>;
  queryParams?: Record<string, string>;
  headers?: Record<string, string>;
  payload?: Record<string, unknown>;
  // Chaos step
  targetOpId?: string;
  chaos?: Partial<ChaosOverride>;
  // Four-eyes step
  businessKey?: string;
  action?: 'COMPENSATE' | 'FORWARD' | 'MANUAL_CLOSE';
  makerId?: string;
  checkerId?: string;
  expect?: ScenarioStepExpectation;
}

export interface ScenarioDefaults {
  entryOperationId?: string;
  queryOperationId?: string;
  pathParams?: Record<string, string>;
  basePayload?: Record<string, unknown>;
}

export interface ScenarioDefinition {
  id: string;
  name: string;
  description?: string;
  machine?: string;
  tags: string[];
  source: 'scenarios-yaml' | 'synthesized-sentinel';
  sourceFile?: string;
  vars?: Record<string, string>;
  steps: ScenarioStepDefinition[];
}

export interface ScenarioStepAssertionResult {
  label: string;
  passed: boolean;
  expected?: unknown;
  actual?: unknown;
  message?: string;
}

export interface ScenarioStepRunResult {
  stepId: string;
  role?: string;
  type: string;
  passed: boolean;
  latencyMs: number;
  httpStatus?: number;
  responseBody?: unknown;
  assertions: ScenarioStepAssertionResult[];
  error?: string;
  execution?: EntryExecutionResponse;
}

export interface ScenarioRunResult {
  scenarioId: string;
  scenarioName: string;
  passed: boolean;
  durationMs: number;
  steps: ScenarioStepRunResult[];
  lastSimulationResult?: SimulationResult;
  lastExecution?: EntryExecutionResponse;
}

export interface ScenarioMatrixSummary {
  executedAt: string;
  total: number;
  passed: number;
  failed: number;
  durationMs: number;
  runs: ScenarioRunResult[];
  coverage: {
    totalNodes: number;
    coveredNodes: number;
    totalBranches: number;
    coveredBranches: number;
    byMachine: Record<string, { totalNodes: number; coveredNodes: number }>;
  };
}

export type ContractIssueSeverity = 'error' | 'warning' | 'info';

export interface ProjectValidationIssue {
  id: string;
  ruleId: string;
  severity: ContractIssueSeverity;
  category:
    | 'manifest'
    | 'internal-api'
    | 'external-api'
    | 'mock-rules'
    | 'statelang'
    | 'beans'
    | 'scenarios';
  file?: string;
  target?: string;
  message: string;
  messageEn: string;
  suggestion?: string;
  missingBean?: { serviceName: string; methodName: string };
}

export interface ProjectValidationReport {
  checkedAt: string;
  errorCount: number;
  warningCount: number;
  infoCount: number;
  issues: ProjectValidationIssue[];
  discoveredBeans: string[];
}

export interface ReconciliationRow {
  businessKey: string;
  workflowId: string;
  finalStatus: string;
  engineStatus: ExecutionStatusCode;
  correlationId: string;
  /** Dynamic key summary fields inferred from reconciliation profile & request inputs (e.g. amount, orderId, currency). */
  summaryFields: Record<string, string>;
  hostStatuses: Record<string, string>;
  hasCompensation: boolean;
  hasExceptionCase: boolean;
  timestamp: string;
}

// ---- Spec-Driven Live Local HTTP Servers ----

export type LiveListenerRole = 'entry' | 'host' | 'mixed';
export type LiveListenerState = 'STOPPED' | 'LISTENING' | 'PORT_IN_USE' | 'ERROR';

export interface LiveRouteSpec {
  id: string;
  kind: 'entry' | 'host';
  opId: string;
  /** Disambiguated refKey (`specFile#opId`) for host ops or `opId` for entry ops */
  refKey: string;
  method: string;
  /** Normalized full path including OpenAPI server basePath (e.g. `/api/v1/Omni/{creditcardid}/Repayment/Execute`) */
  fullPath: string;
  /** Raw OpenAPI path template without basePath */
  rawPath: string;
  basePath: string;
  specFile: string;
  specTitle?: string;
  workflowId?: string;
  queryMode?: string;
  summary?: string;
}

export interface PlannedPortListener {
  /** Port parsed from OpenAPI servers[0].url (or fallback 8080/8091) */
  specPort: number;
  /** Effective bound port after applying any user portOverrides */
  port: number;
  /** Original OpenAPI server URLs mapped to this listener */
  sourceServerUrls: string[];
  role: LiveListenerRole;
  routes: LiveRouteSpec[];
}

export interface LiveListenerStatus {
  specPort: number;
  port: number;
  host: string;
  url: string;
  role: LiveListenerRole;
  status: LiveListenerState;
  error?: string;
  sourceServerUrls: string[];
  routeCount: number;
  routes: LiveRouteSpec[];
}

export interface ProjectStateStoreSnapshot {
  instances: SagaInstanceRecord[];
  stepJournals: L3StepJournalEntry[];
  rejectedRecords: L2RejectedRecord[];
  locks: BusinessLockEntry[];
  alerts: OpsAlertRecord[];
  exceptionCases: ExceptionCaseRecord[];
}

export interface LiveSessionSyncDelta {
  syncSeq: number;
  trafficLogs: TrafficLogEntry[];
  stateSnapshot: ProjectStateStoreSnapshot;
  latestEntryExecution?: EntryExecutionResponse;
  entryExecutions?: EntryExecutionResponse[];
}

export interface LiveServerStatusSnapshot {
  supported: boolean;
  running: boolean;
  sessionId: string | null;
  projectId: string | null;
  startedAt: string | null;
  requestCount: number;
  syncSeq: number;
  listeners: LiveListenerStatus[];
  delta?: LiveSessionSyncDelta;
}

// ---- File Lineage & Data Source Provenance ----

export type FileUsageStatus = 'active' | 'metadata-only' | 'error' | 'unused';

export type FileUnusedKind = 'expected-auxiliary' | 'orphan-or-disabled';

export type FileRoleCategory =
  | 'manifest'
  | 'internal-api'
  | 'external-api'
  | 'mock-rules'
  | 'statelang'
  | 'layout-sidecar'
  | 'mock-plugin'
  | 'java-service'
  | 'reconciliation'
  | 'scenarios'
  | 'database'
  | 'docs'
  | 'test-code'
  | 'other';

export type ProjectSimSectionId =
  | 'ribbon'
  | 'api-flow'
  | 'mocks'
  | 'scenarios'
  | 'audit'
  | 'validator'
  | 'live-servers'
  | 'settings';

export interface FileUsageJumpAction {
  tab: 'api-flow' | 'mocks' | 'scenarios' | 'audit' | 'validator';
  opId?: string;
  machineName?: string;
  scenarioId?: string;
}

export interface FileUsageTarget {
  section: ProjectSimSectionId;
  sectionZh: string;
  sectionEn: string;
  detailsZh: string;
  detailsEn: string;
  jumpAction?: FileUsageJumpAction;
}

export interface FileReferenceEdge {
  path: string;
  relationZh: string;
  relationEn: string;
}

export interface FileExtractedItem {
  kind: string;
  label: string;
  meta?: string;
}

export interface ProjectFileLineageEntry {
  path: string;
  name: string;
  directory: string;
  extension: string;
  sizeBytes: number;
  lineCount: number;
  role: FileRoleCategory;
  status: FileUsageStatus;
  unusedKind?: FileUnusedKind;
  reasonZh: string;
  reasonEn: string;
  usedBy: FileUsageTarget[];
  references: FileReferenceEdge[];
  referencedBy: FileReferenceEdge[];
  issueIds: string[];
  extractedItems: FileExtractedItem[];
}

export interface SyntheticSourceItem {
  id: string;
  section: ProjectSimSectionId;
  sectionZh: string;
  sectionEn: string;
  kind: 'synthetic' | 'override' | 'stub';
  titleZh: string;
  titleEn: string;
  detailZh: string;
  detailEn: string;
  jumpAction?: FileUsageJumpAction;
}

export interface ProjectFileLineageReport {
  analyzedAt: string;
  totalFiles: number;
  counts: {
    active: number;
    metadataOnly: number;
    error: number;
    unused: number;
    unusedAuxiliary: number;
    unusedOrphan: number;
  };
  files: ProjectFileLineageEntry[];
  byPath: Record<string, ProjectFileLineageEntry>;
  syntheticSources: SyntheticSourceItem[];
  skippedFiles: SkippedProjectFile[];
}
