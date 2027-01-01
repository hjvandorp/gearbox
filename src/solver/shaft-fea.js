/**
 * shaft-fea.js — 3D Timoshenko Beam FEA Solver with Coupled Nonlinear Bearing Stiffness.
 *
 * Units (Canonical SI):
 *   Length / Deflection : mm
 *   Force               : N
 *   Moment / Torque     : N·mm (converted to N·m for reporting)
 *   Modulus E, G        : MPa (N/mm²)
 *   Slope / Twist       : rad (reported in mrad & arcmin)
 *   Stress              : MPa
 *
 * Nodal DOFs (6 per node):
 *   0: ux  (transverse deflection in X-Z plane, mm)
 *   1: uy  (transverse deflection in Y-Z plane, mm)
 *   2: uz  (axial displacement along shaft Z, mm)
 *   3: rx  (rotation about X-axis, rad; bending in Y-Z plane: rx = -duy/dz)
 *   4: ry  (rotation about Y-axis, rad; bending in X-Z plane: ry = +dux/dz)
 *   5: rz  (torsional twist about Z-axis, rad)
 */

import { getShaftTotalLength, getPitchDiameter, isElementConnectedToShaft, isGearConnectedToShaft } from '../model/schema.js';

/**
 * Dense Gaussian elimination with partial pivoting for small/medium symmetric systems
 * (typically 60–300 DOFs per shaft — solves in < 0.5 ms in JS).
 */
export function solveLinearSystem(A, b) {
  const n = b.length;
  const M = new Float64Array(n * n);
  const rhs = new Float64Array(n);
  M.set(A);
  rhs.set(b);

  for (let k = 0; k < n; k += 1) {
    // Partial pivot
    let maxRow = k;
    let maxVal = Math.abs(M[k * n + k]);
    for (let i = k + 1; i < n; i += 1) {
      const v = Math.abs(M[i * n + k]);
      if (v > maxVal) {
        maxVal = v;
        maxRow = i;
      }
    }

    if (maxVal < 1e-14) {
      // Soft regularization for singular / unconstrained rigid-body mode
      M[k * n + k] = 1e-6;
    } else if (maxRow !== k) {
      for (let j = k; j < n; j += 1) {
        const tmp = M[k * n + j];
        M[k * n + j] = M[maxRow * n + j];
        M[maxRow * n + j] = tmp;
      }
      const tmpR = rhs[k];
      rhs[k] = rhs[maxRow];
      rhs[maxRow] = tmpR;
    }

    const pivot = M[k * n + k];
    for (let i = k + 1; i < n; i += 1) {
      const factor = M[i * n + k] / pivot;
      if (Math.abs(factor) < 1e-18) continue;
      for (let j = k + 1; j < n; j += 1) {
        M[i * n + j] -= factor * M[k * n + j];
      }
      rhs[i] -= factor * rhs[k];
    }
  }

  const x = new Float64Array(n);
  for (let i = n - 1; i >= 0; i -= 1) {
    let sum = rhs[i];
    for (let j = i + 1; j < n; j += 1) {
      sum -= M[i * n + j] * x[j];
    }
    x[i] = sum / M[i * n + i];
  }
  return x;
}

/**
 * Timoshenko circular hollow/solid section properties (mm, MPa).
 */
function sectionProps(od, idBore, E = 206000, G = 79200) {
  const D = Math.max(4, Number(od) || 40);
  const d = Math.max(0, Math.min(D - 2, Number(idBore) || 0));
  const A = (Math.PI / 4) * (D * D - d * d);
  const I = (Math.PI / 64) * (Math.pow(D, 4) - Math.pow(d, 4));
  const J = 2 * I;
  const nu = Math.max(0.05, Math.min(0.49, E / (2 * G) - 1));
  const m = d / D;
  const m2 = m * m;
  // Cowper (1966) exact Timoshenko shear coefficient for hollow circular cross-section
  const kappa = (6 * (1 + nu) * Math.pow(1 + m2, 2)) /
    ((7 + 6 * nu) * Math.pow(1 + m2, 2) + (20 + 12 * nu) * m2);
  return { D, d, A, I, J, E, G, kappa };
}

