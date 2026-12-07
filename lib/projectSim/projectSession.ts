import type { SagaGraph } from '../saga/types';
import { inferInitialContextFromWorkspace } from '../saga/simulationScenarios';
import { validateProjectContracts } from './contractValidator';
import { executeEntryApiRequest, type EntryGatewayRequest } from './entryGateway';
import {
  buildProjectHistoryStorageKey,
  ExecutionHistoryStore,
} from './executionHistory';
import { analyzeProjectFileLineage } from './fileLineage';
import { VirtualMockServer } from './mockServer';
import {
  loadSandboxedMockJsPlugins,
  PlatformBeanContext,
  ProjectServiceRegistry,
  registerPlatformBeans,
  type ServiceExecutionContext,
} from './platformBeans';
import { loadProjectBundle } from './projectLoader';
import { ProjectSagaRuntime } from './sagaRuntime';
import {
  loadScenariosFromBundle,
  runAllProjectScenarios,
  runProjectScenario,
} from './scenarioRunner';
import { generateUuid } from './spelEngine';
import { ProjectStateStore } from './stateStore';
import type {
  EntryExecutionResponse,
  LoadedOpenApiOperation,
  LoadedProjectBundle,
  ProjectFileLineageReport,
  ProjectSimConfig,
  ProjectValidationReport,
  ScenarioDefaults,
  ScenarioDefinition,
  ScenarioMatrixSummary,
  ScenarioRunResult,
  SkippedProjectFile,
  VirtualProjectFile,
} from './types';

function inferSchemaPropertyFromValue(val: unknown): Record<string, unknown> {
  if (val === null || val === undefined) return { type: 'string', nullable: true };
  if (Array.isArray(val)) {
    return {
      type: 'array',
      items: val.length > 0 ? inferSchemaPropertyFromValue(val[0]) : { type: 'string' },
      example: val,
    };
  }
  if (typeof val === 'object') {
    const props: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
      props[k] = inferSchemaPropertyFromValue(v);
    }
    return { type: 'object', properties: props, example: val };
  }
  if (typeof val === 'boolean') return { type: 'boolean', example: val };
  if (typeof val === 'number') {
    return { type: Number.isInteger(val) ? 'integer' : 'number', example: val };
  }
  return { type: 'string', example: String(val) };
}

function synthesizeDirectWorkflowOps(bundle: LoadedProjectBundle): LoadedOpenApiOperation[] {
  const names = Object.keys(bundle.machineGraphs);
  if (names.length === 0) return [];
  const ordered = bundle.rootMachineName && bundle.machineGraphs[bundle.rootMachineName]
    ? [bundle.rootMachineName, ...names.filter((n) => n !== bundle.rootMachineName)]
    : names;

  const bkField = bundle.feature.businessKeyField || 'businessKey';

  return ordered.map((machineName) => {
    const graph = bundle.machineGraphs[machineName];
    const inferred = inferInitialContextFromWorkspace(graph, bundle.machineGraphs);
    if (!(bkField in inferred) && !Object.keys(inferred).some((k) => /id$|key$|seq/i.test(k))) {
      inferred[bkField] = 'BIZ-DIRECT-0001';
    }
    const properties: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(inferred)) {
      properties[k] = inferSchemaPropertyFromValue(v);
    }

    const operation = {
      operationId: `direct:${machineName}`,
      summary: `Direct Workflow Execution (${machineName})`,
      'x-workflow-id': machineName,
      requestBody: {
        required: true,
        content: {
          'application/json': {
            schema: {
              type: 'object',
              properties,
            },
            example: inferred,
          },
        },
      },
    };

    return {
      opId: `direct:${machineName}`,
      hasExplicitOperationId: true,
      method: 'POST',
      path: `/_direct/${machineName}`,
      basePath: '',
      specFile: '(synthesized direct workflow entrypoint)',
      specTitle: `Direct Workflow · ${machineName}`,
      rulesFiles: [],
      ruleIncludeRefs: [],
      ruleIncludeErrors: [],
      spec: {},
      operation,
      parameters: [],
      rules: [],
      isInternal: true,
      isSyntheticDirect: true,
      workflowId: machineName,
      businessKeyField: bundle.feature.businessKeyField,
      businessKeyMode: bundle.feature.businessKeyMode,
      featureId: bundle.feature.id,
      summary: `Direct invocation for state machine '${machineName}'`,
    };
  });
}

export const DEFAULT_PROJECT_SIM_CONFIG: ProjectSimConfig = {
  validationMode: 'WARN',
  maskPiiInLogs: false,
  maxJournalSize: 500,
  openApiSuccessCodes: ['100', '0', '200', '201', 'OK', 'SUCCESS', '0000'],
  remoteMockUrl: '',
  enableMockJsPlugins: true,
  customBeanStubs: {},
};

/**
 * Unified runtime controller for a loaded Seata Saga feature project.
 * Orchestrates: VirtualMockServer + ProjectStateStore + PlatformBeans (+ sandboxed .mock.js)
 * + Async ProjectSagaRuntime + Virtual Entry API Gateway + Scenario Runner + Contract Validator.
 */
