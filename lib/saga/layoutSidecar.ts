import {
  Document,
  Pair,
  isMap,
  isPair,
  isScalar,
  parseDocument,
} from 'yaml';
import {
  Bounds,
  EdgeAnchorOverride,
  NODE_DIMENSIONS,
  NodeAnchorSide,
  SagaEdge,
  SagaGraph,
  SagaNode,
  SeataEdgeStyle,
  SeataLayoutSidecar,
  SeataStateLayoutEntry,
  SeataStateMachineJson,
} from './types';
import {
  autoLayoutGraph,
  parseSeataJsonToGraph,
  serializeGraphToSeataJson,
  START_NODE_ID,
} from './serializer';
import {
  reconcileYamlMap,
  serializeGraphToSeataYaml,
  YAML_STRINGIFY_OPTIONS,
} from './yaml';
import { buildZipArchive, ZipEntryInput } from './zipBuilder';

const VALID_ANCHOR_SIDES = new Set<NodeAnchorSide>([
  'top',
  'right',
  'bottom',
  'left',
]);

const SEATA_STATE_TYPES = new Set([
  'ServiceTask',
  'ScriptTask',
  'Choice',
  'SubStateMachine',
  'CompensationTrigger',
  'Succeed',
  'Fail',
]);

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function getPairKeyString(pair: Pair): string {
  if (isScalar(pair.key)) {
    return String(pair.key.value ?? '');
  }
  return String(pair.key ?? '');
}

function sanitizeBounds(
  raw: unknown,
  fallbackDim?: { width: number; height: number }
): Bounds | undefined {
  if (!isPlainObject(raw)) return undefined;
  const x = Number(raw.x);
  const y = Number(raw.y);
  if (!Number.isFinite(x) || !Number.isFinite(y)) return undefined;
  const rawW = Number(raw.width);
  const rawH = Number(raw.height);
  const width =
    Number.isFinite(rawW) && rawW > 0
      ? Math.round(rawW)
      : fallbackDim?.width ?? 172;
  const height =
    Number.isFinite(rawH) && rawH > 0
      ? Math.round(rawH)
      : fallbackDim?.height ?? 74;
  return {
    x: Math.round(x),
    y: Math.round(y),
    width,
    height,
  };
}

function sanitizeEdgeAnchor(raw: unknown): EdgeAnchorOverride | undefined {
  if (!isPlainObject(raw)) return undefined;
  if (
    typeof raw.side !== 'string' ||
    !VALID_ANCHOR_SIDES.has(raw.side as NodeAnchorSide)
  ) {
    return undefined;
  }
  const ratio =
    typeof raw.ratio === 'number' && Number.isFinite(raw.ratio)
      ? Math.min(0.95, Math.max(0.05, raw.ratio))
      : 0.5;
  return {
    side: raw.side as NodeAnchorSide,
    ratio: Number(ratio.toFixed(3)),
  };
}

/**
 * Checks whether a filename follows the sidecar layout naming convention
 * (`*.layout.json`, `*.layout.yaml`, `*.layout.yml`, `*.style.json`, `*.style.yaml`, `*.style.yml`).
 */
export function isLayoutSidecarFilename(filename: string): boolean {
  const lower = filename.trim().toLowerCase();
  return /\.(layout|style)\.(json|ya?ml)$/.test(lower);
}

/**
 * Detects whether a parsed JSON/YAML object is a Seata Saga Layout Sidecar
 * rather than a Seata StateMachine definition.
 */
export function isLayoutSidecarObject(
  value: unknown
): value is SeataLayoutSidecar {
  if (!isPlainObject(value)) return false;
  if (value.Type === 'SEATA_SAGA_LAYOUT') {
    return isPlainObject(value.States);
  }
  // Duck-type fallback: has StateMachineName + States where entries contain bounds/edges
  // and do NOT declare Seata state machine Types like ServiceTask/Choice/Succeed.
  if (typeof value.StateMachineName === 'string' && isPlainObject(value.States)) {
    const entries = Object.values(value.States);
    if (entries.length === 0) return true;
    const looksLikeLogic = entries.some(
      (st) => isPlainObject(st) && typeof st.Type === 'string' && SEATA_STATE_TYPES.has(st.Type)
    );
    if (looksLikeLogic) return false;
    return entries.some(
      (st) => isPlainObject(st) && (isPlainObject(st.bounds) || isPlainObject(st.edges))
    );
  }
  return false;
}

