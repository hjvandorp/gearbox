/**
 * layout.js — Unified 2D/3D Bevel Geometry, Mesh Snapping & Non-Overlapping Shaft Spacing.
 *
 * Shared by:
 *  - 2D Sketcher (symbols-iso3952.js, canvas2d.js, main.js)
 *  - 3D Assembly Viewer (assembly3d.js)
 *  - Starter Presets (presets.js)
 */

import {
  getShaftTotalLength,
  getShaftAngle2D,
  getShaftDiameterAt,
  getPitchDiameter
} from '../model/schema.js';
import { getElementWorldPos } from './snapping.js';

/**
 * Compute exact ISO 23509 bevel gear pitch-cone frustum geometry for a mating bevel pair
 * at arbitrary included shaft angle Σ (default 90°).
 * Both gears share a common pitch-cone apex at the intersection of their shaft axes,
 * so their heel-to-toe pitch cones meet flush in both 2D and 3D.
 */
export function computeBevelMeshGeometry(gear1, gear2, shaftAngleDeg = null) {
  const r1 = Math.max(8, getPitchDiameter(gear1) / 2);
  const r2 = Math.max(8, getPitchDiameter(gear2) / 2);
  const sigmaDeg = Number(shaftAngleDeg) || Number(gear1?.shaftAngle) || Number(gear2?.shaftAngle) || 90;
  const sigma = Math.max(10, Math.min(170, sigmaDeg)) * (Math.PI / 180);

  const delta1 = Math.atan2(Math.sin(sigma), (r2 / r1) + Math.cos(sigma));
  const delta2 = sigma - delta1;
  const Re = r1 / Math.max(1e-4, Math.sin(delta1));

  const fw1 = Math.max(6, Number(gear1?.faceWidth) || 35);
  const fw2 = Math.max(6, Number(gear2?.faceWidth) || 35);
  const b = Math.min(fw1, fw2, Re * 0.72);
  const Ri = Math.max(Re * 0.25, Re - b);
  const ratio = Re > 1e-6 ? Ri / Re : 0.6;
  const coneFace = Re - Ri;

  const heel1 = Re * Math.cos(delta1);
  const heel2 = Re * Math.cos(delta2);
  const axial1 = Math.max(6, Math.abs(coneFace * Math.cos(delta1)));
  const axial2 = Math.max(6, Math.abs(coneFace * Math.cos(delta2)));

  return {
    Re,
    Ri,
    ratio,
    gear1: {
      rOuter: r1,
      rInner: r1 * ratio,
      axialLength: axial1,
      apexToHeel: heel1,
      apexToToe: heel1 * ratio,
      apexToCenter: (heel1 + heel1 * ratio) / 2,
      pitchConeAngleRad: delta1
    },
    gear2: {
      rOuter: r2,
      rInner: r2 * ratio,
      axialLength: axial2,
      apexToHeel: heel2,
      apexToToe: heel2 * ratio,
      apexToCenter: (heel2 + heel2 * ratio) / 2,
      pitchConeAngleRad: delta2
    }
  };
}

/**
 * Look up the exact bevel frustum geometry for a single bevel gear element,
 * using its mating bevel partner if meshed, or sensible defaults if unmeshed.
 */
/**
 * Resolve bevel gear backing thickness behind the heel (mm), matching 3D blank geometry
 * and any synced Bevel Detail Design `blankOpts`.
 */
export function getBevelBackingThickness(el, project = null) {
  const isPinion = el?.bevelRole === 'pinion';
  const m = Math.max(0.5, Number(el?.module) || 3);
  let rawBacking = NaN;
  if (project?.meshes) {
    const mesh = project.meshes.find(
      (mm) => mm.meshType === 'bevel' && (mm.gear1Id === el?.id || mm.gear2Id === el?.id)
    );
    const bo = mesh?.blankOpts;
    if (bo) rawBacking = Number(isPinion ? bo.backing1 : bo.backing2);
  }
  if (Number.isFinite(rawBacking) && rawBacking > 1) return rawBacking;
  return isPinion
    ? Math.min(12, Math.max(7, m * 2.1))
    : Math.max(14, Math.min(26, m * 3.4));
}

export function getBevelGearGeometry(el, project) {
  const backing = getBevelBackingThickness(el, project);
  if (project?.meshes && project?.elements) {
    const mesh = project.meshes.find(
      (m) => m.meshType === 'bevel' && (m.gear1Id === el.id || m.gear2Id === el.id)
    );
    if (mesh) {
      const partnerId = mesh.gear1Id === el.id ? mesh.gear2Id : mesh.gear1Id;
      const partner = project.elements.find((e) => e.id === partnerId);
      if (partner) {
        const pair = computeBevelMeshGeometry(el, partner, mesh.shaftAngle);
        return { ...pair.gear1, backing };
      }
    }
  }
  const rOuter = Math.max(8, getPitchDiameter(el) / 2);
  const axialLength = Math.max(6, Number(el?.faceWidth) || 35);
  return {
    rOuter,
    rInner: rOuter * 0.56,
    axialLength,
    backing,
    apexToHeel: rOuter,
    apexToToe: rOuter * 0.56,
    apexToCenter: rOuter * 0.78,
    pitchConeAngleRad: Math.PI / 4
  };
}

/**
 * Working center distance for a cylindrical gear mesh (respecting explicit aw1 if set).
 */
