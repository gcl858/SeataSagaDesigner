import YAML from 'yaml';
import { parseSeataImportBundle } from '../saga/batchImport';
import type { SagaGraph } from '../saga/types';
import { resolveRef } from './openApiValidator';
import type {
  DiscoveredJavaBean,
  LoadedFeatureMeta,
  LoadedMockPluginFile,
  LoadedOpenApiOperation,
  LoadedProjectBundle,
  LoadedStateLangEntry,
  MockRule,
  ReconciliationHostProfile,
  ReconciliationProfile,
  RuleIncludeError,
  SkippedProjectFile,
  SpecParseError,
  VirtualProjectFile,
} from './types';

const HTTP_METHODS = new Set(['get', 'post', 'put', 'patch', 'delete', 'head', 'options']);

function normalizePosixPath(raw: string): string {
  return raw
    .replace(/\\/g, '/')
    .replace(/^\.\/+/, '')
    .replace(/^\/+/, '')
    .replace(/\/+/g, '/');
}

function dirnamePosix(p: string): string {
  const idx = p.lastIndexOf('/');
  return idx < 0 ? '' : p.slice(0, idx);
}

/**
 * Resolve a relative include path from a spec file inside the virtual project root.
 * Returns null if the resolved path escapes the project root boundary (`..` above root).
 */
function resolveVirtualRelativePath(specFilePath: string, includeRel: string): string | null {
  const baseDir = dirnamePosix(specFilePath);
  const combined = baseDir ? `${baseDir}/${includeRel}` : includeRel;
  const parts = combined.replace(/\\/g, '/').split('/');
  const stack: string[] = [];
  for (const part of parts) {
    if (!part || part === '.') continue;
    if (part === '..') {
      if (stack.length === 0) return null;
      stack.pop();
    } else {
      stack.push(part);
    }
  }
  return stack.join('/');
}

/**
 * Strip a common top-level directory prefix when the user selects a folder like `omni-cash-transaction/...`
 * or `features/omni-cash-transaction/...`, locating the deepest root containing `feature.yaml` or `specs/`/`statelang/`.
 */
export function normalizeProjectFiles(rawFiles: VirtualProjectFile[]): {
  rootLabel: string;
  files: VirtualProjectFile[];
} {
  const cleaned = rawFiles
    .map((f) => ({ path: normalizePosixPath(f.path), content: f.content }))
    .filter((f) => f.path.length > 0 && !f.path.split('/').some((seg) => seg === '.git' || seg === 'node_modules'));

  if (cleaned.length === 0) {
    return { rootLabel: 'empty-project', files: [] };
  }

  // 1. Check if there's a feature.yaml / feature.yml file and anchor at its directory
  const featureYaml = cleaned.find((f) => /(?:^|\/)feature\.ya?ml$/i.test(f.path));
  if (featureYaml) {
    const anchorDir = dirnamePosix(featureYaml.path);
    if (anchorDir) {
      const prefix = `${anchorDir}/`;
      const scoped = cleaned
        .filter((f) => f.path.startsWith(prefix))
        .map((f) => ({ path: f.path.slice(prefix.length), content: f.content }));
      const label = anchorDir.split('/').pop() || anchorDir;
      return { rootLabel: label, files: scoped };
    }
    return { rootLabel: 'feature-project', files: cleaned };
  }

  // 2. Check if there's a directory directly containing standard project root folders
  const marker = cleaned.find((f) =>
    /(?:^|\/)(?:specs|statelang|workflows|sagas)\//i.test(f.path)
  );
  if (marker) {
    const match = /^(.*?)?(?:specs|statelang|workflows|sagas)\//i.exec(marker.path);
    const prefix = match?.[1] ?? '';
    if (prefix) {
      const scoped = cleaned
        .filter((f) => f.path.startsWith(prefix))
        .map((f) => ({ path: f.path.slice(prefix.length), content: f.content }));
      const label = prefix.replace(/\/+$/, '').split('/').pop() || 'feature-project';
      return { rootLabel: label, files: scoped };
    }
    return { rootLabel: 'feature-project', files: cleaned };
  }

  // 3. Fallback: strip a shared single top-level directory prefix if all files share one
  const firstSeg = cleaned[0].path.split('/')[0];
  if (
    firstSeg &&
    cleaned.every((f) => f.path.startsWith(`${firstSeg}/`))
  ) {
    return {
      rootLabel: firstSeg,
      files: cleaned.map((f) => ({ path: f.path.slice(firstSeg.length + 1), content: f.content })),
    };
  }

  return { rootLabel: 'custom-project', files: cleaned };
}