/**
 * Normalizes a filename to a pairing stem so `order.saga.yaml` pairs with
 * `order.saga.layout.yaml`, `order.layout.yaml`, `order.layout.json`, or `order.style.yaml`.
 */
export function normalizePairingStem(filename: string): string {
  return filename
    .replace(/^.*[\\/]/, '')
    .replace(/\.(json|ya?ml)$/i, '')
    .replace(/\.(layout|style)$/i, '')
    .replace(/\.(saga|statemachine)$/i, '')
    .trim()
    .toLowerCase();
}

/**
 * Derives the pure state machine logic filename (without layout coordinates).
 */
export function deriveLogicFilename(
  machineNameOrFile: string,
  format: 'json' | 'yaml'
): string {
  const ext = format === 'yaml' ? 'yaml' : 'json';
  const trimmed = machineNameOrFile.trim();
  if (!trimmed) return `seata-saga-statemachine.${ext}`;
  const base = trimmed
    .replace(/^.*[\\/]/, '')
    .replace(/\.(layout|style)\.(json|ya?ml)$/i, '')
    .replace(/\.(json|ya?ml)$/i, '');
  return `${base || 'seata-saga-statemachine'}.${ext}`;
}

/**
 * Derives the companion layout sidecar filename for a given state machine name or filename.
 * Examples:
 * - `reduceInventoryAndBalance` + `'json'` -> `reduceInventoryAndBalance.layout.json`
 * - `orderFulfillment.saga.yaml` + `'yaml'` -> `orderFulfillment.saga.layout.yaml`
 */
export function deriveLayoutFilename(
  machineNameOrFile: string,
  format: 'json' | 'yaml'
): string {
  const ext = format === 'yaml' ? 'yaml' : 'json';
  const trimmed = machineNameOrFile.trim();
  if (!trimmed) return `seata-saga-statemachine.layout.${ext}`;
  const base = trimmed
    .replace(/^.*[\\/]/, '')
    .replace(/\.(layout|style)\.(json|ya?ml)$/i, '')
    .replace(/\.(json|ya?ml)$/i, '');
  return `${base || 'seata-saga-statemachine'}.layout.${ext}`;
}

/**
 * Extracts all visual coordinates (`Start.bounds`, `States.<name>.bounds`, and
 * pinned Catch `sourceAnchor` overrides) from a `SagaGraph` into a standalone
 * `SeataLayoutSidecar` object.
 */
export function extractLayoutSidecarFromGraph(
  graph: SagaGraph
): SeataLayoutSidecar {
  const nodeById = new Map(graph.nodes.map((n) => [n.id, n]));
  const startNode = graph.nodes.find((n) => n.type === 'StartState');
  const states: Record<string, SeataStateLayoutEntry> = {};

  for (const node of graph.nodes) {
    if (node.type === 'StartState') continue;

    const entry: SeataStateLayoutEntry = {
      bounds: {
        x: Math.round(node.x),
        y: Math.round(node.y),
        width: Math.round(node.width),
        height: Math.round(node.height),
      },
    };

    const anchoredCatchEdges = graph.edges.filter(
      (e) =>
        e.source === node.id &&
        e.type === 'Catch' &&
        e.sourceAnchor &&
        nodeById.has(e.target)
    );

    if (anchoredCatchEdges.length > 0) {
      const edgesMap: Record<string, SeataEdgeStyle> = {};
      for (const edge of anchoredCatchEdges) {
        const targetNode = nodeById.get(edge.target);
        if (!targetNode || !edge.sourceAnchor) continue;
        edgesMap[targetNode.name] = {
          sourceAnchor: {
            side: edge.sourceAnchor.side,
            ratio: Number(edge.sourceAnchor.ratio.toFixed(3)),
          },
        };
      }
      if (Object.keys(edgesMap).length > 0) {
        entry.edges = edgesMap;
      }
    }

    states[node.name] = entry;
  }

  const sidecar: SeataLayoutSidecar = {
    SchemaVersion: '1.0',
    Type: 'SEATA_SAGA_LAYOUT',
    StateMachineName: graph.meta.name || 'untitledStateMachine',
    States: states,
  };

  if (startNode) {
    sidecar.Start = {
      bounds: {
        x: Math.round(startNode.x),
        y: Math.round(startNode.y),
        width: Math.round(startNode.width),
        height: Math.round(startNode.height),
      },
    };
  }

  return sidecar;
}