export function getMeshWorkingCenterDistance(mesh, g1, g2) {
  const awExplicit = Number(mesh?.workingCenterDistance) || Number(mesh?.detailedPayload?.fields?.aw1);
  if (Number.isFinite(awExplicit) && awExplicit > 0) return awExplicit;
  return (getPitchDiameter(g1) + getPitchDiameter(g2)) / 2;
}

/**
 * Compute the 2D world-space axis-aligned bounding box of a mounted element.
 * Returns null for internal ring gears (which intentionally enclose planetary gears).
 */
export function getElement2DBox(el, shaftsById, project = null) {
  const shaft = shaftsById.get(el.shaftId);
  if (!shaft) return null;
  if (el.type === 'cylindrical_gear' && (el.gearRole === 'ring' || el.gearRole === 'internal')) {
    return null;
  }

  const pos = getElementWorldPos(el, shaftsById);
  const rad = (getShaftAngle2D(shaft) * Math.PI) / 180;

  let hw = 10;
  let hh = 10;
  let axialOffset = 0;
  if (el.type === 'cylindrical_gear') {
    hw = Math.max(4, Number(el.faceWidth) || 36) / 2;
    hh = Math.max(12, getPitchDiameter(el)) / 2;
  } else if (el.type === 'bevel_gear') {
    const bg = getBevelGearGeometry(el, project);
    const backing = Math.max(0, Number(bg.backing) || 0);
    const dir = el.coneSide < 0 ? -1 : 1;
    hw = (bg.axialLength + backing) / 2;
    hh = bg.rOuter;
    axialOffset = -dir * (backing / 2);
  } else if (el.type === 'bearing') {
    hw = Math.max(4, Number(el.width) || 24) / 2;
    hh = Math.max(10, (Number(el.od) || 90) / 2);
  } else if (el.type === 'coupling') {
    hw = Math.max(8, (Number(el.width) || 40) + Math.max(0, Number(el.axialTravel) || 0)) / 2;
    hh = Math.max(14, getShaftDiameterAt(shaft, el.z) / 2 + 5);
  } else if (el.type === 'power_input' || el.type === 'power_output') {
    const isDrive = el.driveType === 'belt_pulley' || el.driveType === 'chain_sprocket';
    hw = isDrive ? Math.max(6, Number(el.width) || 20) / 2 : 16;
    hh = isDrive ? Math.max(12, (Number(el.pitchDiameter) || 160) / 2) : 14;
  } else if (el.type === 'ground_mount') {
    hw = 12;
    hh = 18;
  }

  const cx = pos.x + axialOffset * Math.cos(rad);
  const cy = pos.y + axialOffset * Math.sin(rad);
  const c = Math.abs(Math.cos(rad));
  const s = Math.abs(Math.sin(rad));
  const wx = hw * c + hh * s;
  const wy = hw * s + hh * c;

  return {
    x1: cx - wx,
    x2: cx + wx,
    y1: cy - wy,
    y2: cy + wy,
    cx,
    cy,
    hw,
    hh
  };
}

/**
 * Build a set of element-ID pair keys ("a|b") that are directly meshed or
 * share a planetary sun-planet contact (allowed to touch at pitch tangency).
 */
function buildDirectMeshPairSet(project) {
  const pairs = new Set();
  const add = (a, b) => {
    if (!a || !b) return;
    pairs.add(a < b ? `${a}|${b}` : `${b}|${a}`);
  };
  for (const m of project.meshes || []) {
    add(m.gear1Id, m.gear2Id);
  }
  for (const st of project.planetaryStages || []) {
    add(st.sunElementId, st.planetElementId);
    add(st.planetElementId, st.ringElementId);
  }
  return pairs;
}

/**
 * Detect any 2D bounding-box overlaps between elements on DIFFERENT shafts.
 * Directly meshed gear pairs are allowed to touch at pitch tangency (overlap <= tolerance),
 * while non-meshing elements are flagged if they overlap at all (or within minGap).
 */
export function detectCrossShaftOverlaps(project, { tolerance = 0.75 } = {}) {
  const shaftsById = new Map((project.shafts || []).map((s) => [s.id, s]));
  const directPairs = buildDirectMeshPairSet(project);
  const boxes = [];

  for (const el of project.elements || []) {
    const box = getElement2DBox(el, shaftsById, project);
    if (box) boxes.push({ el, box });
  }

  const overlaps = [];
  for (let i = 0; i < boxes.length; i += 1) {
    for (let j = i + 1; j < boxes.length; j += 1) {
      const a = boxes[i];
      const b = boxes[j];
      if (a.el.shaftId === b.el.shaftId) continue;

      const key = a.el.id < b.el.id ? `${a.el.id}|${b.el.id}` : `${b.el.id}|${a.el.id}`;
      const isMeshed = directPairs.has(key);

      // Bevel mesh pairs meet along a diagonal pitch cone whose AABBs overlap slightly;
      // skip AABB overlap checks for directly meshed bevel pairs.
      if (isMeshed && a.el.type === 'bevel_gear' && b.el.type === 'bevel_gear') continue;

      const ox = Math.min(a.box.x2, b.box.x2) - Math.max(a.box.x1, b.box.x1);
      const oy = Math.min(a.box.y2, b.box.y2) - Math.max(a.box.y1, b.box.y1);

      if (ox > tolerance && oy > tolerance) {
        overlaps.push({
          elA: a.el,
          elB: b.el,
          shaftA: a.el.shaftId,
          shaftB: b.el.shaftId,
          overlapX: ox,
          overlapY: oy,
          isMeshed
        });
      }
    }
  }
  return overlaps;
}

