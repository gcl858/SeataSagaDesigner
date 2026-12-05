import { loadScenariosFromBundle } from '../../scenarioRunner';
import type { LoadedOpenApiOperation, LoadedProjectBundle } from '../../types';
import { lowerSagaGraphToFlowIR } from './cfgLowering';
import {
  extractModelsFromSpecs,
  extractOperationParams,
  toPascalCase,
  toSafeJavaIdentifier,
} from './schemaAnalyzer';
import type {
  CustomServiceIR,
  EntryEndpointIR,
  ExternalHostGroupIR,
  ExternalOperationIR,
  FeatureBlueprintIR,
  OrchestrationFlowIR,
  SqlResourceIR,
  StructuredStmtIR,
} from './types';

const PLATFORM_PROVIDED_BEANS = new Set([
  'myOpenApiService',
  'openApiService',
  'externalApiService',
  'sagaInject',
  'workflowBusinessLockService',
  'auditLogService',
  'opsAlertService',
  'openApiSchemaValidator',
]);

function normalizePackageSegment(featureId: string): string {
  const seg = featureId
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '')
    .replace(/^[0-9]+/, '');
  return seg || 'feature';
}

function normalizeArtifactSlug(featureId: string): string {
  const slug = featureId
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return slug || 'custom-feature';
}

function parseServerUrlAndPort(op: LoadedOpenApiOperation, fallbackPort: number): {
  serverUrl: string;
  specPort: number;
} {
  const servers = Array.isArray(op.spec?.servers) ? (op.spec.servers as Array<{ url?: string }>) : [];
  const rawUrl = typeof servers[0]?.url === 'string' ? servers[0].url : '';
  if (rawUrl) {
    try {
      const parsed = new URL(rawUrl);
      const port = parsed.port ? Number(parsed.port) : parsed.protocol === 'https:' ? 443 : 80;
      return {
        serverUrl: `${parsed.protocol}//${parsed.host}`,
        specPort: Number.isFinite(port) ? port : fallbackPort,
      };
    } catch {
      // Relative server URL (e.g. `/api/v1`)
    }
  }
  return {
    serverUrl: `http://localhost:${fallbackPort}`,
    specPort: fallbackPort,
  };
}

function joinPaths(basePath: string, rawPath: string): string {
  const b = (basePath || '').replace(/\/+$/, '');
  const r = (rawPath || '/').startsWith('/') ? rawPath || '/' : `/${rawPath}`;
  if (!b || b === '/') return r;
  if (r.startsWith(`${b}/`) || r === b) return r;
  return `${b}${r}`;
}

function collectReferencedCustomBeans(
  flows: OrchestrationFlowIR[]
): Map<string, Set<string>> {
  const map = new Map<string, Set<string>>();

  const visitStmts = (stmts: StructuredStmtIR[]) => {
    for (const stmt of stmts) {
      if (stmt.kind === 'service-call') {
        if (stmt.serviceKind === 'custom-bean' && !PLATFORM_PROVIDED_BEANS.has(stmt.serviceName)) {
          const methods = map.get(stmt.serviceName) ?? new Set<string>();
          methods.add(stmt.serviceMethod);
          map.set(stmt.serviceName, methods);
        }
        if (
          stmt.compensation &&
          stmt.compensation.serviceKind === 'custom-bean' &&
          !PLATFORM_PROVIDED_BEANS.has(stmt.compensation.serviceName)
        ) {
          const methods = map.get(stmt.compensation.serviceName) ?? new Set<string>();
          methods.add(stmt.compensation.serviceMethod);
          map.set(stmt.compensation.serviceName, methods);
        }
        for (const ch of stmt.catchHandlers) {
          visitStmts(ch.body);
        }
      } else if (stmt.kind === 'sub-flow-call') {
        for (const ch of stmt.catchHandlers) {
          visitStmts(ch.body);
        }
      } else if (stmt.kind === 'branch') {
        for (const c of stmt.cases) visitStmts(c.body);
        visitStmts(stmt.defaultBody);
      } else if (stmt.kind === 'bounded-loop') {
        visitStmts(stmt.body);
      }
    }
  };

  for (const flow of flows) {
    visitStmts(flow.body);
    for (const h of flow.helpers) visitStmts(h.body);
  }
  return map;
}

/**
 * Builds the complete, language-agnostic `FeatureBlueprintIR` from any loaded `LoadedProjectBundle`.
 */
