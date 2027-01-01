import test from 'node:test';
import assert from 'node:assert/strict';
import { GearboxStore } from '../src/model/store.js';
import { generateGearboxReportHTML } from '../src/report/system-report.js';

test('Unified Gearbox Engineering Report generates complete HTML across all 3 presets and unit systems', () => {
  for (const presetId of ['helical-2stage', 'bevel-helical', 'planetary-1stage']) {
    const store = new GearboxStore(presetId);
    const htmlMetric = generateGearboxReportHTML(store, '<svg></svg>');
    assert.ok(htmlMetric.includes('<!DOCTYPE html>'));
    assert.ok(htmlMetric.includes('Weibull L10_sys'));
    assert.ok(htmlMetric.includes('kW'));

    store.commit((proj) => { proj.meta.unitSystem = 'imperial'; }, { recordHistory: false });
    const htmlImp = generateGearboxReportHTML(store, '<svg></svg>');
    assert.ok(htmlImp.includes('US Customary'));
    assert.ok(htmlImp.includes('hp'));
  }
});
