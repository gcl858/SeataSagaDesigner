import type { InteractionMode } from '@/components/designer/ElementPalette';

export const DEFAULT_DRAG_THRESHOLD_PX = 3;
export const DEFAULT_GRID_SNAP_PX = 10;

export function canStartNodeDrag(options: {
  mode: InteractionMode;
  canvasLocked: boolean;
}): boolean {
  return options.mode === 'select' && !options.canvasLocked;
}

export function canStartEdgeAnchorDrag(options: {
  mode: InteractionMode;
  canvasLocked: boolean;
  hasHandler: boolean;
}): boolean {
  return options.mode === 'select' && !options.canvasLocked && options.hasHandler;
}

export function canResetEdgeAnchor(options: {
  canvasLocked: boolean;
  hasHandler: boolean;
}): boolean {
  return !options.canvasLocked && options.hasHandler;
}

export interface ComputeDraggedNodePositionOptions {
  origX: number;
  origY: number;
  startClientX: number;
  startClientY: number;
  clientX: number;
  clientY: number;
  zoom: number;
  alreadyMoved: boolean;
  canvasLocked: boolean;
  gridSize?: number;
  dragThreshold?: number;
}

export interface DraggedNodePositionResult {
  moved: boolean;
  x: number;
  y: number;
  changed: boolean;
}

/**
 * Computes the next snapped node position during a pointer drag.
 * When `canvasLocked` is true, dragging is completely suppressed and the
 * original coordinates are preserved untouched.
 */
export function computeDraggedNodePosition(
  options: ComputeDraggedNodePositionOptions
): DraggedNodePositionResult {
  const {
    origX,
    origY,
    startClientX,
    startClientY,
    clientX,
    clientY,
    zoom,
    alreadyMoved,
    canvasLocked,
    gridSize = DEFAULT_GRID_SNAP_PX,
    dragThreshold = DEFAULT_DRAG_THRESHOLD_PX,
  } = options;

  if (canvasLocked) {
    return { moved: false, x: origX, y: origY, changed: false };
  }

  const safeZoom = zoom > 0 ? zoom : 1;
  const dx = (clientX - startClientX) / safeZoom;
  const dy = (clientY - startClientY) / safeZoom;
  const moved = alreadyMoved || Math.hypot(dx, dy) > dragThreshold;

  if (!moved) {
    return { moved: false, x: origX, y: origY, changed: false };
  }

  const snap = gridSize > 0 ? gridSize : 1;
  const nextX = Math.round((origX + dx) / snap) * snap;
  const nextY = Math.round((origY + dy) / snap) * snap;

  return {
    moved: true,
    x: nextX,
    y: nextY,
    changed: nextX !== origX || nextY !== origY,
  };
}
