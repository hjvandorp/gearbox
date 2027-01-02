/**
 * presets.js — Starter Gearbox Presets (Canonical SI Metric).
 * 1. Two-Stage Helical Reducer (parallel fixed-axis)
 * 2. Right-Angle Bevel-Helical Gearbox (90° bevel + parallel helical)
 * 3. Single-Stage Helical Planetary Gearbox (coaxial sun-planet-ring-carrier)
 */

import { GBX_SCHEMA_VERSION, createShaft, createElement, createMesh, createPlanetaryStage, computeWorkingCenterDistance } from './schema.js';
import { snapMeshesAndAlignShafts } from '../sketcher/layout.js';

export const PRESET_LIST = [
  { id: 'helical-2stage', name: '2-Stage Helical Reducer', tag: 'Parallel' },
  { id: 'bevel-helical', name: 'Bevel-Helical Right-Angle', tag: '90° Bevel' },
  { id: 'planetary-1stage', name: 'Single-Stage Helical Planetary', tag: 'Planetary' },
  { id: 'pump-drive-3pad', name: '3-Pad Hydraulic Pump Drive', tag: '3D 120° Split' },
  { id: 'hybrid-power-split', name: 'Power-Split Hybrid (e-CVT)', tag: '2-DOF Hybrid' },
  { id: 'hydraulic-ivt', name: 'Hydraulic IVT (Power-Split)', tag: '2-DOF IVT' },
  { id: 'wheel-drive-2stage', name: '2-Stage Common-Ring Wheel Drive', tag: 'Coupled -22:1' },
  { id: 'bogie-tandem-axle', name: 'Bogie Tandem Axle (4-Wheel)', tag: '40.7:1 · 20° V' }
];

export function buildPreset(presetId) {
  let proj;
  switch (presetId) {
    case 'bevel-helical':
      proj = buildBevelHelicalPreset();
      break;
    case 'planetary-1stage':
      proj = buildPlanetaryPreset();
      break;
    case 'pump-drive-3pad':
      proj = buildThreePadPumpDrivePreset();
      break;
    case 'hybrid-power-split':
      proj = buildHybridPowerSplitPreset();
      break;
    case 'hydraulic-ivt':
      proj = buildHydraulicIVTPreset();
      break;
    case 'wheel-drive-2stage':
      proj = buildTwoStageWheelDrivePreset();
      break;
    case 'bogie-tandem-axle':
      proj = buildBogieTandemAxlePreset();
      break;
    case 'helical-2stage':
    default:
      proj = buildTwoStageHelicalPreset();
      break;
  }
  if (presetId !== 'pump-drive-3pad' && presetId !== 'bogie-tandem-axle') {
    const hasPlanetary = Array.isArray(proj.planetaryStages) && proj.planetaryStages.length > 0;
    snapMeshesAndAlignShafts(proj, { explodePlanetary2D: hasPlanetary });
  }
  return proj;
}

function buildTwoStageHelicalPreset() {
  const s1 = createShaft({
    id: 'sh_in',
    name: 'Input Shaft (S1)',
    orientation: 'horizontal',
    x: 100,
    y: 120,
    length: 260,
    segments: [
      { id: 's1_a', length: 65, od: 35, idBore: 0 },
      { id: 's1_b', length: 130, od: 45, idBore: 0 },
      { id: 's1_c', length: 65, od: 35, idBore: 0 }
    ]
  });

  const s2 = createShaft({
    id: 'sh_mid',
    name: 'Intermediate Shaft (S2)',
    orientation: 'horizontal',
    x: 160,
    y: 280,
    length: 300,
    segments: [
      { id: 's2_a', length: 55, od: 50, idBore: 0 },
      { id: 's2_b', length: 190, od: 65, idBore: 0 },
      { id: 's2_c', length: 55, od: 50, idBore: 0 }
    ]
  });

  const s3 = createShaft({
    id: 'sh_out',
    name: 'Output Shaft (S3)',
    orientation: 'horizontal',
    x: 240,
    y: 485,
    length: 280,
    segments: [
      { id: 's3_a', length: 60, od: 75, idBore: 0 },
      { id: 's3_b', length: 150, od: 90, idBore: 0 },
      { id: 's3_c', length: 70, od: 70, idBore: 0 }
    ]
  });

  const elements = [
    createElement('power_input', { id: 'el_in', name: 'Motor Input', shaftId: 'sh_in', z: 12, powerKW: 45, speedRPM: 1500, direction: 1 }),
    createElement('bearing', { id: 'brg_1a', name: 'B1A (Locating)', shaftId: 'sh_in', z: 52, bearingType: 'deep_groove', arrangement: 'locating', bore: 35, od: 80, width: 21 }),
    createElement('cylindrical_gear', { id: 'g_1', name: 'Pinion Z1', shaftId: 'sh_in', z: 145, teeth: 21, module: 3.5, helixAngle: 14, hand: 'RH', toothType: 'helical', faceWidth: 42, hubConnection: 'integral', meshId: 'mesh_1' }),
    createElement('bearing', { id: 'brg_1b', name: 'B1B (Floating)', shaftId: 'sh_in', z: 225, bearingType: 'cylindrical_roller', arrangement: 'floating', bore: 35, od: 80, width: 21 }),

    createElement('bearing', { id: 'brg_2a', name: 'B2A (TRB-O)', shaftId: 'sh_mid', z: 32, bearingType: 'tapered_roller', arrangement: 'locating', contactDir: 1, bore: 50, od: 110, width: 29 }),
    createElement('cylindrical_gear', { id: 'g_2', name: 'Gear Z2', shaftId: 'sh_mid', z: 85, teeth: 67, module: 3.5, helixAngle: 14, hand: 'LH', toothType: 'helical', faceWidth: 42, meshId: 'mesh_1' }),
    createElement('cylindrical_gear', { id: 'g_3', name: 'Pinion Z3', shaftId: 'sh_mid', z: 195, teeth: 23, module: 4.5, helixAngle: 12, hand: 'LH', toothType: 'helical', faceWidth: 56, meshId: 'mesh_2' }),
    createElement('bearing', { id: 'brg_2b', name: 'B2B (TRB-O)', shaftId: 'sh_mid', z: 268, bearingType: 'tapered_roller', arrangement: 'locating', contactDir: -1, bore: 50, od: 110, width: 29 }),

    createElement('bearing', { id: 'brg_3a', name: 'B3A (TRB-O)', shaftId: 'sh_out', z: 36, bearingType: 'tapered_roller', arrangement: 'locating', contactDir: 1, bore: 75, od: 150, width: 38 }),
    createElement('cylindrical_gear', { id: 'g_4', name: 'Bull Gear Z4', shaftId: 'sh_out', z: 115, teeth: 74, module: 4.5, helixAngle: 12, hand: 'RH', toothType: 'helical', faceWidth: 56, meshId: 'mesh_2' }),
    createElement('bearing', { id: 'brg_3b', name: 'B3B (TRB-O)', shaftId: 'sh_out', z: 188, bearingType: 'tapered_roller', arrangement: 'locating', contactDir: -1, bore: 90, od: 160, width: 38 }),
    createElement('power_output', { id: 'el_out', name: 'Driven Load', shaftId: 'sh_out', z: 268, loadShare: 1.0 })
  ];

  const meshes = [
    createMesh({ id: 'mesh_1', name: 'Stage 1 Helical (Z1/Z2)', meshType: 'cylindrical', gear1Id: 'g_1', gear2Id: 'g_2', efficiency: 0.985 }),
    createMesh({ id: 'mesh_2', name: 'Stage 2 Helical (Z3/Z4)', meshType: 'cylindrical', gear1Id: 'g_3', gear2Id: 'g_4', efficiency: 0.985 })
  ];

  return {
    schemaVersion: GBX_SCHEMA_VERSION,
    meta: {
      name: '2-Stage Helical Reducer',
      description: '45 kW, 1500 rpm industrial parallel-shaft helical reducer (i ≈ 10.26)',
      unitSystem: 'metric'
    },
    shafts: [s1, s2, s3],
    elements,
    meshes,
    planetaryStages: [],
    useLoadSpectrum: false,
    applicationFactor: 1.0,
    loadSpectrum: []
  };
}

