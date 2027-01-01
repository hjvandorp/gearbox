import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const IO_SCRIPT_PATH = path.resolve('public/calculators/bearing/js/import-export.js');

function loadBearingIO() {
  const sandbox = { console, Date, JSON, Math, Set, Map, Array, Object, Number, String, Boolean };
  sandbox.globalThis = sandbox;
  vm.runInNewContext(fs.readFileSync(IO_SCRIPT_PATH, 'utf8'), sandbox, { filename: 'import-export.js' });
  return sandbox.BearingIO;
}

test('custom-bearings.json serializes 1 bearing cleanly and round-trips with full internal fields', () => {
  const io = loadBearingIO();
  const one = {
    des: 'Custom 6208-HP',
    cls: 'radial_ball',
    sub: 'deep_groove',
    arr: 'single',
    rows: 1,
    d: 40,
    D: 80,
    B: 18,
    alphaDeg: 0,
    fields: { 'bore-d': 40, 'od-D': 80, 'width-B': 18, Dw: 12.7, Z: 9 }
  };

  const json = io.serializeCustomCatalog([one]);
  const parsed = io.parseCustomCatalogJSON(json);
  assert.equal(parsed.length, 1);
  assert.equal(parsed[0].des, 'Custom 6208-HP');
  assert.equal(parsed[0].fields.Dw, 12.7);
});

test('mergeCustomBearings detects exact duplicates, skips or overwrites conflicts, and supports keep_both', () => {
  const io = loadBearingIO();
  const existing = [
    { des: 'My-TRB-50', cls: 'radial_roller', sub: 'tapered', arr: 'single', rows: 1, d: 50, D: 90, B: 22, alphaDeg: 16 },
    { des: 'My-DGBB-40', cls: 'radial_ball', sub: 'deep_groove', arr: 'single', rows: 1, d: 40, D: 80, B: 18, alphaDeg: 0 }
  ];

  const incoming = [
    // Exact duplicate
    { des: 'My-DGBB-40', cls: 'radial_ball', sub: 'deep_groove', arr: 'single', rows: 1, d: 40, D: 80, B: 18, alphaDeg: 0 },
    // Conflict (same designation, different width)
    { des: 'My-TRB-50', cls: 'radial_roller', sub: 'tapered', arr: 'single', rows: 1, d: 50, D: 90, B: 25, alphaDeg: 18 },
    // Brand new bearing
    { des: 'My-CRB-60', cls: 'radial_roller', sub: 'cylindrical', arr: 'single', rows: 1, d: 60, D: 110, B: 22, alphaDeg: 0 }
  ];

  const analysis = io.analyzeImportConflicts(existing, incoming);
  assert.deepEqual({ ...analysis }, { fresh: 1, exactDuplicates: 1, conflicts: 1 });

  // Policy: skip conflicts
  const skipped = io.mergeCustomBearings(existing, incoming, 'skip');
  assert.equal(skipped.bearings.length, 3);
  assert.equal(skipped.stats.added, 1);
  assert.equal(skipped.stats.skippedIdentical, 1);
  assert.equal(skipped.stats.skippedConflict, 1);
  assert.equal(skipped.bearings.find((b) => b.des === 'My-TRB-50').B, 22);

  // Policy: overwrite conflicts
  const overwritten = io.mergeCustomBearings(existing, incoming, 'overwrite');
  assert.equal(overwritten.bearings.length, 3);
  assert.equal(overwritten.stats.overwritten, 1);
  assert.equal(overwritten.bearings.find((b) => b.des === 'My-TRB-50').B, 25);

  // Policy: keep_both
  const keptBoth = io.mergeCustomBearings(existing, incoming, 'keep_both');
  assert.equal(keptBoth.bearings.length, 4);
  assert.equal(keptBoth.stats.renamed, 1);
  assert.ok(keptBoth.bearings.some((b) => b.des === 'My-TRB-50 (2)'));
});

test('removeCustomBearing removes matching designation without affecting others', () => {
  const io = loadBearingIO();
  const list = [
    { des: 'B-One', cls: 'radial_ball', sub: 'deep_groove', arr: 'single', rows: 1, d: 30, D: 62, B: 16 },
    { des: 'B-Two', cls: 'radial_ball', sub: 'deep_groove', arr: 'single', rows: 1, d: 35, D: 72, B: 17 }
  ];
  const after = io.removeCustomBearing(list, 'b-one');
  assert.equal(after.length, 1);
  assert.equal(after[0].des, 'B-Two');
});
