import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyLayoutSidecarToGraph,
  buildSplitExportZip,
  collectReachableMachineNames,
  combineSeataMachineAndLayout,
  deriveLayoutFilename,
  deriveLogicFilename,
  extractLayoutSidecarFromGraph,
  isLayoutSidecarFilename,
  isLayoutSidecarObject,
  normalizePairingStem,
  parseLayoutSidecarSource,
  renameStateInLayoutYamlTemplate,
  serializeGraphToSplitJson,
  serializeGraphToSplitYaml,
  serializeLayoutSidecarToJson,
  serializeLayoutSidecarToYaml,
} from './layoutSidecar';
import {
  applyStandaloneLayoutsToWorkspace,
  parseSeataImportBundle,
} from './batchImport';
import { locateSelectionInLayoutSource } from './sourceLocator';
import { createWorkspaceFromTemplate, getActiveGraph } from './subMachines';
import { SAGA_TEMPLATES } from './templates';
import { extractZipArchive } from './zipBuilder';
import { parseSeataJsonToGraph, START_NODE_ID } from './serializer';

test('filename and object detection helpers classify split logic vs layout sidecars reliably', () => {
  assert.equal(isLayoutSidecarFilename('order.layout.yaml'), true);
  assert.equal(isLayoutSidecarFilename('order.saga.layout.yml'), true);
  assert.equal(isLayoutSidecarFilename('order.style.json'), true);
  assert.equal(isLayoutSidecarFilename('order.saga.yaml'), false);
  assert.equal(isLayoutSidecarFilename('order.json'), false);

  assert.equal(normalizePairingStem('order_flow.saga.yaml'), 'order_flow');
  assert.equal(normalizePairingStem('order_flow.saga.layout.yaml'), 'order_flow');
  assert.equal(normalizePairingStem('order_flow.layout.json'), 'order_flow');
  assert.equal(normalizePairingStem('order_flow.style.yml'), 'order_flow');

  assert.equal(deriveLogicFilename('orderFlow', 'yaml'), 'orderFlow.yaml');
  assert.equal(deriveLayoutFilename('orderFlow', 'yaml'), 'orderFlow.layout.yaml');
  assert.equal(deriveLayoutFilename('orderFlow', 'json'), 'orderFlow.layout.json');

  assert.equal(
    isLayoutSidecarObject({ Type: 'SEATA_SAGA_LAYOUT', States: {} }),
    true
  );
  assert.equal(
    isLayoutSidecarObject({ Name: 'demo', Type: 'STATE_LANG', States: {} }),
    false
  );
});

test('serializeGraphToSplitJson and serializeGraphToSplitYaml strictly strip style/edge from logic and capture them in sidecar', () => {
  const graph = parseSeataJsonToGraph(SAGA_TEMPLATES[0].json);
  const catchEdge = graph.edges.find((e) => e.type === 'Catch');
  assert.ok(catchEdge, 'Default template should have at least one Catch edge');
  catchEdge.sourceAnchor = { side: 'bottom', ratio: 0.5 };

  const splitJson = serializeGraphToSplitJson(graph);
  const logicObj = JSON.parse(splitJson.logicText);
  const layoutObj = JSON.parse(splitJson.layoutText);

  // Pure logic file MUST NOT contain any visual metadata
  assert.equal('style' in logicObj, false);
  assert.equal('edge' in logicObj, false);
  for (const state of Object.values(logicObj.States) as Record<string, unknown>[]) {
    assert.equal('style' in state, false);
    assert.equal('edge' in state, false);
  }

  // Layout sidecar MUST contain header, Start.bounds, all non-Start state bounds, and pinned Catch anchor
  const nonStartNodes = graph.nodes.filter((n) => n.type !== 'StartState');
  assert.equal(layoutObj.Type, 'SEATA_SAGA_LAYOUT');
  assert.equal(layoutObj.SchemaVersion, '1.0');
  assert.equal(layoutObj.StateMachineName, graph.meta.name);
  assert.ok(layoutObj.Start?.bounds);
  assert.equal(Object.keys(layoutObj.States).length, nonStartNodes.length);

  const srcNode = graph.nodes.find((n) => n.id === catchEdge.source)!;
  const tgtNode = graph.nodes.find((n) => n.id === catchEdge.target)!;
  assert.deepEqual(
    layoutObj.States[srcNode.name]?.edges?.[tgtNode.name]?.sourceAnchor,
    { side: 'bottom', ratio: 0.5 }
  );

  // YAML split also strips style/edge from logic and produces valid layout YAML
  const splitYaml = serializeGraphToSplitYaml(graph);
  assert.equal(splitYaml.logicText.includes('bounds:'), false);
  assert.equal(splitYaml.logicText.includes('style:'), false);
  assert.ok(splitYaml.layoutText.includes('Type: SEATA_SAGA_LAYOUT'));
  assert.ok(splitYaml.layoutText.includes('side: bottom'));
});

