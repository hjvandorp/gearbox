/**
 * presets.js — Starter Gearbox Presets (Canonical SI Metric).
 * 1. Two-Stage Helical Reducer (parallel fixed-axis)
 * 2. Right-Angle Bevel-Helical Gearbox (90° bevel + parallel helical)
 * 3. Single-Stage Helical Planetary Gearbox (coaxial sun-planet-ring-carrier)
 */

import { GBX_SCHEMA_VERSION, createShaft, createElement, createMesh, createPlanetaryStage } from './schema.js';

export const PRESET_LIST = [
  { id: 'helical-2stage', name: '2-Stage Helical Reducer', tag: 'Parallel' },
  { id: 'bevel-helical', name: 'Bevel-Helical Right-Angle', tag: '90° Bevel' },
  { id: 'planetary-1stage', name: 'Single-Stage Helical Planetary', tag: 'Planetary' },
  { id: 'pump-drive-3pad', name: '3-Pad Hydraulic Pump Drive', tag: '3D 120° Split' },
  { id: 'hybrid-power-split', name: 'Power-Split Hybrid (e-CVT)', tag: '2-DOF Hybrid' },
  { id: 'hydraulic-ivt', name: 'Hydraulic IVT (Power-Split)', tag: '2-DOF IVT' },
  { id: 'wheel-drive-2stage', name: '2-Stage Common-Ring Wheel Drive', tag: 'Coupled -22:1' }
];

