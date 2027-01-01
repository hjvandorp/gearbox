/**
 * ISO-76.js — BS ISO 76:2006 + A1:2017 (Rolling bearings — Static load ratings)
 *
 * Implements:
 *   - Clause 5: Radial ball bearings (C0r, analytical A1:2017 f0 & Table 1 f0, X0, Y0, P0r)
 *   - Clause 6: Thrust ball bearings (C0a, analytical A1:2017 f0 & Table 1 f0, P0a)
 *   - Clause 7: Radial roller bearings (C0r, X0, Y0, P0r)
 *   - Clause 8: Thrust roller bearings (C0a, P0a)
 *   - Clause 9: Static safety factor S0 & Tables 4–5 guideline minimums
 *   - Annex A:  Discontinuity comparison at alpha = 45°
 */
(function (root) {
    'use strict';

    // ISO 76:2006+A1:2017 Table 1 — Guide values of f0 for ball bearings
    // gamma = 0.00 to 0.40 in steps of 0.01 (41 entries)
    const TABLE1_GAMMA = Array.from({ length: 41 }, (_, idx) => Number((idx * 0.01).toFixed(2)));
    const TABLE1_RADIAL = [
        14.7, 14.9, 15.1, 15.3, 15.5, 15.7, 15.9, 16.1, 16.3, 16.5,
        16.4, 16.1, 15.9, 15.6, 15.4, 15.2, 14.9, 14.7, 14.4, 14.2,
        14.0, 13.7, 13.5, 13.2, 13.0, 12.8, 12.5, 12.3, 12.1, 11.8,
        11.6, 11.4, 11.2, 10.9, 10.7, 10.5, 10.3, 10.0,  9.8,  9.6,
         9.4
    ];
    const TABLE1_SELF_ALIGNING = [
        1.9, 2.0, 2.0, 2.1, 2.1, 2.1, 2.2, 2.2, 2.3, 2.3,
        2.4, 2.4, 2.4, 2.5, 2.5, 2.6, 2.6, 2.7, 2.7, 2.8,
        2.8, 2.8, 2.9, 2.9, 3.0, 3.0, 3.1, 3.1, 3.2, 3.2,
        3.3, 3.3, 3.4, 3.4, 3.5, 3.5, 3.6, 3.6, 3.7, 3.8,
        3.8
    ];
    const TABLE1_THRUST = [
        61.6, 60.8, 59.9, 59.1, 58.3, 57.5, 56.7, 55.9, 55.1, 54.3,
        53.5, 52.7, 51.9, 51.2, 50.4, 49.6, 48.8, 48.0, 47.3, 46.5,
        45.7, 45.0, 44.2, 43.5, 42.7, 41.9, 41.2, 40.5, 39.7, 39.0,
        38.2, 37.5, 36.8, 36.0, 35.3, 34.6
    ]; // valid gamma 0.00..0.35

    // ISO 76 Table 2 — Angular contact ball bearing X0, Y0 (single-row & double-row)
    const TABLE2_ACBB_ALPHA = [5, 10, 15, 20, 25, 30, 35, 40, 45];
    const TABLE2_ACBB_Y0_SINGLE = [0.52, 0.50, 0.46, 0.42, 0.38, 0.33, 0.29, 0.26, 0.22];
    const TABLE2_ACBB_Y0_DOUBLE = [1.04, 1.00, 0.92, 0.84, 0.76, 0.66, 0.58, 0.52, 0.44];

    function interp1D(xs, ys, x) {
        if (x <= xs[0]) return { val: ys[0], clamped: x < xs[0] };
        const n = ys.length;
        if (x >= xs[n - 1]) return { val: ys[n - 1], clamped: x > xs[n - 1] };
        for (let i = 0; i < n - 1; i++) {
            if (x >= xs[i] && x <= xs[i + 1]) {
                const t = (x - xs[i]) / (xs[i + 1] - xs[i]);
                return { val: ys[i] + t * (ys[i + 1] - ys[i]), clamped: false };
            }
        }
        return { val: ys[n - 1], clamped: true };
    }

    /**
     * Table 1 interpolated f0 for ball bearings.
     */
    function lookupTable1F0(bearingClass, subtype, gamma) {
        if (bearingClass === 'thrust_ball') {
            return interp1D(TABLE1_GAMMA, TABLE1_THRUST, gamma);
        }
        if (subtype === 'self_aligning') {
            return interp1D(TABLE1_GAMMA, TABLE1_SELF_ALIGNING, gamma);
        }
        return interp1D(TABLE1_GAMMA, TABLE1_RADIAL, gamma);
    }

    /**
     * ISO 76:2006 + A1:2017 Analytical f0 (Formulas 2, 3, 4, 8, 9).
     */
    function calcAnalyticalF0(bearingClass, subtype, hertzResult) {
        const g = hertzResult.gamma;
        if (bearingClass === 'radial_ball' && subtype === 'self_aligning') {
            // Formula (4): f0 = 3.15184 * [ (pi/4) * (1 + gamma) ]^2
            const f0 = 3.15184 * Math.pow((Math.PI / 4) * (1 + g), 2);
            return { f0, f0i: f0, f0e: f0, governing: 'outer (spherical)', formula: 'ISO 76 A1:2017 Formula (4)' };
        }
        const coeff = (bearingClass === 'thrust_ball') ? 11.9952 : 2.39905;
        const inner = hertzResult.inner;
        const outer = hertzResult.outer;

        const f0i = coeff * inner.kappa * Math.pow(inner.E_ell / inner.denom, 2);
        const f0e = coeff * outer.kappa * Math.pow(outer.E_ell / outer.denom, 2);
        const f0 = Math.min(f0i, f0e);
        const governing = f0i <= f0e ? 'inner' : 'outer';
        const formula = bearingClass === 'thrust_ball'
            ? 'ISO 76 A1:2017 Formulas (8)-(9)'
            : 'ISO 76 A1:2017 Formulas (2)-(3)';
        return { f0, f0i, f0e, governing, formula };
    }

    /**
     * Static factors X0 and Y0 (ISO 76 Tables 2 & 3, Clauses 5.2, 6.2, 7.2, 8.2).
     */
    function getStaticFactors(params) {
        const { bearingClass, subtype, arrangement, alphaDeg } = params;
        const alphaRad = alphaDeg * Math.PI / 180;
        const isDoubleEquiv = (arrangement === 'double' || arrangement === 'db_df');

        if (bearingClass === 'radial_ball') {
            if (subtype === 'deep_groove' || subtype === 'filling_slot' || subtype === 'insert' || subtype === 'magneto') {
                return { X0: 0.6, Y0: 0.5, note: 'ISO 76 Table 2 (Radial contact ball)' };
            }
            if (subtype === 'self_aligning') {
                const cotA = alphaDeg > 0 ? 1 / Math.tan(alphaRad) : 0;
                return isDoubleEquiv
                    ? { X0: 1.0, Y0: 0.44 * cotA, note: 'ISO 76 Table 2 (Double-row self-aligning)' }
                    : { X0: 0.5, Y0: 0.22 * cotA, note: 'ISO 76 Table 2 (Single-row self-aligning)' };
            }
            // Angular contact ball bearing
            if (isDoubleEquiv) {
                const r = interp1D(TABLE2_ACBB_ALPHA, TABLE2_ACBB_Y0_DOUBLE, alphaDeg);
                return { X0: 1.0, Y0: r.val, note: 'ISO 76 Table 2 (Double-row / DB-DF ACBB)' };
            }
            const r = interp1D(TABLE2_ACBB_ALPHA, TABLE2_ACBB_Y0_SINGLE, alphaDeg);
            return { X0: 0.5, Y0: r.val, note: 'ISO 76 Table 2 (Single-row / Tandem ACBB)' };
        }

        if (bearingClass === 'radial_roller') {
            if (alphaDeg <= 0) {
                return { X0: 1.0, Y0: 0, note: 'ISO 76 Clause 7.2 (α = 0°, radial load only)' };
            }
            const cotA = 1 / Math.tan(alphaRad);
            return isDoubleEquiv
                ? { X0: 1.0, Y0: 0.44 * cotA, note: 'ISO 76 Table 3 (Double-row / DB-DF roller)' }
                : { X0: 0.5, Y0: 0.22 * cotA, note: 'ISO 76 Table 3 (Single-row / Tandem roller)' };
        }

        // Thrust ball & thrust roller
        if (alphaDeg >= 90) {
            return { X0: 0, Y0: 1.0, note: 'ISO 76 Clause 6.2/8.2 (α = 90°, axial load only)' };
        }
        return {
            X0: 2.3 * Math.tan(alphaRad),
            Y0: 1.0,
            note: 'ISO 76 Formula (10)/(17) (P0a = 2.3·Fr·tan(α) + Fa)'
        };
    }

    /**
     * Static equivalent load P0r or P0a [N].
     */
    function calcStaticEquivalentLoad(params, Fr, Fa) {
        const factors = getStaticFactors(params);
        const { bearingClass, alphaDeg } = params;
        const absFr = Math.abs(Fr || 0);
        const absFa = Math.abs(Fa || 0);

        if (bearingClass === 'radial_ball' || bearingClass === 'radial_roller') {
            if (bearingClass === 'radial_roller' && alphaDeg <= 0) {
                return { P0: absFr, ...factors, radialDominated: true };
            }
            const combined = factors.X0 * absFr + factors.Y0 * absFa;
            const P0 = Math.max(combined, absFr);
            return { P0, ...factors, radialDominated: absFr >= combined };
        }

        // Thrust bearings
        if (alphaDeg >= 90) {
            return { P0: absFa, ...factors, axialOnly: true };
        }
        const P0 = factors.X0 * absFr + absFa;
        return { P0, ...factors, axialOnly: false };
    }

    /**
     * Guideline minimum static safety factors S0 (ISO 76 Tables 4 & 5).
     */
    function getS0Guidelines(bearingClass, subtype) {
        const isBall = bearingClass === 'radial_ball' || bearingClass === 'thrust_ball';
        if (isBall) {
            return { quiet: 2.0, normal: 1.0, shock: 1.5, specialNote: null };
        }
        if (bearingClass === 'thrust_roller' && subtype === 'spherical') {
            return { quiet: 4.0, normal: 4.0, shock: 4.0, specialNote: 'Thrust spherical roller bearings require S0 ≥ 4 for all operation types (Table 5).' };
        }
        if (subtype === 'needle_drawn') {
            return { quiet: 3.0, normal: 3.0, shock: 3.0, specialNote: 'Drawn cup needle roller bearings require S0 ≥ 3 for all operation types (Table 5).' };
        }
        return { quiet: 3.0, normal: 1.5, shock: 3.0, specialNote: null };
    }

    /**
     * Main ISO 76:2006 + A1:2017 calculation entry point.
     */
    function calculate(params, hertzResult) {
        const {
            bearingClass, subtype, arrangement,
            Dw, Dwe, Lwe, Dpw, Z, i, alphaDeg, tandemN
        } = params;
        const alphaRad = alphaDeg * Math.PI / 180;
        const nTandem = Math.max(1, Math.round(tandemN || 1));
        const rows = (arrangement === 'double' || arrangement === 'db_df') ? 2 : Math.max(1, Math.round(i || 1));
        const warnings = [];

        const isBall = bearingClass === 'radial_ball' || bearingClass === 'thrust_ball';
        const isRadial = bearingClass === 'radial_ball' || bearingClass === 'radial_roller';

        let C0 = 0;
        let C0_table = null;
        let C0_single = 0;
        let f0_analytical = null;
        let f0_table = null;
        let f0_used = null;
        let f0_detail = null;
        let gamma = 0;
        let formulaRef = '';

        if (isBall) {
            gamma = (Dw * Math.cos(alphaRad)) / Dpw;
            const t1 = lookupTable1F0(bearingClass, subtype, gamma);
            f0_table = t1.val;
            if (t1.clamped) {
                warnings.push(`ISO 76 Table 1: γ = ${gamma.toFixed(4)} is outside tabulated range; analytical A1:2017 f0 is used.`);
            }

            if (hertzResult) {
                f0_detail = calcAnalyticalF0(bearingClass, subtype, hertzResult);
                f0_analytical = f0_detail.f0;
                f0_used = f0_analytical;
            } else {
                f0_used = f0_table;
            }

            if (bearingClass === 'radial_ball') {
                const effRows = arrangement === 'tandem' ? 1 : rows;
                C0_single = f0_used * effRows * Z * Dw * Dw * Math.cos(alphaRad);
                C0 = arrangement === 'tandem' ? nTandem * C0_single : C0_single;
                C0_table = (arrangement === 'tandem' ? nTandem : 1) * f0_table * effRows * Z * Dw * Dw * Math.cos(alphaRad);
                formulaRef = 'ISO 76 Formula (1): C0r = f0 · i · Z · Dw² · cos(α)';
            } else {
                // Thrust ball (single or double direction: Z = balls carrying load in one direction)
                C0_single = f0_used * Z * Dw * Dw * Math.sin(alphaRad);
                C0 = arrangement === 'tandem' ? nTandem * C0_single : C0_single;
                C0_table = (arrangement === 'tandem' ? nTandem : 1) * f0_table * Z * Dw * Dw * Math.sin(alphaRad);
                formulaRef = 'ISO 76 Formula (7): C0a = f0 · Z · Dw² · sin(α)';
            }
        } else {
            // Roller bearings
            gamma = (Dwe * Math.cos(alphaRad)) / Dpw;
            if (bearingClass === 'radial_roller') {
                const effRows = arrangement === 'tandem' ? 1 : rows;
                C0_single = 44 * (1 - gamma) * effRows * Z * Lwe * Dwe * Math.cos(alphaRad);
                C0 = arrangement === 'tandem' ? nTandem * C0_single : C0_single;
                formulaRef = 'ISO 76 Formula (12): C0r = 44·(1 − γ)·i·Z·Lwe·Dwe·cos(α)';
            } else {
                // Thrust roller (single, double-direction, or multi-row/tandem)
                let sumZLwe = Z * Lwe;
                if (arrangement === 'multi_row_thrust' && Array.isArray(params.thrustRows) && params.thrustRows.length > 0) {
                    sumZLwe = params.thrustRows.reduce((acc, r) => acc + (r.Z || 0) * (r.Lwe || 0), 0);
                }
                C0_single = 220 * (1 - gamma) * sumZLwe * Dwe * Math.sin(alphaRad);
                C0 = arrangement === 'tandem' ? nTandem * C0_single : C0_single;
                formulaRef = 'ISO 76 Formula (16): C0a = 220·(1 − γ)·Z·Lwe·Dwe·sin(α)';
            }
        }

        const staticFactors = getStaticFactors(params);
        const s0Guidelines = getS0Guidelines(bearingClass, subtype);

        // Annex A discontinuity check near alpha = 45° for ball bearings
        let annexA = null;
        if (isBall && Math.abs(alphaDeg - 45) <= 5) {
            if (bearingClass === 'radial_ball' && staticFactors.Y0 > 0) {
                annexA = {
                    C0ar_radialConf: C0 / staticFactors.Y0,
                    C0ar_thrustConf: 0.7 * (C0 / staticFactors.Y0),
                    note: 'ISO 76 Annex A: Axial static capacity comparison at α ≈ 45°.'
                };
            } else if (bearingClass === 'thrust_ball') {
                annexA = {
                    C0aa_radialConf: 1.43 * C0,
                    C0aa_thrustConf: C0,
                    note: 'ISO 76 Annex A: Axial static capacity comparison at α ≈ 45°.'
                };
            }
        }

        return {
            symbol: isRadial ? 'C0r' : 'C0a',
            C0,
            C0_single,
            C0_table,
            gamma,
            f0_used,
            f0_analytical,
            f0_table,
            f0_detail,
            X0: staticFactors.X0,
            Y0: staticFactors.Y0,
            factorsNote: staticFactors.note,
            s0Guidelines,
            annexA,
            formulaRef,
            warnings
        };
    }

    root.ISO76 = {
        TABLE1_GAMMA,
        TABLE1_RADIAL,
        TABLE1_SELF_ALIGNING,
        TABLE1_THRUST,
        lookupTable1F0,
        calcAnalyticalF0,
        getStaticFactors,
        calcStaticEquivalentLoad,
        getS0Guidelines,
        calculate
    };
})(typeof window !== 'undefined' ? window : globalThis);
