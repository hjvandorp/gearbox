/**
 * gear-geometry3d.js — Watertight 3D Toothed Gear Geometry Builders for Three.js Assembly View.
 *
 * Generates closed, outward-wound indexed BufferGeometry (100% compatible with CAD stencil-buffer
 * Section Views) for:
 *  - External cylindrical gears (spur, helical, double-helical / herringbone) with center bore
 *  - Internal ring gears (spur & helical) with inward-pointing involute teeth
 *  - Bevel gears (straight & spiral) with tapered conical teeth and center bore
 */

import * as THREE from 'three';
import { getPitchDiameter } from '../model/schema.js';

/**
 * Evaluate a clean 8-point involute-approximated tooth profile for one angular pitch.
 * Returns array of { ang, r } pairs in strictly increasing `ang` order around 0.
 */
function buildToothProfile8(z, rPitch, rTip, rRoot, alphaRad, isInternal = false) {
  const pitchStep = (Math.PI * 2) / z;
  const halfPitch = pitchStep * 0.25;

  if (isInternal) {
    // Internal gear: tooth protrudes INWARD from rRoot (outer) to rTip (inner)
    const rLow = rTip + (rPitch - rTip) * 0.45;
    const rHigh = rPitch + (rRoot - rPitch) * 0.55;
    const tanA = Math.tan(alphaRad);
    const dAngTip = ((rPitch - rTip) * tanA) / Math.max(1, rPitch);
    const dAngRoot = ((rRoot - rPitch) * tanA) / Math.max(1, rPitch);

    const hTip = Math.max(pitchStep * 0.06, Math.min(pitchStep * 0.42, halfPitch - dAngTip));
    const hLow = Math.max(hTip, Math.min(pitchStep * 0.44, halfPitch - dAngTip * 0.45));
    const hHigh = Math.max(halfPitch, Math.min(pitchStep * 0.46, halfPitch + dAngRoot * 0.55));
    const hRoot = Math.max(hHigh, Math.min(pitchStep * 0.48, halfPitch + dAngRoot));

    return [
      { ang: -hRoot, r: rRoot },
      { ang: -hHigh, r: rHigh },
      { ang: -halfPitch, r: rPitch },
      { ang: -hLow, r: rLow },
      { ang: -hTip, r: rTip },
      { ang: hTip, r: rTip },
      { ang: hLow, r: rLow },
      { ang: halfPitch, r: rPitch },
      { ang: hHigh, r: rHigh },
      { ang: hRoot, r: rRoot }
    ];
  }

  // External gear: true involute half-thickness at 4 radii
  const rBase = rPitch * Math.cos(alphaRad);
  const invAlpha = Math.tan(alphaRad) - alphaRad;
  const invHalfAng = (r) => {
    if (r <= rBase * 1.0001) return halfPitch + invAlpha;
    const a = Math.acos(Math.max(-1, Math.min(1, rBase / r)));
    return halfPitch + invAlpha - (Math.tan(a) - a);
  };

  const rLow = rRoot + (rPitch - rRoot) * 0.45;
  const hTip = Math.max(pitchStep * 0.04, Math.min(pitchStep * 0.36, invHalfAng(rTip)));
  const hPitch = Math.max(hTip, Math.min(pitchStep * 0.42, halfPitch));
  const hLow = Math.max(hPitch, Math.min(pitchStep * 0.46, invHalfAng(rLow)));
  const hRoot = Math.max(hLow, Math.min(pitchStep * 0.485, hLow + pitchStep * 0.035));

  return [
    { ang: -hRoot, r: rRoot },
    { ang: -hLow, r: rLow },
    { ang: -hPitch, r: rPitch },
    { ang: -hTip, r: rTip },
    { ang: hTip, r: rTip },
    { ang: hPitch, r: rPitch },
    { ang: hLow, r: rLow },
    { ang: hRoot, r: rRoot }
  ];
}

/**
 * Assemble a closed, watertight, outward-wound indexed BufferGeometry from axial slices
 * of outer and (optional) inner rings around the local X-axis.
 *
 * Uses creased vertex rings (separate vertices for side walls vs flat end caps) so tooth
 * flanks shade smoothly while end faces stay razor-sharp.
 *
 * @param {Array<Array<{x:number,y:number,z:number}>>} outerSlices - (nSlices+1) rings of N pts (CCW in YZ)
 * @param {Array<Array<{x:number,y:number,z:number}>>|null} innerSlices - (nSlices+1) rings of N pts, or null if solid
 * @param {number} xLeft - axial X of slice 0 (used for solid center cap)
 * @param {number} xRight - axial X of slice nSlices (used for solid center cap)
 */