/**
 * Push overlapping components on different shafts apart in 2D without forcing
 * unmeshed shafts together. Meshed cylindrical gears that overlap are separated
 * to exact pitch tangency; non-meshing overlapping components receive `clearance` mm.
 */
export function spaceOverlappingShafts(project, { clearance = 14, maxIterations = 16 } = {}) {
  const shafts = project.shafts || [];
  if (shafts.length < 2) return { movedCount: 0, iterations: 0 };

  const shaftsById = new Map(shafts.map((s) => [s.id, s]));
  const directPairs = buildDirectMeshPairSet(project);

  // Determine anchor shafts (power_input shafts stay put when possible)
  const anchorShafts = new Set(
    (project.elements || []).filter((e) => e.type === 'power_input' && e.shaftId).map((e) => e.shaftId)
  );
  // Coaxial shaft groups that should move together vertically (sun + carrier + ring of each planetary stage)
  const coaxialPartners = new Map();
  const linkCoaxial = (a, b) => {
    if (!a || !b || a === b) return;
    if (!coaxialPartners.has(a)) coaxialPartners.set(a, new Set());
    if (!coaxialPartners.has(b)) coaxialPartners.set(b, new Set());
    coaxialPartners.get(a).add(b);
    coaxialPartners.get(b).add(a);
  };
  for (const st of project.planetaryStages || []) {
    linkCoaxial(st.sunShaftId, st.carrierShaftId);
    linkCoaxial(st.sunShaftId, st.ringShaftId);
    linkCoaxial(st.carrierShaftId, st.ringShaftId);
  }

  // Downstream map for cylindrical meshes so shifting an intermediate shaft carries its children
  const childrenOf = new Map();
  for (const m of project.meshes || []) {
    if (m.meshType !== 'cylindrical') continue;
    const g1 = (project.elements || []).find((e) => e.id === m.gear1Id);
    const g2 = (project.elements || []).find((e) => e.id === m.gear2Id);
    if (!g1 || !g2 || g1.shaftId === g2.shaftId) continue;
    const s1 = shaftsById.get(g1.shaftId);
    const s2 = shaftsById.get(g2.shaftId);
    if (!s1 || !s2) continue;
    if (s1.y <= s2.y) {
      if (!childrenOf.has(s1.id)) childrenOf.set(s1.id, new Set());
      childrenOf.get(s1.id).add(s2.id);
    } else {
      if (!childrenOf.has(s2.id)) childrenOf.set(s2.id, new Set());
      childrenOf.get(s2.id).add(s1.id);
    }
  }

  const movedShafts = new Set();
  let iterations = 0;

  for (let iter = 0; iter < maxIterations; iter += 1) {
    const overlaps = detectCrossShaftOverlaps(project, { tolerance: 0.75 });
    if (overlaps.length === 0) break;
    iterations += 1;

    // Resolve the first (largest Y-overlap) collision per pass so cascaded shifts settle cleanly
    let resolvedAny = false;
    for (const ov of overlaps) {
      const sA = shaftsById.get(ov.shaftA);
      const sB = shaftsById.get(ov.shaftB);
      if (!sA || !sB) continue;

      const key = ov.elA.id < ov.elB.id ? `${ov.elA.id}|${ov.elB.id}` : `${ov.elB.id}|${ov.elA.id}`;
      const isMeshed = directPairs.has(key);
      const extraGap = isMeshed ? 0 : clearance;

      // Choose which shaft to move: prefer moving non-anchor shaft, or the lower/further shaft
      let moveShaft = sB;
      let fixedShaft = sA;
      if (anchorShafts.has(sB.id) && !anchorShafts.has(sA.id)) {
        moveShaft = sA;
        fixedShaft = sB;
      } else if (!anchorShafts.has(sA.id) && !anchorShafts.has(sB.id) && sA.y > sB.y) {
        moveShaft = sA;
        fixedShaft = sB;
      }

      const dir = moveShaft.y >= fixedShaft.y ? 1 : -1;
      const shiftY = dir * Math.ceil((ov.overlapY + extraGap) * 10) / 10;

      // Shift moveShaft (and any coaxial partners)
      const toShift = new Set([moveShaft.id]);
      if (coaxialPartners.has(moveShaft.id)) {
        for (const pid of coaxialPartners.get(moveShaft.id)) toShift.add(pid);
      }
      // If shifting downward, also carry strictly downstream parallel children so we don't crush them
      if (dir > 0 && childrenOf.has(moveShaft.id)) {
        const q = [...childrenOf.get(moveShaft.id)];
        while (q.length > 0) {
          const cid = q.shift();
          if (cid === fixedShaft.id || toShift.has(cid)) continue;
          const cs = shaftsById.get(cid);
          if (cs && cs.y >= moveShaft.y) {
            toShift.add(cid);
            for (const nextId of childrenOf.get(cid) || []) q.push(nextId);
          }
        }
      }

      for (const sid of toShift) {
        const s = shaftsById.get(sid);
        if (s) {
          s.y = Number((s.y + shiftY).toFixed(2));
          movedShafts.add(sid);
        }
      }
      resolvedAny = true;
      break;
    }

    if (!resolvedAny) break;
  }

  return { movedCount: movedShafts.size, iterations };
}

/**
 * Axially separate coaxial planetary shafts (Sun -> Ring -> Planet Pin -> Carrier) in 2D
 * so concentric planetary components don't pile on top of each other in the schematic,
 * while keeping Sun/Ring/Carrier strictly concentric and Planet Pin at exact 1:1 orbit radius.
 */
