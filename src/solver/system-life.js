/**
 * system-life.js — ISO 281 Bearing Life & Weibull Gearbox System Life Solver (with Load Spectrum).
 *
 * Combines:
 *  - FEA-solved bearing reactions (Rr, Ra)
 *  - Synced ISO 281 intrinsic dynamic rating C (or preliminary bore/OD/type estimate when unsynced)
 *  - Optional global Load Spectrum bins (Palmgren-Miner cumulative damage)
 *  - Weibull product law for overall Gearbox Bearing System Life:
 *        L10_sys = ( sum( L10_i^(-e) ) )^(-1/e)
 */

import { getBearingRelativeRPM } from '../model/schema.js';

/**
 * Estimate basic dynamic load rating C (N) when the user hasn't yet opened and synced
 * the detailed Bearing Calculator for this bearing.
 */
function estimateDynamicC(brg) {
  if (Number.isFinite(brg.ratings?.C_N) && brg.ratings.C_N > 0) {
    return { C_N: brg.ratings.C_N, isEstimated: false };
  }
  const d = Math.max(10, Number(brg.bore) || 40);
  const D = Math.max(d + 12, Number(brg.od) || d * 2.1);
  const B = Math.max(8, Number(brg.width) || 22);
  const isRoller = ['tapered_roller', 'cylindrical_roller', 'spherical_roller'].includes(brg.bearingType);
  // Empirical catalog scaling (e.g., 6208 d=40,D=80,B=18 -> ~30 kN; 30210 d=50,D=90,B=22 -> ~75 kN)
  const C_N = isRoller
    ? 68000 * Math.pow((D - d) / 40, 1.15) * Math.pow(B / 22, 0.78) * Math.pow((D + d) / 140, 0.65)
    : 32000 * Math.pow((D - d) / 40, 1.25) * Math.pow((D + d) / 120, 0.6);
  return { C_N: Math.max(2000, C_N), isEstimated: true };
}

/**
 * Compute ISO 281 equivalent dynamic load P (N) and life L10h (hours) for one bearing.
 */
function computeBearingLife(brg, feaBrg, speedRPM, { useLoadSpectrum = false, loadSpectrum = [], applicationFactor = 1.0 } = {}) {
  const { C_N, isEstimated } = estimateDynamicC(brg);
  const isRoller = ['tapered_roller', 'cylindrical_roller', 'spherical_roller'].includes(brg.bearingType);
  const pExp = isRoller ? (10 / 3) : 3.0;
  const nAbs = Math.abs(Number(speedRPM) || 0);
  const ka = Math.max(1.0, Number(applicationFactor) || 1.0);

  if (nAbs < 1e-3) {
    return {
      elementId: brg.id,
      name: brg.name,
      C_N,
      isEstimated,
      P_N: feaBrg.Rr,
      L10h: Infinity,
      weibullSlope: isRoller ? (9 / 8) : (10 / 9)
    };
  }

  // Simplified ISO 281 X/Y factors for combined radial + axial load
  const calcP = (Fr, Fa) => {
    const ratio = Fr > 1e-6 ? Fa / Fr : 99;
    if (brg.bearingType === 'cylindrical_roller' || brg.arrangement === 'floating') {
      return Math.max(10, Fr);
    }
    if (brg.bearingType === 'tapered_roller' || brg.bearingType === 'angular_contact') {
      const e = 0.4;
      const Y = 1.5;
      return Math.max(10, ratio <= e ? Fr : 0.4 * Fr + Y * Fa);
    }
    // Deep groove / spherical
    const e = 0.28;
    const Y = 1.6;
    return Math.max(10, ratio <= e ? Fr : 0.56 * Fr + Y * Fa);
  };

  let L10h;
  let P_eq;

  if (useLoadSpectrum && Array.isArray(loadSpectrum) && loadSpectrum.length > 0) {
    // Palmgren-Miner cumulative damage across load spectrum bins (K_A = 1.0 per ISO 6336-6)
    let damageRatePerHr = 0;
    let totalFrac = 0;
    let weightedP = 0;
    for (const bin of loadSpectrum) {
      const f = Math.max(0, Number(bin.frequency) || 0);
      const tf = Math.max(0, Number(bin.torqueFactor) || 0);
      const sf = Math.max(0, Number(bin.speedFactor) || 0);
      if (f <= 0 || sf <= 0) continue;
      totalFrac += f;
      const Pbin = calcP(feaBrg.Rr * tf, feaBrg.Ra * tf);
      const nBin = nAbs * sf;
      const L10hBin = (1e6 / (60 * nBin)) * Math.pow(C_N / Pbin, pExp);
      damageRatePerHr += f / Math.max(1e-6, L10hBin);
      weightedP += f * Pbin;
    }
    if (totalFrac > 1e-6 && damageRatePerHr > 1e-12) {
      L10h = totalFrac / damageRatePerHr;
      P_eq = weightedP / totalFrac;
    } else {
      P_eq = calcP(feaBrg.Rr, feaBrg.Ra);
      L10h = (1e6 / (60 * nAbs)) * Math.pow(C_N / P_eq, pExp);
    }
  } else {
    P_eq = calcP(feaBrg.Rr * ka, feaBrg.Ra * ka);
    L10h = (1e6 / (60 * nAbs)) * Math.pow(C_N / P_eq, pExp);
  }

  return {
    elementId: brg.id,
    name: brg.name,
    C_N,
    isEstimated,
    P_N: P_eq,
    L10h: Math.min(1e8, L10h),
    weibullSlope: isRoller ? (9 / 8) : (10 / 9)
  };
}

