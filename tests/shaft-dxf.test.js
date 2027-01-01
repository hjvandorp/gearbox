import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

// Load shaft-engine.js & dxf-export.js into a sandboxed global context
const ctx = { Math, Number, String, Array, Object, isFinite };
ctx.window = ctx;
ctx.globalThis = ctx;
vm.runInNewContext(fs.readFileSync(new URL('../public/calculators/shaft/shaft-engine.js', import.meta.url), 'utf8'), ctx);
vm.runInNewContext(fs.readFileSync(new URL('../public/calculators/shaft/dxf-export.js', import.meta.url), 'utf8'), ctx);

function assertClosedContour(entities, label) {
  const prof = entities.filter((e) => e.layer === 'PROFILE');
  assert.ok(prof.length >= 4, `${label}: has at least 4 profile entities`);
  for (let i = 0; i < prof.length; i += 1) {
    const cur = prof[i];
    const next = prof[(i + 1) % prof.length];
    const gap = Math.hypot(cur.x2 - next.x1, cur.y2 - next.y1);
    assert.ok(gap < 1e-4, `${label}: discontinuity (${gap} mm) between entity ${i} (${cur.type}) and ${(i + 1) % prof.length} (${next.type})`);
  }
  const axis = entities.find((e) => e.layer === 'CENTERLINE');
  assert.ok(axis && axis.y1 === 0 && axis.y2 === 0, `${label}: has revolve CENTERLINE at Y=0`);
}

test('DXF Export generates watertight closed contour with true ARC fillets, undercuts, blind bore & center drill', () => {
  const state = {
    name: 'Test Stepped Shaft',
    segments: [
      { length: 65, od: 35, leftEdge: 'chamfer', leftVal: 2, leftAngle: 45, rightEdge: 'undercut', rightVal: 1.2, rightUndercut: { t1: 0.4, a1: 17.5, t2: 0.3, a2: 17.5 } },
      { length: 130, od: 50, leftEdge: 'chamfer', leftVal: 1.5, leftAngle: 45, rightEdge: 'fillet', rightVal: 2.0 },
      { length: 65, od: 35, leftEdge: 'fillet', leftVal: 3.0, rightEdge: 'chamfer', rightVal: 2.0, rightAngle: 30 }
    ],
    bores: [
      { fromEnd: 'left', type: 'blind', id: 16, depth: 90, entryChamfer: 1.5, entryAngle: 45, bottomFillet: 2.5, drillAngle: 180 }
    ],
    centerDrills: {
      left: { enabled: false, form: 'A', size: '3.15/6.7' },
      right: { enabled: true, form: 'B', size: '3.15/6.7' }
    }
  };

  const { dxf, entities } = ctx.ShaftDXF.generateShaftDXF(state, ctx.ShaftEngine);
  assert.ok(dxf.includes('SECTION') && dxf.includes('ENTITIES') && dxf.includes('EOF'));
  assert.ok(dxf.includes('\r\nARC\r\n'), 'DXF contains true ARC entities for fillets/undercuts');
  assertClosedContour(entities, 'Stepped + Undercut + Blind Bore + Form B Center Drill');
});

test('DXF Export generates watertight closed contour for hollow through-bore shaft', () => {
  const state = {
    name: 'Hollow Shaft',
    segments: [
      { length: 80, od: 45, leftEdge: 'fillet', leftVal: 2, rightEdge: 'fillet', rightVal: 2.5 },
      { length: 100, od: 60, leftEdge: 'none', leftVal: 0, rightEdge: 'chamfer', rightVal: 2, rightAngle: 45 }
    ],
    bores: [
      { fromEnd: 'left', type: 'through', id: 20, depth: 0, entryChamfer: 1.5, entryAngle: 45 }
    ],
    centerDrills: { left: { enabled: false }, right: { enabled: false } }
  };

  const { entities } = ctx.ShaftDXF.generateShaftDXF(state, ctx.ShaftEngine);
  assertClosedContour(entities, 'Hollow Through-Bore Shaft');
});
