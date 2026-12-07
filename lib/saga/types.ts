export type SeataStateType =
  | 'StartState'
  | 'ServiceTask'
  | 'ScriptTask'
  | 'Choice'
  | 'SubStateMachine'
  | 'CompensationTrigger'
  | 'Succeed'
  | 'Fail';

export type SeataEdgeType =
  | 'Transition'
  | 'Choice'
  | 'Default'
  | 'Catch'
  | 'Compensation';

export interface Bounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface Point {
  x: number;
  y: number;
}

export interface RetryConfig {
  Exceptions: string[];
  IntervalSeconds: number;
  MaxAttempts: number;
  BackoffRate: number;
}

export interface CatchConfig {
  Exceptions: string[];
  Next: string;
}

export interface ChoiceRule {
  Expression: string;
  Next: string;
}

export interface LoopConfig {
  Parallel?: number;
  Collection?: string;
  ElementVariableName?: string;
  ElementIndexName?: string;
  CompletionCondition?: string;
}

export interface SeataStateStyle {
  bounds?: Bounds;
}

export type NodeAnchorSide = 'top' | 'right' | 'bottom' | 'left';

export interface EdgeAnchorOverride {
  side: NodeAnchorSide;
  /** Normalized offset along the chosen side (0..1, clamped away from rounded corners). */
  ratio: number;
}

export interface SeataEdgeStyle {
  waypoints?: Point[];
  sourceAnchor?: EdgeAnchorOverride;
}

export interface SeataStateLayoutEntry {
  bounds?: Bounds;
  edges?: Record<string, SeataEdgeStyle>;
}

export interface SeataLayoutSidecar {
  SchemaVersion: '1.0';
  Type: 'SEATA_SAGA_LAYOUT';
  StateMachineName: string;
  Start?: {
    bounds: Bounds;
  };
  States: Record<string, SeataStateLayoutEntry>;
}

export type FileStorageMode = 'split' | 'combined';

export interface SeataStateDefinition {
  Type: Exclude<SeataStateType, 'StartState'>;
  Comment?: string;
  ServiceName?: string;
  ServiceMethod?: string;
  ServiceType?: string;
  ParameterTypes?: string[];
  IsAsync?: boolean;
  IsPersist?: boolean;
  IsForCompensation?: boolean;
  IsForUpdate?: boolean;
  CompensateState?: string;
  Input?: unknown[];
  Output?: Record<string, unknown>;
  Status?: Record<string, 'SU' | 'FA' | 'UN'>;
  Retry?: RetryConfig[];
  Catch?: CatchConfig[];
  Loop?: LoopConfig;
  ScriptType?: string;
  ScriptContent?: string;
  Choices?: ChoiceRule[];
  Default?: string;
  StateMachineName?: string;
  ErrorCode?: string;
  Message?: string;
  Next?: string;
  style?: SeataStateStyle;
  edge?: Record<string, { style?: SeataEdgeStyle }>;
}

export interface SeataStateMachineJson {
  Name: string;
  Comment?: string;
  StartState: string;
  Version: string;
  Type?: string;
  Persist?: boolean;
  RetryPersistModeUpdate?: boolean;
  CompensatePersistModeUpdate?: boolean;
  style?: SeataStateStyle;
  edge?: Record<string, { style?: SeataEdgeStyle }>;
  States: Record<string, SeataStateDefinition>;
}

export interface SagaNode {
  id: string;
  name: string;
  type: SeataStateType;
  x: number;
  y: number;
  width: number;
  height: number;
  comment?: string;
  // ServiceTask / SubStateMachine
  serviceType?: string;
  serviceName?: string;
  serviceMethod?: string;
  parameterTypes?: string[];
  isAsync?: boolean;
  isPersist?: boolean;
  isForCompensation?: boolean;
  isForUpdate?: boolean;
  inputJson?: string;
  outputJson?: string;
  statusMap?: Array<{ key: string; value: 'SU' | 'FA' | 'UN' }>;
  retry?: RetryConfig[];
  loop?: LoopConfig;
  // ScriptTask
  scriptType?: string;
  scriptContent?: string;
  // SubStateMachine
  stateMachineName?: string;
  // Fail
  errorCode?: string;
  message?: string;
}

