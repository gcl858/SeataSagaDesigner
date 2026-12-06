import type {
  MockRule,
  ReconciliationProfile,
  ScenarioDefaults,
  ScenarioDefinition,
  ValidationMode,
} from '../../types';

// ============================================================================
// Core Export Target & Packaging Configuration
// ============================================================================

export type TargetRuntimeId = 'java-spring-boot' | 'dotnet-aspnet-core';

export type ExportPackageMode =
  | 'full-project'
  | 'feature-module-only'
  | 'platform-base-only'
  | 'multi-feature-workspace';

export type DatabaseDialect = 'h2' | 'sqlite' | 'postgresql' | 'mssql';

export type DtoStyle = 'record' | 'pojo-builder';

export interface CodegenOptions {
  target: TargetRuntimeId;
  packageMode: ExportPackageMode;
  groupId: string;
  basePackage: string;
  artifactId: string;
  projectVersion: string;
  javaVersion: '21' | '17';
  springBootVersion: string;
  databaseDialect: DatabaseDialect;
  dtoStyle: DtoStyle;
  includeMockServer: boolean;
  includeScenarioTests: boolean;
  includeDocker: boolean;
  includeArchUnitTests: boolean;
  includeObservability: boolean;
  includeStructuredLogging: boolean;
  includeMavenWrapper: boolean;
  includeCiWorkflow: boolean;
  validationModeDefault: ValidationMode;
}

export const DEFAULT_CODEGEN_OPTIONS: CodegenOptions = {
  target: 'java-spring-boot',
  packageMode: 'full-project',
  groupId: 'com.example.platform',
  basePackage: 'com.example.platform',
  artifactId: 'saga-platform',
  projectVersion: '1.0.0-SNAPSHOT',
  javaVersion: '21',
  springBootVersion: '3.4.2',
  databaseDialect: 'h2',
  dtoStyle: 'record',
  includeMockServer: true,
  includeScenarioTests: true,
  includeDocker: true,
  includeArchUnitTests: true,
  includeObservability: true,
  includeStructuredLogging: true,
  includeMavenWrapper: true,
  includeCiWorkflow: true,
  validationModeDefault: 'STRICT',
};

// ============================================================================
// Language-Agnostic Feature Blueprint IR
// ============================================================================

export interface FieldConstraintIR {
  required: boolean;
  nullable?: boolean;
  pattern?: string;
  minLength?: number;
  maxLength?: number;
  minimum?: number;
  maximum?: number;
  enumValues?: string[];
}

export interface DataFieldIR {
  name: string;
  jsonName: string;
  kind: 'string' | 'integer' | 'long' | 'decimal' | 'boolean' | 'object' | 'array' | 'any';
  itemKind?: DataFieldIR['kind'];
  refModelName?: string;
  description?: string;
  example?: unknown;
  constraints: FieldConstraintIR;
}

export interface DataModelIR {
  name: string;
  sourceSpecFile: string;
  schemaName: string;
  description?: string;
  fields: DataFieldIR[];
  extendsModel?: string;
}

export interface EndpointParamIR {
  name: string;
  in: 'path' | 'query' | 'header';
  required: boolean;
  kind: DataFieldIR['kind'];
  description?: string;
  example?: string;
  pattern?: string;
  minLength?: number;
  maxLength?: number;
}

export interface EntryEndpointIR {
  opId: string;
  method: string;
  /** Full path including OpenAPI server basePath */
  fullPath: string;
  /** Raw path without basePath */
  rawPath: string;
  basePath: string;
  summary?: string;
  description?: string;
  specFile: string;
  isSyntheticDirect: boolean;
  isQueryEndpoint: boolean;
  queryMode?: string;
  workflowId?: string;
  businessKeyField?: string;
  businessKeyMode?: string;
  businessKeyParam?: string;
  pathParams: EndpointParamIR[];
  queryParams: EndpointParamIR[];
  headerParams: EndpointParamIR[];
  requestModelName?: string;
  responseModelName?: string;
}

