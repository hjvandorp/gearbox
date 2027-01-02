import test from 'node:test';
import assert from 'node:assert/strict';
import { buildPreset } from '../src/model/presets.js';
import { validateProject, createElement, createShaft, createMesh, computeWorkingCenterDistance } from '../src/model/schema.js';
import { solveKinematics } from '../src/solver/kinematics.js';

function assertClose(actual, expected, tol = 1e-3, msg = '') {
  assert.ok(
    Math.abs(actual - expected) <= tol,
    `${msg} expected ${expected} ± ${tol}, got ${actual}`
  );
}

test('2-Stage Helical Reducer: ratio, RPM, efficiency, and 3D mesh forces', () => {
  const proj = buildPreset('helical-2stage');
  const res = solveKinematics(proj);

  assert.equal(res.warnings.length, 0);
  const expectedRatio = (67 / 21) * (74 / 23); // 10.2646...
  assertClose(res.summary.overallRatio, expectedRatio, 1e-3, 'Overall ratio');
  assertClose(res.summary.overallEfficiency, 0.985 * 0.985, 1e-5, 'Efficiency');

  const outShaft = res.shaftsById.get('sh_out');
  assertClose(outShaft.speedRPM, 1500 / expectedRatio, 0.05, 'Output RPM');

  assert.equal(res.meshes.length, 2);
  assert.ok(res.meshes[0].Ft > 5000 && res.meshes[0].Fa > 1000, 'Stage 1 helical forces positive');
  assert.ok(res.meshes[1].Ft > res.meshes[0].Ft, 'Stage 2 Ft higher than Stage 1');
});

test('Right-Angle Bevel-Helical Gearbox: cone angle, ratio, and forces', () => {
  const proj = buildPreset('bevel-helical');
  const res = solveKinematics(proj);

  assert.equal(res.warnings.length, 0);
  const expectedRatio = (53 / 19) * (69 / 22);
  assertClose(Math.abs(res.summary.overallRatio), expectedRatio, 1e-3, 'Bevel-Helical overall ratio');

  const bevelMesh = res.meshes.find((m) => m.meshType === 'bevel');
  assert.ok(bevelMesh, 'Bevel mesh solved');
  const expectedDelta1 = (Math.atan(19 / 53) * 180) / Math.PI;
  assertClose(bevelMesh.coneAngle1Deg, expectedDelta1, 0.05, 'Pinion pitch cone angle');
  assert.ok(bevelMesh.Ft > 5000, 'Bevel tangential force positive');
});

test('Single-Stage Helical Planetary Gearbox: Willis equation, planet rel. spin & pin force', () => {
  const proj = buildPreset('planetary-1stage');
  const val = validateProject(proj);
  assert.equal(val.valid, true, 'Planetary preset passes assembly validation');

  const res = solveKinematics(proj);
  assert.equal(res.warnings.length, 0);
  assert.equal(res.planetary.length, 1);

  const p = res.planetary[0];
  // Fixed ring: i = 1 + zr/zs = 1 + 96/24 = 5.0
  assertClose(p.ratio, 5.0, 1e-6, 'Planetary ratio');
  assertClose(p.nSun, 1800, 1e-4, 'Sun speed');
  assertClose(p.nCarrier, 360, 1e-4, 'Carrier speed');
  assertClose(p.nRing, 0, 1e-6, 'Ring speed');
  // Planet relative spin speed = -(1800 - 360) * (24 / 36) = -960 rpm
  assertClose(p.nPlanetRelCarrier, -960, 1e-4, 'Planet relative spin speed');
  assertClose(p.Fpin, 2 * p.Ft, 1e-4, 'Planet pin force = 2 * Ft');

  // Switch to star drive (fixed carrier): ratio = -zr/zs = -4.0
  proj.planetaryStages[0].fixedMember = 'carrier';
  const starRes = solveKinematics(proj);
  assertClose(starRes.planetary[0].ratio, -4.0, 1e-6, 'Star drive ratio');
  assertClose(starRes.planetary[0].nRing, -450, 1e-4, 'Star drive ring speed');
});

test('Planetary assembly validation catches non-integer planet spacing', () => {
  const proj = buildPreset('planetary-1stage');
  proj.planetaryStages[0].numPlanets = 7; // (24 + 96) / 7 is not integer
  const val = validateProject(proj);
  assert.equal(val.valid, false);
  assert.ok(val.warnings.some((w) => w.includes('not an integer')));
});

