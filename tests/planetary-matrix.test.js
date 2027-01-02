import test from 'node:test';
import assert from 'node:assert/strict';
import { createShaft, createElement, createPlanetaryStage, validateProject } from '../src/model/schema.js';
import { PRESET_LIST, buildPreset } from '../src/model/presets.js';
import { solveKinematics } from '../src/solver/kinematics.js';

function assertClose(actual, expected, tol = 1e-3, msg = '') {
  assert.ok(
    Math.abs(actual - expected) <= tol,
    `${msg} expected ${expected} ± ${tol}, got ${actual}`
  );
}

test('Power-Split Hybrid (2-DOF e-CVT planetary): solves exact Willis speeds and MG1 Generating <-> Motoring flip', () => {
  const sSun = createShaft({ id: 's_sun', name: 'MG1 Sun Shaft', role: 'coaxial_sun', length: 160 });
  const sCar = createShaft({ id: 's_car', name: 'ICE Carrier Shaft', role: 'coaxial_carrier', length: 160 });
  const sRing = createShaft({ id: 's_ring', name: 'Output Ring Shaft', role: 'coaxial_ring', length: 160 });
  const sPin = createShaft({ id: 's_pin', name: 'Planet Pin', role: 'planet_pin', length: 80 });

  const gSun = createElement('cylindrical_gear', { id: 'g_s', shaftId: 's_sun', z: 80, teeth: 30, module: 2.5, gearRole: 'sun' });
  const gPln = createElement('cylindrical_gear', { id: 'g_p', shaftId: 's_pin', z: 40, teeth: 24, module: 2.5, gearRole: 'planet' });
  const gRng = createElement('cylindrical_gear', { id: 'g_r', shaftId: 's_ring', z: 80, teeth: 78, module: 2.5, gearRole: 'ring' });

  const ice = createElement('power_input', { id: 'in_ice', name: 'ICE Engine', shaftId: 's_car', z: 20, controlMode: 'power_speed', speedRPM: 2000, direction: 1, powerKW: 50 });
  const mg1 = createElement('power_input', { id: 'in_mg1', name: 'MG1 Variator', shaftId: 's_sun', z: 20, controlMode: 'speed_variator', speedRPM: 3500, direction: 1 });
  const out = createElement('power_output', { id: 'out_axle', name: 'Axle Load', shaftId: 's_ring', z: 140, loadMode: 'fixed_torque', loadTorqueNm: 180 });

  const stage = createPlanetaryStage({
    id: 'st_prius', name: 'Power-Split Planetary',
    sunElementId: 'g_s', planetElementId: 'g_p', ringElementId: 'g_r',
    sunShaftId: 's_sun', carrierShaftId: 's_car', ringShaftId: 's_ring', planetPinShaftId: 's_pin',
    numPlanets: 4, fixedMember: 'none'
  });

  const proj = { shafts: [sSun, sCar, sRing, sPin], elements: [gSun, gPln, gRng, ice, mg1, out], meshes: [], planetaryStages: [stage] };

  // Operating Point 1: MG1 = +3500 rpm (Generating)
  const k1 = solveKinematics(proj);
  const R = 78 / 30; // 2.6
  const expRing1 = ((1 + R) * 2000 - 3500) / R; // 1423.077 rpm
  assertClose(k1.shaftsById.get('s_ring').speedRPM, expRing1, 1e-3, 'Ring speed at MG1=+3500 rpm');
  const iceRes1 = k1.inputs.find((x) => x.elementId === 'in_ice');
  const mg1Res1 = k1.inputs.find((x) => x.elementId === 'in_mg1');
  assert.equal(mg1Res1.modeLabel, 'Generating', 'MG1 generates power at +3500 rpm');
  assert.ok(mg1Res1.powerKW < -20, `Expected MG1 generating ~-25.4 kW, got ${mg1Res1.powerKW}`);
  assertClose(iceRes1.powerKW + mg1Res1.powerKW, k1.outputs[0].powerKW, 1e-3, 'Exact power conservation (ICE + MG1 = Out)');

  // Operating Point 2: MG1 = -1000 rpm (Overdrive -> MG1 flips to Motoring!)
  mg1.speedRPM = -1000;
  const k2 = solveKinematics(proj);
  const expRing2 = ((1 + R) * 2000 - (-1000)) / R; // 3153.846 rpm
  assertClose(k2.shaftsById.get('s_ring').speedRPM, expRing2, 1e-3, 'Ring overdrive speed at MG1=-1000 rpm');
  const iceRes2 = k2.inputs.find((x) => x.elementId === 'in_ice');
  const mg1Res2 = k2.inputs.find((x) => x.elementId === 'in_mg1');
  assert.equal(mg1Res2.modeLabel, 'Motoring', 'MG1 motors in overdrive at -1000 rpm');
  assert.ok(mg1Res2.powerKW > 5, `Expected MG1 motoring ~+7.25 kW, got ${mg1Res2.powerKW}`);
  assertClose(iceRes2.powerKW + mg1Res2.powerKW, k2.outputs[0].powerKW, 1e-3, 'Exact power conservation in overdrive');
});