export interface ExternalOperationIR {
  opId: string;
  refKey: string;
  method: string;
  fullPath: string;
  rawPath: string;
  basePath: string;
  specFile: string;
  serverUrl: string;
  specPort: number;
  summary?: string;
  pathParams: EndpointParamIR[];
  queryParams: EndpointParamIR[];
  headerParams: EndpointParamIR[];
  requestModelName?: string;
  responseModelName?: string;
  rules: MockRule[];
  rulesFiles: string[];
}

export interface ExternalHostGroupIR {
  hostKey: string;
  clientClassName: string;
  specFile: string;
  specTitle: string;
  baseUrlProperty: string;
  defaultBaseUrl: string;
  operations: ExternalOperationIR[];
}

// ============================================================================
// Expression & Script IR (SpEL + Groovy subset)
// ============================================================================

export type ExprIR =
  | { kind: 'literal'; valueType: 'string' | 'number' | 'boolean' | 'null'; value: unknown }
  | { kind: 'context-root' }
  | { kind: 'context-get'; key: string }
  | { kind: 'var-ref'; name: string }
  | { kind: 'property'; target: ExprIR; property: string; nullSafe: boolean }
  | { kind: 'index'; target: ExprIR; index: ExprIR }
  | { kind: 'list'; elements: ExprIR[] }
  | { kind: 'map'; entries: Array<{ key: string; value: ExprIR }> }
  | { kind: 'unary'; op: '!' | '-' | '+'; operand: ExprIR }
  | {
      kind: 'binary';
      op: '==' | '!=' | '>' | '>=' | '<' | '<=' | '&&' | '||' | '+' | '-' | '*' | '/' | '%' | 'matches';
      left: ExprIR;
      right: ExprIR;
    }
  | { kind: 'elvis'; primary: ExprIR; fallback: ExprIR }
  | { kind: 'ternary'; condition: ExprIR; whenTrue: ExprIR; whenFalse: ExprIR }
  | { kind: 'instanceof'; target: ExprIR; typeName: string }
  | { kind: 'type-ref'; className: string }
  | { kind: 'method-call'; target: ExprIR; method: string; args: ExprIR[]; nullSafe: boolean }
  | { kind: 'raw-fallback'; sourceExpr: string; reason: string };

export type ScriptStmtIR =
  | { kind: 'var-decl'; declaredType: string; name: string; initializer: ExprIR }
  | { kind: 'assign'; target: string; value: ExprIR }
  | { kind: 'if'; condition: ExprIR; thenBranch: ScriptStmtIR[]; elseBranch?: ScriptStmtIR[] }
  | { kind: 'map-put'; mapVar: string; key: ExprIR; value: ExprIR }
  | { kind: 'map-remove'; mapVar: string; key: ExprIR }
  | { kind: 'return'; value?: ExprIR }
  | { kind: 'expr-stmt'; expr: ExprIR }
  | { kind: 'comment'; text: string };

export interface TranspiledScriptIR {
  language: string;
  rawSource: string;
  statements: ScriptStmtIR[];
  confidence: 'exact' | 'partial' | 'manual-review';
  warnings: string[];
}

// ============================================================================
// Structured Control-Flow IR (Zero State Machine)
// ============================================================================

export interface RetryPolicyIR {
  exceptions: string[];
  intervalSeconds: number;
  maxAttempts: number;
  backoffRate: number;
}

export interface StatusRuleIR {
  expressionRaw: string;
  isExceptionRule: boolean;
  exceptionPattern?: string;
  condition?: ExprIR;
  targetStatus: 'SU' | 'FA' | 'UN';
}

export interface InputArgIR {
  /** Raw JSON/YAML value from Seata Input array */
  raw: unknown;
  /** Resolved expression IR (scalar, map literal, or SpEL expression) */
  expr: ExprIR;
  /** Optional parameter type hint from ParameterTypes */
  paramType?: string;
}