export function serializeLayoutSidecarToJson(
  sidecar: SeataLayoutSidecar
): string {
  return JSON.stringify(sidecar, null, 2);
}

export function serializeLayoutSidecarToYaml(
  sidecar: SeataLayoutSidecar,
  existingTemplate?: string
): string {
  const cleaned = JSON.parse(JSON.stringify(sidecar)) as Record<string, unknown>;

  if (existingTemplate) {
    try {
      const doc = parseDocument(existingTemplate);
      if (doc.errors.length === 0 && isMap(doc.contents)) {
        reconcileYamlMap(doc, doc.contents, cleaned);
        return doc.toString(YAML_STRINGIFY_OPTIONS);
      }
    } catch {
      // Fallback cleanly to a fresh document if template is unparseable
    }
  }

  const freshDoc = new Document(cleaned);
  return freshDoc.toString(YAML_STRINGIFY_OPTIONS);
}

export function renameStateInLayoutYamlTemplate(
  rawYaml: string | undefined,
  oldName: string,
  newName: string
): string | undefined {
  if (!rawYaml) return rawYaml;
  try {
    const doc = parseDocument(rawYaml);
    if (doc.errors.length > 0 || !isMap(doc.contents)) {
      return rawYaml;
    }
    const statesNode = doc.contents.get('States', true);
    if (isMap(statesNode)) {
      for (const item of statesNode.items) {
        if (isPair(item) && getPairKeyString(item) === oldName) {
          if (isScalar(item.key)) {
            item.key.value = newName;
          } else {
            item.key = doc.createNode(newName);
          }
          break;
        }
      }
    }
    return doc.toString(YAML_STRINGIFY_OPTIONS);
  } catch {
    return rawYaml;
  }
}

export interface SplitSerializedOutput {
  logicText: string;
  layoutText: string;
  logicFileName: string;
  layoutFileName: string;
}

/**
 * Splits a `SagaGraph` into two independent files:
 * 1. Pure Seata StateMachine JSON (zero `style` / `edge` noise)
 * 2. Companion Layout Sidecar JSON (`*.layout.json`)
 */
export function serializeGraphToSplitJson(
  graph: SagaGraph
): SplitSerializedOutput {
  const logicObj = serializeGraphToSeataJson(graph, { includeLayout: false });
  const sidecar = extractLayoutSidecarFromGraph(graph);
  const name = graph.meta.name || 'seata-saga-statemachine';
  return {
    logicText: JSON.stringify(logicObj, null, 2),
    layoutText: serializeLayoutSidecarToJson(sidecar),
    logicFileName: deriveLogicFilename(name, 'json'),
    layoutFileName: deriveLayoutFilename(name, 'json'),
  };
}

/**
 * Splits a `SagaGraph` into two independent YAML files while preserving `#`
 * comments in both the state machine logic file and the layout sidecar file.
 */
export function serializeGraphToSplitYaml(
  graph: SagaGraph
): SplitSerializedOutput {
  const logicText = serializeGraphToSeataYaml(graph, { includeLayout: false });
  const sidecar = extractLayoutSidecarFromGraph(graph);
  const layoutText = serializeLayoutSidecarToYaml(
    sidecar,
    graph.layoutYamlTemplate
  );
  const name = graph.meta.name || 'seata-saga-statemachine';
  return {
    logicText,
    layoutText,
    logicFileName: deriveLogicFilename(name, 'yaml'),
    layoutFileName: deriveLayoutFilename(name, 'yaml'),
  };
}