function parseYamlOrJson(content: string, path: string): any {
  const trimmed = content.trim();
  if (!trimmed) return null;
  if (path.toLowerCase().endsWith('.json') || trimmed.startsWith('{') || trimmed.startsWith('[')) {
    // Surface a path-qualified error instead of a bare "Unexpected end of JSON input",
    // so a malformed project file points at the offending file.
    try {
      return JSON.parse(trimmed);
    } catch (err) {
      throw new Error(
        `Failed to parse JSON in '${path}': ${err instanceof Error ? err.message : String(err)}`
      );
    }
  }
  return YAML.parse(content);
}

function extractBasePath(spec: any): string {
  const url = spec?.servers?.[0]?.url;
  if (typeof url !== 'string' || !url.trim()) return '';
  try {
    const u = new URL(url.trim(), 'http://localhost');
    return u.pathname && u.pathname !== '/' ? u.pathname.replace(/\/+$/, '') : '';
  } catch {
    return '';
  }
}

function mergeOperationParameters(spec: any, pathItem: any, op: any): Record<string, unknown>[] {
  const map = new Map<string, Record<string, unknown>>();
  for (const rawP of Array.isArray(pathItem?.parameters) ? pathItem.parameters : []) {
    const p = resolveRef(spec, rawP);
    if (p?.name) map.set(`${p.in ?? 'query'}:${p.name}`, p);
  }
  for (const rawP of Array.isArray(op?.parameters) ? op.parameters : []) {
    const p = resolveRef(spec, rawP);
    if (p?.name) map.set(`${p.in ?? 'query'}:${p.name}`, p);
  }
  return [...map.values()];
}