test('Multiple compatible motors on same shaft sum power, torque, and mesh forces', () => {
  const proj = buildPreset('helical-2stage');
  const baseRes = solveKinematics(proj);

  // Add a second 45 kW, 1500 rpm CW motor on the same input shaft
  proj.elements.push(createElement('power_input', {
    name: 'Motor 2',
    shaftId: 'sh_in',
    z: 245,
    powerKW: 45,
    speedRPM: 1500,
    direction: 1
  }));

  const res = solveKinematics(proj);
  assert.equal(res.warnings.length, 0, 'No warnings for compatible dual motors');
  assertClose(res.summary.totalInputPowerKW, 90, 1e-4, 'Summed input power');
  assertClose(res.shaftsById.get('sh_in').torqueNm, baseRes.shaftsById.get('sh_in').torqueNm * 2, 1e-2, 'Doubled input torque');
  assertClose(res.shaftsById.get('sh_out').powerKW, baseRes.shaftsById.get('sh_out').powerKW * 2, 1e-3, 'Doubled output power');
  assertClose(res.meshes[0].Ft, baseRes.meshes[0].Ft * 2, 1e-2, 'Doubled Stage 1 Ft');
});

test('Incompatible motors on same shaft (opposite direction or mismatched speed) emit warnings', () => {
  const proj1 = buildPreset('helical-2stage');
  proj1.elements.push(createElement('power_input', {
    name: 'Counter Motor',
    shaftId: 'sh_in',
    z: 245,
    powerKW: 30,
    speedRPM: 1500,
    direction: -1
  }));
  const res1 = solveKinematics(proj1);
  assert.ok(res1.warnings.some((w) => w.includes('direction conflict')), 'Flags CW vs CCW conflict');

  const proj2 = buildPreset('helical-2stage');
  proj2.elements.push(createElement('power_input', {
    name: 'Fast Motor',
    shaftId: 'sh_in',
    z: 245,
    powerKW: 30,
    speedRPM: 1800,
    direction: 1
  }));
  const res2 = solveKinematics(proj2);
  assert.ok(res2.warnings.some((w) => w.includes('speed conflict')), 'Flags RPM mismatch');
});

test('Dual separate input shafts merging onto one output gear sum power and check speed compatibility', () => {
  const proj = buildPreset('helical-2stage');
  // Add a second input shaft driving intermediate shaft sh_mid with identical ratio
  const sIn2 = createShaft({ id: 'sh_in2', name: 'Input Shaft 2', x: 100, y: 40, length: 200 });
  const m2 = createElement('power_input', { id: 'el_in2', name: 'Motor B', shaftId: 'sh_in2', z: 15, powerKW: 45, speedRPM: 1500, direction: 1 });
  const g1b = createElement('cylindrical_gear', { id: 'g_1b', name: 'Pinion Z1B', shaftId: 'sh_in2', z: 145, teeth: 21, module: 3.5, helixAngle: 14, hand: 'RH', meshId: 'mesh_1b' });
  const mesh1b = createMesh({ id: 'mesh_1b', name: 'Stage 1B', meshType: 'cylindrical', gear1Id: 'g_1b', gear2Id: 'g_2', efficiency: 0.985 });
  proj.shafts.push(sIn2);
  proj.elements.push(m2, g1b);
  proj.meshes.push(mesh1b);

  const res = solveKinematics(proj);
  assert.equal(res.warnings.length, 0, 'Compatible merging inputs have zero warnings');
  assertClose(res.summary.totalInputPowerKW, 90, 1e-4, 'Total input power = 90 kW');
  assertClose(res.shaftsById.get('sh_mid').powerKW, 90 * 0.985, 1e-2, 'Merged intermediate shaft power');

  // Now mismatch Motor B speed -> should warn
  m2.speedRPM = 1200;
  const badRes = solveKinematics(proj);
  assert.ok(badRes.warnings.some((w) => w.includes('Speed conflict')), 'Flags cross-mesh speed conflict');
});