test('YAML comments in layout sidecar survive coordinate edits and state renames', () => {
  const graph = parseSeataJsonToGraph(SAGA_TEMPLATES[0].json);
  const sidecar = extractLayoutSidecarFromGraph(graph);
  const rawYaml = serializeLayoutSidecarToYaml(sidecar);
  const commentedYaml = `# Canvas Layout Sidecar\n${rawYaml.replace(
    'ReduceBalance:',
    '# Primary balance deduction node\n  ReduceBalance:'
  )}`;

  const parsedSidecar = parseLayoutSidecarSource(commentedYaml, 'yaml');
  const combined = applyLayoutSidecarToGraph(
    graph,
    parsedSidecar.sidecar,
    commentedYaml
  );

  // Move ReduceBalance and verify comment stays intact
  const movedGraph = {
    ...combined.graph,
    nodes: combined.graph.nodes.map((n) =>
      n.name === 'ReduceBalance' ? { ...n, x: 540, y: 260 } : n
    ),
  };
  const nextYaml = serializeGraphToSplitYaml(movedGraph).layoutText;
  assert.ok(nextYaml.includes('# Canvas Layout Sidecar'));
  assert.ok(nextYaml.includes('# Primary balance deduction node'));
  assert.ok(nextYaml.includes('x: 540'));
  assert.ok(nextYaml.includes('y: 260'));

  // Rename ReduceBalance -> DeductFunds and preserve comment
  const renamedTemplate = renameStateInLayoutYamlTemplate(
    nextYaml,
    'ReduceBalance',
    'DeductFunds'
  );
  assert.ok(renamedTemplate);
  assert.ok(renamedTemplate.includes('# Primary balance deduction node'));
  assert.ok(/^\s*DeductFunds:/m.test(renamedTemplate));
  assert.equal(/^\s*ReduceBalance:/m.test(renamedTemplate), false);
});

test('combineSeataMachineAndLayout restores coordinates, places newly added states safely, and reports stale states', () => {
  const baseGraph = parseSeataJsonToGraph(SAGA_TEMPLATES[0].json);
  const positionedGraph = {
    ...baseGraph,
    nodes: baseGraph.nodes.map((n, i) =>
      n.type === 'StartState'
        ? { ...n, x: 80, y: 120 }
        : { ...n, x: 200 + i * 240, y: 160 + (i % 2) * 140 }
    ),
  };
  const split = serializeGraphToSplitJson(positionedGraph);

  // Mutate pure logic to add a new state "NotifyAudit" absent from layout sidecar
  const logicObj = JSON.parse(split.logicText);
  logicObj.States.NotifyAudit = {
    Type: 'ServiceTask',
    ServiceName: 'auditService',
    ServiceMethod: 'record',
    Next: 'Succeed',
  };
  logicObj.States.ReduceBalance.Next = 'NotifyAudit';

  // Also add a stale state to layout sidecar that no longer exists in logic
  const layoutObj = JSON.parse(split.layoutText);
  layoutObj.States.RemovedLegacyState = {
    bounds: { x: 999, y: 999, width: 180, height: 64 },
  };

  const combined = combineSeataMachineAndLayout(logicObj, layoutObj);

  // Existing nodes MUST keep their exact sidecar coordinates
  const startNode = combined.graph.nodes.find((n) => n.type === 'StartState')!;
  assert.equal(startNode.x, 80);
  assert.equal(startNode.y, 120);

  const reduceInv = combined.graph.nodes.find((n) => n.name === 'ReduceInventory')!;
  const origInv = positionedGraph.nodes.find((n) => n.name === 'ReduceInventory')!;
  assert.equal(reduceInv.x, origInv.x);
  assert.equal(reduceInv.y, origInv.y);

  // Newly added state MUST receive non-overlapping fallback coordinates
  const notifyAudit = combined.graph.nodes.find((n) => n.name === 'NotifyAudit');
  assert.ok(notifyAudit);
  assert.equal(combined.layoutSource, 'sidecar');
  assert.deepEqual(combined.missingStates, ['NotifyAudit']);
  assert.deepEqual(combined.unmatchedStates, ['RemovedLegacyState']);
  const overlapsExisting = combined.graph.nodes.some(
    (n) =>
      n.name !== 'NotifyAudit' &&
      Math.abs(n.x - notifyAudit.x) < 40 &&
      Math.abs(n.y - notifyAudit.y) < 30
  );
  assert.equal(overlapsExisting, false);
});

