/**
 * joint-engine.js — Pure Engineering Calculation Engine for Shaft–Hub Connections:
 *   1. Parallel Keyways (DIN 6885-A / ISO 2491 / DIN 6892)
 *   2. Involute Splines (DIN 5480 / ISO 4156 / DIN 5466 / SAE)
 *
 * Canonical SI units: mm, N, N·m, MPa.
 */
(function (root) {
  'use strict';

  // Official DIN 6885-A / ISO 2491 parallel key table: [dMin, dMax, b, h, t1_shaft, t2_hub, rMax]
  const DIN_6885_TABLE = [
    [6, 8, 2, 2, 1.2, 1.0, 0.16],
    [8, 10, 3, 3, 1.8, 1.4, 0.16],
    [10, 12, 4, 4, 2.5, 1.8, 0.16],
    [12, 17, 5, 5, 3.0, 2.3, 0.25],
    [17, 22, 6, 6, 3.5, 2.8, 0.25],
    [22, 30, 8, 7, 4.0, 3.3, 0.25],
    [30, 38, 10, 8, 5.0, 3.3, 0.40],
    [38, 44, 12, 8, 5.0, 3.3, 0.40],
    [44, 50, 14, 9, 5.5, 3.8, 0.40],
    [50, 58, 16, 10, 6.0, 4.3, 0.40],
    [58, 65, 18, 11, 7.0, 4.4, 0.40],
    [65, 75, 20, 12, 7.5, 4.9, 0.60],
    [75, 85, 22, 14, 9.0, 5.4, 0.60],
    [85, 95, 25, 14, 9.0, 5.4, 0.60],
    [95, 110, 28, 16, 10.0, 6.4, 0.60],
    [110, 130, 32, 18, 11.0, 7.4, 0.60],
    [130, 150, 36, 20, 12.0, 8.4, 1.00],
    [150, 170, 40, 22, 13.0, 9.4, 1.00],
    [170, 200, 45, 25, 15.0, 10.4, 1.00],
    [200, 230, 50, 28, 17.0, 11.4, 1.00],
    [230, 260, 56, 32, 20.0, 12.4, 1.60],
    [260, 290, 63, 32, 20.0, 12.4, 1.60],
    [290, 330, 70, 36, 22.0, 14.4, 1.60],
    [330, 380, 80, 40, 25.0, 15.4, 2.50],
    [380, 440, 90, 45, 28.0, 17.4, 2.50],
    [440, 500, 100, 50, 31.0, 19.5, 2.50]
  ];

  const MATERIALS = {
    '1045': { name: '1045 / C45 Normalized Steel', Sy: 415, pAllow: 220 },
    '4140': { name: '4140 / 42CrMo4 Q&T Steel', Sy: 655, pAllow: 360 },
    '4340': { name: '4340 / 34CrNiMo6 Q&T Steel', Sy: 860, pAllow: 440 },
    '8620': { name: '8620 / 18CrNiMo7-6 Case-Hard.', Sy: 550, pAllow: 520 },
    'key_c45k': { name: 'C45K Key Steel (DIN 6880)', Sy: 490, pAllow: 280 },
    'cast_iron': { name: 'GGG-60 / Ductile Iron Hub', Sy: 370, pAllow: 180 }
  };

  function lookupDIN6885(shaftDia) {
    const d = Math.max(6, Number(shaftDia) || 40);
    for (const row of DIN_6885_TABLE) {
      if (d > row[0] - 1e-6 && d <= row[1] + 1e-6) {
        return { b: row[2], h: row[3], t1: row[4], t2: row[5], r: row[6] };
      }
    }
    const last = DIN_6885_TABLE[DIN_6885_TABLE.length - 1];
    return { b: last[2], h: last[3], t1: last[4], t2: last[5], r: last[6] };
  }

  /**
   * Analyze a DIN 6885 / DIN 6892 parallel keyway connection.
   */
  function analyzeKeyway(params) {
    const d = Math.max(6, Number(params.shaftDia) || 40);
    const hubOD = Math.max(d + 10, Number(params.hubOD) || d * 1.8);
    const b = Math.max(1, Number(params.b) || 12);
    const h = Math.max(1, Number(params.h) || 8);
    const t1 = Math.max(0.5, Number(params.t1) || 5.0);
    const t2 = Math.max(0.5, Number(params.t2) || 3.3);
    const L = Math.max(b + 2, Number(params.length) || 40);
    const form = params.form || 'A'; // 'A' rounded ends (Leff = L - b), 'B' square ends (Leff = L)
    const numKeys = Math.max(1, Math.min(2, Math.round(Number(params.numKeys) || 1)));
    const torqueNm = Math.abs(Number(params.torqueNm) || 0);
    const KA = Math.max(1.0, Number(params.KA) || 1.0);
    const Tdesign = torqueNm * KA;

    const matShaft = MATERIALS[params.shaftMat] || MATERIALS['4140'];
    const matHub = MATERIALS[params.hubMat] || MATERIALS['4140'];
    const matKey = MATERIALS[params.keyMat] || MATERIALS['key_c45k'];

    // DIN 6892 load sharing factor for 2 keys at 180° is 0.75 (effective = 1.5 keys)
    const phi = numKeys === 2 ? 0.75 : 1.0;
    const Leff = Math.max(2, form === 'A' ? (L - b) : L);
    const Ft = (2000 * Tdesign) / d; // N

    // 1. Key shear stress
    const tauKey = Ft / (numKeys * phi * b * Leff);
    const tauAllowKey = 0.577 * matKey.Sy;
    const sfShear = tauKey > 1e-6 ? tauAllowKey / tauKey : Infinity;

    // 2. Flank bearing pressures (shaft groove side & hub groove side)
    const pShaft = Ft / (numKeys * phi * t1 * Leff);
    const pHub = Ft / (numKeys * phi * t2 * Leff);
    const sfShaftBear = pShaft > 1e-6 ? Math.min(matShaft.pAllow, matKey.pAllow) / pShaft : Infinity;
    const sfHubBear = pHub > 1e-6 ? Math.min(matHub.pAllow, matKey.pAllow) / pHub : Infinity;
    const sfBearing = Math.min(sfShaftBear, sfHubBear);

    // 3. Net-section shaft torsional stress at root diameter d_eff = d - t1
    const dEff = Math.max(2, d - t1);
    const tauShaft = (16000 * Tdesign) / (Math.PI * Math.pow(dEff, 3));
    const sfShaft = tauShaft > 1e-6 ? (0.577 * matShaft.Sy) / tauShaft : Infinity;

    const minSF = Math.min(sfShear, sfBearing, sfShaft);

    const warnings = [];
    if (Leff / d > 1.5) warnings.push(`Effective key length L_eff/d = ${(Leff / d).toFixed(2)} > 1.5 (DIN 6892 recommends L_eff ≤ 1.5·d due to axial load non-uniformity).`);
    if (sfBearing < 1.5) warnings.push(`Flank bearing safety factor (${sfBearing.toFixed(2)}) is below recommended 1.5 — increase key length, add a 2nd key, or switch to an involute spline.`);
    if (sfShear < 1.5) warnings.push(`Key shear safety factor (${sfShear.toFixed(2)}) is below recommended 1.5.`);

    return {
      mode: 'keyway',
      d,
      hubOD,
      b,
      h,
      t1,
      t2,
      L,
      Leff,
      numKeys,
      phi,
      Tdesign,
      Ft,
      tauKey,
      pShaft,
      pHub,
      tauShaft,
      sfShear,
      sfShaftBear,
      sfHubBear,
      sfBearing,
      sfShaft,
      minSF,
      warnings
    };
  }

  /**
   * Analyze a DIN 5480 / ISO 4156 / SAE involute spline connection.
   */
  function analyzeSpline(params) {
    const m = Math.max(0.5, Number(params.module) || 2.0);
    const z = Math.max(6, Math.round(Number(params.teeth) || 18));
    const alphaDeg = Number(params.pressureAngle) || 30;
    const L = Math.max(4, Number(params.length) || 30);
    const Klambda = Math.max(1.0, Number(params.Klambda) || 1.25); // Axial/misalignment load distribution factor
    const torqueNm = Math.abs(Number(params.torqueNm) || 0);
    const KA = Math.max(1.0, Number(params.KA) || 1.0);
    const Tdesign = torqueNm * KA;

    const matShaft = MATERIALS[params.shaftMat] || MATERIALS['4140'];
    const matHub = MATERIALS[params.hubMat] || MATERIALS['4140'];

    // DIN 5480 / ISO 4156 standard proportions
    const dPitch = m * z;
    const dMajor = dPitch + (alphaDeg <= 30 ? 0.9 : alphaDeg <= 37.5 ? 0.8 : 0.7) * m;
    const dMinor = Math.max(4, dPitch - (alphaDeg <= 30 ? 1.2 : alphaDeg <= 37.5 ? 1.1 : 1.0) * m);
    const hubOD = Math.max(dMajor + 10, Number(params.hubOD) || dMajor * 1.55);

    // Effective active flank height h_w (DIN 5466 / ISO 4156)
    const hw = (alphaDeg <= 30 ? 0.9 : alphaDeg <= 37.5 ? 0.7 : 0.6) * m;
    const sPitch = (Math.PI * m) / 2;
    const zEff = 0.75 * z; // Per DIN 5466 / Dudley: 75% of teeth share load simultaneously

    const FtTotal = (2000 * Tdesign) / dPitch;

    // 1. Flank compressive bearing stress
    const sigmaFlank = (FtTotal * Klambda) / (zEff * hw * L);
    const pAllow = Math.min(matShaft.pAllow, matHub.pAllow);
    const sfBearing = sigmaFlank > 1e-6 ? pAllow / sigmaFlank : Infinity;

    // 2. Tooth shear stress at pitch cylinder
    const tauTooth = (FtTotal * Klambda) / (zEff * sPitch * L);
    const tauAllowTooth = 0.577 * Math.min(matShaft.Sy, matHub.Sy);
    const sfShear = tauTooth > 1e-6 ? tauAllowTooth / tauTooth : Infinity;

    // 3. Shaft minor-diameter torsional shear stress
    const tauShaft = (16000 * Tdesign) / (Math.PI * Math.pow(dMinor, 3));
    const sfShaft = tauShaft > 1e-6 ? (0.577 * matShaft.Sy) / tauShaft : Infinity;

    const minSF = Math.min(sfBearing, sfShear, sfShaft);

    const warnings = [];
    if (L / dPitch > 1.25) warnings.push(`Engagement ratio L/d = ${(L / dPitch).toFixed(2)} > 1.25 (longer splines suffer axial twist concentration per DIN 5466).`);
    if (sfBearing < 1.5) warnings.push(`Spline flank bearing safety factor (${sfBearing.toFixed(2)}) is below 1.5 — increase module, tooth count, or engagement length.`);
    if (sfShear < 1.5) warnings.push(`Spline tooth shear safety factor (${sfShear.toFixed(2)}) is below 1.5.`);

    return {
      mode: 'spline',
      m,
      z,
      alphaDeg,
      dPitch,
      dMajor,
      dMinor,
      hubOD,
      hw,
      sPitch,
      zEff,
      L,
      Klambda,
      Tdesign,
      FtTotal,
      sigmaFlank,
      tauTooth,
      tauShaft,
      sfBearing,
      sfShear,
      sfShaft,
      minSF,
      warnings
    };
  }

  root.JointEngine = {
    DIN_6885_TABLE,
    MATERIALS,
    lookupDIN6885,
    analyzeKeyway,
    analyzeSpline
  };
})(typeof window !== 'undefined' ? window : globalThis);