test('Multiple outputs with % power splits route power accurately across serial PTO & parallel branches', () => {
  // Serial PTO case: 30% taken off Intermediate Shaft (S2), 70% sent through Stage 2 to Output Shaft (S3)
  const proj = buildPreset('helical-2stage');
  const mainOut = proj.elements.find((e) => e.type === 'power_output');
  mainOut.powerSplitPct = 70;
  mainOut.loadShare = 0.7;

  proj.elements.push(createElement('power_output', {
    id: 'el_pto',
    name: 'PTO Load',
    shaftId: 'sh_mid',
    z: 140,
    powerSplitPct: 30,
    loadShare: 0.3
  }));

  const res = solveKinematics(proj);
  assert.equal(res.warnings.length, 0, 'No warnings when splits sum to 100%');
  assert.equal(res.outputs.length, 2);

  // Stage 1 carries full 45 kW; S2 gets 45 * 0.985 = 44.325 kW
  assertClose(res.meshes[0].powerKW, 45, 1e-4, 'Stage 1 carries 100% of input power');
  // Stage 2 carries ONLY 70% of S2 power = 44.325 * 0.7 = 31.0275 kW
  assertClose(res.meshes[1].powerKW, 45 * 0.985 * 0.7, 1e-3, 'Stage 2 carries only 70% branch');

  const ptoRes = res.outputs.find((o) => o.elementId === 'el_pto');
  const mainRes = res.outputs.find((o) => o.elementId === mainOut.id);
  assertClose(ptoRes.powerKW, 45 * 0.985 * 0.3, 1e-3, 'PTO consumes 30%');
  assertClose(mainRes.powerKW, 45 * 0.985 * 0.7 * 0.985, 1e-3, 'Main output consumes 70% after Stage 2');

  // If splits do not sum to 100%, solver warns and normalizes proportionally
  mainOut.powerSplitPct = 50; // 50 + 30 = 80%
  const warnRes = solveKinematics(proj);
  assert.ok(warnRes.warnings.some((w) => w.includes('sum to 80.0%')), 'Warns when splits != 100%');
});

test('Validation warns when any motor, load, or element is positioned past the end of its shaft', () => {
  const proj = buildPreset('helical-2stage');
  const out = proj.elements.find((e) => e.type === 'power_output');
  out.z = 500; // sh_out total length is 280 mm
  const val = validateProject(proj);
  assert.equal(val.valid, false);
  assert.ok(val.warnings.some((w) => w.includes('outside') && w.includes('Output Shaft')));
});

test('2-Speed Clutched Gearbox: clutch switches between free-on-shaft gears cleanly without speed conflict', () => {
  const s1 = createShaft({ id: 's1', name: 'Input Shaft', x: 100, y: 100, length: 240 });
  const s2 = createShaft({ id: 's2', name: 'Output Shaft', x: 100, y: 260, length: 240 });
  const motor = createElement('power_input', { id: 'm1', shaftId: 's1', z: 10, powerKW: 30, speedRPM: 1500, direction: 1 });
  const g1 = createElement('cylindrical_gear', { id: 'g1', name: '1st Pinion', shaftId: 's1', z: 70, teeth: 20, module: 3, hubConnection: 'free', meshId: 'm_1st' });
  const g3 = createElement('cylindrical_gear', { id: 'g3', name: '2nd Pinion', shaftId: 's1', z: 170, teeth: 30, module: 3, hubConnection: 'free', meshId: 'm_2nd' });
  const clutch = createElement('coupling', { id: 'cl1', name: 'Shift Clutch', shaftId: 's1', z: 120, couplingType: 'clutch', engagedGearId: 'g1' });

  const g2 = createElement('cylindrical_gear', { id: 'g2', name: '1st Gear', shaftId: 's2', z: 70, teeth: 60, module: 3, hubConnection: 'fixed', meshId: 'm_1st' });
  const g4 = createElement('cylindrical_gear', { id: 'g4', name: '2nd Gear', shaftId: 's2', z: 170, teeth: 45, module: 3, hubConnection: 'fixed', meshId: 'm_2nd' });
  const out = createElement('power_output', { id: 'o1', shaftId: 's2', z: 230, powerSplitPct: 100 });

  const proj = {
    shafts: [s1, s2],
    elements: [motor, g1, g3, clutch, g2, g4, out],
    meshes: [
      createMesh({ id: 'm_1st', name: '1st Gear', meshType: 'cylindrical', gear1Id: 'g1', gear2Id: 'g2', efficiency: 0.985 }),
      createMesh({ id: 'm_2nd', name: '2nd Gear', meshType: 'cylindrical', gear1Id: 'g3', gear2Id: 'g4', efficiency: 0.985 })
    ],
    planetaryStages: []
  };

  // 1st gear engaged (i = 60/20 = 3.0 -> -500 rpm)
  const r1 = solveKinematics(proj);
  assert.equal(r1.warnings.length, 0, `No conflict warnings in 1st gear, got: ${r1.warnings.join('; ')}`);
  assertClose(r1.shaftsById.get('s2').speedRPM, -500, 1e-4, '1st gear output speed = -500 rpm');
  assertClose(r1.meshes.find((m) => m.meshId === 'm_1st').powerKW, 30, 1e-4, '1st gear mesh carries 100% power');
  assertClose(r1.meshes.find((m) => m.meshId === 'm_2nd').powerKW, 0, 1e-4, '2nd gear mesh freewheels at 0 kW');

  // Shift to 2nd gear (i = 45/30 = 1.5 -> -1000 rpm)
  clutch.engagedGearId = 'g3';
  const r2 = solveKinematics(proj);
  assert.equal(r2.warnings.length, 0, `No conflict warnings in 2nd gear, got: ${r2.warnings.join('; ')}`);
  assertClose(r2.shaftsById.get('s2').speedRPM, -1000, 1e-4, '2nd gear output speed = -1000 rpm');
  assertClose(r2.meshes.find((m) => m.meshId === 'm_2nd').powerKW, 30, 1e-4, '2nd gear mesh carries 100% power');
  assertClose(r2.meshes.find((m) => m.meshId === 'm_1st').powerKW, 0, 1e-4, '1st gear mesh freewheels at 0 kW');

  // Shift to Neutral
  clutch.engagedGearId = null;
  const rN = solveKinematics(proj);
  assert.equal(rN.shaftsById.get('s2').solved, false, 'Output shaft disconnected in Neutral');
});

