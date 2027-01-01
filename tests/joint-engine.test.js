import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const ENGINE_PATH = path.resolve('public/calculators/joint/joint-engine.js');

function loadJointEngine() {
  const sandbox = { console, Math, Number, String, Boolean, Array, Object };
  sandbox.globalThis = sandbox;
  vm.runInNewContext(fs.readFileSync(ENGINE_PATH, 'utf8'), sandbox, { filename: 'joint-engine.js' });
  return sandbox.JointEngine;
}

test('DIN 6885-A lookup returns standard keyway dimensions and computes keyway stresses accurately', () => {
  const je = loadJointEngine();
  const k40 = je.lookupDIN6885(40);
  assert.equal(k40.b, 12);
  assert.equal(k40.h, 8);
  assert.equal(k40.t1, 5.0);
  assert.equal(k40.t2, 3.3);

  const res1 = je.analyzeKeyway({ shaftDia: 40, b: 12, h: 8, t1: 5.0, t2: 3.3, length: 45, form: 'A', numKeys: 1, torqueNm: 400, KA: 1.0, shaftMat: '4140', hubMat: '4140', keyMat: 'key_c45k' });
  assert.equal(res1.Leff, 33); // 45 - 12
  assert.equal(res1.Ft, 20000); // 2000 * 400 / 40
  assert.ok(Math.abs(res1.tauKey - 20000 / (12 * 33)) < 1e-4);
  assert.ok(Math.abs(res1.pHub - 20000 / (3.3 * 33)) < 1e-4);
  assert.ok(res1.sfBearing < res1.sfShear, 'Hub bearing stress is typically more critical than key shear');

  // 2 keys at 180° (DIN 6892 phi = 0.75 -> 1.5x load capacity)
  const res2 = je.analyzeKeyway({ shaftDia: 40, b: 12, h: 8, t1: 5.0, t2: 3.3, length: 45, form: 'A', numKeys: 2, torqueNm: 400, KA: 1.0, shaftMat: '4140', hubMat: '4140', keyMat: 'key_c45k' });
  assert.ok(Math.abs(res2.sfBearing / res1.sfBearing - 1.5) < 1e-4, '2 keys increase bearing SF by 1.5x per DIN 6892');
});

test('DIN 5480 / ISO 4156 involute spline analysis computes flank bearing, tooth shear, and minor-dia torsion', () => {
  const je = loadJointEngine();
  const res = je.analyzeSpline({ module: 2.0, teeth: 20, pressureAngle: 30, length: 30, Klambda: 1.25, torqueNm: 800, KA: 1.0, shaftMat: '4140', hubMat: '4140' });

  assert.equal(res.dPitch, 40);
  assert.ok(res.dMajor > 40 && res.dMinor < 40);
  assert.equal(res.zEff, 15); // 0.75 * 20
  assert.ok(res.sigmaFlank > 0 && res.tauTooth > 0 && res.tauShaft > 0);
  assert.ok(res.sfBearing > 2.0, `Expected high spline bearing SF for 40mm spline at 800 Nm, got ${res.sfBearing}`);
});