export function separateCoaxialPlanetary2D(project, { axialGap = 48 } = {}) {
  const stages = project.planetaryStages || [];
  if (stages.length === 0) return;

  const shaftsById = new Map((project.shafts || []).map((s) => [s.id, s]));
  const elementsById = new Map((project.elements || []).map((e) => [e.id, e]));

  // Count how many stages share each ring shaft (skip moving a shared multi-stage ring shaft)
  const ringUseCount = new Map();
  for (const st of stages) {
    if (st.ringShaftId) ringUseCount.set(st.ringShaftId, (ringUseCount.get(st.ringShaftId) || 0) + 1);
  }

  enforcePlanetaryCoaxialAlignment(project);

  for (const st of stages) {
    const sSun = shaftsById.get(st.sunShaftId);
    const sRing = shaftsById.get(st.ringShaftId);
    const sPin = shaftsById.get(st.planetPinShaftId);
    const sCar = shaftsById.get(st.carrierShaftId);
    const sunEl = elementsById.get(st.sunElementId);
    const pinEl = elementsById.get(st.planetElementId);
    if (!sSun) continue;

    // Place Planet Pin at exact 1:1 physical orbit radius above Sun centerline
    if (sPin && sunEl && pinEl) {
      const rOrbit = (getPitchDiameter(sunEl) + getPitchDiameter(pinEl)) / 2;
      const sign = sPin.y <= sSun.y ? -1 : 1;
      sPin.y = Number((sSun.y + sign * rOrbit).toFixed(2));
    }

    // Only explode single-stage ring shafts (shared multi-stage rings span all stages)
    if (sRing && (ringUseCount.get(sRing.id) || 0) > 1) continue;

    let cursorX = sSun.x + getShaftTotalLength(sSun);
    if (sRing && sRing.id !== sSun.id) {
      sRing.x = Number((cursorX + axialGap).toFixed(2));
      cursorX = sRing.x + getShaftTotalLength(sRing);
    }
    if (sPin) {
      sPin.x = Number((cursorX + axialGap * 0.65).toFixed(2));
      cursorX = sPin.x + getShaftTotalLength(sPin);
    }
    if (sCar && sCar.id !== sSun.id && sCar.id !== sRing?.id) {
      sCar.x = Number((cursorX + axialGap * 0.55).toFixed(2));
    }
  }
}

/**
 * Snap all meshed shafts (cylindrical, 90° bevel, and planetary) into exact 2D
 * pitch-circle / pitch-cone alignment, then resolve any remaining cross-shaft overlaps.
 * When `explodePlanetary2D` is true, coaxial planetary shafts are separated axially in 2D
 * for schematic clarity (while fixed-axis meshes and 3D poses remain exact).
 */