export class ProjectSimulatorSession {
  public readonly bundle: LoadedProjectBundle;
  public readonly mockServer: VirtualMockServer;
  public readonly stateStore: ProjectStateStore;
  public readonly services: ProjectServiceRegistry;
  public readonly beanCtx: PlatformBeanContext;
  public readonly sagaRuntime: ProjectSagaRuntime;
  public readonly executionHistory: ExecutionHistoryStore;
  public readonly scenarioDefaults: ScenarioDefaults;
  public readonly scenarios: ScenarioDefinition[];

  public pluginLoadResult: {
    loadedFiles: string[];
    registeredBeans: string[];
    errors: Array<{ file: string; error: string }>;
  } = { loadedFiles: [], registeredBeans: [], errors: [] };

  private config: ProjectSimConfig;
  private designerGraphOverrides: Record<string, SagaGraph> = {};
  private useDesignerOverrides = false;
  private activeCallContext: ServiceExecutionContext | undefined;
  private readonly effectiveEntryOps: LoadedOpenApiOperation[];

  constructor(
    files: VirtualProjectFile[],
    options?: {
      sourceLabel?: string;
      initialConfig?: Partial<ProjectSimConfig>;
      skippedFiles?: SkippedProjectFile[];
    }
  ) {
    this.config = {
      ...DEFAULT_PROJECT_SIM_CONFIG,
      ...(options?.initialConfig ?? {}),
      customBeanStubs: { ...(options?.initialConfig?.customBeanStubs ?? {}) },
    };

    this.bundle = loadProjectBundle(files, options?.sourceLabel, options?.skippedFiles);
    this.effectiveEntryOps =
      this.bundle.internalOps.length > 0
        ? this.bundle.internalOps
        : synthesizeDirectWorkflowOps(this.bundle);
    this.stateStore = new ProjectStateStore();
    this.executionHistory = new ExecutionHistoryStore();
    this.mockServer = new VirtualMockServer(this.bundle.externalOps, {
      validationMode: this.config.validationMode,
      maskPiiInLogs: this.config.maskPiiInLogs,
      maxLogs: this.config.maxJournalSize,
      businessKeyFields: this.bundle.feature.businessKeyFields,
    });
    this.services = new ProjectServiceRegistry();
    this.beanCtx = new PlatformBeanContext();

    registerPlatformBeans(this.services, {
      feature: this.bundle.feature,
      internalOps: this.effectiveEntryOps,
      mockServer: this.mockServer,
      stateStore: this.stateStore,
      beanCtx: this.beanCtx,
      getSuccessCodes: () => this.config.openApiSuccessCodes,
      getRemoteMockUrl: () => this.config.remoteMockUrl,
      getCallContext: () => this.activeCallContext,
    });

    this.reloadPlugins();

    this.sagaRuntime = new ProjectSagaRuntime({
      getMachineGraph: (name) => this.getEffectiveMachineGraph(name),
      getExternalOperation: (opId) => this.mockServer.getOperation(opId),
      services: this.services,
      stateStore: this.stateStore,
      getCustomBeanStub: (svc, method) => this.config.customBeanStubs[`${svc}.${method}`],
      setActiveCallContext: (ctx) => {
        this.activeCallContext = ctx;
      },
    });

    const loadedScenarios = loadScenariosFromBundle(this.bundle, this.effectiveEntryOps);
    this.scenarioDefaults = loadedScenarios.defaults;
    this.scenarios = loadedScenarios.scenarios;
  }

  /**
   * Returns `specs/internal/*` Entry API operations, or automatically synthesized Direct Workflow
   * entrypoints (`POST /_direct/{machineName}`) when the project contains only `statelang/*.saga.yaml`.
   */
  getEffectiveEntryOps(): LoadedOpenApiOperation[] {
    return this.effectiveEntryOps;
  }

  getConfig(): ProjectSimConfig {
    return {
      ...this.config,
      openApiSuccessCodes: [...this.config.openApiSuccessCodes],
      customBeanStubs: { ...this.config.customBeanStubs },
    };
  }

  updateConfig(patch: Partial<ProjectSimConfig>): ProjectSimConfig {
    const prevPluginEnabled = this.config.enableMockJsPlugins;
    this.config = {
      ...this.config,
      ...patch,
      customBeanStubs: patch.customBeanStubs
        ? { ...patch.customBeanStubs }
        : this.config.customBeanStubs,
    };
    this.mockServer.setValidationMode(this.config.validationMode);
    this.mockServer.setMaskPiiInLogs(this.config.maskPiiInLogs);
    this.mockServer.setMaxLogs(this.config.maxJournalSize);

    if (prevPluginEnabled !== this.config.enableMockJsPlugins) {
      this.reloadPlugins();
    }
    return this.getConfig();
  }

  setCustomBeanStub(serviceName: string, methodName: string, returnValue: unknown): void {
    this.config.customBeanStubs[`${serviceName}.${methodName}`] = returnValue;
  }

  removeCustomBeanStub(serviceName: string, methodName: string): void {
    delete this.config.customBeanStubs[`${serviceName}.${methodName}`];
  }

