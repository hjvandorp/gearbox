/**
 * kinematics.js — Gearbox Kinematics & Power-Flow Solver (Canonical SI Metric).
 *
 * Supports:
 *  - Multiple power inputs (same-shaft & merging multi-branch) with speed/direction checks
 *  - Multiple power outputs with user-defined % power splits (serial PTO & parallel branches)
 *  - Fixed-axis cylindrical meshes (external & internal, spur / helical / double-helical)
 *  - Bevel / hypoid meshes (arbitrary shaft angle Σ, straight / spiral / zerol)
 *  - Coaxial planetary stages (Willis equation, relative planet spin speed ω_{p/c},
 *    per-planet mesh forces with K_γ, carrier pin reaction)
 */

import { getPitchDiameter, isElementConnectedToShaft, isGearConnectedToShaft, needsSimultaneousKinematics, annotateGearMeshStats } from '../model/schema.js';
import { solveSimultaneousKinematics } from './planetary-matrix.js';

const DEG2RAD = Math.PI / 180;
const RAD2DEG = 180 / Math.PI;
const SPEED_TOL_RPM = 0.5;

export function getOutputSplitPct(el) {
  if (Number.isFinite(Number(el?.powerSplitPct))) return Math.max(0, Number(el.powerSplitPct));
  if (Number.isFinite(Number(el?.loadShare))) return Math.max(0, Number(el.loadShare) * 100);
  return 100;
}

/**
 * Solve kinematics, shaft speeds, torques, power flow, and 3D gear mesh forces.
 * @param {object} project
 * @returns {object} results
 */
