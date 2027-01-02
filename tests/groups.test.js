import test from 'node:test';
import assert from 'node:assert/strict';
import { GearboxStore } from '../src/model/store.js';
import { createShaft, createElement, validateProject, getShaftAngle2D } from '../src/model/schema.js';
import { getElementWorldPos } from '../src/sketcher/snapping.js';
import { solveKinematics } from '../src/solver/kinematics.js';

test('Group / Save .gbxgroup / Insert into another project preserves planetary stage with fresh IDs and stays locked', () => {
  // 1. Group the entire planetary stage in planetary-1stage
  const srcStore = new GearboxStore('planetary-1stage');
  srcStore.setMultiSelection(srcStore.project.shafts.map((s) => ({ kind: 'shaft', id: s.id })));
  const grp = srcStore.groupSelection('Wheel-End Planetary 5:1');
  assert.ok(grp, 'Group created');
  assert.equal(grp.locked, true);
  assert.equal(grp.shaftIds.length, 4);
  assert.equal(grp.planetaryStageIds.length, 1);

  const json = srcStore.exportGroupJSON(grp.id);
  const parsed = JSON.parse(json);
  assert.equal(parsed.format, 'gbx-group-v1');
  assert.equal(parsed.meta.name, 'Wheel-End Planetary 5:1');
  assert.equal(parsed.shafts.length, 4);
  assert.equal(parsed.planetaryStages.length, 1);

  // 2. Insert the saved Wheel-End Planetary group into a Bevel-Helical project
  const dstStore = new GearboxStore('bevel-helical');
  const origShaftCount = dstStore.project.shafts.length;
  const inserted = dstStore.insertGroupJSON(json);

  assert.equal(inserted.locked, true);
  assert.equal(inserted.name, 'Wheel-End Planetary 5:1');
  assert.equal(dstStore.project.shafts.length, origShaftCount + 4);
  assert.equal(dstStore.project.planetaryStages.length, 1);
  assert.equal(dstStore.getGroupFor('shaft', inserted.shaftIds[0])?.id, inserted.id);

  // Member shafts & elements are prefixed by group name, and renaming updates prefixes cleanly
  const sunShaft = dstStore.project.shafts.find((s) => s.id === inserted.shaftIds[0]);
  assert.ok(sunShaft.name.startsWith('Wheel-End Planetary 5:1 · '), `Expected group prefix, got "${sunShaft.name}"`);
  dstStore.renameGroup(inserted.id, 'LH Wheel-End');
  assert.ok(sunShaft.name.startsWith('LH Wheel-End · '), `Expected updated prefix, got "${sunShaft.name}"`);
  assert.ok(!sunShaft.name.includes('Wheel-End Planetary 5:1'), 'Old prefix replaced cleanly without double-prefixing');

  // 3. Duplicate, Ungroup, Delete
  const dup = dstStore.duplicateGroup(inserted.id, { dx: 50, dy: 120 });
  assert.equal(dstStore.project.planetaryStages.length, 2);
  assert.equal(dup.locked, true);

  dstStore.ungroup(dup.id);
  assert.equal(dstStore.getGroupFor('shaft', dup.shaftIds[0]), null, 'Ungrouped shafts no longer locked');

  dstStore.deleteGroup(inserted.id);
  assert.equal(dstStore.project.planetaryStages.length, 1, 'Deleting group removes its planetary stage');
});

test('Coaxial shaft-to-shaft coupling transfers 1:1 speed and 100% power between shafts', () => {
  const s1 = createShaft({ id: 's_diff_out', name: 'Differential Output', x: 100, y: 120, length: 180 });
  const s2 = createShaft({ id: 's_sun_in', name: 'Planetary Sun Input', x: 300, y: 120, length: 180 });
  const motor = createElement('power_input', { id: 'm1', shaftId: 's_diff_out', z: 10, powerKW: 50, speedRPM: 400, direction: 1 });
  const coup = createElement('coupling', { id: 'c1', name: 'Half-Shaft Spline', shaftId: 's_diff_out', z: 170, couplingType: 'rigid', linkedShaftId: 's_sun_in' });
  const out = createElement('power_output', { id: 'o1', shaftId: 's_sun_in', z: 170, powerSplitPct: 100 });

  const res = solveKinematics({
    shafts: [s1, s2],
    elements: [motor, coup, out],
    meshes: [],
    planetaryStages: []
  });

  assert.equal(res.shaftsById.get('s_sun_in').solved, true);
  assert.equal(res.shaftsById.get('s_sun_in').speedRPM, 400);
  assert.ok(Math.abs(res.outputs[0].powerKW - 50) < 1e-6);
});

