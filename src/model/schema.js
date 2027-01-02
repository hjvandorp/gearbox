/**
 * schema.js — Canonical SI Metric .gbx Data Model, Unit Formatters & Element Factories.
 *
 * Canonical SI units stored internally:
 *   Length / Diameter / Position : mm
 *   Force                        : N
 *   Torque                       : N·m
 *   Power                        : kW
 *   Speed                        : rpm
 *   Angle                        : deg
 *   Velocity                     : m/s
 *   Stress / Modulus             : MPa
 */

export const GBX_SCHEMA_VERSION = 'gbx-1.0';

let _uidCounter = 1;
export function nextId(prefix = 'id') {
  _uidCounter += 1;
  return `${prefix}_${Date.now().toString(36)}_${_uidCounter.toString(36)}`;
}

export const UNIT_SYSTEMS = {
  metric: {
    label: 'SI Metric',
    length: { label: 'mm', fromSI: (v) => v, toSI: (v) => v, decimals: 1 },
    microLength: { label: 'µm', fromSI: (v) => v, toSI: (v) => v, decimals: 1 },
    force: { label: 'N', fromSI: (v) => v, toSI: (v) => v, decimals: 0 },
    forceShort: { label: 'kN', fromSI: (v) => v / 1000, toSI: (v) => v * 1000, decimals: 1 },
    torque: { label: 'N·m', fromSI: (v) => v, toSI: (v) => v, decimals: 1 },
    power: { label: 'kW', fromSI: (v) => v, toSI: (v) => v, decimals: 2 },
    speed: { label: 'rpm', fromSI: (v) => v, toSI: (v) => v, decimals: 1 },
    velocity: { label: 'm/s', fromSI: (v) => v, toSI: (v) => v, decimals: 2 },
    stress: { label: 'MPa', fromSI: (v) => v, toSI: (v) => v, decimals: 1 },
    angle: { label: '°', fromSI: (v) => v, toSI: (v) => v, decimals: 1 }
  },
  imperial: {
    label: 'US Customary',
    length: { label: 'in', fromSI: (v) => v / 25.4, toSI: (v) => v * 25.4, decimals: 3 },
    microLength: { label: 'mil', fromSI: (v) => v / 25.4, toSI: (v) => v * 25.4, decimals: 2 },
    force: { label: 'lbf', fromSI: (v) => v / 4.4482216, toSI: (v) => v * 4.4482216, decimals: 0 },
    forceShort: { label: 'lbf', fromSI: (v) => v / 4.4482216, toSI: (v) => v * 4.4482216, decimals: 0 },
    torque: { label: 'lb·ft', fromSI: (v) => v / 1.3558179, toSI: (v) => v * 1.3558179, decimals: 1 },
    power: { label: 'hp', fromSI: (v) => v / 0.74569987, toSI: (v) => v * 0.74569987, decimals: 2 },
    speed: { label: 'rpm', fromSI: (v) => v, toSI: (v) => v, decimals: 1 },
    velocity: { label: 'ft/min', fromSI: (v) => v * 196.85039, toSI: (v) => v / 196.85039, decimals: 0 },
    stress: { label: 'ksi', fromSI: (v) => v / 6.894757, toSI: (v) => v * 6.894757, decimals: 2 },
    angle: { label: '°', fromSI: (v) => v, toSI: (v) => v, decimals: 1 }
  }
};

export function formatQty(valueSI, quantity, unitSystem = 'metric') {
  if (!Number.isFinite(valueSI)) return '—';
  const spec = UNIT_SYSTEMS[unitSystem]?.[quantity] || UNIT_SYSTEMS.metric[quantity];
  if (!spec) return String(valueSI);
  const converted = spec.fromSI(valueSI);
  return `${converted.toFixed(spec.decimals)} ${spec.label}`;
}

export function createShaft({
  id = nextId('shaft'),
  name = 'New Shaft',
  role = 'fixed_axis', // 'fixed_axis' | 'coaxial_sun' | 'coaxial_carrier' | 'coaxial_ring' | 'planet_pin'
  orientation = 'horizontal', // 'horizontal' | 'vertical'
  angle2D = null, // arbitrary 2D schematic orientation angle in degrees (0°=Right, 90°=Down, 180°=Left, 270°=Up)
  x = 120,
  y = 200,
  angleDeg = undefined, // 3D azimuth angle (deg) in transverse plane (horizontal: around parent; vertical bevel: 90°=Top, 0°=Front/+Z, 180°=Rear/-Z)
  length = 260,
  segments = null,
  material = { name: '4140 Steel', E: 206000, G: 79200, rho: 7850 }
} = {}) {
  const resolvedAngle2D = Number.isFinite(Number(angle2D)) && angle2D !== null
    ? Number(angle2D)
    : (orientation === 'vertical' ? 90 : 0);
  const resolvedAngleDeg = Number.isFinite(Number(angleDeg)) && angleDeg !== null
    ? Number(angleDeg)
    : (orientation === 'vertical' ? 90 : 270);
  return {
    id,
    name,
    role,
    orientation,
    angle2D: resolvedAngle2D,
    x, // 2D schematic start X (mm)
    y, // 2D schematic centerline Y (mm)
    angleDeg: resolvedAngleDeg,
    length,
    segments: segments || [
      { id: nextId('seg'), length: Math.round(length * 0.25), od: 40, idBore: 0 },
      { id: nextId('seg'), length: Math.round(length * 0.5), od: 50, idBore: 0 },
      { id: nextId('seg'), length: Math.round(length * 0.25), od: 40, idBore: 0 }
    ],
    material
  };
}

export function getShaftAngle2D(shaft) {
  if (!shaft) return 0;
  if (Number.isFinite(Number(shaft.angle2D))) return Number(shaft.angle2D);
  return shaft.orientation === 'vertical' ? 90 : 0;
}

/**
 * Compute the included angle difference (0°..180°) between two shafts' 2D angles.
 */
export function computeShaftAngleDiffDeg(s1, s2) {
  const a1 = getShaftAngle2D(s1);
  const a2 = getShaftAngle2D(s2);
  const diff = Math.abs((((a1 - a2) % 360) + 360) % 360);
  return Number((diff > 180 ? 360 - diff : diff).toFixed(2));
}

/**
 * Compute the included shaft angle Σ (0°..180°) between two bevel gears meeting at their
 * common pitch-cone apex, accounting for each gear's `coneSide` facing direction along its shaft.
 */
export function computeBevelShaftAngle(s1, s2, g1, g2) {
  const a1 = (getShaftAngle2D(s1) * Math.PI) / 180;
  const a2 = (getShaftAngle2D(s2) * Math.PI) / 180;
  const side1 = g1?.coneSide < 0 ? -1 : 1;
  const side2 = g2?.coneSide < 0 ? -1 : 1;
  const v1x = side1 * Math.cos(a1);
  const v1y = side1 * Math.sin(a1);
  const v2x = side2 * Math.cos(a2);
  const v2y = side2 * Math.sin(a2);
  const dot = Math.max(-1, Math.min(1, v1x * v2x + v1y * v2y));
  return Number((Math.acos(dot) * (180 / Math.PI)).toFixed(2));
}

/**
 * Sync every bevel mesh's `shaftAngle` (and both bevel gears' `shaftAngle`) to match
 * the true included angle Σ between the two bevel cones meeting at their common apex.
 */
export function syncBevelMeshShaftAngles(project) {
  const shaftsById = new Map((project?.shafts || []).map((s) => [s.id, s]));
  const elementsById = new Map((project?.elements || []).map((e) => [e.id, e]));
  for (const m of project?.meshes || []) {
    if (m.meshType !== 'bevel') continue;
    const g1 = elementsById.get(m.gear1Id);
    const g2 = elementsById.get(m.gear2Id);
    const s1 = g1 ? shaftsById.get(g1.shaftId) : null;
    const s2 = g2 ? shaftsById.get(g2.shaftId) : null;
    if (!s1 || !s2) continue;
    const sigma = computeBevelShaftAngle(s1, s2, g1, g2);
    if (sigma > 0.5 && sigma < 179.5) {
      m.shaftAngle = sigma;
      g1.shaftAngle = sigma;
      g2.shaftAngle = sigma;
    }
  }
}

