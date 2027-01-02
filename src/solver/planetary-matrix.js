/**
 * planetary-matrix.js — Generalized Simultaneous Linear-System Kinematics & Torque Solver.
 *
 * Solves arbitrary planetary & compound gearbox topologies:
 *  - 2-DOF Power-Split Hybrids (e-CVT)
 *  - Hydraulic Infinitely Variable Transmissions (IVT, geared neutral & power recirculation)
 *  - Multi-stage Common-Ring Wheel / Track Drives (2, 3, or more coupled planetary stages)
 *  - Brake-clutched automatic transmissions & compound gear trains
 */

import {
  getPitchDiameter,
  isElementConnectedToShaft,
  isShaftGrounded,
  annotateGearMeshStats
} from '../model/schema.js';

const DEG2RAD = Math.PI / 180;
const EPS = 1e-8;

/**
 * Solve an m x n linear system A * x = b via Reduced Row Echelon Form (RREF) with partial pivoting.
 * Works for square, over-determined, and under-determined systems:
 *  - Detects inconsistent (conflicting) equations
 *  - Identifies uniquely determined variables even when other disconnected components have free DOFs
 */
export function solveLinearRREF(rows, rhs, numVars) {
  const m = rows.length;
  const n = numVars;
  const M = rows.map((r, i) => {
    const copy = new Float64Array(n + 1);
    for (let j = 0; j < n; j += 1) copy[j] = r[j] || 0;
    copy[n] = rhs[i] || 0;
    return copy;
  });

  const pivotColForRow = new Int32Array(m).fill(-1);
  const pivotRowForCol = new Int32Array(n).fill(-1);
  let leadRow = 0;

  for (let col = 0; col < n && leadRow < m; col += 1) {
    let bestRow = leadRow;
    let bestVal = Math.abs(M[leadRow][col]);
    for (let r = leadRow + 1; r < m; r += 1) {
      const v = Math.abs(M[r][col]);
      if (v > bestVal) {
        bestVal = v;
        bestRow = r;
      }
    }
    if (bestVal < EPS) continue;

    if (bestRow !== leadRow) {
      const tmp = M[leadRow];
      M[leadRow] = M[bestRow];
      M[bestRow] = tmp;
    }

    const piv = M[leadRow][col];
    for (let j = col; j <= n; j += 1) M[leadRow][j] /= piv;

    for (let r = 0; r < m; r += 1) {
      if (r === leadRow) continue;
      const factor = M[r][col];
      if (Math.abs(factor) < 1e-12) continue;
      for (let j = col; j <= n; j += 1) {
        M[r][j] -= factor * M[leadRow][j];
      }
    }

    pivotColForRow[leadRow] = col;
    pivotRowForCol[col] = leadRow;
    leadRow += 1;
  }

  let inconsistent = false;
  for (let r = leadRow; r < m; r += 1) {
    if (Math.abs(M[r][n]) > 1e-4) {
      inconsistent = true;
      break;
    }
  }

  const values = new Float64Array(n);
  const determined = new Array(n).fill(false);

  for (let col = 0; col < n; col += 1) {
    const r = pivotRowForCol[col];
    if (r === -1) continue;
    let dependsOnFree = false;
    for (let j = 0; j < n; j += 1) {
      if (j !== col && Math.abs(M[r][j]) > 1e-6) {
        dependsOnFree = true;
        break;
      }
    }
    if (!dependsOnFree) {
      values[col] = Math.abs(M[r][n]) < 1e-10 ? 0 : M[r][n];
      determined[col] = true;
    }
  }

  return {
    values,
    determined,
    rank: leadRow,
    dof: Math.max(0, n - leadRow),
    inconsistent
  };
}

function getSignedInputRPM(inp) {
  const raw = Number(inp.speedRPM) || 0;
  if (inp.controlMode === 'speed_variator') {
    if (raw < 0) return raw;
    return raw * (inp.direction < 0 ? -1 : 1);
  }
  return Math.abs(raw) * (inp.direction < 0 ? -1 : 1);
}

/**
 * Generalized simultaneous kinematics & torque solver.
 * Returns the exact same result structure as solveKinematics() in kinematics.js.
 */
