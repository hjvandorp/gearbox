/**
 * snapping.js — World Coordinate Mapping, Axial Snapping & Auto-Mesh Detection.
 */

import { getShaftTotalLength, getShaftAngle2D } from '../model/schema.js';

export function snapGrid(val, step = 5) {
  return Math.round(val / step) * step;
}

/**
 * Convert a point (wx, wy) in SVG world coordinates to the nearest shaft and axial position z.
 * Supports shafts at any arbitrary 2D orientation angle.
 */
export function findNearestShaftDrop(shafts, wx, wy, maxDist = 48) {
  let best = null;

  for (const s of shafts) {
    const totalLen = getShaftTotalLength(s);
    const rad = (getShaftAngle2D(s) * Math.PI) / 180;
    const ux = Math.cos(rad);
    const uy = Math.sin(rad);
    const dx = wx - s.x;
    const dy = wy - s.y;
    const proj = dx * ux + dy * uy;
    const dist = Math.abs(-dx * uy + dy * ux);

    if (proj < -24 || proj > totalLen + 24) continue;
    const z = Math.max(8, Math.min(totalLen - 8, proj));

    if (dist <= maxDist && (!best || dist < best.dist)) {
      best = { shaft: s, z: snapGrid(z, 5), dist };
    }
  }

  return best;
}

/**
 * Get the 2D world (x, y) coordinates and angleDeg of an element mounted on its shaft.
 */
export function getElementWorldPos(element, shaftsById) {
  const s = shaftsById.get(element.shaftId);
  if (!s) return { x: 0, y: 0, angleDeg: 0 };
  const angleDeg = getShaftAngle2D(s);
  const rad = (angleDeg * Math.PI) / 180;
  const z = Number(element.z) || 0;
  return {
    x: s.x + z * Math.cos(rad),
    y: s.y + z * Math.sin(rad),
    angleDeg
  };
}

/**
 * Find an unlinked compatible gear on another shaft near the same axial station
 * to automatically suggest/create a gear mesh when dropping or dragging a gear.
 */
export function findAutoMeshCandidate(project, newGear, shaftsById, axialTolerance = 26) {
  if (newGear.type !== 'cylindrical_gear' && newGear.type !== 'bevel_gear') return null;
  if (['sun', 'planet', 'ring'].includes(newGear.gearRole)) return null;

  const posA = getElementWorldPos(newGear, shaftsById);

  for (const other of project.elements) {
    if (other.id === newGear.id) continue;
    if (other.type !== newGear.type) continue;
    if (other.shaftId === newGear.shaftId) continue;
    if (other.meshId) continue;
    if (['sun', 'planet', 'ring'].includes(other.gearRole)) continue;

    const posB = getElementWorldPos(other, shaftsById);
    if (newGear.type === 'cylindrical_gear') {
      if (Math.abs(posA.x - posB.x) <= axialTolerance) {
        return other;
      }
    } else {
      // Bevel gears: close in 2D Euclidean proximity
      const d = Math.hypot(posA.x - posB.x, posA.y - posB.y);
      if (d <= 120) return other;
    }
  }
  return null;
}