function loadOperationRules(
  operation: any,
  specFile: string,
  fileMap: Map<string, string>,
  warnings: string[]
): {
  rules: MockRule[];
  rulesFile?: string;
  rulesFiles: string[];
  ruleDiscoveryMode: 'explicit-include' | 'convention' | 'inline' | 'none';
  ruleIncludeRefs: string[];
  ruleIncludeErrors: RuleIncludeError[];
} {
  const rawInclude = operation?.['x-mock-rules-include'];
  const rawMockRules = operation?.['x-mock-rules'];
  const includeList: string[] = [];
  let discoveredByConvention = false;
  if (typeof rawInclude === 'string' && rawInclude.trim() !== '') {
    includeList.push(rawInclude.trim());
  } else if (Array.isArray(rawInclude)) {
    for (const item of rawInclude) {
      if (typeof item === 'string' && item.trim() !== '') includeList.push(item.trim());
    }
  }
  if (typeof rawMockRules === 'string' && rawMockRules.trim() !== '') {
    includeList.push(rawMockRules.trim());
  }
  // Convention-based auto-discovery: ./_mocks/<operationId>.rules.{yaml,yml,json}
  if (includeList.length === 0 && !Array.isArray(rawMockRules) && typeof operation?.operationId === 'string') {
    const opId = operation.operationId.trim();
    if (opId) {
      for (const ext of ['.rules.yaml', '.rules.yml', '.rules.json']) {
        const candidateRel = `./_mocks/${opId}${ext}`;
        const resolved = resolveVirtualRelativePath(specFile, candidateRel);
        if (resolved && fileMap.has(resolved)) {
          includeList.push(candidateRel);
          discoveredByConvention = true;
          break;
        }
      }
    }
  }

  const ruleIncludeErrors: RuleIncludeError[] = [];
  if (includeList.length > 0) {
    const allRules: MockRule[] = [];
    const loadedFiles: string[] = [];

    for (const includeRel of includeList) {
      const resolved = resolveVirtualRelativePath(specFile, includeRel);
      if (!resolved) {
        const msg = `Blocked x-mock-rules-include path traversal: '${includeRel}' in ${specFile}`;
        warnings.push(msg);
        ruleIncludeErrors.push({
          file: specFile,
          includeRef: includeRel,
          reason: msg,
          kind: 'traversal',
        });
        continue;
      }

      const content = fileMap.get(resolved);
      if (content === undefined) {
        const msg = `Missing rules include file '${resolved}' (referenced by ${specFile})`;
        warnings.push(msg);
        ruleIncludeErrors.push({
          file: specFile,
          includeRef: includeRel,
          reason: msg,
          kind: 'missing',
        });
        continue;
      }

      loadedFiles.push(resolved);
      try {
        const parsed = parseYamlOrJson(content, resolved);
        const ruleArray = Array.isArray(parsed)
          ? parsed
          : parsed && typeof parsed === 'object' && Array.isArray((parsed as Record<string, unknown>).rules)
            ? ((parsed as Record<string, unknown>).rules as unknown[])
            : null;
        if (ruleArray) {
          ruleArray.forEach((r, idx) => {
            if (r && typeof r === 'object') {
              allRules.push({
                ...(r as MockRule),
                id: `${resolved}#${idx}`,
                sourceFile: resolved,
                enabled: (r as MockRule).enabled !== false,
              });
            }
          });
        } else {
          const msg = `Expected YAML/JSON array (or { rules: [...] }) in rules file '${resolved}'`;
          warnings.push(msg);
          ruleIncludeErrors.push({
            file: resolved,
            includeRef: includeRel,
            reason: msg,
            kind: 'invalid-format',
          });
        }
      } catch (err) {
        const msg = `Failed to parse rules file '${resolved}': ${err instanceof Error ? err.message : String(err)}`;
        warnings.push(msg);
        ruleIncludeErrors.push({
          file: resolved,
          includeRef: includeRel,
          reason: msg,
          kind: 'parse-error',
        });
      }
    }

    return {
      rules: allRules,
      rulesFile: loadedFiles[0],
      rulesFiles: loadedFiles,
      ruleDiscoveryMode: discoveredByConvention ? 'convention' : 'explicit-include',
      ruleIncludeRefs: includeList,
      ruleIncludeErrors,
    };
  }

  if (Array.isArray(operation?.['x-mock-rules'])) {
    const inline = (operation['x-mock-rules'] as MockRule[]).map((r, idx) => ({
      ...r,
      id: `${specFile}#inline-${idx}`,
      sourceFile: `${specFile}#x-mock-rules`,
      enabled: r.enabled !== false,
    }));
    return {
      rules: inline,
      rulesFiles: [],
      ruleDiscoveryMode: 'inline',
      ruleIncludeRefs: [],
      ruleIncludeErrors,
    };
  }

  return { rules: [], rulesFiles: [], ruleDiscoveryMode: 'none', ruleIncludeRefs: [], ruleIncludeErrors };
}

function scanJavaBeanFile(filePath: string, content: string): DiscoveredJavaBean | null {
  const clsMatch = /\bclass\s+([A-Za-z_][A-Za-z0-9_]*)/.exec(content);
  const className = clsMatch ? clsMatch[1] : filePath.split('/').pop()?.replace(/\.java$/, '') ?? 'UnknownBean';
  const compMatch = /@(?:Component|Service)\s*\(\s*"([^"]+)"\s*\)/.exec(content);
  const beanName = compMatch
    ? compMatch[1]
    : className.charAt(0).toLowerCase() + className.slice(1);

  const methods = new Set<string>();
  const methodRegex =
    /\bpublic\s+(?:static\s+)?(?:final\s+)?(?:synchronized\s+)?(?:<[^>]+>\s+)?[A-Za-z0-9_<>,?\[\].\s]+\s+([a-zA-Z_][a-zA-Z0-9_]*)\s*\(/g;
  let mm: RegExpExecArray | null;
  while ((mm = methodRegex.exec(content)) !== null) {
    const mName = mm[1];
    if (mName !== className && !['if', 'for', 'while', 'switch', 'catch'].includes(mName)) {
      methods.add(mName);
    }
  }

  const isBusinessRuleValidator = /\bimplements\b[^{]*\bBusinessRuleValidator\b/.test(content);
  const validatorWorkflowIds: string[] = [];
  if (isBusinessRuleValidator) {
    const wfMethodMatch = /workflowId\s*\(\s*\)\s*\{([^}]*)\}/.exec(content);
    if (wfMethodMatch) {
      for (const rm of wfMethodMatch[1].matchAll(/return\s+"([^"]+)"\s*;/g)) {
        validatorWorkflowIds.push(rm[1]);
      }
    }
  }

  return {
    beanName,
    className,
    file: filePath,
    methods: [...methods],
    isBusinessRuleValidator,
    validatorWorkflowIds,
  };
}