export function getShaftTotalLength(shaft) {
  if (!shaft?.segments?.length) return shaft?.length || 200;
  return shaft.segments.reduce((sum, s) => sum + (Number(s.length) || 0), 0);
}

export function getCouplingRequiredAxialSpace(el) {
  if (!el || el.type !== 'coupling') return 0;
  return Math.max(0, Number(el.width) || 0) + Math.max(0, Number(el.axialTravel) || 0);
}

export function getElementAxialWidth(el) {
  if (!el) return 0;
  if (el.type === 'coupling') return getCouplingRequiredAxialSpace(el);
  if (el.type === 'bearing') return Math.max(0, Number(el.width) || 0);
  if (el.type === 'cylindrical_gear' || el.type === 'bevel_gear') return Math.max(0, Number(el.faceWidth) || 0);
  if (el.type === 'power_input' || el.type === 'power_output') return Math.max(0, Number(el.width) || 20);
  return 0;
}

export function getElementRefZ(el) {
  const z = Number(el?.z) || 0;
  const w = getElementAxialWidth(el);
  const ref = el?.zRef || 'center';
  if (ref === 'left') return z - w / 2;
  if (ref === 'right') return z + w / 2;
  return z;
}

export function setElementRefZ(el, refZ) {
  const w = getElementAxialWidth(el);
  const ref = el?.zRef || 'center';
  const val = Number(refZ) || 0;
  if (ref === 'left') el.z = Number((val + w / 2).toFixed(3));
  else if (ref === 'right') el.z = Number((val - w / 2).toFixed(3));
  else el.z = Number(val.toFixed(3));
}

export function normalizeShaftConnection(val) {
  if (val === 'integral' || val === 'spline' || val === 'key' || val === 'free') return val;
  return 'key'; // legacy 'fixed' or unset -> 'key'
}

export function getShaftConnectionLabel(val) {
  const norm = normalizeShaftConnection(val);
  if (norm === 'integral') return 'Integral';
  if (norm === 'spline') return 'Spline';
  if (norm === 'free') return 'Free/Idler';
  return 'Key';
}

export function getIntegralBlankGeometry(el) {
  if (!el) return null;
  if (el.type === 'cylindrical_gear') {
    if (el.gearRole === 'ring' || el.gearRole === 'internal') return null;
    const dp = getPitchDiameter(el);
    const m = Math.max(0.5, Number(el.module) || 3);
    const x = Number(el.profileShift) || 0;
    const da = dp + 2 * m * (1 + x);
    const df = Math.max(6, dp - 2 * m * (1.25 - x));
    const width = Math.max(4, Number(el.faceWidth) || 36);
    return { od: Number(da.toFixed(3)), rootDia: Number(df.toFixed(3)), width };
  }
  if (el.type === 'bevel_gear') {
    const dp = getPitchDiameter(el);
    const m = Math.max(0.5, Number(el.module) || 5);
    const da = dp + 2 * m;
    const df = Math.max(6, dp - 2.5 * m);
    const width = Math.max(6, Number(el.faceWidth) || 36);
    return { od: Number(da.toFixed(3)), rootDia: Number(df.toFixed(3)), width };
  }
  if ((el.type === 'power_input' || el.type === 'power_output') && (el.driveType === 'belt_pulley' || el.driveType === 'chain_sprocket')) {
    const od = Math.max(20, Number(el.pitchDiameter) || 160);
    const width = Math.max(6, Number(el.width) || 20);
    return { od: Number(od.toFixed(3)), rootDia: Number((od * 0.9).toFixed(3)), width };
  }
  return null;
}

export function getShaftSegmentAt(shaft, z) {
  const segs = shaft?.segments;
  if (!segs?.length) {
    const len = shaft?.length || 200;
    return { index: 0, seg: { length: len, od: 40, idBore: 0 }, zStart: 0, zEnd: len, length: len, od: 40 };
  }
  const zVal = Number(z) || 0;
  let acc = 0;
  for (let i = 0; i < segs.length; i += 1) {
    const len = Number(segs[i].length) || 0;
    const zStart = acc;
    const zEnd = acc + len;
    if (zVal <= zEnd + 1e-6 || i === segs.length - 1) {
      return { index: i, seg: segs[i], zStart, zEnd, length: len, od: Number(segs[i].od) || 40 };
    }
    acc = zEnd;
  }
  const last = segs[segs.length - 1];
  const lastLen = Number(last.length) || 0;
  return { index: segs.length - 1, seg: last, zStart: acc - lastLen, zEnd: acc, length: lastLen, od: Number(last.od) || 40 };
}

export function getShaftDiameterAt(shaft, z) {
  return getShaftSegmentAt(shaft, z).od;
}

/**
 * Check whether two shafts are strictly coaxial (parallel axes and zero perpendicular offset).
 */
export function areShaftsCoaxial(s1, s2, tolMm = 1.0) {
  if (!s1 || !s2) return false;
  if (s1.id === s2.id) return true;
  const a1 = getShaftAngle2D(s1);
  const a2 = getShaftAngle2D(s2);
  const diff = Math.abs((((a1 - a2) % 360) + 540) % 360 - 180);
  const parallelErr = Math.min(diff, Math.abs(180 - diff));
  if (parallelErr > 0.5) return false;

  const rad = (a1 * Math.PI) / 180;
  const nx = -Math.sin(rad);
  const ny = Math.cos(rad);
  const dx = (Number(s2.x) || 0) - (Number(s1.x) || 0);
  const dy = (Number(s2.y) || 0) - (Number(s1.y) || 0);
  return Math.abs(dx * nx + dy * ny) <= tolMm;
}

/**
 * Resolve the inner-race and outer-race mating targets for a bearing element.
 * Backward-compatible with legacy bearings that only specify `shaftId` and optional `mountedGearId`.
 */
export function getBearingRaceTargets(brg, project) {
  const shaftsById = new Map((project?.shafts || []).map((s) => [s.id, s]));
  const elementsById = new Map((project?.elements || []).map((e) => [e.id, e]));
  const parentShaft = shaftsById.get(brg?.shaftId) || null;
  const brgZ = Number(brg?.z) || 0;

  const zOnShaft = (targetShaft) => {
    if (!targetShaft) return 0;
    if (!parentShaft || targetShaft.id === parentShaft.id) return brgZ;
    const len = getShaftTotalLength(targetShaft);
    const projected = brgZ + ((Number(parentShaft.x) || 0) - (Number(targetShaft.x) || 0));
    return Math.max(0, Math.min(len, projected));
  };

  // Inner race target
  const inType = brg?.innerRaceType || 'shaft';
  let inner;
  if (inType === 'housing') {
    inner = { kind: 'housing', label: 'Housing / Fixed Spindle' };
  } else {
    const sid = brg?.innerRaceShaftId || brg?.shaftId || null;
    const s = shaftsById.get(sid) || parentShaft;
    const zAt = zOnShaft(s);
    const seg = s ? getShaftSegmentAt(s, zAt) : null;
    inner = {
      kind: 'shaft',
      shaftId: s?.id || sid,
      shaft: s,
      zAt,
      surface: 'od',
      diameter: seg ? seg.od : 0,
      label: s ? s.name : 'Shaft'
    };
  }

  // Outer race target
  const outType = brg?.outerRaceType || (brg?.mountedGearId ? 'gear' : 'housing');
  let outer;
  if (outType === 'gear' && brg?.mountedGearId) {
    const g = elementsById.get(brg.mountedGearId) || null;
    outer = {
      kind: 'gear',
      gearId: brg.mountedGearId,
      gear: g,
      diameter: g ? (Number(g.bore) || 0) : 0,
      label: g ? g.name : 'Gear'
    };
  } else if (outType === 'shaft') {
    const sid = brg?.outerRaceShaftId || brg?.shaftId || null;
    const s = shaftsById.get(sid) || parentShaft;
    const zAt = zOnShaft(s);
    const seg = s ? getShaftSegmentAt(s, zAt) : null;
    outer = {
      kind: 'shaft',
      shaftId: s?.id || sid,
      shaft: s,
      zAt,
      surface: 'bore',
      diameter: seg ? (Number(seg.seg?.idBore) || 0) : 0,
      label: s ? s.name : 'Shaft'
    };
  } else {
    outer = { kind: 'housing', label: 'Housing (Ground)' };
  }

  return { inner, outer };
}