export function solveKinematics(project) {
  if (needsSimultaneousKinematics(project)) {
    return solveSimultaneousKinematics(project);
  }
  const elementsById = new Map((project.elements || []).map((e) => [e.id, e]));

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

  const warnings = [];

  // 1. Validate & seed connected power inputs (free-on-shaft motors only drive when clutched in)
  const allInputs = (project.elements || []).filter((e) => e.type === 'power_input');
  const inputs = allInputs.filter((e) => isElementConnectedToShaft(e, project));
  if (allInputs.length === 0) {
    warnings.push('No Power Input element found. Drag a Motor Input onto a shaft to solve kinematics.');
  } else if (inputs.length === 0) {
    warnings.push('All Power Input elements are currently disconnected (clutch in Neutral).');
  }

  const inputsByShaft = new Map();
  for (const inp of inputs) {
    if (!shaftResults.has(inp.shaftId)) continue;
    if (!inputsByShaft.has(inp.shaftId)) inputsByShaft.set(inp.shaftId, []);
    inputsByShaft.get(inp.shaftId).push(inp);
  }

  const queue = [];
  for (const [shaftId, shaftInputs] of inputsByShaft.entries()) {
    const sr = shaftResults.get(shaftId);
    const ref = shaftInputs[0];
    const refDir = ref.direction < 0 ? -1 : 1;
    const refRPM = Math.abs(Number(ref.speedRPM) || 0) * refDir;

    let totalPowerKW = 0;
    for (const inp of shaftInputs) {
      const dir = inp.direction < 0 ? -1 : 1;
      const rpm = Math.abs(Number(inp.speedRPM) || 0) * dir;
      const pKW = Math.abs(Number(inp.powerKW) || 0);

      if (dir !== refDir) {
        warnings.push(
          `Motor direction conflict on "${sr.name}": "${ref.name}" (${refDir > 0 ? 'CW' : 'CCW'}) vs "${inp.name}" (${dir > 0 ? 'CW' : 'CCW'}). Motors on the same shaft must rotate in the same direction.`
        );
      } else if (Math.abs(rpm - refRPM) > SPEED_TOL_RPM) {
        warnings.push(
          `Motor speed conflict on "${sr.name}": "${ref.name}" (${Math.abs(refRPM).toFixed(1)} rpm) vs "${inp.name}" (${Math.abs(rpm).toFixed(1)} rpm). Motors on the same shaft must have the same speed.`
        );
      }
      totalPowerKW += pKW;
    }

    sr.speedRPM = refRPM;
    sr.omegaRadS = (refRPM * Math.PI) / 30;
    sr.inputPowerKW = totalPowerKW;
    sr.powerKW = totalPowerKW;
    sr.solved = true;
    sr.notes.push(shaftInputs.length > 1 ? `Input (×${shaftInputs.length} motors)` : 'Input');
    queue.push(shaftId);
  }

  // 2. Pass 1 — Kinematic speed propagation & directed graph construction
  // Virtual node map includes all real shafts + any free-spinning gears ('idler:<gearId>')
  // so 2-speed clutched gears freewheel cleanly and un-clutched idler gears pass power/speed through!
  const nodeResults = new Map(shaftResults);
  const gearNodeId = (gear) => {
    if (!gear) return null;
    if (isGearConnectedToShaft(gear, project)) return gear.shaftId;
    const nid = `idler:${gear.id}`;
    if (!nodeResults.has(nid)) {
      nodeResults.set(nid, {
        shaftId: nid,
        physicalShaftId: gear.shaftId,
        name: `${gear.name} (Free/Idler)`,
        role: 'idler_gear',
        isIdlerNode: true,
        speedRPM: 0,
        omegaRadS: 0,
        torqueNm: 0,
        powerKW: 0,
        consumedPowerKW: 0,
        solved: false,
        notes: []
      });
    }
    return nid;
  };

  const edges = []; // { kind: 'mesh'|'planetary'|'coupling', id, fromShaftId, toShaftId, efficiency, data }
  const processedMeshes = new Set();
  const processedPlanetary = new Set();
  const processedCouplings = new Set();
  const topoOrder = [];

  let safetyGuard = 0;
  while (queue.length > 0 && safetyGuard < 300) {
    safetyGuard += 1;
    const currentNodeId = queue.shift();
    if (!topoOrder.includes(currentNodeId)) topoOrder.push(currentNodeId);
    const srcNode = nodeResults.get(currentNodeId);
    if (!srcNode || !srcNode.solved) continue;

    // 2a. Fixed-axis & bevel meshes
    for (const mesh of project.meshes || []) {
      if (processedMeshes.has(mesh.id)) continue;
      const g1 = elementsById.get(mesh.gear1Id);
      const g2 = elementsById.get(mesh.gear2Id);
      if (!g1 || !g2) continue;

      const n1 = gearNodeId(g1);
      const n2 = gearNodeId(g2);

      let driver = null;
      let driven = null;
      let dstNodeId = null;
      if (n1 === currentNodeId) {
        driver = g1;
        driven = g2;
        dstNodeId = n2;
      } else if (n2 === currentNodeId) {
        driver = g2;
        driven = g1;
        dstNodeId = n1;
      } else {
        continue;
      }

      const dstNode = nodeResults.get(dstNodeId);
      if (!dstNode) continue;

      const z1 = Math.max(1, Math.abs(Number(driver.teeth) || 20));
      const z2 = Math.max(1, Math.abs(Number(driven.teeth) || 20));
      const isInternal = driver.gearRole === 'internal' || driven.gearRole === 'internal';
      const ratio = z2 / z1;
      const eta = Math.min(1, Math.max(0.5, Number(mesh.efficiency) || 0.985));

      const signFlip = mesh.meshType === 'cylindrical' && !isInternal ? -1 : 1;
      const expectedOutRPM = (srcNode.speedRPM / ratio) * signFlip;

      if (!dstNode.solved) {
        dstNode.speedRPM = expectedOutRPM;
        dstNode.omegaRadS = (expectedOutRPM * Math.PI) / 30;
        dstNode.solved = true;
        queue.push(dstNodeId);
      } else {
        const sameSign = (dstNode.speedRPM * expectedOutRPM) > 0 || (Math.abs(dstNode.speedRPM) < 1e-6 && Math.abs(expectedOutRPM) < 1e-6);
        if (!sameSign) {
          warnings.push(
            `Direction conflict at mesh "${mesh.name}": "${srcNode.name}" drives "${dstNode.name}" at ${expectedOutRPM.toFixed(1)} rpm, conflicting with ${dstNode.speedRPM.toFixed(1)} rpm.`
          );
        } else if (Math.abs(dstNode.speedRPM - expectedOutRPM) > SPEED_TOL_RPM) {
          warnings.push(
            `Speed conflict at mesh "${mesh.name}": "${srcNode.name}" requires ${expectedOutRPM.toFixed(1)} rpm on "${dstNode.name}", conflicting with ${dstNode.speedRPM.toFixed(1)} rpm.`
          );
        }
        if (!dstNode.notes.includes('Merged power')) dstNode.notes.push('Merged power');
        if (!queue.includes(dstNodeId)) queue.push(dstNodeId);
      }

      edges.push({
        kind: 'mesh',
        id: mesh.id,
        fromShaftId: currentNodeId,
        toShaftId: dstNodeId,
        efficiency: eta,
        data: { mesh, driver, driven, z1, z2, ratio, expectedOutRPM }
      });
      processedMeshes.add(mesh.id);
    }

    // 2b. Planetary stages (only on physical shafts)
    if (srcNode.isIdlerNode) continue;
    const currentShaftId = currentNodeId;
    const srcShaft = srcNode;

    // 2c. Coaxial Shaft-to-Shaft Couplings (1:1 speed & torque transfer)
    for (const el of project.elements || []) {
      if (el.type !== 'coupling' || el.couplingType === 'clutch' || !el.linkedShaftId) continue;
      if (processedCouplings.has(el.id)) continue;
      let dstShaftId = null;
      if (el.shaftId === currentShaftId) dstShaftId = el.linkedShaftId;
      else if (el.linkedShaftId === currentShaftId) dstShaftId = el.shaftId;
      else continue;

      const dstShaft = nodeResults.get(dstShaftId);
      if (!dstShaft) continue;
      const expectedOutRPM = srcShaft.speedRPM;
      if (!dstShaft.solved) {
        dstShaft.speedRPM = expectedOutRPM;
        dstShaft.omegaRadS = (expectedOutRPM * Math.PI) / 30;
        dstShaft.solved = true;
        queue.push(dstShaftId);
      } else if (Math.abs(dstShaft.speedRPM - expectedOutRPM) > SPEED_TOL_RPM) {
        warnings.push(`Speed conflict at coaxial coupling "${el.name}": "${srcShaft.name}" (${expectedOutRPM.toFixed(1)} rpm) vs "${dstShaft.name}" (${dstShaft.speedRPM.toFixed(1)} rpm).`);
      }
      edges.push({
        kind: 'coupling',
        id: el.id,
        fromShaftId: currentShaftId,
        toShaftId: dstShaftId,
        efficiency: 1.0,
        data: { coupling: el }
      });
      processedCouplings.add(el.id);
    }
    for (const stage of project.planetaryStages || []) {
      if (processedPlanetary.has(stage.id)) continue;
      const memberShafts = {
        sun: stage.sunShaftId,
        carrier: stage.carrierShaftId,
        ring: stage.ringShaftId
      };
      const inputMember = Object.keys(memberShafts).find((m) => memberShafts[m] === currentShaftId);
      if (!inputMember) continue;
      if (inputMember === stage.fixedMember) {
        warnings.push(`${stage.name}: Power input is on the fixed member (${stage.fixedMember}).`);
        continue;
      }

      const sunEl = elementsById.get(stage.sunElementId);
      const planetEl = elementsById.get(stage.planetElementId);
      const ringEl = elementsById.get(stage.ringElementId);
      if (!sunEl || !planetEl || !ringEl) continue;

      const zs = Math.max(1, Math.abs(Number(sunEl.teeth) || 20));
      const zp = Math.max(1, Math.abs(Number(planetEl.teeth) || 30));
      const zr = Math.max(1, Math.abs(Number(ringEl.teeth) || 80));
      const Np = Math.max(1, Math.round(Number(stage.numPlanets) || 3));
      const Kgamma = Math.max(1, Number(stage.Kgamma) || 1.1);
      const eta = Math.min(1, Math.max(0.5, Number(stage.efficiency) || 0.98));

      const R = zr / zs;
      let nSun = 0, nCarrier = 0, nRing = 0, outputMember = '';

      if (stage.fixedMember === 'ring') {
        nRing = 0;
        if (inputMember === 'sun') {
          nSun = srcShaft.speedRPM;
          nCarrier = nSun / (1 + R);
          outputMember = 'carrier';
        } else {
          nCarrier = srcShaft.speedRPM;
          nSun = nCarrier * (1 + R);
          outputMember = 'sun';
        }
      } else if (stage.fixedMember === 'sun') {
        nSun = 0;
        if (inputMember === 'ring') {
          nRing = srcShaft.speedRPM;
          nCarrier = (nRing * R) / (1 + R);
          outputMember = 'carrier';
        } else {
          nCarrier = srcShaft.speedRPM;
          nRing = (nCarrier * (1 + R)) / R;
          outputMember = 'ring';
        }
      } else {
        nCarrier = 0;
        if (inputMember === 'sun') {
          nSun = srcShaft.speedRPM;
          nRing = -nSun / R;
          outputMember = 'ring';
        } else {
          nRing = srcShaft.speedRPM;
          nSun = -nRing * R;
          outputMember = 'sun';
        }
      }

      const nPlanetRelCarrier = -((nSun - nCarrier) * zs) / zp;
      const outSpeedRPM = outputMember === 'carrier' ? nCarrier : outputMember === 'sun' ? nSun : nRing;
      const outShaftId = memberShafts[outputMember];
      const ratio = Math.abs(srcShaft.speedRPM) > 1e-9 && Math.abs(outSpeedRPM) > 1e-9
        ? srcShaft.speedRPM / outSpeedRPM
        : 0;

      const memberSpeeds = [
        { key: 'sun', id: stage.sunShaftId, rpm: nSun },
        { key: 'carrier', id: stage.carrierShaftId, rpm: nCarrier },
        { key: 'ring', id: stage.ringShaftId, rpm: nRing }
      ];

      for (const ms of memberSpeeds) {
        const sr = shaftResults.get(ms.id);
        if (!sr) continue;
        if (!sr.solved) {
          sr.speedRPM = ms.rpm;
          sr.omegaRadS = (ms.rpm * Math.PI) / 30;
          sr.solved = true;
          if (ms.key === stage.fixedMember) sr.notes.push('Fixed/Reaction');
          if (ms.key === outputMember) queue.push(sr.shaftId);
        } else if (ms.key === outputMember && Math.abs(sr.speedRPM - ms.rpm) > SPEED_TOL_RPM) {
          warnings.push(`Speed conflict on "${sr.name}" at ${stage.name}: expected ${ms.rpm.toFixed(1)} rpm vs ${sr.speedRPM.toFixed(1)} rpm.`);
        }
      }

      if (stage.planetPinShaftId && shaftResults.has(stage.planetPinShaftId)) {
        const pinSr = shaftResults.get(stage.planetPinShaftId);
        pinSr.speedRPM = nPlanetRelCarrier;
        pinSr.omegaRadS = (nPlanetRelCarrier * Math.PI) / 30;
        pinSr.solved = true;
        pinSr.notes.push(`Rel. to carrier (×${Np})`);
      }

      edges.push({
        kind: 'planetary',
        id: stage.id,
        fromShaftId: currentShaftId,
        toShaftId: outShaftId,
        efficiency: eta,
        data: { stage, sunEl, zs, zp, zr, R, Np, Kgamma, inputMember, outputMember, ratio, nSun, nCarrier, nRing, nPlanetRelCarrier }
      });
      processedPlanetary.add(stage.id);
    }
  }

  // 3. Pass 2 — Output Power-Split Validation & Backward Demand Accumulation
  // Only connected outputs (fixed or clutched-in free loads) consume power and count toward split sum
  const outputs = (project.elements || []).filter((e) => e.type === 'power_output' && isElementConnectedToShaft(e, project));
  const rawSplitSum = outputs.reduce((s, o) => s + getOutputSplitPct(o), 0);
  if (outputs.length > 1 && Math.abs(rawSplitSum - 100) > 0.1) {
    warnings.push(
      `Output power splits sum to ${rawSplitSum.toFixed(1)}% (should equal 100%). Loads are normalized proportionally until splits sum to 100%.`
    );
  } else if (outputs.length === 1 && Math.abs(rawSplitSum - 100) > 0.1) {
    warnings.push(
      `Output "${outputs[0].name}" power split is ${rawSplitSum.toFixed(1)}% (expected 100%).`
    );
  }

  const directShareByShaft = new Map();
  const normalizedSplitByOutput = new Map();
  for (const out of outputs) {
    const pct = getOutputSplitPct(out);
    const norm = rawSplitSum > 1e-9 ? pct / rawSplitSum : (outputs.length > 0 ? 1 / outputs.length : 0);
    normalizedSplitByOutput.set(out.id, norm);
    directShareByShaft.set(out.shaftId, (directShareByShaft.get(out.shaftId) || 0) + norm);
  }

  const outgoingByShaft = new Map();
  const incomingCountByShaft = new Map();
  for (const e of edges) {
    if (!outgoingByShaft.has(e.fromShaftId)) outgoingByShaft.set(e.fromShaftId, []);
    outgoingByShaft.get(e.fromShaftId).push(e);
    incomingCountByShaft.set(e.toShaftId, (incomingCountByShaft.get(e.toShaftId) || 0) + 1);
  }

  // Backward demand accumulation in reverse topological order
  const totalShareByShaft = new Map();
  const branchShareByEdge = new Map();
  for (let i = topoOrder.length - 1; i >= 0; i -= 1) {
    const sid = topoOrder[i];
    let share = directShareByShaft.get(sid) || 0;
    const outEdges = outgoingByShaft.get(sid) || [];
    for (const e of outEdges) {
      const dstShare = totalShareByShaft.get(e.toShaftId) || 0;
      const inDeg = Math.max(1, incomingCountByShaft.get(e.toShaftId) || 1);
      const eShare = dstShare / inDeg;
      branchShareByEdge.set(e.id, eShare);
      share += eShare;
    }
    totalShareByShaft.set(sid, share);
  }

  // 4. Pass 3 — Forward Power & Torque Propagation
  const meshResults = [];
  const planetaryResults = [];
  const outputResults = [];

  for (const sr of shaftResults.values()) {
    sr.powerKW = sr.inputPowerKW;
  }

  for (const sid of topoOrder) {
    const srcShaft = nodeResults.get(sid);
    if (!srcShaft || !srcShaft.solved) continue;

    const availablePower = srcShaft.powerKW;
    const totalShare = totalShareByShaft.get(sid) || 0;
    const directShare = directShareByShaft.get(sid) || 0;
    const outEdges = outgoingByShaft.get(sid) || [];

    // Direct outputs on this shaft (never on virtual idler nodes)
    if (!srcShaft.isIdlerNode && directShare > 0) {
      const shaftConsumed = totalShare > 1e-9 ? availablePower * (directShare / totalShare) : availablePower;
      srcShaft.consumedPowerKW = shaftConsumed;
      const shaftOutputs = outputs.filter((o) => o.shaftId === sid);
      for (const out of shaftOutputs) {
        const outFrac = normalizedSplitByOutput.get(out.id) || 0;
        const pOut = directShare > 1e-9 ? shaftConsumed * (outFrac / directShare) : 0;
        const tOut = Math.abs(srcShaft.omegaRadS) > 1e-9 ? (pOut * 1000) / srcShaft.omegaRadS : 0;
        outputResults.push({
          elementId: out.id,
          name: out.name,
          shaftId: sid,
          shaftName: srcShaft.name,
          powerSplitPct: getOutputSplitPct(out),
          normalizedPct: outFrac * 100,
          speedRPM: srcShaft.speedRPM,
          powerKW: pOut,
          torqueNm: tOut
        });
      }
    }

    // Update shaft torque based on total power carried by this node
    srcShaft.torqueNm = Math.abs(srcShaft.omegaRadS) > 1e-9 ? (availablePower * 1000) / srcShaft.omegaRadS : 0;

    // Route remaining power across outgoing edges proportionally to downstream output demand
    for (const e of outEdges) {
      const eShare = branchShareByEdge.get(e.id) || 0;
      let edgePowerKW = 0;
      if (totalShare > 1e-9) {
        edgePowerKW = availablePower * (eShare / totalShare);
      } else if (outEdges.length > 0) {
        // Fallback if no power_output elements exist yet (skip dead-end freewheeling gears)
        const activeEdges = outEdges.filter((oe) => {
          const dst = nodeResults.get(oe.toShaftId);
          return !dst?.isIdlerNode || (outgoingByShaft.get(oe.toShaftId)?.length || 0) > 0;
        });
        edgePowerKW = activeEdges.includes(e) ? availablePower / activeEdges.length : 0;
      }

      const deliveredPowerKW = edgePowerKW * e.efficiency;
      const dstShaft = nodeResults.get(e.toShaftId);
      if (dstShaft) {
        dstShaft.powerKW += deliveredPowerKW;
      }

      if (e.kind === 'mesh') {
        const { mesh, driver, driven, z1, z2, ratio, expectedOutRPM } = e.data;
        const driverTorqueNm = Math.abs(srcShaft.omegaRadS) > 1e-9 ? (edgePowerKW * 1000) / srcShaft.omegaRadS : 0;
        const outOmega = (expectedOutRPM * Math.PI) / 30;
        const outTorqueNm = Math.abs(outOmega) > 1e-9 ? (deliveredPowerKW * 1000) / outOmega : 0;
        const forces = computeMeshForces(mesh, driver, driven, driverTorqueNm, srcShaft.speedRPM);

        meshResults.push({
          meshId: mesh.id,
          name: mesh.name,
          meshType: mesh.meshType,
          driverId: driver.id,
          drivenId: driven.id,
          driverName: driver.name,
          drivenName: driven.name,
          z1,
          z2,
          ratio,
          efficiency: e.efficiency,
          powerKW: edgePowerKW,
          inputRPM: srcShaft.speedRPM,
          outputRPM: expectedOutRPM,
          inputTorqueNm: driverTorqueNm,
          outputTorqueNm: outTorqueNm,
          ...forces
        });
      } else if (e.kind === 'planetary') {
        const { stage, sunEl, zs, zp, zr, R, Np, Kgamma, inputMember, outputMember, ratio, nSun, nCarrier, nRing, nPlanetRelCarrier } = e.data;
        const tInput = Math.abs(srcShaft.omegaRadS) > 1e-9 ? Math.abs((edgePowerKW * 1000) / srcShaft.omegaRadS) : 0;
        const outOmega = dstShaft?.omegaRadS || 0;
        const tOutput = Math.abs(outOmega) > 1e-9 ? Math.abs((deliveredPowerKW * 1000) / outOmega) : 0;

        const tSun = inputMember === 'sun' ? tInput : outputMember === 'sun' ? tOutput : tOutput / (1 + R);
        const tRing = tSun * R;
        const tCarrier = tSun * (1 + R);

        // Update reaction torque on fixed shaft & power on planet pin shaft
        const fixedId = stage.fixedMember === 'ring' ? stage.ringShaftId : stage.fixedMember === 'sun' ? stage.sunShaftId : stage.carrierShaftId;
        const fixedSr = shaftResults.get(fixedId);
        if (fixedSr) {
          fixedSr.torqueNm = stage.fixedMember === 'ring' ? tRing : stage.fixedMember === 'sun' ? tSun : tCarrier;
        }
        if (stage.planetPinShaftId && shaftResults.has(stage.planetPinShaftId)) {
          const pinSr = shaftResults.get(stage.planetPinShaftId);
          pinSr.powerKW = edgePowerKW / Np;
          pinSr.torqueNm = 0;
        }

        const ds = getPitchDiameter(sunEl);
        const alphaN = (Number(sunEl.pressureAngle) || 20) * DEG2RAD;
        const beta = (Number(sunEl.helixAngle) || 0) * DEG2RAD;
        const alphaT = Math.atan(Math.tan(alphaN) / Math.max(0.2, Math.cos(beta)));

        const Ft_nom = ds > 0 ? (2000 * tSun) / (ds * Np) : 0;
        const Ft = Ft_nom * Kgamma;
        const Fr = Ft * Math.tan(alphaT);
        const Fa = Ft * Math.tan(beta);
        const Fpin = 2 * Ft;
        const vt = (Math.PI * ds * Math.abs(nSun - nCarrier)) / 60000;

        planetaryResults.push({
          stageId: stage.id,
          name: stage.name,
          zs,
          zp,
          zr,
          numPlanets: Np,
          fixedMember: stage.fixedMember,
          inputMember,
          outputMember,
          ratio,
          efficiency: e.efficiency,
          Kgamma,
          nSun,
          nCarrier,
          nRing,
          nPlanetRelCarrier,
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
    }
  }

  // Final torque refresh for leaf shafts
  for (const sr of shaftResults.values()) {
    if (sr.solved && Math.abs(sr.omegaRadS) > 1e-9 && sr.role !== 'planet_pin') {
      sr.torqueNm = (sr.powerKW * 1000) / sr.omegaRadS;
    }
  }

  // Overall system summary
  let overallRatio = null;
  const totalInputPowerKW = inputs.reduce((s, e) => s + Math.abs(Number(e.powerKW) || 0), 0);
  const totalOutputPowerKW = outputResults.reduce((s, o) => s + o.powerKW, 0);

  if (inputs.length > 0 && outputs.length > 0) {
    const inSr = shaftResults.get(inputs[0].shaftId);
    const outSr = shaftResults.get(outputs[0].shaftId);
    if (inSr?.solved && outSr?.solved && Math.abs(outSr.speedRPM) > 1e-9) {
      overallRatio = inSr.speedRPM / outSr.speedRPM;
    }
  }

  const overallEfficiency = totalInputPowerKW > 1e-9 && totalOutputPowerKW > 0
    ? totalOutputPowerKW / totalInputPowerKW
    : null;

  const gearMeshStatsById = annotateGearMeshStats(meshResults);

  return {
    shafts: Array.from(shaftResults.values()),
    shaftsById: shaftResults,
    meshes: meshResults,
    gearMeshStatsById,
    planetary: planetaryResults,
    outputs: outputResults,
    summary: {
      overallRatio,
      totalInputPowerKW,
      totalOutputPowerKW,
      overallEfficiency,
      totalOutputSplitPct: rawSplitSum
    },
    warnings
  };
}

function computeMeshForces(mesh, driver, driven, driverTorqueNm, driverRPM) {
  const T1 = Math.abs(Number(driverTorqueNm) || 0);
  const d1 = getPitchDiameter(driver);
  const vt = (Math.PI * d1 * Math.abs(driverRPM)) / 60000;

  if (mesh.meshType === 'bevel') {
    const z1 = Math.max(1, Math.abs(Number(driver.teeth) || 19));
    const z2 = Math.max(1, Math.abs(Number(driven.teeth) || 53));
    const sigma = (Number(mesh.shaftAngle || driver.shaftAngle) || 90) * DEG2RAD;
    const delta1 = Math.atan2(Math.sin(sigma), (z2 / z1) + Math.cos(sigma));
    const alphaN = (Number(driver.pressureAngle) || 20) * DEG2RAD;
    const betaM = (Number(driver.spiralAngle) || 0) * DEG2RAD;

    const dm1 = d1 * 0.85;
    const Ft = dm1 > 0 ? (2000 * T1) / dm1 : 0;
    const handSign = driver.hand === 'LH' ? -1 : 1;
    const rotSign = driverRPM >= 0 ? 1 : -1;
    const s = handSign * rotSign;

    const Fr = (Ft / Math.max(0.2, Math.cos(betaM))) * (Math.tan(alphaN) * Math.cos(delta1) - s * Math.sin(betaM) * Math.sin(delta1));
    const Fa = (Ft / Math.max(0.2, Math.cos(betaM))) * (Math.tan(alphaN) * Math.sin(delta1) + s * Math.sin(betaM) * Math.cos(delta1));

    return {
      d1,
      d2: getPitchDiameter(driven),
      coneAngle1Deg: delta1 * RAD2DEG,
      Ft,
      Fr,
      Fa,
      vt
    };
  }

  const alphaN = (Number(driver.pressureAngle) || 20) * DEG2RAD;
  const beta = (Number(driver.helixAngle) || 0) * DEG2RAD;
  const alphaT = Math.atan(Math.tan(alphaN) / Math.max(0.2, Math.cos(beta)));

  const Ft = d1 > 0 ? (2000 * T1) / d1 : 0;
  const Fr = Ft * Math.tan(alphaT);
  const Fa = driver.toothType === 'double_helical' ? 0 : Ft * Math.tan(beta);

  return {
    d1,
    d2: getPitchDiameter(driven),
    Ft,
    Fr,
    Fa,
    vt
  };
}