test('Hydraulic IVT (2-DOF power-split): solves exact Geared Neutral (0 rpm output) and smooth forward acceleration', () => {
  const sSun = createShaft({ id: 's_sun', name: 'Hydrostat Sun', role: 'coaxial_sun', length: 160 });
  const sCar = createShaft({ id: 's_car', name: 'Diesel Carrier', role: 'coaxial_carrier', length: 160 });
  const sRing = createShaft({ id: 's_ring', name: 'Output Ring', role: 'coaxial_ring', length: 160 });

  const gSun = createElement('cylindrical_gear', { id: 'g_s', shaftId: 's_sun', z: 80, teeth: 24, module: 3.0, gearRole: 'sun' });
  const gPln = createElement('cylindrical_gear', { id: 'g_p', shaftId: 's_car', z: 80, teeth: 24, module: 3.0, gearRole: 'planet' });
  const gRng = createElement('cylindrical_gear', { id: 'g_r', shaftId: 's_ring', z: 80, teeth: 72, module: 3.0, gearRole: 'ring' });

  const diesel = createElement('power_input', { id: 'in_eng', name: 'Diesel Engine', shaftId: 's_car', z: 20, controlMode: 'power_speed', speedRPM: 1800, direction: 1, powerKW: 120 });
  const hydro = createElement('power_input', { id: 'in_hyd', name: 'Hydraulic Variator', shaftId: 's_sun', z: 20, controlMode: 'speed_variator', speedRPM: 7200, direction: 1 });
  const out = createElement('power_output', { id: 'out_ax', name: 'Tractive Load', shaftId: 's_ring', z: 140, loadMode: 'fixed_torque', loadTorqueNm: 450 });

  const stage = createPlanetaryStage({
    id: 'st_ivt', name: 'IVT Planetary',
    sunElementId: 'g_s', planetElementId: 'g_p', ringElementId: 'g_r',
    sunShaftId: 's_sun', carrierShaftId: 's_car', ringShaftId: 's_ring',
    numPlanets: 3, fixedMember: 'none'
  });

  const proj = { shafts: [sSun, sCar, sRing], elements: [gSun, gPln, gRng, diesel, hydro, out], meshes: [], planetaryStages: [stage] };

  // At n_sun = (1+3)*1800 = 7200 rpm -> Ring is at EXACT 0 rpm Geared Neutral!
  const kNeutral = solveKinematics(proj);
  assertClose(kNeutral.shaftsById.get('s_ring').speedRPM, 0, 1e-6, 'Exact geared neutral 0 rpm');
  assertClose(kNeutral.planetary[0].tSun, 150, 1e-3, 'Sun torque = 450 / 3 = 150 N·m');
  assertClose(kNeutral.planetary[0].tCarrier, 600, 1e-3, 'Carrier torque = 4 * 150 = 600 N·m');
  assertClose(kNeutral.outputs[0].powerKW, 0, 1e-6, 'Output power is 0 kW at geared neutral');

  // Lower Hydrostat speed to 1800 rpm -> Ring accelerates to 1800 rpm (1:1 lockup!)
  hydro.speedRPM = 1800;
  const kLock = solveKinematics(proj);
  assertClose(kLock.shaftsById.get('s_ring').speedRPM, 1800, 1e-4, '1:1 synchronous lockup when sun == carrier');
});

