/**
 * shaft-engine.js — Detailed Shaft Geometry, DIN 509 Type E/F/G/H Undercuts,
 * Concentric Bores, ISO 6411 Center Drills, and Peterson / DIN 743 Stress Engine.
 */
(function (root) {
  'use strict';

  const MATERIALS = {
    '4140': { name: '4140 Q&T Steel', E: 206000, G: 79200, rho: 7850, Sy: 655, Sut: 950 },
    '4340': { name: '4340 Q&T Steel', E: 206000, G: 79200, rho: 7850, Sy: 860, Sut: 1080 },
    '8620': { name: '8620 Case-Hardened', E: 206000, G: 79200, rho: 7850, Sy: 550, Sut: 850 },
    '1045': { name: '1045 Normalized', E: 206000, G: 79200, rho: 7850, Sy: 415, Sut: 625 }
  };

  /**
   * Compute exact tangent geometry for a parametric turning undercut:
   *   r  = fillet radius (mm)
   *   t1 = radial undercut depth below smaller diameter d1 (mm)
   *   a1 = radial undercut angle from centerline (deg)
   *   t2 = face undercut depth into vertical shoulder face (mm)
   *   a2 = face undercut angle from vertical (deg)
   * Returns tangent points (uT1,vT1), (uT2,vT2), exit lengths f & g, and max insert included angle.
   */
  function computeUndercutGeometry(u) {
    const r = Math.max(0.15, Number(u?.r ?? u?.val) || 1.2);
    const t1 = Math.max(0.05, Number(u?.t1) || 0.4);
    const a1Deg = Math.max(1, Math.min(82, Number(u?.a1) || 17.5));
    const t2 = Math.max(0, Number(u?.t2 ?? 0.3));
    const a2Deg = Math.max(1, Math.min(82, Number(u?.a2) || 17.5));

    const a1 = (a1Deg * Math.PI) / 180;
    const a2 = (a2Deg * Math.PI) / 180;
    const includedAngleDeg = 90 - a1Deg - a2Deg;

    // Circle center tangent to v = -t1 (horizontal) and u = -t2 (vertical)
    const uc = r - t2;
    const vc = r - t1;

    // Tangent point on radial runout line (angle a1 from horizontal)
    const uT1 = uc + r * Math.sin(a1);
    const vT1 = vc - r * Math.cos(a1);
    const f = vT1 < 0 ? uT1 + (-vT1) / Math.tan(a1) : Math.max(uT1, r);

    // Tangent point on face runout line (angle a2 from vertical)
    const uT2 = uc - r * Math.cos(a2);
    const vT2 = vc + r * Math.sin(a2);
    const g = uT2 < 0 ? vT2 + (-uT2) / Math.tan(a2) : Math.max(vT2, r);

    return {
      r, t1, a1Deg, t2, a2Deg,
      includedAngleDeg,
      uc, vc, uT1, vT1, uT2, vT2,
      f, g
    };
  }

  /**
   * Peterson's stress concentration factor Kt for a stepped round shaft with shoulder fillet r.
   */
  function petersonFilletKt(D, d, r) {
    const dSafe = Math.max(4, d);
    const Dsafe = Math.max(dSafe + 0.1, D);
    const rSafe = Math.max(0.2, r);
    const ratioD = Dsafe / dSafe;
    const ratioR = Math.min(0.3, Math.max(0.005, rSafe / dSafe));

    const C_b = 0.90 + 0.14 * Math.min(2.0, ratioD - 1);
    const b_b = 0.18 + 0.10 * Math.min(1.5, ratioD - 1);
    const Ktb = Math.max(1.05, Math.min(4.5, C_b * Math.pow(ratioR, -b_b)));

    const C_t = 0.86 + 0.08 * Math.min(2.0, ratioD - 1);
    const b_t = 0.12 + 0.07 * Math.min(1.5, ratioD - 1);
    const Ktt = Math.max(1.03, Math.min(3.5, C_t * Math.pow(ratioR, -b_t)));

    return { Ktb, Ktt };
  }

  function getInternalBoreAt(bores, totalLen, z) {
    let maxID = 0;
    for (const b of bores || []) {
      const id = Math.max(0, Number(b.id) || 0);
      if (id <= 0) continue;
      if (b.type === 'through') {
        maxID = Math.max(maxID, id);
      } else {
        const depth = Math.max(0, Number(b.depth) || 0);
        if (b.fromEnd === 'right') {
          if (z >= totalLen - depth - 1e-6) maxID = Math.max(maxID, id);
        } else {
          if (z <= depth + 1e-6) maxID = Math.max(maxID, id);
        }
      }
    }
    return maxID;
  }

  function sampleLoadAt(feaStations, z, fallbackM = 120, fallbackT = 280) {
    if (!Array.isArray(feaStations) || feaStations.length === 0) {
      return { M_Nm: fallbackM, T_Nm: fallbackT };
    }
    let best = feaStations[0];
    let bestDist = Infinity;
    for (const st of feaStations) {
      const dist = Math.abs(st.z - z);
      if (dist < bestDist) {
        bestDist = dist;
        best = st;
      }
    }
    return { M_Nm: Math.abs(best.M_Nm || 0), T_Nm: Math.abs(best.T_Nm || 0) };
  }

  function evaluateShaft(state) {
    const segs = state.segments || [];
    const bores = state.bores || [];
    const mat = MATERIALS[state.materialId] || MATERIALS['4140'];
    const totalLen = segs.reduce((s, x) => s + Math.max(1, Number(x.length) || 0), 0);

    let extVolMm3 = 0;
    let boreVolMm3 = 0;
    let zAcc = 0;
    const syncedSegments = [];

    for (const seg of segs) {
      const L = Math.max(1, Number(seg.length) || 40);
      const od = Math.max(6, Number(seg.od) || 40);
      const zMid = zAcc + L / 2;
      const effID = Math.min(od - 4, getInternalBoreAt(bores, totalLen, zMid));
      extVolMm3 += (Math.PI / 4) * od * od * L;
      boreVolMm3 += (Math.PI / 4) * effID * effID * L;

      syncedSegments.push({
        ...seg,
        length: L,
        od,
        idBore: Number(effID.toFixed(2))
      });
      zAcc += L;
    }

    const netVolMm3 = Math.max(1, extVolMm3 - boreVolMm3);
    const massKg = (netVolMm3 * 1e-9) * mat.rho;

    const steps = [];
    let minSy = Infinity;
    let minSf = Infinity;
    let peakStressMPa = 0;
    const sigmaD = 0.45 * mat.Sut * 0.85 * 0.88;

    let zStep = 0;
    for (let i = 0; i < segs.length - 1; i += 1) {
      const sL = segs[i];
      const sR = segs[i + 1];
      zStep += Math.max(1, Number(sL.length) || 0);

      const dL = Math.max(6, Number(sL.isIntegral ? (sL.rootDia || sL.od) : sL.od) || 40);
      const dR = Math.max(6, Number(sR.isIntegral ? (sR.rootDia || sR.od) : sR.od) || 40);
      if (Math.abs(dL - dR) < 0.2) continue;

      const D = Math.max(dL, dR);
      const d = Math.min(dL, dR);
      const smallSide = dL < dR ? sL : sR;
      const sideKey = dL < dR ? 'right' : 'left';
      const edgeType = smallSide[`${sideKey}Edge`] || 'fillet';
      const edgeVal = Number(smallSide[`${sideKey}Val`]) || 2.0;
      const edgeUnd = smallSide[`${sideKey}Undercut`];

      const isUndercut = edgeType === 'undercut' || String(edgeType).startsWith('din509_');
      const undGeom = isUndercut ? computeUndercutGeometry({ r: edgeVal, ...(edgeUnd || {}) }) : null;
      const dEff = undGeom ? Math.max(4, d - 2 * undGeom.t1) : d;
      const rFillet = undGeom
        ? undGeom.r
        : (edgeType === 'fillet' ? Math.max(0.3, edgeVal) : 0.4);

      const featureLabel = undGeom
        ? `Undercut (${undGeom.includedAngleDeg.toFixed(0)}°)`
        : (edgeType === 'fillet' ? 'Fillet' : edgeType === 'chamfer' ? 'Chamfer' : 'Sharp');

      const effID = Math.min(dEff - 4, getInternalBoreAt(bores, totalLen, zStep));
      const { Ktb, Ktt } = petersonFilletKt(D, dEff, rFillet);

      const q = 1 / (1 + Math.sqrt(0.06 / Math.max(0.2, rFillet)));
      const Kfb = 1 + q * (Ktb - 1);
      const Kft = 1 + q * (Ktt - 1);

      const { M_Nm, T_Nm } = sampleLoadAt(state.feaStations, zStep);
      const I = (Math.PI / 64) * (Math.pow(dEff, 4) - Math.pow(effID, 4));
      const J = 2 * I;
      const sigmaB_nom = ((M_Nm * 1000) * (dEff / 2)) / I;
      const tauT_nom = ((T_Nm * 1000) * (dEff / 2)) / J;

      const sigmaPeak = Math.sqrt(Math.pow(Ktb * sigmaB_nom, 2) + 3 * Math.pow(Ktt * tauT_nom, 2));
      const sigmaAlt = Kfb * sigmaB_nom;
      const tauMean = Kft * tauT_nom;

      const S_yield = sigmaPeak > 1e-3 ? mat.Sy / sigmaPeak : 99.9;
      const invSf = (sigmaAlt / sigmaD) + (Math.sqrt(3) * tauMean / mat.Sut);
      const S_fatigue = invSf > 1e-6 ? 1 / invSf : 99.9;

      peakStressMPa = Math.max(peakStressMPa, sigmaPeak);
      minSy = Math.min(minSy, S_yield);
      minSf = Math.min(minSf, S_fatigue);

      steps.push({
        z: zStep,
        featureLabel,
        D,
        d: dEff,
        rFillet,
        Ktb,
        Ktt,
        M_Nm,
        T_Nm,
        sigmaPeak,
        S_yield: Math.min(99.9, S_yield),
        S_fatigue: Math.min(99.9, S_fatigue)
      });
    }

    return {
      totalLen,
      massKg,
      material: mat,
      syncedSegments,
      steps,
      peakStressMPa,
      minSy: Number.isFinite(minSy) ? Math.min(99.9, minSy) : 99.9,
      minSf: Number.isFinite(minSf) ? Math.min(99.9, minSf) : 99.9
    };
  }

  function copyEdge(src, side, fallback = { edge: 'none', val: 0, angle: 45, undercut: null }) {
    if (!src) return { ...fallback };
    return {
      edge: src[`${side}Edge`] || fallback.edge,
      val: Number(src[`${side}Val`] ?? fallback.val),
      angle: Number(src[`${side}Angle`] ?? fallback.angle),
      undercut: src[`${side}Undercut`] ? JSON.parse(JSON.stringify(src[`${side}Undercut`])) : (fallback.undercut || null)
    };
  }

  function applyEdge(dst, side, cfg) {
    dst[`${side}Edge`] = cfg.edge || 'none';
    dst[`${side}Val`] = Number(cfg.val) || 0;
    dst[`${side}Angle`] = Number(cfg.angle ?? 45);
    if (cfg.undercut) dst[`${side}Undercut`] = JSON.parse(JSON.stringify(cfg.undercut));
    else delete dst[`${side}Undercut`];
  }

  /**
   * Splice non-straddling integral component blanks (e.g. integral gears) into base shaft segments.
   * Each integral blank lies wholly inside one base segment, so its 4 corners (blankLeft, blankRight,
   * hostLeft, hostRight) belong cleanly to the integral feature and survive gear dimension updates.
   */
  function mergeIntegralFeatures(baseSegments, integralFeatures, savedIntegralEdges = {}) {
    const validFeats = (integralFeatures || [])
      .filter((f) => f && !f.straddlesStep && Number(f.length) > 0.5 && Number(f.od) > 6)
      .sort((a, b) => a.zStart - b.zStart);

    if (validFeats.length === 0) {
      return (baseSegments || []).map((s, idx) => ({ ...JSON.parse(JSON.stringify(s)), _baseIdx: idx }));
    }

    const out = [];
    let zCursor = 0;

    for (let bIdx = 0; bIdx < (baseSegments || []).length; bIdx += 1) {
      const seg = baseSegments[bIdx];
      const segL = Math.max(1, Number(seg.length) || 40);
      const segStart = zCursor;
      const segEnd = zCursor + segL;
      zCursor = segEnd;

      // Collect integral features wholly inside this base segment
      const inside = validFeats.filter(
        (f) => f.zStart >= segStart - 0.5 && f.zEnd <= segEnd + 0.5
      );

      if (inside.length === 0) {
        out.push({ ...JSON.parse(JSON.stringify(seg)), _baseIdx: bIdx });
        continue;
      }

      const segLeftCfg = copyEdge(seg, 'left');
      const segRightCfg = copyEdge(seg, 'right');
      let pos = segStart;

      for (let k = 0; k < inside.length; k += 1) {
        const f = inside[k];
        const fStart = Math.max(pos, Math.min(segEnd, f.zStart));
        const fEnd = Math.max(fStart + 1, Math.min(segEnd, f.zEnd));
        const saved = savedIntegralEdges?.[f.elementId] || {};

        const hostLeftCfg = saved.hostLeft || { edge: 'fillet', val: 2.0, angle: 45, undercut: null };
        const blankLeftCfg = saved.blankLeft || { edge: 'chamfer', val: 1.5, angle: 45, undercut: null };
        const blankRightCfg = saved.blankRight || { edge: 'chamfer', val: 1.5, angle: 45, undercut: null };

        // Left host stub before this integral blank
        const leftStubLen = fStart - pos;
        if (leftStubLen > 0.5) {
          const stub = {
            id: seg.id,
            length: Number(leftStubLen.toFixed(3)),
            od: Number(seg.od) || 40,
            idBore: Number(seg.idBore) || 0,
            _baseIdx: bIdx,
            _hostStubOf: f.elementId,
            _hostSide: 'left'
          };
          applyEdge(stub, 'left', k === 0 ? segLeftCfg : (savedIntegralEdges?.[inside[k - 1].elementId]?.hostRight || { edge: 'fillet', val: 2.0, angle: 45, undercut: null }));
          applyEdge(stub, 'right', hostLeftCfg);
          out.push(stub);
        } else if (out.length > 0 && k > 0) {
          // Adjacent integral blanks touching directly
        }

        // Integral Blank segment itself
        const blankSeg = {
          length: Number((fEnd - fStart).toFixed(3)),
          od: Number(f.od),
          rootDia: Number(f.rootDia) || Number(f.od),
          hostOd: Number(seg.od) || 40,
          idBore: Number(seg.idBore) || 0,
          isIntegral: true,
          integralElementId: f.elementId,
          integralCode: f.code || '',
          integralName: f.name || 'Integral Blank',
          _baseIdx: bIdx
        };
        applyEdge(blankSeg, 'left', blankLeftCfg);
        applyEdge(blankSeg, 'right', blankRightCfg);
        out.push(blankSeg);

        pos = fEnd;
      }

      // Trailing right host stub after the last integral blank in this segment
      const rightStubLen = segEnd - pos;
      if (rightStubLen > 0.5) {
        const lastFeat = inside[inside.length - 1];
        const savedLast = savedIntegralEdges?.[lastFeat.elementId] || {};
        const hostRightCfg = savedLast.hostRight || { edge: 'fillet', val: 2.0, angle: 45, undercut: null };
        const stub = {
          id: seg.id,
          length: Number(rightStubLen.toFixed(3)),
          od: Number(seg.od) || 40,
          idBore: Number(seg.idBore) || 0,
          _baseIdx: bIdx,
          _hostStubOf: lastFeat.elementId,
          _hostSide: 'right'
        };
        applyEdge(stub, 'left', hostRightCfg);
        applyEdge(stub, 'right', segRightCfg);
        out.push(stub);
      }
    }

    return out;
  }

  /**
   * Extract clean base shaft segments (without integral gear blanks) and a map of
   * per-integral-component edge configs (blankLeft, blankRight, hostLeft, hostRight)
   * so committing back to Gearbox Studio never turns the 2D shaft into a gear-OD step.
   */
  function extractBaseSegmentsAndIntegralEdges(mergedSegments, prevIntegralEdges = {}) {
    const integralEdgesById = JSON.parse(JSON.stringify(prevIntegralEdges || {}));
    const baseGroups = new Map(); // _baseIdx -> array of segments

    const segs = mergedSegments || [];
    for (let i = 0; i < segs.length; i += 1) {
      const s = segs[i];
      if (s.isIntegral && s.integralElementId) {
        const eid = s.integralElementId;
        const entry = integralEdgesById[eid] || {};
        entry.blankLeft = copyEdge(s, 'left');
        entry.blankRight = copyEdge(s, 'right');
        const prev = segs[i - 1];
        const next = segs[i + 1];
        if (prev && !prev.isIntegral && prev._baseIdx === s._baseIdx) {
          entry.hostLeft = copyEdge(prev, 'right');
        }
        if (next && !next.isIntegral && next._baseIdx === s._baseIdx) {
          entry.hostRight = copyEdge(next, 'left');
        }
        integralEdgesById[eid] = entry;
      }

      const key = s._baseIdx !== undefined ? `b:${s._baseIdx}` : `u:${i}`;
      if (!baseGroups.has(key)) baseGroups.set(key, []);
      baseGroups.get(key).push(s);
    }

    const baseSegments = [];
    for (const group of baseGroups.values()) {
      const totalL = group.reduce((sum, x) => sum + Math.max(1, Number(x.length) || 0), 0);
      const first = group[0];
      const last = group[group.length - 1];
      const host = group.find((x) => !x.isIntegral) || first;
      const baseSeg = {
        id: host.id,
        length: Number(totalL.toFixed(3)),
        od: Number(host.isIntegral ? (host.hostOd || host.od) : host.od) || 40,
        idBore: Number(host.idBore) || 0
      };
      applyEdge(baseSeg, 'left', copyEdge(first, 'left'));
      applyEdge(baseSeg, 'right', copyEdge(last, 'right'));
      baseSegments.push(baseSeg);
    }

    return { baseSegments, integralEdgesById };
  }

  root.ShaftEngine = {
    MATERIALS,
    computeUndercutGeometry,
    petersonFilletKt,
    getInternalBoreAt,
    mergeIntegralFeatures,
    extractBaseSegmentsAndIntegralEdges,
    evaluateShaft
  };
})(window);
