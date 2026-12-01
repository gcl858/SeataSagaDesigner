import test from 'node:test';
import assert from 'node:assert/strict';
import {
  REDUCE_INVENTORY_AND_BALANCE_JSON,
} from './templates';
import {
  parseSeataJsonToGraph,
  serializeGraphToSeataJson,
  START_NODE_ID,
} from './serializer';
import { parseSeataYamlToGraph, serializeGraphToSeataYaml } from './yaml';
import {
  serializeGraphToSplitJson,
  serializeGraphToSplitYaml,
} from './layoutSidecar';
import {
  computeSmartPanForBounds,
  getLineNumberAtOffset,
  locateSelectionInSource,
  resolveSourceCursorToSelection,
} from './sourceLocator';

test('getLineNumberAtOffset maps character offsets to 1-indexed line numbers', () => {
  const sample = 'line1\nline2\nline3';
  assert.equal(getLineNumberAtOffset(sample, 0), 1);
  assert.equal(getLineNumberAtOffset(sample, 4), 1);
  assert.equal(getLineNumberAtOffset(sample, 6), 2);
  assert.equal(getLineNumberAtOffset(sample, 12), 3);
  assert.equal(getLineNumberAtOffset(sample, 999), 3);
});

test('locates exact state blocks and edges in JSON source', () => {
  const graph = parseSeataJsonToGraph(REDUCE_INVENTORY_AND_BALANCE_JSON);
  const jsonText = JSON.stringify(
    serializeGraphToSeataJson(graph, { includeLayout: true }),
    null,
    2
  );
  const lines = jsonText.split('\n');

  const startRange = locateSelectionInSource(jsonText, 'json', {
    kind: 'node',
    nodeId: START_NODE_ID,
    nodeName: 'Start',
  });
  assert.ok(startRange);
  assert.ok(lines[startRange.startLine - 1].includes('"StartState"'));

  const failRange = locateSelectionInSource(jsonText, 'json', {
    kind: 'node',
    nodeId: 'Fail',
    nodeName: 'Fail',
  });
  assert.ok(failRange);
  assert.ok(lines[failRange.startLine - 1].includes('"Fail": {'));
  assert.ok(lines[failRange.endLine - 1].trim().startsWith('}'));
  assert.ok(failRange.endLine > failRange.startLine);

  const compEdgeRange = locateSelectionInSource(jsonText, 'json', {
    kind: 'edge',
    edgeId: 'e1',
    source: 'ReduceInventory',
    target: 'CompensateReduceInventory',
    edgeType: 'Compensation',
  });
  assert.ok(compEdgeRange);
  assert.ok(
    lines[compEdgeRange.startLine - 1].includes(
      '"CompensateState": "CompensateReduceInventory"'
    )
  );
});

test('locates exact state blocks and edges in commented YAML source', () => {
  const commentedYaml = `# Header comment
Name: commentedDemo
StartState: StepOne
Version: 1.0.0
States:
  # First task comment
  StepOne:
    Type: ServiceTask
    ServiceName: svc # inline comment
    ServiceMethod: run
    CompensateState: UndoOne
    Next: Done
  # Compensation task
  UndoOne:
    Type: ServiceTask
    ServiceName: svc
    ServiceMethod: undo
    IsForCompensation: true
  # Terminal
  Done:
    Type: Succeed
`;
  const graph = parseSeataYamlToGraph(commentedYaml);
  const yamlText = serializeGraphToSeataYaml(graph, { includeLayout: false });
  const lines = yamlText.split('\n');

  const undoRange = locateSelectionInSource(yamlText, 'yaml', {
    kind: 'node',
    nodeId: 'UndoOne',
    nodeName: 'UndoOne',
  });
  assert.ok(undoRange);
  assert.ok(lines[undoRange.startLine - 1].trim().startsWith('UndoOne:'));
  assert.ok(lines[undoRange.endLine - 1].includes('IsForCompensation: true'));
  assert.ok(!lines[undoRange.endLine - 1].includes('Done:'));

  const nextEdgeRange = locateSelectionInSource(yamlText, 'yaml', {
    kind: 'edge',
    edgeId: 'e2',
    source: 'StepOne',
    target: 'Done',
    edgeType: 'Transition',
  });
  assert.ok(nextEdgeRange);
  assert.ok(lines[nextEdgeRange.startLine - 1].includes('Next: Done'));
});

