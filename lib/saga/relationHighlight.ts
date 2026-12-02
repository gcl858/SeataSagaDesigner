import {
  SagaEdge,
  SagaGraph,
  SagaNode,
  SeataEdgeType,
  SeataStateType,
} from './types';

export type RelationHighlightScope = 'direct' | 'lineage';

export type RelationHighlightAnchor =
  | { kind: 'node'; id: string }
  | { kind: 'edge'; id: string };

export type RelationNodeRole = 'focus' | 'upstream' | 'downstream' | 'both';

export type RelationEdgeDirection = 'focus' | 'upstream' | 'downstream' | 'both';

export interface RelationNodeHighlight {
  role: RelationNodeRole;
  /** Minimum hop distance from the anchor (0 for the anchor itself). */
  distance: number;
}

export interface RelationEdgeHighlight {
  direction: RelationEdgeDirection;
  /** Minimum hop distance from the anchor (0 for a focused edge, 1 for direct edges). */
  distance: number;
}

export interface RelationNeighborItem {
  nodeId: string;
  nodeName: string;
  nodeType: SeataStateType;
  isForCompensation?: boolean;
  /** Primary edge type connecting this neighbor (prioritizes Catch/Compensation when applicable). */
  primaryEdgeType: SeataEdgeType;
  /** All distinct edge types linking along the shortest step to/from this neighbor. */
  edgeTypes: SeataEdgeType[];
  /** Hop distance from the focal anchor (1 = direct neighbor). */
  distance: number;
  /** True when the node appears in both upstream and downstream sets (cycle/mutual link). */
  isBidirectional: boolean;
}

export interface RelationEdgeFocusSummary {
  edgeId: string;
  edgeType: SeataEdgeType;
  label: string;
  sourceNodeId: string;
  sourceNodeName: string;
  targetNodeId: string;
  targetNodeName: string;
}

export interface RelationHighlightResult {
  active: boolean;
  anchor: RelationHighlightAnchor | null;
  scope: RelationHighlightScope;
  focusNodeName: string | null;
  edgeFocus: RelationEdgeFocusSummary | null;
  nodeHighlights: Map<string, RelationNodeHighlight>;
  edgeHighlights: Map<string, RelationEdgeHighlight>;
  upstreamItems: RelationNeighborItem[];
  downstreamItems: RelationNeighborItem[];
}

export const EMPTY_RELATION_HIGHLIGHT: RelationHighlightResult = {
  active: false,
  anchor: null,
  scope: 'direct',
  focusNodeName: null,
  edgeFocus: null,
  nodeHighlights: new Map(),
  edgeHighlights: new Map(),
  upstreamItems: [],
  downstreamItems: [],
};

const EDGE_TYPE_PRIORITY: Record<SeataEdgeType, number> = {
  Transition: 1,
  Choice: 2,
  Default: 3,
  Catch: 4,
  Compensation: 5,
};

function pickPrimaryEdgeType(types: Set<SeataEdgeType>): SeataEdgeType {
  let best: SeataEdgeType = 'Transition';
  let bestScore = -1;
  types.forEach((t) => {
    const score = EDGE_TYPE_PRIORITY[t] ?? 0;
    if (score > bestScore) {
      bestScore = score;
      best = t;
    }
  });
  return best;
}

function summarizeEdgeLabel(edge: SagaEdge): string {
  if (edge.type === 'Compensation') return 'Compensate';
  if (edge.type === 'Catch') {
    if (edge.exceptions && edge.exceptions.length > 0) {
      const first = edge.exceptions[0].split('.').pop() || edge.exceptions[0];
      return edge.exceptions.length > 1
        ? `Catch: ${first} +${edge.exceptions.length - 1}`
        : `Catch: ${first}`;
    }
    return 'Catch';
  }
  if (edge.type === 'Default') return 'Default';
  if (edge.type === 'Choice' && edge.expression) {
    return edge.expression;
  }
  return 'Next';
}

