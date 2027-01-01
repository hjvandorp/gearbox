import test from 'node:test';
import assert from 'node:assert/strict';
import { GearboxStore } from '../src/model/store.js';

test('GearboxStore multi-selection supports Ctrl+Click toggle and bulk delete', () => {
  const store = new GearboxStore('helical-2stage');
  const origShafts = store.project.shafts.length;

  store.setSelection({ kind: 'shaft', id: 'sh_in' });
  store.toggleSelection({ kind: 'shaft', id: 'sh_mid' });
  assert.equal(store.multiSelection.length, 2);
  assert.equal(store.isSelected('shaft', 'sh_in'), true);
  assert.equal(store.isSelected('shaft', 'sh_mid'), true);

  // Toggle off sh_in
  store.toggleSelection({ kind: 'shaft', id: 'sh_in' });
  assert.equal(store.multiSelection.length, 1);
  assert.equal(store.isSelected('shaft', 'sh_in'), false);

  // Bulk delete sh_mid
  store.deleteSelection();
  assert.equal(store.project.shafts.length, origShafts - 1);
  assert.equal(store.multiSelection.length, 0);

  // Undo restores cleanly
  store.undo();
  assert.equal(store.project.shafts.length, origShafts);
});

test('GearboxStore duplicateSelection clones shafts, mounted elements, and internal meshes with fresh IDs', () => {
  const store = new GearboxStore('helical-2stage');
  const origShafts = store.project.shafts.length;
  const origEls = store.project.elements.length;
  const origMeshes = store.project.meshes.length;

  // Select S1 + S2 (which share mesh_1 between g_1 and g_2)
  store.setMultiSelection([
    { kind: 'shaft', id: 'sh_in' },
    { kind: 'shaft', id: 'sh_mid' }
  ]);
  const created = store.duplicateSelection({ dx: 25, dy: 80 });

  assert.equal(created.length, 2);
  assert.equal(store.project.shafts.length, origShafts + 2);
  // S1 has 4 elements, S2 has 4 elements -> +8 cloned elements
  assert.equal(store.project.elements.length, origEls + 8);
  // mesh_1 (between g_1 on S1 and g_2 on S2) was internal to selection -> +1 cloned mesh (mesh_2 to S3 NOT cloned!)
  assert.equal(store.project.meshes.length, origMeshes + 1);

  // Verify Undo removes all cloned shafts/elements/meshes in 1 step
  store.undo();
  assert.equal(store.project.shafts.length, origShafts);
  assert.equal(store.project.elements.length, origEls);
  assert.equal(store.project.meshes.length, origMeshes);
});

test('GearboxStore duplicateSelection clones standalone element along its shaft', () => {
  const store = new GearboxStore('helical-2stage');
  const origEls = store.project.elements.length;

  store.setSelection({ kind: 'element', id: 'brg_1a' });
  const created = store.duplicateSelection({ dx: 20, dy: 0 });
  assert.equal(created.length, 1);
  assert.equal(store.project.elements.length, origEls + 1);
  const clone = store.project.elements.find((e) => e.id === created[0].id);
  assert.equal(clone.shaftId, 'sh_in');
  assert.notEqual(clone.z, 58);
});