export interface SagaEdge {
  id: string;
  source: string;
  target: string;
  type: SeataEdgeType;
  expression?: string;
  exceptions?: string[];
  isDefault?: boolean;
  /** Optional user-pinned perimeter anchor on the source node (e.g. dragged Catch boundary event). */
  sourceAnchor?: EdgeAnchorOverride;
}

export interface SagaMachineMeta {
  name: string;
  comment: string;
  version: string;
  persist: boolean;
  retryPersistModeUpdate: boolean;
  compensatePersistModeUpdate: boolean;
}

export interface SagaGraph {
  meta: SagaMachineMeta;
  nodes: SagaNode[];
  edges: SagaEdge[];
  yamlTemplate?: string;
  layoutYamlTemplate?: string;
}

export type ValidationSeverity = 'error' | 'warning';

export interface ValidationIssue {
  id: string;
  severity: ValidationSeverity;
  code: string;
  message: string;
  messageEn: string;
  nodeId?: string;
  edgeId?: string;
}

export type MockOutcome = 'SU' | 'FA' | 'UN' | 'EXCEPTION';

export interface NodeSimulationOverride {
  outcome: MockOutcome;
  presetId?: string;
  mockResult?: unknown;
  exceptionClass?: string;
  exceptionMessage?: string;
  outputPatch?: Record<string, unknown>;
}

export interface ChoiceClauseEvaluation {
  expression: string;
  result: boolean;
  resolvedOperands: Array<{ token: string; value: unknown }>;
}

export interface ChoiceBranchEvaluation {
  edgeId: string;
  target: string;
  expression?: string;
  isDefault?: boolean;
  matched: boolean;
  clauses: ChoiceClauseEvaluation[];
  error?: string;
}

export interface StatusRuleEvaluation {
  expression: string;
  targetStatus: 'SU' | 'FA' | 'UN';
  matched: boolean;
  error?: string;
}

export interface SpelEvaluationError {
  scope: 'Input' | 'Output' | 'Status' | 'Choice';
  path: string;
  expression: string;
  normalizedExpression?: string;
  message: string;
  position?: number;
}

export interface ContextDiffEntry {
  key: string;
  kind: 'added' | 'changed' | 'removed';
  before?: unknown;
  after?: unknown;
}

export interface CompensationStackEntrySnapshot {
  id: string;
  machineName: string;
  sourceNodeId: string;
  sourceNodeName: string;
  compNodeId: string;
  compNodeName: string;
  state: 'registered' | 'unwinding' | 'compensated' | 'failed';
}

export interface SimulationCallFrame {
  machineName: string;
  viaNodeId?: string;
  viaNodeName?: string;
}

export interface SimulationStep {
  stepNumber: number;
  /** Root-relative nodeId (preserved for backward compatibility). */
  nodeId: string;
  /** True owning state machine name for this step. */
  machineName: string;
  /** True node ID inside `machineName`. */
  targetNodeId: string;
  nodeName: string;
  nodeType: SeataStateType;
  phase: 'forward' | 'compensation' | 'terminal';
  status: 'SU' | 'FA' | 'UN' | 'COMPENSATED' | 'SKIPPED';
  detail: string;
  detailEn: string;
  /** Root-relative edgeId (preserved for backward compatibility). */
  edgeId?: string;
  /** True edge ID inside `machineName`. */
  targetEdgeId?: string;
  subMachineName?: string;
  depth?: number;
  callStack: SimulationCallFrame[];
  contextSnapshot: Record<string, unknown>;
  contextBefore?: Record<string, unknown>;
  contextDiff?: ContextDiffEntry[];
  resolvedInput?: unknown;
  rawResult?: unknown;
  /** Raw YAML/JSON Input template before SpEL resolution (when defined on the state). */
  inputTemplate?: unknown;
  /** Raw YAML/JSON Output mapping definition before SpEL resolution (when defined on the state). */
  outputTemplate?: Record<string, unknown>;
  /** Exact key-value map produced by Output mapping and written back into Saga Context. */
  mappedOutput?: Record<string, unknown>;
  /** Service bean name & method invoked by a ServiceTask (forward or compensation). */
  serviceName?: string;
  serviceMethod?: string;
  matchedStatusRule?: { expression: string; status: 'SU' | 'FA' | 'UN' };
  statusRuleEvaluations?: StatusRuleEvaluation[];
  choiceEvaluations?: ChoiceBranchEvaluation[];
  spelErrors?: SpelEvaluationError[];
  compensationStackSnapshot?: CompensationStackEntrySnapshot[];
  hitBreakpoint?: boolean;
  usedOverrideKey?: string;
  /** Optional correlation metadata populated by Project Simulator when a step invokes an external Mock API. */
  trafficLogId?: string;
  externalOpId?: string;
  matchedMockRuleIndex?: number | null;
  httpStatus?: number;
  durationMs?: number;
}