/**
 * Compute the signed inner/outer race speeds and absolute relative speed Δn = |n_inner − n_outer| (rpm)
 * for a bearing, accounting for housing (0 rpm), coaxial/inter-shaft mounting, and planet gears.
 */
export function getBearingRelativeRPM(brg, project, kinematics) {
  const { inner, outer } = getBearingRaceTargets(brg, project);
  const shaftRPM = (sid) => {
    const sr = kinematics?.shaftsById?.get(sid);
    return sr?.solved ? (Number(sr.speedRPM) || 0) : 0;
  };

  const nInner = inner.kind === 'shaft' ? shaftRPM(inner.shaftId) : 0;
  let nOuter = 0;
  if (outer.kind === 'shaft') {
    nOuter = shaftRPM(outer.shaftId);
  } else if (outer.kind === 'gear' && outer.gear) {
    // Planet gear on a planet pin: use relative planet spin from planetary solver
    const planStage = (project?.planetaryStages || []).find((st) => st.planetElementId === outer.gear.id);
    if (planStage) {
      const pr = (kinematics?.planetary || []).find((p) => p.stageId === planStage.id);
      if (pr) return Math.abs(Number(pr.nPlanetRelCarrier) || 0);
    }
    // Free-spinning idler gear on a stationary pin: read solved gear speed from mesh results
    if (!isGearConnectedToShaft(outer.gear, project)) {
      const mr = (kinematics?.meshes || []).find(
        (m) => m.driverId === outer.gear.id || m.drivenId === outer.gear.id
      );
      if (mr) {
        nOuter = mr.driverId === outer.gear.id ? (Number(mr.inputRPM) || 0) : (Number(mr.outputRPM) || 0);
      } else {
        nOuter = 0;
      }
    } else {
      nOuter = shaftRPM(outer.gear.shaftId);
    }
  }

  return Math.abs(nInner - nOuter);
}

/**
 * Compute ISO 6336-1 / ISO 10300-1 gear mounting geometry from the sketcher shaft & bearings:
 *  - dsh: shaft diameter at gear station (always available)
 *  - Exactly 2 supporting bearings on shaft -> unambiguously computes bearingSpan (l), spanOffset (s), mountType ('symmetric'|'cantilever')
 *  - 3+ bearings -> requires user to pick 2 governing bearings (supportBearingIds), enter manual values, or choose ISO Defaults
 *  - 0 or 1 bearing -> warns on fixed-axis/bevel gears (planetary sun/planet/ring default cleanly to ISO defaults)
 */
export function computeGearMountingGeometry(gear, project) {
  const shaft = (project?.shafts || []).find((s) => s.id === gear?.shaftId) || null;
  const zG = Number(gear?.z) || 0;
  const segInfo = shaft ? getShaftSegmentAt(shaft, zG) : null;
  const dsh = segInfo ? segInfo.od : 0;
  const shaftBore = segInfo ? Math.max(0, Number(segInfo.seg?.idBore) || 0) : 0;

  // Physical rim/bore diameter d_i (mm) for ISO 6336-3 Y_B rim thickness:
  //  - Internal/ring gear: outer diameter of ring housing (shaft OD)
  //  - External gear with in-bore bearing(s): bearing outer race OD
  //  - External gear with explicit bore > 0: gear.bore
  //  - Integral gear on solid/hollow shaft: shaft inner bore (0 if solid)
  //  - Keyed/splined/free gear directly on shaft: shaft OD
  const isInternalGear = gear?.gearRole === 'ring' || gear?.gearRole === 'internal';
  const inBoreBearings = (project?.elements || []).filter(
    (e) => e.type === 'bearing' && e.mountedGearId === gear?.id
  );
  const maxInBoreBrgOD = inBoreBearings.reduce((mx, b) => Math.max(mx, Number(b.od) || 0), 0);
  let di = 0;
  if (isInternalGear) {
    di = dsh > 0 ? dsh : 0;
  } else if (maxInBoreBrgOD > 0) {
    di = maxInBoreBrgOD;
  } else if (Number(gear?.bore) > 0) {
    di = Number(gear.bore);
  } else if (normalizeShaftConnection(gear?.hubConnection) === 'integral') {
    di = shaftBore;
  } else {
    di = dsh;
  }

  const shaftBearings = shaft
    ? (project?.elements || [])
      .filter((e) => e.type === 'bearing' && e.shaftId === shaft.id && e.mountedGearId !== gear.id)
      .sort((a, b) => (Number(a.z) || 0) - (Number(b.z) || 0))
    : [];

  const isPlanetaryMember = gear?.type === 'cylindrical_gear'
    && ['sun', 'planet', 'ring', 'internal'].includes(gear.gearRole);
  const mode = gear?.mountingMode || 'auto';

  const calcFromPair = (b1, b2) => {
    const z1 = Number(b1.z) || 0;
    const z2 = Number(b2.z) || 0;
    const zLo = Math.min(z1, z2);
    const zHi = Math.max(z1, z2);
    const bearingSpan = Math.abs(zHi - zLo);
    const spanCenter = (zLo + zHi) / 2;
    const spanOffset = Math.abs(zG - spanCenter);
    const mountType = (zG >= zLo - 0.5 && zG <= zHi + 0.5) ? 'symmetric' : 'cantilever';
    return {
      dsh,
      di,
      hasSpan: bearingSpan > 0.5,
      bearingSpan: Number(bearingSpan.toFixed(2)),
      spanOffset: Number(spanOffset.toFixed(2)),
      mountType,
      bearingIds: [b1.id, b2.id],
      shaftBearings,
      mode,
      warning: null
    };
  };

  if (mode === 'default') {
    return { dsh, di, hasSpan: false, bearingSpan: null, spanOffset: null, mountType: null, bearingIds: null, shaftBearings, mode, source: 'default', warning: null };
  }

  if (mode === 'manual') {
    const l = Number(gear.manualBearingSpan);
    const s = Number(gear.manualSpanOffset);
    const mt = gear.manualMountType === 'cantilever' ? 'cantilever' : 'symmetric';
    if (Number.isFinite(l) && l > 0) {
      return {
        dsh,
        di,
        hasSpan: true,
        bearingSpan: Number(l.toFixed(2)),
        spanOffset: Number((Number.isFinite(s) && s >= 0 ? s : 0).toFixed(2)),
        mountType: mt,
        bearingIds: null,
        shaftBearings,
        mode,
        source: 'manual',
        warning: null
      };
    }
    return {
      dsh,
      di,
      hasSpan: false,
      bearingSpan: null,
      spanOffset: null,
      mountType: mt,
      bearingIds: null,
      shaftBearings,
      mode,
      source: 'manual_incomplete',
      warning: `"${gear.name}" mounting mode is Manual, but Bearing Span (l) is not set (enter l > 0 or switch to Use ISO Defaults).`
    };
  }

  // mode === 'auto'
  if (shaftBearings.length === 2) {
    return { ...calcFromPair(shaftBearings[0], shaftBearings[1]), source: 'auto_2brg' };
  }

  if (shaftBearings.length >= 3) {
    const ids = Array.isArray(gear.supportBearingIds) ? gear.supportBearingIds : [];
    const bA = ids[0] ? shaftBearings.find((b) => b.id === ids[0]) : null;
    const bB = ids[1] ? shaftBearings.find((b) => b.id === ids[1]) : null;
    if (bA && bB && bA.id !== bB.id) {
      return { ...calcFromPair(bA, bB), source: 'selected_2brg' };
    }
    return {
      dsh,
      di,
      hasSpan: false,
      bearingSpan: null,
      spanOffset: null,
      mountType: null,
      bearingIds: null,
      shaftBearings,
      mode,
      source: 'ambiguous_3plus',
      warning: `"${gear.name}" on "${shaft?.name || 'shaft'}" has ${shaftBearings.length} bearings — select 2 governing bearings, enter manual mounting span, or choose Use ISO Defaults.`
    };
  }

  // 0 or 1 supporting bearing
  if (isPlanetaryMember) {
    return { dsh, di, hasSpan: false, bearingSpan: null, spanOffset: null, mountType: null, bearingIds: null, shaftBearings, mode, source: 'planetary_default', warning: null };
  }
  return {
    dsh,
    di,
    hasSpan: false,
    bearingSpan: null,
    spanOffset: null,
    mountType: null,
    bearingIds: null,
    shaftBearings,
    mode,
    source: 'insufficient_brg',
    warning: `"${gear.name}" on "${shaft?.name || 'shaft'}" has only ${shaftBearings.length} supporting bearing${shaftBearings.length === 1 ? '' : 's'} — add a 2nd bearing, enter manual mounting span, or choose Use ISO Defaults.`
  };
}