test('Free-spinning Idler Gear (no clutch) reverses rotation and transmits power with zero shaft torque on idler pin', () => {
  const s1 = createShaft({ id: 's1', name: 'Input', x: 100, y: 100, length: 200 });
  const sIdl = createShaft({ id: 'sIdl', name: 'Idler Pin', x: 100, y: 220, length: 200 });
  const s3 = createShaft({ id: 's3', name: 'Output', x: 100, y: 340, length: 200 });

  const motor = createElement('power_input', { id: 'm1', shaftId: 's1', z: 10, powerKW: 20, speedRPM: 1200, direction: 1 });
  const g1 = createElement('cylindrical_gear', { id: 'g1', name: 'Driver', shaftId: 's1', z: 100, teeth: 20, module: 3, hubConnection: 'fixed' });
  const gIdl = createElement('cylindrical_gear', { id: 'gIdl', name: 'Idler', shaftId: 'sIdl', z: 100, teeth: 30, module: 3, hubConnection: 'free' });
  const g3 = createElement('cylindrical_gear', { id: 'g3', name: 'Output Gear', shaftId: 's3', z: 100, teeth: 40, module: 3, hubConnection: 'fixed' });
  const out = createElement('power_output', { id: 'o1', shaftId: 's3', z: 190, powerSplitPct: 100 });

  const proj = {
    shafts: [s1, sIdl, s3],
    elements: [motor, g1, gIdl, g3, out],
    meshes: [
      createMesh({ id: 'm1', name: 'In-Idler', meshType: 'cylindrical', gear1Id: 'g1', gear2Id: 'gIdl', efficiency: 0.985 }),
      createMesh({ id: 'm2', name: 'Idler-Out', meshType: 'cylindrical', gear1Id: 'gIdl', gear2Id: 'g3', efficiency: 0.985 })
    ],
    planetaryStages: []
  };

  const res = solveKinematics(proj);
  // Two sign flips -> output rotates in SAME direction as input (+600 rpm)!
  assertClose(res.shaftsById.get('s3').speedRPM, 600, 1e-4, 'Output rotates +600 rpm (same dir as input via idler)');
  assertClose(res.outputs[0].powerKW, 20 * 0.985 * 0.985, 1e-3, 'Power passes through both idler meshes');
  assert.equal(res.shaftsById.get('sIdl').torqueNm, 0, 'Idler pin shaft carries 0 N·m torsion');
});