export function normalizeParsedLayoutSidecar(
  raw: unknown,
  fallbackMachineName?: string
): SeataLayoutSidecar {
  if (!isLayoutSidecarObject(raw)) {
    throw new Error(
      'Invalid layout sidecar: expected Type "SEATA_SAGA_LAYOUT" with a "States" mapping.'
    );
  }

  const rawStates = raw.States ?? {};
  const normalizedStates: Record<string, SeataStateLayoutEntry> = {};

  for (const [stateName, entryRaw] of Object.entries(rawStates)) {
    if (!isPlainObject(entryRaw)) continue;
    const entry: SeataStateLayoutEntry = {};
    const bounds = sanitizeBounds(entryRaw.bounds);
    if (bounds) {
      entry.bounds = bounds;
    }

    if (isPlainObject(entryRaw.edges)) {
      const normalizedEdges: Record<string, SeataEdgeStyle> = {};
      for (const [targetName, edgeRaw] of Object.entries(entryRaw.edges)) {
        if (!isPlainObject(edgeRaw)) continue;
        // Support both `{ sourceAnchor: { side, ratio } }` and `{ style: { sourceAnchor } }`
        const anchorCandidate =
          edgeRaw.sourceAnchor ??
          (isPlainObject(edgeRaw.style) ? edgeRaw.style.sourceAnchor : undefined);
        const sourceAnchor = sanitizeEdgeAnchor(anchorCandidate);
        if (sourceAnchor) {
          normalizedEdges[targetName] = { sourceAnchor };
        }
      }
      if (Object.keys(normalizedEdges).length > 0) {
        entry.edges = normalizedEdges;
      }
    }

    if (entry.bounds || entry.edges) {
      normalizedStates[stateName] = entry;
    }
  }

  const startRaw = isPlainObject(raw.Start) ? raw.Start.bounds : undefined;
  const startBounds = sanitizeBounds(startRaw, NODE_DIMENSIONS.StartState);

  const sidecar: SeataLayoutSidecar = {
    SchemaVersion: '1.0',
    Type: 'SEATA_SAGA_LAYOUT',
    StateMachineName:
      typeof raw.StateMachineName === 'string' && raw.StateMachineName.trim()
        ? raw.StateMachineName.trim()
        : fallbackMachineName || 'untitledStateMachine',
    States: normalizedStates,
  };

  if (startBounds) {
    sidecar.Start = { bounds: startBounds };
  }

  return sidecar;
}

export function parseLayoutSidecarSource(
  rawText: string,
  hint?: 'json' | 'yaml'
): { sidecar: SeataLayoutSidecar; detectedFormat: 'json' | 'yaml' } {
  const trimmed = rawText.trim();
  if (!trimmed) {
    throw new Error('Layout sidecar content is empty.');
  }

  const looksJson = trimmed.startsWith('{');
  if (hint === 'json' || (!hint && looksJson)) {
    const parsed = JSON.parse(trimmed) as unknown;
    return {
      sidecar: normalizeParsedLayoutSidecar(parsed),
      detectedFormat: 'json',
    };
  }

  const doc = parseDocument(rawText);
  if (doc.errors.length > 0) {
    throw new Error(doc.errors[0].message);
  }
  const js = doc.toJS() as unknown;
  return {
    sidecar: normalizeParsedLayoutSidecar(js),
    detectedFormat: 'yaml',
  };
}

export function formatLayoutSidecarYaml(rawYaml: string): string {
  // Validate sidecar schema while preserving every YAML `#` comment node
  parseLayoutSidecarSource(rawYaml, 'yaml');
  const doc = parseDocument(rawYaml);
  return doc.toString(YAML_STRINGIFY_OPTIONS);
}

export interface ApplyLayoutSidecarResult {
  graph: SagaGraph;
  matchedStates: number;
  missingStates: string[];
  unmatchedStates: string[];
}

function rectsOverlap(
  a: { x: number; y: number; width: number; height: number },
  b: { x: number; y: number; width: number; height: number },
  pad = 24
): boolean {
  return !(
    a.x + a.width + pad <= b.x ||
    b.x + b.width + pad <= a.x ||
    a.y + a.height + pad <= b.y ||
    b.y + b.height + pad <= a.y
  );
}

/**
 * Applies a standalone `SeataLayoutSidecar` onto an existing `SagaGraph`.
 * - Matched states receive their exact saved bounds and pinned Catch anchors.
 * - Any newly added state missing from the sidecar is placed in a clean,
 *   non-overlapping slot near its connected predecessor/successor instead of
 *   resetting the entire diagram.
 */