function buildBevelHelicalPreset() {
  const s1 = createShaft({
    id: 'sh_bev_in',
    name: 'Bevel Pinion Shaft (S1)',
    orientation: 'vertical',
    x: 205,
    y: 45,
    length: 210,
    segments: [
      { id: 'sb1_a', length: 75, od: 45, idBore: 0 },
      { id: 'sb1_b', length: 95, od: 55, idBore: 0 },
      { id: 'sb1_c', length: 40, od: 45, idBore: 0 }
    ]
  });

  const s2 = createShaft({
    id: 'sh_bev_mid',
    name: 'Bevel Wheel / Helical Pinion (S2)',
    orientation: 'horizontal',
    x: 155,
    y: 315,
    length: 310,
    segments: [
      { id: 'sb2_a', length: 65, od: 60, idBore: 0 },
      { id: 'sb2_b', length: 185, od: 72, idBore: 0 },
      { id: 'sb2_c', length: 60, od: 60, idBore: 0 }
    ]
  });

  const s3 = createShaft({
    id: 'sh_bev_out',
    name: 'Output Shaft (S3)',
    orientation: 'horizontal',
    x: 235,
    y: 525,
    length: 280,
    segments: [
      { id: 'sb3_a', length: 65, od: 85, idBore: 0 },
      { id: 'sb3_b', length: 145, od: 100, idBore: 0 },
      { id: 'sb3_c', length: 70, od: 80, idBore: 0 }
    ]
  });

  const elements = [
    createElement('power_input', { id: 'el_bin', name: 'Motor Input', shaftId: 'sh_bev_in', z: 12, powerKW: 75, speedRPM: 1800, direction: 1 }),
    createElement('bearing', { id: 'bb_1a', name: 'B1A (TRB-O)', shaftId: 'sh_bev_in', z: 58, bearingType: 'tapered_roller', arrangement: 'locating', contactDir: 1, bore: 45, od: 100, width: 27 }),
    createElement('bearing', { id: 'bb_1b', name: 'B1B (TRB-O)', shaftId: 'sh_bev_in', z: 142, bearingType: 'tapered_roller', arrangement: 'locating', contactDir: -1, bore: 55, od: 120, width: 32 }),
    createElement('bevel_gear', { id: 'bg_1', name: 'Bevel Pinion Z1', shaftId: 'sh_bev_in', z: 190, bevelRole: 'pinion', teeth: 19, module: 5.0, spiralAngle: 35, hand: 'LH', toothType: 'spiral', faceWidth: 38, shaftAngle: 90, coneSide: 1, meshId: 'mesh_bev1' }),

    createElement('bearing', { id: 'bb_2a', name: 'B2A (TRB-O)', shaftId: 'sh_bev_mid', z: 32, bearingType: 'tapered_roller', arrangement: 'locating', contactDir: 1, bore: 60, od: 130, width: 34 }),
    createElement('bevel_gear', { id: 'bg_2', name: 'Bevel Wheel Z2', shaftId: 'sh_bev_mid', z: 112, bevelRole: 'wheel', teeth: 53, module: 5.0, spiralAngle: 35, hand: 'RH', toothType: 'spiral', faceWidth: 38, shaftAngle: 90, coneSide: -1, meshId: 'mesh_bev1' }),
    createElement('cylindrical_gear', { id: 'bg_3', name: 'Helical Pinion Z3', shaftId: 'sh_bev_mid', z: 210, teeth: 22, module: 5.0, helixAngle: 12, hand: 'RH', toothType: 'helical', faceWidth: 62, meshId: 'mesh_hel2' }),
    createElement('bearing', { id: 'bb_2b', name: 'B2B (TRB-O)', shaftId: 'sh_bev_mid', z: 278, bearingType: 'tapered_roller', arrangement: 'locating', contactDir: -1, bore: 60, od: 130, width: 34 }),

    createElement('bearing', { id: 'bb_3a', name: 'B3A (SRB)', shaftId: 'sh_bev_out', z: 38, bearingType: 'spherical_roller', arrangement: 'locating', bore: 85, od: 180, width: 46 }),
    createElement('cylindrical_gear', { id: 'bg_4', name: 'Helical Wheel Z4', shaftId: 'sh_bev_out', z: 130, teeth: 69, module: 5.0, helixAngle: 12, hand: 'LH', toothType: 'helical', faceWidth: 62, meshId: 'mesh_hel2' }),
    createElement('bearing', { id: 'bb_3b', name: 'B3B (SRB)', shaftId: 'sh_bev_out', z: 186, bearingType: 'spherical_roller', arrangement: 'floating', bore: 100, od: 180, width: 46 }),
    createElement('power_output', { id: 'el_bout', name: 'Output Flange', shaftId: 'sh_bev_out', z: 268, loadShare: 1.0 })
  ];

  const meshes = [
    createMesh({ id: 'mesh_bev1', name: 'Stage 1 Spiral Bevel (19/53)', meshType: 'bevel', gear1Id: 'bg_1', gear2Id: 'bg_2', efficiency: 0.98, shaftAngle: 90 }),
    createMesh({ id: 'mesh_hel2', name: 'Stage 2 Helical (22/69)', meshType: 'cylindrical', gear1Id: 'bg_3', gear2Id: 'bg_4', efficiency: 0.985 })
  ];

  return {
    schemaVersion: GBX_SCHEMA_VERSION,
    meta: {
      name: 'Right-Angle Bevel-Helical Gearbox',
      description: '75 kW, 1800 rpm 90° spiral bevel + helical reducer (i ≈ 8.75)',
      unitSystem: 'metric'
    },
    shafts: [s1, s2, s3],
    elements,
    meshes,
    planetaryStages: [],
    useLoadSpectrum: false,
    applicationFactor: 1.0,
    loadSpectrum: []
  };
}

function buildPlanetaryPreset() {
  const sSun = createShaft({
    id: 'sh_sun',
    name: 'Sun Input Shaft',
    role: 'coaxial_sun',
    orientation: 'horizontal',
    x: 90,
    y: 260,
    length: 195,
    segments: [
      { id: 'ps1', length: 85, od: 38, idBore: 0 },
      { id: 'ps2', length: 110, od: 44, idBore: 0 }
    ]
  });

  const sPin = createShaft({
    id: 'sh_pin',
    name: 'Planet Pin (×3)',
    role: 'planet_pin',
    orientation: 'horizontal',
    x: 205,
    y: 168,
    length: 105,
    segments: [
      { id: 'pp1', length: 105, od: 32, idBore: 0 }
    ]
  });

  const sRing = createShaft({
    id: 'sh_ring',
    name: 'Stationary Ring Housing',
    role: 'coaxial_ring',
    orientation: 'horizontal',
    x: 215,
    y: 260,
    length: 105,
    segments: [
      { id: 'pr1', length: 105, od: 24, idBore: 0 }
    ]
  });

  const sCarrier = createShaft({
    id: 'sh_carrier',
    name: 'Carrier Output Shaft',
    role: 'coaxial_carrier',
    orientation: 'horizontal',
    x: 335,
    y: 260,
    length: 195,
    segments: [
      { id: 'pc1', length: 95, od: 72, idBore: 0 },
      { id: 'pc2', length: 100, od: 62, idBore: 0 }
    ]
  });

  const elements = [
    createElement('power_input', { id: 'p_in', name: 'Sun Motor Input', shaftId: 'sh_sun', z: 12, powerKW: 60, speedRPM: 1800, direction: 1 }),
    createElement('bearing', { id: 'pb_sun', name: 'Sun Support Bearing', shaftId: 'sh_sun', z: 70, bearingType: 'deep_groove', arrangement: 'locating', bore: 38, od: 85, width: 22 }),
    createElement('cylindrical_gear', { id: 'pg_sun', name: 'Sun Gear Zs', shaftId: 'sh_sun', z: 165, gearRole: 'sun', teeth: 24, module: 3.0, helixAngle: 10, hand: 'RH', toothType: 'helical', faceWidth: 46 }),

    createElement('bearing', { id: 'pb_pin', name: 'Planet Needle/CRB (×3)', shaftId: 'sh_pin', z: 50, bearingType: 'cylindrical_roller', arrangement: 'locating', bore: 32, od: 58, width: 34 }),
    createElement('cylindrical_gear', { id: 'pg_planet', name: 'Planet Gear Zp (×3)', shaftId: 'sh_pin', z: 50, gearRole: 'planet', teeth: 36, module: 3.0, helixAngle: 10, hand: 'LH', toothType: 'helical', faceWidth: 46 }),

    createElement('cylindrical_gear', { id: 'pg_ring', name: 'Internal Ring Zr', shaftId: 'sh_ring', z: 40, gearRole: 'ring', teeth: 96, module: 3.0, helixAngle: 10, hand: 'LH', toothType: 'helical', faceWidth: 46 }),
    createElement('ground_mount', { id: 'p_gnd', name: 'Fixed Ring Ground', shaftId: 'sh_ring', z: 92, mountType: 'fixed_housing' }),

    createElement('bearing', { id: 'pb_c1', name: 'Carrier Bearing C1', shaftId: 'sh_carrier', z: 42, bearingType: 'tapered_roller', arrangement: 'locating', contactDir: 1, bore: 72, od: 135, width: 32 }),
    createElement('bearing', { id: 'pb_c2', name: 'Carrier Bearing C2', shaftId: 'sh_carrier', z: 125, bearingType: 'tapered_roller', arrangement: 'locating', contactDir: -1, bore: 62, od: 125, width: 30 }),
    createElement('power_output', { id: 'p_out', name: 'Carrier Output', shaftId: 'sh_carrier', z: 180, loadShare: 1.0 })
  ];

  const planetaryStages = [
    createPlanetaryStage({
      id: 'plan_1',
      name: 'Planetary Stage 1 (24 / 36 / 96)',
      sunElementId: 'pg_sun',
      planetElementId: 'pg_planet',
      ringElementId: 'pg_ring',
      sunShaftId: 'sh_sun',
      carrierShaftId: 'sh_carrier',
      ringShaftId: 'sh_ring',
      planetPinShaftId: 'sh_pin',
      numPlanets: 3,
      fixedMember: 'ring',
      Kgamma: 1.1,
      efficiency: 0.98
    })
  ];

  return {
    schemaVersion: GBX_SCHEMA_VERSION,
    meta: {
      name: 'Single-Stage Helical Planetary Gearbox',
      description: '60 kW, 1800 rpm sun-in / carrier-out planetary stage (i = 5.00, 3 planets)',
      unitSystem: 'metric'
    },
    shafts: [sSun, sPin, sRing, sCarrier],
    elements,
    meshes: [],
    planetaryStages,
    useLoadSpectrum: false,
    applicationFactor: 1.0,
    loadSpectrum: []
  };
}