export function createElement(type, overrides = {}) {
  const base = {
    id: nextId(type),
    type,
    name: overrides.name || defaultElementName(type),
    shaftId: overrides.shaftId || null,
    z: overrides.z ?? 60 // axial position along shaft from shaft start (mm)
  };

  switch (type) {
    case 'bearing':
      return {
        ...base,
        bearingType: 'deep_groove', // 'deep_groove' | 'angular_contact' | 'tapered_roller' | 'cylindrical_roller' | 'spherical_roller' | 'thrust'
        arrangement: 'locating', // 'locating' | 'floating'
        contactDir: 1, // +1 or -1 for angular/tapered thrust direction
        innerRaceType: 'shaft', // 'shaft' | 'housing'
        innerRaceShaftId: null, // null -> parent shaftId; or another shaft's id
        outerRaceType: null, // null (auto: 'gear' if mountedGearId else 'housing') | 'housing' | 'shaft' | 'gear'
        outerRaceShaftId: null, // when outerRaceType === 'shaft', null -> parent shaftId; or another shaft's id
        mountedGearId: null, // optional gear ID if bearing outer ring seats inside a gear bore instead of housing
        width: 24,
        od: 90,
        bore: 40,
        detailedPayload: null,
        ...overrides
      };

    case 'cylindrical_gear':
      return {
        ...base,
        gearRole: 'external', // 'external' | 'internal' | 'sun' | 'planet' | 'ring'
        hubConnection: 'fixed', // 'fixed' | 'free' (idler / clutchable)
        teeth: 24,
        module: 3.5,
        pressureAngle: 20,
        helixAngle: 12,
        profileShift: 0, // ISO 21771 profile shift coefficient x
        hand: 'RH', // 'RH' | 'LH' | 'NONE'
        toothType: 'helical', // 'spur' | 'helical' | 'double_helical'
        faceWidth: 36,
        materialQuality: 'MQ',
        bore: 0, // 0 = direct on shaft; >0 = explicit gear bore diameter (mm)
        mountingMode: 'auto', // 'auto' | 'manual' | 'default'
        supportBearingIds: null, // optional [idA, idB] override when shaft has 3+ bearings
        manualBearingSpan: null,
        manualSpanOffset: null,
        manualMountType: 'symmetric',
        meshId: null,
        detailedPayload: null,
        ...overrides
      };

    case 'bevel_gear':
      return {
        ...base,
        bevelRole: 'pinion', // 'pinion' | 'wheel'
        hubConnection: 'fixed', // 'fixed' | 'free' (idler / clutchable)
        teeth: 19,
        module: 5.0,
        pressureAngle: 20,
        spiralAngle: 35,
        hand: 'LH', // 'LH' | 'RH' | 'NONE'
        toothType: 'spiral', // 'straight' | 'spiral' | 'zerol'
        faceWidth: 38,
        materialQuality: 'MQ',
        bore: 0, // 0 = direct on shaft; >0 = explicit gear bore diameter (mm)
        shaftAngle: 90,
        coneSide: 1, // +1 or -1 visual cone facing direction along shaft
        mountingMode: 'auto', // 'auto' | 'manual' | 'default'
        supportBearingIds: null,
        manualBearingSpan: null,
        manualSpanOffset: null,
        manualMountType: 'symmetric',
        meshId: null,
        detailedPayload: null,
        ...overrides
      };

    case 'power_input':
      return {
        ...base,
        hubConnection: 'fixed', // 'fixed' | 'free' (clutchable)
        controlMode: 'power_speed', // 'power_speed' | 'speed_variator' | 'power_assist' (follows shaft speed, e.g. MG2)
        powerKW: 45,
        speedRPM: 1500,
        direction: 1, // +1 CW, -1 CCW
        width: 20, // axial hub / pulley / sprocket width (mm)
        driveType: 'direct', // 'direct' | 'belt_pulley' | 'chain_sprocket'
        pitchDiameter: 160,  // mm (for pulley/sprocket)
        pretensionN: 1200,   // N per strand (tensioner preload, acts even at T=0)
        pullAngleDeg: 270,   // deg radial pull direction in shaft X-Y plane
        ...overrides
      };

    case 'power_output':
      return {
        ...base,
        hubConnection: 'fixed', // 'fixed' | 'free' (clutchable)
        loadMode: 'power_split', // 'power_split' | 'fixed_torque'
        loadTorqueNm: 200, // explicit external load torque (N·m) when loadMode === 'fixed_torque'
        powerSplitPct: 100,
        loadShare: 1.0,
        width: 20, // axial hub / pulley / sprocket width (mm)
        driveType: 'direct', // 'direct' | 'belt_pulley' | 'chain_sprocket'
        pitchDiameter: 200,  // mm
        pretensionN: 1500,   // N per strand
        pullAngleDeg: 270,   // deg
        ...overrides
      };

    case 'ground_mount':
      return {
        ...base,
        mountType: 'fixed_housing', // 'fixed_housing' | 'brake'
        ...overrides
      };

    case 'coupling': {
      const hasLegacyEngaged = Boolean(overrides.engagedGearId && overrides.clutchState === undefined);
      return {
        ...base,
        couplingType: 'flexible', // 'rigid' | 'flexible' | 'clutch'
        shaftConnection: 'keyway', // Interface 1 (Shaft): 'keyway' | 'spline'
        hasSecondInterface: false, // Optional Interface 2 (Element 1)
        secondConnection: 'spline', // Interface 2: 'keyway' | 'spline'
        hasThirdInterface: false, // Optional Interface 3 (Element 2)
        thirdConnection: 'spline', // Interface 3: 'keyway' | 'spline'
        width: 40, // overall axial width of coupling body (mm)
        axialTravel: 0, // axial engagement/disengagement travel allowance (mm)
        engagedWidth1: 18, // Interface 1 axial engagement length (mm)
        engagedWidth2: 18, // Interface 2 axial engagement length (mm)
        engagedWidth3: 18, // Interface 3 axial engagement length (mm)
        clutchState: 'neutral', // 'neutral' | 'element1' | 'element2'
        engagedElement1Id: null,
        engagedElement2Id: null, // Element 2 (free gear, motor, or load on opposite side of same shaft)
        engagedGearId: null, // synced active element id (legacy compatible)
        linkedShaftId: null, // optional coaxial shaft-to-shaft 1:1 link (e.g. Differential -> Planetary Sun)
        detailedPayload: null,
        ...overrides
      };
    }

    default:
      return { ...base, ...overrides };
  }
}

function defaultElementName(type) {
  const map = {
    bearing: 'Bearing',
    cylindrical_gear: 'Cylindrical Gear',
    bevel_gear: 'Bevel Gear',
    power_input: 'Motor Input',
    power_output: 'Load Output',
    ground_mount: 'Housing Ground',
    coupling: 'Coupling'
  };
  return map[type] || 'Element';
}

export function computeSnapZForClutchElement(clutch, targetEl, reqEng) {
  const cw = getElementAxialWidth(clutch);
  const tw = getElementAxialWidth(targetEl);
  const cz = Number(clutch.z) || 0;
  const tz = Number(targetEl.z) || 0;
  const cLeft = cz - cw / 2;
  const cRight = cz + cw / 2;
  const eng = Math.max(0, Math.min(cw, tw, Number(reqEng) || 0));
  if (tz >= cz) {
    return Number((cRight - eng + tw / 2).toFixed(3));
  }
  return Number((cLeft + eng - tw / 2).toFixed(3));
}