/**
 * 12x12 local 3D Timoshenko beam element stiffness matrix (DOFs: ux,uy,uz,rx,ry,rz at nodes 1 & 2).
 */
function timoshenkoBeamKe(L, props) {
  const { A, I, J, E, G, kappa } = props;
  const Ke = new Float64Array(144);
  const set = (r, c, v) => {
    Ke[r * 12 + c] = v;
    Ke[c * 12 + r] = v;
  };

  // Axial (DOF 2, 8)
  const kAx = (E * A) / L;
  set(2, 2, kAx); set(2, 8, -kAx); set(8, 8, kAx);

  // Torsion (DOF 5, 11)
  const kTor = (G * J) / L;
  set(5, 5, kTor); set(5, 11, -kTor); set(11, 11, kTor);

  // Bending with Timoshenko shear deformation
  const phi = (12 * E * I) / (kappa * G * A * L * L);
  const denom = (1 + phi) * L * L * L;
  const c1 = (12 * E * I) / denom;
  const c2 = (6 * E * I * L) / denom;
  const c3 = ((4 + phi) * E * I * L * L) / denom;
  const c4 = ((2 - phi) * E * I * L * L) / denom;

  // Plane X-Z bending: ux (0, 6) and ry (4, 10) where ry = +dux/dz
  set(0, 0, c1); set(0, 4, c2); set(0, 6, -c1); set(0, 10, c2);
  set(4, 4, c3); set(4, 6, -c2); set(4, 10, c4);
  set(6, 6, c1); set(6, 10, -c2);
  set(10, 10, c3);

  // Plane Y-Z bending: uy (1, 7) and rx (3, 9) where rx = -duy/dz
  set(1, 1, c1); set(1, 3, -c2); set(1, 7, -c1); set(1, 9, -c2);
  set(3, 3, c3); set(3, 7, c2); set(3, 9, c4);
  set(7, 7, c1); set(7, 9, c2);
  set(9, 9, c3);

  return Ke;
}

/**
 * Nonlinear secant bearing stiffness (N/mm and N·mm/rad) from ISO/TS 16281 Hertzian contact law.
 * Uses synced Bearing Calculator stiffness (cP / cL) when available, or estimates from bore/OD/type.
 */
function estimateBearingSecantStiffness(brg, dispR, dispA) {
  const isRoller = ['tapered_roller', 'cylindrical_roller', 'spherical_roller'].includes(brg.bearingType);
  const isSelfAlign = brg.bearingType === 'spherical_roller';
  const isFloating = brg.arrangement === 'floating';
  const bore = Math.max(10, Number(brg.bore) || 40);
  const width = Math.max(8, Number(brg.width) || 22);

  // Hertzian contact exponent: ball p=1.5, roller p=10/9
  const exp = isRoller ? (10 / 9) : 1.5;

  // Base stiffness coefficient K_base (N / mm^exp)
  let kBase;
  if (brg.ratings?.cL && isRoller) {
    kBase = brg.ratings.cL * 2.5;
  } else if (brg.ratings?.cP && !isRoller) {
    kBase = brg.ratings.cP * 2.2;
  } else {
    // Practical industrial rolling bearing radial stiffness correlation (~1e5 to 8e5 N/mm at nominal load)
    kBase = isRoller
      ? 1.6e5 * Math.pow(bore / 40, 0.75) * Math.pow(width / 22, 0.8)
      : 1.8e6 * Math.pow(bore / 40, 0.65);
  }

  // Secant stiffness k_r = K_base * delta^(exp - 1), floored at small preload stiffness
  const dEff = Math.max(0.004, Math.abs(dispR));
  const kr = Math.max(2e4, Math.min(2e7, kBase * Math.pow(dEff, exp - 1)));

  // Axial stiffness
  let ka = 0;
  if (!isFloating) {
    const kaFactor = (brg.bearingType === 'tapered_roller' || brg.bearingType === 'angular_contact')
      ? 0.45
      : brg.bearingType === 'cylindrical_roller'
        ? 0.05
        : 0.22;
    const dAx = Math.max(0.004, Math.abs(dispA));
    ka = Math.max(5e3, Math.min(1e7, kBase * kaFactor * Math.pow(dAx, exp - 1)));
  }

  // Tilting moment stiffness (zero for self-aligning spherical roller bearings)
  const kTheta = isSelfAlign ? 0 : kr * Math.pow(width * 0.28, 2) * 0.15;

  return { kr, ka, kTheta };
}