test('buildSplitExportZip and extractZipArchive perform lossless round-trip for multi-machine parent-child bundles', async () => {
  const orderTemplate = SAGA_TEMPLATES.find(
    (t) => (t.subMachines?.length ?? 0) > 0
  );
  assert.ok(orderTemplate, 'Should have a template with sub-state machines');

  const ws = createWorkspaceFromTemplate(
    orderTemplate.json,
    orderTemplate.subMachines
  );
  const rootName = ws.navStack[0].machineName;
  const reachable = collectReachableMachineNames(ws.registry, rootName);
  assert.ok(reachable.length >= 2, 'Order fulfillment template has sub-machines');

  const graphs = reachable.map((name) => ws.registry[name]);
  const zipBytes = buildSplitExportZip(graphs, 'yaml');
  const extracted = await extractZipArchive(zipBytes);

  // Each machine produces 2 files: <name>.yaml + <name>.layout.yaml
  assert.equal(extracted.length, graphs.length * 2);
  for (const g of graphs) {
    assert.ok(extracted.some((e) => e.path === `${g.meta.name}.yaml`));
    assert.ok(extracted.some((e) => e.path === `${g.meta.name}.layout.yaml`));
  }

  // Re-import extracted files in REVERSE order to prove order-independent auto-combine
  const reversed = [...extracted]
    .reverse()
    .map((e) => ({ filename: e.path, content: e.content }));
  const bundle = parseSeataImportBundle(reversed);
  assert.equal(bundle.errors.length, 0);
  assert.equal(bundle.machines.length, graphs.length);
  assert.equal(bundle.pairedLayoutCount, graphs.length);
  assert.equal(bundle.unpairedLayouts.length, 0);
  assert.equal(bundle.rootMachineName, rootName);

  // Verify every node's coordinates match original workspace exactly
  for (const imported of bundle.machines) {
    const original = ws.registry[imported.graph.meta.name];
    assert.ok(original);
    assert.equal(imported.layoutSource, 'sidecar');
    assert.equal(imported.autoLaidOut, false);
    for (const origNode of original.nodes) {
      const impNode = imported.graph.nodes.find((n) => n.name === origNode.name);
      assert.ok(impNode);
      assert.equal(impNode.x, origNode.x);
      assert.equal(impNode.y, origNode.y);
    }
  }
});