export function getClutchRequiredEngagedWidth(clutch, slot = 1) {
  const bodyW = Math.max(0, Number(clutch?.width) || 40);
  const eng1 = Math.min(bodyW, Math.max(0, Number(clutch?.engagedWidth1) || bodyW * 0.45));
  const eng2 = Math.min(bodyW, Math.max(0, Number(clutch?.engagedWidth2) || eng1));
  const eng3 = Math.min(bodyW, Math.max(0, Number(clutch?.engagedWidth3) || eng2));
  if (slot === 1) return clutch?.hasSecondInterface ? eng2 : eng1;
  return clutch?.hasThirdInterface ? eng3 : (clutch?.hasSecondInterface ? eng2 : eng1);
}

export function createMesh({
  id = nextId('mesh'),
  name = 'Gear Mesh',
  meshType = 'cylindrical', // 'cylindrical' | 'bevel'
  gear1Id,
  gear2Id,
  efficiency = 0.985,
  shaftAngle = 90,
  hypoidOffset = 0,
  axialAlignment = 'center', // 'center' (Midplane) | 'left' (Left Face) | 'right' (Right Face)
  detailedPayload = null
} = {}) {
  return {
    id,
    name,
    meshType,
    gear1Id,
    gear2Id,
    efficiency,
    shaftAngle,
    hypoidOffset,
    axialAlignment,
    detailedPayload
  };
}

export function createPlanetaryStage({
  id = nextId('plan'),
  name = 'Planetary Stage 1',
  sunElementId,
  planetElementId,
  ringElementId,
  sunShaftId,
  carrierShaftId,
  ringShaftId,
  planetPinShaftId = null,
  numPlanets = 3,
  fixedMember = 'ring', // 'ring' | 'sun' | 'carrier'
  Kgamma = 1.1, // ISO 6336-1 mesh load-sharing factor
  efficiency = 0.98,
  carrierAxialOffset = null, // signed mm from planetary midplane X_stage to carrier flange (null = auto: +(fw/2 + 10))
  carrierAttachZ = null, // mm along carrier shaft where carrier flange attaches (null = auto: 0 or shaft end)
  carrierPlateOD = null, // mm (null = auto from orbit radius & pin diameter)
  carrierPlateID = null, // mm (null = auto-inherit carrier shaft idBore at carrierAttachZ)
  carrierPlateThickness = null, // mm (null = default 7 mm)
  detailedPayload = null
} = {}) {
  return {
    id,
    name,
    sunElementId,
    planetElementId,
    ringElementId,
    sunShaftId,
    carrierShaftId,
    ringShaftId,
    planetPinShaftId,
    numPlanets,
    fixedMember,
    Kgamma,
    efficiency,
    carrierAxialOffset,
    carrierAttachZ,
    carrierPlateOD,
    carrierPlateID,
    carrierPlateThickness,
    detailedPayload
  };
}

export function createBlankProject(unitSystem = 'metric') {
  return {
    schemaVersion: GBX_SCHEMA_VERSION,
    meta: {
      name: 'Untitled Gearbox',
      description: '',
      unitSystem
    },
    shafts: [],
    elements: [],
    meshes: [],
    planetaryStages: [],
    groups: [],
    operatingStates: [],
    activeOperatingStateId: null,
    useLoadSpectrum: false,
    applicationFactor: 1.0,
    loadSpectrum: []
  };
}

export function getClutchActiveElementId(clutch) {
  if (!clutch || clutch.type !== 'coupling' || clutch.couplingType !== 'clutch') return null;
  if (clutch.clutchState === 'element1') return clutch.engagedElement1Id || clutch.engagedGearId || null;
  if (clutch.clutchState === 'element2') return clutch.engagedElement2Id || null;
  if (clutch.clutchState === 'neutral') {
    // Legacy callers mutating engagedGearId directly without engagedElement1Id/2Id
    if (!clutch.engagedElement1Id && !clutch.engagedElement2Id && clutch.engagedGearId) {
      return clutch.engagedGearId;
    }
    return null;
  }
  return clutch.engagedGearId || null;
}

export function isElementConnectedToShaft(el, project) {
  if (!el) return true;
  if (el.hubConnection !== 'free') return true;
  return (project?.elements || []).some(
    (e) => e.type === 'coupling' && e.couplingType === 'clutch' && e.shaftId === el.shaftId && getClutchActiveElementId(e) === el.id
  );
}

export function isGearConnectedToShaft(gear, project) {
  return isElementConnectedToShaft(gear, project);
}

/**
 * Check whether a shaft is grounded/braked (omega = 0), either by a ground_mount element
 * or by being designated as the fixedMember of any planetary stage.
 */
export function isShaftGrounded(shaftId, project) {
  if (!shaftId || !project) return false;
  if ((project.elements || []).some((e) => e.type === 'ground_mount' && e.shaftId === shaftId)) {
    return true;
  }
  return (project.planetaryStages || []).some((st) => (
    (st.fixedMember === 'ring' && st.ringShaftId === shaftId)
    || (st.fixedMember === 'sun' && st.sunShaftId === shaftId)
    || (st.fixedMember === 'carrier' && st.carrierShaftId === shaftId)
  ));
}

/**
 * Determine whether the project requires the simultaneous linear-system planetary/kinematics solver
 * (2-DOF free planetaries, multi-stage coupled planetaries, speed variators, or fixed-torque outputs).
 */
export function needsSimultaneousKinematics(project) {
  if (!project) return false;
  const stages = project.planetaryStages || [];
  if (stages.length > 1) return true;
  if (stages.some((st) => st.fixedMember === 'none')) return true;
  const els = project.elements || [];
  if (els.some((e) => e.type === 'power_input' && (e.controlMode === 'speed_variator' || e.controlMode === 'power_assist'))) return true;
  if (els.some((e) => e.type === 'power_output' && e.loadMode === 'fixed_torque')) return true;
  return false;
}

export function getPitchDiameter(el) {
  if (!el) return 60;
  const z = Math.abs(Number(el.teeth) || 20);
  const mn = Number(el.module) || 3;
  if (el.type === 'cylindrical_gear') {
    const beta = ((Number(el.helixAngle) || 0) * Math.PI) / 180;
    return (mn * z) / Math.max(0.2, Math.cos(beta));
  }
  if (el.type === 'bevel_gear') {
    return mn * z;
  }
  return 60;
}

/**
 * Return all meshes in `project` that reference `gearId` (supports multi-mesh gears:
 * idlers, power-split pinions, power-merging wheels, etc.).
 */
export function getGearMeshes(project, gearId) {
  if (!project || !gearId) return [];
  return (project.meshes || []).filter((m) => m.gear1Id === gearId || m.gear2Id === gearId);
}

/**
 * Reorder the 2D SVG `drawOrder` of an element or shaft without mutating its array index
 * (so B#/G#/S# numbering never changes).
 * `action`: 'back' | 'backward' | 'forward' | 'front'
 * Optional `overlappingIds` (Set<string>) lets 'backward'/'forward' step directly past
 * the nearest overlapping neighbor so a single click has an immediate visible effect.
 */
export function reorderItemDrawOrder(project, kind, targetId, action, overlappingIds = null) {
  const list = kind === 'shaft' ? project?.shafts : project?.elements;
  if (!Array.isArray(list) || list.length < 2) return false;

  const ordered = list
    .map((item, idx) => ({ item, idx, order: Number(item.drawOrder) || 0 }))
    .sort((a, b) => a.order - b.order || a.idx - b.idx);

  const pos = ordered.findIndex((o) => o.item.id === targetId);
  if (pos < 0) return false;

  let newPos = pos;
  if (action === 'back') {
    newPos = 0;
  } else if (action === 'front') {
    newPos = ordered.length - 1;
  } else if (action === 'backward') {
    if (pos === 0) return false;
    newPos = pos - 1;
    if (overlappingIds && overlappingIds.size > 0) {
      for (let i = pos - 1; i >= 0; i -= 1) {
        if (overlappingIds.has(ordered[i].item.id)) {
          newPos = i;
          break;
        }
      }
    }
  } else if (action === 'forward') {
    if (pos === ordered.length - 1) return false;
    newPos = pos + 1;
    if (overlappingIds && overlappingIds.size > 0) {
      for (let i = pos + 1; i < ordered.length; i += 1) {
        if (overlappingIds.has(ordered[i].item.id)) {
          newPos = i;
          break;
        }
      }
    }
  }

  if (newPos === pos) return false;
  const [moved] = ordered.splice(pos, 1);
  ordered.splice(newPos, 0, moved);
  ordered.forEach((entry, i) => {
    entry.item.drawOrder = i;
  });
  return true;
}

