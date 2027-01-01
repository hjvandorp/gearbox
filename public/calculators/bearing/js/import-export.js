/**
 * import-export.js — Custom Bearing Catalog (custom-bearings.json) Engine & I/O.
 *
 * Replaces legacy bearing CSV import/export with a unified custom-bearings.json catalog:
 *   - Browser / GitHub Pages: persists active session catalog in localStorage and exports
 *     custom-bearings.json to the user's Downloads folder.
 *   - Desktop (Tauri): automatically reads/writes custom-bearings.json in the app data directory.
 *   - Always checks for duplicates on save & import (never silently destroys existing catalog).
 */
(function (root) {
  'use strict';

  const STORAGE_KEY = 'gbx_custom_bearings_v1';
  const FORMAT_ID = 'gbx-custom-bearings-v1';

  function isTauriDesktop() {
    return typeof window !== 'undefined' && Boolean(window.__TAURI_INTERNALS__ || window.__TAURI__);
  }

  function normDes(des) {
    return String(des || '').trim().toLowerCase().replace(/\s+/g, ' ');
  }

  function recordsIdentical(a, b) {
    if (!a || !b) return false;
    if (normDes(a.des) !== normDes(b.des)) return false;
    if (a.cls !== b.cls || a.sub !== b.sub || a.arr !== b.arr) return false;
    if (Math.abs((Number(a.d) || 0) - (Number(b.d) || 0)) > 1e-4) return false;
    if (Math.abs((Number(a.D) || 0) - (Number(b.D) || 0)) > 1e-4) return false;
    if (Math.abs((Number(a.B) || 0) - (Number(b.B) || 0)) > 1e-4) return false;
    if (Math.abs((Number(a.alphaDeg) || 0) - (Number(b.alphaDeg) || 0)) > 1e-3) return false;
    const fa = a.fields || {};
    const fb = b.fields || {};
    const keys = new Set([...Object.keys(fa), ...Object.keys(fb)]);
    for (const k of keys) {
      if (String(fa[k] ?? '') !== String(fb[k] ?? '')) return false;
    }
    return true;
  }

  function makeUniqueDesignation(baseDes, existingList) {
    const used = new Set(existingList.map((b) => normDes(b.des)));
    let n = 2;
    let candidate = `${baseDes} (${n})`;
    while (used.has(normDes(candidate))) {
      n += 1;
      candidate = `${baseDes} (${n})`;
    }
    return candidate;
  }

  function validateRecord(rec) {
    if (!rec || typeof rec !== 'object') return null;
    const des = String(rec.des || '').trim();
    const d = Number(rec.d);
    const D = Number(rec.D);
    const B = Number(rec.B);
    if (!des || !Number.isFinite(d) || !Number.isFinite(D) || !Number.isFinite(B)) return null;
    if (d <= 0 || D <= d || B <= 0) return null;
    const out = {
      des,
      cls: String(rec.cls || 'radial_ball'),
      sub: String(rec.sub || 'deep_groove'),
      arr: String(rec.arr || 'single'),
      rows: Math.max(1, Math.round(Number(rec.rows) || 1)),
      d,
      D,
      B
    };
    if (Number.isFinite(Number(rec.alphaDeg))) out.alphaDeg = Number(rec.alphaDeg);
    if (rec.fields && typeof rec.fields === 'object') out.fields = { ...rec.fields };
    return out;
  }

  function parseCustomCatalogJSON(text) {
    const parsed = JSON.parse(String(text || ''));
    const arr = Array.isArray(parsed) ? parsed : (Array.isArray(parsed?.bearings) ? parsed.bearings : null);
    if (!arr) throw new Error('Invalid custom-bearings.json format (expected { bearings: [...] }).');
    const valid = [];
    for (const item of arr) {
      const clean = validateRecord(item);
      if (clean) valid.push(clean);
    }
    return valid;
  }

  function serializeCustomCatalog(bearings) {
    const list = (bearings || []).map(validateRecord).filter(Boolean);
    return JSON.stringify({
      format: FORMAT_ID,
      updatedAt: new Date().toISOString(),
      count: list.length,
      bearings: list
    }, null, 2) + '\n';
  }

  /**
   * Pure merge of incoming bearings into an existing custom catalog with duplicate detection.
   * conflictPolicy: 'skip' | 'overwrite' | 'keep_both'
   */
  function mergeCustomBearings(existing, incoming, conflictPolicy = 'skip') {
    const result = (existing || []).map((b) => ({ ...b, fields: b.fields ? { ...b.fields } : undefined }));
    let added = 0;
    let skippedIdentical = 0;
    let skippedConflict = 0;
    let overwritten = 0;
    let renamed = 0;

    for (const raw of incoming || []) {
      const rec = validateRecord(raw);
      if (!rec) continue;
      const idx = result.findIndex((x) => normDes(x.des) === normDes(rec.des));
      if (idx < 0) {
        result.push(rec);
        added += 1;
      } else if (recordsIdentical(result[idx], rec)) {
        skippedIdentical += 1;
      } else if (conflictPolicy === 'overwrite') {
        result[idx] = rec;
        overwritten += 1;
      } else if (conflictPolicy === 'keep_both') {
        const uniqueDes = makeUniqueDesignation(rec.des, result);
        const copy = { ...rec, des: uniqueDes };
        if (copy.fields) copy.fields = { ...copy.fields, 'project-name': uniqueDes };
        result.push(copy);
        renamed += 1;
      } else {
        skippedConflict += 1;
      }
    }

    return {
      bearings: result,
      stats: { added, skippedIdentical, skippedConflict, overwritten, renamed }
    };
  }

  function analyzeImportConflicts(existing, incoming) {
    let exactDuplicates = 0;
    let conflicts = 0;
    let fresh = 0;
    const seenIncoming = new Set();

    for (const raw of incoming || []) {
      const rec = validateRecord(raw);
      if (!rec) continue;
      const key = normDes(rec.des);
      const match = (existing || []).find((x) => normDes(x.des) === key);
      if (!match && !seenIncoming.has(key)) {
        fresh += 1;
      } else if (match && recordsIdentical(match, rec)) {
        exactDuplicates += 1;
      } else {
        conflicts += 1;
      }
      seenIncoming.add(key);
    }
    return { fresh, exactDuplicates, conflicts };
  }

  function removeCustomBearing(existing, des) {
    const target = normDes(des);
    return (existing || []).filter((b) => normDes(b.des) !== target);
  }

  // ---- Runtime Storage (localStorage in Browser; Tauri AppData FS on Desktop) ----

  let _catalog = [];
  let _loaded = false;
  const _listeners = new Set();

  function notifyChange() {
    for (const fn of _listeners) {
      try { fn(_catalog); } catch (_) { /* ignore */ }
    }
  }

  function readLocalStorage() {
    try {
      if (typeof localStorage === 'undefined') return [];
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return [];
      return parseCustomCatalogJSON(raw);
    } catch (_) {
      return [];
    }
  }

  function writeLocalStorage(list) {
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(STORAGE_KEY, serializeCustomCatalog(list));
      }
    } catch (_) { /* quota or private mode */ }
  }

  async function tryTauriRead() {
    if (!isTauriDesktop()) return null;
    try {
      const fsApi = window.__TAURI__?.fs;
      if (fsApi?.readTextFile && fsApi?.BaseDirectory) {
        const text = await fsApi.readTextFile('custom-bearings.json', { baseDir: fsApi.BaseDirectory.AppData });
        return parseCustomCatalogJSON(text);
      }
    } catch (_) {
      return null;
    }
    return null;
  }

  async function tryTauriWrite(list) {
    if (!isTauriDesktop()) return false;
    try {
      const fsApi = window.__TAURI__?.fs;
      if (fsApi?.writeTextFile && fsApi?.BaseDirectory) {
        if (fsApi.mkdir) {
          await fsApi.mkdir('', { baseDir: fsApi.BaseDirectory.AppData, recursive: true }).catch(() => {});
        }
        await fsApi.writeTextFile('custom-bearings.json', serializeCustomCatalog(list), {
          baseDir: fsApi.BaseDirectory.AppData
        });
        return true;
      }
    } catch (_) {
      return false;
    }
    return false;
  }

  async function ensureLoaded() {
    if (_loaded) return _catalog;
    const diskList = await tryTauriRead();
    _catalog = diskList !== null ? diskList : readLocalStorage();
    _loaded = true;
    return _catalog;
  }

  async function setCatalog(list) {
    _catalog = (list || []).map(validateRecord).filter(Boolean);
    _loaded = true;
    writeLocalStorage(_catalog);
    await tryTauriWrite(_catalog);
    notifyChange();
    return _catalog;
  }

  // ---- DOM Capture & Restore for Current Bearing ----

  function captureCurrentBearing() {
    const U = root.Units;
    const fields = {};
    document.querySelectorAll('[data-persist]').forEach((el) => {
      const id = el.id;
      if (!id) return;
      if (el.type === 'checkbox') {
        fields[id] = el.checked;
      } else if (el.dataset.unitType && U?.readInputMetric) {
        const mv = U.readInputMetric(el, NaN);
        if (Number.isFinite(mv)) fields[id] = mv;
      } else {
        fields[id] = el.value;
      }
    });

    const getMetric = (id, fallback) => {
      const el = document.getElementById(id);
      if (!el) return fallback;
      if (el.dataset.unitType && U?.readInputMetric) return U.readInputMetric(el, fallback);
      const v = parseFloat(el.value);
      return Number.isFinite(v) ? v : fallback;
    };

    const desRaw = (document.getElementById('project-name')?.value || '').trim();
    const des = desRaw || `Custom ${getMetric('bore-d', 40)}x${getMetric('od-D', 80)}x${getMetric('width-B', 18)}`;

    return validateRecord({
      des,
      cls: document.getElementById('bearing-class')?.value || 'radial_ball',
      sub: document.getElementById('bearing-subtype')?.value || 'deep_groove',
      arr: document.getElementById('bearing-arrangement')?.value || 'single',
      rows: parseInt(document.getElementById('rows-i')?.value, 10) || 1,
      d: getMetric('bore-d', 40),
      D: getMetric('od-D', 80),
      B: getMetric('width-B', 18),
      alphaDeg: getMetric('alpha-deg', 0),
      fields
    });
  }

  function applyCustomBearingToForm(rec) {
    if (!rec) return;
    const U = root.Units;
    const fields = rec.fields || {};

    // 1. Set classification selects in order so dependent dropdowns populate
    const setSelect = (id, val) => {
      const el = document.getElementById(id);
      if (el && val !== undefined && Array.from(el.options).some((o) => o.value === String(val))) {
        el.value = String(val);
        el.dispatchEvent(new Event('change', { bubbles: true }));
      }
    };

    setSelect('bearing-class', fields['bearing-class'] || rec.cls);
    setTimeout(() => {
      setSelect('bearing-subtype', fields['bearing-subtype'] || rec.sub);
      setSelect('bearing-arrangement', fields['bearing-arrangement'] || rec.arr);

      if (Object.keys(fields).length > 0) {
        document.querySelectorAll('[data-persist]').forEach((el) => {
          const id = el.id;
          if (!id || fields[id] === undefined) return;
          if (id === 'bearing-class' || id === 'bearing-subtype' || id === 'bearing-arrangement') return;
          const val = fields[id];
          if (el.type === 'checkbox') {
            el.checked = Boolean(val);
          } else if (el.dataset.unitType && U?.writeInputMetric && typeof val === 'number') {
            U.writeInputMetric(el, val);
          } else {
            el.value = String(val);
          }
        });
      } else {
        // Minimal custom record (no fields map): populate envelope & let calculator estimate internal geometry
        const setM = (id, val) => {
          const el = document.getElementById(id);
          if (!el || !Number.isFinite(Number(val))) return;
          if (el.dataset.unitType && U?.writeInputMetric) U.writeInputMetric(el, Number(val));
          else el.value = String(val);
        };
        if (document.getElementById('project-name')) document.getElementById('project-name').value = rec.des;
        if (document.getElementById('rows-i')) document.getElementById('rows-i').value = String(rec.rows || 1);
        setM('bore-d', rec.d);
        setM('od-D', rec.D);
        setM('width-B', rec.B);
        if (Number.isFinite(rec.alphaDeg) && document.getElementById('alpha-deg')) {
          document.getElementById('alpha-deg').value = String(rec.alphaDeg);
        }
      }

      if (root.BearingApp?.calculateAll) root.BearingApp.calculateAll();
    }, 30);
  }

  function downloadCustomCatalogJSON(list, filename = 'custom-bearings.json') {
    const json = serializeCustomCatalog(list);
    const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }

  /**
   * Save current bearing into the Custom Catalog (with duplicate prompt).
   */
  async function saveCurrentBearingToCatalog() {
    await ensureLoaded();
    const rec = captureCurrentBearing();
    if (!rec) {
      alert('Cannot save bearing: please check that bore d, outside diameter D > d, and width B > 0 are valid.');
      return null;
    }

    const existingIdx = _catalog.findIndex((b) => normDes(b.des) === normDes(rec.des));
    let policy = 'overwrite';
    if (existingIdx >= 0) {
      if (recordsIdentical(_catalog[existingIdx], rec)) {
        return { action: 'unchanged', record: rec, count: _catalog.length };
      }
      const overwrite = confirm(
        `"${rec.des}" already exists in your Custom Catalog with different parameters.\n\n` +
        `Click OK to update it, or Cancel to save as a new copy.`
      );
      policy = overwrite ? 'overwrite' : 'keep_both';
    }

    const merged = mergeCustomBearings(_catalog, [rec], policy);
    await setCatalog(merged.bearings);
    const savedRec = policy === 'keep_both' ? merged.bearings[merged.bearings.length - 1] : rec;
    return {
      action: existingIdx >= 0 ? (policy === 'overwrite' ? 'updated' : 'copied') : 'added',
      record: savedRec,
      count: _catalog.length
    };
  }

  /**
   * Export custom-bearings.json:
   *  - If custom catalog is empty, exports a 1-bearing custom-bearings.json for the current bearing.
   *  - If custom catalog has bearings loaded, appends/updates the current bearing and exports all.
   */
  async function exportCustomBearingsFile() {
    await ensureLoaded();
    const current = captureCurrentBearing();
    let exportList = [..._catalog];

    if (current) {
      if (exportList.length === 0) {
        exportList = [current];
        await setCatalog(exportList);
      } else {
        const idx = exportList.findIndex((b) => normDes(b.des) === normDes(current.des));
        let policy = 'overwrite';
        if (idx >= 0 && !recordsIdentical(exportList[idx], current)) {
          const overwrite = confirm(
            `"${current.des}" is already in your Custom Catalog with different parameters.\n\n` +
            `Click OK to update it before exporting, or Cancel to append as a new copy.`
          );
          policy = overwrite ? 'overwrite' : 'keep_both';
        }
        const merged = mergeCustomBearings(exportList, [current], policy);
        exportList = merged.bearings;
        await setCatalog(exportList);
      }
    }

    if (exportList.length === 0) {
      alert('No valid bearing to export.');
      return;
    }

    // Always download custom-bearings.json (Downloads folder in browser; portable backup on desktop)
    downloadCustomCatalogJSON(exportList, 'custom-bearings.json');
  }

  /**
   * Import custom-bearings.json and merge with duplicate detection.
   */
  async function importCustomBearingsJSON(text) {
    await ensureLoaded();
    const incoming = parseCustomCatalogJSON(text);
    if (incoming.length === 0) {
      throw new Error('No valid bearings found in custom-bearings.json.');
    }

    const preview = analyzeImportConflicts(_catalog, incoming);
    let policy = 'skip';
    if (preview.conflicts > 0) {
      const overwrite = confirm(
        `Importing ${incoming.length} bearing(s):\n` +
        `• ${preview.fresh} new\n` +
        `• ${preview.exactDuplicates} identical (will be skipped)\n` +
        `• ${preview.conflicts} matching designation(s) with different parameters\n\n` +
        `Click OK to overwrite conflicting entries, or Cancel to skip conflicts and keep your existing entries.`
      );
      policy = overwrite ? 'overwrite' : 'skip';
    }

    const merged = mergeCustomBearings(_catalog, incoming, policy);
    await setCatalog(merged.bearings);
    return { incoming, stats: merged.stats, total: merged.bearings.length };
  }

  async function removeFromCatalog(des) {
    await ensureLoaded();
    const next = removeCustomBearing(_catalog, des);
    await setCatalog(next);
    return next.length;
  }

  root.BearingIO = {
    isTauriDesktop,
    parseCustomCatalogJSON,
    serializeCustomCatalog,
    mergeCustomBearings,
    analyzeImportConflicts,
    removeCustomBearing,
    ensureLoaded,
    getCatalog: () => _catalog,
    onChange: (fn) => { _listeners.add(fn); return () => _listeners.delete(fn); },
    captureCurrentBearing,
    applyCustomBearingToForm,
    saveCurrentBearingToCatalog,
    exportCustomBearingsFile,
    importCustomBearingsJSON,
    removeFromCatalog,
    downloadCustomCatalogJSON
  };
})(typeof window !== 'undefined' ? window : globalThis);