test('2-Stage Common-Ring Wheel / Track Drive: exact -22.0:1 coupled ratio and summed ring drum torque', () => {
  const sSun1 = createShaft({ id: 's_s1', name: 'Stage 1 Sun (Input)', role: 'coaxial_sun', length: 140 });
  const sCar1 = createShaft({ id: 's_c1', name: 'Stage 1 Carrier', role: 'coaxial_carrier', length: 140 });
  const sSun2 = createShaft({ id: 's_s2', name: 'Stage 2 Sun', role: 'coaxial_sun', length: 140 });
  const sCar2 = createShaft({ id: 's_c2', name: 'Stage 2 Carrier (Fixed)', role: 'coaxial_carrier', length: 140 });
  const sRing = createShaft({ id: 's_ring', name: 'Common Output Ring Hub', role: 'coaxial_ring', length: 240 });

  const gS1 = createElement('cylindrical_gear', { id: 'gs1', shaftId: 's_s1', z: 70, teeth: 18, module: 3, gearRole: 'sun' });
  const gP1 = createElement('cylindrical_gear', { id: 'gp1', shaftId: 's_c1', z: 70, teeth: 27, module: 3, gearRole: 'planet' });
  const gR1 = createElement('cylindrical_gear', { id: 'gr1', shaftId: 's_ring', z: 70, teeth: 72, module: 3, gearRole: 'ring' });

  const gS2 = createElement('cylindrical_gear', { id: 'gs2', shaftId: 's_s2', z: 70, teeth: 20, module: 3, gearRole: 'sun' });
  const gP2 = createElement('cylindrical_gear', { id: 'gp2', shaftId: 's_c2', z: 70, teeth: 26, module: 3, gearRole: 'planet' });
  const gR2 = createElement('cylindrical_gear', { id: 'gr2', shaftId: 's_ring', z: 170, teeth: 72, module: 3, gearRole: 'ring' });

  const motor = createElement('power_input', { id: 'in_m', name: 'Hydraulic Drive Motor', shaftId: 's_s1', z: 20, powerKW: 40, speedRPM: 1500, direction: 1 });
  const linkC1S2 = createElement('coupling', { id: 'c_12', name: 'C1→S2 Spline', shaftId: 's_c1', z: 130, couplingType: 'rigid', linkedShaftId: 's_s2' });
  const gndC2 = createElement('ground_mount', { id: 'gnd_c2', name: 'Spindle Ground', shaftId: 's_c2', z: 130 });
  const outHub = createElement('power_output', { id: 'out_hub', name: 'Wheel / Track Hub', shaftId: 's_ring', z: 220, loadMode: 'power_split', powerSplitPct: 100 });

  const st1 = createPlanetaryStage({
    id: 'st1', name: 'Stage 1 (High Speed)',
    sunElementId: 'gs1', planetElementId: 'gp1', ringElementId: 'gr1',
    sunShaftId: 's_s1', carrierShaftId: 's_c1', ringShaftId: 's_ring',
    numPlanets: 3, fixedMember: 'none'
  });
  const st2 = createPlanetaryStage({
    id: 'st2', name: 'Stage 2 (Final Drive)',
    sunElementId: 'gs2', planetElementId: 'gp2', ringElementId: 'gr2',
    sunShaftId: 's_s2', carrierShaftId: 's_c2', ringShaftId: 's_ring',
    numPlanets: 3, fixedMember: 'carrier'
  });

  const proj = {
    shafts: [sSun1, sCar1, sSun2, sCar2, sRing],
    elements: [gS1, gP1, gR1, gS2, gP2, gR2, motor, linkC1S2, gndC2, outHub],
    meshes: [],
    planetaryStages: [st1, st2]
  };

  const k = solveKinematics(proj);
  assert.equal(k.warnings.length, 0, `Unexpected warnings: ${k.warnings.join('; ')}`);
  // Analytical exact ratio: -((1 + 4.0)*(1 + 3.6) - 1) = -22.0
  assertClose(k.summary.overallRatio, -22.0, 1e-4, 'Overall coupled ratio = -22.0');
  assertClose(k.shaftsById.get('s_ring').speedRPM, -1500 / 22, 1e-4, 'Output ring drum speed = -68.1818 rpm');
  const tIn = (40 * 30000) / (Math.PI * 1500); // 254.648 N·m
  assertClose(k.outputs[0].torqueNm, 22.0 * tIn, 1e-2, 'Summed ring drum torque = 22.0 * T_in');
  assertClose(k.outputs[0].powerKW, 40.0, 1e-3, 'Exact power conservation = 40.0 kW');
});