function buildThreePadPumpDrivePreset() {
  // Central input shaft driving 3 equal pump output pads spaced 120° apart (90°, 210°, 330°)
  // Net radial force on central input shaft bearings cancels to ~0 N!
  const sIn = createShaft({
    id: 'sh_pump_in',
    name: 'Central Input Shaft (S1)',
    orientation: 'horizontal',
    x: 340,
    y: 360,
    angleDeg: 0,
    length: 220,
    segments: [
      { id: 'pi_1', length: 62, od: 50, idBore: 0 },
      { id: 'pi_2', length: 96, od: 60, idBore: 0 },
      { id: 'pi_3', length: 62, od: 50, idBore: 0 }
    ]
  });

  const makePadShaft = (idx, x2d, y2d, angleDeg) => createShaft({
    id: `sh_pad_${idx}`,
    name: `Pump Pad ${idx} (${angleDeg}°)`,
    orientation: 'horizontal',
    x: x2d,
    y: y2d,
    angleDeg,
    length: 220,
    segments: [
      { id: `p${idx}_1`, length: 62, od: 45, idBore: 0 },
      { id: `p${idx}_2`, length: 96, od: 55, idBore: 0 },
      { id: `p${idx}_3`, length: 62, od: 45, idBore: 0 }
    ]
  });

  // Spaced ~120° radially around the central input shaft (upper-left, upper-right, bottom-center)
  const sPad1 = makePadShaft(1, 90, 140, 90);
  const sPad2 = makePadShaft(2, 590, 140, 210);
  const sPad3 = makePadShaft(3, 340, 630, 330);

  const elements = [
    createElement('power_input', { id: 'el_pin', name: 'Engine Flywheel Input', shaftId: 'sh_pump_in', z: 12, powerKW: 90, speedRPM: 1800, direction: 1 }),
    createElement('bearing', { id: 'brg_in_a', name: 'Input Brg A', shaftId: 'sh_pump_in', z: 45, bearingType: 'deep_groove', arrangement: 'locating', bore: 50, od: 110, width: 27 }),
    createElement('cylindrical_gear', { id: 'g_center', name: 'Central Drive Gear Z0', shaftId: 'sh_pump_in', z: 110, teeth: 42, module: 4.0, helixAngle: 0, hand: 'NONE', toothType: 'spur', faceWidth: 45, meshId: 'mesh_pad_1' }),
    createElement('bearing', { id: 'brg_in_b', name: 'Input Brg B', shaftId: 'sh_pump_in', z: 175, bearingType: 'cylindrical_roller', arrangement: 'floating', bore: 50, od: 110, width: 27 }),

    // Pad 1 (90° — Top)
    createElement('bearing', { id: 'brg_p1_a', name: 'Pad 1 Brg A', shaftId: 'sh_pad_1', z: 45, bearingType: 'deep_groove', arrangement: 'locating', bore: 45, od: 100, width: 25 }),
    createElement('cylindrical_gear', { id: 'g_pad_1', name: 'Pad 1 Gear Z1', shaftId: 'sh_pad_1', z: 110, teeth: 36, module: 4.0, helixAngle: 0, hand: 'NONE', toothType: 'spur', faceWidth: 45, meshId: 'mesh_pad_1' }),
    createElement('bearing', { id: 'brg_p1_b', name: 'Pad 1 Brg B', shaftId: 'sh_pad_1', z: 175, bearingType: 'cylindrical_roller', arrangement: 'floating', bore: 45, od: 100, width: 25 }),
    createElement('power_output', { id: 'out_pad_1', name: 'Hydraulic Pump 1', shaftId: 'sh_pad_1', z: 208, powerSplitPct: 33.333, loadShare: 1 / 3 }),

    // Pad 2 (210° — Bottom-Left)
    createElement('bearing', { id: 'brg_p2_a', name: 'Pad 2 Brg A', shaftId: 'sh_pad_2', z: 45, bearingType: 'deep_groove', arrangement: 'locating', bore: 45, od: 100, width: 25 }),
    createElement('cylindrical_gear', { id: 'g_pad_2', name: 'Pad 2 Gear Z2', shaftId: 'sh_pad_2', z: 110, teeth: 36, module: 4.0, helixAngle: 0, hand: 'NONE', toothType: 'spur', faceWidth: 45, meshId: 'mesh_pad_2' }),
    createElement('bearing', { id: 'brg_p2_b', name: 'Pad 2 Brg B', shaftId: 'sh_pad_2', z: 175, bearingType: 'cylindrical_roller', arrangement: 'floating', bore: 45, od: 100, width: 25 }),
    createElement('power_output', { id: 'out_pad_2', name: 'Hydraulic Pump 2', shaftId: 'sh_pad_2', z: 208, powerSplitPct: 33.333, loadShare: 1 / 3 }),

    // Pad 3 (330° — Bottom-Right)
    createElement('bearing', { id: 'brg_p3_a', name: 'Pad 3 Brg A', shaftId: 'sh_pad_3', z: 45, bearingType: 'deep_groove', arrangement: 'locating', bore: 45, od: 100, width: 25 }),
    createElement('cylindrical_gear', { id: 'g_pad_3', name: 'Pad 3 Gear Z3', shaftId: 'sh_pad_3', z: 110, teeth: 36, module: 4.0, helixAngle: 0, hand: 'NONE', toothType: 'spur', faceWidth: 45, meshId: 'mesh_pad_3' }),
    createElement('bearing', { id: 'brg_p3_b', name: 'Pad 3 Brg B', shaftId: 'sh_pad_3', z: 175, bearingType: 'cylindrical_roller', arrangement: 'floating', bore: 45, od: 100, width: 25 }),
    createElement('power_output', { id: 'out_pad_3', name: 'Hydraulic Pump 3', shaftId: 'sh_pad_3', z: 208, powerSplitPct: 33.334, loadShare: 1 / 3 })
  ];

  const meshes = [
    createMesh({ id: 'mesh_pad_1', name: 'Input → Pump Pad 1 (90°)', meshType: 'cylindrical', gear1Id: 'g_center', gear2Id: 'g_pad_1', efficiency: 0.985 }),
    createMesh({ id: 'mesh_pad_2', name: 'Input → Pump Pad 2 (210°)', meshType: 'cylindrical', gear1Id: 'g_center', gear2Id: 'g_pad_2', efficiency: 0.985 }),
    createMesh({ id: 'mesh_pad_3', name: 'Input → Pump Pad 3 (330°)', meshType: 'cylindrical', gear1Id: 'g_center', gear2Id: 'g_pad_3', efficiency: 0.985 })
  ];

  return {
    schemaVersion: GBX_SCHEMA_VERSION,
    meta: {
      name: '3-Pad Hydraulic Pump Drive',
      description: '90 kW, 1800 rpm central input gear driving 3 balanced pump pads at 90°, 210°, 330° (zero net radial load on input bearings)',
      unitSystem: 'metric'
    },
    shafts: [sIn, sPad1, sPad2, sPad3],
    elements,
    meshes,
    planetaryStages: [],
    useLoadSpectrum: false,
    applicationFactor: 1.0,
    loadSpectrum: []
  };
}