export interface OutputBindingIR {
  contextKey: string;
  expr: ExprIR;
  rawValue: unknown;
}

export interface CompensationActionIR {
  compNodeId: string;
  compNodeName: string;
  forwardNodeId: string;
  serviceKind: 'external-api' | 'platform-bean' | 'custom-bean';
  serviceName: string;
  serviceMethod: string;
  externalOpId?: string;
  inputArgs: InputArgIR[];
  outputBindings: OutputBindingIR[];
  statusRules: StatusRuleIR[];
  retryPolicies: RetryPolicyIR[];
}

export interface CatchHandlerIR {
  exceptions: string[];
  body: StructuredStmtIR[];
}

export type ServiceCallKind =
  | 'external-api'
  | 'context-inject'
  | 'platform-lock'
  | 'platform-audit'
  | 'platform-alert'
  | 'platform-bean'
  | 'custom-bean';

export type StructuredStmtIR =
  | {
      kind: 'service-call';
      nodeId: string;
      nodeName: string;
      comment?: string;
      serviceKind: ServiceCallKind;
      serviceName: string;
      serviceMethod: string;
      externalOpId?: string;
      inputArgs: InputArgIR[];
      outputBindings: OutputBindingIR[];
      statusRules: StatusRuleIR[];
      retryPolicies: RetryPolicyIR[];
      compensation?: CompensationActionIR;
      catchHandlers: CatchHandlerIR[];
      isForUpdate?: boolean;
      loop?: {
        collectionExpr: ExprIR;
        elementVar: string;
        indexVar?: string;
        parallel?: number;
      };
    }
  | {
      kind: 'context-inject';
      nodeId: string;
      nodeName: string;
      comment?: string;
      assignments: Array<{ key: string; expr: ExprIR }>;
    }
  | {
      kind: 'script';
      nodeId: string;
      nodeName: string;
      comment?: string;
      script: TranspiledScriptIR;
      outputBindings: OutputBindingIR[];
    }
  | {
      kind: 'sub-flow-call';
      nodeId: string;
      nodeName: string;
      comment?: string;
      targetFlowId: string;
      targetClassName: string;
      inputArgs: InputArgIR[];
      outputBindings: OutputBindingIR[];
      catchHandlers: CatchHandlerIR[];
    }
  | {
      kind: 'branch';
      nodeId: string;
      nodeName: string;
      comment?: string;
      cases: Array<{
        conditionRaw: string;
        condition: ExprIR;
        body: StructuredStmtIR[];
      }>;
      defaultBody: StructuredStmtIR[];
    }
  | {
      kind: 'compensate-all';
      nodeId: string;
      nodeName: string;
      comment?: string;
    }
  | {
      kind: 'helper-call';
      helperName: string;
      targetNodeId: string;
    }
  | {
      kind: 'bounded-loop';
      nodeId: string;
      maxIterations: number;
      body: StructuredStmtIR[];
    }
  | {
      kind: 'succeed';
      nodeId: string;
      nodeName: string;
      comment?: string;
    }
  | {
      kind: 'fail';
      nodeId: string;
      nodeName: string;
      comment?: string;
      errorCode: string;
      message: string;
    };

export interface FlowHelperMethodIR {
  helperName: string;
  entryNodeId: string;
  body: StructuredStmtIR[];
}

export interface OrchestrationFlowIR {
  id: string;
  role: 'parent' | 'child' | string;
  className: string;
  sourceFile: string;
  comment?: string;
  version: string;
  startNodeId: string;
  hasCompensation: boolean;
  hasBackEdgeCycles: boolean;
  /** Main structured method body */
  body: StructuredStmtIR[];
  /** Extracted shared tail / fan-in helper methods */
  helpers: FlowHelperMethodIR[];
  /** Compensation actions referenced by this flow */
  compensations: CompensationActionIR[];
  /** Non-fatal lowering notes */
  loweringNotes: string[];
}