function buildLoftedAnnularGeometry(outerSlices, innerSlices, xLeft, xRight) {
  const nRings = outerSlices.length;
  const N = outerSlices[0].length;
  const positions = [];
  const indices = [];

  const pushPt = (p) => {
    const idx = positions.length / 3;
    positions.push(p.x, p.y, p.z);
    return idx;
  };

  // 1. Outer wall (outward normal = +r_hat): quad (a,b,c),(a,c,d)
  const outStart = positions.length / 3;
  for (let s = 0; s < nRings; s += 1) {
    for (let i = 0; i < N; i += 1) pushPt(outerSlices[s][i]);
  }
  for (let s = 0; s < nRings - 1; s += 1) {
    const r0 = outStart + s * N;
    const r1 = outStart + (s + 1) * N;
    for (let i = 0; i < N; i += 1) {
      const j = (i + 1) % N;
      indices.push(r0 + i, r0 + j, r1 + j);
      indices.push(r0 + i, r1 + j, r1 + i);
    }
  }

  // 2. Inner bore wall (if hollow; outward normal points INWARD = -r_hat)
  if (innerSlices) {
    const inStart = positions.length / 3;
    for (let s = 0; s < nRings; s += 1) {
      for (let i = 0; i < N; i += 1) pushPt(innerSlices[s][i]);
    }
    for (let s = 0; s < nRings - 1; s += 1) {
      const r0 = inStart + s * N;
      const r1 = inStart + (s + 1) * N;
      for (let i = 0; i < N; i += 1) {
        const j = (i + 1) % N;
        indices.push(r0 + i, r1 + j, r0 + j);
        indices.push(r0 + i, r1 + i, r1 + j);
      }
    }
  }

  // 3. Left end cap (s = 0, outward normal = -X)
  const leftOutStart = positions.length / 3;
  for (let i = 0; i < N; i += 1) pushPt(outerSlices[0][i]);
  if (innerSlices) {
    const leftInStart = positions.length / 3;
    for (let i = 0; i < N; i += 1) pushPt(innerSlices[0][i]);
    for (let i = 0; i < N; i += 1) {
      const j = (i + 1) % N;
      indices.push(leftInStart + i, leftOutStart + j, leftOutStart + i);
      indices.push(leftInStart + i, leftInStart + j, leftOutStart + j);
    }
  } else {
    const cLeft = pushPt({ x: xLeft, y: 0, z: 0 });
    for (let i = 0; i < N; i += 1) {
      const j = (i + 1) % N;
      indices.push(cLeft, leftOutStart + j, leftOutStart + i);
    }
  }

  // 4. Right end cap (s = nRings - 1, outward normal = +X)
  const last = nRings - 1;
  const rightOutStart = positions.length / 3;
  for (let i = 0; i < N; i += 1) pushPt(outerSlices[last][i]);
  if (innerSlices) {
    const rightInStart = positions.length / 3;
    for (let i = 0; i < N; i += 1) pushPt(innerSlices[last][i]);
    for (let i = 0; i < N; i += 1) {
      const j = (i + 1) % N;
      indices.push(rightInStart + i, rightOutStart + i, rightOutStart + j);
      indices.push(rightInStart + i, rightOutStart + j, rightInStart + j);
    }
  } else {
    const cRight = pushPt({ x: xRight, y: 0, z: 0 });
    for (let i = 0; i < N; i += 1) {
      const j = (i + 1) % N;
      indices.push(cRight, rightOutStart + i, rightOutStart + j);
    }
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geom.setIndex(indices);
  geom.computeVertexNormals();
  return geom;
}

/**
 * Build a watertight 3D External Cylindrical Gear (Spur, Helical, or Double-Helical)
 * aligned with local X-axis, with optional center bore.
 */
export function buildCylindricalGearGeometry(el, boreDia = 0) {
  const z = Math.max(8, Math.min(180, Math.round(Number(el.teeth) || 24)));
  const dp = getPitchDiameter(el);
  const rPitch = dp / 2;
  const m = Math.max(0.5, Number(el.module) || 3);
  const alphaRad = ((Number(el.pressureAngle) || 20) * Math.PI) / 180;
  const rTip = rPitch + m * 1.0;
  const rRoot = Math.max(3, rPitch - m * 1.25);
  const fw = Math.max(6, Number(el.faceWidth) || 36);
  const rBore = Math.max(0, Math.min(rRoot - 1.5, (Number(boreDia) || 0) / 2));

  const betaDeg = el.toothType === 'spur' ? 0 : Math.abs(Number(el.helixAngle) || 0);
  const betaRad = (betaDeg * Math.PI) / 180;
  const isDouble = el.toothType === 'double_helical' && betaDeg > 0.5;
  const handSign = el.hand === 'LH' ? -1 : 1;

  // Adaptive slice count for smooth helical/herringbone twist while keeping triangle count light
  let nSlices = 1;
  if (betaDeg > 0.5) {
    nSlices = z > 80 ? 6 : 8;
    if (isDouble && nSlices % 2 !== 0) nSlices += 1;
  }

  const pitchStep = (Math.PI * 2) / z;
  const toothPts = buildToothProfile8(z, rPitch, rTip, rRoot, alphaRad, false);
  const baseOuter = [];
  for (let k = 0; k < z; k += 1) {
    const baseAng = k * pitchStep;
    for (const tp of toothPts) {
      baseOuter.push({ ang: baseAng + tp.ang, r: tp.r });
    }
  }
  const N = baseOuter.length;

  const outerSlices = [];
  const innerSlices = rBore >= 1.5 ? [] : null;

  for (let s = 0; s <= nSlices; s += 1) {
    const frac = s / nSlices;
    const x = -fw / 2 + frac * fw;
    let twist = 0;
    if (betaDeg > 0.5) {
      if (isDouble) {
        twist = handSign * (((fw / 2) - Math.abs(x)) * Math.tan(betaRad)) / Math.max(4, rPitch);
      } else {
        twist = handSign * (x * Math.tan(betaRad)) / Math.max(4, rPitch);
      }
    }

    const oRing = new Array(N);
    const iRing = innerSlices ? new Array(N) : null;
    for (let i = 0; i < N; i += 1) {
      const a = baseOuter[i].ang + twist;
      const c = Math.cos(a);
      const sn = Math.sin(a);
      oRing[i] = { x, y: baseOuter[i].r * c, z: baseOuter[i].r * sn };
      if (iRing) iRing[i] = { x, y: rBore * c, z: rBore * sn };
    }
    outerSlices.push(oRing);
    if (innerSlices) innerSlices.push(iRing);
  }

  return buildLoftedAnnularGeometry(outerSlices, innerSlices, -fw / 2, fw / 2);
}

/**
 * Build a watertight 3D Internal Ring Gear (Spur or Helical) with inward-pointing teeth
 * aligned with local X-axis.
 */
export function buildInternalRingGearGeometry(el) {
  const z = Math.max(16, Math.min(200, Math.round(Number(el.teeth) || 72)));
  const dp = getPitchDiameter(el);
  const rPitch = dp / 2;
  const m = Math.max(0.5, Number(el.module) || 3);
  const alphaRad = ((Number(el.pressureAngle) || 20) * Math.PI) / 180;
  const rTip = Math.max(10, rPitch - m * 1.0);
  const rRoot = rPitch + m * 1.25;
  // Match outer shell diameter cleanly with outer ring hub drums (e.g. Ø261.8 mm for z=72, m=3)
  const rOuter = Math.max(rRoot + 6, (dp / 2 - m) + Math.max(14, dp * 0.12));
  const fw = Math.max(10, Number(el.faceWidth) || 44);

  const betaDeg = el.toothType === 'spur' ? 0 : Math.abs(Number(el.helixAngle) || 0);
  const betaRad = (betaDeg * Math.PI) / 180;
  const handSign = el.hand === 'LH' ? -1 : 1;
  const nSlices = betaDeg > 0.5 ? (z > 80 ? 6 : 8) : 1;

  const pitchStep = (Math.PI * 2) / z;
  const toothPts = buildToothProfile8(z, rPitch, rTip, rRoot, alphaRad, true);
  const baseInner = [];
  for (let k = 0; k < z; k += 1) {
    const baseAng = k * pitchStep;
    for (const tp of toothPts) {
      baseInner.push({ ang: baseAng + tp.ang, r: tp.r });
    }
  }
  const N = baseInner.length;

  const outerSlices = [];
  const innerSlices = [];
  for (let s = 0; s <= nSlices; s += 1) {
    const frac = s / nSlices;
    const x = -fw / 2 + frac * fw;
    const twist = betaDeg > 0.5 ? (handSign * (x * Math.tan(betaRad)) / Math.max(4, rPitch)) : 0;

    const oRing = new Array(N);
    const iRing = new Array(N);
    for (let i = 0; i < N; i += 1) {
      const a = baseInner[i].ang + twist;
      const c = Math.cos(a);
      const sn = Math.sin(a);
      iRing[i] = { x, y: baseInner[i].r * c, z: baseInner[i].r * sn };
      oRing[i] = { x, y: rOuter * c, z: rOuter * sn };
    }
    outerSlices.push(oRing);
    innerSlices.push(iRing);
  }

  return buildLoftedAnnularGeometry(outerSlices, innerSlices, -fw / 2, fw / 2);
}

/**
 * Build a watertight 3D Bevel Gear (Straight or Spiral) along local X-axis using
 * exact pitch-cone geometry, solid machined backing hub, center bore, and (for wheels)
 * counterbore recess + bolt-circle mounting holes.
 */
export function buildBevelGearGeometry(el, bevelGeom = null, boreDia = 0, blankOpts = null) {
  const z = Math.max(8, Math.min(120, Math.round(Number(el.teeth) || 20)));
  const dp = getPitchDiameter(el);
  const rOuterPitch = bevelGeom ? bevelGeom.rOuter : Math.max(14, dp / 2);
  const rInnerPitch = bevelGeom ? bevelGeom.rInner : rOuterPitch * 0.62;
  const fw = bevelGeom ? bevelGeom.axialLength : Math.max(12, (Number(el.faceWidth) || 36) * 0.72);
  const dir = el.coneSide < 0 ? -1 : 1; // +1: toe at +fw/2, heel at -fw/2; -1: toe at -fw/2, heel at +fw/2
  const isPinion = el.bevelRole === 'pinion';

  const m = Math.max(0.5, Number(el.module) || 3);
  const alphaRad = ((Number(el.pressureAngle) || 20) * Math.PI) / 180;
  const delta = bevelGeom?.delta ?? Math.atan2(Math.max(1, rOuterPitch - rInnerPitch), Math.max(1, fw));
  const cosD = Math.max(0.15, Math.cos(delta));
  const sinD = Math.max(0.15, Math.sin(delta));

  const isSpiral = el.toothType === 'spiral';
  const spiralDeg = isSpiral ? Math.abs(Number(el.spiralAngle) || 35) : 0;
  const spiralRad = (spiralDeg * Math.PI) / 180;
  const handSign = el.hand === 'LH' ? -1 : 1;
  const nSlices = isSpiral ? 6 : 2;

  // Resolve blank dimensions (synced from Bevel Detail Designer blankOpts, or sensible defaults wrt shaft size)
  const bo = blankOpts || {};
  const rawBore = isPinion ? bo.bore1 : bo.bore2;
  const effBoreDia = (Number.isFinite(Number(rawBore)) && Number(rawBore) > 0) ? Number(rawBore) : (Number(boreDia) || 0);
  const toeScale = rInnerPitch / Math.max(1, rOuterPitch);
  const rToeRoot = Math.max(4, rInnerPitch - m * 1.15 * toeScale * cosD);
  const rHeelRoot = Math.max(rToeRoot + 1, rOuterPitch - m * 1.15 * cosD);
  const rBore = Math.max(0, Math.min(rToeRoot - 1.5, effBoreDia / 2));

  const rawBacking = Number(isPinion ? bo.backing1 : bo.backing2);
  const defaultBacking = isPinion
    ? Math.min(12, Math.max(7, m * 2.1))
    : Math.max(14, Math.min(26, m * 3.4));
  const backing = (Number.isFinite(rawBacking) && rawBacking > 1) ? rawBacking : defaultBacking;

  // Axial coordinates along local X (using exact root-circle axial planes so backing & toe faces meet tooth roots flush!):
  //   dir = +1: xBack < xHeelRoot < xToeRoot
  //   dir = -1: xToeRoot < xHeelRoot < xBack
  const xToe = dir * (fw / 2);
  const xHeel = -dir * (fw / 2);
  const xToeRoot = xToe - dir * (m * 1.15 * toeScale) * sinD;
  const xHeelRoot = xHeel - dir * (m * 1.15) * sinD;
  const xBack = xHeelRoot - dir * backing;
  const totalAxial = Math.abs(xToeRoot - xBack);

  // Counterbore & bolt circle: wheel only (pinion uses backing + bore only)
  const cbEnabled = !isPinion && Boolean(bo.cb2 ?? true);
  const rawCBDia = Number(bo.cbDia2);
  const defaultCBR = Math.max(rBore + 1.5, rToeRoot - m * 1.2);
  const rCB = Math.max(
    rBore + 1.5,
    Math.min(rToeRoot - 1.0, (Number.isFinite(rawCBDia) && rawCBDia > 0) ? rawCBDia / 2 : defaultCBR)
  );
  const useCounterbore = cbEnabled && (rCB > rBore + 3.0) && (rToeRoot > rCB + 1.5) && (totalAxial > 4.0);
  const rawFlange = Number(bo.flangeThick2);
  const defaultFlange = Math.max(4, Math.min(totalAxial - 2.0, 0.65 * backing));
  const flangeThick = useCounterbore
    ? ((Number.isFinite(rawFlange) && rawFlange > 1) ? Math.min(totalAxial - 1.0, rawFlange) : defaultFlange)
    : totalAxial;
  const xWeb = useCounterbore ? (xBack + dir * flangeThick) : xToeRoot;

  const boltHoles = [];
  if (!isPinion) {
    const rWebOuter = useCounterbore ? rCB : rToeRoot;
    const rawNumHoles = bo.numHoles2 ?? bo.wheelNumHoles ?? 6;
    const nHoles = Math.max(0, Math.min(24, Math.round(Number(rawNumHoles) || 0)));
    if (nHoles > 0 && rWebOuter > rBore + 4.0) {
      const webW = rWebOuter - rBore;
      const bcdDefault = 2 * (rBore + 0.5 * webW);
      const holeDiaDefault = Math.min(webW * 0.42, m * 2.2);
      const rawBCD = Number(bo.bcd2 ?? bo.wheelBCD);
      const rawHoleDia = Number(bo.holeDia2 ?? bo.wheelHoleDia);
      const bcdR = 0.5 * ((Number.isFinite(rawBCD) && rawBCD > 0) ? rawBCD : bcdDefault);
      const holeR = 0.5 * ((Number.isFinite(rawHoleDia) && rawHoleDia > 0) ? rawHoleDia : holeDiaDefault);
      const maxRByRadial = Math.min(bcdR - rBore - 1.2, rWebOuter - bcdR - 1.2);
      const maxRByPitch = nHoles > 1 ? (bcdR * Math.sin(Math.PI / nHoles) - 1.2) : maxRByRadial;
      const safeHoleR = Math.min(holeR, maxRByRadial, maxRByPitch);
      if (safeHoleR >= 1.0) {
        for (let k = 0; k < nHoles; k += 1) {
          const ang = (k / nHoles) * Math.PI * 2;
          boltHoles.push({ y: bcdR * Math.cos(ang), z: bcdR * Math.sin(ang), r: safeHoleR });
        }
      }
    }
  }

  // 1. Build toothed cone outer rings from s = 0 (xMin = -fw/2) to s = nSlices (xMax = +fw/2)
  const pitchStep = (Math.PI * 2) / z;
  const coneFaceLen = Math.hypot(rOuterPitch - rInnerPitch, fw);
  const rMean = Math.max(4, (rOuterPitch + rInnerPitch) / 2);
  const outerSlices = [];

  for (let s = 0; s <= nSlices; s += 1) {
    const frac = s / nSlices;
    const xPitch = -fw / 2 + frac * fw;
    const tCone = dir > 0 ? (1 - frac) : frac; // 0 = toe, 1 = heel
    const rPitch = rInnerPitch + tCone * (rOuterPitch - rInnerPitch);
    const scale = rPitch / Math.max(1, rOuterPitch);
    const ha = m * 0.95 * scale;
    const hf = m * 1.15 * scale;

    // ISO 23509 spiral hand (looking from toe/apex toward heel): RH curves CW, LH curves CCW.
    // Multiplying by -dir keeps the physical hand consistent for both coneSide = +1 and coneSide = -1.
    const twist = isSpiral
      ? (-dir * handSign * ((tCone - 0.5) * coneFaceLen * Math.tan(spiralRad)) / rMean)
      : 0;

    const toothPts = buildToothProfile8(z, rPitch, rPitch + ha, Math.max(2, rPitch - hf), alphaRad, false);
    const oRing = [];
    for (let k = 0; k < z; k += 1) {
      const baseAng = k * pitchStep + twist;
      for (const tp of toothPts) {
        const h = tp.r - rPitch;
        const r = Math.max(rBore + 1.2, rPitch + h * cosD);
        const x = xPitch + dir * h * sinD;
        const a = baseAng + tp.ang;
        oRing.push({ x, y: r * Math.cos(a), z: r * Math.sin(a), a });
      }
    }
    outerSlices.push(oRing);
  }

  // Assemble watertight indexed BufferGeometry:
  //   A. Toothed conical flank wall (s = 0..nSlices)
  //   B. Toe & heel tooth-to-root closure collars
  //   C. Backing outer cylinder (xHeel <-> xBack at rHeelRoot)
  //   D. Counterbore recess (if wheel) + front & back perforated disks (bore + bolt holes)
  //   E. Inner bore cylinder + bolt-hole inner cylinders
  const positions = [];
  const indices = [];
  const N = outerSlices[0].length;
  const pushPt = (x, y, zVal) => {
    const idx = positions.length / 3;
    positions.push(x, y, zVal);
    return idx;
  };

  // Helper: cylindrical wall along X from xA to xB at center (cy, cz), radius r.
  // Normal points outward (+r) when outward = true, inward (-r) when outward = false.
  const addCylWallX = (cy, cz, r, xA, xB, segs, outward) => {
    const xLo = Math.min(xA, xB);
    const xHi = Math.max(xA, xB);
    if (xHi - xLo < 1e-4 || r < 0.2) return;
    const base = positions.length / 3;
    for (let i = 0; i <= segs; i += 1) {
      const a = (i / segs) * Math.PI * 2;
      const y = cy + r * Math.cos(a);
      const zv = cz + r * Math.sin(a);
      pushPt(xLo, y, zv);
      pushPt(xHi, y, zv);
    }
    for (let i = 0; i < segs; i += 1) {
      const a = base + i * 2;     // (xLo, i)
      const d = a + 1;            // (xHi, i)
      const b = a + 2;            // (xLo, i+1)
      const c = a + 3;            // (xHi, i+1)
      if (outward) {
        indices.push(a, b, c, a, c, d);
      } else {
        indices.push(a, c, b, a, d, c);
      }
    }
  };

  // Helper: flat circular disk in YZ plane at x = xPlane with circular holes (bore + bolt holes).
  // normalSign = +1 -> normal points +X; normalSign = -1 -> normal points -X.
  const addPerforatedDiskX = (rExt, xPlane, holes, normalSign, curveSegs = 48) => {
    const shape = new THREE.Shape();
    shape.absarc(0, 0, rExt, 0, Math.PI * 2, false);
    for (const h of holes) {
      if (!h || h.r <= 0.15) continue;
      const path = new THREE.Path();
      path.absarc(h.y, h.z, h.r, 0, Math.PI * 2, true);
      shape.holes.push(path);
    }
    const sg = new THREE.ShapeGeometry(shape, curveSegs);
    const sp = sg.attributes.position;
    const si = sg.index;
    const base = positions.length / 3;
    // Map Shape 2D (u, v) -> 3D (xPlane, y=u, z=v). ShapeGeometry winding is +u × +v = +y × +z = +X!
    for (let i = 0; i < sp.count; i += 1) {
      pushPt(xPlane, sp.getX(i), sp.getY(i));
    }
    if (si) {
      for (let i = 0; i < si.count; i += 3) {
        const a = base + si.getX(i);
        const b = base + si.getX(i + 1);
        const c = base + si.getX(i + 2);
        if (normalSign > 0) indices.push(a, b, c);
        else indices.push(a, c, b);
      }
    }
    sg.dispose();
  };

  // A. Toothed conical outer wall (outward normal = +r)
  const outStart = positions.length / 3;
  for (let s = 0; s <= nSlices; s += 1) {
    for (let i = 0; i < N; i += 1) {
      const p = outerSlices[s][i];
      pushPt(p.x, p.y, p.z);
    }
  }
  for (let s = 0; s < nSlices; s += 1) {
    const r0 = outStart + s * N;
    const r1 = outStart + (s + 1) * N;
    for (let i = 0; i < N; i += 1) {
      const j = (i + 1) % N;
      indices.push(r0 + i, r0 + j, r1 + j, r0 + i, r1 + j, r1 + i);
    }
  }

  // B. Close tooth ends down to smooth root circles at s = 0 (normal -X) and s = nSlices (normal +X)
  const closeToothEndToCircle = (sliceIdx, xRef, rRef, normalSign) => {
    const oStart = positions.length / 3;
    const ring = outerSlices[sliceIdx];
    for (let i = 0; i < N; i += 1) pushPt(ring[i].x, ring[i].y, ring[i].z);
    const rStart = positions.length / 3;
    for (let i = 0; i < N; i += 1) {
      const a = ring[i].a;
      pushPt(xRef, rRef * Math.cos(a), rRef * Math.sin(a));
    }
    for (let i = 0; i < N; i += 1) {
      const j = (i + 1) % N;
      if (normalSign > 0) {
        indices.push(rStart + i, oStart + i, oStart + j, rStart + i, oStart + j, rStart + j);
      } else {
        indices.push(rStart + i, oStart + j, oStart + i, rStart + i, rStart + j, oStart + j);
      }
    }
  };
  const toeSliceIdx = dir > 0 ? nSlices : 0;
  const heelSliceIdx = dir > 0 ? 0 : nSlices;
  closeToothEndToCircle(toeSliceIdx, xToeRoot, rToeRoot, dir);
  closeToothEndToCircle(heelSliceIdx, xHeelRoot, rHeelRoot, -dir);

  // C. Backing outer cylindrical rim (xHeelRoot <-> xBack at rHeelRoot, outward normal)
  const cylSegs = Math.max(48, Math.min(96, z * 2));
  addCylWallX(0, 0, rHeelRoot, xHeelRoot, xBack, cylSegs, true);

  // D. Front web / counterbore + Back face (with bore + bolt-circle cutouts)
  const webHoles = [];
  if (rBore >= 1.5) webHoles.push({ y: 0, z: 0, r: rBore });
  for (const bh of boltHoles) webHoles.push(bh);

  if (useCounterbore) {
    // Toe annular lip from rCB to rToeRoot (normal toward toe = +dir * X)
    addPerforatedDiskX(rToeRoot, xToeRoot, [{ y: 0, z: 0, r: rCB }], dir, cylSegs);
    // Counterbore inner cylinder wall from xToeRoot to xWeb at rCB (normal inward)
    addCylWallX(0, 0, rCB, xToeRoot, xWeb, cylSegs, false);
    // Recessed web front face at xWeb from rBore to rCB with bolt holes (normal toward toe = +dir * X)
    addPerforatedDiskX(rCB, xWeb, webHoles, dir, cylSegs);
  } else {
    // Flush front face at xToeRoot from rBore to rToeRoot with any bolt holes (normal toward toe = +dir * X)
    addPerforatedDiskX(rToeRoot, xToeRoot, webHoles, dir, cylSegs);
  }

  // Back face at xBack from rBore to rHeelRoot with bore + bolt holes (normal away from toe = -dir * X)
  addPerforatedDiskX(rHeelRoot, xBack, webHoles, -dir, cylSegs);

  // E. Inner bore cylinder + bolt-hole cylinders (xBack <-> xWeb, inward normals)
  if (rBore >= 1.5) {
    addCylWallX(0, 0, rBore, xBack, xWeb, cylSegs, false);
  }
  for (const bh of boltHoles) {
    addCylWallX(bh.y, bh.z, bh.r, xBack, xWeb, 20, false);
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geom.setIndex(indices);
  geom.computeVertexNormals();
  return geom;
}