function buildHybridPowerSplitPreset() {
  // 4-Shaft Parallel-Axis Power-Split Hybrid (e-CVT):
  //   - MG1 (Sun G1, left) + ICE (Carrier, right) + Planetary (G1=34 / G2=26 / G3=86, x4 planets)
  //   - ICE Carrier Shaft (Ø30 mm) passes concentrically THROUGH the hollow Ring/G4 Drum (ID Ø40 / OD Ø60 mm)
  //   - Ring splined to G4 (59T) -> meshes with Countershaft G6 (77T)
  //   - MG2 (left, Power Assist) drives G8 (26T) -> meshes with Countershaft G7 (86T)
  //   - Countershaft G5 (22T) -> meshes with Final Drive Differential G9 (69T)
  //   - Load spectrum: 49.5% moderate city, 49.5% moderate highway, 1% full-power acceleration
  const sSun = createShaft({
    id: 'sh_hyb_sun',
    name: 'MG1 Sun Shaft',
    role: 'coaxial_sun',
    orientation: 'horizontal',
    x: 55,
    y: 200,
    angleDeg: 90,
    length: 195,
    segments: [
      { id: 'hs_1', length: 90, od: 30, idBore: 0 },
      { id: 'hs_2', length: 55, od: 35, idBore: 0 },
      { id: 'hs_3', length: 50, od: 35, idBore: 0 }
    ]
  });

  const sPin = createShaft({
    id: 'sh_hyb_pin',
    name: 'Planet Pin (×4)',
    role: 'planet_pin',
    orientation: 'horizontal',
    x: 190,
    y: 129,
    angleDeg: 90,
    length: 80,
    segments: [{ id: 'hp_1', length: 80, od: 22, idBore: 0 }]
  });

  // Passes through the Ø40 mm bore of the hollow Ring/G6 Drum (Ø30 mm through-shaft -> 5 mm radial clearance)
  const sCar = createShaft({
    id: 'sh_hyb_car',
    name: 'ICE Carrier Shaft',
    role: 'coaxial_carrier',
    orientation: 'horizontal',
    x: 255,
    y: 200,
    angleDeg: 90,
    length: 225,
    segments: [
      { id: 'hc_1', length: 145, od: 30, idBore: 0 },
      { id: 'hc_2', length: 80, od: 35, idBore: 0 }
    ]
  });

  // Hollow quill drum (ID Ø40 mm, OD Ø60 mm) enclosing the Ø30 mm ICE Carrier Shaft
  const sRing = createShaft({
    id: 'sh_hyb_ring',
    name: 'Ring / G4 Drum',
    role: 'coaxial_ring',
    orientation: 'horizontal',
    x: 210,
    y: 200,
    angleDeg: 90,
    length: 180,
    segments: [{ id: 'hr_1', length: 180, od: 60, idBore: 40 }]
  });

  const sCounter = createShaft({
    id: 'sh_hyb_cnt',
    name: 'Countershaft (G5/G6/G7)',
    orientation: 'horizontal',
    x: 175,
    y: 381,
    angleDeg: 270,
    length: 285,
    segments: [
      { id: 'hcnt_1', length: 55, od: 45, idBore: 0 },
      { id: 'hcnt_2', length: 175, od: 52, idBore: 0 },
      { id: 'hcnt_3', length: 55, od: 45, idBore: 0 }
    ]
  });

  const sMG2 = createShaft({
    id: 'sh_hyb_mg2',
    name: 'MG2 Traction Shaft (G8)',
    orientation: 'horizontal',
    x: 205,
    y: 530,
    angleDeg: 210,
    length: 230,
    segments: [
      { id: 'hm2_1', length: 70, od: 40, idBore: 0 },
      { id: 'hm2_2', length: 125, od: 40, idBore: 0 },
      { id: 'hm2_3', length: 35, od: 35, idBore: 0 }
    ]
  });

  const sDiff = createShaft({
    id: 'sh_hyb_diff',
    name: 'Final Drive Axle (G9)',
    orientation: 'horizontal',
    x: 155,
    y: 720,
    angleDeg: 330,
    length: 205,
    segments: [
      { id: 'hdf_1', length: 60, od: 65, idBore: 0 },
      { id: 'hdf_2', length: 85, od: 72, idBore: 0 },
      { id: 'hdf_3', length: 60, od: 65, idBore: 0 }
    ]
  });

  const elements = [
    // MG1 (top/left of sun shaft) + Sun gear
    createElement('power_input', {
      id: 'in_mg1', name: 'MG1 Variator (Sun)', shaftId: 'sh_hyb_sun', z: 18,
      controlMode: 'speed_variator', speedRPM: 9000, direction: 1, powerKW: 0
    }),
    createElement('bearing', { id: 'brg_hs1', name: 'MG1 Support Brg', shaftId: 'sh_hyb_sun', z: 62, bearingType: 'deep_groove', arrangement: 'locating', bore: 30, od: 62, width: 16 }),
    createElement('cylindrical_gear', { id: 'g_hyb_s', name: 'Sun Gear (z=34)', shaftId: 'sh_hyb_sun', z: 175, gearRole: 'sun', teeth: 34, module: 2.25, helixAngle: 18, hand: 'RH', toothType: 'helical', faceWidth: 30 }),

    // Planet pinions (x4)
    createElement('bearing', { id: 'brg_hp1', name: 'Planet Brg (×4)', shaftId: 'sh_hyb_pin', z: 40, bearingType: 'cylindrical_roller', arrangement: 'locating', bore: 22, od: 40, width: 24 }),
    createElement('cylindrical_gear', { id: 'g_hyb_p', name: 'Planet Gear (z=26)', shaftId: 'sh_hyb_pin', z: 40, gearRole: 'planet', teeth: 26, module: 2.25, helixAngle: 18, hand: 'LH', toothType: 'helical', faceWidth: 30 }),

    // ICE (bottom/right of carrier shaft, emerging past hollow Ring/G6 Drum)
    createElement('bearing', { id: 'brg_hc1', name: 'Carrier Support Brg', shaftId: 'sh_hyb_car', z: 165, bearingType: 'deep_groove', arrangement: 'locating', bore: 35, od: 72, width: 17 }),
    createElement('power_input', {
      id: 'in_ice', name: 'ICE Engine (Carrier)', shaftId: 'sh_hyb_car', z: 208,
      controlMode: 'power_speed', speedRPM: 6000, direction: 1, powerKW: 110
    }),

    // Hollow Ring drum (ID Ø40 / OD Ø60) splined to external G4
    createElement('cylindrical_gear', { id: 'g_hyb_r', name: 'Internal Ring (z=86)', shaftId: 'sh_hyb_ring', z: 20, gearRole: 'ring', teeth: 86, module: 2.25, helixAngle: 18, hand: 'LH', toothType: 'helical', faceWidth: 30 }),
    createElement('bearing', { id: 'brg_hr1', name: 'Ring Drum Brg A', shaftId: 'sh_hyb_ring', z: 62, bearingType: 'deep_groove', arrangement: 'locating', bore: 60, od: 95, width: 18 }),
    createElement('cylindrical_gear', { id: 'g_hyb_6', name: 'Ring Output G4 (z=59)', shaftId: 'sh_hyb_ring', z: 110, gearRole: 'external', teeth: 59, module: 2.5, helixAngle: 20, hand: 'RH', toothType: 'helical', faceWidth: 32, meshId: 'mesh_hyb_63' }),
    createElement('bearing', { id: 'brg_hr2', name: 'Ring Drum Brg B', shaftId: 'sh_hyb_ring', z: 158, bearingType: 'cylindrical_roller', arrangement: 'floating', bore: 60, od: 95, width: 18 }),

    // Countershaft carrying G5, G6, G7
    createElement('bearing', { id: 'brg_cnt_a', name: 'Counter TRB-A', shaftId: 'sh_hyb_cnt', z: 28, bearingType: 'tapered_roller', arrangement: 'locating', contactDir: 1, bore: 45, od: 100, width: 27 }),
    createElement('cylindrical_gear', { id: 'g_hyb_4', name: 'Final Drive Pinion G5 (z=22)', shaftId: 'sh_hyb_cnt', z: 80, teeth: 22, module: 3.5, helixAngle: 24, hand: 'LH', toothType: 'helical', faceWidth: 42, meshId: 'mesh_hyb_45' }),
    createElement('cylindrical_gear', { id: 'g_hyb_3', name: 'Ring Driven G6 (z=77)', shaftId: 'sh_hyb_cnt', z: 145, teeth: 77, module: 2.5, helixAngle: 20, hand: 'LH', toothType: 'helical', faceWidth: 32, meshId: 'mesh_hyb_63' }),
    createElement('cylindrical_gear', { id: 'g_hyb_2', name: 'MG2 Driven G7 (z=86)', shaftId: 'sh_hyb_cnt', z: 205, teeth: 86, module: 2.5, helixAngle: 20, hand: 'LH', toothType: 'helical', faceWidth: 36, meshId: 'mesh_hyb_12' }),
    createElement('bearing', { id: 'brg_cnt_b', name: 'Counter TRB-B', shaftId: 'sh_hyb_cnt', z: 257, bearingType: 'tapered_roller', arrangement: 'locating', contactDir: -1, bore: 45, od: 100, width: 27 }),

    // MG2 Traction Motor (left of MG2 shaft) + G8
    createElement('power_input', {
      id: 'in_mg2', name: 'MG2 Traction Motor', shaftId: 'sh_hyb_mg2', z: 18,
      controlMode: 'power_assist', speedRPM: 0, direction: 1, powerKW: 75
    }),
    createElement('bearing', { id: 'brg_m2_a', name: 'MG2 Rotor Brg A', shaftId: 'sh_hyb_mg2', z: 52, bearingType: 'deep_groove', arrangement: 'locating', bore: 40, od: 90, width: 23 }),
    createElement('cylindrical_gear', { id: 'g_hyb_1', name: 'MG2 Pinion G8 (z=26)', shaftId: 'sh_hyb_mg2', z: 175, teeth: 26, module: 2.5, helixAngle: 20, hand: 'RH', toothType: 'helical', faceWidth: 36, meshId: 'mesh_hyb_12' }),
    createElement('bearing', { id: 'brg_m2_b', name: 'MG2 Pinion Brg B', shaftId: 'sh_hyb_mg2', z: 212, bearingType: 'deep_groove', arrangement: 'floating', bore: 35, od: 72, width: 17 }),

    // Final Drive Differential G9 + Axle Output
    createElement('bearing', { id: 'brg_df_a', name: 'Diff TRB-A', shaftId: 'sh_hyb_diff', z: 32, bearingType: 'tapered_roller', arrangement: 'locating', contactDir: 1, bore: 65, od: 120, width: 31 }),
    createElement('cylindrical_gear', { id: 'g_hyb_5', name: 'Final Drive Gear G9 (z=69)', shaftId: 'sh_hyb_diff', z: 100, teeth: 69, module: 3.5, helixAngle: 24, hand: 'RH', toothType: 'helical', faceWidth: 42, meshId: 'mesh_hyb_45' }),
    createElement('bearing', { id: 'brg_df_b', name: 'Diff TRB-B', shaftId: 'sh_hyb_diff', z: 162, bearingType: 'tapered_roller', arrangement: 'locating', contactDir: -1, bore: 65, od: 120, width: 31 }),
    createElement('power_output', {
      id: 'out_hyb', name: 'Differential Axle Output', shaftId: 'sh_hyb_diff', z: 190,
      loadMode: 'power_split', powerSplitPct: 100, loadShare: 1.0
    })
  ];

  const meshes = [
    createMesh({ id: 'mesh_hyb_63', name: 'Ring Transfer (G4/G6)', meshType: 'cylindrical', gear1Id: 'g_hyb_6', gear2Id: 'g_hyb_3', efficiency: 0.985 }),
    createMesh({ id: 'mesh_hyb_12', name: 'MG2 Reduction (G8/G7)', meshType: 'cylindrical', gear1Id: 'g_hyb_1', gear2Id: 'g_hyb_2', efficiency: 0.985 }),
    createMesh({ id: 'mesh_hyb_45', name: 'Final Drive (G5/G9)', meshType: 'cylindrical', gear1Id: 'g_hyb_4', gear2Id: 'g_hyb_5', efficiency: 0.985 })
  ];

  const planetaryStages = [
    createPlanetaryStage({
      id: 'plan_hyb',
      name: 'Power-Split Planetary (34/26/86, R=2.53)',
      sunElementId: 'g_hyb_s',
      planetElementId: 'g_hyb_p',
      ringElementId: 'g_hyb_r',
      sunShaftId: 'sh_hyb_sun',
      carrierShaftId: 'sh_hyb_car',
      ringShaftId: 'sh_hyb_ring',
      planetPinShaftId: 'sh_hyb_pin',
      numPlanets: 4,
      fixedMember: 'none',
      Kgamma: 1.1,
      efficiency: 0.985,
      carrierAxialOffset: 25,
      carrierAttachZ: 0
    })
  ];

  return {
    schemaVersion: GBX_SCHEMA_VERSION,
    meta: {
      name: 'Power-Split Hybrid (e-CVT)',
      description: '4-shaft parallel e-CVT: ICE (110 kW @ 6000 rpm) on Carrier, MG1 on Sun (G1), MG2 (75 kW assist) on G8↔G7, Ring (G3) splined to G4↔G6, Countershaft (G5/G6/G7) → Final Drive G9. Load spectrum: 49.5% city, 49.5% highway, 1% full-power accel.',
      unitSystem: 'metric'
    },
    shafts: [sSun, sPin, sCar, sRing, sCounter, sMG2, sDiff],
    elements,
    meshes,
    planetaryStages,
    useLoadSpectrum: true,
    applicationFactor: 1.0,
    loadSpectrum: [
      { frequency: 0.495, torqueFactor: 0.30, speedFactor: 0.35 },
      { frequency: 0.495, torqueFactor: 0.42, speedFactor: 0.72 },
      { frequency: 0.010, torqueFactor: 1.00, speedFactor: 1.00 }
    ]
  };
}