export function snapMeshesAndAlignShafts(project, { clearance = 14, alignAxial = true, explodePlanetary2D = false } = {}) {
  const shafts = project.shafts || [];
  if (shafts.length === 0) return { movedCount: 0 };

  const shaftsById = new Map(shafts.map((s) => [s.id, s]));
  const elementsById = new Map((project.elements || []).map((e) => [e.id, e]));

  // Snapshot original positions so we preserve user's relative side (+Y vs -Y)
  const origPos = new Map(shafts.map((s) => [s.id, { x: s.x, y: s.y }]));

  // Ensure planetary Sun, Carrier, and Ring shafts start concentric before mesh BFS
  enforcePlanetaryCoaxialAlignment(project);
  if (explodePlanetary2D) {
    separateCoaxialPlanetary2D(project);
  }

  // Build undirected adjacency list of cylindrical + bevel meshes
  const adj = new Map();
  const addEdge = (fromId, edge) => {
    if (!adj.has(fromId)) adj.set(fromId, []);
    adj.get(fromId).push(edge);
  };

  for (const mesh of project.meshes || []) {
    const g1 = elementsById.get(mesh.gear1Id);
    const g2 = elementsById.get(mesh.gear2Id);
    if (!g1 || !g2 || !g1.shaftId || !g2.shaftId || g1.shaftId === g2.shaftId) continue;

    if (mesh.meshType === 'cylindrical') {
      const aw = getMeshWorkingCenterDistance(mesh, g1, g2);
      addEdge(g1.shaftId, { type: 'cylindrical', peerShaftId: g2.shaftId, myGear: g1, peerGear: g2, aw, axialAlignment: mesh.axialAlignment || 'center' });
      addEdge(g2.shaftId, { type: 'cylindrical', peerShaftId: g1.shaftId, myGear: g2, peerGear: g1, aw, axialAlignment: mesh.axialAlignment || 'center' });
    } else if (mesh.meshType === 'bevel') {
      const geom = computeBevelMeshGeometry(g1, g2, mesh.shaftAngle);
      addEdge(g1.shaftId, { type: 'bevel', peerShaftId: g2.shaftId, myGear: g1, peerGear: g2, myGeom: geom.gear1, peerGeom: geom.gear2 });
      addEdge(g2.shaftId, { type: 'bevel', peerShaftId: g1.shaftId, myGear: g2, peerGear: g1, myGeom: geom.gear2, peerGeom: geom.gear1 });
    }
  }

  // Seed BFS from horizontal power_input shafts first, then any power_input, then remaining shafts
  const seedIds = [];
  for (const el of project.elements || []) {
    if (el.type === 'power_input' && el.shaftId && !seedIds.includes(el.shaftId)) {
      const s = shaftsById.get(el.shaftId);
      if (s && s.orientation !== 'vertical') seedIds.push(el.shaftId);
    }
  }
  for (const el of project.elements || []) {
    if (el.type === 'power_input' && el.shaftId && !seedIds.includes(el.shaftId)) {
      seedIds.push(el.shaftId);
    }
  }
  for (const s of shafts) {
    if (!seedIds.includes(s.id)) seedIds.push(s.id);
  }

  const locked = new Set();

  for (const rootId of seedIds) {
    if (locked.has(rootId)) continue;
    locked.add(rootId);
    const queue = [rootId];

    while (queue.length > 0) {
      const curId = queue.shift();
      const sCur = shaftsById.get(curId);
      if (!sCur) continue;
      const angCur = getShaftAngle2D(sCur);
      const radCur = (angCur * Math.PI) / 180;
      const uCur = { x: Math.cos(radCur), y: Math.sin(radCur) };
      const nCur = { x: -Math.sin(radCur), y: Math.cos(radCur) };

      for (const edge of adj.get(curId) || []) {
        if (locked.has(edge.peerShaftId)) continue;
        const sNext = shaftsById.get(edge.peerShaftId);
        if (!sNext) continue;

        if (edge.type === 'cylindrical') {
          const origCur = origPos.get(curId);
          const origNext = origPos.get(edge.peerShaftId);
          const relX = origNext.x - origCur.x;
          const relY = origNext.y - origCur.y;
          const sideProj = relX * nCur.x + relY * nCur.y;
          const sign = sideProj < -1e-6 ? -1 : 1;

          let axialShift = 0;
          if (alignAxial) {
            const align = edge.axialAlignment || 'center';
            const bMy = Number(edge.myGear.faceWidth) || 36;
            const bPeer = Number(edge.peerGear.faceWidth) || 36;
            const offMy = align === 'left' ? -bMy / 2 : align === 'right' ? bMy / 2 : 0;
            const offPeer = align === 'left' ? -bPeer / 2 : align === 'right' ? bPeer / 2 : 0;
            axialShift = ((Number(edge.myGear.z) || 0) + offMy) - ((Number(edge.peerGear.z) || 0) + offPeer);
          } else {
            axialShift = relX * uCur.x + relY * uCur.y;
          }

          sNext.x = Number((sCur.x + axialShift * uCur.x + sign * edge.aw * nCur.x).toFixed(2));
          sNext.y = Number((sCur.y + axialShift * uCur.y + sign * edge.aw * nCur.y).toFixed(2));
          locked.add(edge.peerShaftId);
          queue.push(edge.peerShaftId);
        } else if (edge.type === 'bevel') {
          const angNext = getShaftAngle2D(sNext);
          const radNext = (angNext * Math.PI) / 180;
          const uNext = { x: Math.cos(radNext), y: Math.sin(radNext) };

          const zCur = Number(edge.myGear.z) || 0;
          const zNext = Number(edge.peerGear.z) || 0;
          const sideCur = edge.myGear.coneSide < 0 ? -1 : 1;
          const sideNext = edge.peerGear.coneSide < 0 ? -1 : 1;

          // Common pitch-cone apex from locked gear
          const pCurX = sCur.x + zCur * uCur.x;
          const pCurY = sCur.y + zCur * uCur.y;
          const apexX = pCurX + sideCur * edge.myGeom.apexToCenter * uCur.x;
          const apexY = pCurY + sideCur * edge.myGeom.apexToCenter * uCur.y;

          // Place peer shaft so its bevel gear sits at exact apexToCenter from common apex
          const distFromApex = sideNext * edge.peerGeom.apexToCenter + zNext;
          sNext.x = Number((apexX - distFromApex * uNext.x).toFixed(2));
          sNext.y = Number((apexY - distFromApex * uNext.y).toFixed(2));
          locked.add(edge.peerShaftId);
          queue.push(edge.peerShaftId);
        }
      }
    }
  }

  // Align planetary stages cleanly:
  // - explodePlanetary2D = true  -> keep coaxial shafts axially separated (clean 2D schematic)
  // - explodePlanetary2D = false -> Option B: snap Sun, Ring, Planet Pin, and Carrier to exact 1:1 physical X_stage!
  enforcePlanetaryCoaxialAlignment(project);
  if (explodePlanetary2D) {
    separateCoaxialPlanetary2D(project);
  } else {
    for (const st of project.planetaryStages || []) {
      const sSun = shaftsById.get(st.sunShaftId);
      const sPin = shaftsById.get(st.planetPinShaftId);
      const sRing = shaftsById.get(st.ringShaftId);
      const sCar = shaftsById.get(st.carrierShaftId);
      const sunEl = elementsById.get(st.sunElementId);
      const pinEl = elementsById.get(st.planetElementId);
      const ringEl = elementsById.get(st.ringElementId);
      if (!sSun || !sunEl) continue;

      const stageX = sSun.x + (Number(sunEl.z) || 0);
      if (sRing && ringEl && alignAxial) {
        sRing.x = Number((stageX - (Number(ringEl.z) || 0)).toFixed(2));
      }
      if (sCar && alignAxial) {
        const { carrierAxialOffset, carrierAttachZ } = getPlanetaryReferenceParams(st, elementsById, shaftsById);
        sCar.x = Number((stageX + carrierAxialOffset - carrierAttachZ).toFixed(2));
      }
      if (sPin && pinEl) {
        const aw = (getPitchDiameter(sunEl) + getPitchDiameter(pinEl)) / 2;
        const origSun = origPos.get(sSun.id);
        const origPin = origPos.get(sPin.id);
        const sign = origPin.y <= origSun.y ? -1 : 1;
        sPin.y = Number((sSun.y + sign * aw).toFixed(2));
        if (alignAxial) {
          sPin.x = Number((stageX - (Number(pinEl.z) || 0)).toFixed(2));
        }
      }
    }
  }

  // Finally, resolve any remaining non-meshing overlaps (e.g. 3-pad pump drive Pad 2 vs Pad 3,
  // or large gears overlapping bearings on another shaft)
  spaceOverlappingShafts(project, { clearance });

  // Count how many shafts actually changed position
  let movedCount = 0;
  for (const s of shafts) {
    const orig = origPos.get(s.id);
    if (orig && (Math.abs(s.x - orig.x) > 0.1 || Math.abs(s.y - orig.y) > 0.1)) {
      movedCount += 1;
    }
  }
  return { movedCount };
}

