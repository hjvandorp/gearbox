import test from 'node:test';
import assert from 'node:assert/strict';
import { buildPreset } from '../src/model/presets.js';
import { solveKinematics } from '../src/solver/kinematics.js';
import { solveAllShaftsFEA } from '../src/solver/shaft-fea.js';
import { solveSystemLife } from '../src/solver/system-life.js';

test('3D Timoshenko Shaft FEA satisfies static force equilibrium and locating/floating axial split', () => {
  const proj = buildPreset('helical-2stage');
  const kin = solveKinematics(proj);
  const fea = solveAllShaftsFEA(proj, kin);

  const s1 = fea.shaftsById.get('sh_in');
  assert.ok(s1.converged, 'Input shaft nonlinear bearing coupling converged');
  assert.equal(s1.bearings.length, 2);

  // Sum of bearing X and Y reactions must balance Stage 1 mesh Ft and Fr (driven shaft at 270° -> Fy = +Fr, Fx = +Ft)
  const m1 = kin.meshes[0];
  const sumRx = s1.bearings[0].Rx + s1.bearings[1].Rx;
  const sumRy = s1.bearings[0].Ry + s1.bearings[1].Ry;
  assert.ok(Math.abs(sumRx + m1.Ft) / m1.Ft < 0.01, `X equilibrium failed: sumRx=${sumRx}, Ft=${m1.Ft}`);
  assert.ok(Math.abs(sumRy + m1.Fr) / m1.Fr < 0.01, `Y equilibrium failed: sumRy=${sumRy}, Fr=${m1.Fr}`);

  // Locating bearing (brg_1a) carries 100% of axial force Fa; floating bearing (brg_1b) carries 0 N
  const bLoc = fea.bearingsById.get('brg_1a');
  const bFloat = fea.bearingsById.get('brg_1b');
  assert.ok(Math.abs(bLoc.Ra - Math.abs(m1.Fa)) / Math.abs(m1.Fa) < 0.01, `Locating Ra=${bLoc.Ra} vs Fa=${m1.Fa}`);
  assert.ok(bFloat.Ra < 1e-3, `Floating bearing axial reaction should be ~0, got ${bFloat.Ra}`);

  // Realistic engineering magnitudes
  assert.ok(s1.maxDeflectionUm > 1 && s1.maxDeflectionUm < 500, `Deflection in reasonable µm range: ${s1.maxDeflectionUm}`);
  assert.ok(s1.maxStressMPa > 10 && s1.maxStressMPa < 600, `von Mises stress reasonable: ${s1.maxStressMPa}`);
  assert.ok(fea.meshMisalignmentById.get('mesh_1').fmaUm > 0, 'Mesh misalignment f_ma computed');
});

test('Shaft FEA & Weibull System Life solve cleanly across all 3 presets and respect Weibull series law', () => {
  for (const presetId of ['helical-2stage', 'bevel-helical', 'planetary-1stage']) {
    const proj = buildPreset(presetId);
    const kin = solveKinematics(proj);
    const fea = solveAllShaftsFEA(proj, kin);
    const life = solveSystemLife(proj, kin, fea);

    assert.ok(fea.shafts.length > 0, `${presetId}: shafts solved`);
    assert.ok(fea.bearings.length > 0, `${presetId}: bearings solved`);
    assert.ok(Number.isFinite(life.systemL10h) && life.systemL10h > 0, `${presetId}: positive system L10h`);
    assert.ok(
      life.systemL10h <= life.minBearingL10h + 1e-6,
      `${presetId}: Weibull L10_sys (${life.systemL10h}) must be <= min bearing life (${life.minBearingL10h})`
    );
  }
});

