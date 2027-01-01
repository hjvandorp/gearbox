/**
 * units.js — Centralized Metric / US Customary unit system for Bevel & Hypoid Gear Design.
 *
 * All internal calculations (ISO 23509, ISO 17485, ISO 22849, ISO 10300-1..3, 2D/3D)
 * operate strictly in canonical SI Metric units:
 *   length: mm, pitch: module (mm), micro: µm, torque: Nm, power: kW,
 *   stress: MPa, force: N, lineload: N/mm, velocity: m/s, temp: °C,
 *   flow: L/min, viscosity: cSt (mm²/s).
 */
(function (root) {
    'use strict';

    const STORAGE_KEY = 'bevel-gear-design-unit-system';

    const MM_PER_IN = 25.4;
    const UM_PER_MIL = 25.4;
    const UM_PER_TENTH_MIL = 2.54; // 0.0001 in (ANSI/AGMA ISO 17485 inch tables)
    const NM_PER_LBFFT = 1.3558179483314004;
    const HP_PER_KW = 1.3410220895950279;
    const MPA_PER_KSI = 6.894757293168361;
    const N_PER_LBF = 4.4482216152605;
    const LBFIN_PER_NMM = MM_PER_IN / N_PER_LBF;
    const FPM_PER_MS = 60 / 0.3048;
    const LPM_PER_GPM = 3.785411784;

    const QUANTITIES = {
        length: {
            metric: { label: 'mm', html: 'mm', decimals: 3 },
            us:     { label: 'in', html: 'in', decimals: 4 },
            fromMetric: v => v / MM_PER_IN,
            toMetric:   v => v * MM_PER_IN
        },
        lengthCoarse: {
            metric: { label: 'mm', html: 'mm', decimals: 2 },
            us:     { label: 'in', html: 'in', decimals: 3 },
            fromMetric: v => v / MM_PER_IN,
            toMetric:   v => v * MM_PER_IN
        },
        pitch: {
            metric: { label: 'mm', html: 'mm', decimals: 3 },
            us:     { label: '1/in', html: '1/in', decimals: 3 },
            fromMetric: v => (v > 0 ? MM_PER_IN / v : NaN),
            toMetric:   v => (v > 0 ? MM_PER_IN / v : NaN)
        },
        micro: {
            metric: { label: 'µm', html: '&mu;m', decimals: 1 },
            us:     { label: 'mil', html: 'mil', decimals: 2 },
            fromMetric: v => v / UM_PER_MIL,
            toMetric:   v => v * UM_PER_MIL
        },
        tolMicro: {
            metric: { label: 'µm', html: '&mu;m', decimals: 1 },
            us:     { label: '0.0001 in', html: '0.0001 in', decimals: 1 },
            fromMetric: v => v / UM_PER_TENTH_MIL,
            toMetric:   v => v * UM_PER_TENTH_MIL
        },
        torque: {
            metric: { label: 'Nm', html: 'Nm', decimals: 2 },
            us:     { label: 'lbf-ft', html: 'lbf-ft', decimals: 2 },
            fromMetric: v => v / NM_PER_LBFFT,
            toMetric:   v => v * NM_PER_LBFFT
        },
        power: {
            metric: { label: 'kW', html: 'kW', decimals: 2 },
            us:     { label: 'hp', html: 'hp', decimals: 2 },
            fromMetric: v => v * HP_PER_KW,
            toMetric:   v => v / HP_PER_KW
        },
        stress: {
            metric: { label: 'MPa', html: 'MPa', decimals: 1 },
            us:     { label: 'ksi', html: 'ksi', decimals: 2 },
            fromMetric: v => v / MPA_PER_KSI,
            toMetric:   v => v * MPA_PER_KSI
        },
        force: {
            metric: { label: 'N', html: 'N', decimals: 1 },
            us:     { label: 'lbf', html: 'lbf', decimals: 1 },
            fromMetric: v => v / N_PER_LBF,
            toMetric:   v => v * N_PER_LBF
        },
        lineload: {
            metric: { label: 'N/mm', html: 'N/mm', decimals: 1 },
            us:     { label: 'lbf/in', html: 'lbf/in', decimals: 1 },
            fromMetric: v => v * LBFIN_PER_NMM,
            toMetric:   v => v / LBFIN_PER_NMM
        },
        velocity: {
            metric: { label: 'm/s', html: 'm/s', decimals: 2 },
            us:     { label: 'fpm', html: 'fpm', decimals: 1 },
            fromMetric: v => v * FPM_PER_MS,
            toMetric:   v => v / FPM_PER_MS
        },
        temp: {
            metric: { label: '°C', html: '&deg;C', decimals: 1 },
            us:     { label: '°F', html: '&deg;F', decimals: 1 },
            fromMetric: v => (v * 9) / 5 + 32,
            toMetric:   v => ((v - 32) * 5) / 9
        },
        flow: {
            metric: { label: 'L/min', html: 'L/min', decimals: 2 },
            us:     { label: 'gpm', html: 'gpm', decimals: 2 },
            fromMetric: v => v / LPM_PER_GPM,
            toMetric:   v => v * LPM_PER_GPM
        },
        viscosity: {
            metric: { label: 'cSt', html: 'cSt', decimals: 1 },
            us:     { label: 'cSt', html: 'cSt', decimals: 1 },
            fromMetric: v => v,
            toMetric:   v => v
        }
    };

    let currentSystem = 'metric';
    const listeners = [];

    function initSystem() {
        try {
            if (typeof localStorage !== 'undefined') {
                const saved = localStorage.getItem(STORAGE_KEY);
                if (saved === 'us' || saved === 'metric') currentSystem = saved;
            }
        } catch (_) { /* ignore */ }
    }
    initSystem();

    function getSystem() {
        return currentSystem;
    }

    function isUS() {
        return currentSystem === 'us';
    }

    function fromMetric(val, type) {
        if (!Number.isFinite(val)) return NaN;
        const q = QUANTITIES[type];
        if (!q || currentSystem === 'metric') return val;
        return q.fromMetric(val);
    }

    function toMetric(val, type) {
        if (!Number.isFinite(val)) return NaN;
        const q = QUANTITIES[type];
        if (!q || currentSystem === 'metric') return val;
        return q.toMetric(val);
    }

    function getLabel(type, asHtml) {
        const q = QUANTITIES[type];
        if (!q) return '';
        const info = q[currentSystem];
        return asHtml ? info.html : info.label;
    }

    function format(metricVal, type, customDecimals, withUnit) {
        if (metricVal === null || metricVal === undefined || !Number.isFinite(metricVal)) return '—';
        const q = QUANTITIES[type];
        if (!q) {
            const dec = customDecimals !== undefined ? customDecimals : 3;
            return metricVal.toFixed(dec);
        }
        const info = q[currentSystem];
        const v = currentSystem === 'metric' ? metricVal : q.fromMetric(metricVal);
        const dec = customDecimals !== undefined ? customDecimals : info.decimals;
        const numStr = v.toFixed(dec);
        return withUnit ? `${numStr} ${info.label}` : numStr;
    }

    function formatAngle(deg, decimals = 3) {
        if (!Number.isFinite(deg)) return '—';
        return `${deg.toFixed(decimals)}°`;
    }

    function formatDMS(deg) {
        if (!Number.isFinite(deg)) return '—';
        const sign = deg < 0 ? '-' : '';
        const a = Math.abs(deg);
        const d = Math.floor(a);
        const mFloat = (a - d) * 60;
        const m = Math.floor(mFloat);
        const s = Math.round((mFloat - m) * 60);
        if (s === 60) return `${sign}${d}° ${m + 1}' 00"`;
        return `${sign}${d}° ${String(m).padStart(2, '0')}' ${String(s).padStart(2, '0')}"`;
    }

    /**
     * Read a dimensional DOM <input> as canonical metric value.
     * Uses cached dataset.metricVal when display string hasn't changed to avoid round-trip drift.
     */
    function readInputMetric(idOrEl, fallback = NaN) {
        if (typeof document === 'undefined') return fallback;
        const el = typeof idOrEl === 'string' ? document.getElementById(idOrEl) : idOrEl;
        if (!el) return fallback;
        const raw = el.value.trim();
        if (raw === '') return fallback;
        const type = el.dataset.unitType;
        if (el.dataset.metricVal !== undefined && el.dataset.displayStr === raw) {
            const cached = parseFloat(el.dataset.metricVal);
            if (Number.isFinite(cached)) return cached;
        }
        const num = parseFloat(raw);
        if (!Number.isFinite(num)) return fallback;
        return type ? toMetric(num, type) : num;
    }

    /**
     * Write a canonical metric value to a dimensional DOM <input>, updating both display and cache.
     */
    function writeInputMetric(idOrEl, metricVal, customDecimals) {
        if (typeof document === 'undefined') return;
        const el = typeof idOrEl === 'string' ? document.getElementById(idOrEl) : idOrEl;
        if (!el) return;
        if (!Number.isFinite(metricVal)) {
            el.value = '';
            delete el.dataset.metricVal;
            delete el.dataset.displayStr;
            return;
        }
        const type = el.dataset.unitType;
        const q = type ? QUANTITIES[type] : null;
        const displayVal = q ? fromMetric(metricVal, type) : metricVal;
        const dec = customDecimals !== undefined
            ? customDecimals
            : (el.dataset.inputDec ? parseInt(el.dataset.inputDec, 10) : (q ? q[currentSystem].decimals + 1 : 3));
        const str = Number(displayVal.toFixed(dec)).toString();
        el.value = str;
        el.dataset.metricVal = String(metricVal);
        el.dataset.displayStr = str;
    }

    function syncUnitTags() {
        if (typeof document === 'undefined') return;
        document.querySelectorAll('[data-unit-label]').forEach(el => {
            const type = el.dataset.unitLabel;
            if (QUANTITIES[type]) {
                el.innerHTML = getLabel(type, true);
            }
        });
        document.querySelectorAll('.unit-toggle-btn').forEach(btn => {
            btn.classList.toggle('active', btn.dataset.unit === currentSystem);
        });
    }

    function setSystem(newSystem) {
        if (newSystem !== 'metric' && newSystem !== 'us') return;
        if (newSystem === currentSystem) {
            syncUnitTags();
            return;
        }
        // Snapshot all dimensional inputs in canonical metric BEFORE switching
        const snapshots = [];
        if (typeof document !== 'undefined') {
            document.querySelectorAll('input[data-unit-type]').forEach(el => {
                const mv = readInputMetric(el, NaN);
                if (Number.isFinite(mv)) snapshots.push([el, mv]);
            });
        }
        currentSystem = newSystem;
        try {
            if (typeof localStorage !== 'undefined') {
                localStorage.setItem(STORAGE_KEY, currentSystem);
            }
        } catch (_) { /* ignore */ }

        // Restore in new system
        snapshots.forEach(([el, mv]) => writeInputMetric(el, mv));
        syncUnitTags();
        listeners.forEach(fn => {
            try { fn(currentSystem); } catch (e) { console.error(e); }
        });
    }

    function onChange(fn) {
        if (typeof fn === 'function') listeners.push(fn);
    }

    const Units = {
        QUANTITIES,
        getSystem,
        setSystem,
        isUS,
        fromMetric,
        toMetric,
        getLabel,
        format,
        formatAngle,
        formatDMS,
        readInputMetric,
        writeInputMetric,
        syncUnitTags,
        onChange
    };

    if (typeof module !== 'undefined' && module.exports) {
        module.exports = Units;
    }
    root.Units = Units;
})(typeof window !== 'undefined' ? window : globalThis);