test('Group in-place editing sets modified flag (cleared on save), and supports Mirror X/Y and arbitrary rotation', () => {
  const store = new GearboxStore('helical-2stage');
  store.setMultiSelection([{ kind: 'shaft', id: store.project.shafts[0].id }]);
  const grp = store.groupSelection('Input Module');
  assert.equal(grp.modified, false);

  // Enter in-place edit mode and mutate a member shaft without ungrouping
  store.setEditingGroup(grp.id);
  store.commit((proj) => {
    const s = proj.shafts.find((x) => x.id === grp.shaftIds[0]);
    s.segments[0].length += 10;
  });
  assert.equal(grp.modified, true, 'Group flagged as modified after in-place edit');
  store.markGroupSaved(grp.id);
  assert.equal(grp.modified, false, 'Modified flag cleared after saving group');
  store.setEditingGroup(null);

  // Mirror X flips 0° shaft to 180° and marks modified
  const s0 = store.project.shafts.find((x) => x.id === grp.shaftIds[0]);
  assert.equal(getShaftAngle2D(s0), 0);
  store.mirrorGroup(grp.id, 'x');
  assert.equal(getShaftAngle2D(s0), 180);
  assert.equal(grp.modified, true);

  // Rotate group by +45° -> 180° + 45° = 225°
  store.rotateGroup(grp.id, 45);
  assert.equal(getShaftAngle2D(s0), 225);

  // Mirror Y reflects 225° -> (-225) mod 360 = 135°
  store.mirrorGroup(grp.id, 'y');
  assert.equal(getShaftAngle2D(s0), 135);

  // Element world position respects arbitrary shaft angle2D
  const el = createElement('cylindrical_gear', { shaftId: s0.id, z: 100 });
  const pos = getElementWorldPos(el, new Map([[s0.id, s0]]));
  const rad = (135 * Math.PI) / 180;
  assert.ok(Math.abs(pos.x - (s0.x + 100 * Math.cos(rad))) < 1e-6);
  assert.ok(Math.abs(pos.y - (s0.y + 100 * Math.sin(rad))) < 1e-6);
  assert.equal(pos.angleDeg, 135);
});

test('Free-on-shaft motor/load may sit fully off-shaft if engaged with a 3-interface clutch by respective engaged widths', () => {
  const s1 = createShaft({ id: 's1', name: 'Shaft 1', x: 100, y: 100, length: 120, segments: [{ id: 'seg1', length: 120, od: 40, idBore: 0 }] });
  // Clutch at right end of shaft: z=115, width=30, axialTravel=30 -> bbox [85, 145]
  //   Shaft overlap: [85, 120] = 35 mm >= engagedWidth1 (15 mm) -> OK!
  //   Interface 2 (Element 1): engagedWidth2 = 12 mm
  //   Interface 3 (Element 2): engagedWidth3 = 14 mm
  // Element 1 (free load) sits FULLY OFF-SHAFT at z=143, width=20 -> [133, 153]
  //   Overlap with clutch bbox [85, 145] is [133, 145] = 12 mm == engagedWidth2!
  const loadOff = createElement('power_output', {
    id: 'o_off', name: 'Off-Shaft Load', shaftId: 's1', z: 143, width: 20, powerSplitPct: 100, hubConnection: 'free'
  });
  // Element 2 (free gear) on shaft at z=81, faceWidth=36 -> [63, 99]
  //   Overlap with clutch bbox [85, 145] is [85, 99] = 14 mm == engagedWidth3!
  const gear1 = createElement('cylindrical_gear', {
    id: 'g_on', name: 'Free Gear', shaftId: 's1', z: 81, faceWidth: 36, hubConnection: 'free', mountingMode: 'default'
  });
  const clutch = createElement('coupling', {
    id: 'c3', name: '3-Interface Clutch', shaftId: 's1', z: 115,
    couplingType: 'clutch', width: 30, axialTravel: 30,
    engagedWidth1: 15, hasSecondInterface: true, engagedWidth2: 12, hasThirdInterface: true, engagedWidth3: 14,
    clutchState: 'element1', engagedElement1Id: 'o_off', engagedElement2Id: 'g_on'
  });

  const proj = {
    shafts: [s1],
    elements: [loadOff, gear1, clutch],
    meshes: [],
    planetaryStages: [],
    useLoadSpectrum: false,
    applicationFactor: 1.0
  };

  const vOk = validateProject(proj);
  assert.equal(vOk.valid, true, `Expected valid off-shaft clutched load, got: ${vOk.warnings.join('; ')}`);

  // Pull off-shaft load away so overlap != engagedWidth2 -> must warn!
  loadOff.z = 160;
  const vBad = validateProject(proj);
  assert.equal(vBad.valid, false);
  assert.ok(vBad.warnings.some((w) => w.includes('bounding box overlap')));
});