test('Global Load Spectrum increases bearing system life under lighter duty bins', () => {
  const proj = buildPreset('helical-2stage');
  const kin = solveKinematics(proj);
  const fea = solveAllShaftsFEA(proj, kin);

  const fullLoadLife = solveSystemLife(proj, kin, fea);

  // Duty cycle: 20% at full torque, 80% at 50% torque -> life must increase significantly
  proj.useLoadSpectrum = true;
  proj.loadSpectrum = [
    { frequency: 0.2, torqueFactor: 1.0, speedFactor: 1.0 },
    { frequency: 0.8, torqueFactor: 0.5, speedFactor: 1.0 }
  ];
  const specLife = solveSystemLife(proj, kin, fea);

  assert.ok(
    specLife.systemL10h > fullLoadLife.systemL10h * 2.5,
    `Spectrum life (${specLife.systemL10h}) should exceed full-load life (${fullLoadLife.systemL10h})`
  );
});

test('Belt pulley and chain sprocket apply tensioner pretension radial load even at zero torque', () => {
  const proj = buildPreset('helical-2stage');
  const inp = proj.elements.find((e) => e.type === 'power_input');
  const out = proj.elements.find((e) => e.type === 'power_output');

  // Set zero transmitted power/torque, but configure a belt pulley with 1500 N pretension/strand on output
  inp.powerKW = 0;
  out.driveType = 'belt_pulley';
  out.pitchDiameter = 200;
  out.pretensionN = 1500; // Total static pull = 2 * 1500 = 3000 N
  out.pullAngleDeg = 270;

  const kin0 = solveKinematics(proj);
  const fea0 = solveAllShaftsFEA(proj, kin0);
  const sOut0 = fea0.shaftsById.get('sh_out');
  const sumRy0 = sOut0.bearings[0].Ry + sOut0.bearings[1].Ry;
  assert.ok(Math.abs(Math.abs(sumRy0) - 3000) < 30, `Zero-torque pretension radial load should be 3000 N, got ${Math.abs(sumRy0)}`);
  assert.ok(sOut0.maxDeflectionUm > 0.5, 'Shaft deflects under static belt tensioner preload');

  // Now transmit 45 kW -> radial pull increases by Fe = 2000*T/Dp
  inp.powerKW = 45;
  const kinLoad = solveKinematics(proj);
  const feaLoad = solveAllShaftsFEA(proj, kinLoad);
  const sOutLoad = feaLoad.shaftsById.get('sh_out');
  assert.ok(sOutLoad.maxMomentNm > sOut0.maxMomentNm, 'Loaded pulley increases shaft bending moment');
});

test('3-Pad Pump Drive: 3 equal outputs at 120° spacing cancel radial bearing forces on central input shaft', () => {
  const proj = buildPreset('pump-drive-3pad');
  const kin = solveKinematics(proj);
  const fea = solveAllShaftsFEA(proj, kin);

  const bInA = fea.bearingsById.get('brg_in_a');
  const bInB = fea.bearingsById.get('brg_in_b');
  const bPad1A = fea.bearingsById.get('brg_p1_a');

  // Each pad shaft carries a large radial mesh reaction (> 800 N), while central input shaft cancels to ~0 N!
  assert.ok(bPad1A.Rr > 800, `Pad 1 bearing should carry full single-mesh load, got ${bPad1A.Rr.toFixed(1)} N`);
  assert.ok(bInA.Rr < 5, `Balanced 120° central input bearing A should be ~0 N, got ${bInA.Rr.toFixed(2)} N`);
  assert.ok(bInB.Rr < 5, `Balanced 120° central input bearing B should be ~0 N, got ${bInB.Rr.toFixed(2)} N`);

  // Shifting pad angles to 60° arc (30°, 90°, 150°) produces a strong net radial force on central input bearings
  proj.shafts.find((s) => s.id === 'sh_pad_1').angleDeg = 30;
  proj.shafts.find((s) => s.id === 'sh_pad_2').angleDeg = 90;
  proj.shafts.find((s) => s.id === 'sh_pad_3').angleDeg = 150;
  const fea60 = solveAllShaftsFEA(proj, kin);
  const bInA60 = fea60.bearingsById.get('brg_in_a');
  assert.ok(bInA60.Rr > 1500, `Unbalanced 60° arc should produce large radial bearing load, got ${bInA60.Rr.toFixed(1)} N`);
});