function buildHydraulicIVTPreset() {
  const sSun = createShaft({
    id: 'sh_ivt_sun',
    name: 'Hydrostat Sun Shaft',
    role: 'coaxial_sun',
    orientation: 'horizontal',
    x: 80,
    y: 260,
    length: 190,
    segments: [
      { id: 'is_1', length: 65, od: 40, idBore: 0 },
      { id: 'is_2', length: 60, od: 45, idBore: 0 },
      { id: 'is_3', length: 65, od: 40, idBore: 0 }
    ]
  });

  const sPin = createShaft({
    id: 'sh_ivt_pin',
    name: 'Planet Pin (×3)',
    role: 'planet_pin',
    orientation: 'horizontal',
    x: 195,
    y: 165,
    length: 90,
    segments: [{ id: 'ip_1', length: 90, od: 25, idBore: 0 }]
  });

  const sCar = createShaft({
    id: 'sh_ivt_car',
    name: 'Diesel Carrier Shaft',
    role: 'coaxial_carrier',
    orientation: 'horizontal',
    x: 375,
    y: 260,
    length: 180,
    segments: [{ id: 'ic_1', length: 180, od: 55, idBore: 0 }]
  });

  const sRing = createShaft({
    id: 'sh_ivt_ring',
    name: 'Final Drive Ring Shaft',
    role: 'coaxial_ring',
    orientation: 'horizontal',
    x: 150,
    y: 260,
    length: 200,
    segments: [{ id: 'ir_1', length: 200, od: 60, idBore: 30 }]
  });

  const elements = [
    createElement('power_input', {
      id: 'in_hydro', name: 'Hydraulic Variator (Sun)', shaftId: 'sh_ivt_sun', z: 15,
      controlMode: 'speed_variator', speedRPM: 5400, direction: 1, powerKW: 0
    }),
    createElement('bearing', { id: 'brg_is1', name: 'Sun Brg', shaftId: 'sh_ivt_sun', z: 45, bearingType: 'deep_groove', arrangement: 'locating', bore: 40, od: 80, width: 18 }),
    createElement('cylindrical_gear', { id: 'g_ivt_s', name: 'Sun Gear (z=24)', shaftId: 'sh_ivt_sun', z: 160, gearRole: 'sun', teeth: 24, module: 3.0, helixAngle: 0, hand: 'NONE', toothType: 'spur', faceWidth: 34 }),

    createElement('cylindrical_gear', { id: 'g_ivt_p', name: 'Planet Gear (z=24)', shaftId: 'sh_ivt_pin', z: 45, gearRole: 'planet', teeth: 24, module: 3.0, helixAngle: 0, hand: 'NONE', toothType: 'spur', faceWidth: 34 }),
    createElement('cylindrical_gear', { id: 'g_ivt_r', name: 'Ring Gear (z=72)', shaftId: 'sh_ivt_ring', z: 90, gearRole: 'ring', teeth: 72, module: 3.0, helixAngle: 0, hand: 'NONE', toothType: 'spur', faceWidth: 34 }),

    createElement('bearing', { id: 'brg_ic1', name: 'Carrier Brg', shaftId: 'sh_ivt_car', z: 50, bearingType: 'tapered_roller', arrangement: 'locating', contactDir: 1, bore: 55, od: 100, width: 25 }),
    createElement('power_input', {
      id: 'in_diesel', name: 'Diesel Engine (Carrier)', shaftId: 'sh_ivt_car', z: 165,
      controlMode: 'power_speed', speedRPM: 1800, direction: 1, powerKW: 120
    }),

    createElement('bearing', { id: 'brg_ir1', name: 'Output Ring Brg', shaftId: 'sh_ivt_ring', z: 30, bearingType: 'cylindrical_roller', arrangement: 'floating', bore: 60, od: 110, width: 22 }),
    createElement('power_output', {
      id: 'out_ivt', name: 'Tractor Axle Load', shaftId: 'sh_ivt_ring', z: 185,
      loadMode: 'fixed_torque', loadTorqueNm: 450
    })
  ];

  const planetaryStages = [
    createPlanetaryStage({
      id: 'plan_ivt',
      name: 'Hydraulic IVT Planetary (R=3.0)',
      sunElementId: 'g_ivt_s',
      planetElementId: 'g_ivt_p',
      ringElementId: 'g_ivt_r',
      sunShaftId: 'sh_ivt_sun',
      carrierShaftId: 'sh_ivt_car',
      ringShaftId: 'sh_ivt_ring',
      planetPinShaftId: 'sh_ivt_pin',
      numPlanets: 3,
      fixedMember: 'none',
      Kgamma: 1.1,
      efficiency: 0.98
    })
  ];

  return {
    schemaVersion: GBX_SCHEMA_VERSION,
    meta: {
      name: 'Hydraulic IVT (Power-Split)',
      description: '2-DOF planetary (24/24/72, R=3.0): Diesel on Carrier (1800 rpm), Hydrostat on Sun (7200 rpm = 0 rpm Geared Neutral; 5400 rpm = 600 rpm; 1800 rpm = 1:1 lockup)',
      unitSystem: 'metric'
    },
    shafts: [sSun, sPin, sCar, sRing],
    elements,
    meshes: [],
    planetaryStages,
    useLoadSpectrum: false,
    applicationFactor: 1.0,
    loadSpectrum: []
  };
}

