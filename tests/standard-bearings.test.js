import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const DB_PATH = path.resolve('public/calculators/bearing/data/standard-bearings.json');

test('standard-bearings.json contains manufacturer-neutral ISO/DIN/ABMA boundary dimensions only', () => {
  const rawText = fs.readFileSync(DB_PATH, 'utf8');
  assert.ok(!/skf/i.test(rawText), 'standard-bearings.json must not contain any mention of SKF');

  const db = JSON.parse(rawText);
  assert.ok(db.count >= 2000, `Expected >= 2000 standard bearings, got ${db.count}`);
  assert.equal(db.bearings.length, db.count);

  const forbiddenKeys = ['C', 'C0', 'Pu', 'nRef', 'nLim', 'mass', 'sec', 'f0', 'e', 'Y', 'Y0'];
  const allowedKeys = new Set(['des', 'cls', 'sub', 'arr', 'd', 'D', 'B', 'alphaDeg']);

  for (const b of db.bearings) {
    assert.ok(b.des && typeof b.des === 'string', 'Missing designation');
    assert.ok(b.d > 0 && b.D > b.d && b.B > 0, `Invalid boundary dimensions for ${b.des}`);
    for (const k of Object.keys(b)) {
      assert.ok(allowedKeys.has(k), `Unexpected key "${k}" in ${b.des}`);
      assert.ok(!forbiddenKeys.includes(k), `Manufacturer-specific key "${k}" must not exist in ${b.des}`);
    }
  }
});

test('standard-bearings.json spot-checks match ISO 15 / ISO 104 / ISO 355 / DIN standard dimensions', () => {
  const db = JSON.parse(fs.readFileSync(DB_PATH, 'utf8'));
  const find = (des) => db.bearings.find((b) => b.des === des);

  const b6208 = find('6208');
  assert.ok(b6208, '6208 present');
  assert.equal(b6208.d, 40);
  assert.equal(b6208.D, 80);
  assert.equal(b6208.B, 18);

  const b30210 = find('30210');
  assert.ok(b30210, '30210 present');
  assert.equal(b30210.d, 50);
  assert.equal(b30210.D, 90);
  assert.equal(b30210.B, 21.75);

  const bT7FC = find('T7FC 075');
  assert.ok(bT7FC, 'T7FC 075 present');
  assert.equal(bT7FC.d, 75);
  assert.equal(bT7FC.D, 150);
  assert.equal(bT7FC.B, 42);
  assert.ok(bT7FC.alphaDeg > 28 && bT7FC.alphaDeg < 33, `T7FC 075 steep contact angle expected ~30°, got ${bT7FC.alphaDeg}`);

  const bNU210 = find('NU 210');
  assert.ok(bNU210, 'NU 210 present');
  assert.equal(bNU210.d, 50);
  assert.equal(bNU210.D, 90);
  assert.equal(bNU210.B, 20);

  const b22210 = find('22210');
  assert.ok(b22210, '22210 present');
  assert.equal(b22210.d, 50);
  assert.equal(b22210.D, 90);
  assert.equal(b22210.B, 23);

  const b51108 = find('51108');
  assert.ok(b51108, '51108 present');
  assert.equal(b51108.d, 40);
  assert.equal(b51108.D, 60);
  assert.equal(b51108.B, 13);
});
