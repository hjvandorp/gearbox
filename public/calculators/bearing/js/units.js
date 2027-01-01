/**
 * units.js — Centralized Metric (SI) / US Customary unit system for Bearing Design & Rating.
 *
 * All internal calculations (Hertz, ISO 76, ISO 281, ISO/TR 1281, ISO/TS 16281, 2D/3D)
 * operate strictly in canonical SI Metric units:
 *   length: mm, micro: µm, force: N, forceKN: kN (stored internally as N),
 *   stress: MPa, angle: deg, speed: rpm, lifeRev: 10^6 rev, lifeHr: h.
 */
(function (root) {
    'use strict';

    const STORAGE_KEY = 'bearing-design-unit-system';

    const MM_PER_IN = 25.4;
    const UM_PER_MIL = 25.4;
    const N_PER_LBF = 4.4482216152605;
    const N_PER_KIP = 4448.2216152605;
    const MPA_PER_KSI = 6.894757293168361;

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
        micro: {
            metric: { label: 'µm', html: '&mu;m', decimals: 1 },
            us:     { label: 'mil', html: 'mil', decimals: 2 },
            fromMetric: v => v / UM_PER_MIL,
            toMetric:   v => v * UM_PER_MIL
        },
        force: {
            metric: { label: 'N', html: 'N', decimals: 0 },
            us:     { label: 'lbf', html: 'lbf', decimals: 1 },
            fromMetric: v => v / N_PER_LBF,
            toMetric:   v => v * N_PER_LBF
        },
        forceKN: {
            // Canonical value is in N; displayed as kN in Metric and lbf (or kip) in US
            metric: { label: 'kN', html: 'kN', decimals: 2 },
            us:     { label: 'lbf', html: 'lbf', decimals: 0 },
            fromMetric: v => v / N_PER_LBF,
            toMetric:   v => v * N_PER_LBF,
            metricScale: 0.001 // N -> kN for metric display
        },
        forceKip: {
            metric: { label: 'kN', html: 'kN', decimals: 2 },
            us:     { label: 'kip', html: 'kip', decimals: 2 },
            fromMetric: v => v / N_PER_KIP,
            toMetric:   v => v * N_PER_KIP,
            metricScale: 0.001
        },
        stress: {
            metric: { label: 'MPa', html: 'MPa', decimals: 0 },
            us:     { label: 'ksi', html: 'ksi', decimals: 1 },
            fromMetric: v => v / MPA_PER_KSI,
            toMetric:   v => v * MPA_PER_KSI
        },
        curvature: {
            metric: { label: '1/mm', html: 'mm<sup>-1</sup>', decimals: 4 },
            us:     { label: '1/in', html: 'in<sup>-1</sup>', decimals: 3 },
            fromMetric: v => v * MM_PER_IN,
            toMetric:   v => v / MM_PER_IN
        },
        stiffnessPoint: {
            // N / mm^(3/2) -> lbf / in^(3/2)
            metric: { label: 'N/mm^1.5', html: 'N/mm<sup>3/2</sup>', decimals: 0 },
            us:     { label: 'lbf/in^1.5', html: 'lbf/in<sup>3/2</sup>', decimals: 0 },
            fromMetric: v => (v / N_PER_LBF) * Math.pow(MM_PER_IN, 1.5),
            toMetric:   v => (v * N_PER_LBF) / Math.pow(MM_PER_IN, 1.5)
        },
        stiffnessLine: {
            // N / mm^(10/9) -> lbf / in^(10/9)
            metric: { label: 'N/mm^(10/9)', html: 'N/mm<sup>10/9</sup>', decimals: 0 },
            us:     { label: 'lbf/in^(10/9)', html: 'lbf/in<sup>10/9</sup>', decimals: 0 },
            fromMetric: v => (v / N_PER_LBF) * Math.pow(MM_PER_IN, 10 / 9),
            toMetric:   v => (v * N_PER_LBF) / Math.pow(MM_PER_IN, 10 / 9)
        }
    };

    let currentSystem = 'metric';
    try {
        const saved = localStorage.getItem(STORAGE_KEY);
        if (saved === 'us' || saved === 'metric') currentSystem = saved;
    } catch (_) { /* ignore storage restrictions */ }

    const listeners = [];

    function getSystem() { return currentSystem; }
    function isUS() { return currentSystem === 'us'; }

    function toDisplay(valMetric, qty) {
        if (!Number.isFinite(valMetric)) return NaN;
        const q = QUANTITIES[qty];
        if (!q) return valMetric;
        if (currentSystem === 'us') return q.fromMetric(valMetric);
        return q.metricScale ? valMetric * q.metricScale : valMetric;
    }

    function toMetric(valDisplay, qty) {
        if (!Number.isFinite(valDisplay)) return NaN;
        const q = QUANTITIES[qty];
        if (!q) return valDisplay;
        if (currentSystem === 'us') return q.toMetric(valDisplay);
        return q.metricScale ? valDisplay / q.metricScale : valDisplay;
    }

    function label(qty, useHtml = false) {
        const q = QUANTITIES[qty];
        if (!q) return '';
        const info = q[currentSystem];
        return useHtml ? info.html : info.label;
    }

    function fmt(valMetric, qty, decimalsOverride) {
        if (!Number.isFinite(valMetric)) return '—';
        const q = QUANTITIES[qty];
        const v = toDisplay(valMetric, qty);
        const dec = Number.isInteger(decimalsOverride)
            ? decimalsOverride
            : (q ? q[currentSystem].decimals : 3);
        return v.toFixed(dec);
    }

    function fmtWithUnit(valMetric, qty, decimalsOverride, useHtml = false) {
        if (!Number.isFinite(valMetric)) return '—';
        return `${fmt(valMetric, qty, decimalsOverride)} ${label(qty, useHtml)}`;
    }

    function readInputMetric(el, fallback = 0) {
        if (!el) return fallback;
        const raw = parseFloat(el.value);
        if (!Number.isFinite(raw)) return fallback;
        const qty = el.dataset.unitType;
        return qty ? toMetric(raw, qty) : raw;
    }

    function writeInputMetric(el, valMetric, decimalsOverride) {
        if (!el) return;
        if (!Number.isFinite(valMetric)) { el.value = ''; return; }
        const qty = el.dataset.unitType;
        if (!qty) {
            el.value = Number.isInteger(decimalsOverride) ? valMetric.toFixed(decimalsOverride) : String(valMetric);
            return;
        }
        const q = QUANTITIES[qty];
        const disp = toDisplay(valMetric, qty);
        const dec = Number.isInteger(decimalsOverride)
            ? decimalsOverride
            : (q ? q[currentSystem].decimals : 3);
        el.value = parseFloat(disp.toFixed(dec)).toString();
    }

    function setSystem(sys) {
        if (sys !== 'metric' && sys !== 'us') return;
        if (sys === currentSystem) {
            updateAllLabels();
            return;
        }
        // Snapshot all metric values before switching
        const inputs = Array.from(document.querySelectorAll('input[data-unit-type]'));
        const snapshot = inputs.map(el => ({
            el,
            metricVal: readInputMetric(el, NaN)
        }));

        currentSystem = sys;
        try { localStorage.setItem(STORAGE_KEY, sys); } catch (_) { /* ignore */ }

        snapshot.forEach(({ el, metricVal }) => {
            if (Number.isFinite(metricVal)) {
                writeInputMetric(el, metricVal);
            }
        });

        updateAllLabels();
        listeners.forEach(fn => { try { fn(sys); } catch (e) { console.error(e); } });
    }

    function updateAllLabels() {
        document.querySelectorAll('[data-unit-label]').forEach(el => {
            const qty = el.dataset.unitLabel;
            el.innerHTML = label(qty, true);
        });
        document.querySelectorAll('.unit-toggle-btn').forEach(btn => {
            const active = btn.dataset.unit === currentSystem;
            btn.classList.toggle('active', active);
            btn.setAttribute('aria-pressed', active ? 'true' : 'false');
        });
    }

    function onChange(fn) {
        if (typeof fn === 'function') listeners.push(fn);
    }

    root.Units = {
        QUANTITIES,
        MM_PER_IN,
        N_PER_LBF,
        MPA_PER_KSI,
        getSystem,
        isUS,
        setSystem,
        toDisplay,
        toMetric,
        label,
        fmt,
        fmtWithUnit,
        readInputMetric,
        writeInputMetric,
        updateAllLabels,
        onChange
    };
})(typeof window !== 'undefined' ? window : globalThis);