export interface MachineVisitSummary {
  nodeIds: string[];
  edgeIds: string[];
  compensatedNodeIds: string[];
  failedNodeIds: string[];
  stepNumbersByNode: Record<string, number[]>;
}

export interface SimulationResult {
  rootMachineName: string;
  finalStatus: 'SU' | 'FA' | 'COMPENSATED' | 'UN';
  steps: SimulationStep[];
  finalContext: Record<string, unknown>;
  compensatedStates: string[];
  allCompensatedStates: Array<{ machineName: string; stateName: string; succeeded: boolean }>;
  visitedNodeIds: string[];
  visitedEdgeIds: string[];
  visitedByMachine: Record<string, MachineVisitSummary>;
  breakpointsHit: number[];
  spelErrors?: Array<SpelEvaluationError & { stepNumber: number; machineName: string; nodeName: string }>;
  error?: string;
}

export interface SimulationAssertion {
  id: string;
  kind: 'finalStatus' | 'contextPath' | 'visitedNode' | 'compensatedState';
  label?: string;
  labelEn?: string;
  /** Dot-path into finalContext (e.g. "workflowdata._finalHttpCode") or machineName::nodeId for visitedNode. */
  path?: string;
  expected: unknown;
}

export interface SimulationScenario {
  id: string;
  name: string;
  nameEn?: string;
  description: string;
  descriptionEn?: string;
  rootMachineName: string;
  initialContext: Record<string, unknown>;
  scopedOverrides: Record<string, NodeSimulationOverride>;
  assertions: SimulationAssertion[];
  builtIn?: boolean;
}

export interface AssertionEvaluation {
  assertion: SimulationAssertion;
  passed: boolean;
  actual: unknown;
  message: string;
  messageEn: string;
}

export interface ScenarioRunReport {
  scenario: SimulationScenario;
  result: SimulationResult;
  assertions: AssertionEvaluation[];
  passed: boolean;
  durationMs: number;
}

export interface MachineCoverageSummary {
  totalNodes: number;
  coveredNodes: number;
  totalBranches: number;
  coveredBranches: number;
  uncoveredNodeIds: string[];
}

export interface CoverageSummary {
  totalNodes: number;
  coveredNodes: number;
  totalBranches: number;
  coveredBranches: number;
  byMachine: Record<string, MachineCoverageSummary>;
}

export interface ScenarioMatrixReport {
  rootMachineName: string;
  executedAt: string;
  runs: ScenarioRunReport[];
  passedCount: number;
  failedCount: number;
  coverage: CoverageSummary;
}

export const NODE_DIMENSIONS: Record<SeataStateType, { width: number; height: number }> = {
  StartState: { width: 48, height: 48 },
  ServiceTask: { width: 172, height: 74 },
  ScriptTask: { width: 172, height: 74 },
  SubStateMachine: { width: 184, height: 78 },
  Choice: { width: 88, height: 88 },
  CompensationTrigger: { width: 56, height: 56 },
  Succeed: { width: 48, height: 48 },
  Fail: { width: 48, height: 48 },
};