// ============================================================================
// Custom Beans / Services & Feature Blueprint Root
// ============================================================================

export interface CustomServiceIR {
  beanName: string;
  className: string;
  kind: 'java-source' | 'mock-js-only' | 'missing-stub';
  sourceFile?: string;
  sourceContent?: string;
  methods: string[];
  isBusinessRuleValidator: boolean;
  validatorWorkflowIds: string[];
}

export interface SqlResourceIR {
  sourcePath: string;
  fileName: string;
  content: string;
}

export interface FeatureBlueprintIR {
  featureId: string;
  moduleArtifactId: string;
  packageSegment: string;
  pascalName: string;
  displayName: string;
  version: string;
  owner?: string;
  domain?: string;
  rootFlowId: string | null;
  businessKeyField: string;
  businessKeyFields: string[];
  businessKeyMode: string;
  alertStatuses: string[];
  entryEndpoints: EntryEndpointIR[];
  externalHostGroups: ExternalHostGroupIR[];
  models: DataModelIR[];
  flows: OrchestrationFlowIR[];
  customServices: CustomServiceIR[];
  reconciliationProfiles: ReconciliationProfile[];
  sqlResources: SqlResourceIR[];
  scenarioDefaults: ScenarioDefaults;
  scenarios: ScenarioDefinition[];
  /** Raw feature resources preserved inside feature module resources */
  preservedSpecFiles: Array<{ relativePath: string; content: string }>;
}

// ============================================================================
// Readiness Diagnostics
// ============================================================================

export type ReadinessSeverity = 'blocker' | 'warning' | 'info';

export interface ReadinessFinding {
  id: string;
  severity: ReadinessSeverity;
  category:
    | 'contract'
    | 'control-flow'
    | 'script'
    | 'bean'
    | 'schema'
    | 'scenarios'
    | 'security';
  file?: string;
  target?: string;
  messageZh: string;
  messageEn: string;
  remediationZh?: string;
  remediationEn?: string;
}

export interface ReadinessReport {
  ready: boolean;
  blockerCount: number;
  warningCount: number;
  infoCount: number;
  metrics: {
    entryEndpointCount: number;
    flowCount: number;
    externalHostCount: number;
    externalOpCount: number;
    modelCount: number;
    javaServiceCount: number;
    mockJsOnlyBeanCount: number;
    missingBeanCount: number;
    scenarioCount: number;
    exactScriptCount: number;
    manualReviewScriptCount: number;
    hasBackEdgeCycles: boolean;
  };
  findings: ReadinessFinding[];
}

// ============================================================================
// Generated Files, Manifest, Merge Plan & Multi-Target Registry
// ============================================================================

export type GeneratedFileCategory =
  | 'root-build'
  | 'platform-spi'
  | 'platform-core'
  | 'feature-module'
  | 'app-runtime'
  | 'mock-server'
  | 'tests'
  | 'devops'
  | 'docs';

export type GeneratedFileOwnership =
  | 'generated-managed'
  | 'user-scaffold'
  | 'merge-marker-managed';

export interface GeneratedFile {
  /** POSIX path relative to export root */
  path: string;
  content: string;
  category: GeneratedFileCategory;
  ownership: GeneratedFileOwnership;
  language: 'java' | 'xml' | 'yaml' | 'sql' | 'shell' | 'dockerfile' | 'markdown' | 'json' | 'text' | 'csharp';
  featureId?: string;
  description?: string;
}

export interface FlowNodeCodeLocation {
  featureId: string;
  flowId: string;
  flowClassName: string;
  nodeId: string;
  nodeKind: StructuredStmtIR['kind'];
  label: string;
  filePath: string;
  startLine: number;
  endLine: number;
}