export function buildPreset(presetId) {
  switch (presetId) {
    case 'bevel-helical':
      return buildBevelHelicalPreset();
    case 'planetary-1stage':
      return buildPlanetaryPreset();
    case 'pump-drive-3pad':
      return buildThreePadPumpDrivePreset();
    case 'hybrid-power-split':
      return buildHybridPowerSplitPreset();
    case 'hydraulic-ivt':
      return buildHydraulicIVTPreset();
    case 'wheel-drive-2stage':
      return buildTwoStageWheelDrivePreset();
    case 'helical-2stage':
    default:
      return buildTwoStageHelicalPreset();
  }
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
    createElement('bearing', { id: 'brg_1a', name: 'B1A (Locating)', shaftId: 'sh_in', z: 58, bearingType: 'deep_groove', arrangement: 'locating', bore: 35, od: 80, width: 21 }),
    createElement('cylindrical_gear', { id: 'g_1', name: 'Pinion Z1', shaftId: 'sh_in', z: 145, teeth: 21, module: 3.5, helixAngle: 14, hand: 'RH', toothType: 'helical', faceWidth: 42, meshId: 'mesh_1' }),
    createElement('bearing', { id: 'brg_1b', name: 'B1B (Floating)', shaftId: 'sh_in', z: 225, bearingType: 'cylindrical_roller', arrangement: 'floating', bore: 35, od: 80, width: 21 }),

    createElement('bearing', { id: 'brg_2a', name: 'B2A (TRB-O)', shaftId: 'sh_mid', z: 32, bearingType: 'tapered_roller', arrangement: 'locating', contactDir: 1, bore: 50, od: 110, width: 29 }),
    createElement('cylindrical_gear', { id: 'g_2', name: 'Gear Z2', shaftId: 'sh_mid', z: 85, teeth: 67, module: 3.5, helixAngle: 14, hand: 'LH', toothType: 'helical', faceWidth: 42, meshId: 'mesh_1' }),
    createElement('cylindrical_gear', { id: 'g_3', name: 'Pinion Z3', shaftId: 'sh_mid', z: 195, teeth: 23, module: 4.5, helixAngle: 12, hand: 'LH', toothType: 'helical', faceWidth: 56, meshId: 'mesh_2' }),
    createElement('bearing', { id: 'brg_2b', name: 'B2B (TRB-O)', shaftId: 'sh_mid', z: 268, bearingType: 'tapered_roller', arrangement: 'locating', contactDir: -1, bore: 50, od: 110, width: 29 }),

    createElement('bearing', { id: 'brg_3a', name: 'B3A (TRB-O)', shaftId: 'sh_out', z: 36, bearingType: 'tapered_roller', arrangement: 'locating', contactDir: 1, bore: 75, od: 150, width: 38 }),
    createElement('cylindrical_gear', { id: 'g_4', name: 'Bull Gear Z4', shaftId: 'sh_out', z: 115, teeth: 74, module: 4.5, helixAngle: 12, hand: 'RH', toothType: 'helical', faceWidth: 56, meshId: 'mesh_2' }),
    createElement('bearing', { id: 'brg_3b', name: 'B3B (TRB-O)', shaftId: 'sh_out', z: 195, bearingType: 'tapered_roller', arrangement: 'locating', contactDir: -1, bore: 90, od: 160, width: 38 }),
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
    createElement('bearing', { id: 'bb_1a', name: 'B1A (TRB-O)', shaftId: 'sh_bev_in', z: 68, bearingType: 'tapered_roller', arrangement: 'locating', contactDir: 1, bore: 45, od: 100, width: 27 }),
    createElement('bearing', { id: 'bb_1b', name: 'B1B (TRB-O)', shaftId: 'sh_bev_in', z: 142, bearingType: 'tapered_roller', arrangement: 'locating', contactDir: -1, bore: 55, od: 120, width: 32 }),
    createElement('bevel_gear', { id: 'bg_1', name: 'Bevel Pinion Z1', shaftId: 'sh_bev_in', z: 188, bevelRole: 'pinion', teeth: 19, module: 5.0, spiralAngle: 35, hand: 'LH', toothType: 'spiral', faceWidth: 38, shaftAngle: 90, coneSide: 1, meshId: 'mesh_bev1' }),

    createElement('bearing', { id: 'bb_2a', name: 'B2A (TRB-O)', shaftId: 'sh_bev_mid', z: 32, bearingType: 'tapered_roller', arrangement: 'locating', contactDir: 1, bore: 60, od: 130, width: 34 }),
    createElement('bevel_gear', { id: 'bg_2', name: 'Bevel Wheel Z2', shaftId: 'sh_bev_mid', z: 112, bevelRole: 'wheel', teeth: 53, module: 5.0, spiralAngle: 35, hand: 'RH', toothType: 'spiral', faceWidth: 38, shaftAngle: 90, coneSide: -1, meshId: 'mesh_bev1' }),
    createElement('cylindrical_gear', { id: 'bg_3', name: 'Helical Pinion Z3', shaftId: 'sh_bev_mid', z: 210, teeth: 22, module: 5.0, helixAngle: 12, hand: 'RH', toothType: 'helical', faceWidth: 62, meshId: 'mesh_hel2' }),
    createElement('bearing', { id: 'bb_2b', name: 'B2B (TRB-O)', shaftId: 'sh_bev_mid', z: 278, bearingType: 'tapered_roller', arrangement: 'locating', contactDir: -1, bore: 60, od: 130, width: 34 }),

    createElement('bearing', { id: 'bb_3a', name: 'B3A (SRB)', shaftId: 'sh_bev_out', z: 38, bearingType: 'spherical_roller', arrangement: 'locating', bore: 85, od: 180, width: 46 }),
    createElement('cylindrical_gear', { id: 'bg_4', name: 'Helical Wheel Z4', shaftId: 'sh_bev_out', z: 130, teeth: 69, module: 5.0, helixAngle: 12, hand: 'LH', toothType: 'helical', faceWidth: 62, meshId: 'mesh_hel2' }),
    createElement('bearing', { id: 'bb_3b', name: 'B3B (SRB)', shaftId: 'sh_bev_out', z: 205, bearingType: 'spherical_roller', arrangement: 'floating', bore: 100, od: 180, width: 46 }),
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
    y: 84,
    length: 85,
    segments: [
      { id: 'pr1', length: 85, od: 24, idBore: 0 }
    ]
  });

  const sCarrier = createShaft({
    id: 'sh_carrier',
    name: 'Carrier Output Shaft',
    role: 'coaxial_carrier',
    orientation: 'horizontal',
    x: 310,
    y: 260,
    length: 195,
    segments: [
      { id: 'pc1', length: 95, od: 72, idBore: 0 },
      { id: 'pc2', length: 100, od: 62, idBore: 0 }
    ]
  });

  const elements = [
    createElement('power_input', { id: 'p_in', name: 'Sun Motor Input', shaftId: 'sh_sun', z: 12, powerKW: 60, speedRPM: 1800, direction: 1 }),
    createElement('bearing', { id: 'pb_sun', name: 'Sun Support Bearing', shaftId: 'sh_sun', z: 75, bearingType: 'deep_groove', arrangement: 'locating', bore: 38, od: 85, width: 22 }),
    createElement('cylindrical_gear', { id: 'pg_sun', name: 'Sun Gear Zs', shaftId: 'sh_sun', z: 165, gearRole: 'sun', teeth: 24, module: 3.0, helixAngle: 10, hand: 'RH', toothType: 'helical', faceWidth: 46 }),

    createElement('bearing', { id: 'pb_pin', name: 'Planet Needle/CRB (×3)', shaftId: 'sh_pin', z: 50, bearingType: 'cylindrical_roller', arrangement: 'locating', bore: 32, od: 58, width: 34 }),
    createElement('cylindrical_gear', { id: 'pg_planet', name: 'Planet Gear Zp (×3)', shaftId: 'sh_pin', z: 50, gearRole: 'planet', teeth: 36, module: 3.0, helixAngle: 10, hand: 'LH', toothType: 'helical', faceWidth: 46 }),

    createElement('cylindrical_gear', { id: 'pg_ring', name: 'Internal Ring Zr', shaftId: 'sh_ring', z: 40, gearRole: 'ring', teeth: 96, module: 3.0, helixAngle: 10, hand: 'LH', toothType: 'helical', faceWidth: 46 }),
    createElement('ground_mount', { id: 'p_gnd', name: 'Fixed Ring Ground', shaftId: 'sh_ring', z: 74, mountType: 'fixed_housing' }),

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
    x: 120,
    y: 260,
    angleDeg: 0,
    length: 220,
    segments: [
      { id: 'pi_1', length: 55, od: 50, idBore: 0 },
      { id: 'pi_2', length: 110, od: 60, idBore: 0 },
      { id: 'pi_3', length: 55, od: 50, idBore: 0 }
    ]
  });

  const makePadShaft = (idx, y2d, angleDeg) => createShaft({
    id: `sh_pad_${idx}`,
    name: `Pump Pad ${idx} (${angleDeg}°)`,
    orientation: 'horizontal',
    x: 120,
    y: y2d,
    angleDeg,
    length: 220,
    segments: [
      { id: `p${idx}_1`, length: 55, od: 45, idBore: 0 },
      { id: `p${idx}_2`, length: 110, od: 55, idBore: 0 },
      { id: `p${idx}_3`, length: 55, od: 45, idBore: 0 }
    ]
  });

  const sPad1 = makePadShaft(1, 100, 90);
  const sPad2 = makePadShaft(2, 420, 210);
  const sPad3 = makePadShaft(3, 560, 330);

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
  const sSun = createShaft({
    id: 'sh_hyb_sun',
    name: 'MG1 Sun Shaft',
    role: 'coaxial_sun',
    orientation: 'horizontal',
    x: 80,
    y: 260,
    length: 190,
    segments: [
      { id: 'hs_1', length: 60, od: 35, idBore: 0 },
      { id: 'hs_2', length: 70, od: 40, idBore: 0 },
      { id: 'hs_3', length: 60, od: 35, idBore: 0 }
    ]
  });

  const sPin = createShaft({
    id: 'sh_hyb_pin',
    name: 'Planet Pin (×4)',
    role: 'planet_pin',
    orientation: 'horizontal',
    x: 195,
    y: 165,
    length: 90,
    segments: [{ id: 'hp_1', length: 90, od: 22, idBore: 0 }]
  });

  const sCar = createShaft({
    id: 'sh_hyb_car',
    name: 'ICE Carrier Shaft',
    role: 'coaxial_carrier',
    orientation: 'horizontal',
    x: 310,
    y: 260,
    length: 180,
    segments: [
      { id: 'hc_1', length: 90, od: 45, idBore: 0 },
      { id: 'hc_2', length: 90, od: 45, idBore: 0 }
    ]
  });

  const sRing = createShaft({
    id: 'sh_hyb_ring',
    name: 'Output Ring Axle',
    role: 'coaxial_ring',
    orientation: 'horizontal',
    x: 150,
    y: 70,
    length: 200,
    segments: [{ id: 'hr_1', length: 200, od: 50, idBore: 25 }]
  });

  const elements = [
    createElement('power_input', {
      id: 'in_mg1', name: 'MG1 Variator (Sun)', shaftId: 'sh_hyb_sun', z: 15,
      controlMode: 'speed_variator', speedRPM: 3500, direction: 1, powerKW: 0
    }),
    createElement('bearing', { id: 'brg_hs1', name: 'Sun Brg', shaftId: 'sh_hyb_sun', z: 45, bearingType: 'deep_groove', arrangement: 'locating', bore: 35, od: 72, width: 17 }),
    createElement('cylindrical_gear', { id: 'g_hyb_s', name: 'Sun Gear (z=30)', shaftId: 'sh_hyb_sun', z: 160, gearRole: 'sun', teeth: 30, module: 2.5, helixAngle: 0, hand: 'NONE', toothType: 'spur', faceWidth: 28 }),

    createElement('cylindrical_gear', { id: 'g_hyb_p', name: 'Planet Gear (z=24)', shaftId: 'sh_hyb_pin', z: 45, gearRole: 'planet', teeth: 24, module: 2.5, helixAngle: 0, hand: 'NONE', toothType: 'spur', faceWidth: 28 }),
    createElement('cylindrical_gear', { id: 'g_hyb_r', name: 'Ring Gear (z=78)', shaftId: 'sh_hyb_ring', z: 90, gearRole: 'ring', teeth: 78, module: 2.5, helixAngle: 0, hand: 'NONE', toothType: 'spur', faceWidth: 28 }),

    createElement('bearing', { id: 'brg_hc1', name: 'Carrier Brg', shaftId: 'sh_hyb_car', z: 50, bearingType: 'deep_groove', arrangement: 'locating', bore: 45, od: 85, width: 19 }),
    createElement('power_input', {
      id: 'in_ice', name: 'ICE Engine (Carrier)', shaftId: 'sh_hyb_car', z: 165,
      controlMode: 'power_speed', speedRPM: 2000, direction: 1, powerKW: 55
    }),

    createElement('bearing', { id: 'brg_hr1', name: 'Ring Hub Brg', shaftId: 'sh_hyb_ring', z: 30, bearingType: 'deep_groove', arrangement: 'locating', bore: 50, od: 90, width: 20 }),
    createElement('power_output', {
      id: 'out_hyb', name: 'Vehicle Axle Load', shaftId: 'sh_hyb_ring', z: 185,
      loadMode: 'fixed_torque', loadTorqueNm: 180
    })
  ];

  const planetaryStages = [
    createPlanetaryStage({
      id: 'plan_hyb',
      name: 'Power-Split Planetary (R=2.6)',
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
      efficiency: 0.985
    })
  ];

  return {
    schemaVersion: GBX_SCHEMA_VERSION,
    meta: {
      name: 'Power-Split Hybrid (e-CVT)',
      description: '2-DOF planetary (30/24/78, R=2.6): ICE on Carrier (2000 rpm), MG1 Variator on Sun (vary RPM from +3500 Generating to -1000 Motoring), Axle Load on Ring (180 N·m)',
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
    x: 310,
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
    y: 70,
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
  const sSun1 = createShaft({
    id: 'sh_wd_s1',
    name: 'Stage 1 Sun (Input)',
    role: 'coaxial_sun',
    orientation: 'horizontal',
    x: 60,
    y: 280,
    length: 140,
    segments: [{ id: 'ws1_1', length: 140, od: 35, idBore: 0 }]
  });

  const sPin1 = createShaft({
    id: 'sh_wd_p1',
    name: 'Stage 1 Planet Pin (×3)',
    role: 'planet_pin',
    orientation: 'horizontal',
    x: 135,
    y: 185,
    length: 70,
    segments: [{ id: 'wp1_1', length: 70, od: 20, idBore: 0 }]
  });

  const sCar1 = createShaft({
    id: 'sh_wd_c1',
    name: 'Stage 1 Carrier',
    role: 'coaxial_carrier',
    orientation: 'horizontal',
    x: 220,
    y: 280,
    length: 110,
    segments: [{ id: 'wc1_1', length: 110, od: 45, idBore: 0 }]
  });

  const sSun2 = createShaft({
    id: 'sh_wd_s2',
    name: 'Stage 2 Sun',
    role: 'coaxial_sun',
    orientation: 'horizontal',
    x: 355,
    y: 280,
    length: 120,
    segments: [{ id: 'ws2_1', length: 120, od: 45, idBore: 0 }]
  });

  const sPin2 = createShaft({
    id: 'sh_wd_p2',
    name: 'Stage 2 Planet Pin (×4)',
    role: 'planet_pin',
    orientation: 'horizontal',
    x: 410,
    y: 185,
    length: 70,
    segments: [{ id: 'wp2_1', length: 70, od: 24, idBore: 0 }]
  });

  const sCar2 = createShaft({
    id: 'sh_wd_c2',
    name: 'Stage 2 Carrier (Fixed Spindle)',
    role: 'coaxial_carrier',
    orientation: 'horizontal',
    x: 500,
    y: 280,
    length: 120,
    segments: [{ id: 'wc2_1', length: 120, od: 70, idBore: 0 }]
  });

  const sRing = createShaft({
    id: 'sh_wd_ring',
    name: 'Common Output Ring Hub',
    role: 'coaxial_ring',
    orientation: 'horizontal',
    x: 110,
    y: 80,
    length: 440,
    segments: [{ id: 'wr_1', length: 440, od: 80, idBore: 40 }]
  });

  const elements = [
    createElement('power_input', {
      id: 'in_wd', name: 'Hydraulic Track Motor', shaftId: 'sh_wd_s1', z: 15,
      controlMode: 'power_speed', powerKW: 40, speedRPM: 1500, direction: 1
    }),
    createElement('bearing', { id: 'brg_ws1', name: 'Input Brg', shaftId: 'sh_wd_s1', z: 50, bearingType: 'deep_groove', arrangement: 'locating', bore: 35, od: 72, width: 17 }),
    createElement('cylindrical_gear', { id: 'g_wd_s1', name: 'Sun 1 (z=18)', shaftId: 'sh_wd_s1', z: 110, gearRole: 'sun', teeth: 18, module: 3.0, helixAngle: 0, hand: 'NONE', toothType: 'spur', faceWidth: 32 }),
    createElement('cylindrical_gear', { id: 'g_wd_p1', name: 'Planet 1 (z=27)', shaftId: 'sh_wd_p1', z: 35, gearRole: 'planet', teeth: 27, module: 3.0, helixAngle: 0, hand: 'NONE', toothType: 'spur', faceWidth: 32 }),
    createElement('cylindrical_gear', { id: 'g_wd_r1', name: 'Ring 1 (z=72)', shaftId: 'sh_wd_ring', z: 90, gearRole: 'ring', teeth: 72, module: 3.0, helixAngle: 0, hand: 'NONE', toothType: 'spur', faceWidth: 32 }),

    createElement('coupling', {
      id: 'coup_wd_12', name: 'C1→S2 Spline', shaftId: 'sh_wd_c1', z: 95,
      couplingType: 'rigid', width: 30, engagedWidth1: 14, engagedWidth2: 14, hasSecondInterface: true,
      linkedShaftId: 'sh_wd_s2'
    }),

    createElement('cylindrical_gear', { id: 'g_wd_s2', name: 'Sun 2 (z=20)', shaftId: 'sh_wd_s2', z: 85, gearRole: 'sun', teeth: 20, module: 3.0, helixAngle: 0, hand: 'NONE', toothType: 'spur', faceWidth: 38 }),
    createElement('cylindrical_gear', { id: 'g_wd_p2', name: 'Planet 2 (z=26)', shaftId: 'sh_wd_p2', z: 35, gearRole: 'planet', teeth: 26, module: 3.0, helixAngle: 0, hand: 'NONE', toothType: 'spur', faceWidth: 38 }),
    createElement('cylindrical_gear', { id: 'g_wd_r2', name: 'Ring 2 (z=72)', shaftId: 'sh_wd_ring', z: 330, gearRole: 'ring', teeth: 72, module: 3.0, helixAngle: 0, hand: 'NONE', toothType: 'spur', faceWidth: 38 }),

    createElement('ground_mount', { id: 'gnd_wd_c2', name: 'Fixed Axle Spindle', shaftId: 'sh_wd_c2', z: 105 }),

    createElement('bearing', { id: 'brg_wr1', name: 'Hub Main Brg A', shaftId: 'sh_wd_ring', z: 30, bearingType: 'tapered_roller', arrangement: 'locating', contactDir: 1, bore: 80, od: 140, width: 33 }),
    createElement('bearing', { id: 'brg_wr2', name: 'Hub Main Brg B', shaftId: 'sh_wd_ring', z: 210, bearingType: 'tapered_roller', arrangement: 'locating', contactDir: -1, bore: 80, od: 140, width: 33 }),
    createElement('power_output', {
      id: 'out_wd_hub', name: 'Wheel / Track Hub Output', shaftId: 'sh_wd_ring', z: 420,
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
      efficiency: 0.98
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
      efficiency: 0.98
    })
  ];

  return {
    schemaVersion: GBX_SCHEMA_VERSION,
    meta: {
      name: '2-Stage Common-Ring Wheel Drive',
      description: '40 kW, 1500 rpm input into Sun 1; Carrier 1 drives Sun 2; Carrier 2 grounded; Rings 1 & 2 tied together as rotating Output Hub (-22.0 : 1 overall ratio)',
      unitSystem: 'metric'
    },
    shafts: [sSun1, sPin1, sCar1, sSun2, sPin2, sCar2, sRing],
    elements,
    meshes: [],
    planetaryStages,
    useLoadSpectrum: false,
    applicationFactor: 1.0,
    loadSpectrum: []
  };
}
