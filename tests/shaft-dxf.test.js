import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { createShaft, createElement, validateProject, normalizeShaftConnection, getIntegralBlankGeometry } from '../src/model/schema.js';

// Load shaft-engine.js & dxf-export.js into a sandboxed global context
const ctx = { Math, Number, String, Array, Object, JSON, Map, isFinite };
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

test('Integral gear blank splices into shaft segments, supports undercuts/chamfers, round-trips edges, and exports watertight DXF', () => {
  const baseSegments = [
    { id: 's1', length: 60, od: 35, leftEdge: 'chamfer', leftVal: 2, leftAngle: 45, rightEdge: 'fillet', rightVal: 2 },
    { id: 's2', length: 140, od: 45, leftEdge: 'chamfer', leftVal: 1.5, leftAngle: 45, rightEdge: 'chamfer', rightVal: 1.5, rightAngle: 45 },
    { id: 's3', length: 60, od: 35, leftEdge: 'fillet', leftVal: 2, rightEdge: 'chamfer', rightVal: 2, rightAngle: 45 }
  ];

  const integralGear = createElement('cylindrical_gear', {
    id: 'g_int', name: 'Integral Pinion', shaftId: 'sh_1', z: 130,
    teeth: 21, module: 3.5, helixAngle: 14, faceWidth: 42, hubConnection: 'integral'
  });
  const blank = getIntegralBlankGeometry(integralGear);
  assert.ok(blank.od > 80, `Expected integral tip OD > 80 mm, got ${blank.od}`);
  assert.ok(blank.rootDia < blank.od && blank.rootDia > 60, `Expected rootDia in (60, od), got ${blank.rootDia}`);

  const integralFeatures = [{
    elementId: integralGear.id,
    code: 'G1',
    name: integralGear.name,
    type: integralGear.type,
    z: integralGear.z,
    zStart: integralGear.z - blank.width / 2,
    zEnd: integralGear.z + blank.width / 2,
    length: blank.width,
    od: blank.od,
    rootDia: blank.rootDia,
    segIndex: 1,
    straddlesStep: false
  }];

  const merged = ctx.ShaftEngine.mergeIntegralFeatures(baseSegments, integralFeatures, {});
  // Segment 2 (length 140: [60..200]) splits into [60..109] (49), [109..151] (42 integral), [151..200] (49) -> 5 total segments
  assert.equal(merged.length, 5);
  assert.equal(merged[2].isIntegral, true);
  assert.equal(merged[2].od, blank.od);
  assert.equal(merged[2].length, 42);

  // Add a DIN 509 turning undercut on the left host shoulder stepping up into the integral gear blank
  merged[1].rightEdge = 'undercut';
  merged[1].rightVal = 1.2;
  merged[1].rightUndercut = { t1: 0.4, a1: 17.5, t2: 0.3, a2: 17.5 };
  merged[2].leftEdge = 'chamfer';
  merged[2].leftVal = 2.0;

  // Export watertight DXF containing the integral gear blank + undercut + chamfer
  const { dxf, entities } = ctx.ShaftDXF.generateShaftDXF(
    { name: 'Integral Pinion Shaft', segments: merged, bores: [], centerDrills: { left: { enabled: false }, right: { enabled: false } } },
    ctx.ShaftEngine
  );
  assert.ok(dxf.includes('\r\nARC\r\n'), 'Integral gear shaft DXF includes true ARC undercut/fillet');
  const maxY = Math.max(...entities.filter((e) => e.layer === 'PROFILE').map((e) => Math.max(e.y1 ?? 0, e.y2 ?? 0)));
  assert.ok(Math.abs(maxY - blank.od / 2) < 1e-3, `DXF profile max radius (${maxY}) matches integral blank radius (${blank.od / 2})`);
  assertClosedContour(entities, 'Integral Gear Blank Shaft DXF');

  // Round-trip extract base segments & integral edges -> base segments stay at 3 original segments, undercut preserved!
  const { baseSegments: extractedBase, integralEdgesById } = ctx.ShaftEngine.extractBaseSegmentsAndIntegralEdges(merged, {});
  assert.equal(extractedBase.length, 3);
  assert.equal(extractedBase[1].length, 140);
  assert.equal(extractedBase[1].od, 45);
  assert.equal(integralEdgesById[integralGear.id].hostLeft.edge, 'undercut');
  assert.equal(integralEdgesById[integralGear.id].blankLeft.val, 2.0);
});

test('Shaft Connection modes & segment-step straddle validation work cleanly', () => {
  assert.equal(normalizeShaftConnection('integral'), 'integral');
  assert.equal(normalizeShaftConnection('spline'), 'spline');
  assert.equal(normalizeShaftConnection('key'), 'key');
  assert.equal(normalizeShaftConnection('free'), 'free');
  assert.equal(normalizeShaftConnection('fixed'), 'key');

  const s = createShaft({
    id: 'sh_t', name: 'Stepped Test Shaft', length: 200,
    segments: [
      { id: 'a', length: 80, od: 35, idBore: 0 },
      { id: 'b', length: 120, od: 50, idBore: 0 }
    ]
  });
  const gStraddle = createElement('cylindrical_gear', {
    id: 'g_str', name: 'Straddling Gear', shaftId: 'sh_t', z: 85, faceWidth: 36, hubConnection: 'integral', mountingMode: 'default'
  });
  const valBad = validateProject({ shafts: [s], elements: [gStraddle], meshes: [], planetaryStages: [] });
  assert.equal(valBad.valid, false);
  assert.ok(valBad.warnings.some((w) => w.includes('straddles a shaft diameter step')));

  // Move gear cleanly inside Segment #2 -> 0 warnings!
  gStraddle.z = 120;
  const valOk = validateProject({ shafts: [s], elements: [gStraddle], meshes: [], planetaryStages: [] });
  assert.equal(valOk.valid, true, `Expected valid integral gear inside seg 2, got: ${valOk.warnings.join('; ')}`);
});