export interface GeneratedProjectTree {
  target: TargetRuntimeId;
  packageMode: ExportPackageMode;
  rootFolderName: string;
  featureIds: string[];
  generatedAt: string;
  options: CodegenOptions;
  files: GeneratedFile[];
  manifest: CodegenManifest;
  nodeLocations?: FlowNodeCodeLocation[];
  stats: {
    totalFiles: number;
    totalLines: number;
    javaFiles: number;
    testFiles: number;
    byCategory: Record<GeneratedFileCategory, number>;
  };
}

export interface CodegenManifestEntry {
  path: string;
  ownership: GeneratedFileOwnership;
  sha256: string;
  featureId?: string;
}

export interface CodegenManifest {
  schemaVersion: '1.0';
  target: TargetRuntimeId;
  packageMode: ExportPackageMode;
  basePackage: string;
  groupId: string;
  artifactId: string;
  projectVersion: string;
  features: Array<{
    featureId: string;
    moduleArtifactId: string;
    version: string;
  }>;
  files: CodegenManifestEntry[];
}

export type MergeActionKind =
  | 'CREATE'
  | 'UNCHANGED'
  | 'SAFE_UPDATE'
  | 'USER_MODIFIED_CONFLICT'
  | 'PRESERVE_SCAFFOLD'
  | 'POM_PATCH'
  | 'MANIFEST_MERGE';

export interface MergeDiffEntry {
  path: string;
  action: MergeActionKind;
  ownership: GeneratedFileOwnership;
  existingContent?: string;
  nextContent: string;
  reasonZh: string;
  reasonEn: string;
  diffLines: Array<{ type: 'ctx' | 'add' | 'del'; text: string }>;
}

export interface MergePlanSummary {
  totalGenerated: number;
  createCount: number;
  unchangedCount: number;
  safeUpdateCount: number;
  conflictCount: number;
  preserveScaffoldCount: number;
  pomPatchCount: number;
  manifestMergeCount: number;
  entries: MergeDiffEntry[];
}

export interface CoordinateValidationIssue {
  field: 'groupId' | 'basePackage' | 'artifactId' | 'projectVersion';
  messageZh: string;
  messageEn: string;
}

export interface StaticAuditCheck {
  id: string;
  category: 'syntax' | 'architecture' | 'build' | 'production' | 'manifest';
  severity: 'error' | 'warning' | 'pass';
  passed: boolean;
  titleZh: string;
  titleEn: string;
  detailZh: string;
  detailEn: string;
  filePath?: string;
  line?: number;
}

export interface StaticAuditReport {
  passed: boolean;
  passCount: number;
  warningCount: number;
  errorCount: number;
  durationMs: number;
  checks: StaticAuditCheck[];
}

export interface ParsedMavenModuleStatus {
  name: string;
  status: 'SUCCESS' | 'FAILURE' | 'SKIPPED';
  durationText?: string;
}

export interface ParsedMavenCompileError {
  filePath: string;
  line: number;
  column?: number;
  message: string;
}

export interface ParsedMavenTestSummary {
  testsRun: number;
  failures: number;
  errors: number;
  skipped: number;
}

export interface ParsedMavenReport {
  modules: ParsedMavenModuleStatus[];
  testSummary: ParsedMavenTestSummary | null;
  compileErrors: ParsedMavenCompileError[];
}

export interface CodegenPreset {
  id: string;
  nameZh: string;
  nameEn: string;
  descriptionZh: string;
  descriptionEn: string;
  builtIn: boolean;
  updatedAt: string;
  options: Omit<CodegenOptions, 'artifactId' | 'validationModeDefault'> & {
    artifactId?: string;
  };
}

export interface TargetRuntimeParityInfo {
  id: TargetRuntimeId;
  labelZh: string;
  labelEn: string;
  status: 'ready' | 'planned';
  stackSummary: string;
  architectureMapping: Array<{
    concept: string;
    implementation: string;
  }>;
}

export interface CodegenTargetPlugin {
  readonly id: TargetRuntimeId;
  readonly info: TargetRuntimeParityInfo;
  emit(
    blueprints: FeatureBlueprintIR[],
    options: CodegenOptions
  ): GeneratedProjectTree;
}