test('reverse-resolves JSON cursor lines to StartState, nodes, Compensation, Transition, Catch, Choice, and Default edges', () => {
  const graph = parseSeataJsonToGraph(REDUCE_INVENTORY_AND_BALANCE_JSON);
  const { logicText } = serializeGraphToSplitJson(graph);
  const lines = logicText.split('\n');

  const lineOf = (needle: string, fromLine = 1): number => {
    for (let i = fromLine - 1; i < lines.length; i += 1) {
      if (lines[i].includes(needle)) return i + 1;
    }
    throw new Error(`Needle not found in JSON: ${needle}`);
  };

  // 1. Header Name -> null
  assert.equal(
    resolveSourceCursorToSelection(logicText, 'json', 'logic', lineOf('"Name":'), graph),
    null
  );

  // 2. StartState -> __START__ node
  const startRes = resolveSourceCursorToSelection(
    logicText,
    'json',
    'logic',
    lineOf('"StartState":'),
    graph
  );
  assert.ok(startRes && startRes.kind === 'node');
  assert.equal(startRes.nodeId, START_NODE_ID);

  // 3. Inside ReduceInventory ServiceName -> ReduceInventory node
  const invStart = lineOf('"ReduceInventory": {');
  const invSvcLine = lineOf('"ServiceName":', invStart);
  const invRes = resolveSourceCursorToSelection(
    logicText,
    'json',
    'logic',
    invSvcLine,
    graph
  );
  assert.ok(invRes && invRes.kind === 'node');
  assert.equal(invRes.nodeId, 'ReduceInventory');

  // 4. CompensateState line -> Compensation edge
  const compLine = lineOf('"CompensateState":', invStart);
  const compRes = resolveSourceCursorToSelection(
    logicText,
    'json',
    'logic',
    compLine,
    graph
  );
  assert.ok(compRes && compRes.kind === 'edge');
  assert.equal(compRes.edgeType, 'Compensation');
  assert.equal(compRes.source, 'ReduceInventory');

  // 5. Catch Exceptions line inside ReduceBalance -> Catch edge
  const balStart = lineOf('"ReduceBalance": {');
  const catchSection = lineOf('"Catch":', balStart);
  const catchLine = lineOf('"Exceptions":', catchSection);
  const catchRes = resolveSourceCursorToSelection(
    logicText,
    'json',
    'logic',
    catchLine,
    graph
  );
  assert.ok(catchRes && catchRes.kind === 'edge');
  assert.equal(catchRes.edgeType, 'Catch');
  assert.equal(catchRes.source, 'ReduceBalance');

  // 6. Choice Expression & Default lines inside ChoiceState
  const choiceState = graph.nodes.find((n) => n.type === 'Choice');
  assert.ok(choiceState, 'Default template should have a Choice state');
  const choiceStart = lineOf(`"${choiceState.name}": {`);
  const exprLine = lineOf('"Expression":', choiceStart);
  const choiceRes = resolveSourceCursorToSelection(
    logicText,
    'json',
    'logic',
    exprLine,
    graph
  );
  assert.ok(choiceRes && choiceRes.kind === 'edge');
  assert.equal(choiceRes.edgeType, 'Choice');
  assert.equal(choiceRes.source, choiceState.name);

  const defaultLine = lineOf('"Default":', choiceStart);
  const defaultRes = resolveSourceCursorToSelection(
    logicText,
    'json',
    'logic',
    defaultLine,
    graph
  );
  assert.ok(defaultRes && defaultRes.kind === 'edge');
  assert.equal(defaultRes.edgeType, 'Default');
  assert.equal(defaultRes.source, choiceState.name);
});