test('parseSeataImportBundle auto-pairs cross-format files, multi-doc YAML, and standalone layout sidecar imports', () => {
  const graph = parseSeataJsonToGraph(SAGA_TEMPLATES[0].json);
  const movedGraph = {
    ...graph,
    nodes: graph.nodes.map((n) =>
      n.name === 'ReduceInventory' ? { ...n, x: 420, y: 310 } : n
    ),
  };
  const splitYaml = serializeGraphToSplitYaml(movedGraph);
  const splitJson = serializeGraphToSplitJson(movedGraph);

  // 1) Cross-format: YAML logic + JSON layout sidecar, layout passed FIRST
  const crossBundle = parseSeataImportBundle([
    { filename: 'demo.layout.json', content: splitJson.layoutText },
    { filename: 'demo.saga.yaml', content: splitYaml.logicText },
  ]);
  assert.equal(crossBundle.errors.length, 0);
  assert.equal(crossBundle.machines.length, 1);
  assert.equal(crossBundle.pairedLayoutCount, 1);
  const inv1 = crossBundle.machines[0].graph.nodes.find(
    (n) => n.name === 'ReduceInventory'
  )!;
  assert.equal(inv1.x, 420);
  assert.equal(inv1.y, 310);

  // 2) Multi-document YAML (---) containing layout + logic in one file
  const multiDocBundle = parseSeataImportBundle([
    {
      filename: 'paired.yaml',
      content: `${splitYaml.layoutText}\n---\n${splitYaml.logicText}`,
    },
  ]);
  assert.equal(multiDocBundle.errors.length, 0);
  assert.equal(multiDocBundle.machines.length, 1);
  assert.equal(multiDocBundle.pairedLayoutCount, 1);
  assert.equal(multiDocBundle.machines[0].layoutSource, 'sidecar');

  // 3) Standalone layout sidecar applied onto an open workspace machine
  const ws = createWorkspaceFromTemplate(SAGA_TEMPLATES[0].json);
  const standaloneBundle = parseSeataImportBundle([
    {
      filename: 'reduceInventoryAndBalance.layout.yaml',
      content: splitYaml.layoutText,
    },
  ]);
  assert.equal(standaloneBundle.machines.length, 0);
  assert.equal(standaloneBundle.unpairedLayouts.length, 1);

  const applied = applyStandaloneLayoutsToWorkspace(
    ws,
    standaloneBundle.unpairedLayouts
  );
  assert.deepEqual(
    applied.applied.map((a) => a.targetMachineName),
    ['reduceInventoryAndBalance']
  );
  const activeGraph = getActiveGraph(applied.workspace);
  const inv2 = activeGraph.nodes.find((n) => n.name === 'ReduceInventory')!;
  assert.equal(inv2.x, 420);
  assert.equal(inv2.y, 310);
});

test('locateSelectionInLayoutSource locates Start, State node, and pinned Catch edge in JSON and YAML sidecars', () => {
  const graph = parseSeataJsonToGraph(SAGA_TEMPLATES[0].json);
  const catchEdge = graph.edges.find((e) => e.type === 'Catch')!;
  catchEdge.sourceAnchor = { side: 'left', ratio: 0.4 };

  const sidecar = extractLayoutSidecarFromGraph(graph);
  const jsonText = serializeLayoutSidecarToJson(sidecar);
  const yamlText = serializeLayoutSidecarToYaml(sidecar);

  const jsonStart = locateSelectionInLayoutSource(jsonText, 'json', {
    kind: 'node',
    nodeId: START_NODE_ID,
    nodeName: 'Start',
  });
  assert.ok(jsonStart && jsonStart.startLine >= 1);
  assert.ok(jsonText.split('\n')[jsonStart.startLine - 1].includes('"Start"'));

  const yamlNode = locateSelectionInLayoutSource(yamlText, 'yaml', {
    kind: 'node',
    nodeId: 'ReduceBalance',
    nodeName: 'ReduceBalance',
  });
  assert.ok(yamlNode && yamlNode.endLine >= yamlNode.startLine);
  assert.ok(yamlText.split('\n')[yamlNode.startLine - 1].includes('ReduceBalance:'));

  const srcNode = graph.nodes.find((n) => n.id === catchEdge.source)!;
  const tgtNode = graph.nodes.find((n) => n.id === catchEdge.target)!;
  const yamlEdge = locateSelectionInLayoutSource(yamlText, 'yaml', {
    kind: 'edge',
    source: srcNode.name,
    target: tgtNode.name,
    edgeType: 'Catch',
  });
  assert.ok(yamlEdge);
  assert.ok(
    yamlText.split('\n')[yamlEdge.startLine - 1].includes(`${tgtNode.name}:`)
  );
});