export function applyLayoutSidecarToGraph(
  graph: SagaGraph,
  sidecar: SeataLayoutSidecar,
  layoutYamlTemplate?: string
): ApplyLayoutSidecarResult {
  const stateEntries = sidecar.States ?? {};
  const graphStateNames = new Set(
    graph.nodes.filter((n) => n.type !== 'StartState').map((n) => n.name)
  );

  const unmatchedStates = Object.keys(stateEntries).filter(
    (name) => !graphStateNames.has(name)
  );
  const missingStates: string[] = [];
  let matchedStates = 0;

  const placedNodes: SagaNode[] = [];
  const pendingNodes: SagaNode[] = [];

  for (const node of graph.nodes) {
    if (node.type === 'StartState') {
      if (sidecar.Start?.bounds) {
        const b = sidecar.Start.bounds;
        placedNodes.push({
          ...node,
          x: b.x,
          y: b.y,
          width: b.width || NODE_DIMENSIONS.StartState.width,
          height: b.height || NODE_DIMENSIONS.StartState.height,
        });
      } else {
        placedNodes.push(node);
      }
      continue;
    }

    const entry = stateEntries[node.name];
    if (entry?.bounds) {
      matchedStates += 1;
      const dim = NODE_DIMENSIONS[node.type] ?? NODE_DIMENSIONS.ServiceTask;
      placedNodes.push({
        ...node,
        x: entry.bounds.x,
        y: entry.bounds.y,
        width: entry.bounds.width || dim.width,
        height: entry.bounds.height || dim.height,
      });
    } else {
      missingStates.push(node.name);
      pendingNodes.push(node);
    }
  }

  // Place any states missing from the sidecar near a connected neighbor without colliding
  const placedById = new Map(placedNodes.map((n) => [n.id, n]));
  for (const pending of pendingNodes) {
    let candidateX = pending.x;
    let candidateY = pending.y;

    const incomingEdge = graph.edges.find(
      (e) => e.target === pending.id && placedById.has(e.source)
    );
    const outgoingEdge = graph.edges.find(
      (e) => e.source === pending.id && placedById.has(e.target)
    );

    if (incomingEdge) {
      const src = placedById.get(incomingEdge.source)!;
      if (incomingEdge.type === 'Compensation') {
        candidateX = src.x;
        candidateY = src.y + src.height + 76;
      } else {
        candidateX = src.x + src.width + 84;
        candidateY = src.y;
      }
    } else if (outgoingEdge) {
      const tgt = placedById.get(outgoingEdge.target)!;
      candidateX = Math.max(40, tgt.x - pending.width - 84);
      candidateY = tgt.y;
    } else if (placedNodes.length > 0) {
      const maxX = Math.max(...placedNodes.map((n) => n.x + n.width));
      const minY = Math.min(...placedNodes.map((n) => n.y));
      candidateX = maxX + 84;
      candidateY = minY;
    }

    // Shift downward until free of collisions with already-placed nodes
    let candidate = {
      ...pending,
      x: Math.round(candidateX),
      y: Math.round(candidateY),
    };
    let guard = 0;
    while (
      placedNodes.some((other) => rectsOverlap(candidate, other)) &&
      guard < 24
    ) {
      candidate = { ...candidate, y: candidate.y + pending.height + 48 };
      guard += 1;
    }

    placedNodes.push(candidate);
    placedById.set(candidate.id, candidate);
  }

  // Preserve original node ordering from graph
  const finalNodeMap = new Map(placedNodes.map((n) => [n.id, n]));
  const nextNodes = graph.nodes.map((n) => finalNodeMap.get(n.id) ?? n);

  // Apply Catch sourceAnchor overrides from sidecar
  const nodeNameById = new Map(nextNodes.map((n) => [n.id, n.name]));
  const nextEdges: SagaEdge[] = graph.edges.map((edge) => {
    if (edge.type !== 'Catch') return edge;
    const srcName = nodeNameById.get(edge.source);
    const tgtName = nodeNameById.get(edge.target);
    if (!srcName || !tgtName) return edge;
    const pinned = stateEntries[srcName]?.edges?.[tgtName]?.sourceAnchor;
    if (pinned) {
      return { ...edge, sourceAnchor: { ...pinned } };
    }
    // If sidecar explicitly defines this state without a pinned anchor for this edge,
    // revert to automatic 360-degree anchor tracking.
    if (stateEntries[srcName]) {
      const { sourceAnchor: _removed, ...rest } = edge;
      return rest;
    }
    return edge;
  });

  return {
    graph: {
      ...graph,
      nodes: nextNodes,
      edges: nextEdges,
      layoutYamlTemplate:
        layoutYamlTemplate !== undefined
          ? layoutYamlTemplate
          : graph.layoutYamlTemplate,
    },
    matchedStates,
    missingStates,
    unmatchedStates,
  };
}