test('reverse-resolves YAML cursor lines (including Catch, Choice, Compensation, Transition, and unapplied states)', () => {
  const graph = parseSeataJsonToGraph(REDUCE_INVENTORY_AND_BALANCE_JSON);
  const { logicText } = serializeGraphToSplitYaml(graph);
  const lines = logicText.split('\n');

  const lineOf = (needle: string, fromLine = 1): number => {
    for (let i = fromLine - 1; i < lines.length; i += 1) {
      if (lines[i].includes(needle)) return i + 1;
    }
    throw new Error(`Needle not found in YAML: ${needle}`);
  };

  // ServiceTask node
  const rbStart = lineOf('ReduceBalance:');
  const rbMethodLine = lineOf('ServiceMethod:', rbStart);
  const rbRes = resolveSourceCursorToSelection(
    logicText,
    'yaml',
    'logic',
    rbMethodLine,
    graph
  );
  assert.ok(rbRes && rbRes.kind === 'node');
  assert.equal(rbRes.nodeId, 'ReduceBalance');

  // Catch block inside ReduceBalance (clicking on exception item under Catch:)
  const catchSectionLine = lineOf('Catch:', rbStart);
  const catchThrowableLine = lineOf('- java.lang.Throwable', catchSectionLine);
  const catchRes = resolveSourceCursorToSelection(
    logicText,
    'yaml',
    'logic',
    catchThrowableLine,
    graph
  );
  assert.ok(catchRes && catchRes.kind === 'edge');
  assert.equal(catchRes.edgeType, 'Catch');
  assert.equal(catchRes.source, 'ReduceBalance');
  assert.equal(catchRes.target, 'CompensationTrigger');

  // Direct Transition Next inside ReduceBalance -> Succeed (not confused with Catch Next!)
  const nextSucceedLine = lineOf('Next: Succeed', rbStart);
  const transRes = resolveSourceCursorToSelection(
    logicText,
    'yaml',
    'logic',
    nextSucceedLine,
    graph
  );
  assert.ok(transRes && transRes.kind === 'edge');
  assert.equal(transRes.edgeType, 'Transition');
  assert.equal(transRes.source, 'ReduceBalance');
  assert.equal(transRes.target, 'Succeed');

  // Unapplied new state typed in dirty draft before clicking Apply
  const draftWithNewState = `${logicText}\n  BrandNewAuditTask:\n    Type: ServiceTask\n    ServiceName: auditSvc\n`;
  const draftLines = draftWithNewState.split('\n');
  const newStateLine = draftLines.findIndex((l) => l.includes('auditSvc')) + 1;
  const unappliedRes = resolveSourceCursorToSelection(
    draftWithNewState,
    'yaml',
    'logic',
    newStateLine,
    graph
  );
  assert.ok(unappliedRes && unappliedRes.kind === 'unapplied');
  assert.equal(unappliedRes.stateName, 'BrandNewAuditTask');
});

test('reverse-resolves Layout Sidecar (JSON & YAML) cursor lines to Start, state nodes, and pinned edges', () => {
  const graph = parseSeataJsonToGraph(REDUCE_INVENTORY_AND_BALANCE_JSON);
  // Pin a Catch edge anchor so the layout sidecar includes an `edges` section
  const catchEdge = graph.edges.find((e) => e.type === 'Catch');
  assert.ok(catchEdge);
  catchEdge.sourceAnchor = { side: 'bottom', ratio: 0.4 };

  for (const format of ['json', 'yaml'] as const) {
    const split =
      format === 'json'
        ? serializeGraphToSplitJson(graph)
        : serializeGraphToSplitYaml(graph);
    const lines = split.layoutText.split('\n');
    const lineOf = (needle: string, fromLine = 1): number => {
      for (let i = fromLine - 1; i < lines.length; i += 1) {
        if (lines[i].includes(needle)) return i + 1;
      }
      throw new Error(`Needle not found in ${format} layout: ${needle}`);
    };

    // Start block -> __START__ node
    const startLine = lineOf(format === 'json' ? '"Start":' : 'Start:');
    const startRes = resolveSourceCursorToSelection(
      split.layoutText,
      format,
      'layout',
      startLine + 1,
      graph
    );
    assert.ok(startRes && startRes.kind === 'node');
    assert.equal(startRes.nodeId, START_NODE_ID);

    // State bounds -> state node
    const stateKey =
      format === 'json' ? '"ReduceInventory":' : 'ReduceInventory:';
    const invLine = lineOf(stateKey);
    const invRes = resolveSourceCursorToSelection(
      split.layoutText,
      format,
      'layout',
      invLine + 2,
      graph
    );
    assert.ok(invRes && invRes.kind === 'node');
    assert.equal(invRes.nodeId, 'ReduceInventory');

    // Pinned edge anchor -> Catch edge
    const catchSrcKey =
      format === 'json' ? `"${catchEdge.source}":` : `${catchEdge.source}:`;
    const catchSrcLine = lineOf(catchSrcKey);
    const edgeTargetKey =
      format === 'json' ? `"${catchEdge.target}":` : `${catchEdge.target}:`;
    const edgeLine = lineOf(edgeTargetKey, catchSrcLine);
    const edgeRes = resolveSourceCursorToSelection(
      split.layoutText,
      format,
      'layout',
      edgeLine + 1,
      graph
    );
    assert.ok(edgeRes && edgeRes.kind === 'edge');
    assert.equal(edgeRes.edgeId, catchEdge.id);
  }
});