export function solveSimultaneousKinematics(project) {
  const elementsById = new Map((project.elements || []).map((e) => [e.id, e]));
  const warnings = [];

  const shaftResults = new Map();
  for (const s of project.shafts || []) {
    shaftResults.set(s.id, {
      shaftId: s.id,
      name: s.name,
      role: s.role || 'fixed_axis',
      speedRPM: null,
      omegaRadS: null,
      torqueNm: 0,
      powerKW: 0,
      inputPowerKW: 0,
      consumedPowerKW: 0,
      solved: false,
      notes: []
    });
  }

  // Build speed-node index (all non-planet_pin physical shafts + any free-gear idler nodes)
  const planetPinShaftIds = new Set(
    (project.planetaryStages || []).map((st) => st.planetPinShaftId).filter(Boolean)
  );
  const nodeIds = [];
  const nodeIdx = new Map();
  const addNode = (id) => {
    if (!nodeIdx.has(id)) {
      nodeIdx.set(id, nodeIds.length);
      nodeIds.push(id);
    }
    return nodeIdx.get(id);
  };

  for (const s of project.shafts || []) {
    if (planetPinShaftIds.has(s.id) || s.role === 'planet_pin') continue;
    addNode(s.id);
  }

  const gearNodeId = (gear) => {
    if (!gear) return null;
    if (isElementConnectedToShaft(gear, project)) return gear.shaftId;
    const nid = `idler:${gear.id}`;
    addNode(nid);
    return nid;
  };

  // Pre-register any free-spinning gear idler nodes BEFORE freezing nVars
  for (const m of project.meshes || []) {
    gearNodeId(elementsById.get(m.gear1Id));
    gearNodeId(elementsById.get(m.gear2Id));
  }

  const allInputs = (project.elements || []).filter((e) => e.type === 'power_input');
  const inputs = allInputs.filter((e) => isElementConnectedToShaft(e, project));
  const outputs = (project.elements || []).filter((e) => e.type === 'power_output' && isElementConnectedToShaft(e, project));

  if (allInputs.length === 0) {
    warnings.push('No Power Input element found. Drag a Motor Input onto a shaft to solve kinematics.');
  } else if (inputs.length === 0) {
    warnings.push('All Power Input elements are currently disconnected (clutch in Neutral).');
  }

  // =========================================================================
  // STAGE A — GLOBAL SPEED SYSTEM: A_w * n = b_w (RPM)
  // =========================================================================
  const nVars = nodeIds.length;
  const spdRows = [];
  const spdRhs = [];
  const pushSpdEq = (entries, rhsVal) => {
    const row = new Float64Array(nVars);
    for (const [idx, coeff] of entries) {
      if (idx !== undefined && idx >= 0) row[idx] += coeff;
    }
    spdRows.push(row);
    spdRhs.push(rhsVal);
  };

  // A1. Grounded / braked shafts -> n = 0
  const groundedShaftIds = new Set();
  for (const s of project.shafts || []) {
    if (!nodeIdx.has(s.id)) continue;
    if (isShaftGrounded(s.id, project)) {
      groundedShaftIds.add(s.id);
      pushSpdEq([[nodeIdx.get(s.id), 1]], 0);
      const sr = shaftResults.get(s.id);
      if (sr && !sr.notes.includes('Fixed/Grounded')) sr.notes.push('Fixed/Grounded');
    }
  }

  // A2. Prescribed speeds from connected power inputs (skip power_assist, which follows kinematic shaft speed)
  const prescribedByShaft = new Map();
  for (const inp of inputs) {
    if (!nodeIdx.has(inp.shaftId)) continue;
    if (inp.controlMode === 'power_assist') continue;
    const rpm = getSignedInputRPM(inp);
    if (prescribedByShaft.has(inp.shaftId)) {
      const prev = prescribedByShaft.get(inp.shaftId);
      if (Math.abs(prev.rpm - rpm) > 0.5) {
        warnings.push(`Speed conflict on "${shaftResults.get(inp.shaftId)?.name}": "${prev.name}" (${prev.rpm.toFixed(1)} rpm) vs "${inp.name}" (${rpm.toFixed(1)} rpm).`);
      }
    } else {
      prescribedByShaft.set(inp.shaftId, { rpm, name: inp.name });
      pushSpdEq([[nodeIdx.get(inp.shaftId), 1]], rpm);
    }
  }

  // A3. Fixed-axis & bevel gear meshes
  const validMeshes = [];
  for (const mesh of project.meshes || []) {
    const g1 = elementsById.get(mesh.gear1Id);
    const g2 = elementsById.get(mesh.gear2Id);
    if (!g1 || !g2) continue;
    const id1 = gearNodeId(g1);
    const id2 = gearNodeId(g2);
    if (!nodeIdx.has(id1) || !nodeIdx.has(id2)) continue;
    const z1 = Math.max(1, Math.abs(Number(g1.teeth) || 20));
    const z2 = Math.max(1, Math.abs(Number(g2.teeth) || 20));
    const isInternal = g1.gearRole === 'internal' || g2.gearRole === 'internal';
    const signFlip = mesh.meshType === 'cylindrical' && !isInternal ? -1 : 1;
    pushSpdEq([[nodeIdx.get(id1), z1], [nodeIdx.get(id2), -signFlip * z2]], 0);
    validMeshes.push({ mesh, g1, g2, id1, id2, z1, z2, signFlip });
  }

  // A4. Coaxial shaft-to-shaft couplings
  const validCouplings = [];
  for (const el of project.elements || []) {
    if (el.type !== 'coupling' || el.couplingType === 'clutch' || !el.linkedShaftId) continue;
    if (!nodeIdx.has(el.shaftId) || !nodeIdx.has(el.linkedShaftId)) continue;
    pushSpdEq([[nodeIdx.get(el.shaftId), 1], [nodeIdx.get(el.linkedShaftId), -1]], 0);
    validCouplings.push(el);
  }

  // A5. Planetary stages (general Willis equation: n_S + R * n_R - (1 + R) * n_C = 0)
  const validStages = [];
  for (const stage of project.planetaryStages || []) {
    const sunEl = elementsById.get(stage.sunElementId);
    const planetEl = elementsById.get(stage.planetElementId);
    const ringEl = elementsById.get(stage.ringElementId);
    if (!sunEl || !planetEl || !ringEl) continue;
    if (!nodeIdx.has(stage.sunShaftId) || !nodeIdx.has(stage.carrierShaftId) || !nodeIdx.has(stage.ringShaftId)) continue;
    const zs = Math.max(1, Math.abs(Number(sunEl.teeth) || 20));
    const zp = Math.max(1, Math.abs(Number(planetEl.teeth) || 30));
    const zr = Math.max(1, Math.abs(Number(ringEl.teeth) || 80));
    const R = zr / zs;
    pushSpdEq([
      [nodeIdx.get(stage.sunShaftId), 1],
      [nodeIdx.get(stage.ringShaftId), R],
      [nodeIdx.get(stage.carrierShaftId), -(1 + R)]
    ], 0);
    validStages.push({
      stage,
      sunEl,
      planetEl,
      ringEl,
      zs,
      zp,
      zr,
      R,
      Np: Math.max(1, Math.round(Number(stage.numPlanets) || 3)),
      Kgamma: Math.max(1, Number(stage.Kgamma) || 1.1),
      eta: Math.min(1, Math.max(0.5, Number(stage.efficiency) || 0.98))
    });
  }

  const spdSol = solveLinearRREF(spdRows, spdRhs, nVars);
  if (spdSol.inconsistent) {
    warnings.push('Kinematic speed conflict / locked-up gear train detected (over-constrained speeds or conflicting clutches/brakes).');
  }

  const nodeSpeedRPM = new Map();
  let undeterminedCount = 0;
  for (let i = 0; i < nVars; i += 1) {
    const id = nodeIds[i];
    if (spdSol.determined[i]) {
      const rpm = spdSol.values[i];
      nodeSpeedRPM.set(id, rpm);
      const sr = shaftResults.get(id);
      if (sr) {
        sr.speedRPM = rpm;
        sr.omegaRadS = (rpm * Math.PI) / 30;
        sr.solved = true;
      }
    } else if (shaftResults.has(id)) {
      undeterminedCount += 1;
    }
  }

  if (undeterminedCount > 0 && !spdSol.inconsistent) {
    warnings.push(`Kinematic system has ${spdSol.dof} unconstrained degree(s) of freedom (${undeterminedCount} shaft(s) unsolved — add a brake/ground or second speed input).`);
  }

  // Solve planet-pin relative speeds
  for (const st of validStages) {
    const nSun = nodeSpeedRPM.get(st.stage.sunShaftId);
    const nCar = nodeSpeedRPM.get(st.stage.carrierShaftId);
    if (Number.isFinite(nSun) && Number.isFinite(nCar)) {
      st.nSun = nSun;
      st.nCarrier = nCar;
      st.nRing = nodeSpeedRPM.get(st.stage.ringShaftId) ?? 0;
      st.nPlanetRelCarrier = -((nSun - nCar) * st.zs) / st.zp;
      if (st.stage.planetPinShaftId && shaftResults.has(st.stage.planetPinShaftId)) {
        const pinSr = shaftResults.get(st.stage.planetPinShaftId);
        pinSr.speedRPM = st.nPlanetRelCarrier;
        pinSr.omegaRadS = (st.nPlanetRelCarrier * Math.PI) / 30;
        pinSr.solved = true;
        pinSr.notes.push(`Rel. to carrier (×${st.Np})`);
      }
    }
  }

  // =========================================================================
  // STAGE B — GLOBAL TORQUE & POWER-RECIRCULATION SYSTEM: A_T * T = b_T (N·m)
  // =========================================================================
  // Unknowns:
  //  - ts[k]    : torque exerted by planetary stage k on its Sun shaft
  //  - tm[m]    : torque exerted by mesh m on gear1 node
  //  - tc[c]    : torque exerted by coaxial coupling c on shaft1
  //  - tg[g]    : reaction torque exerted by ground/brake on grounded shaft g
  //  - tin[p]   : torque exerted by speed-controlled input/variator p (or prime mover when fixed_torque outputs drive load)
  //  - tout[o]  : torque exerted by power_split output o on its shaft
  const hasFixedTorqueOutput = outputs.some((o) => o.loadMode === 'fixed_torque');
  const tVarIndex = new Map();
  let tVarCount = 0;
  const allocTVar = (key) => {
    tVarIndex.set(key, tVarCount);
    tVarCount += 1;
    return tVarCount - 1;
  };

  for (const st of validStages) allocTVar(`plan:${st.stage.id}`);
  for (const m of validMeshes) allocTVar(`mesh:${m.mesh.id}`);
  for (const c of validCouplings) allocTVar(`coup:${c.id}`);
  for (const gId of groundedShaftIds) allocTVar(`gnd:${gId}`);

  const knownExternalTorqueOnNode = new Map();
  const addKnownTorque = (nid, val) => {
    knownExternalTorqueOnNode.set(nid, (knownExternalTorqueOnNode.get(nid) || 0) + val);
  };

  // Inputs: variators (and prime movers when fixed_torque outputs exist) are torque unknowns;
  // power_assist always injects its signed powerKW at the solved kinematic shaft speed;
  // otherwise prime movers inject known torque T = P / omega.
  const unknownInputs = [];
  const fixedPowerInputs = [];
  for (const inp of inputs) {
    if (!nodeIdx.has(inp.shaftId)) continue;
    if (inp.controlMode === 'power_assist') {
      const rpm = nodeSpeedRPM.get(inp.shaftId);
      const omega = Number.isFinite(rpm) ? (rpm * Math.PI) / 30 : 0;
      const pKW = Number(inp.powerKW) || 0; // signed: + = assisting/motoring, - = regenerating
      const tIn = Math.abs(omega) > 1e-9 ? (pKW * 1000) / omega : 0;
      addKnownTorque(inp.shaftId, tIn);
      fixedPowerInputs.push({ inp, tIn, pKW });
    } else if (inp.controlMode === 'speed_variator' || hasFixedTorqueOutput) {
      allocTVar(`in:${inp.id}`);
      unknownInputs.push(inp);
    } else {
      const rpm = nodeSpeedRPM.get(inp.shaftId);
      const omega = Number.isFinite(rpm) ? (rpm * Math.PI) / 30 : 0;
      const pW = Math.abs(Number(inp.powerKW) || 0) * 1000;
      const tIn = Math.abs(omega) > 1e-9 ? pW / omega : 0;
      addKnownTorque(inp.shaftId, tIn);
      fixedPowerInputs.push({ inp, tIn, pKW: pW / 1000 });
    }
  }

  // Outputs: fixed_torque outputs apply known resistive torque; power_split outputs are solved unknowns
  const unknownOutputs = [];
  const fixedTorqueOutputs = [];
  for (const out of outputs) {
    if (!nodeIdx.has(out.shaftId)) continue;
    if (out.loadMode === 'fixed_torque') {
      const rpm = nodeSpeedRPM.get(out.shaftId) ?? 0;
      const mag = Math.max(0, Number(out.loadTorqueNm) || 0);
      // Resistive load opposes shaft rotation (at 0 rpm geared neutral, opposes +forward direction)
      const sign = rpm < -1e-6 ? 1 : -1;
      const tExt = sign * mag;
      addKnownTorque(out.shaftId, tExt);
      fixedTorqueOutputs.push({ out, tLoadMag: mag, tExt });
    } else {
      allocTVar(`out:${out.id}`);
      unknownOutputs.push(out);
    }
  }

  // Assemble equilibrium rows: Sum(T acting ON node i) = 0  =>  Sum(unknown T_on_i) = -knownExtTorque(i)
  const tRows = [];
  const tRhs = [];
  const nodeEqMap = new Map();
  for (const nid of nodeIds) {
    const row = new Float64Array(tVarCount);
    nodeEqMap.set(nid, row);
  }

  for (const st of validStages) {
    const v = tVarIndex.get(`plan:${st.stage.id}`);
    nodeEqMap.get(st.stage.sunShaftId)[v] += 1;
    nodeEqMap.get(st.stage.ringShaftId)[v] += st.R;
    nodeEqMap.get(st.stage.carrierShaftId)[v] += -(1 + st.R);
  }

  for (const m of validMeshes) {
    const v = tVarIndex.get(`mesh:${m.mesh.id}`);
    nodeEqMap.get(m.id1)[v] += 1;
    nodeEqMap.get(m.id2)[v] += -m.signFlip * (m.z2 / m.z1);
  }

  for (const c of validCouplings) {
    const v = tVarIndex.get(`coup:${c.id}`);
    nodeEqMap.get(c.shaftId)[v] += 1;
    nodeEqMap.get(c.linkedShaftId)[v] += -1;
  }

  for (const gId of groundedShaftIds) {
    const v = tVarIndex.get(`gnd:${gId}`);
    nodeEqMap.get(gId)[v] += 1;
  }

  for (const inp of unknownInputs) {
    const v = tVarIndex.get(`in:${inp.id}`);
    nodeEqMap.get(inp.shaftId)[v] += 1;
  }

  for (const out of unknownOutputs) {
    const v = tVarIndex.get(`out:${out.id}`);
    nodeEqMap.get(out.shaftId)[v] += 1;
  }

  for (const nid of nodeIds) {
    tRows.push(nodeEqMap.get(nid));
    tRhs.push(-(knownExternalTorqueOnNode.get(nid) || 0));
  }

  // If multiple power_split outputs exist, enforce their % power split ratios:
  // P_o / pct_o = P_0 / pct_0  =>  (omega_o / pct_o) * tout_o - (omega_0 / pct_0) * tout_0 = 0
  if (unknownOutputs.length > 1) {
    const o0 = unknownOutputs[0];
    const pct0 = Math.max(1e-6, Number(o0.powerSplitPct ?? 100));
    const w0 = ((nodeSpeedRPM.get(o0.shaftId) ?? 0) * Math.PI) / 30;
    const v0 = tVarIndex.get(`out:${o0.id}`);
    for (let i = 1; i < unknownOutputs.length; i += 1) {
      const oi = unknownOutputs[i];
      const pcti = Math.max(1e-6, Number(oi.powerSplitPct ?? 100));
      const wi = ((nodeSpeedRPM.get(oi.shaftId) ?? 0) * Math.PI) / 30;
      const vi = tVarIndex.get(`out:${oi.id}`);
      const row = new Float64Array(tVarCount);
      row[vi] = wi / pcti;
      row[v0] = -w0 / pct0;
      tRows.push(row);
      tRhs.push(0);
    }
  }

  const tSol = solveLinearRREF(tRows, tRhs, tVarCount);

  // =========================================================================
  // STAGE C — EXTRACT RESULTS, MESH FORCES & POWER FLOW SUMMARY
  // =========================================================================
  const getTVar = (key) => {
    const idx = tVarIndex.get(key);
    if (idx === undefined || !tSol.determined[idx]) return 0;
    return tSol.values[idx];
  };

  // Input / Variator results & shaft notes
  let totalInputPowerKW = 0;
  let totalRollingLossKW = 0;
  const inputResults = [];

  for (const fi of fixedPowerInputs) {
    const sr = shaftResults.get(fi.inp.shaftId);
    const isAssist = fi.inp.controlMode === 'power_assist';
    const modeLabel = isAssist
      ? (Math.abs(fi.pKW) < 1e-4 ? 'Coasting (0 kW)' : (fi.pKW > 0 ? 'Assisting' : 'Regenerating'))
      : 'Driving';
    if (fi.pKW > 0) totalInputPowerKW += fi.pKW;
    if (sr) {
      sr.inputPowerKW += fi.pKW;
      sr.powerKW = fi.pKW;
      sr.torqueNm = fi.tIn;
      sr.notes.push(isAssist ? `Assist (${modeLabel})` : 'Input');
    }
    inputResults.push({
      elementId: fi.inp.id,
      name: fi.inp.name,
      shaftId: fi.inp.shaftId,
      controlMode: fi.inp.controlMode || 'power_speed',
      speedRPM: sr?.speedRPM ?? 0,
      torqueNm: fi.tIn,
      powerKW: fi.pKW,
      modeLabel
    });
  }

  for (const inp of unknownInputs) {
    const sr = shaftResults.get(inp.shaftId);
    const tVal = getTVar(`in:${inp.id}`);
    const omega = sr?.omegaRadS || 0;
    const pKW = (tVal * omega) / 1000; // +kW = Motoring/Driving, -kW = Generating/Pumping
    const modeLabel = Math.abs(pKW) < 1e-4 ? 'Holding (0 kW)' : (pKW > 0 ? 'Motoring' : 'Generating');
    if (pKW > 0) totalInputPowerKW += pKW;
    if (sr) {
      sr.inputPowerKW += pKW;
      sr.powerKW = pKW;
      sr.torqueNm = tVal;
      sr.notes.push(inp.controlMode === 'speed_variator' ? `Variator (${modeLabel})` : `Input (${modeLabel})`);
    }
    inputResults.push({
      elementId: inp.id,
      name: inp.name,
      shaftId: inp.shaftId,
      controlMode: inp.controlMode || 'power_speed',
      speedRPM: sr?.speedRPM ?? 0,
      torqueNm: tVal,
      powerKW: pKW,
      modeLabel
    });
  }

  // Ground reaction torques
  for (const gId of groundedShaftIds) {
    const sr = shaftResults.get(gId);
    if (sr) {
      sr.torqueNm = getTVar(`gnd:${gId}`);
      sr.powerKW = 0;
    }
  }

  // Planetary stage results & mesh forces
  const planetaryResults = [];
  for (const st of validStages) {
    const tSunSigned = getTVar(`plan:${st.stage.id}`);
    const tSun = Math.abs(tSunSigned);
    const tRing = tSun * st.R;
    const tCarrier = tSun * (1 + st.R);

    const ds = getPitchDiameter(st.sunEl);
    const alphaN = (Number(st.sunEl.pressureAngle) || 20) * DEG2RAD;
    const beta = (Number(st.sunEl.helixAngle) || 0) * DEG2RAD;
    const alphaT = Math.atan(Math.tan(alphaN) / Math.max(0.2, Math.cos(beta)));

    const Ft_nom = ds > 0 ? (2000 * tSun) / (ds * st.Np) : 0;
    const Ft = Ft_nom * st.Kgamma;
    const Fr = Ft * Math.tan(alphaT);
    const Fa = Ft * Math.tan(beta);
    const Fpin = 2 * Ft;
    const vt = (Math.PI * ds * Math.abs((st.nSun ?? 0) - (st.nCarrier ?? 0))) / 60000;

    // Rolling-power mesh loss relative to carrier
    const wRel = (((st.nSun ?? 0) - (st.nCarrier ?? 0)) * Math.PI) / 30;
    const rollingPowerKW = Math.abs((tSun * wRel) / 1000);
    totalRollingLossKW += (1 - st.eta) * rollingPowerKW;

    // Populate shaft torques for intermediate planetary shafts not directly holding an input/output/ground
    const updateShaftIfZero = (sid, tMag) => {
      const sr = shaftResults.get(sid);
      if (sr && Math.abs(sr.torqueNm) < 1e-6) {
        sr.torqueNm = tMag;
        sr.powerKW = (tMag * Math.abs(sr.omegaRadS || 0)) / 1000;
      }
    };
    updateShaftIfZero(st.stage.sunShaftId, tSun);
    updateShaftIfZero(st.stage.carrierShaftId, tCarrier);
    updateShaftIfZero(st.stage.ringShaftId, tRing);

    if (st.stage.planetPinShaftId && shaftResults.has(st.stage.planetPinShaftId)) {
      const pinSr = shaftResults.get(st.stage.planetPinShaftId);
      pinSr.powerKW = rollingPowerKW / st.Np;
      pinSr.torqueNm = 0;
    }

    const ratio = (st.nRing && Math.abs(st.nRing) > 1e-9 && st.nSun !== undefined)
      ? st.nSun / st.nRing
      : ((st.nCarrier && Math.abs(st.nCarrier) > 1e-9 && st.nSun !== undefined) ? st.nSun / st.nCarrier : 0);

    planetaryResults.push({
      stageId: st.stage.id,
      name: st.stage.name,
      zs: st.zs,
      zp: st.zp,
      zr: st.zr,
      numPlanets: st.Np,
      fixedMember: st.stage.fixedMember || 'none',
      inputMember: st.stage.fixedMember === 'none' ? '2-DOF' : 'sun',
      outputMember: st.stage.fixedMember === 'none' ? 'ring' : (st.stage.fixedMember === 'ring' ? 'carrier' : 'ring'),
      ratio,
      efficiency: st.eta,
      Kgamma: st.Kgamma,
      nSun: st.nSun ?? 0,
      nCarrier: st.nCarrier ?? 0,
      nRing: st.nRing ?? 0,
      nPlanetRelCarrier: st.nPlanetRelCarrier ?? 0,
      tSun,
      tCarrier,
      tRing,
      Ft,
      Fr,
      Fa,
      Fpin,
      vt
    });
  }

  // Fixed-axis & bevel mesh results
  const meshResults = [];
  for (const m of validMeshes) {
    const t1 = Math.abs(getTVar(`mesh:${m.mesh.id}`));
    const t2 = t1 * (m.z2 / m.z1);
    const n1 = nodeSpeedRPM.get(m.id1) ?? 0;
    const n2 = nodeSpeedRPM.get(m.id2) ?? 0;
    const w1 = (n1 * Math.PI) / 30;
    const pKW = Math.abs((t1 * w1) / 1000);
    const d1 = getPitchDiameter(m.g1);
    const alphaN = (Number(m.g1.pressureAngle) || 20) * DEG2RAD;
    const beta = (Number(m.g1.helixAngle) || 0) * DEG2RAD;
    const alphaT = Math.atan(Math.tan(alphaN) / Math.max(0.2, Math.cos(beta)));
    const Ft = d1 > 0 ? (2000 * t1) / d1 : 0;
    const Fr = Ft * Math.tan(alphaT);
    const Fa = Ft * Math.tan(beta);
    const vt = (Math.PI * d1 * Math.abs(n1)) / 60000;

    meshResults.push({
      meshId: m.mesh.id,
      name: m.mesh.name,
      meshType: m.mesh.meshType,
      driverId: m.g1.id,
      drivenId: m.g2.id,
      z1: m.z1,
      z2: m.z2,
      ratio: m.z2 / m.z1,
      efficiency: Number(m.mesh.efficiency) || 0.985,
      powerKW: pKW,
      inputRPM: n1,
      outputRPM: n2,
      inputTorqueNm: t1,
      outputTorqueNm: t2,
      Ft,
      Fr,
      Fa,
      vt
    });
  }

  // Output results
  const outputResults = [];
  for (const fo of fixedTorqueOutputs) {
    const sr = shaftResults.get(fo.out.shaftId);
    const rpm = sr?.speedRPM ?? 0;
    const omega = sr?.omegaRadS ?? 0;
    const pKW = Math.abs((fo.tLoadMag * omega) / 1000);
    if (sr) {
      sr.torqueNm = -fo.tExt; // driven shaft torque opposing external load
      sr.powerKW = pKW;
      sr.consumedPowerKW = pKW;
      sr.notes.push('Output (Fixed Torque)');
    }
    outputResults.push({
      elementId: fo.out.id,
      name: fo.out.name,
      shaftId: fo.out.shaftId,
      shaftName: sr?.name || '',
      loadMode: 'fixed_torque',
      powerSplitPct: 100,
      normalizedPct: 100,
      speedRPM: rpm,
      powerKW: pKW,
      torqueNm: fo.tLoadMag
    });
  }

  for (const out of unknownOutputs) {
    const sr = shaftResults.get(out.shaftId);
    const tExt = getTVar(`out:${out.id}`);
    const rpm = sr?.speedRPM ?? 0;
    const omega = sr?.omegaRadS ?? 0;
    const pKW = Math.abs((tExt * omega) / 1000);
    if (sr) {
      sr.torqueNm = -tExt;
      sr.powerKW = pKW;
      sr.consumedPowerKW = pKW;
      sr.notes.push('Output');
    }
    outputResults.push({
      elementId: out.id,
      name: out.name,
      shaftId: out.shaftId,
      shaftName: sr?.name || '',
      loadMode: 'power_split',
      powerSplitPct: Number(out.powerSplitPct ?? 100),
      normalizedPct: 100,
      speedRPM: rpm,
      powerKW: pKW,
      torqueNm: Math.abs(tExt)
    });
  }

  const totalOutputPowerKW = outputResults.reduce((s, o) => s + o.powerKW, 0);
  const primaryIn = inputs.find((i) => i.controlMode !== 'speed_variator' && i.controlMode !== 'power_assist') || inputs[0];
  let overallRatio = null;
  if (primaryIn && outputs.length > 0) {
    const inSr = shaftResults.get(primaryIn.shaftId);
    const outSr = shaftResults.get(outputs[0].shaftId);
    if (inSr?.solved && outSr?.solved && Math.abs(outSr.speedRPM) > 1e-9) {
      overallRatio = inSr.speedRPM / outSr.speedRPM;
    }
  }

  const overallEfficiency = totalInputPowerKW > 1e-9
    ? Math.max(0, Math.min(1, (totalInputPowerKW - totalRollingLossKW) / totalInputPowerKW))
    : null;

  const gearMeshStatsById = annotateGearMeshStats(meshResults);

  return {
    shafts: Array.from(shaftResults.values()),
    shaftsById: shaftResults,
    meshes: meshResults,
    gearMeshStatsById,
    planetary: planetaryResults,
    inputs: inputResults,
    outputs: outputResults,
    warnings,
    summary: {
      overallRatio,
      overallEfficiency,
      totalInputPowerKW,
      totalOutputPowerKW,
      totalRollingLossKW,
      inputCount: inputs.length,
      outputCount: outputs.length,
      totalOutputSplitPct: 100,
      solvedSimultaneously: true
    }
  };
}
