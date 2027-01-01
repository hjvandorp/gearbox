/**
 * ISO-17485.js — Bevel Gear Accuracy & Tolerances per ISO 17485:2006.
 *
 * Implements:
 *   - Tolerance diameter dT1, dT2 (Clause 4)
 *   - Grades 2 through 11 tolerances (Clause 5.4):
 *       * Single pitch tolerance fptT (Grades 2-11)
 *       * Total cumulative pitch tolerance FpT (Grades 2-11)
 *       * Runout tolerance FrT (Grades 4-11 only)
 *       * Single flank composite tooth-mesh tolerance fisT_max / fisT_min (Grades 2-11, Annex B q-factors)
 *       * Total single flank composite tolerance FisT (Grades 2-11)
 *   - Exact Clause 5.3 rounding rules
 *   - Annex C Small-module bevel gears (0.2 <= mmn < 1.0 mm, Grades 3-11): fidT, FidT
 *   - Required basic inspection checks per grade (Tables 3-4)
 *
 * Canonical units: lengths in mm, tolerances in µm.
 */
(function (root) {
    'use strict';

    const DEG2RAD = Math.PI / 180;
    const cosd = d => Math.cos(d * DEG2RAD);

    // Annex B Table B.1 — Design single-flank tooth-mesh factor q
    const APPLICATION_Q_FACTORS = {
        passenger_car: { label: 'Passenger Car / Quiet Automotive', q: 0.05 },
        truck: { label: 'Truck / Commercial Vehicle', q: 1.00 },
        industrial: { label: 'General Industrial', q: 2.25 },
        aircraft: { label: 'Aircraft / High-Speed Precision', q: 2.00 },
        custom: { label: 'Custom Design Value', q: null }
    };

    /**
     * Clause 5.3 — ISO 17485 Rounding Rules (in µm):
     *   > 10 µm -> nearest integer
     *   (5, 10] µm -> nearest 0.5 µm
     *   <= 5 µm -> nearest 0.1 µm
     */
    function roundISO17485(val) {
        if (!Number.isFinite(val)) return NaN;
        if (val > 10) return Math.round(val);
        if (val > 5) return Math.round(val * 2) / 2;
        return Math.round(val * 10) / 10;
    }

    /**
     * Calculate tolerances for a single bevel gear member (pinion or wheel).
     */
    function calculateMemberTolerances({
        dT,
        mmn,
        z,
        grade = 6,
        application = 'industrial',
        customFisDesign = null
    }) {
        const B = Math.max(2, Math.min(11, Math.round(Number(grade))));
        const step = Math.pow(Math.SQRT2, B - 4);
        const isSmallModule = mmn >= 0.2 && mmn < 1.0;

        const outOfRange = [];
        if (mmn < 0.2 || mmn > 50) outOfRange.push(`mmn = ${mmn.toFixed(3)} mm outside ISO 17485 range [0.2, 50] mm`);
        if (z < 5 || z > (isSmallModule ? 300 : 400)) outOfRange.push(`z = ${z} outside ISO 17485 range`);
        if (dT < 5 || dT > (isSmallModule ? 300 : 2500)) outOfRange.push(`dT = ${dT.toFixed(2)} mm outside ISO 17485 range`);

        // Standard module range (1.0 <= mmn <= 50 mm, Grades 2-11)
        const fptT_raw = (0.003 * dT + 0.3 * mmn + 5) * step;
        const FpT_raw = (0.025 * dT + 0.3 * mmn + 19) * step;
        const FrT_raw = B >= 4 ? 0.8 * FpT_raw : null;

        const qEntry = APPLICATION_Q_FACTORS[application] || APPLICATION_Q_FACTORS.industrial;
        const fisDesign = (application === 'custom' && Number.isFinite(Number(customFisDesign)))
            ? Number(customFisDesign)
            : (qEntry.q * mmn + 1.5);
        const fisAllowance_raw = (0.375 * mmn + 5.0) * step;
        const fisT_max_raw = fisDesign + fisAllowance_raw;
        const fisT_min_raw = Math.max(0, fisDesign - fisAllowance_raw);
        const FisT_raw = FpT_raw + fisT_max_raw;

        // Annex C small-module double-flank composite tolerances (Grades 3-11)
        let fidT = null, FidT = null;
        if (isSmallModule && B >= 3) {
            const base = (0.025 * dT + 0.3 * mmn + 19) * step;
            fidT = roundISO17485(0.2 * base);
            FidT = roundISO17485(1.08 * base);
        }

        // Required basic checks per ISO 17485 Tables 3-4
        const requiredChecks = isSmallModule
            ? ['TT (Tooth Thickness)', 'CP or TF (Contact Pattern / Flank Form)', 'fid / Fid (Double-Flank Composite)']
            : (B <= 3
                ? ['TT (Tooth Thickness)', 'CP or TF (Contact Pattern / Flank Form)', 'fpt / Fp (Pitch)', 'fis / Fis (Single-Flank Composite)']
                : ['TT (Tooth Thickness)', 'CP or TF (Contact Pattern / Flank Form)', 'fpt / Fp (Pitch)', 'Fr (Runout)', 'fis / Fis (Optional Single-Flank Composite)']);

        return {
            grade: B,
            dT,
            mmn,
            isSmallModule,
            fptT: roundISO17485(fptT_raw),
            FpT: roundISO17485(FpT_raw),
            FrT: FrT_raw !== null ? roundISO17485(FrT_raw) : null,
            fisDesign: roundISO17485(fisDesign),
            fisAllowance: roundISO17485(fisAllowance_raw),
            fisT_max: roundISO17485(fisT_max_raw),
            fisT_min: roundISO17485(fisT_min_raw),
            FisT: roundISO17485(FisT_raw),
            fidT,
            FidT,
            raw: { fptT: fptT_raw, FpT: FpT_raw, FrT: FrT_raw, fisAllowance: fisAllowance_raw },
            requiredChecks,
            outOfRange
        };
    }

    /**
     * Calculate ISO 17485 tolerances for a bevel gear pair from ISO 23509 geometry.
     */
    function calculatePairTolerances(geom, options = {}) {
        const grade1 = Number(options.grade1 ?? options.grade ?? 6);
        const grade2 = Number(options.grade2 ?? options.grade ?? 6);
        const application = options.application || 'industrial';
        const customFisDesign = options.customFisDesign ?? null;

        // Tolerance diameters dT1, dT2 at midpoint of working depth at Rm
        const dT1 = geom.dm1 + (geom.ham1 - geom.ham2) * cosd(geom.delta1);
        const dT2 = geom.dm2 + (geom.ham2 - geom.ham1) * cosd(geom.delta2);

        const pinion = calculateMemberTolerances({
            dT: dT1, mmn: geom.mmn, z: geom.inputs.z1, grade: grade1, application, customFisDesign
        });
        const wheel = calculateMemberTolerances({
            dT: dT2, mmn: geom.mmn, z: geom.inputs.z2, grade: grade2, application, customFisDesign
        });

        return { pinion, wheel, dT1, dT2 };
    }

    const ISO17485 = {
        APPLICATION_Q_FACTORS,
        roundISO17485,
        calculateMemberTolerances,
        calculatePairTolerances
    };

    if (typeof module !== 'undefined' && module.exports) {
        module.exports = ISO17485;
    }
    root.ISO17485 = ISO17485;
})(typeof window !== 'undefined' ? window : globalThis);