/**
 * Keep every planetary stage's Sun, Carrier, and Ring shafts strictly concentric/collinear
 * along their shared shaft axis (zero radial offset), while preserving axial positions.
 * Handles multi-stage chains sharing a common coaxial shaft (e.g. common-ring drives).
 */
export function enforcePlanetaryCoaxialAlignment(project, anchorShaftIds = []) {
  const stages = project?.planetaryStages || [];
  if (stages.length === 0) return;

  const shaftsById = new Map((project.shafts || []).map((s) => [s.id, s]));
  const anchorSet = new Set(anchorShaftIds || []);

  // Build undirected coaxial graph across Sun, Carrier, and Ring of all planetary stages
  const adj = new Map();
  const link = (a, b) => {
    if (!a || !b || a === b || !shaftsById.has(a) || !shaftsById.has(b)) return;
    if (!adj.has(a)) adj.set(a, new Set());
    if (!adj.has(b)) adj.set(b, new Set());
    adj.get(a).add(b);
    adj.get(b).add(a);
  };
  for (const st of stages) {
    link(st.sunShaftId, st.carrierShaftId);
    link(st.sunShaftId, st.ringShaftId);
    link(st.carrierShaftId, st.ringShaftId);
  }

  const visited = new Set();
  for (const startId of adj.keys()) {
    if (visited.has(startId)) continue;
    // Collect connected coaxial component
    const comp = [];
    const q = [startId];
    visited.add(startId);
    while (q.length > 0) {
      const cur = q.shift();
      comp.push(cur);
      for (const nxt of adj.get(cur) || []) {
        if (!visited.has(nxt)) {
          visited.add(nxt);
          q.push(nxt);
        }
      }
    }

    // Prefer an explicitly moved anchor shaft if present, else first sun shaft, else comp[0]
    const anchorId = comp.find((id) => anchorSet.has(id))
      || comp.find((id) => shaftsById.get(id)?.role === 'coaxial_sun')
      || comp[0];
    const anchor = shaftsById.get(anchorId);
    if (!anchor) continue;

    const ang = getShaftAngle2D(anchor);
    const rad = (ang * Math.PI) / 180;
    const ux = Math.cos(rad);
    const uy = Math.sin(rad);

    for (const id of comp) {
      if (id === anchorId) continue;
      const follower = shaftsById.get(id);
      if (!follower) continue;
      follower.angle2D = ang;
      follower.orientation = anchor.orientation;
      const dx = (Number(follower.x) || 0) - (Number(anchor.x) || 0);
      const dy = (Number(follower.y) || 0) - (Number(anchor.y) || 0);
      const axial = dx * ux + dy * uy;
      follower.x = Number(((Number(anchor.x) || 0) + axial * ux).toFixed(2));
      follower.y = Number(((Number(anchor.y) || 0) + axial * uy).toFixed(2));
    }
  }
}

/**
 * Compute a safe non-overlapping Y coordinate for a newly added horizontal parallel shaft,
 * clearing the lowest bounding extent of all existing shafts and elements.
 */
export function findNonOverlappingShaftY(project, clearance = 48) {
  const shafts = project.shafts || [];
  if (shafts.length === 0) return 140;

  const shaftsById = new Map(shafts.map((s) => [s.id, s]));
  let maxBottomY = -Infinity;

  for (const s of shafts) {
    const len = getShaftTotalLength(s);
    const rad = (getShaftAngle2D(s) * Math.PI) / 180;
    const endY = s.y + len * Math.sin(rad);
    const maxSegR = Math.max(20, ...((s.segments || []).map((seg) => (Number(seg.od) || 40) / 2)));
    maxBottomY = Math.max(maxBottomY, s.y + maxSegR, endY + maxSegR);
  }

  for (const el of project.elements || []) {
    const box = getElement2DBox(el, shaftsById, project);
    if (box) maxBottomY = Math.max(maxBottomY, box.y2);
  }

  if (!Number.isFinite(maxBottomY)) return 140;
  return Math.round((maxBottomY + clearance) / 5) * 5;
}

/**
 * Resolve the 3D planetary reference-plane parameters for a planetary stage:
 *  - carrierAxialOffset: signed mm from planetary midplane X_stage to carrier flange
 *  - carrierAttachZ: station z (mm) along carrier shaft where carrier flange attaches
 */
