/**
 * load-spectrum.js — Variable-Load Service Life (Palmgren-Miner) for Bevel Gears
 * using ISO 10300-2 (ZNT) and ISO 10300-3 (YNT) S-N curves.
 *
 * Supports `.dat` 3-column tab/whitespace load spectrum bins:
 *   [duration_hours, speed_rpm_pinion, torque_Nm_pinion]
 */
(function (root) {
    'use strict';

    function getSNParams(materialClass, mode) {
        // mode: 'pitting' or 'bending'
        if (mode === 'pitting') {
            if (['GG', 'NT', 'NV'].includes(materialClass)) {
                const Zs = materialClass === 'NV' ? 1.1 : 1.3;
                const N_stat = 1e5, N_knee = 2e6;
                const m1 = Math.log10(N_knee / N_stat) / Math.log10(Zs);
                const m2 = Math.log10(1e10 / N_knee) / Math.log10(1 / 0.85);
                return { N_knee, m1, m2 };
            }
            const N_stat = 1e5, N_knee = 5e7, Zs = 1.6;
            const m1 = Math.log10(N_knee / N_stat) / Math.log10(Zs);
            const m2 = Math.log10(1e10 / N_knee) / Math.log10(1 / 0.85);
            return { N_knee, m1, m2 };
        }
        // bending
        const N_knee = 3e6;
        let N_stat = 1e3, Ys = 2.5;
        if (['V', 'GGG', 'GTS'].includes(materialClass)) { N_stat = 1e4; Ys = 2.5; }
        else if (['Eh', 'IF'].includes(materialClass)) { N_stat = 1e3; Ys = 2.5; }
        else if (materialClass === 'NV') { N_stat = 1e3; Ys = 1.1; }
        else { N_stat = 1e3; Ys = 1.6; }
        const m1 = Math.log10(N_knee / N_stat) / Math.log10(Ys);
        const m2 = Math.log10(1e10 / N_knee) / Math.log10(1 / 0.85);
        return { N_knee, m1, m2 };
    }

    function allowableCycles(stress, sigmaEndurance, params) {
        if (stress <= 0 || sigmaEndurance <= 0) return Infinity;
        const ratio = stress / sigmaEndurance;
        if (ratio >= 1.0) {
            return params.N_knee * Math.pow(1 / ratio, params.m1);
        }
        // Extended life slope below endurance knee (0.85 at 1e10)
        if (ratio <= 0.5) return Infinity;
        return params.N_knee * Math.pow(1 / ratio, params.m2);
    }

    /**
     * Evaluates cumulative damage U, expected lifetime hours, and equivalent safety factor S
     * across a list of bins: [{ hours, n1, T1 }, ...]
     * evalBinFn(bin) must return { sigmaH, sigmaHP1_end, sigmaHP2_end, sigmaF1, sigmaF2, sigmaFP1_end, sigmaFP2_end }
     * where *_end are permissible stresses evaluated at ZNT = 1.0 / YNT = 1.0.
     */
    function evaluateLoadSpectrum(bins, u, mat1, mat2, evalBinFn) {
        const validBins = (bins || []).filter(b => b.hours > 0 && Math.abs(b.n1) > 0);
        const totalHours = validBins.reduce((acc, b) => acc + b.hours, 0);
        if (validBins.length === 0 || totalHours <= 0) return null;

        const evaluated = validBins.map(b => {
            const r = evalBinFn(b);
            const cycles1 = Math.abs(b.n1) * 60 * b.hours;
            const cycles2 = cycles1 / u;
            return { ...b, ...r, cycles1, cycles2 };
        });

        function solveMember(mode, mat, getStress, getEndurance, getCycles) {
            const params = getSNParams(mat.materialClass, mode);
            function damageForSF(sf) {
                let U = 0;
                for (const e of evaluated) {
                    const s = getStress(e) * sf;
                    const N = allowableCycles(s, getEndurance(e), params);
                    if (Number.isFinite(N) && N > 0) U += getCycles(e) / N;
                }
                return U;
            }
            const U = damageForSF(1.0);
            const lifeHours = U > 1e-12 ? totalHours / U : Infinity;

            // Bisection for equivalent safety factor where damageForSF(S) = 1.0
            let lo = 0.05, hi = 20.0;
            for (let i = 0; i < 40; i++) {
                const mid = 0.5 * (lo + hi);
                if (damageForSF(mid) > 1.0) hi = mid;
                else lo = mid;
            }
            const S = 0.5 * (lo + hi);
            return { U, lifeHours, S };
        }

        return {
            totalHours,
            binCount: validBins.length,
            pitting1: solveMember('pitting', mat1, e => e.sigmaH, e => e.sigmaHP1_end, e => e.cycles1),
            pitting2: solveMember('pitting', mat2, e => e.sigmaH, e => e.sigmaHP2_end, e => e.cycles2),
            bending1: solveMember('bending', mat1, e => e.sigmaF1, e => e.sigmaFP1_end, e => e.cycles1),
            bending2: solveMember('bending', mat2, e => e.sigmaF2, e => e.sigmaFP2_end, e => e.cycles2)
        };
    }

    function parseDatSpectrum(text) {
        const bins = [];
        const lines = String(text || '').split(/\r?\n/);
        for (const raw of lines) {
            const line = raw.trim();
            if (!line || line.startsWith('#') || line.startsWith('//')) continue;
            const parts = line.split(/[\s,;]+/).map(Number);
            if (parts.length >= 3 && parts.slice(0, 3).every(Number.isFinite)) {
                bins.push({ hours: parts[0], n1: parts[1], T1: parts[2] });
            }
        }
        return bins;
    }

    function serializeDatSpectrum(bins) {
        const lines = ['# Bevel Gear Load Spectrum (.dat)', '# Duration[h]\tPinionSpeed[rpm]\tPinionTorque[Nm]'];
        (bins || []).forEach(b => {
            lines.push(`${b.hours}\t${b.n1}\t${b.T1}`);
        });
        return lines.join('\n') + '\n';
    }

    const LoadSpectrum = {
        evaluateLoadSpectrum,
        parseDatSpectrum,
        serializeDatSpectrum
    };

    if (typeof module !== 'undefined' && module.exports) {
        module.exports = LoadSpectrum;
    }
    root.LoadSpectrum = LoadSpectrum;
})(typeof window !== 'undefined' ? window : globalThis);
