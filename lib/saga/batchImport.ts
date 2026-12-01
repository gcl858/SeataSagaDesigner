import { parseAllDocuments } from 'yaml';
import {
  SagaGraph,
  SeataLayoutSidecar,
  SeataStateMachineJson,
} from './types';
import { SubMachineWorkspaceState } from './subMachines';
import {
  applyLayoutSidecarToGraph,
  combineSeataMachineAndLayout,
  isLayoutSidecarFilename,
  isLayoutSidecarObject,
  normalizeParsedLayoutSidecar,
  normalizePairingStem,
} from './layoutSidecar';

export interface ImportedSourceFile {
  filename: string;
  content: string;
}

export interface ImportedMachineEntry {
  graph: SagaGraph;
  filename: string;
  layoutFilename?: string;
  layoutSource: 'sidecar' | 'inline' | 'auto';
  detectedFormat: 'json' | 'yaml';
  references: string[];
  autoLaidOut: boolean;
}

export interface ImportedLayoutSidecarEntry {
  sidecar: SeataLayoutSidecar;
  filename: string;
  detectedFormat: 'json' | 'yaml';
  layoutYamlTemplate?: string;
}

export interface MissingSubMachineRef {
  parentMachine: string;
  stateName: string;
  missingSubMachine: string;
}

export interface DuplicateMachineWarning {
  machineName: string;
  filenames: string[];
}

export interface ImportFileError {
  filename: string;
  error: string;
}

export interface ImportedBundleResult {
  machines: ImportedMachineEntry[];
  rootMachineName: string | null;
  linkedChildNames: string[];
  additionalRootNames: string[];
  parentToChildren: Record<string, string[]>;
  missingReferences: MissingSubMachineRef[];
  duplicateNames: DuplicateMachineWarning[];
  errors: ImportFileError[];
  primaryFormat: 'json' | 'yaml';
  /** Number of imported machines that were automatically paired with a standalone layout sidecar file. */
  pairedLayoutCount: number;
  /** Standalone layout sidecars that did not match any state machine in the same import batch (can be applied to existing workspace machines). */
  unpairedLayouts: ImportedLayoutSidecarEntry[];
}

