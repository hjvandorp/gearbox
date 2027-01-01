import test from 'node:test';
import assert from 'node:assert/strict';

import { buildPreset } from '../src/model/presets.js';
import { validateProject } from '../src/model/schema.js';
import { solveKinematics } from '../src/solver/kinematics.js';
import { solveAllShaftsFEA } from '../src/solver/shaft-fea.js';
import { solveSystemLife } from '../src/solver/system-life.js';
import { parseLoadSpectrumDat, serializeLoadSpectrumDat } from '../src/ui/load-spectrum-panel.js';

test('Application Factor K_A scales ISO 281 Weibull system life when load spectrum is unchecked', () => {
  const proj = buildPreset('helical-2stage');
  proj.useLoadSpectrum = false;
  proj.applicationFactor = 1.0;

  const kin = solveKinematics(proj);
  const fea = solveAllShaftsFEA(proj, kin);
  const lifeKa1 = solveSystemLife(proj, kin, fea);

  proj.applicationFactor = 1.5;
  const lifeKa15 = solveSystemLife(proj, kin, fea);

  assert.equal(lifeKa1.dutyMode, 'ka');
  assert.equal(lifeKa15.dutyMode, 'ka');
  assert.ok(lifeKa1.systemL10h > lifeKa15.systemL10h * 3.0, 'Higher K_A must significantly reduce Weibull L10_sys');
});

test('Load Spectrum uses Palmgren-Miner cumulative damage when enabled and ignores K_A', () => {
  const proj = buildPreset('helical-2stage');
  const kin = solveKinematics(proj);
  const fea = solveAllShaftsFEA(proj, kin);

  proj.useLoadSpectrum = false;
  proj.applicationFactor = 1.0;
  const lifeNominal = solveSystemLife(proj, kin, fea);

  proj.useLoadSpectrum = true;
  proj.applicationFactor = 2.0; // must be ignored per ISO 6336-6 Clause 5.2 when spectrum is active
  proj.loadSpectrum = [
    { frequency: 0.5, torqueFactor: 1.0, speedFactor: 1.0 },
    { frequency: 0.5, torqueFactor: 0.5, speedFactor: 1.0 }
  ];
  const lifeSpec = solveSystemLife(proj, kin, fea);

  assert.equal(lifeSpec.dutyMode, 'spectrum');
  assert.ok(lifeSpec.systemL10h > lifeNominal.systemL10h, 'Half-time at 50% torque should increase L10_sys over 100% nominal');
});

test('validateProject warns when Load Spectrum frequency sum != 1.0 or K_A < 1.0', () => {
  const proj = buildPreset('helical-2stage');
  proj.useLoadSpectrum = true;
  proj.loadSpectrum = [{ frequency: 0.6, torqueFactor: 1.0, speedFactor: 1.0 }];
  let v = validateProject(proj);
  assert.ok(v.warnings.some((w) => w.includes('frequency sum')), 'Should warn when frequency sum != 1.0');

  proj.loadSpectrum.push({ frequency: 0.4, torqueFactor: 0.8, speedFactor: 1.0 });
  v = validateProject(proj);
  assert.ok(!v.warnings.some((w) => w.includes('frequency sum')), 'Should clear warning when sum == 1.0');

  proj.useLoadSpectrum = false;
  proj.applicationFactor = 0.8;
  v = validateProject(proj);
  assert.ok(v.warnings.some((w) => w.includes('K_A')), 'Should warn when K_A < 1.0');
});

test('Load Spectrum .dat serialize/parse round-trip matches cylindrical calculator format', () => {
  const bins = [
    { frequency: 0.25, torqueFactor: 1.2, speedFactor: 0.8 },
    { frequency: 0.50, torqueFactor: 1.0, speedFactor: 1.0 },
    { frequency: 0.25, torqueFactor: 0.4, speedFactor: 1.2 }
  ];
  const dat = serializeLoadSpectrumDat(bins);
  const parsed = parseLoadSpectrumDat('# comment header\nFreq\tTorque\tSpeed\n' + dat);
  assert.deepEqual(parsed, bins);
});
