/**
 * import-export.js — Project .csv Serialization/Deserialization & Load Spectrum .dat Import/Export.
 * Always saves dimensional inputs in canonical SI Metric units so files are unit-system portable.
 */
(function (root) {
    'use strict';

    function escapeCSV(val) {
        const s = String(val ?? '');
        return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    }

    function parseCSVLine(line) {
        const out = [];
        let cur = '', inQ = false;
        for (let i = 0; i < line.length; i++) {
            const ch = line[i];
            if (inQ) {
                if (ch === '"' && line[i + 1] === '"') { cur += '"'; i++; }
                else if (ch === '"') inQ = false;
                else cur += ch;
            } else {
                if (ch === '"') inQ = true;
                else if (ch === ',') { out.push(cur); cur = ''; }
                else cur += ch;
            }
        }
        out.push(cur);
        return out;
    }

    function exportProjectCSV(filename = 'bevel_gear_project.csv') {
        const U = root.Units;
        const rows = [['Key', 'Value', 'Unit']];
        document.querySelectorAll('[data-persist]').forEach(el => {
            const id = el.id;
            if (!id) return;
            let val, unit = '';
            if (el.type === 'checkbox') {
                val = el.checked ? 'true' : 'false';
            } else if (el.dataset.unitType && U) {
                const mv = U.readInputMetric(el, NaN);
                val = Number.isFinite(mv) ? mv : '';
                unit = U.QUANTITIES[el.dataset.unitType]?.metric?.label || '';
            } else {
                val = el.value;
            }
            rows.push([id, val, unit]);
        });

        // Include load spectrum bins if present
        if (root.BevelApp && typeof root.BevelApp.getSpectrumBins === 'function') {
            const bins = root.BevelApp.getSpectrumBins();
            bins.forEach((b, i) => {
                rows.push([`spectrum_bin_${i}`, `${b.hours};${b.n1};${b.T1}`, 'h;rpm;Nm']);
            });
        }

        const csv = rows.map(r => r.map(escapeCSV).join(',')).join('\r\n') + '\r\n';
        const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
    }

    function importProjectCSVText(text) {
        const U = root.Units;
        const lines = String(text || '').split(/\r?\n/).filter(l => l.trim().length > 0);
        const bins = [];
        let loadedCount = 0;

        for (let i = 1; i < lines.length; i++) {
            const cols = parseCSVLine(lines[i]);
            if (cols.length < 2) continue;
            const key = cols[0].trim();
            const val = cols[1].trim();
            if (key.startsWith('spectrum_bin_')) {
                const parts = val.split(';').map(Number);
                if (parts.length >= 3 && parts.every(Number.isFinite)) {
                    bins.push({ hours: parts[0], n1: parts[1], T1: parts[2] });
                }
                continue;
            }
            const el = document.getElementById(key);
            if (!el) continue;
            if (el.type === 'checkbox') {
                el.checked = val === 'true';
            } else if (el.dataset.unitType && U && val !== '') {
                U.writeInputMetric(el, parseFloat(val));
            } else {
                el.value = val;
            }
            loadedCount++;
        }

        if (bins.length > 0 && root.BevelApp && typeof root.BevelApp.setSpectrumBins === 'function') {
            root.BevelApp.setSpectrumBins(bins);
        }
        return loadedCount;
    }

    function exportProjectJSON(filename = 'bevel_gear_project.json') {
        const U = root.Units;
        const fields = {};
        document.querySelectorAll('[data-persist]').forEach(el => {
            const id = el.id;
            if (!id) return;
            if (el.type === 'checkbox') {
                fields[id] = Boolean(el.checked);
            } else if (el.dataset.unitType && U) {
                const mv = U.readInputMetric(el, NaN);
                fields[id] = Number.isFinite(mv) ? mv : '';
            } else {
                fields[id] = el.value;
            }
        });

        const bins = (root.BevelApp && typeof root.BevelApp.getSpectrumBins === 'function')
            ? root.BevelApp.getSpectrumBins()
            : [];

        const payload = {
            format: 'bevel-gear-v1',
            exportedAt: new Date().toISOString(),
            unitSystem: 'metric', // dimensional fields stored in canonical SI Metric
            fields,
            loadSpectrum: bins.map(b => ({ hours: Number(b.hours) || 0, n1: Number(b.n1) || 0, T1: Number(b.T1) || 0 }))
        };

        const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
    }

    function importProjectJSONText(text) {
        const U = root.Units;
        const parsed = JSON.parse(String(text || '{}'));
        const fieldMap = parsed.fields || parsed;
        let loadedCount = 0;

        for (const [key, val] of Object.entries(fieldMap)) {
            const el = document.getElementById(key);
            if (!el) continue;
            if (el.type === 'checkbox') {
                el.checked = Boolean(val === true || val === 'true');
            } else if (el.dataset.unitType && U && val !== '' && val !== null && val !== undefined) {
                U.writeInputMetric(el, Number(val));
            } else {
                el.value = val === null || val === undefined ? '' : String(val);
            }
            loadedCount++;
        }

        if (Array.isArray(parsed.loadSpectrum) && parsed.loadSpectrum.length > 0 && root.BevelApp && typeof root.BevelApp.setSpectrumBins === 'function') {
            root.BevelApp.setSpectrumBins(parsed.loadSpectrum);
        }
        return loadedCount;
    }

    function importProjectText(text, filename = '') {
        const trimmed = String(text || '').trim();
        if (filename.toLowerCase().endsWith('.json') || trimmed.startsWith('{')) {
            return importProjectJSONText(trimmed);
        }
        return importProjectCSVText(text);
    }

    const ImportExport = { exportProjectJSON, importProjectJSONText, importProjectText, exportProjectCSV, importProjectCSVText };
    if (typeof module !== 'undefined' && module.exports) module.exports = ImportExport;
    root.ImportExport = ImportExport;
})(typeof window !== 'undefined' ? window : globalThis);