  private reloadPlugins(): void {
    this.beanCtx.clearCustomValidators();
    this.services.clearPluginBeans();
    if (this.config.enableMockJsPlugins && this.bundle.mockPluginFiles.length > 0) {
      this.pluginLoadResult = loadSandboxedMockJsPlugins(
        this.bundle.mockPluginFiles,
        this.services,
        this.beanCtx
      );
    } else {
      this.pluginLoadResult = { loadedFiles: [], registeredBeans: [], errors: [] };
    }
  }

  // ---- Designer Canvas Live-Sync Bridge ----

  setDesignerSync(enabled: boolean, designerRegistry: Record<string, SagaGraph>): void {
    this.useDesignerOverrides = enabled;
    this.designerGraphOverrides = designerRegistry;
  }

  isDesignerSyncEnabled(): boolean {
    return this.useDesignerOverrides;
  }

  getDesignerOverriddenMachineNames(): string[] {
    if (!this.useDesignerOverrides) return [];
    return Object.keys(this.bundle.machineGraphs).filter((name) =>
      Boolean(this.designerGraphOverrides[name])
    );
  }

  getEffectiveMachineGraph(machineName: string): SagaGraph | undefined {
    if (this.useDesignerOverrides && this.designerGraphOverrides[machineName]) {
      return this.designerGraphOverrides[machineName];
    }
    return this.bundle.machineGraphs[machineName];
  }

  getEffectiveMachineGraphs(): Record<string, SagaGraph> {
    if (!this.useDesignerOverrides) {
      return this.bundle.machineGraphs;
    }
    const merged: Record<string, SagaGraph> = { ...this.bundle.machineGraphs };
    for (const name of Object.keys(merged)) {
      if (this.designerGraphOverrides[name]) {
        merged[name] = this.designerGraphOverrides[name];
      }
    }
    return merged;
  }

  getHistoryStorageKey(): string {
    return buildProjectHistoryStorageKey(this.bundle.feature.id, this.bundle.sourceLabel);
  }

  // ---- Execution APIs ----

  async executeEntry(req: EntryGatewayRequest): Promise<EntryExecutionResponse> {
    const res = await executeEntryApiRequest(req, {
      feature: this.bundle.feature,
      rootMachineName: this.bundle.rootMachineName,
      mockServer: this.mockServer,
      stateStore: this.stateStore,
      services: this.services,
      sagaRuntime: this.sagaRuntime,
    });
    this.executionHistory.record(res, {
      origin: req.origin ?? res.origin ?? 'entry-api',
      scenarioMeta: req.scenarioMeta ?? res.scenarioMeta,
      crashAtNode: req.crashAtNode ?? res.crashAtNode,
    });
    return res;
  }

  async runScenario(
    scenario: ScenarioDefinition,
    options?: { includeSetupSteps?: boolean }
  ): Promise<ScenarioRunResult> {
    return runProjectScenario(
      scenario,
      {
        bundle: this.bundle,
        defaults: this.scenarioDefaults,
        internalOps: this.effectiveEntryOps,
        mockServer: this.mockServer,
        stateStore: this.stateStore,
        executeEntry: (r) => this.executeEntry(r),
        getMachineGraphs: () => this.getEffectiveMachineGraphs(),
      },
      options
    );
  }

  async runAllScenarios(subset?: ScenarioDefinition[]): Promise<ScenarioMatrixSummary> {
    return runAllProjectScenarios(subset ?? this.scenarios, {
      bundle: this.bundle,
      defaults: this.scenarioDefaults,
      internalOps: this.effectiveEntryOps,
      mockServer: this.mockServer,
      stateStore: this.stateStore,
      executeEntry: (r) => this.executeEntry(r),
      getMachineGraphs: () => this.getEffectiveMachineGraphs(),
    });
  }

  async recoverInstance(instanceId: string, action: 'forward' | 'compensate') {
    const execId = `rec_${generateUuid().slice(0, 8)}`;
    return action === 'forward'
      ? this.sagaRuntime.recoverForward(instanceId, execId)
      : this.sagaRuntime.recoverCompensate(instanceId, execId);
  }

  validateContracts(): ProjectValidationReport {
    return validateProjectContracts(
      this.bundle,
      this.getEffectiveMachineGraphs(),
      this.services,
      this.config.customBeanStubs
    );
  }

  getFileLineageReport(validationReport?: ProjectValidationReport): ProjectFileLineageReport {
    return analyzeProjectFileLineage({
      bundle: this.bundle,
      effectiveEntryOps: this.effectiveEntryOps,
      effectiveMachineGraphs: this.getEffectiveMachineGraphs(),
      designerSyncEnabled: this.useDesignerOverrides,
      designerOverriddenMachines: this.getDesignerOverriddenMachineNames(),
      scenarios: this.scenarios,
      config: this.config,
      pluginLoadResult: this.pluginLoadResult,
      validationReport,
    });
  }

  resetSessionState(): void {
    this.stateStore.reset();
    this.mockServer.resetRuntimeState();
  }
}