test('ISO 21771 computeWorkingCenterDistance matches exact involute geometry for zero and non-zero profile shifts', () => {
  const g1 = createElement('cylindrical_gear', { teeth: 20, module: 4.0, pressureAngle: 20, helixAngle: 0, profileShift: 0 });
  const g2 = createElement('cylindrical_gear', { teeth: 40, module: 4.0, pressureAngle: 20, helixAngle: 0, profileShift: 0 });

  const cd0 = computeWorkingCenterDistance(g1, g2);
  assert.equal(cd0.valid, true);
  assertClose(cd0.aStd, 120.0, 1e-6, 'Standard reference center distance = 120 mm');
  assertClose(cd0.aw, 120.0, 1e-6, 'Zero shift working center distance = 120 mm');
  assertClose(cd0.alphaWTDeg, 20.0, 1e-6, 'Zero shift working PA = 20°');

  g1.profileShift = 0.3;
  g2.profileShift = 0.2;
  const cdPos = computeWorkingCenterDistance(g1, g2);
  assert.equal(cdPos.valid, true);
  const aWT = (cdPos.alphaWTDeg * Math.PI) / 180;
  const aT = (20 * Math.PI) / 180;
  const invCheck = (Math.tan(aWT) - aWT) - ((Math.tan(aT) - aT) + 2 * Math.tan(aT) * (0.5 / 60));
  assertClose(invCheck, 0, 1e-10, 'Exact ISO 21771 involute equation satisfied');
  assertClose(cdPos.aw, 120 * Math.cos(aT) / Math.cos(aWT), 1e-6, 'Working center distance matches a * cos(alpha_t)/cos(alpha_wt)');
  assert.ok(cdPos.aw > 121.8 && cdPos.aw < 122.0, `Expected aw ~121.9 mm, got ${cdPos.aw}`);
});

test('Two-sided clutch connects/disconnects free motors and loads and checks engaged-width bounding box overlap', () => {
  const s1 = createShaft({ id: 's1', name: 'Main Shaft', x: 100, y: 100, length: 240 });
  // Motor A (free, z=30, w=20 -> [20, 40])
  const motor = createElement('power_input', {
    id: 'm1', name: 'Clutchable Motor', shaftId: 's1', z: 30, width: 20,
    powerKW: 50, speedRPM: 1500, direction: 1, hubConnection: 'free'
  });
  // Motor clutch: z=60, width=30, axialTravel=30 -> bounding box [30, 90], overlaps motor [20,40] by 10 mm == engagedWidth1=10!
  const cMotor = createElement('coupling', {
    id: 'cm1', name: 'Input Clutch', shaftId: 's1', z: 60,
    couplingType: 'clutch', width: 30, axialTravel: 30, engagedWidth1: 10,
    clutchState: 'neutral', engagedElement1Id: 'm1'
  });
  // Two clutchable loads on either side of Output Clutch:
  // Load 1 at z=120, w=20 -> [110, 130]
  // Output Clutch at z=150, width=30, axialTravel=30 -> bounding box [120, 180]
  //   overlaps Load 1 [110, 130] by 10 mm (== engagedWidth1=10)
  //   overlaps Load 2 [170, 190] by 10 mm (== engagedWidth2=10)
  const load1 = createElement('power_output', {
    id: 'o1', name: 'Load A', shaftId: 's1', z: 120, width: 20, powerSplitPct: 100, hubConnection: 'free'
  });
  const load2 = createElement('power_output', {
    id: 'o2', name: 'Load B', shaftId: 's1', z: 180, width: 20, powerSplitPct: 100, hubConnection: 'free'
  });
  const cLoad = createElement('coupling', {
    id: 'cl1', name: 'Load Selector Clutch', shaftId: 's1', z: 150,
    couplingType: 'clutch', width: 30, axialTravel: 30, engagedWidth1: 10, engagedWidth2: 10,
    hasSecondInterface: true, clutchState: 'element1', engagedElement1Id: 'o1', engagedElement2Id: 'o2'
  });

  const proj = {
    shafts: [s1],
    elements: [motor, cMotor, load1, load2, cLoad],
    meshes: [],
    planetaryStages: [],
    useLoadSpectrum: false,
    applicationFactor: 1.0
  };

  // Exact overlap -> 0 validation warnings!
  const valOk = validateProject(proj);
  assert.equal(valOk.valid, true, `Expected valid project with exact engaged-width overlaps, got: ${valOk.warnings.join('; ')}`);

  // Motor clutch in Neutral -> shaft unsolved, motor disconnected warning
  const kNeutral = solveKinematics(proj);
  assert.equal(kNeutral.shaftsById.get('s1').solved, false, 'Shaft is idle when motor clutch is in Neutral');
  assert.equal(kNeutral.outputs.length, 0, 'No outputs consume power when motor is disconnected');

  // Engage motor clutch (element1) + Load Selector on element1 (Load A)
  cMotor.clutchState = 'element1';
  const kLoadA = solveKinematics(proj);
  assert.equal(kLoadA.shaftsById.get('s1').solved, true);
  assert.equal(kLoadA.outputs.length, 1);
  assert.equal(kLoadA.outputs[0].elementId, 'o1');
  assertClose(kLoadA.outputs[0].powerKW, 50, 1e-4, 'Load A receives 50 kW when engaged');

  // Switch Load Selector to element2 (Load B)
  cLoad.clutchState = 'element2';
  const kLoadB = solveKinematics(proj);
  assert.equal(kLoadB.outputs.length, 1);
  assert.equal(kLoadB.outputs[0].elementId, 'o2');
  assertClose(kLoadB.outputs[0].powerKW, 50, 1e-4, 'Load B receives 50 kW when engaged');

  // Shift clutch away so bounding box overlap no longer equals engagedWidth -> validation warns!
  cLoad.z = 145;
  const valWarn = validateProject(proj);
  assert.equal(valWarn.valid, false, 'Mismatched clutch bounding-box overlap triggers warning');
  assert.ok(valWarn.warnings.some((w) => w.includes('bounding box overlap')), 'Warning mentions bounding box overlap');
});