interface RawParsedMachine {
  rawObj: SeataStateMachineJson;
  filename: string;
  docIndex: number;
  detectedFormat: 'json' | 'yaml';
  yamlTemplate?: string;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isSeataMachineObject(value: unknown): value is SeataStateMachineJson {
  if (!isPlainObject(value)) return false;
  if (isLayoutSidecarObject(value)) return false;
  return isPlainObject(value.States);
}

function deriveFallbackMachineName(filename: string, index: number): string {
  const stem = filename
    .replace(/^.*[\\/]/, '')
    .replace(/\.(layout|style)\.(json|ya?ml)$/i, '')
    .replace(/\.(json|ya?ml)$/i, '')
    .replace(/\.(saga|statemachine)$/i, '')
    .replace(/[^A-Za-z0-9_-]/g, '_')
    .trim();
  if (!stem) {
    return index === 0 ? 'importedStateMachine' : `importedStateMachine_${index + 1}`;
  }
  return index === 0 ? stem : `${stem}_${index + 1}`;
}

function extractSubMachineReferences(graph: SagaGraph): string[] {
  const refs = new Set<string>();
  for (const node of graph.nodes) {
    if (node.type === 'SubStateMachine') {
      const target = (node.stateMachineName ?? '').trim();
      if (target) refs.add(target);
    }
  }
  return Array.from(refs);
}

function splitRawYamlDocuments(rawYaml: string): string[] {
  // Split on standard YAML document separator lines (`---`) while preserving
  // each document's leading/inline `#` comments cleanly.
  const lines = rawYaml.split(/\r?\n/);
  const chunks: string[][] = [];
  let current: string[] = [];

  for (const line of lines) {
    if (/^\s*---\s*(#.*)?$/.test(line)) {
      if (current.some((l) => l.trim() && !l.trim().startsWith('#'))) {
        chunks.push(current);
        current = [];
      } else {
        current.push(line);
      }
    } else if (/^\s*\.\.\.\s*(#.*)?$/.test(line)) {
      if (current.some((l) => l.trim() && !l.trim().startsWith('#'))) {
        chunks.push(current);
        current = [];
      }
    } else {
      current.push(line);
    }
  }

  if (current.some((l) => l.trim() && !l.trim().startsWith('#'))) {
    chunks.push(current);
  }

  return chunks.length > 0 ? chunks.map((c) => c.join('\n')) : [rawYaml];
}

function parseSingleSourceFile(file: ImportedSourceFile): {
  rawMachines: RawParsedMachine[];
  layouts: ImportedLayoutSidecarEntry[];
  error?: string;
} {
  const trimmed = file.content.trim();
  if (!trimmed) {
    return { rawMachines: [], layouts: [], error: 'File is empty.' };
  }

  const lower = file.filename.toLowerCase();
  const isJsonExt = lower.endsWith('.json');
  const isYamlExt = lower.endsWith('.yaml') || lower.endsWith('.yml');
  const looksJson = trimmed.startsWith('{') || trimmed.startsWith('[');
  const expectsLayout = isLayoutSidecarFilename(file.filename);

  if (isJsonExt || (!isYamlExt && looksJson)) {
    try {
      const parsed = JSON.parse(trimmed) as unknown;
      const rawMachines: RawParsedMachine[] = [];
      const layouts: ImportedLayoutSidecarEntry[] = [];

      const classifyItem = (item: unknown, idx: number): boolean => {
        if (isLayoutSidecarObject(item)) {
          const fallbackName = deriveFallbackMachineName(file.filename, idx);
          layouts.push({
            sidecar: normalizeParsedLayoutSidecar(item, fallbackName),
            filename: file.filename,
            detectedFormat: 'json',
          });
          return true;
        }
        if (isSeataMachineObject(item)) {
          rawMachines.push({
            rawObj: item,
            filename: file.filename,
            docIndex: idx,
            detectedFormat: 'json',
          });
          return true;
        }
        return false;
      };

      if (Array.isArray(parsed)) {
        parsed.forEach((item, idx) => classifyItem(item, idx));
        if (rawMachines.length === 0 && layouts.length === 0) {
          return {
            rawMachines: [],
            layouts: [],
            error:
              'JSON array does not contain any valid Seata StateMachine or layout sidecar object.',
          };
        }
      } else if (isPlainObject(parsed) && Array.isArray(parsed.stateMachines)) {
        parsed.stateMachines.forEach((item, idx) => classifyItem(item, idx));
        if (Array.isArray(parsed.layouts)) {
          parsed.layouts.forEach((item, idx) => classifyItem(item, idx));
        }
        if (rawMachines.length === 0 && layouts.length === 0) {
          return {
            rawMachines: [],
            layouts: [],
            error:
              '"stateMachines" array contains no valid Seata StateMachine objects.',
          };
        }
      } else if (!classifyItem(parsed, 0)) {
        return {
          rawMachines: [],
          layouts: [],
          error: expectsLayout
            ? 'Layout sidecar JSON must declare Type "SEATA_SAGA_LAYOUT" and "States" bounds.'
            : 'JSON must be a valid Seata StateMachine object (or layout sidecar / array) containing "States".',
        };
      }

      return { rawMachines, layouts };
    } catch (err) {
      return {
        rawMachines: [],
        layouts: [],
        error: err instanceof Error ? err.message : 'Invalid JSON syntax.',
      };
    }
  }

  // YAML path (supports single-document and multi-document `---` YAML, including logic + layout pairs)
  try {
    const docs = parseAllDocuments(file.content);
    const nonEmptyDocs = docs.filter((doc) => {
      if (doc.errors.length > 0) return true;
      const js = doc.toJS();
      return js !== null && js !== undefined;
    });

    if (nonEmptyDocs.length === 0) {
      return {
        rawMachines: [],
        layouts: [],
        error: 'YAML contains no state machine or layout definitions.',
      };
    }

    const rawChunks = splitRawYamlDocuments(file.content);
    const rawMachines: RawParsedMachine[] = [];
    const layouts: ImportedLayoutSidecarEntry[] = [];

    for (let i = 0; i < nonEmptyDocs.length; i += 1) {
      const doc = nonEmptyDocs[i];
      if (doc.errors.length > 0) {
        return {
          rawMachines: [],
          layouts: [],
          error: doc.errors[0].message,
        };
      }
      const js = doc.toJS() as unknown;
      const templateSlice =
        nonEmptyDocs.length === 1
          ? file.content
          : rawChunks[i] ?? doc.toString();

      if (isLayoutSidecarObject(js)) {
        const fallbackName = deriveFallbackMachineName(file.filename, i);
        layouts.push({
          sidecar: normalizeParsedLayoutSidecar(js, fallbackName),
          filename: file.filename,
          detectedFormat: 'yaml',
          layoutYamlTemplate: templateSlice,
        });
      } else if (isSeataMachineObject(js)) {
        rawMachines.push({
          rawObj: js,
          filename: file.filename,
          docIndex: i,
          detectedFormat: 'yaml',
          yamlTemplate: templateSlice,
        });
      } else {
        return {
          rawMachines: [],
          layouts: [],
          error: expectsLayout
            ? 'Invalid layout sidecar YAML: missing required "States" mapping.'
            : 'Invalid Seata StateMachine YAML: missing required "States" mapping.',
        };
      }
    }

    return { rawMachines, layouts };
  } catch (err) {
    return {
      rawMachines: [],
      layouts: [],
      error: err instanceof Error ? err.message : 'Invalid YAML syntax.',
    };
  }
}

function countReachableDescendants(
  startName: string,
  adjacency: Record<string, string[]>
): number {
  const visited = new Set<string>([startName]);
  const queue: string[] = [...(adjacency[startName] ?? [])];
  while (queue.length > 0) {
    const curr = queue.shift()!;
    if (visited.has(curr)) continue;
    visited.add(curr);
    for (const next of adjacency[curr] ?? []) {
      if (!visited.has(next)) queue.push(next);
    }
  }
  return visited.size - 1;
}

/**
 * Parses one or multiple Seata Saga JSON/YAML files (including companion
 * `*.layout.json` / `*.layout.yaml` sidecars, multi-document YAML `---`, and
 * JSON arrays). Automatically pairs logic files with their layout sidecar files
 * regardless of file order, resolves parent -> child `SubStateMachine`
 * references, and identifies the top-level root state machine.
 */
export function parseSeataImportBundle(
  files: ImportedSourceFile[],
  existingMachineNames?: ReadonlySet<string>
): ImportedBundleResult {
  const allRawMachines: RawParsedMachine[] = [];
  const allLayouts: ImportedLayoutSidecarEntry[] = [];
  const errors: ImportFileError[] = [];

  for (const file of files) {
    const parsed = parseSingleSourceFile(file);
    if (parsed.error) {
      errors.push({ filename: file.filename, error: parsed.error });
    } else {
      allRawMachines.push(...parsed.rawMachines);
      allLayouts.push(...parsed.layouts);
    }
  }

  // Index layout sidecars by exact StateMachineName and by normalized filename stem
  const layoutByMachineName = new Map<string, ImportedLayoutSidecarEntry>();
  const layoutByStem = new Map<string, ImportedLayoutSidecarEntry>();
  for (const layoutEntry of allLayouts) {
    const nameKey = layoutEntry.sidecar.StateMachineName.trim();
    if (nameKey) {
      layoutByMachineName.set(nameKey, layoutEntry);
    }
    const stem = normalizePairingStem(layoutEntry.filename);
    if (stem) {
      layoutByStem.set(stem, layoutEntry);
    }
  }

  const matchedLayoutSet = new Set<ImportedLayoutSidecarEntry>();
  const allEntries: ImportedMachineEntry[] = [];

  for (const item of allRawMachines) {
    const normalizedObj: SeataStateMachineJson = {
      ...item.rawObj,
      Name:
        typeof item.rawObj.Name === 'string' && item.rawObj.Name.trim()
          ? item.rawObj.Name.trim()
          : deriveFallbackMachineName(item.filename, item.docIndex),
    };

    const stem = normalizePairingStem(item.filename);
    const matchedLayout =
      layoutByMachineName.get(normalizedObj.Name) ??
      (stem ? layoutByStem.get(stem) : undefined);

    if (matchedLayout) {
      matchedLayoutSet.add(matchedLayout);
    }

    const combined = combineSeataMachineAndLayout(
      normalizedObj,
      matchedLayout?.sidecar ?? null,
      {
        yamlTemplate: item.yamlTemplate,
        layoutYamlTemplate: matchedLayout?.layoutYamlTemplate,
      }
    );

    allEntries.push({
      graph: combined.graph,
      filename: item.filename,
      layoutFilename: matchedLayout?.filename,
      layoutSource: combined.layoutSource,
      detectedFormat: item.detectedFormat,
      references: extractSubMachineReferences(combined.graph),
      autoLaidOut: combined.layoutSource === 'auto' && combined.graph.nodes.length > 1,
    });
  }

  const unpairedLayouts = allLayouts.filter((l) => !matchedLayoutSet.has(l));

  // Deduplicate machines by Name (last-wins, while recording duplicate warnings)
  const filesByName = new Map<string, string[]>();
  const dedupedMap = new Map<string, ImportedMachineEntry>();
  const insertionOrder: string[] = [];

  for (const entry of allEntries) {
    const name = entry.graph.meta.name;
    const seen = filesByName.get(name) ?? [];
    seen.push(entry.filename);
    filesByName.set(name, seen);

    if (!dedupedMap.has(name)) {
      insertionOrder.push(name);
    }
    dedupedMap.set(name, entry);
  }

  const duplicateNames: DuplicateMachineWarning[] = [];
  filesByName.forEach((filenames, machineName) => {
    if (filenames.length > 1) {
      duplicateNames.push({ machineName, filenames });
    }
  });

  const machines = insertionOrder.map((name) => dedupedMap.get(name)!);
  const pairedLayoutCount = machines.filter(
    (m) => m.layoutSource === 'sidecar'
  ).length;

  if (machines.length === 0) {
    return {
      machines: [],
      rootMachineName: null,
      linkedChildNames: [],
      additionalRootNames: [],
      parentToChildren: {},
      missingReferences: [],
      duplicateNames,
      errors,
      primaryFormat: allLayouts[0]?.detectedFormat ?? 'json',
      pairedLayoutCount: 0,
      unpairedLayouts,
    };
  }

  const importedNameSet = new Set(machines.map((m) => m.graph.meta.name));
  const inDegree = new Map<string, number>();
  const parentToChildren: Record<string, string[]> = {};
  const missingReferences: MissingSubMachineRef[] = [];

  for (const m of machines) {
    const mName = m.graph.meta.name;
    inDegree.set(mName, 0);
    parentToChildren[mName] = [];
  }

  for (const m of machines) {
    const parentName = m.graph.meta.name;
    for (const node of m.graph.nodes) {
      if (node.type !== 'SubStateMachine') continue;
      const target = (node.stateMachineName ?? '').trim();
      if (!target) continue;

      if (importedNameSet.has(target) && target !== parentName) {
        if (!parentToChildren[parentName].includes(target)) {
          parentToChildren[parentName].push(target);
          inDegree.set(target, (inDegree.get(target) ?? 0) + 1);
        }
      } else if (
        target !== parentName &&
        !(existingMachineNames && existingMachineNames.has(target))
      ) {
        missingReferences.push({
          parentMachine: parentName,
          stateName: node.name,
          missingSubMachine: target,
        });
      }
    }
  }

  // Pick the optimal root machine
  const ranked = [...machines].sort((a, b) => {
    const aName = a.graph.meta.name;
    const bName = b.graph.meta.name;
    const aIn = inDegree.get(aName) ?? 0;
    const bIn = inDegree.get(bName) ?? 0;
    if ((aIn === 0) !== (bIn === 0)) {
      return aIn === 0 ? -1 : 1;
    }
    if (aIn !== bIn) return aIn - bIn;

    const aDesc = countReachableDescendants(aName, parentToChildren);
    const bDesc = countReachableDescendants(bName, parentToChildren);
    if (aDesc !== bDesc) return bDesc - aDesc;

    const aOut = parentToChildren[aName]?.length ?? 0;
    const bOut = parentToChildren[bName]?.length ?? 0;
    if (aOut !== bOut) return bOut - aOut;

    return insertionOrder.indexOf(aName) - insertionOrder.indexOf(bName);
  });

  const rootEntry = ranked[0];
  const rootMachineName = rootEntry.graph.meta.name;

  // Order machines top-down: root first, then reachable children in BFS order
  const orderedNames: string[] = [];
  const visitedOrder = new Set<string>();
  const bfsQueue: string[] = [rootMachineName];
  while (bfsQueue.length > 0) {
    const curr = bfsQueue.shift()!;
    if (visitedOrder.has(curr)) continue;
    visitedOrder.add(curr);
    orderedNames.push(curr);
    for (const child of parentToChildren[curr] ?? []) {
      if (!visitedOrder.has(child)) bfsQueue.push(child);
    }
  }
  for (const m of ranked) {
    const name = m.graph.meta.name;
    if (!visitedOrder.has(name)) {
      visitedOrder.add(name);
      orderedNames.push(name);
    }
  }
  const orderedMachines = orderedNames.map((name) => dedupedMap.get(name)!);

  const linkedChildNames = orderedNames.filter(
    (name) => name !== rootMachineName && (inDegree.get(name) ?? 0) > 0
  );

  const additionalRootNames = orderedNames.filter(
    (name) => name !== rootMachineName && (inDegree.get(name) ?? 0) === 0
  );

  return {
    machines: orderedMachines,
    rootMachineName,
    linkedChildNames,
    additionalRootNames,
    parentToChildren,
    missingReferences,
    duplicateNames,
    errors,
    primaryFormat: rootEntry.detectedFormat,
    pairedLayoutCount,
    unpairedLayouts,
  };
}

export interface AppliedStandaloneLayoutInfo {
  layoutFilename: string;
  targetMachineName: string;
  matchedStates: number;
}

/**
 * Applies any standalone `.layout.json` / `.layout.yaml` sidecar files directly
 * onto matching machines already present in the workspace (preserving undo history).
 */
export function applyStandaloneLayoutsToWorkspace(
  ws: SubMachineWorkspaceState,
  layouts: ImportedLayoutSidecarEntry[],
  activeMachineName?: string
): {
  workspace: SubMachineWorkspaceState;
  applied: AppliedStandaloneLayoutInfo[];
} {
  if (layouts.length === 0) {
    return { workspace: ws, applied: [] };
  }

  const nextRegistry: Record<string, SagaGraph> = { ...ws.registry };
  const nextHistory = { ...ws.historyByMachine };
  const applied: AppliedStandaloneLayoutInfo[] = [];

  for (const entry of layouts) {
    const requestedName = entry.sidecar.StateMachineName.trim();
    let targetName =
      requestedName && nextRegistry[requestedName] ? requestedName : '';

    // If user imported a single standalone layout file whose name doesn't match
    // registry keys, fall back to active machine if at least one state overlaps.
    if (!targetName && layouts.length === 1 && activeMachineName && nextRegistry[activeMachineName]) {
      const activeGraph = nextRegistry[activeMachineName];
      const activeStateSet = new Set(activeGraph.nodes.map((n) => n.name));
      const hasOverlap = Object.keys(entry.sidecar.States).some((s) =>
        activeStateSet.has(s)
      );
      if (hasOverlap || entry.sidecar.Start?.bounds) {
        targetName = activeMachineName;
      }
    }

    if (!targetName) continue;

    const prevGraph = nextRegistry[targetName];
    const result = applyLayoutSidecarToGraph(
      prevGraph,
      entry.sidecar,
      entry.layoutYamlTemplate
    );

    nextRegistry[targetName] = result.graph;
    const prevHist = nextHistory[targetName] ?? { past: [], future: [] };
    nextHistory[targetName] = {
      past: [...prevHist.past.slice(-39), prevGraph],
      future: [],
    };

    applied.push({
      layoutFilename: entry.filename,
      targetMachineName: targetName,
      matchedStates: result.matchedStates,
    });
  }

  if (applied.length === 0) {
    return { workspace: ws, applied: [] };
  }

  return {
    workspace: {
      ...ws,
      registry: nextRegistry,
      historyByMachine: nextHistory,
    },
    applied,
  };
}

/**
 * Applies a parsed multi-file / multi-document import bundle to the workspace
 * registry so all parent and child machines (with auto-combined layout sidecars)
 * are immediately navigable via double-click drill-down and recursive simulation.
 */
export function applyImportedBundleToWorkspace(
  ws: SubMachineWorkspaceState,
  bundle: ImportedBundleResult
): SubMachineWorkspaceState {
  let nextWs = ws;

  if (bundle.machines.length > 0 && bundle.rootMachineName) {
    const nextRegistry: Record<string, SagaGraph> = { ...ws.registry };
    const nextHistory = { ...ws.historyByMachine };

    for (const entry of bundle.machines) {
      const name = entry.graph.meta.name;
      const prev = nextRegistry[name];
      nextRegistry[name] = entry.graph;

      if (prev) {
        const prevHist = nextHistory[name] ?? { past: [], future: [] };
        nextHistory[name] = {
          past: [...prevHist.past.slice(-39), prev],
          future: [],
        };
      }
    }

    nextWs = {
      registry: nextRegistry,
      historyByMachine: nextHistory,
      navStack: [{ machineName: bundle.rootMachineName }],
    };
  }

  if (bundle.unpairedLayouts.length > 0) {
    const activeName =
      nextWs.navStack[nextWs.navStack.length - 1]?.machineName;
    const { workspace: withLayouts } = applyStandaloneLayoutsToWorkspace(
      nextWs,
      bundle.unpairedLayouts,
      activeName
    );
    nextWs = withLayouts;
  }

  return nextWs;
}
