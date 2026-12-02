import test from 'node:test';
import assert from 'node:assert/strict';
import { computeNodeRelationHighlight } from './relationHighlight';
import { SagaEdge, SagaGraph, SagaNode } from './types';
import { REDUCE_INVENTORY_AND_BALANCE_JSON } from './templates';
import { parseSeataJsonToGraph } from './serializer';

function makeNode(
  id: string,
  type: SagaNode['type'] = 'ServiceTask',
  y = 100
): SagaNode {
  return {
    id,
    name: id,
    type,
    x: 100,
    y,
    width: 160,
    height: 70,
  };
}

function makeGraph(nodes: SagaNode[], edges: SagaEdge[]): SagaGraph {
  return {
    meta: {
      name: 'testMachine',
      comment: '',
      version: '0.0.1',
      persist: true,
      retryPersistModeUpdate: false,
      compensatePersistModeUpdate: false,
    },
    nodes,
    edges,
  };
}

test('direct scope highlights only 1-hop upstream/downstream nodes and edges including Catch & Compensation', () => {
  const graph = makeGraph(
    [
      makeNode('Start', 'StartState', 100),
      makeNode('StepA', 'ServiceTask', 100),
      makeNode('StepB', 'ServiceTask', 100),
      makeNode('StepC', 'ServiceTask', 100),
      makeNode('CompB', 'ServiceTask', 220),
      makeNode('CatchHandler', 'CompensationTrigger', 260),
      makeNode('Isolated', 'ServiceTask', 400),
    ],
    [
      { id: 'e1', source: 'Start', target: 'StepA', type: 'Transition' },
      { id: 'e2', source: 'StepA', target: 'StepB', type: 'Transition' },
      { id: 'e3', source: 'StepB', target: 'StepC', type: 'Transition' },
      { id: 'e4', source: 'StepB', target: 'CompB', type: 'Compensation' },
      { id: 'e5', source: 'StepB', target: 'CatchHandler', type: 'Catch', exceptions: ['java.lang.Exception'] },
    ]
  );

  const res = computeNodeRelationHighlight(
    graph,
    { kind: 'node', id: 'StepB' },
    'direct'
  );

  assert.equal(res.active, true);
  assert.equal(res.focusNodeName, 'StepB');
  assert.equal(res.nodeHighlights.get('StepB')?.role, 'focus');
  assert.equal(res.nodeHighlights.get('StepA')?.role, 'upstream');
  assert.equal(res.nodeHighlights.get('StepC')?.role, 'downstream');
  assert.equal(res.nodeHighlights.get('CompB')?.role, 'downstream');
  assert.equal(res.nodeHighlights.get('CatchHandler')?.role, 'downstream');

  // 2-hop Start and unrelated Isolated must NOT be highlighted in direct mode
  assert.equal(res.nodeHighlights.has('Start'), false);
  assert.equal(res.nodeHighlights.has('Isolated'), false);

  // Edges
  assert.equal(res.edgeHighlights.get('e2')?.direction, 'upstream');
  assert.equal(res.edgeHighlights.get('e3')?.direction, 'downstream');
  assert.equal(res.edgeHighlights.get('e4')?.direction, 'downstream');
  assert.equal(res.edgeHighlights.get('e5')?.direction, 'downstream');
  assert.equal(res.edgeHighlights.has('e1'), false);

  // Quick-jump lists
  assert.deepEqual(
    res.upstreamItems.map((i) => i.nodeId),
    ['StepA']
  );
  assert.deepEqual(
    res.downstreamItems.map((i) => ({ id: i.nodeId, type: i.primaryEdgeType })),
    [
      { id: 'StepC', type: 'Transition' },
      { id: 'CatchHandler', type: 'Catch' },
      { id: 'CompB', type: 'Compensation' },
    ]
  );
});

test('lineage scope traverses full multi-hop upstream ancestors and downstream descendants', () => {
  const graph = makeGraph(
    [
      makeNode('Start', 'StartState'),
      makeNode('A'),
      makeNode('B'),
      makeNode('C'),
      makeNode('End', 'Succeed'),
      makeNode('SideBranch'),
    ],
    [
      { id: 'e1', source: 'Start', target: 'A', type: 'Transition' },
      { id: 'e2', source: 'A', target: 'B', type: 'Transition' },
      { id: 'e3', source: 'B', target: 'C', type: 'Transition' },
      { id: 'e4', source: 'C', target: 'End', type: 'Transition' },
      { id: 'e5', source: 'Start', target: 'SideBranch', type: 'Transition' },
    ]
  );

  const res = computeNodeRelationHighlight(
    graph,
    { kind: 'node', id: 'B' },
    'lineage'
  );

  assert.equal(res.nodeHighlights.get('Start')?.role, 'upstream');
  assert.equal(res.nodeHighlights.get('Start')?.distance, 2);
  assert.equal(res.nodeHighlights.get('A')?.role, 'upstream');
  assert.equal(res.nodeHighlights.get('A')?.distance, 1);
  assert.equal(res.nodeHighlights.get('C')?.role, 'downstream');
  assert.equal(res.nodeHighlights.get('C')?.distance, 1);
  assert.equal(res.nodeHighlights.get('End')?.role, 'downstream');
  assert.equal(res.nodeHighlights.get('End')?.distance, 2);

  // Sibling branch off Start is NOT an ancestor or descendant of B
  assert.equal(res.nodeHighlights.has('SideBranch'), false);
  assert.equal(res.edgeHighlights.has('e5'), false);

  assert.deepEqual(
    res.upstreamItems.map((i) => ({ id: i.nodeId, dist: i.distance })),
    [
      { id: 'A', dist: 1 },
      { id: 'Start', dist: 2 },
    ]
  );
});