export interface CombineMachineAndLayoutResult {
  graph: SagaGraph;
  layoutSource: 'sidecar' | 'inline' | 'auto';
  matchedStates: number;
  missingStates: string[];
  unmatchedStates: string[];
}

function hasInlineLayout(raw: SeataStateMachineJson): boolean {
  if (raw.style?.bounds) return true;
  const states = raw.States ?? {};
  return Object.values(states).some((st) => Boolean(st?.style?.bounds));
}

/**
 * Combines a Seata StateMachine definition with an optional standalone Layout Sidecar.
 * Precedence:
 * 1. Explicit `sidecar` (highest priority)
 * 2. Legacy inline `style.bounds` inside the state machine file
 * 3. Automatic semantic swimlane layout (`autoLayoutGraph`)
 */
export function combineSeataMachineAndLayout(
  logicRaw: SeataStateMachineJson,
  sidecar?: SeataLayoutSidecar | null,
  options?: {
    yamlTemplate?: string;
    layoutYamlTemplate?: string;
  }
): CombineMachineAndLayoutResult {
  const inlinePresent = hasInlineLayout(logicRaw);
  let baseGraph = parseSeataJsonToGraph(logicRaw);

  if (options?.yamlTemplate !== undefined) {
    baseGraph = { ...baseGraph, yamlTemplate: options.yamlTemplate };
  }

  if (sidecar) {
    const applied = applyLayoutSidecarToGraph(
      baseGraph,
      sidecar,
      options?.layoutYamlTemplate
    );
    const hasStart = Boolean(sidecar.Start?.bounds);
    if (applied.matchedStates === 0 && !hasStart && !inlinePresent) {
      const autoGraph = autoLayoutGraph(applied.graph);
      return {
        graph: autoGraph,
        layoutSource: 'auto',
        matchedStates: 0,
        missingStates: applied.missingStates,
        unmatchedStates: applied.unmatchedStates,
      };
    }
    return {
      graph: applied.graph,
      layoutSource: 'sidecar',
      matchedStates: applied.matchedStates,
      missingStates: applied.missingStates,
      unmatchedStates: applied.unmatchedStates,
    };
  }

  return {
    graph: baseGraph,
    layoutSource: inlinePresent ? 'inline' : 'auto',
    matchedStates: inlinePresent
      ? baseGraph.nodes.filter((n) => n.type !== 'StartState').length
      : 0,
    missingStates: [],
    unmatchedStates: [],
  };
}

/**
 * Traverses reachable `SubStateMachine` references starting from `rootName` (BFS)
 * so project-wide split export bundles include the root and all linked sub-machines.
 */
export function collectReachableMachineNames(
  registry: Record<string, SagaGraph>,
  rootName: string
): string[] {
  const result: string[] = [];
  const visited = new Set<string>();
  const queue: string[] = [rootName];

  while (queue.length > 0) {
    const current = queue.shift()!;
    if (visited.has(current)) continue;
    const graph = registry[current];
    if (!graph) continue;
    visited.add(current);
    result.push(current);

    for (const node of graph.nodes) {
      if (node.type === 'SubStateMachine') {
        const target = (node.stateMachineName ?? '').trim();
        if (target && registry[target] && !visited.has(target)) {
          queue.push(target);
        }
      }
    }
  }

  return result;
}

/**
 * Produces split-file ZIP entries (`<name>.<ext>` + `<name>.layout.<ext>`)
 * for one or more state machine graphs.
 */
export function buildSplitExportEntries(
  graphs: SagaGraph[],
  format: 'json' | 'yaml'
): ZipEntryInput[] {
  const entries: ZipEntryInput[] = [];
  const seenNames = new Set<string>();

  for (const graph of graphs) {
    const split =
      format === 'yaml'
        ? serializeGraphToSplitYaml(graph)
        : serializeGraphToSplitJson(graph);

    if (!seenNames.has(split.logicFileName)) {
      seenNames.add(split.logicFileName);
      entries.push({
        path: split.logicFileName,
        content: split.logicText,
      });
    }
    if (!seenNames.has(split.layoutFileName)) {
      seenNames.add(split.layoutFileName);
      entries.push({
        path: split.layoutFileName,
        content: split.layoutText,
      });
    }
  }

  return entries;
}

export function buildSplitExportZip(
  graphs: SagaGraph[],
  format: 'json' | 'yaml'
): Uint8Array {
  return buildZipArchive(buildSplitExportEntries(graphs, format));
}