/**
 * Given a starting gear ID, traverse all connected cylindrical meshes (BFS) and return
 * `{ gearIds: Set<string>, meshIds: Set<string>, parityByGearId: Map<string, 0|1> }`
 * where `parityByGearId` gives the alternating-hand parity (0 = same as seed, 1 = opposite hand
 * for external meshes; same parity for internal meshes).
 */
export function getConnectedCylindricalTrain(project, seedGearId) {
  const gearIds = new Set();
  const meshIds = new Set();
  const parityByGearId = new Map();
  if (!project || !seedGearId) return { gearIds, meshIds, parityByGearId };

  const elementsById = new Map((project.elements || []).map((e) => [e.id, e]));
  const cylMeshes = (project.meshes || []).filter((m) => m.meshType === 'cylindrical');

  gearIds.add(seedGearId);
  parityByGearId.set(seedGearId, 0);
  const queue = [seedGearId];

  while (queue.length > 0) {
    const currId = queue.shift();
    const currParity = parityByGearId.get(currId) ?? 0;
    const currEl = elementsById.get(currId);
    for (const m of cylMeshes) {
      if (m.gear1Id !== currId && m.gear2Id !== currId) continue;
      meshIds.add(m.id);
      const nextId = m.gear1Id === currId ? m.gear2Id : m.gear1Id;
      if (!nextId || gearIds.has(nextId)) continue;
      const nextEl = elementsById.get(nextId);
      const isInternal = currEl?.gearRole === 'internal' || currEl?.gearRole === 'ring'
        || nextEl?.gearRole === 'internal' || nextEl?.gearRole === 'ring';
      gearIds.add(nextId);
      parityByGearId.set(nextId, isInternal ? currParity : (1 - currParity));
      queue.push(nextId);
    }
  }

  return { gearIds, meshIds, parityByGearId };
}

/**
 * Analyze solved mesh results to detect:
 *  - Idler gears (1+ incoming mesh AND 1+ outgoing mesh -> reversed root bending Y_M = 0.7 per ISO 6336-3)
 *  - Multi-mesh gears (power-split pinions / merging wheels -> N contacts per rev for Z_NT / Y_NT)
 * Annotates each mesh result in-place and returns `Map<gearId, stats>`.
 */
export function annotateGearMeshStats(meshResults) {
  const statsById = new Map();
  const ensure = (gid) => {
    if (!gid) return null;
    if (!statsById.has(gid)) {
      statsById.set(gid, {
        gearId: gid,
        incomingCount: 0,
        outgoingCount: 0,
        totalMeshes: 0,
        isIdler: false,
        contactsPerRev: 1,
        YM: 1.0
      });
    }
    return statsById.get(gid);
  };

  for (const mr of meshResults || []) {
    const d1 = ensure(mr.driverId);
    const d2 = ensure(mr.drivenId);
    if (d1) {
      d1.outgoingCount += 1;
      d1.totalMeshes += 1;
    }
    if (d2) {
      d2.incomingCount += 1;
      d2.totalMeshes += 1;
    }
  }

  for (const st of statsById.values()) {
    st.isIdler = st.incomingCount >= 1 && st.outgoingCount >= 1;
    // Standard 1-in/1-out idler loads opposite flanks once per rev each (reversed bending YM = 0.7).
    // Power-split pinion driving N meshes loads the same flank N times per rev.
    st.contactsPerRev = st.isIdler
      ? Math.max(1, st.incomingCount, st.outgoingCount)
      : Math.max(1, st.totalMeshes);
    st.YM = st.isIdler ? 0.7 : 1.0;
  }

  for (const mr of meshResults || []) {
    const s1 = statsById.get(mr.driverId);
    const s2 = statsById.get(mr.drivenId);
    mr.driverIsIdler = Boolean(s1?.isIdler);
    mr.drivenIsIdler = Boolean(s2?.isIdler);
    mr.driverContactsPerRev = s1?.contactsPerRev || 1;
    mr.drivenContactsPerRev = s2?.contactsPerRev || 1;
    mr.driverYM = s1?.YM ?? 1.0;
    mr.drivenYM = s2?.YM ?? 1.0;
  }

  return statsById;
}

/**
 * Exact ISO 21771 working center distance a_w (mm) from gear macrogeometry & profile shifts (x1, x2).
 * Solves inv(alpha_wt) = inv(alpha_t) + 2*tan(alpha_n)*(x1 + x2)/(z1 + z2) via Newton-Raphson.
 */
export function computeWorkingCenterDistance(g1, g2) {
  if (!g1 || !g2) return { valid: false, aStd: 0, aw: 0, alphaTDeg: 20, alphaWTDeg: 20, xSum: 0 };
  const mn = Math.max(0.1, Number(g1.module) || Number(g2.module) || 3.5);
  const alphaNDeg = Number(g1.pressureAngle) || Number(g2.pressureAngle) || 20;
  const alphaN = (alphaNDeg * Math.PI) / 180;
  const betaDeg = Math.abs(Number(g1.helixAngle) || 0);
  const beta = (betaDeg * Math.PI) / 180;
  const cosB = Math.max(0.2, Math.cos(beta));

  const z1 = Math.abs(Number(g1.teeth) || 20) * (g1.gearRole === 'internal' ? -1 : 1);
  const z2 = Math.abs(Number(g2.teeth) || 40) * (g2.gearRole === 'internal' ? -1 : 1);
  const zSum = z1 + z2;
  if (Math.abs(zSum) < 1e-6) return { valid: false, aStd: 0, aw: 0, alphaTDeg: alphaNDeg, alphaWTDeg: alphaNDeg, xSum: 0 };

  const x1 = Number(g1.profileShift) || 0;
  const x2 = Number(g2.profileShift) || 0;
  const xSum = x1 + x2;

  const alphaT = Math.atan(Math.tan(alphaN) / cosB);
  const invAlphaT = Math.tan(alphaT) - alphaT;
  const invAlphaWT = invAlphaT + 2 * Math.tan(alphaN) * (xSum / zSum);
  const aStd = Math.abs((mn * zSum) / (2 * cosB));

  if (invAlphaWT < 0) {
    return {
      valid: false,
      aStd,
      aw: aStd,
      alphaTDeg: (alphaT * 180) / Math.PI,
      alphaWTDeg: (alphaT * 180) / Math.PI,
      xSum
    };
  }

  // Newton-Raphson for inv(a) = tan(a) - a = invAlphaWT
  let a = Math.max(0.05, alphaT);
  for (let iter = 0; iter < 30; iter += 1) {
    const t = Math.tan(a);
    const f = t - a - invAlphaWT;
    const df = t * t;
    if (Math.abs(f) < 1e-12 || df < 1e-12) break;
    a = Math.max(1e-4, Math.min(Math.PI / 2 - 1e-4, a - f / df));
  }

  const aw = aStd * (Math.cos(alphaT) / Math.cos(a));
  return {
    valid: Number.isFinite(aw) && aw > 0,
    aStd,
    aw,
    alphaTDeg: (alphaT * 180) / Math.PI,
    alphaWTDeg: (a * 180) / Math.PI,
    xSum
  };
}