test('Under-constrained 2-DOF planetary without second speed input emits clear DOF warning', () => {
  const sSun = createShaft({ id: 's_s', length: 120 });
  const sCar = createShaft({ id: 's_c', length: 120 });
  const sRing = createShaft({ id: 's_r', length: 120 });
  const gS = createElement('cylindrical_gear', { id: 'gs', shaftId: 's_s', z: 60, teeth: 20, module: 3, gearRole: 'sun' });
  const gP = createElement('cylindrical_gear', { id: 'gp', shaftId: 's_c', z: 60, teeth: 30, module: 3, gearRole: 'planet' });
  const gR = createElement('cylindrical_gear', { id: 'gr', shaftId: 's_r', z: 60, teeth: 80, module: 3, gearRole: 'ring' });
  const m = createElement('power_input', { id: 'm1', shaftId: 's_s', z: 20, powerKW: 20, speedRPM: 1000 });
  const st = createPlanetaryStage({
    id: 'st_free', sunElementId: 'gs', planetElementId: 'gp', ringElementId: 'gr',
    sunShaftId: 's_s', carrierShaftId: 's_c', ringShaftId: 's_r', fixedMember: 'none'
  });
  const k = solveKinematics({ shafts: [sSun, sCar, sRing], elements: [gS, gP, gR, m], meshes: [], planetaryStages: [st] });
  assert.ok(k.warnings.some((w) => w.includes('unconstrained degree')), `Expected DOF warning, got: ${k.warnings.join('; ')}`);
});

test('All 8 starter presets (including Hybrid, Hydraulic IVT, Wheel Drive, and Bogie Tandem Axle) validate with 0 warnings and solve cleanly', () => {
  assert.equal(PRESET_LIST.length, 8);
  for (const p of PRESET_LIST) {
    const proj = buildPreset(p.id);
    const val = validateProject(proj);
    assert.equal(val.valid, true, `Preset "${p.id}" validation warnings: ${val.warnings.join('; ')}`);
    const kin = solveKinematics(proj);
    assert.equal(kin.warnings.length, 0, `Preset "${p.id}" kinematics warnings: ${kin.warnings.join('; ')}`);
    assert.ok(kin.outputs.length >= 1, `Preset "${p.id}" should have at least 1 solved output`);
  }

  // Spot-check exact coupled ratio of wheel-drive-2stage preset
  const wdKin = solveKinematics(buildPreset('wheel-drive-2stage'));
  assertClose(wdKin.summary.overallRatio, -22.0, 1e-4, 'wheel-drive-2stage preset ratio = -22.0');

  // Spot-check Full Bogie Tandem Axle preset: 37/9 * 49/29 * (1 + 73/15) = 40.74585:1, 4 wheels (12.5/37.5/12.5/37.5%), 12 idlers YM=0.7
  const bgProj = buildPreset('bogie-tandem-axle');
  const bgKin = solveKinematics(bgProj);
  const expectedBogieRatio = (37 / 9) * (49 / 29) * (1 + 73 / 15);
  assertClose(Math.abs(bgKin.summary.overallRatio), expectedBogieRatio, 1e-3, 'bogie-tandem-axle overall ratio');
  assert.equal(bgKin.outputs.length, 4, '4 wheel-end outputs');
  const splits = bgKin.outputs.map((o) => o.powerSplitPct).sort((a, b) => a - b);
  assert.deepEqual(splits, [12.5, 12.5, 37.5, 37.5], '50/50 L-R, 25/75 F-R wheel power splits');
  assert.equal(bgKin.gearMeshStatsById.get('g_bg_lin').contactsPerRev, 2, 'Left bogie input pinion sees 2 meshes/rev');
  assert.equal(bgKin.gearMeshStatsById.get('g_bg_rin').contactsPerRev, 2, 'Right bogie input pinion sees 2 meshes/rev');
  assert.equal(bgKin.gearMeshStatsById.get('g_bg_lf_i2').isIdler, true, 'Walking-beam idlers flagged as idlers');
  assert.equal(bgKin.gearMeshStatsById.get('g_bg_lf_i2').YM, 0.7, 'Walking-beam idlers get YM=0.7');
  assert.equal(bgProj.useLoadSpectrum, true);
  assert.equal(bgProj.loadSpectrum.length, 4);
});