function buildTwoStageWheelDrivePreset() {
  // Compact 2-Stage Common-Ring Wheel / Track Drive (Left -> Right):
  //   [Motor + Fixed Hub & TRB Pair] -> [Stage 2 Planetary (Hollow Sun 2)] -> [Compact Spline] -> [Stage 1 Planetary (Integral Sun 1)]
  //   - Long Stage 1 Sun shaft (Ø30 mm, integral Sun 1) extends from left motor through hollow Fixed Spindle, hollow Sun 2, and hollow Carrier 1
  //   - Common Output Ring Hub (Ø286 OD / Ø262 ID, L=280 mm) encloses both stages and rides on TRB pair on the Fixed Spindle
  const sSun1 = createShaft({
    id: 'sh_wd_s1',
    name: 'Stage 1 Sun Shaft (Input)',
    role: 'coaxial_sun',
    orientation: 'horizontal',
    x: 30,
    y: 280,
    length: 310,
    segments: [{ id: 'ws1_1', length: 310, od: 30, idBore: 0 }]
  });

  // Fixed Hub / Axle Spindle on the left (Ø200 OD TRB journal, Ø62 ID bore clearing Ø30 mm input shaft & 6206 bearing)
  const sCar2 = createShaft({
    id: 'sh_wd_c2',
    name: 'Fixed Hub / Stage 2 Carrier',
    role: 'coaxial_carrier',
    orientation: 'horizontal',
    x: 70,
    y: 280,
    length: 130,
    segments: [{ id: 'wc2_1', length: 130, od: 200, idBore: 62 }]
  });

  // Hollow Stage 2 Sun (Ø48 OD / Ø36 ID bore clearing Ø30 mm Stage 1 Sun shaft)
  const sSun2 = createShaft({
    id: 'sh_wd_s2',
    name: 'Stage 2 Sun (Hollow)',
    role: 'coaxial_sun',
    orientation: 'horizontal',
    x: 205,
    y: 280,
    length: 64,
    segments: [{ id: 'ws2_1', length: 64, od: 48, idBore: 36 }]
  });

  const sPin2 = createShaft({
    id: 'sh_wd_p2',
    name: 'Stage 2 Planet Pin (×4)',
    role: 'planet_pin',
    orientation: 'horizontal',
    x: 198,
    y: 211,
    length: 60,
    segments: [{ id: 'wp2_1', length: 60, od: 24, idBore: 0 }]
  });

  // Hollow Stage 1 Carrier connecting Stage 1 back to Stage 2 Sun via compact 22.8 mm spline (60% of Stage 2 planet face width)
  const sCar1 = createShaft({
    id: 'sh_wd_c1',
    name: 'Stage 1 Carrier (Hollow)',
    role: 'coaxial_carrier',
    orientation: 'horizontal',
    x: 258,
    y: 280,
    length: 35,
    segments: [{ id: 'wc1_1', length: 35, od: 54, idBore: 36 }]
  });

  const sPin1 = createShaft({
    id: 'sh_wd_p1',
    name: 'Stage 1 Planet Pin (×3)',
    role: 'planet_pin',
    orientation: 'horizontal',
    x: 291,
    y: 212.5,
    length: 54,
    segments: [{ id: 'wp1_1', length: 54, od: 20, idBore: 0 }]
  });

  // Compact outer rotating wheel/track hub drum enclosing TRB pair + Stage 2 + Stage 1 (Ø262 mm ID / Ø286 mm OD)
  const sRing = createShaft({
    id: 'sh_wd_ring',
    name: 'Common Output Ring Hub',
    role: 'coaxial_ring',
    orientation: 'horizontal',
    x: 95,
    y: 280,
    length: 280,
    segments: [{ id: 'wr_1', length: 280, od: 286, idBore: 262 }]
  });

  const elements = [
    // Left-side Hydraulic Motor + Input Bearing + Integral Stage 1 Sun (at far right of through-shaft)
    createElement('power_input', {
      id: 'in_wd', name: 'Hydraulic Track Motor', shaftId: 'sh_wd_s1', z: 16,
      controlMode: 'power_speed', powerKW: 40, speedRPM: 1500, direction: 1
    }),
    createElement('bearing', {
      id: 'brg_ws1', name: 'Input Brg', shaftId: 'sh_wd_s1', z: 44,
      bearingType: 'deep_groove', arrangement: 'locating',
      innerRaceType: 'shaft', outerRaceType: 'shaft', outerRaceShaftId: 'sh_wd_c2',
      bore: 30, od: 62, width: 16
    }),
    createElement('cylindrical_gear', {
      id: 'g_wd_s1', name: 'Sun 1 (z=18)', shaftId: 'sh_wd_s1', z: 288,
      gearRole: 'sun', hubConnection: 'integral',
      teeth: 18, module: 3.0, helixAngle: 0, hand: 'NONE', toothType: 'spur', faceWidth: 32
    }),

    // Fixed Hub ground mount on left
    createElement('ground_mount', { id: 'gnd_wd_c2', name: 'Fixed Hub Mount', shaftId: 'sh_wd_c2', z: 28 }),

    // Hub Main Tapered Roller Bearings (to the left of Stage 2 Carrier: inner race on Fixed Hub Ø200, outer race in Ring Hub Ø262 bore)
    createElement('bearing', {
      id: 'brg_wr1', name: 'Hub Main TRB-A', shaftId: 'sh_wd_ring', z: 35,
      bearingType: 'tapered_roller', arrangement: 'locating', contactDir: 1,
      innerRaceType: 'shaft', innerRaceShaftId: 'sh_wd_c2',
      outerRaceType: 'shaft', outerRaceShaftId: 'sh_wd_ring',
      bore: 200, od: 262, width: 30
    }),
    createElement('bearing', {
      id: 'brg_wr2', name: 'Hub Main TRB-B', shaftId: 'sh_wd_ring', z: 75,
      bearingType: 'tapered_roller', arrangement: 'locating', contactDir: -1,
      innerRaceType: 'shaft', innerRaceShaftId: 'sh_wd_c2',
      outerRaceType: 'shaft', outerRaceShaftId: 'sh_wd_ring',
      bore: 200, od: 262, width: 30
    }),

    // Stage 2 Planetary (X = 228)
    createElement('cylindrical_gear', { id: 'g_wd_s2', name: 'Sun 2 (z=20)', shaftId: 'sh_wd_s2', z: 23, gearRole: 'sun', teeth: 20, module: 3.0, helixAngle: 0, hand: 'NONE', toothType: 'spur', faceWidth: 38 }),
    createElement('cylindrical_gear', { id: 'g_wd_p2', name: 'Planet 2 (z=26)', shaftId: 'sh_wd_p2', z: 30, gearRole: 'planet', teeth: 26, module: 3.0, helixAngle: 0, hand: 'NONE', toothType: 'spur', faceWidth: 38 }),
    createElement('cylindrical_gear', { id: 'g_wd_r2', name: 'Ring 2 (z=72)', shaftId: 'sh_wd_ring', z: 133, gearRole: 'ring', teeth: 72, module: 3.0, helixAngle: 0, hand: 'NONE', toothType: 'spur', faceWidth: 38 }),

    // Compact Internal-External Spline Coupler between Stage 1 Carrier and Stage 2 Sun (22.8 mm = 60% of 38 mm Stage 2 planet width)
    createElement('coupling', {
      id: 'coup_wd_12', name: 'C1→S2 Spline', shaftId: 'sh_wd_c1', z: 14,
      couplingType: 'rigid', width: 22.8, engagedWidth1: 11.4, engagedWidth2: 11.4, hasSecondInterface: true,
      linkedShaftId: 'sh_wd_s2'
    }),

    // Stage 1 Planetary (X = 318)
    createElement('cylindrical_gear', { id: 'g_wd_p1', name: 'Planet 1 (z=27)', shaftId: 'sh_wd_p1', z: 27, gearRole: 'planet', teeth: 27, module: 3.0, helixAngle: 0, hand: 'NONE', toothType: 'spur', faceWidth: 32 }),
    createElement('cylindrical_gear', { id: 'g_wd_r1', name: 'Ring 1 (z=72)', shaftId: 'sh_wd_ring', z: 223, gearRole: 'ring', teeth: 72, module: 3.0, helixAngle: 0, hand: 'NONE', toothType: 'spur', faceWidth: 32 }),

    // Rotating Wheel / Track Hub Output on outer drum
    createElement('power_output', {
      id: 'out_wd_hub', name: 'Wheel / Track Hub Output', shaftId: 'sh_wd_ring', z: 264,
      loadMode: 'power_split', powerSplitPct: 100
    })
  ];

  const planetaryStages = [
    createPlanetaryStage({
      id: 'plan_wd_1',
      name: 'Stage 1 (18/27/72, R₁=4.0)',
      sunElementId: 'g_wd_s1',
      planetElementId: 'g_wd_p1',
      ringElementId: 'g_wd_r1',
      sunShaftId: 'sh_wd_s1',
      carrierShaftId: 'sh_wd_c1',
      ringShaftId: 'sh_wd_ring',
      planetPinShaftId: 'sh_wd_p1',
      numPlanets: 3,
      fixedMember: 'none',
      Kgamma: 1.1,
      efficiency: 0.98,
      carrierAxialOffset: -25,
      carrierAttachZ: 35
    }),
    createPlanetaryStage({
      id: 'plan_wd_2',
      name: 'Stage 2 (20/26/72, R₂=3.6)',
      sunElementId: 'g_wd_s2',
      planetElementId: 'g_wd_p2',
      ringElementId: 'g_wd_r2',
      sunShaftId: 'sh_wd_s2',
      carrierShaftId: 'sh_wd_c2',
      ringShaftId: 'sh_wd_ring',
      planetPinShaftId: 'sh_wd_p2',
      numPlanets: 4,
      fixedMember: 'carrier',
      Kgamma: 1.1,
      efficiency: 0.98,
      carrierAxialOffset: -28,
      carrierAttachZ: 130
    })
  ];

  return {
    schemaVersion: GBX_SCHEMA_VERSION,
    meta: {
      name: '2-Stage Common-Ring Wheel Drive',
      description: 'Compact wheel drive: 40 kW, 1500 rpm left motor drives integral Sun 1 through hollow Fixed Hub & Sun 2; TRB pair left of grounded Stage 2 Carrier; Carrier 1 splined to Sun 2; common rotating Ring Hub (-22.0 : 1)',
      unitSystem: 'metric'
    },
    shafts: [sSun1, sCar2, sSun2, sPin2, sCar1, sPin1, sRing],
    elements,
    meshes: [],
    planetaryStages,
    useLoadSpectrum: false,
    applicationFactor: 1.0,
    loadSpectrum: []
  };
}

/**
 * Full 4-Wheel Bogie Tandem Axle (Forestry / Heavy Off-Highway):
 *  - Stage 1: 4.111:1 Spiral Bevel Differential (z = 9 / 37)
 *  - Stage 2: Left & Right 1.690:1 Spur Walking Beams (29T input -> 3× 35T idlers/arm -> 49T output)
 *             arranged in a 20° downward inverted-V (200° front arm, 340° rear arm)
 *  - Stage 3: 4× Outboard 5.867:1 Spur Wheel-End Planetaries (z_s=15, z_p=28, z_r=73, ×4 planets)
 *  - Overall Ratio: 4.111 × 1.690 × 5.867 = 40.75:1
 *  - Power Split: 50/50 Left-Right, 25/75 Front-Rear -> 12.5% LF, 37.5% LR, 12.5% RF, 37.5% RR
 *  - Load Spectrum (total power at diff pinion, nominal = 200 hp / 149.14 kW @ 300 rpm, T_nom = 4747.3 N·m):
 *      5%  200 hp @  300 rpm -> torqueFactor 1.0000, speedFactor 1.000
 *      5%  200 hp @  900 rpm -> torqueFactor 0.3333, speedFactor 3.000
 *     40%  100 hp @ 1200 rpm -> torqueFactor 0.1250, speedFactor 4.000
 *     50%   60 hp @ 1200 rpm -> torqueFactor 0.0750, speedFactor 4.000
 */
