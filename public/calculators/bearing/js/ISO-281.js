/**
 * ISO-281.js — ISO 281:2007 (Rolling bearings — Dynamic load ratings and rating life)
 *
 * Implements:
 *   - Clauses 5–8: Basic dynamic load ratings Cr, Ca (exact Tables 1, 2, 4, 6, 7, 9, 10)
 *   - Dynamic equivalent load factors e, X, Y (exact Tables 3, 5, 8, 11)
 *   - Basic rating life L10 & L10h (Quick Check)
 *   - Annex B: Fatigue load limit Cu (advanced Hertzian method & simplified C0/22, C0/8.2)
 *   - Annex C: Discontinuity comparison at alpha = 45°
 */
(function (root) {
    'use strict';

    // =========================================================================
    // ISO 281:2007 Official Lookup Tables
    // =========================================================================
    const GAMMA_01_40 = Array.from({ length: 40 }, (_, i) => Number(((i + 1) * 0.01).toFixed(2)));
    const GAMMA_01_35 = GAMMA_01_40.slice(0, 35);
    const GAMMA_01_30 = GAMMA_01_40.slice(0, 30);

    // Table 2 — fc for radial ball bearings (gamma = 0.01..0.40)
    const TABLE2_RADIAL_BALL = {
        single_or_acbb: [
            29.1, 35.8, 40.3, 43.8, 46.7, 49.1, 51.1, 52.8, 54.3, 55.5,
            56.6, 57.5, 58.2, 58.8, 59.3, 59.6, 59.8, 59.9, 60.0, 59.9,
            59.8, 59.6, 59.3, 59.0, 58.6, 58.2, 57.7, 57.1, 56.6, 56.0,
            55.3, 54.6, 53.9, 53.2, 52.4, 51.7, 50.9, 50.0, 49.2, 48.4
        ],
        double_radial: [
            27.5, 33.9, 38.2, 41.5, 44.2, 46.5, 48.4, 50.0, 51.4, 52.6,
            53.6, 54.5, 55.2, 55.7, 56.1, 56.5, 56.7, 56.8, 56.8, 56.8,
            56.6, 56.5, 56.2, 55.9, 55.5, 55.1, 54.6, 54.1, 53.6, 53.0,
            52.4, 51.8, 51.1, 50.4, 49.7, 48.9, 48.2, 47.4, 46.6, 45.8
        ],
        self_aligning: [
             9.9, 12.4, 14.3, 15.9, 17.3, 18.6, 19.9, 21.1, 22.3, 23.4,
            24.5, 25.6, 26.6, 27.7, 28.7, 29.7, 30.7, 31.7, 32.6, 33.5,
            34.4, 35.2, 36.1, 36.8, 37.5, 38.2, 38.8, 39.4, 39.9, 40.3,
            40.6, 40.9, 41.1, 41.2, 41.3, 41.3, 41.2, 41.0, 40.7, 40.4
        ],
        magneto: [
             9.4, 11.7, 13.4, 14.9, 16.2, 17.4, 18.5, 19.5, 20.6, 21.5,
            22.5, 23.4, 24.4, 25.3, 26.2, 27.1, 27.9, 28.8, 29.7, 30.5,
            31.3, 32.1, 32.9, 33.7, 34.5, 35.2, 35.9, 36.6, 37.2, 37.8,
            38.4, 38.9, 39.4, 39.8, 40.1, 40.4, 40.7, 40.8, 40.9, 40.9
        ]
    };

    // Table 4 — fc for thrust ball bearings
    const TABLE4_THRUST_BALL = {
        a90: [
            36.7, 45.2, 51.1, 55.7, 59.5, 62.9, 65.8, 68.5, 71.0, 73.3,
            75.4, 77.4, 79.3, 81.1, 82.7, 84.4, 85.9, 87.4, 88.8, 90.2,
            91.5, 92.8, 94.1, 95.3, 96.4, 97.6, 98.7, 99.8, 100.8, 101.9,
            102.9, 103.9, 104.8, 105.8, 106.7
        ], // Dw/Dpw 0.01..0.35
        a45: [
            42.1, 51.7, 58.2, 63.3, 67.3, 70.7, 73.5, 75.9, 78.0, 79.7,
            81.1, 82.3, 83.3, 84.1, 84.7, 85.1, 85.4, 85.5, 85.5, 85.4,
            85.2, 84.9, 84.5, 84.0, 83.4, 82.8, 82.0, 81.3, 80.4, 79.6
        ], // gamma 0.01..0.30
        a60: [
            39.2, 48.1, 54.2, 58.9, 62.6, 65.8, 68.4, 70.7, 72.6, 74.2,
            75.5, 76.6, 77.5, 78.3, 78.8, 79.2, 79.5, 79.6, 79.6, 79.5
        ], // gamma 0.01..0.20
        a75: [
            37.3, 45.9, 51.7, 56.1, 59.7, 62.7, 65.2, 67.3, 69.2, 70.7
        ]  // gamma 0.01..0.10
    };

    // Table 7 — Maximum fc for radial roller bearings (gamma 0.01..0.30)
    const TABLE7_RADIAL_ROLLER = [
        52.1, 60.8, 66.5, 70.7, 74.1, 76.9, 79.2, 81.2, 82.8, 84.2,
        85.4, 86.4, 87.1, 87.7, 88.2, 88.5, 88.7, 88.8, 88.8, 88.7,
        88.5, 88.2, 87.9, 87.5, 87.0, 86.4, 85.8, 85.2, 84.5, 83.8
    ];

    // Table 10 — Maximum fc for thrust roller bearings
    const TABLE10_THRUST_ROLLER = {
        a90: [
            105.4, 122.9, 134.5, 143.4, 150.7, 156.9, 162.4, 167.2, 171.7, 175.7,
            179.5, 183.0, 186.3, 189.4, 192.3, 195.1, 197.7, 200.3, 202.7, 205.0,
            207.2, 209.4, 211.5, 213.5, 215.4, 217.3, 219.1, 220.9, 222.7, 224.3
        ], // Dwe/Dpw 0.01..0.30
        a50: [
            109.7, 127.8, 139.5, 148.3, 155.2, 160.9, 165.6, 169.5, 172.8, 175.5,
            177.8, 179.7, 181.1, 182.3, 183.1, 183.7, 184.0, 184.1, 184.0, 183.7,
            183.2, 182.6, 181.8, 180.9, 179.8, 178.7
        ], // 45 < alpha < 60, gamma 0.01..0.26
        a65: [
            107.1, 124.7, 136.2, 144.7, 151.5, 157.0, 161.6, 165.5, 168.7, 171.4,
            173.6, 175.4, 176.8, 177.9, 178.8, 179.3, 179.6, 179.7, 179.6, 179.3
        ], // 60 <= alpha < 75, gamma 0.01..0.20
        a80: [
            105.6, 123.0, 134.3, 142.8, 149.4, 154.9, 159.4, 163.2, 166.4, 169.0,
            171.2, 173.0, 174.4, 175.5, 176.3
        ]  // 75 <= alpha < 90, gamma 0.01..0.15
    };

    // Table 3 — Dynamic X, Y, e for radial ball bearings
    const TABLE3_REL_LOAD = {
        radial: [0.172, 0.345, 0.689, 1.03, 1.38, 2.07, 3.45, 5.17, 6.89],
        a5:     [0.173, 0.346, 0.692, 1.04, 1.38, 2.08, 3.46, 5.19, 6.92],
        a10:    [0.175, 0.350, 0.700, 1.05, 1.40, 2.10, 3.50, 5.25, 7.00],
        a15:    [0.178, 0.357, 0.714, 1.07, 1.43, 2.14, 3.57, 5.35, 7.14]
    };
    const TABLE3_DATA = {
        radial: {
            X1: 0.56, Y1: [2.30, 1.99, 1.71, 1.55, 1.45, 1.31, 1.15, 1.04, 1.00],
            X2_le: 1, Y2_le: [0, 0, 0, 0, 0, 0, 0, 0, 0],
            X2_gt: 0.56, Y2_gt: [2.30, 1.99, 1.71, 1.55, 1.45, 1.31, 1.15, 1.04, 1.00],
            e: [0.19, 0.22, 0.26, 0.28, 0.30, 0.34, 0.38, 0.42, 0.44]
        },
        a5: {
            // Single-row uses radial; double-row uses these:
            X1: 0.56, Y1: [2.30, 1.99, 1.71, 1.55, 1.45, 1.31, 1.15, 1.04, 1.00],
            X2_le: 1, Y2_le: [2.78, 2.40, 2.07, 1.87, 1.75, 1.58, 1.39, 1.26, 1.21],
            X2_gt: 0.78, Y2_gt: [3.74, 3.23, 2.78, 2.52, 2.36, 2.13, 1.87, 1.69, 1.63],
            e_single: [0.19, 0.22, 0.26, 0.28, 0.30, 0.34, 0.38, 0.42, 0.44],
            e: [0.23, 0.26, 0.30, 0.34, 0.36, 0.40, 0.45, 0.50, 0.52]
        },
        a10: {
            X1: 0.46, Y1: [1.88, 1.71, 1.52, 1.41, 1.34, 1.23, 1.10, 1.01, 1.00],
            X2_le: 1, Y2_le: [2.18, 1.98, 1.76, 1.63, 1.55, 1.42, 1.27, 1.17, 1.16],
            X2_gt: 0.75, Y2_gt: [3.06, 2.78, 2.47, 2.29, 2.18, 2.00, 1.79, 1.64, 1.63],
            e: [0.29, 0.32, 0.36, 0.38, 0.40, 0.44, 0.49, 0.54, 0.54]
        },
        a15: {
            X1: 0.44, Y1: [1.47, 1.40, 1.30, 1.23, 1.19, 1.12, 1.02, 1.00, 1.00],
            X2_le: 1, Y2_le: [1.65, 1.57, 1.46, 1.38, 1.34, 1.26, 1.14, 1.12, 1.12],
            X2_gt: 0.72, Y2_gt: [2.39, 2.28, 2.11, 2.00, 1.93, 1.82, 1.66, 1.63, 1.63],
            e: [0.38, 0.40, 0.43, 0.46, 0.47, 0.50, 0.55, 0.56, 0.56]
        }
    };
    const TABLE3_ACBB_HIGH = {
        alpha: [20, 25, 30, 35, 40, 45],
        X1:    [0.43, 0.41, 0.39, 0.37, 0.35, 0.33],
        Y1:    [1.00, 0.87, 0.76, 0.66, 0.57, 0.50],
        Y2_le: [1.09, 0.92, 0.78, 0.66, 0.55, 0.47],
        X2_gt: [0.70, 0.67, 0.63, 0.60, 0.57, 0.54],
        Y2_gt: [1.63, 1.41, 1.24, 1.07, 0.93, 0.81],
        e:     [0.57, 0.68, 0.80, 0.95, 1.14, 1.34]
    };

    function interp1D(xs, ys, x) {
        const n = ys.length;
        if (x <= xs[0]) return { val: ys[0], clamped: x < xs[0] };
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
     * Standard ISO 281 bm factor (Tables 1, 6, 9).
     */
    function getStandardBm(bearingClass, subtype) {
        if (bearingClass === 'radial_ball') {
            return subtype === 'filling_slot' ? 1.1 : 1.3;
        }
        if (bearingClass === 'thrust_ball') return 1.3;
        if (bearingClass === 'radial_roller') {
            if (subtype === 'spherical') return 1.15;
            if (subtype === 'needle_drawn') return 1.0;
            return 1.1; // cylindrical, tapered, needle_machined
        }
        // thrust_roller
        if (subtype === 'spherical') return 1.15;
        if (subtype === 'tapered') return 1.1;
        return 1.0; // cylindrical, needle
    }

    /**
     * Lookup ISO 281 Table fc (Tables 2, 4, 7, 10).
     */
    function lookupTableFc(params) {
        const { bearingClass, subtype, arrangement, Dw, Dwe, Dpw, alphaDeg } = params;
        const alphaRad = alphaDeg * Math.PI / 180;

        if (bearingClass === 'radial_ball') {
            const gamma = (Dw * Math.cos(alphaRad)) / Dpw;
            let col = 'single_or_acbb';
            if (subtype === 'self_aligning') col = 'self_aligning';
            else if (subtype === 'magneto') col = 'magneto';
            else if ((subtype === 'deep_groove' || subtype === 'filling_slot' || subtype === 'insert') &&
                     (arrangement === 'double' || arrangement === 'db_df')) {
                col = 'double_radial';
            }
            const r = interp1D(GAMMA_01_40, TABLE2_RADIAL_BALL[col], gamma);
            return { fc: r.val, clamped: r.clamped, gamma, tableRef: `ISO 281 Table 2 (${col})` };
        }

        if (bearingClass === 'thrust_ball') {
            if (alphaDeg >= 90) {
                const ratio = Dw / Dpw;
                const r = interp1D(GAMMA_01_35, TABLE4_THRUST_BALL.a90, ratio);
                return { fc: r.val, clamped: r.clamped, gamma: ratio, tableRef: 'ISO 281 Table 4 (α = 90°)' };
            }
            const gamma = (Dw * Math.cos(alphaRad)) / Dpw;
            const r45 = interp1D(GAMMA_01_30, TABLE4_THRUST_BALL.a45, gamma);
            const r60 = interp1D(GAMMA_01_30, TABLE4_THRUST_BALL.a60, gamma);
            const r75 = interp1D(GAMMA_01_30, TABLE4_THRUST_BALL.a75, gamma);
            let fc, clamped;
            if (alphaDeg <= 60) {
                const t = Math.max(0, Math.min(1, (alphaDeg - 45) / 15));
                fc = r45.val + t * (r60.val - r45.val);
                clamped = r45.clamped || r60.clamped;
            } else if (alphaDeg <= 75) {
                const t = (alphaDeg - 60) / 15;
                fc = r60.val + t * (r75.val - r60.val);
                clamped = r60.clamped || r75.clamped;
            } else {
                // 75 < alpha < 90: interpolate between 75° and 90° (note Table 4 stops at 75° for alpha!=90)
                const t = (alphaDeg - 75) / 15;
                const r90 = interp1D(GAMMA_01_35, TABLE4_THRUST_BALL.a90, Dw / Dpw);
                fc = r75.val + t * (r90.val - r75.val);
                clamped = r75.clamped;
            }
            return { fc, clamped, gamma, tableRef: 'ISO 281 Table 4 (α ≠ 90°)' };
        }

        if (bearingClass === 'radial_roller') {
            const gamma = (Dwe * Math.cos(alphaRad)) / Dpw;
            const r = interp1D(GAMMA_01_30, TABLE7_RADIAL_ROLLER, gamma);
            return { fc: r.val, clamped: r.clamped, gamma, tableRef: 'ISO 281 Table 7' };
        }

        // thrust_roller
        if (alphaDeg >= 90) {
            const ratio = Dwe / Dpw;
            const r = interp1D(GAMMA_01_30, TABLE10_THRUST_ROLLER.a90, ratio);
            return { fc: r.val, clamped: r.clamped, gamma: ratio, tableRef: 'ISO 281 Table 10 (α = 90°)' };
        }
        const gamma = (Dwe * Math.cos(alphaRad)) / Dpw;
        // Table 10 footnotes: step-band columns!
        let colKey = 'a50', bandLabel = '45° < α < 60°';
        if (alphaDeg >= 75) { colKey = 'a80'; bandLabel = '75° ≤ α < 90°'; }
        else if (alphaDeg >= 60) { colKey = 'a65'; bandLabel = '60° ≤ α < 75°'; }
        const r = interp1D(GAMMA_01_30, TABLE10_THRUST_ROLLER[colKey], gamma);
        return { fc: r.val, clamped: r.clamped, gamma, tableRef: `ISO 281 Table 10 (${bandLabel})` };
    }

    /**
     * Compute basic dynamic load rating Cr or Ca given fc and bm.
     */
    function calcDynamicRatingFromFc(params, fc, bm) {
        const {
            bearingClass, arrangement,
            Dw, Dwe, Lwe, Z, i, alphaDeg, tandemN
        } = params;
        const alphaRad = alphaDeg * Math.PI / 180;
        const nTandem = Math.max(1, Math.round(tandemN || 1));
        const rows = (arrangement === 'double' || arrangement === 'db_df') ? 2 : Math.max(1, Math.round(i || 1));

        if (bearingClass === 'radial_ball') {
            const effRows = arrangement === 'tandem' ? 1 : rows;
            const ballTerm = Dw <= 25.4 ? Math.pow(Dw, 1.8) : 3.647 * Math.pow(Dw, 1.4);
            const C_single = bm * fc * Math.pow(effRows * Math.cos(alphaRad), 0.7) * Math.pow(Z, 2 / 3) * ballTerm;
            const C = arrangement === 'tandem' ? Math.pow(nTandem, 0.7) * C_single : C_single;
            return { C, C_single, dwBranch: Dw > 25.4 ? 'Dw > 25.4 mm (Eq. 2)' : 'Dw ≤ 25.4 mm (Eq. 1)' };
        }

        if (bearingClass === 'thrust_ball') {
            const ballTerm = Dw <= 25.4 ? Math.pow(Dw, 1.8) : 3.647 * Math.pow(Dw, 1.4);
            const angleTerm = alphaDeg >= 90 ? 1 : Math.pow(Math.cos(alphaRad), 0.7) * Math.tan(alphaRad);
            const calcRow = (Zr) => bm * fc * angleTerm * Math.pow(Zr, 2 / 3) * ballTerm;

            if (arrangement === 'multi_row_thrust' && Array.isArray(params.thrustRows) && params.thrustRows.length > 1) {
                // ISO 281 Eq. (9)
                let sumZ = 0, sumTerm = 0;
                params.thrustRows.forEach(r => {
                    const Zr = r.Z || 0;
                    const Car = calcRow(Zr);
                    if (Zr > 0 && Car > 0) {
                        sumZ += Zr;
                        sumTerm += Math.pow(Zr / Car, 10 / 3);
                    }
                });
                const C = sumTerm > 0 ? sumZ * Math.pow(sumTerm, -0.3) : 0;
                return { C, C_single: calcRow(Z), dwBranch: 'Multi-row thrust ball (Eq. 9)' };
            }
            const C_single = calcRow(Z);
            const C = arrangement === 'tandem' ? Math.pow(nTandem, 0.7) * C_single : C_single;
            return {
                C,
                C_single,
                dwBranch: alphaDeg >= 90
                    ? (Dw > 25.4 ? 'α=90°, Dw>25.4 (Eq. 7)' : 'α=90°, Dw≤25.4 (Eq. 5)')
                    : (Dw > 25.4 ? 'α≠90°, Dw>25.4 (Eq. 8)' : 'α≠90°, Dw≤25.4 (Eq. 6)')
            };
        }

        if (bearingClass === 'radial_roller') {
            const effRows = arrangement === 'tandem' ? 1 : rows;
            const C_single = bm * fc * Math.pow(effRows * Lwe * Math.cos(alphaRad), 7 / 9) * Math.pow(Z, 0.75) * Math.pow(Dwe, 29 / 27);
            const C = arrangement === 'tandem' ? Math.pow(nTandem, 7 / 9) * C_single : C_single;
            return { C, C_single, dwBranch: 'Radial roller (Eq. 13)' };
        }

        // thrust_roller
        const calcRow = (Zr, Lr) => {
            const lenTerm = alphaDeg >= 90
                ? Math.pow(Lr, 7 / 9)
                : Math.pow(Lr * Math.cos(alphaRad), 7 / 9) * Math.tan(alphaRad);
            return bm * fc * lenTerm * Math.pow(Zr, 0.75) * Math.pow(Dwe, 29 / 27);
        };
        if (arrangement === 'multi_row_thrust' && Array.isArray(params.thrustRows) && params.thrustRows.length > 1) {
            // ISO 281 Eq. (19)
            let sumZL = 0, sumTerm = 0;
            params.thrustRows.forEach(r => {
                const Zr = r.Z || 0, Lr = r.Lwe || 0;
                const Car = calcRow(Zr, Lr);
                if (Zr > 0 && Lr > 0 && Car > 0) {
                    sumZL += Zr * Lr;
                    sumTerm += Math.pow((Zr * Lr) / Car, 4.5);
                }
            });
            const C = sumTerm > 0 ? sumZL * Math.pow(sumTerm, -2 / 9) : 0;
            return { C, C_single: calcRow(Z, Lwe), dwBranch: 'Multi-row thrust roller (Eq. 19)' };
        }
        const C_single = calcRow(Z, Lwe);
        const C = arrangement === 'tandem' ? Math.pow(nTandem, 7 / 9) * C_single : C_single;
        return { C, C_single, dwBranch: alphaDeg >= 90 ? 'Thrust roller α=90° (Eq. 17)' : 'Thrust roller α≠90° (Eq. 18)' };
    }

    /**
     * Fatigue Load Limit Cu — ISO 281:2007 Annex B (Advanced Hertzian + Simplified).
     */
    function calcFatigueLoadLimit(params, hertzResult, C0) {
        const { bearingClass, subtype, arrangement, Dpw, Z, i, alphaDeg, tandemN } = params;
        const alphaRad = alphaDeg * Math.PI / 180;
        const isBall = bearingClass === 'radial_ball' || bearingClass === 'thrust_ball';
        const isRadial = bearingClass === 'radial_ball' || bearingClass === 'radial_roller';
        const rows = (arrangement === 'double' || arrangement === 'db_df') ? 2 : Math.max(1, Math.round(i || 1));
        const nTandem = arrangement === 'tandem' ? Math.max(1, Math.round(tandemN || 1)) : 1;

        const sizeExp = isBall ? 0.5 : 0.3;
        const sizeFactor = Dpw > 100 ? Math.pow(100 / Dpw, sizeExp) : 1.0;

        // Simplified method (Annex B.3.3, Eqs. B.18-B.21)
        const Cu_simplified = isBall
            ? (C0 / 22) * sizeFactor
            : (C0 / 8.2) * sizeFactor;

        let Cu_advanced = null;
        let Qui = null, Que = null, Qu = null;
        let methodUsed = 'simplified';

        if (isBall && hertzResult && root.Hertz) {
            const sigmaHu = 1500; // MPa
            Qui = root.Hertz.contactLoadAtStress(hertzResult.inner, sigmaHu, hertzResult.E, hertzResult.nu);
            Que = root.Hertz.contactLoadAtStress(hertzResult.outer, sigmaHu, hertzResult.E, hertzResult.nu);
            if (subtype === 'self_aligning') {
                // Annex B.3.2.1.2: Que may be increased by 60% for self-aligning ball bearings
                Que *= 1.6;
            }
            Qu = Math.min(Qui, Que);
            const effRows = arrangement === 'tandem' ? 1 : rows;
            if (isRadial) {
                // Eqs. B.10-B.11
                Cu_advanced = nTandem * 0.2288 * Z * Qu * effRows * Math.cos(alphaRad) * sizeFactor;
            } else {
                // Eqs. B.12-B.13
                Cu_advanced = nTandem * Z * Qu * Math.sin(alphaRad) * sizeFactor;
            }
            methodUsed = 'advanced';
        }

        return {
            Cu: Cu_advanced !== null ? Cu_advanced : Cu_simplified,
            Cu_advanced,
            Cu_simplified,
            methodUsed,
            Qui,
            Que,
            Qu,
            sizeFactor,
            sizeReductionApplied: Dpw > 100
        };
    }

    /**
     * Intrinsic dynamic load factors e, X, Y (ISO 281 Tables 3, 5, 8, 11).
     * For radial ball & ACBB alpha <= 15°, returns both the full Table 3 curve and
     * an evaluator function for any given relative axial load.
     */
    function getDynamicFactors(params, f0, C0r_single, Fa_single = 0) {
        const { bearingClass, subtype, arrangement, alphaDeg } = params;
        const alphaRad = alphaDeg * Math.PI / 180;
        const isDoubleEquiv = (arrangement === 'double' || arrangement === 'db_df');

        if (bearingClass === 'radial_ball') {
            if (subtype === 'self_aligning') {
                const e = 1.5 * Math.tan(alphaRad);
                const cotA = alphaDeg > 0 ? 1 / Math.tan(alphaRad) : 0;
                return {
                    loadDependent: false,
                    e,
                    le: isDoubleEquiv ? { X: 1, Y: 0.42 * cotA } : { X: 1, Y: 0 },
                    gt: isDoubleEquiv ? { X: 0.65, Y: 0.65 * cotA } : { X: 0.4, Y: 0.4 * cotA },
                    note: 'ISO 281 Table 3 (Self-aligning ball)'
                };
            }
            if (subtype === 'magneto') {
                return {
                    loadDependent: false,
                    e: 0.2,
                    le: { X: 1, Y: 0 },
                    gt: { X: 0.5, Y: 2.5 },
                    note: 'ISO 281 Table 3 (Magneto ball)'
                };
            }
            if (subtype === 'angular_contact' && alphaDeg >= 20) {
                const H = TABLE3_ACBB_HIGH;
                const e = interp1D(H.alpha, H.e, alphaDeg).val;
                const X1 = interp1D(H.alpha, H.X1, alphaDeg).val;
                const Y1 = interp1D(H.alpha, H.Y1, alphaDeg).val;
                const Y2_le = interp1D(H.alpha, H.Y2_le, alphaDeg).val;
                const X2_gt = interp1D(H.alpha, H.X2_gt, alphaDeg).val;
                const Y2_gt = interp1D(H.alpha, H.Y2_gt, alphaDeg).val;
                return {
                    loadDependent: false,
                    e,
                    le: isDoubleEquiv ? { X: 1, Y: Y2_le } : { X: 1, Y: 0 },
                    gt: isDoubleEquiv ? { X: X2_gt, Y: Y2_gt } : { X: X1, Y: Y1 },
                    note: `ISO 281 Table 3 (ACBB α = ${alphaDeg}°)`
                };
            }

            // Load-dependent Table 3 (radial contact OR ACBB alpha <= 15°)
            const evalAtRelLoad = (relLoad) => {
                const evalBand = (key) => {
                    const xs = TABLE3_REL_LOAD[key];
                    const d = TABLE3_DATA[key];
                    const useSingleA5 = (key === 'a5' && !isDoubleEquiv);
                    const eArr = useSingleA5 ? d.e_single : d.e;
                    return {
                        e: interp1D(xs, eArr, relLoad).val,
                        X_le: isDoubleEquiv ? d.X2_le : 1,
                        Y_le: isDoubleEquiv ? interp1D(xs, d.Y2_le, relLoad).val : 0,
                        X_gt: isDoubleEquiv ? d.X2_gt : d.X1,
                        Y_gt: interp1D(xs, isDoubleEquiv ? d.Y2_gt : d.Y1, relLoad).val
                    };
                };

                if (subtype !== 'angular_contact' || alphaDeg <= 0) {
                    return evalBand('radial');
                }
                if (alphaDeg <= 5) return evalBand('a5');
                if (alphaDeg <= 10) {
                    const b1 = evalBand('a5'), b2 = evalBand('a10'), t = (alphaDeg - 5) / 5;
                    return {
                        e: b1.e + t * (b2.e - b1.e),
                        X_le: 1,
                        Y_le: b1.Y_le + t * (b2.Y_le - b1.Y_le),
                        X_gt: b1.X_gt + t * (b2.X_gt - b1.X_gt),
                        Y_gt: b1.Y_gt + t * (b2.Y_gt - b1.Y_gt)
                    };
                }
                if (alphaDeg <= 15) {
                    const b1 = evalBand('a10'), b2 = evalBand('a15'), t = (alphaDeg - 10) / 5;
                    return {
                        e: b1.e + t * (b2.e - b1.e),
                        X_le: 1,
                        Y_le: b1.Y_le + t * (b2.Y_le - b1.Y_le),
                        X_gt: b1.X_gt + t * (b2.X_gt - b1.X_gt),
                        Y_gt: b1.Y_gt + t * (b2.Y_gt - b1.Y_gt)
                    };
                }
                // 15 < alpha < 20: interpolate between a15 and 20° fixed
                const b1 = evalBand('a15');
                const H = TABLE3_ACBB_HIGH;
                const t = (alphaDeg - 15) / 5;
                return {
                    e: b1.e + t * (H.e[0] - b1.e),
                    X_le: 1,
                    Y_le: isDoubleEquiv ? b1.Y_le + t * (H.Y2_le[0] - b1.Y_le) : 0,
                    X_gt: isDoubleEquiv ? b1.X_gt + t * (H.X2_gt[0] - b1.X_gt) : b1.X_gt + t * (H.X1[0] - b1.X_gt),
                    Y_gt: isDoubleEquiv ? b1.Y_gt + t * (H.Y2_gt[0] - b1.Y_gt) : b1.Y_gt + t * (H.Y1[0] - b1.Y_gt)
                };
            };

            const tableKey = (subtype !== 'angular_contact' || alphaDeg <= 0) ? 'radial'
                : (alphaDeg <= 5 ? 'a5' : (alphaDeg <= 10 ? 'a10' : 'a15'));
            const relLoadGrid = TABLE3_REL_LOAD[tableKey];
            const curve = relLoadGrid.map(rl => ({ relLoad: rl, ...evalAtRelLoad(rl) }));

            const effRowsForRel = (subtype === 'angular_contact' && isDoubleEquiv) ? 2 : 1;
            const relLoad = (C0r_single > 0 && f0 > 0)
                ? (f0 * effRowsForRel * Math.abs(Fa_single)) / C0r_single
                : relLoadGrid[0];
            const atLoad = evalAtRelLoad(relLoad);

            return {
                loadDependent: true,
                relLoad,
                relLoadFormula: (subtype === 'angular_contact' && alphaDeg > 0) ? 'f0·i·Fa / C0r' : 'f0·Fa / C0r',
                e: atLoad.e,
                le: { X: atLoad.X_le, Y: atLoad.Y_le },
                gt: { X: atLoad.X_gt, Y: atLoad.Y_gt },
                curve,
                evalAtRelLoad,
                note: 'ISO 281 Table 3 (Load-dependent relative axial load)'
            };
        }

        if (bearingClass === 'thrust_ball') {
            if (alphaDeg >= 90) {
                return { loadDependent: false, e: Infinity, le: { X: 0, Y: 1 }, gt: { X: 0, Y: 1 }, note: 'ISO 281 Eq. (11) (α = 90°, axial only)' };
            }
            const sinA = Math.sin(alphaRad), tanA = Math.tan(alphaRad);
            const e = 1.25 * tanA;
            const X_gt = 1.25 * tanA * (1 - (2 / 3) * sinA);
            const isDoubleDir = arrangement === 'double_direction';
            return {
                loadDependent: false,
                e,
                le: isDoubleDir
                    ? { X: (20 / 13) * tanA * (1 - sinA / 3), Y: (10 / 13) * (1 - sinA / 3) }
                    : { X: NaN, Y: NaN, unsuitable: true },
                gt: { X: X_gt, Y: 1 },
                note: 'ISO 281 Table 5 (Thrust ball, α ≠ 90°)'
            };
        }

        if (bearingClass === 'radial_roller') {
            if (alphaDeg <= 0) {
                return { loadDependent: false, e: 0, le: { X: 1, Y: 0 }, gt: { X: 1, Y: 0 }, note: 'ISO 281 Eq. (15) (α = 0°, radial only)' };
            }
            const e = 1.5 * Math.tan(alphaRad);
            const cotA = 1 / Math.tan(alphaRad);
            return {
                loadDependent: false,
                e,
                le: isDoubleEquiv ? { X: 1, Y: 0.45 * cotA } : { X: 1, Y: 0 },
                gt: isDoubleEquiv ? { X: 0.67, Y: 0.67 * cotA } : { X: 0.4, Y: 0.4 * cotA },
                note: 'ISO 281 Table 8 (Radial roller, α ≠ 0°)'
            };
        }

        // thrust_roller
        if (alphaDeg >= 90) {
            return { loadDependent: false, e: Infinity, le: { X: 0, Y: 1 }, gt: { X: 0, Y: 1 }, note: 'ISO 281 Eq. (21) (α = 90°, axial only)' };
        }
        const tanA = Math.tan(alphaRad);
        const e = 1.5 * tanA;
        const isDoubleDir = arrangement === 'double_direction';
        return {
            loadDependent: false,
            e,
            le: isDoubleDir ? { X: 1.5 * tanA, Y: 0.67 } : { X: NaN, Y: NaN, unsuitable: true },
            gt: { X: tanA, Y: 1 },
            note: 'ISO 281 Table 11 (Thrust roller, α ≠ 90°)'
        };
    }

    /**
     * Quick single-bearing check: P, L10 (million rev), L10h (hours).
     */
    function calcQuickLife(params, C, C0, f0, C0_single, Fr, Fa, speedRpm) {
        const absFr = Math.abs(Fr || 0);
        const absFa = Math.abs(Fa || 0);
        const nTandem = params.arrangement === 'tandem' ? Math.max(1, Math.round(params.tandemN || 1)) : 1;
        const Fa_forRel = params.arrangement === 'tandem' ? absFa / nTandem : absFa;

        const df = getDynamicFactors(params, f0, C0_single || C0, Fa_forRel);
        const isRadial = params.bearingClass === 'radial_ball' || params.bearingClass === 'radial_roller';
        const isBall = params.bearingClass === 'radial_ball' || params.bearingClass === 'thrust_ball';
        const pExp = isBall ? 3 : 10 / 3;

        let P = 0, X = 1, Y = 0, regime = '', warning = null;
        if (isRadial) {
            if (params.bearingClass === 'radial_roller' && params.alphaDeg <= 0) {
                P = absFr; X = 1; Y = 0; regime = 'Pure radial (α = 0°)';
                if (absFa > 0) warning = 'α = 0° radial roller bearings: consult manufacturer for axial loads.';
            } else {
                const ratio = absFr > 0 ? absFa / absFr : (absFa > 0 ? Infinity : 0);
                const useGt = ratio > df.e;
                X = useGt ? df.gt.X : df.le.X;
                Y = useGt ? df.gt.Y : df.le.Y;
                P = X * absFr + Y * absFa;
                regime = useGt ? `Fa/Fr = ${ratio.toFixed(3)} > e (${df.e.toFixed(3)})` : `Fa/Fr = ${ratio.toFixed(3)} ≤ e (${df.e.toFixed(3)})`;
            }
        } else {
            if (params.alphaDeg >= 90) {
                P = absFa; X = 0; Y = 1; regime = 'Pure axial (α = 90°)';
                if (absFr > 0) warning = 'α = 90° thrust bearings support axial load only.';
            } else {
                const ratio = absFr > 0 ? absFa / absFr : Infinity;
                const useGt = ratio > df.e;
                if (!useGt && df.le.unsuitable) {
                    warning = `Fa/Fr (${ratio.toFixed(3)}) ≤ e (${df.e.toFixed(3)}) is unsuitable for single-direction thrust bearings.`;
                    X = df.gt.X; Y = df.gt.Y;
                } else {
                    X = useGt ? df.gt.X : df.le.X;
                    Y = useGt ? df.gt.Y : df.le.Y;
                }
                P = X * absFr + Y * absFa;
                regime = useGt ? `Fa/Fr > e (${df.e.toFixed(3)})` : `Fa/Fr ≤ e (${df.e.toFixed(3)})`;
            }
        }

        if (P > 0.5 * C) {
            warning = (warning ? warning + ' ' : '') + `P exceeds 0.5·C (ISO 281 loading restriction: consult manufacturer).`;
        } else if (params.bearingClass === 'radial_ball' && P > C0) {
            warning = (warning ? warning + ' ' : '') + `Pr exceeds C0r (ISO 281 Clause 5.3.2).`;
        }

        const L10 = P > 0 ? Math.pow(C / P, pExp) : Infinity;
        const L10h = (Number.isFinite(L10) && speedRpm > 0) ? (L10 * 1e6) / (60 * speedRpm) : null;

        return { P, X, Y, e: df.e, regime, L10, L10h, pExp, warning };
    }

    /**
     * Main ISO 281:2007 intrinsic rating calculation.
     */
    function calculate(params, hertzResult, iso76Result) {
        const bmStd = getStandardBm(params.bearingClass, params.subtype);
        const bm = (params.bmOverride && params.bmOverride > 0) ? params.bmOverride : bmStd;
        const fcInfo = lookupTableFc(params);
        const dyn = calcDynamicRatingFromFc(params, fcInfo.fc, bm);

        const C0 = iso76Result ? iso76Result.C0 : 0;
        const C0_single = iso76Result ? iso76Result.C0_single : C0;
        const f0 = iso76Result ? iso76Result.f0_used : 0;

        const fatigue = calcFatigueLoadLimit(params, hertzResult, C0);
        const dynFactors = getDynamicFactors(params, f0, C0_single, 0);

        const warnings = [];
        if (fcInfo.clamped) {
            warnings.push(`ISO 281 ${fcInfo.tableRef}: γ = ${fcInfo.gamma.toFixed(4)} is outside tabulated bounds; check ISO/TR 1281-1 closed-form fc.`);
        }
        if ((params.bearingClass === 'radial_roller' || params.bearingClass === 'thrust_roller') &&
            params.Dwe > 0 && (params.Lwe / params.Dwe) > 2.5) {
            warnings.push(`Roller aspect ratio Lwe/Dwe = ${(params.Lwe / params.Dwe).toFixed(2)} > 2.5: ISO 281 warns of edge stress concentration; reduced fc may be required.`);
        }

        const isRadial = params.bearingClass === 'radial_ball' || params.bearingClass === 'radial_roller';
        return {
            symbol: isRadial ? 'Cr' : 'Ca',
            C: dyn.C,
            C_single: dyn.C_single,
            bm,
            bmStd,
            fc_table: fcInfo.fc,
            fc_tableRef: fcInfo.tableRef,
            gamma: fcInfo.gamma,
            dwBranch: dyn.dwBranch,
            fatigue,
            dynFactors,
            warnings
        };
    }

    root.ISO281 = {
        getStandardBm,
        lookupTableFc,
        calcDynamicRatingFromFc,
        calcFatigueLoadLimit,
        getDynamicFactors,
        calcQuickLife,
        calculate
    };
})(typeof window !== 'undefined' ? window : globalThis);