test('Reworked 4-shaft Power-Split Hybrid (e-CVT) preset solves MG1 + ICE + MG2 power_assist and load spectrum', () => {
  const proj = buildPreset('hybrid-power-split');
  const val = validateProject(proj);
  assert.equal(val.warnings.length, 0, `e-CVT preset should validate with 0 warnings, got: ${val.warnings.join('; ')}`);

  // Verify load spectrum: 49.5% city, 49.5% highway, 1% full-power accel
  assert.equal(proj.useLoadSpectrum, true);
  assert.equal(proj.loadSpectrum.length, 3);
  const freqSum = proj.loadSpectrum.reduce((s, b) => s + b.frequency, 0);
  assertClose(freqSum, 1.0, 1e-6, 'Load spectrum frequency sum');

  const kin = solveKinematics(proj);
  assert.equal(kin.warnings.length, 0, `e-CVT kinematics should have 0 warnings, got: ${kin.warnings.join('; ')}`);

  // Exact Willis ring speed: R = 86 / 34
  const R = 86 / 34;
  const expRingRPM = ((1 + R) * 6000 - 9000) / R;
  const expCntRPM = -expRingRPM * (59 / 77);
  const expMG2RPM = -expCntRPM * (86 / 26);
  const expAxleRPM = -expCntRPM * (22 / 69);

  assertClose(kin.shaftsById.get('sh_hyb_ring').speedRPM, expRingRPM, 1e-2, 'Ring / G6 speed');
  assertClose(kin.shaftsById.get('sh_hyb_cnt').speedRPM, expCntRPM, 1e-2, 'Countershaft (G2/G3/G4) speed');
  assertClose(kin.shaftsById.get('sh_hyb_mg2').speedRPM, expMG2RPM, 1e-2, 'MG2 (G1) follows geared speed');
  assertClose(kin.shaftsById.get('sh_hyb_diff').speedRPM, expAxleRPM, 1e-2, 'Differential (G5) axle speed');

  // Verify power conservation: ICE (110 kW) + MG1 (generating < 0) + MG2 (+75 kW) = Axle output power
  const iceRes = kin.inputs.find((x) => x.elementId === 'in_ice');
  const mg1Res = kin.inputs.find((x) => x.elementId === 'in_mg1');
  const mg2Res = kin.inputs.find((x) => x.elementId === 'in_mg2');
  const outRes = kin.outputs.find((x) => x.elementId === 'out_hyb');

  assert.equal(mg1Res.modeLabel, 'Generating');
  assert.equal(mg2Res.modeLabel, 'Assisting');
  assertClose(mg2Res.powerKW, 75, 1e-3, 'MG2 assist power');
  assertClose(iceRes.powerKW + mg1Res.powerKW + mg2Res.powerKW, outRes.powerKW, 0.2, 'Exact system power balance');
});
