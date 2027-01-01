import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const STEP_SCRIPT_PATH = path.resolve('public/calculators/bearing/js/step-export.js');

function loadBearingSTEP() {
  const sandbox = { console, Date, Math, Number, String, Boolean, Array, Object };
  sandbox.globalThis = sandbox;
  vm.runInNewContext(fs.readFileSync(STEP_SCRIPT_PATH, 'utf8'), sandbox, { filename: 'step-export.js' });
  return sandbox.BearingSTEP;
}

test('Bearing STEP AP214 exporter generates watertight multi-body assemblies for ball, cylindrical, tapered, and thrust bearings', () => {
  const stepMod = loadBearingSTEP();

  const cases = [
    {
      name: '6208_DGBB',
      params: { bearingClass: 'radial_ball', subtype: 'deep_groove', arrangement: 'single', i: 1, d: 40, D: 80, B: 18, Dpw: 60, Dw: 12.7, Z: 9, alphaDeg: 0 },
      expectSurface: 'SPHERICAL_SURFACE',
      expectedInstances: 2 + 9 // Inner_Ring + Outer_Ring + 9 balls
    },
    {
      name: 'NU210_CRB',
      params: { bearingClass: 'radial_roller', subtype: 'cylindrical', arrangement: 'single', i: 1, d: 50, D: 90, B: 20, Dpw: 70, Dwe: 10, Lwe: 12, Z: 16, alphaDeg: 0 },
      expectSurface: 'CYLINDRICAL_SURFACE',
      expectedInstances: 2 + 16
    },
    {
      name: '30210_TRB',
      params: { bearingClass: 'radial_roller', subtype: 'tapered', arrangement: 'single', i: 1, d: 50, D: 90, B: 21.75, Dpw: 70, Dwe: 9.5, Lwe: 15, Z: 19, alphaDeg: 16 },
      expectSurface: 'CONICAL_SURFACE',
      expectedInstances: 2 + 19
    },
    {
      name: '51208_TBB',
      params: { bearingClass: 'thrust_ball', subtype: 'thrust_ball', arrangement: 'single_direction', i: 1, d: 40, D: 68, B: 19, Dpw: 54, Dw: 9.525, Z: 14, alphaDeg: 90 },
      expectSurface: 'SPHERICAL_SURFACE',
      expectedInstances: 2 + 14
    }
  ];

  for (const c of cases) {
    const text = stepMod.generateBearingSTEP(c.params, c.name);
    assert.ok(text.startsWith('ISO-10303-21;'), `${c.name}: valid ISO-10303-21 header`);
    assert.ok(text.trim().endsWith('END-ISO-10303-21;'), `${c.name}: valid ISO-10303-21 footer`);
    assert.ok(text.includes('SI_UNIT(.MILLI.,.METRE.)'), `${c.name}: mm units`);
    assert.ok(text.includes('MANIFOLD_SOLID_BREP'), `${c.name}: manifold solid B-Rep`);
    assert.ok(text.includes('CLOSED_SHELL'), `${c.name}: closed shell`);
    assert.ok(text.includes(c.expectSurface), `${c.name}: contains ${c.expectSurface}`);

    const nauoCount = (text.match(/NEXT_ASSEMBLY_USAGE_OCCURRENCE\(/g) || []).length;
    assert.equal(nauoCount, c.expectedInstances, `${c.name}: expected ${c.expectedInstances} NAUO instances, got ${nauoCount}`);
  }
});