/**
 * Compute per-bearing life and overall Gearbox Bearing System Life L10_sys (Weibull product law).
 */
export function solveSystemLife(project, kinematics, feaResults) {
  const elementsById = new Map((project.elements || []).map((e) => [e.id, e]));
  const useLoadSpectrum = Boolean(project.useLoadSpectrum);
  const spectrum = project.loadSpectrum || [];
  const applicationFactor = Math.max(1.0, Number(project.applicationFactor) || 1.0);
  const bearingLives = [];
  const bearingLivesById = new Map();

  // Mixed Weibull slope e = 10/9 (conservative ISO 281 system standard)
  const eSys = 10 / 9;
  let invSum = 0;
  let minL10h = Infinity;
  let criticalBearing = null;

  for (const feaBrg of feaResults.bearings || []) {
    const brgEl = elementsById.get(feaBrg.elementId);
    if (!brgEl) continue;
    const rpm = getBearingRelativeRPM(brgEl, project, kinematics);

    // Multiply planet-pin bearing count by N_p for Weibull system reliability
    let multiplicity = 1;
    for (const st of project.planetaryStages || []) {
      if (st.planetPinShaftId === feaBrg.shaftId) {
        multiplicity = Math.max(1, Number(st.numPlanets) || 3);
      }
    }

    const life = computeBearingLife(brgEl, feaBrg, rpm, {
      useLoadSpectrum,
      loadSpectrum: spectrum,
      applicationFactor
    });
    life.multiplicity = multiplicity;
    bearingLives.push(life);
    bearingLivesById.set(life.elementId, life);

    if (Number.isFinite(life.L10h) && life.L10h > 0) {
      invSum += multiplicity * Math.pow(life.L10h, -eSys);
      if (life.L10h < minL10h) {
        minL10h = life.L10h;
        criticalBearing = life.name;
      }
    }
  }

  const systemL10h = invSum > 1e-18 ? Math.pow(invSum, -1 / eSys) : null;

  return {
    bearings: bearingLives,
    bearingLivesById,
    systemL10h,
    minBearingL10h: Number.isFinite(minL10h) ? minL10h : null,
    criticalBearing,
    dutyMode: useLoadSpectrum && spectrum.length > 0 ? 'spectrum' : 'ka',
    applicationFactor
  };
}
