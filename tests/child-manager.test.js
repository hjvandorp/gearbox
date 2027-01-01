import test from 'node:test';
import assert from 'node:assert/strict';
import { GearboxStore } from '../src/model/store.js';
import { ChildWindowManager } from '../src/bridge/child-manager.js';

test('ChildWindowManager builds accurate preload payloads for cylindrical, bevel, planetary, and bearings', () => {
  const store = new GearboxStore('helical-2stage');
  const mgr = new ChildWindowManager(store);

  const meshPayload = mgr._buildTargetPayload('mesh_1', 'mesh');
  assert.equal(meshPayload.geometry.z1, 21);
  assert.equal(meshPayload.geometry.z2, 67);
  assert.equal(meshPayload.loads.powerKW, 45);
  assert.equal(meshPayload.loads.speedRPM, 1500);

  const brgPayload = mgr._buildTargetPayload('brg_1a', 'element');
  assert.equal(brgPayload.geometry.bore, 35);
  assert.equal(brgPayload.loads.speedRPM, 1500);
  assert.ok(brgPayload.loads.Fr > 1000, 'Bearing receives preliminary radial load from shaft meshes');

  store.loadPreset('bevel-helical');
  const bevelPayload = mgr._buildTargetPayload('mesh_bev1', 'mesh');
  assert.equal(bevelPayload.geometry.z1, 19);
  assert.equal(bevelPayload.geometry.z2, 53);
  assert.equal(bevelPayload.geometry.shaftAngle, 90);
  assert.equal(bevelPayload.loads.speedRPM, 1800);

  store.loadPreset('planetary-1stage');
  const planPayload = mgr._buildTargetPayload('plan_1', 'planetary');
  assert.equal(planPayload.geometry.isPlanetary, true);
  assert.equal(planPayload.geometry.z1, 24);
  assert.equal(planPayload.geometry.z2, 36);
  assert.equal(planPayload.geometry.z3, -96);
  assert.equal(planPayload.geometry.numPlanets, 3);
  assert.equal(planPayload.loads.speedRPM, 1800);
  mgr.channel.close();
});

test('ChildWindowManager commits updated geometry & ISO ratings back into GearboxStore', () => {
  const store = new GearboxStore('helical-2stage');
  const mgr = new ChildWindowManager(store);

  mgr._applyCommit({
    targetId: 'mesh_1',
    targetKind: 'mesh',
    geometry: { z1: 22, z2: 68, module: 4.0, helixAngle: 15, b1: 48, b2: 48 },
    payload: { calcType: 'cylindrical', fields: { z1: '22', z2: '68' } },
    ratings: { status: 'Synced', SH: 1.42, SF: 2.18 }
  });

  const g1 = store.project.elements.find((e) => e.id === 'g_1');
  const g2 = store.project.elements.find((e) => e.id === 'g_2');
  const mesh1 = store.project.meshes.find((m) => m.id === 'mesh_1');
  assert.equal(g1.teeth, 22);
  assert.equal(g2.teeth, 68);
  assert.equal(g1.module, 4.0);
  assert.equal(mesh1.ratings.SH, 1.42);
  assert.equal(mesh1.ratings.SF, 2.18);

  // Bearing commit round-trip
  mgr._applyCommit({
    targetId: 'brg_1a',
    targetKind: 'element',
    geometry: { bearingType: 'tapered_roller', bore: 40, od: 90, width: 25 },
    payload: { calcType: 'bearing', fields: { 'bore-d': 40 } },
    ratings: { status: 'Synced', C_N: 82000, S0: 3.1, L10mh: 48500 }
  });

  const brg = store.project.elements.find((e) => e.id === 'brg_1a');
  assert.equal(brg.bearingType, 'tapered_roller');
  assert.equal(brg.bore, 40);
  assert.equal(brg.ratings.L10mh, 48500);

  // Shaft Designer preload & commit round-trip
  const shaftPayload = mgr._buildTargetPayload('sh_in', 'shaft');
  assert.equal(shaftPayload.geometry.segments.length, 3);
  assert.ok(shaftPayload.loads.feaStations.length > 5, 'Passes live FEA stations into Shaft Designer');

  mgr._applyCommit({
    targetId: 'sh_in',
    targetKind: 'shaft',
    geometry: {
      segments: [
        { length: 65, od: 35, idBore: 16, leftEdge: 'chamfer', leftVal: 2, rightEdge: 'fillet', rightVal: 3 },
        { length: 130, od: 48, idBore: 16 },
        { length: 65, od: 35, idBore: 0 }
      ],
      bores: [{ fromEnd: 'left', type: 'blind', id: 16, depth: 90 }],
      centerDrills: { left: { enabled: false }, right: { enabled: true, form: 'A', size: '3.15/6.7' } }
    },
    payload: { calcType: 'shaft', shaftState: {} },
    ratings: { status: 'Synced', Sy: 3.4, SD: 2.1, massKg: 2.85 }
  });

  const sIn = store.project.shafts.find((s) => s.id === 'sh_in');
  assert.equal(sIn.segments[0].idBore, 16);
  assert.equal(sIn.ratings.Sy, 3.4);
  assert.equal(sIn.bores.length, 1);
  mgr.channel.close();
});
