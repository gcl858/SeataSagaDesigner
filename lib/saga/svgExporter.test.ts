import test from 'node:test';
import assert from 'node:assert/strict';
import {
  REDUCE_INVENTORY_AND_BALANCE_JSON,
  ORDER_FULFILLMENT_SUBMACHINE_JSON,
} from './templates';
import { parseSeataJsonToGraph, autoLayoutGraph } from './serializer';
import { exportGraphToSvg } from './svgExporter';
import { SagaGraph } from './types';

test('exports empty graph with explicit pure-white background rect and outer frame', () => {
  const emptyGraph: SagaGraph = {
    meta: {
      name: 'emptyFlow',
      comment: '',
      version: '0.0.1',
      style: { bounds: { x: 0, y: 0, width: 800, height: 400 } },
    },
    nodes: [],
    edges: [],
  };

  const svgEn = exportGraphToSvg(emptyGraph, { locale: 'en' });
  assert.ok(svgEn.startsWith('<svg '));
  assert.ok(svgEn.includes('data-export-bg="white"'));
  assert.ok(svgEn.includes('fill="#FFFFFF"'));
  assert.ok(svgEn.includes('data-export-frame="true"'));
  assert.ok(svgEn.includes('Empty state machine'));

  const svgZh = exportGraphToSvg(emptyGraph, { locale: 'zh-TW' });
  assert.ok(svgZh.includes('空狀態機'));
});

test('exports pure-white high-contrast SVG with color-matched markers, icons, default slash, and compensation dash', () => {
  const graph = autoLayoutGraph(
    parseSeataJsonToGraph(REDUCE_INVENTORY_AND_BALANCE_JSON)
  );
  const svg = exportGraphToSvg(graph, { locale: 'zh-TW' });

  // Pure white explicit background & dark-surface framing
  assert.ok(svg.includes('style="background:#FFFFFF"'));
  assert.ok(svg.includes('data-export-bg="white"'));
  assert.ok(svg.includes('fill="#FFFFFF"'));
  assert.ok(svg.includes('data-export-frame="true"'));
  assert.ok(!svg.includes('#F8FAFC'));

  // Distinct color-matched markers
  assert.ok(svg.includes('id="arrow-transition"'));
  assert.ok(svg.includes('id="arrow-choice"'));
  assert.ok(svg.includes('id="arrow-compensation"'));
  assert.ok(svg.includes('id="arrow-catch"'));

  // Edges bind to matching colored markers
  assert.ok(svg.includes('marker-end="url(#arrow-choice)"'));
  assert.ok(svg.includes('marker-end="url(#arrow-compensation)"'));
  assert.ok(svg.includes('marker-end="url(#arrow-catch)"'));

  // BPMN Default slash marker & Catch boundary marker
  assert.ok(svg.includes('data-default-slash='));
  assert.ok(svg.includes('data-catch-marker='));

  // Compensation task uses dashed border & indigo tint
  assert.ok(svg.includes('data-compensation-task="true"'));
  assert.ok(svg.includes('fill="#E0E7FF"'));
  assert.ok(svg.includes('stroke-dasharray="6,4"'));

  // Header & bilingual zh-TW semantic legend present by default
  assert.ok(svg.includes('data-export-header="true"'));
  assert.ok(svg.includes('reduceInventoryAndBalance'));
  assert.ok(svg.includes('data-export-legend="true"'));
  assert.ok(svg.includes('一般轉移 (Next)'));
  assert.ok(svg.includes('條件分支 (Choice)'));
  assert.ok(svg.includes('補償關聯 (Compensate)'));
  assert.ok(svg.includes('例外捕獲 (Catch)'));
});

test('supports omitting header and legend when disabled via options', () => {
  const graph = autoLayoutGraph(
    parseSeataJsonToGraph(REDUCE_INVENTORY_AND_BALANCE_JSON)
  );

  const fullSvg = exportGraphToSvg(graph, {
    includeHeader: true,
    includeLegend: true,
    locale: 'en',
  });
  const minimalSvg = exportGraphToSvg(graph, {
    includeHeader: false,
    includeLegend: false,
    locale: 'en',
  });

  assert.ok(fullSvg.includes('data-export-header="true"'));
  assert.ok(fullSvg.includes('data-export-legend="true"'));
  assert.ok(fullSvg.includes('Next Transition'));

  assert.ok(!minimalSvg.includes('data-export-header="true"'));
  assert.ok(!minimalSvg.includes('data-export-legend="true"'));
  assert.ok(minimalSvg.includes('data-export-bg="white"'));

  const fullH = Number(fullSvg.match(/\bheight="(\d+)"/)?.[1]);
  const minH = Number(minimalSvg.match(/\bheight="(\d+)"/)?.[1]);
  assert.ok(fullH > minH, 'Expected header + legend to increase SVG height');
});

test('renders distinct visual styles for ScriptTask, SubStateMachine, Async badge, and escapes XML special chars', () => {
  const graph = parseSeataJsonToGraph({
    Name: 'complex<Flow>&"v2"',
    Comment: 'Handles <scripts> & sub-machines',
    Version: '2.1.0',
    StartState: 'PrepareScript',
    States: {
      PrepareScript: {
        Type: 'ScriptTask',
        ScriptType: 'groovy',
        ScriptContent: 'return x > 0 && y < 10',
        Next: 'AsyncNotify',
      },
      AsyncNotify: {
        Type: 'ServiceTask',
        ServiceName: 'notifyService',
        ServiceMethod: 'sendAlert',
        IsAsync: true,
        Next: 'NestedPayment',
      },
      NestedPayment: {
        Type: 'SubStateMachine',
        StateMachineName: 'paymentSubSaga',
        Next: 'Succeed',
      },
      Succeed: { Type: 'Succeed' },
    },
  });

  const svg = exportGraphToSvg(graph, { locale: 'en' });

  // ScriptTask teal fill + SCRIPT badge
  assert.ok(svg.includes('data-node-type="ScriptTask"'));
  assert.ok(svg.includes('fill="#CCFBF1"'));
  assert.ok(svg.includes('>SCRIPT<'));

  // Async badge on AsyncNotify
  assert.ok(svg.includes('data-async-badge="true"'));
  assert.ok(svg.includes('>ASYNC<'));

  // SubStateMachine double border + SUB-SAGA badge
  assert.ok(svg.includes('data-node-type="SubStateMachine"'));
  assert.ok(svg.includes('fill="#E0F2FE"'));
  assert.ok(svg.includes('>SUB-SAGA<'));

  // Proper XML escaping in header name & comment
  assert.ok(svg.includes('complex&lt;Flow&gt;&amp;&quot;v2&quot;'));
  assert.ok(svg.includes('Handles &lt;scripts&gt; &amp; sub-machines'));
});

test('includes SubStateMachine template nodes and preserves valid normalized viewBox starting at 0 0', () => {
  const graph = autoLayoutGraph(
    parseSeataJsonToGraph(ORDER_FULFILLMENT_SUBMACHINE_JSON)
  );
  const svg = exportGraphToSvg(graph, { locale: 'en' });

  const vbMatch = svg.match(/viewBox="0 0 (\d+) (\d+)"/);
  assert.ok(vbMatch, 'Expected normalized viewBox="0 0 W H"');
  const w = Number(vbMatch[1]);
  const h = Number(vbMatch[2]);
  assert.ok(w >= 860, `Expected width >= 860 for legend, got ${w}`);
  assert.ok(h >= 360, `Expected height >= 360, got ${h}`);
  assert.ok(svg.includes(`width="${w}" height="${h}"`));
});
