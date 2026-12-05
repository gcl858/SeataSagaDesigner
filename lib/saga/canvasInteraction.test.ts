import test from 'node:test';
import assert from 'node:assert/strict';
import {
  canResetEdgeAnchor,
  canStartEdgeAnchorDrag,
  canStartNodeDrag,
  computeDraggedNodePosition,
} from './canvasInteraction';

test('canStartNodeDrag blocks dragging whenever canvasLocked is enabled or mode is non-select', () => {
  assert.equal(canStartNodeDrag({ mode: 'select', canvasLocked: false }), true);
  assert.equal(canStartNodeDrag({ mode: 'select', canvasLocked: true }), false);
  assert.equal(canStartNodeDrag({ mode: 'connect', canvasLocked: false }), false);
  assert.equal(canStartNodeDrag({ mode: 'compensate', canvasLocked: false }), false);
  assert.equal(canStartNodeDrag({ mode: 'catch', canvasLocked: true }), false);
});

test('canStartEdgeAnchorDrag and canResetEdgeAnchor block Catch anchor repositioning when locked', () => {
  assert.equal(
    canStartEdgeAnchorDrag({ mode: 'select', canvasLocked: false, hasHandler: true }),
    true
  );
  assert.equal(
    canStartEdgeAnchorDrag({ mode: 'select', canvasLocked: true, hasHandler: true }),
    false
  );
  assert.equal(
    canStartEdgeAnchorDrag({ mode: 'select', canvasLocked: false, hasHandler: false }),
    false
  );
  assert.equal(
    canStartEdgeAnchorDrag({ mode: 'connect', canvasLocked: false, hasHandler: true }),
    false
  );

  assert.equal(canResetEdgeAnchor({ canvasLocked: false, hasHandler: true }), true);
  assert.equal(canResetEdgeAnchor({ canvasLocked: true, hasHandler: true }), false);
  assert.equal(canResetEdgeAnchor({ canvasLocked: false, hasHandler: false }), false);
});

test('computeDraggedNodePosition keeps exact node coordinates when canvasLocked is true', () => {
  const result = computeDraggedNodePosition({
    origX: 254,
    origY: 137,
    startClientX: 100,
    startClientY: 100,
    clientX: 260,
    clientY: 220,
    zoom: 1,
    alreadyMoved: true,
    canvasLocked: true,
  });

  assert.deepEqual(result, {
    moved: false,
    x: 254,
    y: 137,
    changed: false,
  });
});

test('computeDraggedNodePosition ignores sub-threshold click jitter even when unlocked', () => {
  const result = computeDraggedNodePosition({
    origX: 254,
    origY: 137,
    startClientX: 100,
    startClientY: 100,
    clientX: 102,
    clientY: 101,
    zoom: 1,
    alreadyMoved: false,
    canvasLocked: false,
  });

  assert.deepEqual(result, {
    moved: false,
    x: 254,
    y: 137,
    changed: false,
  });
});

test('computeDraggedNodePosition snaps node coordinates to grid once dragged beyond threshold while unlocked', () => {
  const result = computeDraggedNodePosition({
    origX: 200,
    origY: 100,
    startClientX: 100,
    startClientY: 100,
    clientX: 147,
    clientY: 134,
    zoom: 1,
    alreadyMoved: false,
    canvasLocked: false,
  });

  assert.deepEqual(result, {
    moved: true,
    x: 250,
    y: 130,
    changed: true,
  });

  // Accounts for zoom scaling
  const zoomed = computeDraggedNodePosition({
    origX: 200,
    origY: 100,
    startClientX: 100,
    startClientY: 100,
    clientX: 150,
    clientY: 120,
    zoom: 0.5,
    alreadyMoved: false,
    canvasLocked: false,
  });

  assert.deepEqual(zoomed, {
    moved: true,
    x: 300,
    y: 140,
    changed: true,
  });
});