/**
 * Solve 3D Timoshenko beam FEA for a single shaft with coupled nonlinear bearings.
 */
export function solveShaftFEA(shaft, project, kinematics, { maxElemLen = 18 } = {}) {
  const totalLen = getShaftTotalLength(shaft);
  const E = Number(shaft.material?.E) || 206000;
  const G = Number(shaft.material?.G) || 79200;

  const mounted = (project.elements || []).filter((e) => e.shaftId === shaft.id);
  const bearings = mounted.filter((e) => e.type === 'bearing');

  // 1. Collect mandatory axial node coordinates (0, totalLen, segment boundaries, element stations)
  const rawZ = new Set([0, totalLen]);
  let segAcc = 0;
  for (const seg of shaft.segments || []) {
    segAcc += Number(seg.length) || 0;
    rawZ.add(Math.min(totalLen, segAcc));
  }
  for (const el of mounted) {
    const zClamped = Math.max(0, Math.min(totalLen, Number(el.z) || 0));
    rawZ.add(zClamped);
  }

  const keyZ = Array.from(rawZ).sort((a, b) => a - b);

  // Subdivide spans longer than maxElemLen for smooth diagrams
  const nodesZ = [keyZ[0]];
  for (let i = 0; i < keyZ.length - 1; i += 1) {
    const z0 = keyZ[i];
    const z1 = keyZ[i + 1];
    const span = z1 - z0;
    if (span < 1e-4) continue;
    const nSub = Math.max(1, Math.ceil(span / maxElemLen));
    for (let s = 1; s <= nSub; s += 1) {
      nodesZ.push(z0 + (span * s) / nSub);
    }
  }

  const nNodes = nodesZ.length;
  const nDof = nNodes * 6;

  function findNodeIndex(zTarget) {
    let bestIdx = 0;
    let bestDiff = Infinity;
    for (let i = 0; i < nNodes; i += 1) {
      const diff = Math.abs(nodesZ[i] - zTarget);
      if (diff < bestDiff) {
        bestDiff = diff;
        bestIdx = i;
      }
    }
    return bestIdx;
  }

  function getSegAtMid(zMid) {
    let acc = 0;
    for (const seg of shaft.segments || []) {
      acc += Number(seg.length) || 0;
      if (zMid <= acc + 1e-4) return seg;
    }
    return (shaft.segments || [])[shaft.segments.length - 1] || { od: 40, idBore: 0 };
  }

  // 2. Assemble baseline beam stiffness matrix K_beam
  const Kbeam = new Float64Array(nDof * nDof);
  const elemProps = [];

  for (let e = 0; e < nNodes - 1; e += 1) {
    const L = nodesZ[e + 1] - nodesZ[e];
    const seg = getSegAtMid((nodesZ[e] + nodesZ[e + 1]) / 2);
    const props = sectionProps(seg.od, seg.idBore, E, G);
    elemProps.push({ L, props, seg });

    const Ke = timoshenkoBeamKe(L, props);
    const base = e * 6;
    for (let r = 0; r < 12; r += 1) {
      for (let c = 0; c < 12; c += 1) {
        Kbeam[(base + r) * nDof + (base + c)] += Ke[r * 12 + c];
      }
    }
  }

  // 3. Assemble 3D external nodal load vector F from meshes & planetary stages
  const F = new Float64Array(nDof);
  const elementsById = new Map((project.elements || []).map((e) => [e.id, e]));
  const shaftsById = new Map((project.shafts || []).map((s) => [s.id, s]));
  const gearLoads = [];

  for (const mr of kinematics.meshes || []) {
    const g1 = elementsById.get(mr.driverId);
    const g2 = elementsById.get(mr.drivenId);
    let myGear = null;
    let sign = 1;
    if (g1?.shaftId === shaft.id) {
      myGear = g1;
      sign = 1;
    } else if (g2?.shaftId === shaft.id) {
      myGear = g2;
      sign = -1;
    }
    if (!myGear) continue;

    // 3D transverse azimuth angle θ from driver shaft center to driven shaft center
    // (0° = +X, 90° = +Y Top, 180° = -X, 270° = -Y Bottom)
    const drivenShaft = shaftsById.get(g2?.shaftId);
    const thetaRad = ((Number(drivenShaft?.angleDeg ?? 270)) * Math.PI) / 180;
    const cosT = Math.cos(thetaRad);
    const sinT = Math.sin(thetaRad);

    const ni = findNodeIndex(Math.max(0, Math.min(totalLen, myGear.z)));
    const dp = getPitchDiameter(myGear);

    // Driver (sign=+1): separating Fr pushes along -u_r; tangential Ft along +u_t = (-sinT, cosT)
    // Driven (sign=-1): exact equal & opposite Newton's 3rd-law reaction
    const Fx = sign * (-mr.Fr * cosT - mr.Ft * sinT);
    const Fy = sign * (-mr.Fr * sinT + mr.Ft * cosT);
    const Fz = sign * mr.Fa;
    // Overturning moment M = r_c × F_z where r_c = sign * (dp/2) * (cosT, sinT, 0)
    const Mx = (dp / 2) * (sign * sinT) * Fz;
    const My = -(dp / 2) * (sign * cosT) * Fz;
    // Free-spinning idler gears transmit 0 torsion into their supporting pin/shaft
    const Tz = isGearConnectedToShaft(myGear, project) ? (sign * mr.Ft * (dp / 2)) : 0; // Torque (N·mm)

    F[ni * 6 + 0] += Fx;
    F[ni * 6 + 1] += Fy;
    F[ni * 6 + 2] += Fz;
    F[ni * 6 + 3] += Mx;
    F[ni * 6 + 4] += My;
    F[ni * 6 + 5] += Tz;

    gearLoads.push({ elementId: myGear.id, meshId: mr.meshId, nodeIdx: ni, z: nodesZ[ni], Fx, Fy, Fz, Mx, My, Tz, faceWidth: myGear.faceWidth || 36 });
  }

  // Planetary pin loads (each planet pin carries 2*Ft tangential radial load!)
  for (const pr of kinematics.planetary || []) {
    const stage = (project.planetaryStages || []).find((p) => p.id === pr.stageId);
    if (stage?.planetPinShaftId === shaft.id) {
      const planetEl = elementsById.get(stage.planetElementId);
      const zPos = planetEl ? Math.max(0, Math.min(totalLen, planetEl.z)) : totalLen / 2;
      const ni = findNodeIndex(zPos);
      F[ni * 6 + 0] += pr.Fpin;
      F[ni * 6 + 2] += pr.Fa;
      gearLoads.push({ elementId: stage.planetElementId, stageId: stage.id, nodeIdx: ni, z: nodesZ[ni], Fx: pr.Fpin, Fy: 0, Fz: pr.Fa, Mx: 0, Tz: 0, faceWidth: planetEl?.faceWidth || 40 });
    }
  }

  // Belt Pulley & Chain Sprocket Overhung Radial Loads (on power_input & power_output)
  // With tensioner pretension F0 per strand: F_slack = F0, F_tight = F0 + Fe => F_hub = 2*F0 + Fe (non-zero even at T=0!)
  const sr = kinematics.shaftsById?.get(shaft.id);
  for (const el of mounted) {
    if ((el.type !== 'power_input' && el.type !== 'power_output') || !el.driveType || el.driveType === 'direct') continue;
    const Dp = Math.max(10, Number(el.pitchDiameter) || 160);
    const F0 = Math.max(0, Number(el.pretensionN) || 0);
    const pullRad = ((Number(el.pullAngleDeg) || 0) * Math.PI) / 180;

    let torqueNm = 0;
    if (isElementConnectedToShaft(el, project)) {
      if (el.type === 'power_input') {
        const rpm = Math.abs(Number(el.speedRPM) || 0);
        const pKW = Math.abs(Number(el.powerKW) || 0);
        torqueNm = rpm > 1e-6 ? (pKW * 30000) / (Math.PI * rpm) : 0;
      } else {
        const outRes = (kinematics.outputs || []).find((o) => o.elementId === el.id);
        torqueNm = outRes ? Math.abs(outRes.torqueNm) : Math.abs(sr?.torqueNm || 0);
      }
    }

    const Fe = (2000 * torqueNm) / Dp;
    const Fhub = 2 * F0 + Fe;
    const ni = findNodeIndex(Math.max(0, Math.min(totalLen, Number(el.z) || 0)));
    F[ni * 6 + 0] += Fhub * Math.cos(pullRad);
    F[ni * 6 + 1] += Fhub * Math.sin(pullRad);
  }

  // Balance torsional reaction at power input / output / ground nodes so torsional twist is well-posed
  const torqueAnchorEls = mounted.filter((e) => ['power_input', 'power_output', 'ground_mount'].includes(e.type));
  const torqueAnchorNode = torqueAnchorEls.length > 0
    ? findNodeIndex(Math.max(0, Math.min(totalLen, torqueAnchorEls[0].z)))
    : 0;

  // 4. Coupled Nonlinear Bearing Stiffness Iteration (Newton/Secant fixed-point with under-relaxation)
  const brgNodes = bearings.map((b) => ({
    brg: b,
    nodeIdx: findNodeIndex(Math.max(0, Math.min(totalLen, b.z))),
    dispR: 0.015,
    dispA: 0.01,
    stiff: estimateBearingSecantStiffness(b, 0.015, 0.01)
  }));

  const hasAxialSupport = brgNodes.some((bn) => bn.brg.arrangement !== 'floating');
  let u = new Float64Array(nDof);
  let iterations = 0;
  let converged = false;

  for (let iter = 0; iter < 15; iter += 1) {
    iterations = iter + 1;
    const K = new Float64Array(Kbeam);

    // Add nonlinear bearing spring stiffnesses to global K
    if (brgNodes.length > 0) {
      for (const bn of brgNodes) {
        const b = bn.nodeIdx * 6;
        K[(b + 0) * nDof + (b + 0)] += bn.stiff.kr;
        K[(b + 1) * nDof + (b + 1)] += bn.stiff.kr;
        K[(b + 2) * nDof + (b + 2)] += bn.stiff.ka;
        K[(b + 3) * nDof + (b + 3)] += bn.stiff.kTheta;
        K[(b + 4) * nDof + (b + 4)] += bn.stiff.kTheta;
      }
      // Prevent axial rigid-body singularity if all bearings are floating
      if (!hasAxialSupport) {
        const b0 = brgNodes[0].nodeIdx * 6;
        K[(b0 + 2) * nDof + (b0 + 2)] += 1e3;
      }
      // If only 1 bearing supports a shaft (e.g., planet pin or sun shaft), add soft rotational restraint at ends
      if (brgNodes.length === 1) {
        const b0 = brgNodes[0].nodeIdx * 6;
        K[(b0 + 3) * nDof + (b0 + 3)] += 1e7;
        K[(b0 + 4) * nDof + (b0 + 4)] += 1e7;
      }
    } else {
      // Fallback pin-pin boundary support at shaft ends if user hasn't placed bearings yet
      const endA = 0;
      const endB = (nNodes - 1) * 6;
      K[(endA + 0) * nDof + (endA + 0)] += 1e7;
      K[(endA + 1) * nDof + (endA + 1)] += 1e7;
      K[(endA + 2) * nDof + (endA + 2)] += 1e7;
      K[(endB + 0) * nDof + (endB + 0)] += 1e7;
      K[(endB + 1) * nDof + (endB + 1)] += 1e7;
    }

    // Ground torsional reference DOF at torqueAnchorNode
    const tBase = torqueAnchorNode * 6 + 5;
    K[tBase * nDof + tBase] += 1e12;

    u = solveLinearSystem(K, F);

    if (brgNodes.length === 0) {
      converged = true;
      break;
    }

    let maxRelChange = 0;
    for (const bn of brgNodes) {
      const b = bn.nodeIdx * 6;
      const newDispR = Math.hypot(u[b + 0], u[b + 1]);
      const newDispA = Math.abs(u[b + 2]);
      const nextStiff = estimateBearingSecantStiffness(bn.brg, newDispR, newDispA);
      const rel = Math.abs(nextStiff.kr - bn.stiff.kr) / Math.max(1, bn.stiff.kr);
      maxRelChange = Math.max(maxRelChange, rel);

      // Under-relaxation for smooth convergence
      bn.dispR = newDispR;
      bn.dispA = newDispA;
      bn.stiff = {
        kr: 0.5 * bn.stiff.kr + 0.5 * nextStiff.kr,
        ka: 0.5 * bn.stiff.ka + 0.5 * nextStiff.ka,
        kTheta: 0.5 * bn.stiff.kTheta + 0.5 * nextStiff.kTheta
      };
    }

    if (maxRelChange < 1e-3) {
      converged = true;
      break;
    }
  }

  // 5. Extract Bearing Reactions & Misalignment
  const bearingResults = brgNodes.map((bn) => {
    const b = bn.nodeIdx * 6;
    const ux = u[b + 0];
    const uy = u[b + 1];
    const uz = u[b + 2];
    const rx = u[b + 3];
    const ry = u[b + 4];
    const Rx = -bn.stiff.kr * ux;
    const Ry = -bn.stiff.kr * uy;
    const Rr = Math.hypot(Rx, Ry);
    const Ra = Math.abs(-bn.stiff.ka * uz);
    const dispUm = Math.hypot(ux, uy) * 1000;
    const tiltRad = Math.hypot(rx, ry);
    const tiltMrad = tiltRad * 1000;
    const tiltArcmin = (tiltRad * 180 * 60) / Math.PI;

    return {
      elementId: bn.brg.id,
      name: bn.brg.name,
      shaftId: shaft.id,
      shaftName: shaft.name,
      z: nodesZ[bn.nodeIdx],
      Rx,
      Ry,
      Rr,
      Ra,
      dispUm,
      tiltMrad,
      tiltArcmin,
      krNmm: bn.stiff.kr
    };
  });

  // 6. Compute Element Internal Shear, Bending Moment, Torque & von Mises Stress Diagrams
  const stationData = [];
  let maxDeflectionUm = 0;
  let maxMomentNm = 0;
  let maxShearN = 0;
  let maxStressMPa = 0;
  let maxSlopeMrad = 0;

  for (let i = 0; i < nNodes; i += 1) {
    const base = i * 6;
    const ux = u[base + 0];
    const uy = u[base + 1];
    const rx = u[base + 3];
    const ry = u[base + 4];
    const deflUm = Math.hypot(ux, uy) * 1000;
    const slopeMrad = Math.hypot(rx, ry) * 1000;

    // Element internal forces from left/right adjacent element
    const eIdx = Math.min(i, nNodes - 2);
    const ep = elemProps[eIdx];
    const Ke = timoshenkoBeamKe(ep.L, ep.props);
    const uElem = new Float64Array(12);
    for (let k = 0; k < 12; k += 1) uElem[k] = u[eIdx * 6 + k];

    const fElem = new Float64Array(12);
    for (let r = 0; r < 12; r += 1) {
      let s = 0;
      for (let c = 0; c < 12; c += 1) s += Ke[r * 12 + c] * uElem[c];
      fElem[r] = s;
    }

    const useRightEnd = i === nNodes - 1;
    const Vx = useRightEnd ? fElem[6] : -fElem[0];
    const Vy = useRightEnd ? fElem[7] : -fElem[1];
    const Mx = useRightEnd ? fElem[9] : -fElem[3];
    const My = useRightEnd ? fElem[10] : -fElem[4];
    const Tz = useRightEnd ? fElem[11] : -fElem[5];

    const V = Math.hypot(Vx, Vy);
    const M_Nmm = Math.hypot(Mx, My);
    const M_Nm = M_Nmm / 1000;
    const T_Nm = Math.abs(Tz) / 1000;

    const rOuter = ep.props.D / 2;
    const sigmaB = (M_Nmm * rOuter) / ep.props.I;
    const tauT = (Math.abs(Tz) * rOuter) / ep.props.J;
    const sigmaVM = Math.sqrt(sigmaB * sigmaB + 3 * tauT * tauT);

    maxDeflectionUm = Math.max(maxDeflectionUm, deflUm);
    maxMomentNm = Math.max(maxMomentNm, M_Nm);
    maxShearN = Math.max(maxShearN, V);
    maxStressMPa = Math.max(maxStressMPa, sigmaVM);
    maxSlopeMrad = Math.max(maxSlopeMrad, slopeMrad);

    stationData.push({
      z: nodesZ[i],
      ux,
      uy,
      deflUm,
      slopeMrad,
      V,
      M_Nm,
      T_Nm,
      sigmaVM
    });
  }

  // 7. Extract gear mesh misalignment slopes at each gear station on this shaft
  const gearSlopes = gearLoads.map((gl) => {
    const b = gl.nodeIdx * 6;
    const slopeRad = Math.hypot(u[b + 3], u[b + 4]);
    const fmaUm = gl.faceWidth * Math.tan(slopeRad) * 1000; // flank misalignment across facewidth (µm)
    return {
      elementId: gl.elementId,
      meshId: gl.meshId || null,
      stageId: gl.stageId || null,
      slopeMrad: slopeRad * 1000,
      fmaUm
    };
  });

  return {
    shaftId: shaft.id,
    name: shaft.name,
    totalLen,
    converged,
    iterations,
    maxDeflectionUm,
    maxMomentNm,
    maxShearN,
    maxStressMPa,
    maxSlopeMrad,
    stations: stationData,
    bearings: bearingResults,
    gearSlopes
  };
}

/**
 * Solve 3D Timoshenko FEA for all shafts in the gearbox.
 */
export function solveAllShaftsFEA(project, kinematics) {
  const shafts = [];
  const shaftsById = new Map();
  const bearingsById = new Map();
  const meshMisalignmentById = new Map();

  for (const s of project.shafts || []) {
    const res = solveShaftFEA(s, project, kinematics);
    shafts.push(res);
    shaftsById.set(s.id, res);
    for (const br of res.bearings) {
      bearingsById.set(br.elementId, br);
    }
    for (const gs of res.gearSlopes) {
      if (gs.meshId) {
        const prev = meshMisalignmentById.get(gs.meshId) || { slopeMrad: 0, fmaUm: 0 };
        meshMisalignmentById.set(gs.meshId, {
          slopeMrad: prev.slopeMrad + gs.slopeMrad,
          fmaUm: prev.fmaUm + gs.fmaUm
        });
      }
    }
  }

  return {
    shafts,
    shaftsById,
    bearings: Array.from(bearingsById.values()),
    bearingsById,
    meshMisalignmentById
  };
}
