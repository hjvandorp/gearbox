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
  angleDeg = 270, // 3D azimuth angle (deg) around mating parent shaft in transverse plane (0°=+X, 90°=Top, 180°=-X, 270°=Bottom)
  length = 260,
  segments = null,
  material = { name: '4140 Steel', E: 206000, G: 79200, rho: 7850 }
} = {}) {
  const resolvedAngle2D = Number.isFinite(Number(angle2D)) && angle2D !== null
    ? Number(angle2D)
    : (orientation === 'vertical' ? 90 : 0);
  return {
    id,
    name,
    role,
    orientation,
    angle2D: resolvedAngle2D,
    x, // 2D schematic start X (mm)
    y, // 2D schematic centerline Y (mm)
    angleDeg,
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
        bore: 0, // 0 = direct on shaft; >0 = explicit gear bore diameter (mm)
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
        bore: 0, // 0 = direct on shaft; >0 = explicit gear bore diameter (mm)
        shaftAngle: 90,
        coneSide: 1, // +1 or -1 visual cone facing direction along shaft
        meshId: null,
        detailedPayload: null,
        ...overrides
      };

    case 'power_input':
      return {
        ...base,
        hubConnection: 'fixed', // 'fixed' | 'free' (clutchable)
        controlMode: 'power_speed', // 'power_speed' | 'speed_variator' (bi-directional MG / Hydrostat)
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
  if (els.some((e) => e.type === 'power_input' && e.controlMode === 'speed_variator')) return true;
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

    // Bearing diameter compatibility checks (bore vs shaft OD, and OD vs associated gear bore)
    if (el.type === 'bearing') {
      const shaftOD = getShaftDiameterAt(s, z);
      const brgBore = Number(el.bore) || 0;
      const brgOD = Number(el.od) || 0;
      if (Math.abs(brgBore - shaftOD) > 0.5) {
        warnings.push(`"${el.name}" bore Ø${brgBore.toFixed(1)} mm does not match "${s.name}" diameter Ø${shaftOD.toFixed(1)} mm at z=${z.toFixed(1)} mm.`);
      }
      if (el.mountedGearId) {
        const gear = elementsById.get(el.mountedGearId);
        if (gear) {
          const gBore = Number(gear.bore) || 0;
          if (gBore <= 0) {
            warnings.push(`"${el.name}" is associated with "${gear.name}", which has no bore diameter set (expected Ø${brgOD.toFixed(1)} mm).`);
          } else if (Math.abs(brgOD - gBore) > 0.5) {
            warnings.push(`"${el.name}" OD Ø${brgOD.toFixed(1)} mm does not match "${gear.name}" bore Ø${gBore.toFixed(1)} mm.`);
          }
        }
      }
    }

    // Gear explicit bore check when no bearing is associated with that gear
    if ((el.type === 'cylindrical_gear' || el.type === 'bevel_gear') && Number(el.bore) > 0) {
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

  // Check planetary geometry assembly conditions
  for (const stage of project.planetaryStages || []) {
    const sun = project.elements.find((e) => e.id === stage.sunElementId);
    const planet = project.elements.find((e) => e.id === stage.planetElementId);
    const ring = project.elements.find((e) => e.id === stage.ringElementId);
    if (sun && planet && ring) {
      const expectedRing = sun.teeth + 2 * planet.teeth;
      if (Math.abs(ring.teeth - expectedRing) > 1) {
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
