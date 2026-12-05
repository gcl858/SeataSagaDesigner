import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parseCanvasLockedValue,
  parseDesignerLaunchParams,
} from './uiPrefs';

test('parseDesignerLaunchParams extracts whitelisted template and view parameters safely', () => {
  const allowed = new Set([
    'reduceInventoryAndBalance',
    'orderFulfillmentSaga',
    'minimalStarter',
  ]);

  assert.deepEqual(
    parseDesignerLaunchParams(
      '?template=orderFulfillmentSaga&view=split',
      allowed
    ),
    {
      templateId: 'orderFulfillmentSaga',
      view: 'split',
    }
  );

  assert.deepEqual(
    parseDesignerLaunchParams('?template=reduceInventoryAndBalance&view=simulate', allowed),
    {
      templateId: 'reduceInventoryAndBalance',
      view: 'simulate',
    }
  );

  // Rejects unknown template IDs and invalid views
  assert.deepEqual(
    parseDesignerLaunchParams('?template=../evil&view=hacked', allowed),
    {}
  );

  // Partial valid params
  assert.deepEqual(
    parseDesignerLaunchParams('?template=minimalStarter&view=invalid', allowed),
    {
      templateId: 'minimalStarter',
    }
  );

  assert.deepEqual(parseDesignerLaunchParams('', allowed), {});
});

test('parseCanvasLockedValue parses stored lock states strictly', () => {
  assert.equal(parseCanvasLockedValue('1'), true);
  assert.equal(parseCanvasLockedValue('true'), true);
  assert.equal(parseCanvasLockedValue('0'), false);
  assert.equal(parseCanvasLockedValue('false'), false);
  assert.equal(parseCanvasLockedValue(null), null);
  assert.equal(parseCanvasLockedValue('unexpected'), null);
});