function buildBogieTandemAxlePreset() {
  const shafts = [];
  const elements = [];
  const meshes = [];
  const planetaryStages = [];

  // 1. Differential Bevel Input Pinion Shaft (vertical in 2D, horizontal +Z driveshaft in 3D via angleDeg=0)
  const sDiffIn = createShaft({
    id: 'sh_bg_in',
    name: 'Diff Bevel Pinion Shaft (S1)',
    orientation: 'vertical',
    angleDeg: 0,
    x: 680,
    y: 10,
    length: 250,
    segments: [
      { id: 'sbg_in_a', length: 90, od: 65, idBore: 0 },
      { id: 'sbg_in_b', length: 160, od: 75, idBore: 0 }
    ]
  });
  shafts.push(sDiffIn);

  // 2. Three Coaxial Axle Shafts: Left Bogie Input <-> Central Diff Carrier <-> Right Bogie Input
  //    Connected via Left & Right coaxial spline couplings (keeping bogie input bending isolated from diff carrier).
  const sLeftIn = createShaft({
    id: 'sh_bg_lin',
    name: 'Left Bogie Input Shaft',
    orientation: 'horizontal',
    x: 340,
    y: 440,
    length: 160,
    segments: [{ id: 'sbg_lin_1', length: 160, od: 75, idBore: 0 }]
  });
  const sAxle = createShaft({
    id: 'sh_bg_axle',
    name: 'Central Differential Shaft',
    orientation: 'horizontal',
    x: 504,
    y: 440,
    length: 352,
    segments: [
      { id: 'sbg_ax_l', length: 44, od: 75, idBore: 0 },
      { id: 'sbg_ax_c', length: 264, od: 90, idBore: 0 },
      { id: 'sbg_ax_r', length: 44, od: 75, idBore: 0 }
    ]
  });
  const sRightIn = createShaft({
    id: 'sh_bg_rin',
    name: 'Right Bogie Input Shaft',
    orientation: 'horizontal',
    x: 860,
    y: 440,
    length: 160,
    segments: [{ id: 'sbg_rin_1', length: 160, od: 75, idBore: 0 }]
  });
  shafts.push(sLeftIn, sAxle, sRightIn);

  elements.push(
    // Nominal motor = Peak torque bin: 100 kW @ 300 rpm -> T_nom = 3183.1 N·m
    createElement('power_input', {
      id: 'in_bg', name: 'Driveshaft Input (100 kW)', shaftId: 'sh_bg_in', z: 14,
      powerKW: 100, speedRPM: 300, direction: 1
    }),
    createElement('bearing', {
      id: 'brg_bg_in1', name: 'Pinion TRB-A', shaftId: 'sh_bg_in', z: 52,
      bearingType: 'tapered_roller', arrangement: 'locating', contactDir: 1, bore: 65, od: 130, width: 32
    }),
    createElement('bearing', {
      id: 'brg_bg_in2', name: 'Pinion TRB-B', shaftId: 'sh_bg_in', z: 132,
      bearingType: 'tapered_roller', arrangement: 'locating', contactDir: -1, bore: 75, od: 145, width: 34
    }),
    createElement('bevel_gear', {
      id: 'bg_diff_pin', name: 'Diff Bevel Pinion (9T)', shaftId: 'sh_bg_in', z: 214,
      teeth: 9, module: 13.125, spiralAngle: 35, hand: 'LH', toothType: 'spiral',
      faceWidth: 63, materialQuality: 'ME', shaftAngle: 90, coneSide: 1, hubConnection: 'integral', meshId: 'mesh_bg_diff'
    }),

    // Left Bogie Input Shaft (world X = 340..500; 29T pinion at world X = 410)
    createElement('bearing', {
      id: 'brg_bg_lin1', name: 'Left Bogie In Brg-A', shaftId: 'sh_bg_lin', z: 22,
      bearingType: 'cylindrical_roller', arrangement: 'locating', bore: 75, od: 130, width: 24
    }),
    createElement('cylindrical_gear', {
      id: 'g_bg_lin', name: 'Left Bogie Input (29T)', shaftId: 'sh_bg_lin', z: 70,
      teeth: 29, module: 7.5, pressureAngle: 20, helixAngle: 0, hand: 'NONE', toothType: 'spur',
      faceWidth: 57.2, profileShift: 0.5, hubConnection: 'spline', meshId: 'mesh_bg_lf1'
    }),
    createElement('bearing', {
      id: 'brg_bg_lin2', name: 'Left Bogie In Brg-B', shaftId: 'sh_bg_lin', z: 118,
      bearingType: 'cylindrical_roller', arrangement: 'floating', bore: 75, od: 130, width: 24
    }),
    createElement('coupling', {
      id: 'coup_bg_l', name: 'Left Diff Spline Coupling', shaftId: 'sh_bg_lin', z: 152,
      couplingType: 'rigid', width: 36, engagedWidth1: 18, engagedWidth2: 18,
      hasSecondInterface: true, linkedShaftId: 'sh_bg_axle'
    }),

    // Central Differential Shaft (world X = 504..856; 37T bevel ring at world X = 680)
    createElement('bearing', {
      id: 'brg_bg_axl', name: 'Diff Carrier TRB-L', shaftId: 'sh_bg_axle', z: 76,
      bearingType: 'tapered_roller', arrangement: 'locating', contactDir: 1, bore: 90, od: 165, width: 38
    }),
    createElement('bevel_gear', {
      id: 'bg_diff_ring', name: 'Diff Bevel Ring (37T)', shaftId: 'sh_bg_axle', z: 176,
      teeth: 37, module: 13.125, spiralAngle: 35, hand: 'RH', toothType: 'spiral',
      faceWidth: 63, materialQuality: 'ME', shaftAngle: 90, coneSide: -1, hubConnection: 'spline', meshId: 'mesh_bg_diff'
    }),
    createElement('bearing', {
      id: 'brg_bg_axr', name: 'Diff Carrier TRB-R', shaftId: 'sh_bg_axle', z: 276,
      bearingType: 'tapered_roller', arrangement: 'locating', contactDir: -1, bore: 90, od: 165, width: 38
    }),

    // Right Bogie Input Shaft (world X = 860..1020; 29T pinion at world X = 950)
    createElement('coupling', {
      id: 'coup_bg_r', name: 'Right Diff Spline Coupling', shaftId: 'sh_bg_rin', z: 8,
      couplingType: 'rigid', width: 36, engagedWidth1: 18, engagedWidth2: 18,
      hasSecondInterface: true, linkedShaftId: 'sh_bg_axle'
    }),
    createElement('bearing', {
      id: 'brg_bg_rin1', name: 'Right Bogie In Brg-A', shaftId: 'sh_bg_rin', z: 42,
      bearingType: 'cylindrical_roller', arrangement: 'locating', bore: 75, od: 130, width: 24
    }),
    createElement('cylindrical_gear', {
      id: 'g_bg_rin', name: 'Right Bogie Input (29T)', shaftId: 'sh_bg_rin', z: 90,
      teeth: 29, module: 7.5, pressureAngle: 20, helixAngle: 0, hand: 'NONE', toothType: 'spur',
      faceWidth: 57.2, profileShift: 0.5, hubConnection: 'spline', meshId: 'mesh_bg_rf1'
    }),
    createElement('bearing', {
      id: 'brg_bg_rin2', name: 'Right Bogie In Brg-B', shaftId: 'sh_bg_rin', z: 138,
      bearingType: 'cylindrical_roller', arrangement: 'floating', bore: 75, od: 130, width: 24
    })
  );

  meshes.push(
    createMesh({
      id: 'mesh_bg_diff', name: 'Diff Spiral Bevel (9/37)', meshType: 'bevel',
      gear1Id: 'bg_diff_pin', gear2Id: 'bg_diff_ring', shaftAngle: 90, efficiency: 0.975
    })
  );

  // 3. Helper to build one bogie arm (3× 35T idlers -> 49T output -> outboard 15/28/73 ×4 planetary)
  const buildBogieArm = ({ side, arm, inputGearId, pivotWorldX, armDirY, angleDeg, powerSplitPct }) => {
    const tag = `${side}${arm}`; // lf, lr, rf, rr
    const sideLabel = side === 'l' ? 'Left' : 'Right';
    const armLabel = arm === 'f' ? 'Front' : 'Rear';
    const isLeft = side === 'l';
    const baseY = 440;
    const stepY = 295;

    let prevGearId = inputGearId;

    // 3 Free-Spinning Spur Idlers (35T, m=7.5, x=+0.5 -> d_f=251.25 mm, bore=Ø130 mm -> rim s_R=60.6 mm, m_B=3.59 >= 1.2)
    // Mounted on fixed grounded Ø60 mm pins via NU 2312 cylindrical roller bearings (Ø60 × Ø130 × 46 mm) inside the gear bore
    for (let i = 1; i <= 3; i += 1) {
      const shId = `sh_bg_${tag}_i${i}`;
      const gId = `g_bg_${tag}_i${i}`;
      const mId = `mesh_bg_${tag}${i}`;
      const shY = baseY + armDirY * stepY * i;

      shafts.push(createShaft({
        id: shId,
        name: `${sideLabel} ${armLabel} Idler ${i} Fixed Pin`,
        orientation: 'horizontal',
        x: pivotWorldX - 58,
        y: shY,
        length: 116,
        angleDeg,
        segments: [{ id: `${shId}_s1`, length: 116, od: 60, idBore: 0 }]
      }));

      elements.push(
        createElement('ground_mount', {
          id: `gnd_bg_${tag}_i${i}a`, name: `${sideLabel[0]}${armLabel[0]} Pin ${i} Ground-L`, shaftId: shId, z: 12
        }),
        createElement('cylindrical_gear', {
          id: gId, name: `${sideLabel[0]}${armLabel[0]} Idler ${i} (35T)`, shaftId: shId, z: 58,
          teeth: 35, module: 7.5, pressureAngle: 20, helixAngle: 0, hand: 'NONE', toothType: 'spur',
          faceWidth: 57.2, profileShift: 0.5, materialQuality: 'ME', bore: 130, hubConnection: 'free', mountingMode: 'default', meshId: mId
        }),
        createElement('bearing', {
          id: `brg_bg_${tag}_i${i}`, name: `${sideLabel[0]}${armLabel[0]} Idler ${i} CRB (NU2312)`, shaftId: shId, z: 58,
          bearingType: 'cylindrical_roller', arrangement: 'floating', bore: 60, od: 130, width: 46,
          innerRaceType: 'shaft', innerRaceShaftId: shId, outerRaceType: 'gear', mountedGearId: gId
        }),
        createElement('ground_mount', {
          id: `gnd_bg_${tag}_i${i}b`, name: `${sideLabel[0]}${armLabel[0]} Pin ${i} Ground-R`, shaftId: shId, z: 104
        })
      );

      meshes.push(createMesh({
        id: mId,
        name: `${sideLabel[0]}${armLabel[0]} Bogie Mesh ${i}`,
        meshType: 'cylindrical',
        gear1Id: prevGearId,
        gear2Id: gId,
        efficiency: 0.99
      }));
      prevGearId = gId;
    }

    // 49T Bogie Output / Planetary Sun Shaft + Outboard 5.87:1 Wheel-End Planetary (15/28/73 ×4, m=6)
    const outY = baseY + armDirY * (stepY * 3 + 395);
    const sSunId = `sh_bg_${tag}_sun`;
    const sPinId = `sh_bg_${tag}_pin`;
    const sCarId = `sh_bg_${tag}_car`;
    const sRngId = `sh_bg_${tag}_rng`;

    // Left wheel-end extends outboard to -X; Right wheel-end extends outboard to +X
    const sunLen = 250;
    const bogieOutZ = isLeft ? 185 : 65;
    const sunGearZ = isLeft ? 48 : 202;
    const sunX = pivotWorldX - bogieOutZ;
    const stageWorldX = sunX + sunGearZ;

    shafts.push(
      createShaft({
        id: sSunId,
        name: `${sideLabel} ${armLabel} Output / Sun Shaft`,
        role: 'coaxial_sun',
        orientation: 'horizontal',
        x: sunX,
        y: outY,
        length: sunLen,
        angleDeg,
        segments: [
          { id: `${sSunId}_s1`, length: 125, od: 60, idBore: 0 },
          { id: `${sSunId}_s2`, length: 125, od: 60, idBore: 0 }
        ]
      }),
      createShaft({
        id: sPinId,
        name: `${sideLabel} ${armLabel} Planet Pin (×4)`,
        role: 'planet_pin',
        orientation: 'horizontal',
        x: stageWorldX - 40,
        y: outY - 129.0,
        length: 80,
        angleDeg,
        segments: [{ id: `${sPinId}_s1`, length: 80, od: 35, idBore: 0 }]
      }),
      createShaft({
        id: sCarId,
        name: `${sideLabel} ${armLabel} Wheel Hub Carrier`,
        role: 'planetary_carrier',
        orientation: 'horizontal',
        x: isLeft ? stageWorldX - 172 : stageWorldX + 52,
        y: outY,
        length: 120,
        angleDeg,
        segments: [{ id: `${sCarId}_s1`, length: 120, od: 95, idBore: 0 }]
      }),
      createShaft({
        id: sRngId,
        name: `${sideLabel} ${armLabel} Fixed Ring Housing`,
        role: 'coaxial_ring',
        orientation: 'horizontal',
        x: stageWorldX - 56,
        y: outY,
        length: 112,
        angleDeg,
        segments: [{ id: `${sRngId}_s1`, length: 112, od: 480, idBore: 448 }]
      })
    );

    const gOutId = `g_bg_${tag}_out`;
    const gSunId = `g_bg_${tag}_sun`;
    const gPlnId = `g_bg_${tag}_pln`;
    const gRngId = `g_bg_${tag}_rng`;
    const mOutId = `mesh_bg_${tag}4`;

    elements.push(
      createElement('cylindrical_gear', {
        id: gOutId, name: `${sideLabel[0]}${armLabel[0]} Bogie Output (49T)`, shaftId: sSunId, z: bogieOutZ,
        teeth: 49, module: 7.5, pressureAngle: 20, helixAngle: 0, hand: 'NONE', toothType: 'spur',
        faceWidth: 57.2, profileShift: 0, hubConnection: 'spline', meshId: mOutId
      }),
      createElement('bearing', {
        id: `brg_bg_${tag}_s1`, name: `${sideLabel[0]}${armLabel[0]} Sun Brg-A`, shaftId: sSunId, z: isLeft ? 232 : 18,
        bearingType: 'tapered_roller', arrangement: 'locating', contactDir: 1, bore: 60, od: 115, width: 22
      }),
      createElement('bearing', {
        id: `brg_bg_${tag}_s2`, name: `${sideLabel[0]}${armLabel[0]} Sun Brg-B`, shaftId: sSunId, z: 125,
        bearingType: 'tapered_roller', arrangement: 'locating', contactDir: -1, bore: 60, od: 115, width: 22
      }),
      createElement('cylindrical_gear', {
        id: gSunId, name: `${sideLabel[0]}${armLabel[0]} Sun (15T)`, shaftId: sSunId, z: sunGearZ,
        gearRole: 'sun', teeth: 15, module: 6.0, pressureAngle: 20, helixAngle: 0, hand: 'NONE', toothType: 'spur',
        faceWidth: 66, profileShift: 0.5, hubConnection: 'integral'
      }),
      createElement('cylindrical_gear', {
        id: gPlnId, name: `${sideLabel[0]}${armLabel[0]} Planet (28T)`, shaftId: sPinId, z: 40,
        gearRole: 'planet', teeth: 28, module: 6.0, pressureAngle: 20, helixAngle: 0, hand: 'NONE', toothType: 'spur',
        faceWidth: 66, profileShift: 0.5, hubConnection: 'free', bore: 48
      }),
      createElement('bearing', {
        id: `brg_bg_${tag}_pbrg`, name: `${sideLabel[0]}${armLabel[0]} Planet Brg`, shaftId: sPinId, z: 40,
        bearingType: 'needle_roller', arrangement: 'floating', bore: 35, od: 48, width: 50,
        innerRaceType: 'shaft', innerRaceShaftId: sPinId, outerRaceType: 'gear', mountedGearId: gPlnId
      }),
      createElement('cylindrical_gear', {
        id: gRngId, name: `${sideLabel[0]}${armLabel[0]} Ring (73T)`, shaftId: sRngId, z: 56,
        gearRole: 'ring', teeth: 73, module: 6.0, pressureAngle: 20, helixAngle: 0, hand: 'NONE', toothType: 'spur',
        faceWidth: 66, profileShift: 0
      }),
      createElement('ground_mount', {
        id: `gnd_bg_${tag}_rng`, name: `${sideLabel[0]}${armLabel[0]} Ring Fixed`, shaftId: sRngId, z: isLeft ? 102 : 10
      }),
      createElement('bearing', {
        id: `brg_bg_${tag}_hub1`, name: `${sideLabel[0]}${armLabel[0]} Wheel TRB-A`, shaftId: sCarId, z: 36,
        bearingType: 'tapered_roller', arrangement: 'locating', contactDir: 1, bore: 95, od: 170, width: 34
      }),
      createElement('bearing', {
        id: `brg_bg_${tag}_hub2`, name: `${sideLabel[0]}${armLabel[0]} Wheel TRB-B`, shaftId: sCarId, z: 84,
        bearingType: 'tapered_roller', arrangement: 'locating', contactDir: -1, bore: 95, od: 170, width: 34
      }),
      createElement('power_output', {
        id: `out_bg_${tag}`, name: `${sideLabel} ${armLabel} Wheel (${powerSplitPct}%)`, shaftId: sCarId,
        z: isLeft ? 10 : 110, powerSplitPct
      })
    );

    meshes.push(createMesh({
      id: mOutId,
      name: `${sideLabel[0]}${armLabel[0]} Bogie Output Mesh`,
      meshType: 'cylindrical',
      gear1Id: prevGearId,
      gear2Id: gOutId,
      efficiency: 0.99
    }));

    planetaryStages.push(createPlanetaryStage({
      id: `plan_bg_${tag}`,
      name: `${sideLabel} ${armLabel} Wheel-End (15/28/73 ×4)`,
      sunShaftId: sSunId,
      carrierShaftId: sCarId,
      ringShaftId: sRngId,
      planetPinShaftId: sPinId,
      sunElementId: gSunId,
      planetElementId: gPlnId,
      ringElementId: gRngId,
      numPlanets: 4,
      fixedMember: 'ring',
      Kgamma: 1.12,
      efficiency: 0.975,
      carrierAxialOffset: isLeft ? -52 : 52
    }));
  };

  // Left Walking Beam (x = 410) & Right Walking Beam (x = 950)
  // 50/50 Left-Right, 25/75 Front-Rear => 12.5% LF, 37.5% LR, 12.5% RF, 37.5% RR
  // 20° downward V-drop => Front arm 200°, Rear arm 340°
  buildBogieArm({ side: 'l', arm: 'f', inputGearId: 'g_bg_lin', pivotWorldX: 410, armDirY: -1, angleDeg: 200, powerSplitPct: 12.5 });
  buildBogieArm({ side: 'l', arm: 'r', inputGearId: 'g_bg_lin', pivotWorldX: 410, armDirY: 1, angleDeg: 340, powerSplitPct: 37.5 });
  buildBogieArm({ side: 'r', arm: 'f', inputGearId: 'g_bg_rin', pivotWorldX: 950, armDirY: -1, angleDeg: 200, powerSplitPct: 12.5 });
  buildBogieArm({ side: 'r', arm: 'r', inputGearId: 'g_bg_rin', pivotWorldX: 950, armDirY: 1, angleDeg: 340, powerSplitPct: 37.5 });

  // Pre-compute exact ISO 21771 working center distances a_w for all shifted spur bogie meshes
  const elMap = new Map(elements.map((e) => [e.id, e]));
  for (const m of meshes) {
    if (m.meshType !== 'cylindrical') continue;
    const cd = computeWorkingCenterDistance(elMap.get(m.gear1Id), elMap.get(m.gear2Id));
    if (cd.valid && cd.aw > 0) m.workingCenterDistance = Number(cd.aw.toFixed(3));
  }

  return {
    schemaVersion: GBX_SCHEMA_VERSION,
    meta: {
      name: 'Bogie Tandem Axle (4-Wheel)',
      description: '4.11:1 spiral bevel diff -> 1.69:1 spur walking beams (29T/35T×3/49T, 20° V) -> 4× 5.87:1 wheel-end planetaries (15/28/73 ×4). 50/50 L-R, 25/75 F-R split.',
      unitSystem: 'metric'
    },
    shafts,
    elements,
    meshes,
    planetaryStages,
    useLoadSpectrum: true,
    applicationFactor: 1.0,
    loadSpectrum: [
      { frequency: 0.05, torqueFactor: 1.0000, speedFactor: 1.000 }, // 200 hp @  300 rpm (4747.3 N·m)
      { frequency: 0.05, torqueFactor: 0.3333, speedFactor: 3.000 }, // 200 hp @  900 rpm (1582.4 N·m)
      { frequency: 0.40, torqueFactor: 0.1250, speedFactor: 4.000 }, // 100 hp @ 1200 rpm ( 593.4 N·m)
      { frequency: 0.50, torqueFactor: 0.0750, speedFactor: 4.000 }  //  60 hp @ 1200 rpm ( 356.0 N·m)
    ]
  };
}