test('Bogie walking-beam 9-gear train (1 input -> 3 idlers/side -> 2 outputs) detects idler Y_M=0.7, 2x input cycles, and helical hand consistency', () => {
  // Central Input -> Front (I_F1 -> I_F2 -> I_F3 -> Out_F) & Rear (I_R1 -> I_R2 -> I_R3 -> Out_R)
  const mkShaft = (id, name, y, ang) => createShaft({ id, name, x: 100, y, length: 120, angleDeg: ang });
  const shafts = [
    mkShaft('sIn', 'Center Input', 300, 0),
    mkShaft('sF1', 'Front Idler 1', 240, 200),
    mkShaft('sF2', 'Front Idler 2', 180, 200),
    mkShaft('sF3', 'Front Idler 3', 120, 200),
    mkShaft('sOutF', 'Front Output', 60, 200),
    mkShaft('sR1', 'Rear Idler 1', 360, 340),
    mkShaft('sR2', 'Rear Idler 2', 420, 340),
    mkShaft('sR3', 'Rear Idler 3', 480, 340),
    mkShaft('sOutR', 'Rear Output', 540, 340)
  ];

  const mkGear = (id, name, shaftId, teeth, hand, hubConnection = 'key') => createElement('cylindrical_gear', {
    id, name, shaftId, z: 60, teeth, module: 6, pressureAngle: 20, helixAngle: 10,
    toothType: 'helical', hand, faceWidth: 50, hubConnection, mountingMode: 'default'
  });

  // Alternating hands: Center RH -> I1 LH -> I2 RH -> I3 LH -> Out RH
  const gears = [
    mkGear('gIn', 'Center Pinion', 'sIn', 24, 'RH', 'spline'),
    mkGear('gF1', 'Front Idler 1', 'sF1', 30, 'LH', 'free'),
    mkGear('gF2', 'Front Idler 2', 'sF2', 30, 'RH', 'free'),
    mkGear('gF3', 'Front Idler 3', 'sF3', 30, 'LH', 'free'),
    mkGear('gOutF', 'Front Output Gear', 'sOutF', 36, 'RH', 'spline'),
    mkGear('gR1', 'Rear Idler 1', 'sR1', 30, 'LH', 'free'),
    mkGear('gR2', 'Rear Idler 2', 'sR2', 30, 'RH', 'free'),
    mkGear('gR3', 'Rear Idler 3', 'sR3', 30, 'LH', 'free'),
    mkGear('gOutR', 'Rear Output Gear', 'sOutR', 36, 'RH', 'spline')
  ];

  const motor = createElement('power_input', { id: 'in1', name: 'Bogie Input', shaftId: 'sIn', z: 15, powerKW: 120, speedRPM: 900, direction: 1 });
  const outF = createElement('power_output', { id: 'oF', name: 'Front Wheel', shaftId: 'sOutF', z: 105, powerSplitPct: 50 });
  const outR = createElement('power_output', { id: 'oR', name: 'Rear Wheel', shaftId: 'sOutR', z: 105, powerSplitPct: 50 });

  const meshes = [
    createMesh({ id: 'mF1', name: 'In / F1', gear1Id: 'gIn', gear2Id: 'gF1', efficiency: 0.99 }),
    createMesh({ id: 'mF2', name: 'F1 / F2', gear1Id: 'gF1', gear2Id: 'gF2', efficiency: 0.99 }),
    createMesh({ id: 'mF3', name: 'F2 / F3', gear1Id: 'gF2', gear2Id: 'gF3', efficiency: 0.99 }),
    createMesh({ id: 'mF4', name: 'F3 / OutF', gear1Id: 'gF3', gear2Id: 'gOutF', efficiency: 0.99 }),
    createMesh({ id: 'mR1', name: 'In / R1', gear1Id: 'gIn', gear2Id: 'gR1', efficiency: 0.99 }),
    createMesh({ id: 'mR2', name: 'R1 / R2', gear1Id: 'gR1', gear2Id: 'gR2', efficiency: 0.99 }),
    createMesh({ id: 'mR3', name: 'R2 / R3', gear1Id: 'gR2', gear2Id: 'gR3', efficiency: 0.99 }),
    createMesh({ id: 'mR4', name: 'R3 / OutR', gear1Id: 'gR3', gear2Id: 'gOutR', efficiency: 0.99 })
  ];

  const proj = {
    shafts,
    elements: [...gears, motor, outF, outR],
    meshes,
    planetaryStages: [],
    useLoadSpectrum: false,
    applicationFactor: 1.0
  };

  // Valid alternating hands & matched modules -> 0 warnings
  const valOk = validateProject(proj);
  assert.equal(valOk.valid, true, `Expected valid bogie train, got: ${valOk.warnings.join('; ')}`);

  const kin = solveKinematics(proj);
  assert.equal(kin.meshes.length, 8, 'All 8 meshes solved');
  // 4 meshes per side (even number of sign flips) => outputs rotate in SAME direction as input: 900 * (24/36) = +600 rpm
  assertClose(kin.shaftsById.get('sOutF').speedRPM, 600, 1e-4, 'Front output = +600 rpm');
  assertClose(kin.shaftsById.get('sOutR').speedRPM, 600, 1e-4, 'Rear output = +600 rpm');
  assertClose(kin.outputs[0].powerKW, 60 * Math.pow(0.99, 4), 1e-3, '50% power through 4 meshes on front arm');
  assertClose(kin.outputs[1].powerKW, 60 * Math.pow(0.99, 4), 1e-3, '50% power through 4 meshes on rear arm');

  // Multi-mesh stats: Central pinion = 2 contacts/rev (not idler); all 6 idlers = isIdler & YM=0.7; outputs = 1 contact/rev
  const inStats = kin.gearMeshStatsById.get('gIn');
  assert.equal(inStats.isIdler, false);
  assert.equal(inStats.contactsPerRev, 2, 'Central input pinion meshes with 2 idlers/rev');
  assert.equal(inStats.YM, 1.0);

  for (const idlId of ['gF1', 'gF2', 'gF3', 'gR1', 'gR2', 'gR3']) {
    const st = kin.gearMeshStatsById.get(idlId);
    assert.equal(st.isIdler, true, `${idlId} detected as idler`);
    assert.equal(st.YM, 0.7, `${idlId} gets ISO 6336-3 reversed bending Y_M = 0.7`);
    assert.equal(st.contactsPerRev, 1);
  }
  assert.equal(kin.gearMeshStatsById.get('gOutF').isIdler, false);
  assert.equal(kin.gearMeshStatsById.get('gOutR').isIdler, false);

  // Flipping one idler hand to match its neighbor must trigger a helical hand validation warning
  gears[2].hand = 'LH'; // gF2 now matches gF1 (LH) and gF3 (LH)
  const valBad = validateProject(proj);
  assert.equal(valBad.valid, false);
  assert.ok(valBad.warnings.some((w) => w.includes('opposite hands')), 'Warns on same-hand external helical mesh');
});