export function validateProject(project) {
  const warnings = [];
  if (!project || typeof project !== 'object') {
    return { valid: false, warnings: ['Invalid project object'] };
  }
  if (!Array.isArray(project.shafts)) warnings.push('Missing shafts array');
  if (!Array.isArray(project.elements)) warnings.push('Missing elements array');
  if (!Array.isArray(project.meshes)) warnings.push('Missing meshes array');
  if (!Array.isArray(project.planetaryStages)) warnings.push('Missing planetaryStages array');

  // Check axial bounds of all mounted elements against their shaft total length:
  //  - For couplings/clutches: at least Engaged Width 1 must overlap [0, totalLen]
  //  - For all other components: the entire component width [z - w/2, z + w/2] must lie within [0, totalLen]
  const shaftsById = new Map((project.shafts || []).map((s) => [s.id, s]));
  const elementsById = new Map((project.elements || []).map((e) => [e.id, e]));

  // Identify elements associated with a clutch on the same shaft (free motors/loads may sit off-shaft if engaged with a clutch)
  const clutchedElementIds = new Set();
  for (const el of project.elements || []) {
    if (el.type === 'coupling' && el.couplingType === 'clutch') {
      const e1 = el.engagedElement1Id || (el.clutchState === undefined ? el.engagedGearId : null);
      const e2 = el.engagedElement2Id;
      if (e1) clutchedElementIds.add(e1);
      if (e2) clutchedElementIds.add(e2);
    }
  }

  for (const el of project.elements || []) {
    const s = shaftsById.get(el.shaftId);
    if (!s) continue;
    const totalLen = getShaftTotalLength(s);
    const z = Number(el.z);
    const w = getElementAxialWidth(el);
    const zLeft = z - w / 2;
    const zRight = z + w / 2;

    if (el.type === 'coupling') {
      const bodyW = Math.max(0, Number(el.width) || 40);
      const eng1 = Math.min(bodyW, Math.max(0, Number(el.engagedWidth1) || bodyW * 0.45));
      const overlap = Math.max(0, Math.min(totalLen, zRight) - Math.max(0, zLeft));
      if (overlap < eng1 - 1e-3) {
        warnings.push(`"${el.name}" engaged width on "${s.name}" is ${overlap.toFixed(1)} mm (requires at least ${eng1.toFixed(1)} mm within [0, ${totalLen} mm]).`);
      }

      // If clutch is associated with Element 1 or Element 2 (gear, load, or motor),
      // its bounding box [zLeft, zRight] should overlap that element by the respective engaged width.
      if (el.couplingType === 'clutch') {
        const eng2 = Math.min(bodyW, Math.max(0, Number(el.engagedWidth2) || eng1));
        const eng3 = Math.min(bodyW, Math.max(0, Number(el.engagedWidth3) || eng2));
        const reqEngForEl1 = el.hasSecondInterface ? eng2 : eng1;
        const reqEngForEl2 = el.hasThirdInterface ? eng3 : (el.hasSecondInterface ? eng2 : eng1);
        const pairs = [
          { id: el.engagedElement1Id || (el.clutchState === undefined ? el.engagedGearId : null), reqEng: reqEngForEl1, label: 'Element 1' },
          { id: el.engagedElement2Id, reqEng: reqEngForEl2, label: 'Element 2' }
        ];
        for (const p of pairs) {
          if (!p.id) continue;
          const target = elementsById.get(p.id);
          if (!target || target.shaftId !== el.shaftId) continue;
          const tw = getElementAxialWidth(target);
          const tz = Number(target.z) || 0;
          const tLeft = tz - tw / 2;
          const tRight = tz + tw / 2;
          const ov = Math.max(0, Math.min(zRight, tRight) - Math.max(zLeft, tLeft));
          if (Math.abs(ov - p.reqEng) > 0.5) {
            warnings.push(`"${el.name}" bounding box overlap with ${p.label} "${target.name}" is ${ov.toFixed(1)} mm (should equal engaged width ${p.reqEng.toFixed(1)} mm).`);
          }
        }
      }
    } else if ((el.type === 'power_input' || el.type === 'power_output') && el.hubConnection === 'free' && clutchedElementIds.has(el.id)) {
      // Free-on-shaft motors & loads associated with a clutch are allowed to sit fully off the shaft
      // (their engagement is enforced by the clutch bounding-box overlap check above).
    } else if (zLeft < -1e-3 || zRight > totalLen + 1e-3) {
      warnings.push(`"${el.name}" span [${zLeft.toFixed(1)}, ${zRight.toFixed(1)} mm] extends outside "${s.name}" bounds [0, ${totalLen} mm].`);
    }

    if (el.type === 'power_output' && el.loadMode === 'fixed_torque' && (Number(el.loadTorqueNm) < 0 || !Number.isFinite(Number(el.loadTorqueNm)))) {
      warnings.push(`"${el.name}" Fixed Load Torque (${el.loadTorqueNm}) must be >= 0 N·m.`);
    }

    // Bearing race mating & diameter compatibility checks (inner race bore & outer race OD)
    if (el.type === 'bearing') {
      const { inner, outer } = getBearingRaceTargets(el, project);
      const brgBore = Number(el.bore) || 0;
      const brgOD = Number(el.od) || 0;

      if (inner.kind === 'housing' && outer.kind === 'housing') {
        warnings.push(`"${el.name}" has both inner and outer races mated to Housing — at least one race must mate to a shaft or gear.`);
      } else if (inner.kind === 'shaft' && outer.kind === 'shaft' && inner.shaftId === outer.shaftId) {
        warnings.push(`"${el.name}" has both inner and outer races mated to the same shaft "${inner.label}" (zero relative motion).`);
      }

      // Consistency: at least one race must mate to the bearing's Mounted Shaft, and any inter-shaft race must be coaxial
      const innerOnMounted = inner.kind === 'shaft' && inner.shaftId === s.id;
      const outerOnMounted = (outer.kind === 'shaft' && outer.shaftId === s.id)
        || (outer.kind === 'gear' && outer.gear?.shaftId === s.id);
      if (!innerOnMounted && !outerOnMounted) {
        warnings.push(`"${el.name}" is mounted on "${s.name}", but neither race mates to "${s.name}".`);
      }
      if (inner.kind === 'shaft' && inner.shaft && !areShaftsCoaxial(s, inner.shaft)) {
        warnings.push(`"${el.name}" inner race shaft "${inner.shaft.name}" is not coaxial with mounted shaft "${s.name}".`);
      }
      if (outer.kind === 'shaft' && outer.shaft && !areShaftsCoaxial(s, outer.shaft)) {
        warnings.push(`"${el.name}" outer race shaft "${outer.shaft.name}" is not coaxial with mounted shaft "${s.name}".`);
      }

      if (inner.kind === 'shaft' && inner.shaft) {
        if (Math.abs(brgBore - inner.diameter) > 0.5) {
          warnings.push(`"${el.name}" inner race bore Ø${brgBore.toFixed(1)} mm does not match "${inner.shaft.name}" OD Ø${inner.diameter.toFixed(1)} mm at z=${inner.zAt.toFixed(1)} mm.`);
        }
      }

      if (outer.kind === 'shaft' && outer.shaft) {
        if (outer.diameter <= 0) {
          warnings.push(`"${el.name}" outer race is mated to "${outer.shaft.name}", which is solid (no internal bore; expected ID Ø${brgOD.toFixed(1)} mm).`);
        } else if (Math.abs(brgOD - outer.diameter) > 0.5) {
          warnings.push(`"${el.name}" outer race OD Ø${brgOD.toFixed(1)} mm does not match "${outer.shaft.name}" internal bore Ø${outer.diameter.toFixed(1)} mm at z=${outer.zAt.toFixed(1)} mm.`);
        }
      } else if (outer.kind === 'gear' && outer.gear) {
        if (outer.diameter <= 0) {
          warnings.push(`"${el.name}" outer race is mated to "${outer.gear.name}", which has no bore diameter set (expected Ø${brgOD.toFixed(1)} mm).`);
        } else if (Math.abs(brgOD - outer.diameter) > 0.5) {
          warnings.push(`"${el.name}" outer race OD Ø${brgOD.toFixed(1)} mm does not match "${outer.gear.name}" bore Ø${outer.diameter.toFixed(1)} mm.`);
        }
      }
    }

    // Segment diameter-step straddle check for bearings & external gears
    const checkStraddle = (el.type === 'bearing')
      || (el.type === 'cylindrical_gear' && el.gearRole !== 'ring' && el.gearRole !== 'internal')
      || (el.type === 'bevel_gear');
    if (checkStraddle && w > 0 && Array.isArray(s.segments) && s.segments.length > 1) {
      const segInfo = getShaftSegmentAt(s, z);
      const prevSeg = segInfo.index > 0 ? s.segments[segInfo.index - 1] : null;
      const nextSeg = segInfo.index < s.segments.length - 1 ? s.segments[segInfo.index + 1] : null;
      const crossLeft = prevSeg && Math.abs((Number(prevSeg.od) || 40) - segInfo.od) > 0.5 && zLeft < segInfo.zStart - 0.5;
      const crossRight = nextSeg && Math.abs((Number(nextSeg.od) || 40) - segInfo.od) > 0.5 && zRight > segInfo.zEnd + 0.5;
      if (crossLeft || crossRight) {
        warnings.push(`"${el.name}" span [${zLeft.toFixed(1)}, ${zRight.toFixed(1)} mm] straddles a shaft diameter step on "${s.name}" (Segment #${segInfo.index + 1}: ${segInfo.zStart.toFixed(0)}–${segInfo.zEnd.toFixed(0)} mm). Snap or reposition inside one segment.`);
      }
    }

    // Gear bore / integral shaft-OD compatibility & ISO mounting geometry checks
    if (el.type === 'cylindrical_gear' || el.type === 'bevel_gear') {
      const mg = computeGearMountingGeometry(el, project);
      if (mg.warning) warnings.push(mg.warning);
      if (el.hubConnection === 'integral') {
        const blank = getIntegralBlankGeometry(el);
        const shaftOD = getShaftDiameterAt(s, z);
        if (blank && shaftOD > blank.rootDia + 0.5) {
          warnings.push(`"${el.name}" is Integral, but "${s.name}" diameter Ø${shaftOD.toFixed(1)} mm exceeds gear root diameter Ø${blank.rootDia.toFixed(1)} mm.`);
        }
      } else if (Number(el.bore) > 0) {
        const hasGearBearing = (project.elements || []).some(
          (b) => b.type === 'bearing' && b.mountedGearId === el.id
        );
        if (!hasGearBearing) {
          const shaftOD = getShaftDiameterAt(s, z);
          if (Math.abs(Number(el.bore) - shaftOD) > 0.5) {
            warnings.push(`"${el.name}" bore Ø${Number(el.bore).toFixed(1)} mm does not match "${s.name}" diameter Ø${shaftOD.toFixed(1)} mm (associate a bearing or match shaft diameter).`);
          }
        }
      }
    }
  }

  // Check mesh shaft-angle compatibility (cylindrical = parallel, bevel = intersecting)
  for (const m of project.meshes || []) {
    const g1 = elementsById.get(m.gear1Id);
    const g2 = elementsById.get(m.gear2Id);
    const s1 = g1 ? shaftsById.get(g1.shaftId) : null;
    const s2 = g2 ? shaftsById.get(g2.shaftId) : null;
    if (!s1 || !s2) continue;
    const diff = computeShaftAngleDiffDeg(s1, s2);
    const parallelErr = Math.min(diff, Math.abs(180 - diff));
    if (m.meshType === 'cylindrical' && parallelErr > 0.5) {
      warnings.push(`${m.name}: Cylindrical gears require parallel shafts, but "${s1.name}" (${getShaftAngle2D(s1)}°) and "${s2.name}" (${getShaftAngle2D(s2)}°) differ by ${parallelErr.toFixed(1)}°.`);
    } else if (m.meshType === 'bevel') {
      const sigma = computeBevelShaftAngle(s1, s2, g1, g2);
      if (sigma < 10 || sigma > 170) {
        warnings.push(`${m.name}: Bevel gears require intersecting (non-parallel) shafts, but "${s1.name}" (${getShaftAngle2D(s1)}°) and "${s2.name}" (${getShaftAngle2D(s2)}°) have included shaft angle Σ=${sigma.toFixed(1)}°.`);
      }
    }

    // Check cylindrical mesh macrogeometry consistency (crucial in multi-gear / idler trains)
    if (m.meshType === 'cylindrical' && g1 && g2) {
      const mn1 = Number(g1.module) || 0;
      const mn2 = Number(g2.module) || 0;
      if (mn1 > 0 && mn2 > 0 && Math.abs(mn1 - mn2) > 0.01) {
        warnings.push(`${m.name}: Module mismatch between "${g1.name}" (m_n=${mn1} mm) and "${g2.name}" (m_n=${mn2} mm).`);
      }
      const alpha1 = Number(g1.pressureAngle ?? 20);
      const alpha2 = Number(g2.pressureAngle ?? 20);
      if (Math.abs(alpha1 - alpha2) > 0.05) {
        warnings.push(`${m.name}: Pressure angle mismatch between "${g1.name}" (α_n=${alpha1}°) and "${g2.name}" (α_n=${alpha2}°).`);
      }
      const b1 = Math.abs(Number(g1.helixAngle) || 0);
      const b2 = Math.abs(Number(g2.helixAngle) || 0);
      if (Math.abs(b1 - b2) > 0.1) {
        warnings.push(`${m.name}: Helix angle mismatch between "${g1.name}" (β=${b1}°) and "${g2.name}" (β=${b2}°).`);
      }
      const isInternal = g1.gearRole === 'internal' || g1.gearRole === 'ring'
        || g2.gearRole === 'internal' || g2.gearRole === 'ring';
      if (b1 > 0.5 && b2 > 0.5 && g1.toothType === 'helical' && g2.toothType === 'helical') {
        const h1 = g1.hand || 'RH';
        const h2 = g2.hand || 'LH';
        if (!isInternal && (h1 === 'RH' || h1 === 'LH') && (h2 === 'RH' || h2 === 'LH') && h1 === h2) {
          warnings.push(`${m.name}: External helical gears "${g1.name}" and "${g2.name}" both have ${h1} hand — meshing external helical gears must have opposite hands (alternating RH/LH along idler trains).`);
        }
      }
    }
  }

  // Warn when a shaft without any bevel gear is angled differently from other non-bevel shafts
  const shaftsWithBevel = new Set(
    (project.elements || []).filter((e) => e.type === 'bevel_gear' && e.shaftId).map((e) => e.shaftId)
  );
  const nonBevelShafts = (project.shafts || []).filter((s) => !shaftsWithBevel.has(s.id));
  if (nonBevelShafts.length > 1) {
    const refShaft = nonBevelShafts[0];
    const refAng = getShaftAngle2D(refShaft);
    for (let i = 1; i < nonBevelShafts.length; i += 1) {
      const s = nonBevelShafts[i];
      const ang = getShaftAngle2D(s);
      const diff = computeShaftAngleDiffDeg(refShaft, s);
      const parallelErr = Math.min(diff, Math.abs(180 - diff));
      if (parallelErr > 0.5) {
        warnings.push(`"${s.name}" is angled at ${ang}° (differs from "${refShaft.name}" at ${refAng}°) with no bevel gear mounted — cylindrical gears require parallel shafts.`);
      }
    }
  }

  // Check planetary geometry assembly conditions
  for (const stage of project.planetaryStages || []) {
    const sun = project.elements.find((e) => e.id === stage.sunElementId);
    const planet = project.elements.find((e) => e.id === stage.planetElementId);
    const ring = project.elements.find((e) => e.id === stage.ringElementId);
    if (sun && planet && ring) {
      const expectedRing = sun.teeth + 2 * planet.teeth;
      if (Math.abs(ring.teeth - expectedRing) > 2) {
        warnings.push(`${stage.name}: z_r (${ring.teeth}) ≠ z_s + 2·z_p (${expectedRing}) — check profile shift or tooth counts.`);
      }
      if ((sun.teeth + ring.teeth) % stage.numPlanets !== 0) {
        warnings.push(`${stage.name}: (z_s + z_r) / N_p = ${(sun.teeth + ring.teeth) / stage.numPlanets} is not an integer — planets cannot be equally spaced.`);
      }
    }
  }

  // Check load spectrum or application factor
  if (project.useLoadSpectrum) {
    const bins = Array.isArray(project.loadSpectrum) ? project.loadSpectrum : [];
    if (bins.length === 0) {
      warnings.push('Load Spectrum is enabled but has no bins.');
    } else {
      const freqSum = bins.reduce((s, b) => s + (Math.max(0, Number(b.frequency) || 0)), 0);
      if (Math.abs(freqSum - 1.0) > 0.005) {
        warnings.push(`Load Spectrum frequency sum is ${freqSum.toFixed(4)} (must equal 1.0000).`);
      }
    }
  } else {
    const ka = Number(project.applicationFactor ?? 1.0);
    if (!Number.isFinite(ka) || ka < 1.0) {
      warnings.push(`Application Factor K_A (${project.applicationFactor}) must be >= 1.0.`);
    }
  }

  return { valid: warnings.length === 0, warnings };
}