test('handles cycles and self-loops cleanly without infinite recursion and marks bidirectional nodes', () => {
  const graph = makeGraph(
    [makeNode('A'), makeNode('B'), makeNode('C')],
    [
      { id: 'ab', source: 'A', target: 'B', type: 'Transition' },
      { id: 'bc', source: 'B', target: 'C', type: 'Transition' },
      { id: 'ca', source: 'C', target: 'A', type: 'Transition' },
      { id: 'aa', source: 'A', target: 'A', type: 'Catch' },
    ]
  );

  const direct = computeNodeRelationHighlight(
    graph,
    { kind: 'node', id: 'A' },
    'direct'
  );
  assert.equal(direct.nodeHighlights.get('A')?.role, 'focus');
  assert.equal(direct.nodeHighlights.get('B')?.role, 'downstream');
  assert.equal(direct.nodeHighlights.get('C')?.role, 'upstream');
  assert.equal(direct.edgeHighlights.get('aa')?.direction, 'both');

  const lineage = computeNodeRelationHighlight(
    graph,
    { kind: 'node', id: 'A' },
    'lineage'
  );
  assert.equal(lineage.nodeHighlights.get('B')?.role, 'both');
  assert.equal(lineage.nodeHighlights.get('C')?.role, 'both');
  assert.equal(lineage.upstreamItems.every((i) => i.isBidirectional), true);
});

test('deduplicates multi-edges between the same node pair in neighbor jump lists', () => {
  const graph = makeGraph(
    [makeNode('ChoiceA', 'Choice'), makeNode('TargetB')],
    [
      { id: 'c1', source: 'ChoiceA', target: 'TargetB', type: 'Choice', expression: 'x == 1' },
      { id: 'c2', source: 'ChoiceA', target: 'TargetB', type: 'Default', isDefault: true },
    ]
  );

  const res = computeNodeRelationHighlight(
    graph,
    { kind: 'node', id: 'ChoiceA' },
    'direct'
  );

  assert.equal(res.downstreamItems.length, 1);
  assert.equal(res.downstreamItems[0].nodeId, 'TargetB');
  assert.deepEqual(res.downstreamItems[0].edgeTypes.sort(), ['Choice', 'Default']);
  assert.equal(res.edgeHighlights.has('c1'), true);
  assert.equal(res.edgeHighlights.has('c2'), true);
});

test('edge anchor highlights the edge and both endpoints, and extends lineage when requested', () => {
  const graph = makeGraph(
    [makeNode('S0'), makeNode('S1'), makeNode('S2'), makeNode('S3')],
    [
      { id: 'e01', source: 'S0', target: 'S1', type: 'Transition' },
      { id: 'e12', source: 'S1', target: 'S2', type: 'Choice', expression: 'ok == true' },
      { id: 'e23', source: 'S2', target: 'S3', type: 'Transition' },
    ]
  );

  const directEdge = computeNodeRelationHighlight(
    graph,
    { kind: 'edge', id: 'e12' },
    'direct'
  );

  assert.equal(directEdge.active, true);
  assert.equal(directEdge.edgeFocus?.sourceNodeId, 'S1');
  assert.equal(directEdge.edgeFocus?.targetNodeId, 'S2');
  assert.equal(directEdge.edgeFocus?.label, 'ok == true');
  assert.equal(directEdge.edgeHighlights.get('e12')?.direction, 'focus');
  assert.equal(directEdge.nodeHighlights.get('S1')?.role, 'upstream');
  assert.equal(directEdge.nodeHighlights.get('S2')?.role, 'downstream');
  assert.equal(directEdge.nodeHighlights.has('S0'), false);
  assert.equal(directEdge.nodeHighlights.has('S3'), false);

  const lineageEdge = computeNodeRelationHighlight(
    graph,
    { kind: 'edge', id: 'e12' },
    'lineage'
  );
  assert.equal(lineageEdge.edgeHighlights.get('e12')?.direction, 'focus');
  assert.equal(lineageEdge.edgeHighlights.get('e01')?.direction, 'upstream');
  assert.equal(lineageEdge.edgeHighlights.get('e23')?.direction, 'downstream');
  assert.equal(lineageEdge.nodeHighlights.get('S0')?.role, 'upstream');
  assert.equal(lineageEdge.nodeHighlights.get('S3')?.role, 'downstream');
});

test('returns inactive result cleanly for missing anchor or real template isolated/valid nodes', () => {
  const graph = parseSeataJsonToGraph(REDUCE_INVENTORY_AND_BALANCE_JSON);
  const missing = computeNodeRelationHighlight(
    graph,
    { kind: 'node', id: 'DoesNotExist' },
    'direct'
  );
  assert.equal(missing.active, false);

  const reduceBalanceDirect = computeNodeRelationHighlight(
    graph,
    { kind: 'node', id: 'ReduceBalance' },
    'direct'
  );
  assert.equal(reduceBalanceDirect.active, true);
  assert.ok(reduceBalanceDirect.upstreamItems.some((i) => i.nodeId === 'ChoiceState'));
  assert.equal(
    reduceBalanceDirect.upstreamItems.some((i) => i.nodeId === 'ReduceInventory'),
    false
  );
  assert.ok(
    reduceBalanceDirect.downstreamItems.some(
      (i) => i.nodeId === 'CompensateReduceBalance'
    )
  );
  assert.ok(
    reduceBalanceDirect.downstreamItems.some(
      (i) => i.nodeId === 'CompensationTrigger'
    )
  );

  const reduceBalanceLineage = computeNodeRelationHighlight(
    graph,
    { kind: 'node', id: 'ReduceBalance' },
    'lineage'
  );
  assert.ok(
    reduceBalanceLineage.upstreamItems.some(
      (i) => i.nodeId === 'ReduceInventory' && i.distance === 2
    )
  );
});