export function getPlanetaryReferenceParams(st, elementsById, shaftsById) {
  const sunEl = elementsById.get(st.sunElementId);
  const sSun = shaftsById.get(st.sunShaftId);
  const sCar = shaftsById.get(st.carrierShaftId);
  const fw = Math.max(12, Number(sunEl?.faceWidth) || 32);

  let carrierAxialOffset;
  if (st.carrierAxialOffset !== null && st.carrierAxialOffset !== undefined && Number.isFinite(Number(st.carrierAxialOffset))) {
    carrierAxialOffset = Number(st.carrierAxialOffset);
  } else {
    const side = (sSun && sCar && sCar.x < sSun.x) ? -1 : 1;
    carrierAxialOffset = side * (fw / 2 + 10);
  }

  let carrierAttachZ;
  if (st.carrierAttachZ !== null && st.carrierAttachZ !== undefined && Number.isFinite(Number(st.carrierAttachZ))) {
    carrierAttachZ = Number(st.carrierAttachZ);
  } else {
    carrierAttachZ = carrierAxialOffset >= 0 ? 0 : (sCar ? getShaftTotalLength(sCar) : 0);
  }

  return { carrierAxialOffset, carrierAttachZ };
}

/**
 * Compute true 3D poses for all shafts in the assembly viewer, respecting:
 *  - Exact working center distances & 3D azimuth angles for cylindrical meshes
 *  - Exact common-apex 90° pitch-cone intersection for bevel meshes
 *  - Coaxial alignment for planetary stages
 */