function buildNeighborItems(
  directionNodes: Map<string, { distance: number; edgeTypes: Set<SeataEdgeType> }>,
  oppositeNodeIds: Set<string>,
  nodeMap: Map<string, SagaNode>
): RelationNeighborItem[] {
  const items: RelationNeighborItem[] = [];

  directionNodes.forEach((info, nodeId) => {
    const node = nodeMap.get(nodeId);
    if (!node) return;
    const edgeTypes = Array.from(info.edgeTypes);
    items.push({
      nodeId,
      nodeName: node.name,
      nodeType: node.type,
      isForCompensation: node.isForCompensation,
      primaryEdgeType: pickPrimaryEdgeType(info.edgeTypes),
      edgeTypes,
      distance: info.distance,
      isBidirectional: oppositeNodeIds.has(nodeId),
    });
  });

  // Sort by hop distance first, then standard flow before Catch/Compensation, then canvas Y/X, then name
  items.sort((a, b) => {
    if (a.distance !== b.distance) return a.distance - b.distance;
    const prioA = EDGE_TYPE_PRIORITY[a.primaryEdgeType] ?? 0;
    const prioB = EDGE_TYPE_PRIORITY[b.primaryEdgeType] ?? 0;
    if (prioA !== prioB) return prioA - prioB;
    const nodeA = nodeMap.get(a.nodeId);
    const nodeB = nodeMap.get(b.nodeId);
    if (nodeA && nodeB && Math.abs(nodeA.y - nodeB.y) > 12) {
      return nodeA.y - nodeB.y;
    }
    return a.nodeName.localeCompare(b.nodeName);
  });

  return items;
}

/**
 * Pure graph relation spotlight calculator.
 * Computes upstream/downstream highlighted nodes, directional edge states,
 * and deduplicated quick-jump neighbor lists for a focal node or edge.
 */