test('computeSmartPanForBounds keeps viewport steady when target is visible and pans only when off-screen or forced', () => {
  const viewportWidth = 800;
  const viewportHeight = 600;
  const bounds = { minX: 200, minY: 180, maxX: 380, maxY: 260 };

  // Comfortably visible at pan={0,0}, zoom=1 -> should not pan
  const steady = computeSmartPanForBounds({
    bounds,
    viewportWidth,
    viewportHeight,
    currentPan: { x: 0, y: 0 },
    zoom: 1,
    forceCenter: false,
  });
  assert.equal(steady.shouldPan, false);
  assert.deepEqual(steady.targetPan, { x: 0, y: 0 });

  // Forced center even when visible -> centers target at (400, 300)
  // centerX = 290, centerY = 220 -> targetPan = { x: 110, y: 80 }
  const forced = computeSmartPanForBounds({
    bounds,
    viewportWidth,
    viewportHeight,
    currentPan: { x: 0, y: 0 },
    zoom: 1,
    forceCenter: true,
  });
  assert.equal(forced.shouldPan, true);
  assert.deepEqual(forced.targetPan, { x: 110, y: 80 });

  // Target off-screen to the right -> pans smoothly to center
  const offscreen = computeSmartPanForBounds({
    bounds: { minX: 1200, minY: 180, maxX: 1380, maxY: 260 },
    viewportWidth,
    viewportHeight,
    currentPan: { x: 0, y: 0 },
    zoom: 1,
    forceCenter: false,
  });
  assert.equal(offscreen.shouldPan, true);
  assert.deepEqual(offscreen.targetPan, { x: -890, y: 80 });
});

test('reverse-resolves YAML inline flow state block and comment lines inside a state', () => {
  const yaml = `Name: inlineDemo
StartState: StepA
Version: 1.0.0
States:
  StepA:
    # Inner comment inside StepA
    Type: ServiceTask
    ServiceName: demo
    ServiceMethod: run
    Next: Done
  Done: { Type: Succeed }
`;
  const graph = parseSeataYamlToGraph(yaml);
  const lines = yaml.split('\n');
  const commentLine = lines.findIndex((l) => l.includes('Inner comment')) + 1;
  const commentRes = resolveSourceCursorToSelection(
    yaml,
    'yaml',
    'logic',
    commentLine,
    graph
  );
  assert.ok(commentRes && commentRes.kind === 'node');
  assert.equal(commentRes.nodeId, 'StepA');

  const doneLine = lines.findIndex((l) => l.includes('Done:')) + 1;
  const doneRes = resolveSourceCursorToSelection(
    yaml,
    'yaml',
    'logic',
    doneLine,
    graph
  );
  assert.ok(doneRes && doneRes.kind === 'node');
  assert.equal(doneRes.nodeId, 'Done');
});