export function computeShaft3DPoses(project) {
  const poses = new Map();
  const elementsById = new Map((project.elements || []).map((e) => [e.id, e]));
  const shaftsById = new Map((project.shafts || []).map((s) => [s.id, s]));

  // Start from 2D schematic coordinates (X = axial, Y = -schematicY so +Y is up in 3D)
  for (const s of project.shafts || []) {
    const isVert = s.orientation === 'vertical';
    const rawAng = Number(s.angleDeg);
    poses.set(s.id, {
      x: s.x,
      y: -s.y,
      z: 0,
      vertical: isVert,
      angleDeg: Number.isFinite(rawAng) ? rawAng : (isVert ? 90 : 270),
      locked: false
    });
  }

  // Horizontal shafts run along +X; perpendicular (2D vertical) bevel shafts clock around X by angleDeg
  // (90° = Top/+Y entering downward -Y, 0° = Front/+Z horizontal entering -Z, 180° = Rear/-Z horizontal entering +Z)
  const axisVec3D = (pose) => {
    if (!pose.vertical) return { x: 1, y: 0, z: 0 };
    const phiRad = ((Number.isFinite(pose.angleDeg) ? pose.angleDeg : 90) * Math.PI) / 180;
    return { x: 0, y: -Math.sin(phiRad), z: -Math.cos(phiRad) };
  };

  // Undirected adjacency list covering BOTH cylindrical and bevel meshes
  const adj = new Map();
  const addEdge = (fromId, edge) => {
    if (!adj.has(fromId)) adj.set(fromId, []);
    adj.get(fromId).push(edge);
  };

  for (const mesh of project.meshes || []) {
    const g1 = elementsById.get(mesh.gear1Id);
    const g2 = elementsById.get(mesh.gear2Id);
    if (!g1 || !g2 || !g1.shaftId || !g2.shaftId || g1.shaftId === g2.shaftId) continue;

    if (mesh.meshType === 'cylindrical') {
      const aw = getMeshWorkingCenterDistance(mesh, g1, g2);
      addEdge(g1.shaftId, { type: 'cylindrical', peerShaftId: g2.shaftId, myGear: g1, peerGear: g2, aw, axialAlignment: mesh.axialAlignment || 'center' });
      addEdge(g2.shaftId, { type: 'cylindrical', peerShaftId: g1.shaftId, myGear: g2, peerGear: g1, aw, axialAlignment: mesh.axialAlignment || 'center' });
    } else if (mesh.meshType === 'bevel') {
      const geom = computeBevelMeshGeometry(g1, g2, mesh.shaftAngle);
      addEdge(g1.shaftId, { type: 'bevel', peerShaftId: g2.shaftId, myGear: g1, peerGear: g2, myGeom: geom.gear1, peerGeom: geom.gear2 });
      addEdge(g2.shaftId, { type: 'bevel', peerShaftId: g1.shaftId, myGear: g2, peerGear: g1, myGeom: geom.gear2, peerGeom: geom.gear1 });
    }
  }

  // Link coaxial planetary shafts (Sun, Carrier, Ring) via the Planetary Reference Midplane X_stage:
  //   p_sun.x + sunEl.z = X_stage
  //   p_ring.x + ringEl.z = X_stage
  //   p_car.x + carrierAttachZ - carrierAxialOffset = X_stage
  // so 3D axial positions are always physically exact regardless of where shafts are dragged in 2D!
  const linkPlanetaryRef3D = (idA, anchorA, idB, anchorB) => {
    if (!idA || !idB || idA === idB || !poses.has(idA) || !poses.has(idB)) return;
    addEdge(idA, { type: 'coaxial', peerShaftId: idB, axialDelta: anchorA - anchorB });
    addEdge(idB, { type: 'coaxial', peerShaftId: idA, axialDelta: anchorB - anchorA });
  };
  for (const st of project.planetaryStages || []) {
    const sunEl = elementsById.get(st.sunElementId);
    const ringEl = elementsById.get(st.ringElementId);
    const { carrierAxialOffset, carrierAttachZ } = getPlanetaryReferenceParams(st, elementsById, shaftsById);

    const anchorSun = Number(sunEl?.z) || 0;
    const anchorRing = Number(ringEl?.z) || 0;
    const anchorCar = carrierAttachZ - carrierAxialOffset;

    linkPlanetaryRef3D(st.sunShaftId, anchorSun, st.ringShaftId, anchorRing);
    linkPlanetaryRef3D(st.sunShaftId, anchorSun, st.carrierShaftId, anchorCar);
    linkPlanetaryRef3D(st.ringShaftId, anchorRing, st.carrierShaftId, anchorCar);
  }

  // Link coaxial shaft-to-shaft couplings (preserving 2D axial X separation while keeping Y/Z concentric)
  for (const el of project.elements || []) {
    if (el.type !== 'coupling' || el.couplingType === 'clutch' || !el.linkedShaftId) continue;
    const sA = shaftsById.get(el.shaftId);
    const sB = shaftsById.get(el.linkedShaftId);
    if (!sA || !sB || sA.id === sB.id) continue;
    const dx = (Number(sB.x) || 0) - (Number(sA.x) || 0);
    addEdge(sA.id, { type: 'coaxial', peerShaftId: sB.id, axialDelta: dx });
    addEdge(sB.id, { type: 'coaxial', peerShaftId: sA.id, axialDelta: -dx });
  }

  // Seed BFS from power_input shafts first, then remaining shafts
  const seedIds = [];
  for (const el of project.elements || []) {
    if (el.type === 'power_input' && el.shaftId && !seedIds.includes(el.shaftId)) {
      seedIds.push(el.shaftId);
    }
  }
  for (const s of project.shafts || []) {
    if (!seedIds.includes(s.id)) seedIds.push(s.id);
  }

  for (const rootId of seedIds) {
    const rootPose = poses.get(rootId);
    if (!rootPose || rootPose.locked) continue;
    rootPose.locked = true;
    const queue = [rootId];

    while (queue.length > 0) {
      const curId = queue.shift();
      const pCur = poses.get(curId);
      const uCur = axisVec3D(pCur);
      const edges = adj.get(curId) || [];

      for (const edge of edges) {
        const pNext = poses.get(edge.peerShaftId);
        const sNext = shaftsById.get(edge.peerShaftId);
        if (!pNext || pNext.locked) continue;

        if (edge.type === 'coaxial') {
          pNext.x = pCur.x + (Number(edge.axialDelta) || 0);
          pNext.y = pCur.y;
          pNext.z = pCur.z;
          pNext.locked = true;
          queue.push(edge.peerShaftId);
        } else if (edge.type === 'cylindrical') {
          if (pCur.vertical !== pNext.vertical) continue;
          const thetaRad = ((Number(sNext?.angleDeg ?? 270)) * Math.PI) / 180;
          const align = edge.axialAlignment || 'center';
          const bMy = Number(edge.myGear.faceWidth) || 36;
          const bPeer = Number(edge.peerGear.faceWidth) || 36;
          const offMy = align === 'left' ? -bMy / 2 : align === 'right' ? bMy / 2 : 0;
          const offPeer = align === 'left' ? -bPeer / 2 : align === 'right' ? bPeer / 2 : 0;
          const axialDelta = ((Number(edge.myGear.z) || 0) + offMy) - ((Number(edge.peerGear.z) || 0) + offPeer);

          if (!pCur.vertical) {
            pNext.x = pCur.x + axialDelta;
            pNext.y = pCur.y + edge.aw * Math.sin(thetaRad);
            pNext.z = pCur.z + edge.aw * Math.cos(thetaRad);
          } else {
            pNext.y = pCur.y - axialDelta;
            pNext.x = pCur.x + edge.aw * Math.cos(thetaRad);
            pNext.z = pCur.z + edge.aw * Math.sin(thetaRad);
          }
          pNext.locked = true;
          queue.push(edge.peerShaftId);
        } else if (edge.type === 'bevel') {
          const uNext = axisVec3D(pNext);
          const zCur = Number(edge.myGear.z) || 0;
          const zNext = Number(edge.peerGear.z) || 0;
          const sideCur = edge.myGear.coneSide < 0 ? -1 : 1;
          const sideNext = edge.peerGear.coneSide < 0 ? -1 : 1;

          // Common pitch-cone apex along locked shaft axis
          const apexX = pCur.x + (zCur + sideCur * edge.myGeom.apexToCenter) * uCur.x;
          const apexY = pCur.y + (zCur + sideCur * edge.myGeom.apexToCenter) * uCur.y;
          const apexZ = pCur.z + (zCur + sideCur * edge.myGeom.apexToCenter) * uCur.z;

          // Position peer shaft so its bevel gear sits at exact apexToCenter from common apex
          const distFromApex = sideNext * edge.peerGeom.apexToCenter + zNext;
          pNext.x = apexX - distFromApex * uNext.x;
          pNext.y = apexY - distFromApex * uNext.y;
          pNext.z = apexZ - distFromApex * uNext.z;
          pNext.locked = true;
          queue.push(edge.peerShaftId);
        }
      }
    }
  }

  // Align planetary stages coaxially on the sun shaft's Y/Z axis
  for (const st of project.planetaryStages || []) {
    const pSun = poses.get(st.sunShaftId);
    const pCar = poses.get(st.carrierShaftId);
    const pRing = poses.get(st.ringShaftId);
    const sSun = shaftsById.get(st.sunShaftId);
    if (!pSun || !sSun) continue;
    if (pCar) {
      pCar.y = pSun.y;
      pCar.z = pSun.z;
    }
    if (pRing) {
      pRing.y = pSun.y;
      pRing.z = pSun.z;
    }
  }

  return poses;
}