export function computeNodeRelationHighlight(
  graph: SagaGraph,
  anchor: RelationHighlightAnchor | null,
  scope: RelationHighlightScope
): RelationHighlightResult {
  if (!anchor) {
    return {
      ...EMPTY_RELATION_HIGHLIGHT,
      scope,
    };
  }

  const nodeMap = new Map<string, SagaNode>(graph.nodes.map((n) => [n.id, n]));
  const edgeMap = new Map<string, SagaEdge>(graph.edges.map((e) => [e.id, e]));

  // Build adjacency lists (ignoring dangling edges whose endpoints do not exist)
  const incomingByNode = new Map<string, SagaEdge[]>();
  const outgoingByNode = new Map<string, SagaEdge[]>();

  graph.edges.forEach((edge) => {
    if (!nodeMap.has(edge.source) || !nodeMap.has(edge.target)) return;
    const outList = outgoingByNode.get(edge.source);
    if (outList) outList.push(edge);
    else outgoingByNode.set(edge.source, [edge]);

    const inList = incomingByNode.get(edge.target);
    if (inList) inList.push(edge);
    else incomingByNode.set(edge.target, [edge]);
  });

  const nodeHighlights = new Map<string, RelationNodeHighlight>();
  const edgeHighlights = new Map<string, RelationEdgeHighlight>();

  const upstreamNodes = new Map<
    string,
    { distance: number; edgeTypes: Set<SeataEdgeType> }
  >();
  const downstreamNodes = new Map<
    string,
    { distance: number; edgeTypes: Set<SeataEdgeType> }
  >();
  const upstreamEdges = new Map<string, number>();
  const downstreamEdges = new Map<string, number>();

  const recordNodeDirection = (
    targetMap: Map<string, { distance: number; edgeTypes: Set<SeataEdgeType> }>,
    nodeId: string,
    distance: number,
    edgeType: SeataEdgeType
  ) => {
    const existing = targetMap.get(nodeId);
    if (!existing) {
      targetMap.set(nodeId, { distance, edgeTypes: new Set([edgeType]) });
    } else {
      if (distance < existing.distance) {
        existing.distance = distance;
      }
      existing.edgeTypes.add(edgeType);
    }
  };

  const traverseUpstream = (
    startNodeId: string,
    maxDepth: number,
    baseDistance: number,
    excludeNodeId?: string
  ) => {
    const visitedDist = new Map<string, number>([[startNodeId, baseDistance]]);
    const queue: Array<{ nodeId: string; dist: number }> = [
      { nodeId: startNodeId, dist: baseDistance },
    ];

    while (queue.length > 0) {
      const current = queue.shift()!;
      const hopDepth = current.dist - baseDistance;
      if (hopDepth >= maxDepth) continue;

      const inEdges = incomingByNode.get(current.nodeId) ?? [];
      for (const edge of inEdges) {
        const nextDist = current.dist + 1;
        const prevEdgeDist = upstreamEdges.get(edge.id);
        if (prevEdgeDist === undefined || nextDist < prevEdgeDist) {
          upstreamEdges.set(edge.id, nextDist);
        }

        const srcId = edge.source;
        if (srcId !== excludeNodeId) {
          recordNodeDirection(upstreamNodes, srcId, nextDist, edge.type);
        }

        if (!visitedDist.has(srcId)) {
          visitedDist.set(srcId, nextDist);
          if (srcId !== excludeNodeId) {
            queue.push({ nodeId: srcId, dist: nextDist });
          }
        }
      }
    }
  };

  const traverseDownstream = (
    startNodeId: string,
    maxDepth: number,
    baseDistance: number,
    excludeNodeId?: string
  ) => {
    const visitedDist = new Map<string, number>([[startNodeId, baseDistance]]);
    const queue: Array<{ nodeId: string; dist: number }> = [
      { nodeId: startNodeId, dist: baseDistance },
    ];

    while (queue.length > 0) {
      const current = queue.shift()!;
      const hopDepth = current.dist - baseDistance;
      if (hopDepth >= maxDepth) continue;

      const outEdges = outgoingByNode.get(current.nodeId) ?? [];
      for (const edge of outEdges) {
        const nextDist = current.dist + 1;
        const prevEdgeDist = downstreamEdges.get(edge.id);
        if (prevEdgeDist === undefined || nextDist < prevEdgeDist) {
          downstreamEdges.set(edge.id, nextDist);
        }

        const tgtId = edge.target;
        if (tgtId !== excludeNodeId) {
          recordNodeDirection(downstreamNodes, tgtId, nextDist, edge.type);
        }

        if (!visitedDist.has(tgtId)) {
          visitedDist.set(tgtId, nextDist);
          if (tgtId !== excludeNodeId) {
            queue.push({ nodeId: tgtId, dist: nextDist });
          }
        }
      }
    }
  };

  const maxDepth = scope === 'direct' ? 1 : Number.POSITIVE_INFINITY;

  if (anchor.kind === 'node') {
    const focusNode = nodeMap.get(anchor.id);
    if (!focusNode) {
      return {
        ...EMPTY_RELATION_HIGHLIGHT,
        scope,
      };
    }

    nodeHighlights.set(focusNode.id, { role: 'focus', distance: 0 });
    traverseUpstream(focusNode.id, maxDepth, 0, focusNode.id);
    traverseDownstream(focusNode.id, maxDepth, 0, focusNode.id);

    // Combine upstream & downstream node maps into nodeHighlights
    const allRelatedNodeIds = new Set<string>([
      ...upstreamNodes.keys(),
      ...downstreamNodes.keys(),
    ]);

    allRelatedNodeIds.forEach((nodeId) => {
      if (nodeId === focusNode.id) return;
      const up = upstreamNodes.get(nodeId);
      const down = downstreamNodes.get(nodeId);
      if (up && down) {
        nodeHighlights.set(nodeId, {
          role: 'both',
          distance: Math.min(up.distance, down.distance),
        });
      } else if (up) {
        nodeHighlights.set(nodeId, { role: 'upstream', distance: up.distance });
      } else if (down) {
        nodeHighlights.set(nodeId, {
          role: 'downstream',
          distance: down.distance,
        });
      }
    });

    // Combine upstream & downstream edges
    const allRelatedEdgeIds = new Set<string>([
      ...upstreamEdges.keys(),
      ...downstreamEdges.keys(),
    ]);
    allRelatedEdgeIds.forEach((edgeId) => {
      const upDist = upstreamEdges.get(edgeId);
      const downDist = downstreamEdges.get(edgeId);
      if (upDist !== undefined && downDist !== undefined) {
        edgeHighlights.set(edgeId, {
          direction: 'both',
          distance: Math.min(upDist, downDist),
        });
      } else if (upDist !== undefined) {
        edgeHighlights.set(edgeId, { direction: 'upstream', distance: upDist });
      } else if (downDist !== undefined) {
        edgeHighlights.set(edgeId, {
          direction: 'downstream',
          distance: downDist,
        });
      }
    });

    const upstreamSet = new Set(upstreamNodes.keys());
    const downstreamSet = new Set(downstreamNodes.keys());

    return {
      active: true,
      anchor,
      scope,
      focusNodeName: focusNode.name,
      edgeFocus: null,
      nodeHighlights,
      edgeHighlights,
      upstreamItems: buildNeighborItems(upstreamNodes, downstreamSet, nodeMap),
      downstreamItems: buildNeighborItems(downstreamNodes, upstreamSet, nodeMap),
    };
  }

  // Edge anchor
  const focusEdge = edgeMap.get(anchor.id);
  if (!focusEdge) {
    return {
      ...EMPTY_RELATION_HIGHLIGHT,
      scope,
    };
  }
  const sourceNode = nodeMap.get(focusEdge.source);
  const targetNode = nodeMap.get(focusEdge.target);
  if (!sourceNode || !targetNode) {
    return {
      ...EMPTY_RELATION_HIGHLIGHT,
      scope,
    };
  }

  edgeHighlights.set(focusEdge.id, { direction: 'focus', distance: 0 });
  recordNodeDirection(upstreamNodes, sourceNode.id, 1, focusEdge.type);
  recordNodeDirection(downstreamNodes, targetNode.id, 1, focusEdge.type);

  if (scope === 'lineage') {
    traverseUpstream(sourceNode.id, Number.POSITIVE_INFINITY, 1);
    traverseDownstream(targetNode.id, Number.POSITIVE_INFINITY, 1);
  }

  // Merge nodes
  const allRelatedNodeIds = new Set<string>([
    ...upstreamNodes.keys(),
    ...downstreamNodes.keys(),
  ]);
  allRelatedNodeIds.forEach((nodeId) => {
    const up = upstreamNodes.get(nodeId);
    const down = downstreamNodes.get(nodeId);
    if (up && down) {
      nodeHighlights.set(nodeId, {
        role: 'both',
        distance: Math.min(up.distance, down.distance),
      });
    } else if (up) {
      nodeHighlights.set(nodeId, { role: 'upstream', distance: up.distance });
    } else if (down) {
      nodeHighlights.set(nodeId, {
        role: 'downstream',
        distance: down.distance,
      });
    }
  });

  // Merge additional lineage edges (keeping focusEdge as 'focus')
  const allExtraEdgeIds = new Set<string>([
    ...upstreamEdges.keys(),
    ...downstreamEdges.keys(),
  ]);
  allExtraEdgeIds.forEach((edgeId) => {
    if (edgeId === focusEdge.id) return;
    const upDist = upstreamEdges.get(edgeId);
    const downDist = downstreamEdges.get(edgeId);
    if (upDist !== undefined && downDist !== undefined) {
      edgeHighlights.set(edgeId, {
        direction: 'both',
        distance: Math.min(upDist, downDist),
      });
    } else if (upDist !== undefined) {
      edgeHighlights.set(edgeId, { direction: 'upstream', distance: upDist });
    } else if (downDist !== undefined) {
      edgeHighlights.set(edgeId, { direction: 'downstream', distance: downDist });
    }
  });

  const upstreamSet = new Set(upstreamNodes.keys());
  const downstreamSet = new Set(downstreamNodes.keys());

  return {
    active: true,
    anchor,
    scope,
    focusNodeName: null,
    edgeFocus: {
      edgeId: focusEdge.id,
      edgeType: focusEdge.type,
      label: summarizeEdgeLabel(focusEdge),
      sourceNodeId: sourceNode.id,
      sourceNodeName: sourceNode.name,
      targetNodeId: targetNode.id,
      targetNodeName: targetNode.name,
    },
    nodeHighlights,
    edgeHighlights,
    upstreamItems: buildNeighborItems(upstreamNodes, downstreamSet, nodeMap),
    downstreamItems: buildNeighborItems(downstreamNodes, upstreamSet, nodeMap),
  };
}