function discoverMockJsBeans(content: string): string[] {
  const beans = new Set<string>();
  for (const m of content.matchAll(/\bregister\s*\(\s*['"]([A-Za-z_][A-Za-z0-9_]*)['"]/g)) {
    beans.add(m[1]);
  }
  return [...beans];
}

function parseReconciliationProfile(filePath: string, content: string): ReconciliationProfile | null {
  try {
    const parsed = parseYamlOrJson(content, filePath);
    if (!parsed || typeof parsed !== 'object' || !parsed.hosts || typeof parsed.hosts !== 'object') {
      return null;
    }
    const hosts: ReconciliationHostProfile[] = [];
    const hostEntries: Array<[string, any]> = Array.isArray(parsed.hosts)
      ? parsed.hosts
          .filter((item: any) => item && typeof item === 'object')
          .map((item: any, idx: number) => [String(item.hostId ?? item.id ?? `HOST_${idx + 1}`), item])
      : Object.entries<any>(parsed.hosts);
    for (const [hostId, raw] of hostEntries) {
      if (!raw || typeof raw !== 'object') continue;
      hosts.push({
        hostId,
        label: String(raw.label ?? hostId),
        format: String(raw.format ?? 'CSV'),
        keyColumn: String(raw.keyColumn ?? parsed.businessKeyField ?? 'businessKey'),
        amountColumn: String(raw.amountColumn ?? ''),
        statusColumn: String(raw.statusColumn ?? 'hostStatus'),
        successValues: Array.isArray(raw.successValues) ? raw.successValues.map(String) : ['SUCCESS'],
        reversedValues: Array.isArray(raw.reversedValues) ? raw.reversedValues.map(String) : ['ROLLED_BACK'],
      });
    }
    return {
      file: filePath,
      featureId: String(parsed.featureId ?? ''),
      workflowId: String(parsed.workflowId ?? ''),
      businessKeyField: String(parsed.businessKeyField ?? ''),
      cutoffToleranceDays: Number(parsed.cutoffToleranceDays ?? 1),
      hosts,
    };
  } catch {
    return null;
  }
}

/**
 * Universally loads ANY Seata Saga feature project directory (e.g. `examples/features/omni-cash-transaction`
 * or any custom project with or without `feature.yaml`) from an in-memory array of virtual files.
 */
export function loadProjectBundle(
  rawFiles: VirtualProjectFile[],
  sourceLabelOverride?: string,
  skippedFiles?: SkippedProjectFile[]
): LoadedProjectBundle {
  const { rootLabel, files } = normalizeProjectFiles(rawFiles);
  const sourceLabel = sourceLabelOverride || rootLabel;
  const fileMap = new Map<string, string>();
  for (const f of files) {
    fileMap.set(f.path, f.content);
  }

  const warnings: string[] = [];
  const specParseErrors: SpecParseError[] = [];

  // 1. Parse optional feature.yaml / feature.yml
  const featureFile = files.find((f) => /^feature\.ya?ml$/i.test(f.path));
  let rawFeature: Record<string, any> = {};
  if (featureFile) {
    try {
      const parsed = parseYamlOrJson(featureFile.content, featureFile.path);
      if (parsed && typeof parsed === 'object') rawFeature = parsed;
    } catch (err) {
      warnings.push(
        `Failed to parse ${featureFile.path}: ${err instanceof Error ? err.message : String(err)}`
      );
    }
  }

  const bkFields: string[] = [];
  if (typeof rawFeature.businessKeyField === 'string' && rawFeature.businessKeyField.trim()) {
    bkFields.push(rawFeature.businessKeyField.trim());
  }
  if (Array.isArray(rawFeature.businessKeyFields)) {
    for (const f of rawFeature.businessKeyFields) {
      if (typeof f === 'string' && f.trim() && !bkFields.includes(f.trim())) {
        bkFields.push(f.trim());
      }
    }
  }

  const feature: LoadedFeatureMeta = {
    id: String(rawFeature.id ?? rootLabel),
    name: String(rawFeature.name ?? rawFeature.id ?? rootLabel),
    version: String(rawFeature.version ?? '1.0.0'),
    enabled: rawFeature.enabled !== false,
    owner: typeof rawFeature.owner === 'string' ? rawFeature.owner : undefined,
    domain: typeof rawFeature.domain === 'string' ? rawFeature.domain : undefined,
    engine: typeof rawFeature.engine === 'string' ? rawFeature.engine : 'seata-saga',
    featureYamlPath: featureFile?.path,
    businessKeyField: bkFields[0],
    businessKeyFields: bkFields,
    businessKeyMode: typeof rawFeature.businessKeyMode === 'string' ? rawFeature.businessKeyMode : undefined,
    alertStatuses: Array.isArray(rawFeature.alertStatuses)
      ? rawFeature.alertStatuses.map(String)
      : ['ROLLBACK_FAILED', 'CANCEL_ROLLBACK_FAILED', 'PENDING_RECONCILIATION', 'SYSTEM_ERROR'],
  };

  // 2. Scan OpenAPI specs (specs/internal/*, specs/external/*, or ANY OpenAPI/Swagger YAML/JSON in any directory)
  const internalOps: LoadedOpenApiOperation[] = [];
  const externalOps: LoadedOpenApiOperation[] = [];

  const looksLikeOpenApi = (content: string): boolean =>
    /(?:^|\n)\s*["']?(?:openapi|swagger)["']?\s*:/m.test(content) &&
    /(?:^|\n)\s*["']?paths["']?\s*:/m.test(content);

  const looksLikeSeataSaga = (content: string): boolean =>
    /["']?StartState["']?\s*:/.test(content) && /["']?States["']?\s*:/.test(content);

  const candidateSpecFiles = files
    .filter((f) => {
      const lower = f.path.toLowerCase();
      if (!/\.(ya?ml|json)$/i.test(lower)) return false;
      if (lower.includes('/_mocks/') || lower.startsWith('_mocks/')) return false;
      if (
        lower.startsWith('statelang/') ||
        lower.startsWith('tests/') ||
        lower.startsWith('test/') ||
        lower.startsWith('reconciliation/') ||
        lower.startsWith('recon/') ||
        lower.startsWith('services/')
      ) {
        return false;
      }
      if (/^feature\.ya?ml$/i.test(lower)) return false;
      return (
        lower.startsWith('specs/') ||
        lower.includes('openapi') ||
        lower.includes('_api.') ||
        looksLikeOpenApi(f.content)
      );
    })
    .sort((a, b) => a.path.localeCompare(b.path));

  for (const file of candidateSpecFiles) {
    const lower = file.path.toLowerCase();
    const forceInternal =
      lower.startsWith('specs/internal/') ||
      /(?:^|\/)(?:internal|entry|gateway)\//i.test(lower);
    let spec: any;
    try {
      spec = parseYamlOrJson(file.content, file.path);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      warnings.push(`Failed to parse OpenAPI spec '${file.path}': ${msg}`);
      specParseErrors.push({
        file: file.path,
        message: msg,
        isInternal: forceInternal,
        featureId: feature.id,
      });
      continue;
    }

    if (!spec || typeof spec !== 'object' || !spec.paths || (!spec.openapi && !spec.swagger)) {
      continue;
    }

    const fileHasWorkflow = Boolean(spec['x-workflow-id'] || spec['x-kogito-workflow-id']);
    const isSpecInternal = forceInternal || fileHasWorkflow;
    const basePath = extractBasePath(spec);

    for (const [routePath, pathItem] of Object.entries<any>(spec.paths)) {
      if (!pathItem || typeof pathItem !== 'object') continue;
      for (const [m, op] of Object.entries<any>(pathItem)) {
        if (!HTTP_METHODS.has(m.toLowerCase()) || !op || typeof op !== 'object') continue;
        const hasExplicitOperationId =
          typeof op.operationId === 'string' && op.operationId.trim() !== '';
        const opId = hasExplicitOperationId
          ? op.operationId.trim()
          : `${m.toUpperCase()}_${routePath}`;
        const workflowId =
          op['x-workflow-id'] ??
          op['x-kogito-workflow-id'] ??
          spec['x-workflow-id'] ??
          spec['x-kogito-workflow-id'];
        const isInternal = isSpecInternal || Boolean(workflowId);

        const ruleInfo = loadOperationRules(op, file.path, fileMap, warnings);
        const mergedParams = mergeOperationParameters(spec, pathItem, op);
        const effectiveOp = mergedParams.length > 0 ? { ...op, parameters: mergedParams } : op;

        const loaded: LoadedOpenApiOperation = {
          opId,
          hasExplicitOperationId,
          method: m.toUpperCase(),
          path: routePath,
          basePath,
          specFile: file.path,
          specTitle: typeof spec.info?.title === 'string' ? spec.info.title : undefined,
          rulesFile: ruleInfo.rulesFile,
          rulesFiles: ruleInfo.rulesFiles,
          ruleDiscoveryMode: ruleInfo.ruleDiscoveryMode,
          ruleIncludeRefs: ruleInfo.ruleIncludeRefs,
          ruleIncludeErrors: ruleInfo.ruleIncludeErrors,
          spec,
          operation: effectiveOp,
          parameters: mergedParams,
          rules: ruleInfo.rules,
          isInternal,
          workflowId: typeof workflowId === 'string' ? workflowId : undefined,
          businessKeyField:
            typeof op['x-business-key-field'] === 'string' ? op['x-business-key-field'] : undefined,
          businessKeyMode:
            typeof op['x-business-key-mode'] === 'string' ? op['x-business-key-mode'] : undefined,
          queryMode: typeof op['x-query-mode'] === 'string' ? op['x-query-mode'] : undefined,
          businessKeyParam:
            typeof op['x-business-key-param'] === 'string' ? op['x-business-key-param'] : undefined,
          featureId: feature.id,
          summary: typeof op.summary === 'string' ? op.summary : undefined,
          description: typeof op.description === 'string' ? op.description : undefined,
        };

        if (isInternal) {
          internalOps.push(loaded);
        } else {
          externalOps.push(loaded);
        }
      }
    }
  }

  // 3. Load Saga StateLang definitions (from feature.yaml statelangs[] OR auto-discovered statelang/*.yaml|json)
  const declaredRoleByFile = new Map<string, string>();
  const declaredFileOrder: string[] = [];
  if (Array.isArray(rawFeature.statelangs)) {
    for (const sl of rawFeature.statelangs) {
      if (sl && typeof sl === 'object' && typeof sl.file === 'string') {
        const norm = normalizePosixPath(sl.file);
        declaredRoleByFile.set(norm, String(sl.role ?? 'child'));
        declaredFileOrder.push(norm);
      }
    }
  }

  const stateLangFiles = files
    .filter((f) => {
      const lower = f.path.toLowerCase();
      if (!/\.(ya?ml|json)$/i.test(lower)) return false;
      if (lower.includes('/_mocks/') || lower.startsWith('_mocks/')) return false;
      if (declaredRoleByFile.has(f.path)) return true;
      return (
        lower.startsWith('statelang/') ||
        lower.startsWith('workflows/') ||
        lower.startsWith('sagas/') ||
        lower.startsWith('saga/') ||
        lower.endsWith('.saga.yaml') ||
        lower.endsWith('.saga.yml') ||
        lower.endsWith('.saga.json') ||
        looksLikeSeataSaga(f.content)
      );
    })
    .sort((a, b) => {
      const ia = declaredFileOrder.indexOf(a.path);
      const ib = declaredFileOrder.indexOf(b.path);
      if (ia !== -1 && ib !== -1) return ia - ib;
      if (ia !== -1) return -1;
      if (ib !== -1) return 1;
      return a.path.localeCompare(b.path);
    });

  const bundleResult = parseSeataImportBundle(
    stateLangFiles.map((f) => ({ filename: f.path, content: f.content }))
  );
  for (const err of bundleResult.errors) {
    warnings.push(`StateLang parse error in '${err.filename}': ${err.error}`);
  }

  const machineGraphs: Record<string, SagaGraph> = {};
  const stateLangs: LoadedStateLangEntry[] = [];

  for (const entry of bundleResult.machines) {
    const machineName = entry.graph.meta.name;
    machineGraphs[machineName] = entry.graph;
    const rawContent = fileMap.get(entry.filename) ?? '';
    let rawDef: Record<string, unknown> = {};
    try {
      const parsed = parseYamlOrJson(rawContent, entry.filename);
      if (parsed && typeof parsed === 'object') rawDef = parsed;
    } catch {
      rawDef = {};
    }
    const role =
      declaredRoleByFile.get(entry.filename) ??
      (machineName === bundleResult.rootMachineName ? 'parent' : 'child');

    stateLangs.push({
      id: machineName,
      role,
      file: entry.filename,
      layoutFile: entry.layoutSource === 'sidecar' ? entry.layoutFilename : undefined,
      content: rawContent,
      format: entry.detectedFormat,
      graph: entry.graph,
      rawDefinition: rawDef,
    });
  }

  const rootMachineName =
    stateLangs.find((s) => s.role === 'parent')?.id ??
    bundleResult.rootMachineName ??
    stateLangs[0]?.id ??
    null;

  // Bind internal Entry API operations that omitted `x-workflow-id` to a matching state machine or root machine
  for (const op of internalOps) {
    if (!op.workflowId) {
      if (machineGraphs[op.opId]) {
        op.workflowId = op.opId;
      } else if (rootMachineName) {
        op.workflowId = rootMachineName;
      }
    }
  }

  // 4. Scan services/*.mock.js and services/*.java
  const mockPluginFiles: LoadedMockPluginFile[] = [];
  const javaBeans: DiscoveredJavaBean[] = [];

  for (const f of files) {
    const lower = f.path.toLowerCase();
    if (lower.endsWith('.mock.js') || lower.endsWith('.mock.cjs')) {
      mockPluginFiles.push({
        file: f.path,
        content: f.content,
        discoveredBeans: discoverMockJsBeans(f.content),
      });
    } else if (lower.endsWith('.java') && (lower.startsWith('services/') || !lower.startsWith('tests/'))) {
      const bean = scanJavaBeanFile(f.path, f.content);
      if (bean) javaBeans.push(bean);
    }
  }

  // 5. Scan reconciliation/profiles/*.yaml (or recon/*.yaml)
  const reconciliationProfiles: ReconciliationProfile[] = [];
  for (const f of files) {
    const lower = f.path.toLowerCase();
    if (
      (lower.startsWith('reconciliation/') || lower.startsWith('recon/')) &&
      /\.(ya?ml|json)$/i.test(lower)
    ) {
      const prof = parseReconciliationProfile(f.path, f.content);
      if (prof) reconciliationProfiles.push(prof);
    }
  }

  // 6. Locate tests/scenarios.yaml (or test/scenarios.yaml, e2e/scenarios.yaml, scenarios.yaml)
  const scenariosMatch = files.find((f) =>
    /^(?:(?:tests|test|e2e)\/)?scenarios\.ya?ml$/i.test(f.path)
  );

  return {
    sourceLabel,
    loadedAt: new Date().toISOString(),
    feature,
    files: [...files].sort((a, b) => a.path.localeCompare(b.path)),
    skippedFiles: skippedFiles && skippedFiles.length > 0 ? skippedFiles : undefined,
    internalOps,
    externalOps,
    stateLangs,
    rootMachineName,
    machineGraphs,
    mockPluginFiles,
    javaBeans,
    reconciliationProfiles,
    scenariosFile: scenariosMatch
      ? { path: scenariosMatch.path, content: scenariosMatch.content }
      : undefined,
    specParseErrors,
    warnings,
  };
}