export function buildFeatureBlueprintIR(bundle: LoadedProjectBundle): FeatureBlueprintIR {
  const featureId = bundle.feature.id || 'custom-feature';
  const slug = normalizeArtifactSlug(featureId);
  const moduleArtifactId = slug.startsWith('feature-') ? slug : `feature-${slug}`;
  const packageSegment = normalizePackageSegment(featureId);
  const pascalName = toPascalCase(featureId);

  // 1. Extract OpenAPI Data Models across internal and external specs
  const allOps = [...bundle.internalOps, ...bundle.externalOps];
  const { models, opRequestModels, opResponseModels } = extractModelsFromSpecs(allOps);

  // 2. Build Entry Endpoints IR
  const entryEndpoints: EntryEndpointIR[] = bundle.internalOps.map((op) => {
    const params = extractOperationParams(op);
    const opKey = `${op.specFile}#${op.opId}`;
    return {
      opId: op.opId,
      method: op.method.toUpperCase(),
      fullPath: joinPaths(op.basePath, op.path),
      rawPath: op.path,
      basePath: op.basePath,
      summary: op.summary,
      description: op.description,
      specFile: op.specFile,
      isSyntheticDirect: Boolean(op.isSyntheticDirect),
      isQueryEndpoint: op.queryMode === 'by-business-key',
      queryMode: op.queryMode,
      workflowId: op.workflowId ?? bundle.rootMachineName ?? undefined,
      businessKeyField: op.businessKeyField ?? bundle.feature.businessKeyField,
      businessKeyMode: op.businessKeyMode ?? bundle.feature.businessKeyMode,
      businessKeyParam: op.businessKeyParam,
      pathParams: params.pathParams,
      queryParams: params.queryParams,
      headerParams: params.headerParams,
      requestModelName: opRequestModels.get(opKey),
      responseModelName: opResponseModels.get(opKey),
    };
  });

  // Synthesize a direct REST entry endpoint if the feature has stateLangs but no OpenAPI internal spec
  if (entryEndpoints.length === 0 && bundle.rootMachineName) {
    const bk = bundle.feature.businessKeyField || 'sequenceNumber';
    entryEndpoints.push({
      opId: `execute${pascalName}`,
      method: 'POST',
      fullPath: `/api/v1/features/${slug}/execute`,
      rawPath: `/api/v1/features/${slug}/execute`,
      basePath: '',
      summary: `Direct execution endpoint for ${bundle.feature.name}`,
      specFile: 'synthetic',
      isSyntheticDirect: true,
      isQueryEndpoint: false,
      workflowId: bundle.rootMachineName,
      businessKeyField: bk,
      businessKeyMode: bundle.feature.businessKeyMode || 'unique',
      pathParams: [],
      queryParams: [],
      headerParams: [],
    });
  }

  // 3. Group External Operations by OpenAPI spec file -> Typed Host Client
  const hostGroupsMap = new Map<string, ExternalHostGroupIR>();
  for (const op of bundle.externalOps) {
    const params = extractOperationParams(op);
    const { serverUrl, specPort } = parseServerUrlAndPort(op, 8091);
    const opKey = `${op.specFile}#${op.opId}`;
    const extOp: ExternalOperationIR = {
      opId: op.opId,
      refKey: opKey,
      method: op.method.toUpperCase(),
      fullPath: joinPaths(op.basePath, op.path),
      rawPath: op.path,
      basePath: op.basePath,
      specFile: op.specFile,
      serverUrl,
      specPort,
      summary: op.summary,
      pathParams: params.pathParams,
      queryParams: params.queryParams,
      headerParams: params.headerParams,
      requestModelName: opRequestModels.get(opKey),
      responseModelName: opResponseModels.get(opKey),
      rules: op.rules,
      rulesFiles: op.rulesFiles,
    };

    const existing = hostGroupsMap.get(op.specFile);
    if (existing) {
      existing.operations.push(extOp);
    } else {
      const fileStem =
        op.specFile
          .split('/')
          .pop()
          ?.replace(/\.(yaml|yml|json)$/i, '')
          .replace(/_api$/i, '') || op.opId;
      const hostKey = fileStem.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
      const clientClassName = `${toPascalCase(fileStem)}Client`;
      hostGroupsMap.set(op.specFile, {
        hostKey: hostKey || 'external-host',
        clientClassName,
        specFile: op.specFile,
        specTitle: op.specTitle || clientClassName,
        baseUrlProperty: `platform.external.${hostKey || 'host'}.base-url`,
        defaultBaseUrl: serverUrl,
        operations: [extOp],
      });
    }
  }
  const externalHostGroups = Array.from(hostGroupsMap.values());

  // 4. Lower all StateLang flows to pure structured OrchestrationFlowIR
  const flowClassNameById = new Map<string, string>();
  for (const sl of bundle.stateLangs) {
    const suffix = sl.role === 'parent' || sl.id === bundle.rootMachineName ? 'Orchestrator' : 'Flow';
    flowClassNameById.set(sl.id, `${toPascalCase(sl.id)}${suffix}`);
  }

  const flows: OrchestrationFlowIR[] = bundle.stateLangs.map((sl) =>
    lowerSagaGraphToFlowIR({
      id: sl.id,
      role: sl.role,
      sourceFile: sl.file,
      graph: sl.graph,
      flowClassNameById,
    })
  );

  // 5. Reconcile Custom Services (Java sources, .mock.js-only beans, and missing stubs)
  const referencedBeans = collectReferencedCustomBeans(flows);
  const customServicesByName = new Map<string, CustomServiceIR>();

  // 5a. Existing Java service files in feature `services/*.java`
  for (const jb of bundle.javaBeans) {
    const fileEntry = bundle.files.find((f) => f.path === jb.file);
    const refMethods = referencedBeans.get(jb.beanName);
    const combinedMethods = Array.from(new Set([...jb.methods, ...(refMethods ?? [])]));
    customServicesByName.set(jb.beanName, {
      beanName: jb.beanName,
      className: jb.className,
      kind: 'java-source',
      sourceFile: jb.file,
      sourceContent: fileEntry?.content,
      methods: combinedMethods,
      isBusinessRuleValidator: jb.isBusinessRuleValidator,
      validatorWorkflowIds: jb.validatorWorkflowIds,
    });
  }

  // 5b. Beans only present in `.mock.js` plugins
  for (const mp of bundle.mockPluginFiles) {
    for (const beanName of mp.discoveredBeans) {
      if (customServicesByName.has(beanName) || PLATFORM_PROVIDED_BEANS.has(beanName)) continue;
      const refMethods = referencedBeans.get(beanName);
      customServicesByName.set(beanName, {
        beanName,
        className: toPascalCase(beanName),
        kind: 'mock-js-only',
        sourceFile: mp.file,
        sourceContent: mp.content,
        methods: Array.from(refMethods ?? new Set(['execute'])),
        isBusinessRuleValidator: false,
        validatorWorkflowIds: [],
      });
    }
  }

  // 5c. Referenced custom beans with neither Java nor `.mock.js`
  for (const [beanName, methods] of referencedBeans.entries()) {
    if (customServicesByName.has(beanName) || PLATFORM_PROVIDED_BEANS.has(beanName)) continue;
    customServicesByName.set(beanName, {
      beanName,
      className: toPascalCase(toSafeJavaIdentifier(beanName, 'CustomService')),
      kind: 'missing-stub',
      methods: Array.from(methods),
      isBusinessRuleValidator: false,
      validatorWorkflowIds: [],
    });
  }

  // 6. Collect SQL resources and preserved OpenAPI / mock-rules / reconciliation resources
  const sqlResources: SqlResourceIR[] = bundle.files
    .filter((f) => f.path.toLowerCase().endsWith('.sql'))
    .map((f) => ({
      sourcePath: f.path,
      fileName: f.path.split('/').pop() || 'view.sql',
      content: f.content,
    }));

  const preservedSpecFiles = bundle.files
    .filter(
      (f) =>
        f.path.startsWith('specs/') ||
        f.path.startsWith('reconciliation/') ||
        f.path === 'feature.yaml' ||
        f.path === 'feature.yml'
    )
    .map((f) => ({ relativePath: f.path, content: f.content }));

  // 7. Load scenarios (from tests/scenarios.yaml or synthesized sentinels)
  const { defaults: scenarioDefaults, scenarios } = loadScenariosFromBundle(bundle);

  return {
    featureId,
    moduleArtifactId,
    packageSegment,
    pascalName,
    displayName: bundle.feature.name || featureId,
    version: bundle.feature.version || '1.0.0',
    owner: bundle.feature.owner,
    domain: bundle.feature.domain,
    rootFlowId: bundle.rootMachineName,
    businessKeyField: bundle.feature.businessKeyField || 'sequenceNumber',
    businessKeyFields:
      bundle.feature.businessKeyFields.length > 0
        ? bundle.feature.businessKeyFields
        : [bundle.feature.businessKeyField || 'sequenceNumber'],
    businessKeyMode: bundle.feature.businessKeyMode || 'unique',
    alertStatuses:
      bundle.feature.alertStatuses.length > 0
        ? bundle.feature.alertStatuses
        : ['UNKNOWN', 'COMPENSATION_FAILED'],
    entryEndpoints,
    externalHostGroups,
    models,
    flows,
    customServices: Array.from(customServicesByName.values()),
    reconciliationProfiles: bundle.reconciliationProfiles,
    sqlResources,
    scenarioDefaults,
    scenarios,
    preservedSpecFiles,
  };
}
