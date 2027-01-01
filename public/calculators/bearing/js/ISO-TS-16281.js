/**
 * ISO-TS-16281.js — ISO/TS 16281:2008 + Technical Corrigendum 1:2009
 * (Intrinsic bearing contact geometry, reference groove/roller profiles,
 *  stiffness cP / cL / cs, single-element ratings Qci / Qce, lamina ratings qci / qce,
 *  and approximate edge stress riser f[k]).
 */
(function (root) {
    'use strict';

    /**
     * ISO/TS 16281 Clause 6 (Eqs. 72–85) — Reference internal geometries
     * when manufacturer data is unavailable.
     */
    function getReferenceGeometry(params) {
        const { bearingClass, subtype, Dw, Dwe, Dpw, alphaDeg } = params;
        const alphaRad = alphaDeg * Math.PI / 180;

        if (bearingClass === 'radial_ball') {
            const gamma = (Dw * Math.cos(alphaRad)) / Dpw;
            if (subtype === 'self_aligning') {
                return {
                    ri: 0.53 * Dw,
                    re: 0.5 * (1 + 1 / gamma) * Dw,
                    fi: 0.53,
                    fe: 0.5 * (1 + 1 / gamma),
                    note: 'ISO/TS 16281 Clause 6: ri = 0.53·Dw, re = 0.5·(1+1/γ)·Dw'
                };
            }
            if (subtype === 'magneto') {
                return {
                    ri: 0.52 * Dw,
                    re: Infinity,
                    fi: 0.52,
                    fe: Infinity,
                    note: 'ISO/TS 16281 / ISO 281: ri = 0.52·Dw, re = ∞ (cylindrical outer)'
                };
            }
            return {
                ri: 0.52 * Dw,
                re: 0.53 * Dw,
                fi: 0.52,
                fe: 0.53,
                note: 'ISO/TS 16281 Clause 6: ri = 0.52·Dw, re = 0.53·Dw'
            };
        }

        if (bearingClass === 'thrust_ball') {
            return {
                ri: 0.54 * Dw,
                re: 0.54 * Dw,
                fi: 0.54,
                fe: 0.54,
                note: 'ISO/TS 16281 Clause 6: ri = re = 0.54·Dw'
            };
        }

        if (bearingClass === 'radial_roller' && subtype === 'spherical') {
            const re = Dpw / (2 * Math.cos(alphaRad)) + Dwe / 2;
            return {
                ri: re,
                re,
                Rp: 0.97 * re,
                profileType: 'spherical_crown',
                note: 'ISO/TS 16281 Eqs. (74)-(76): re = ri = Dpw/(2·cos α) + Dwe/2, Rp = 0.97·re'
            };
        }

        if (bearingClass === 'thrust_roller' && subtype === 'spherical') {
            const re = (Dpw + Dwe * Math.SQRT1_2) / (2 * Math.cos(alphaRad));
            return {
                ri: re,
                re,
                Rp: 0.97 * re,
                profileType: 'spherical_crown',
                note: 'ISO/TS 16281 Eqs. (82)-(84): re = ri = (Dpw + Dwe·cos 45°)/(2·cos α), Rp = 0.97·re'
            };
        }

        if (subtype === 'tapered') {
            return {
                profileType: 'log_trb',
                note: 'ISO/TS 16281 Eqs. (77)/(85): P(xk) = 0.00045·Dwe·ln[1/(1-(2xk/Lwe)²)]'
            };
        }

        return {
            profileType: 'log_crb',
            note: 'ISO/TS 16281 Eqs. (42)-(44): Logarithmic CRB/NRB roller profile'
        };
    }

    /**
     * Evaluate roller profile relief P(xk) [mm] across ns laminae (k = 1..ns).
     */
    function buildRollerProfile(Dwe, Lwe, ns, profileType, customDropUm = 10, Rp = null) {
        const N = Math.max(30, Math.round(ns || 31));
        const dx = Lwe / N;
        const slices = [];

        for (let k = 1; k <= N; k++) {
            const xk = -Lwe / 2 + (k - 0.5) * dx;
            const ax = Math.abs(xk);
            let P = 0;

            if (profileType === 'log_trb') {
                const u = Math.min(0.9995, (2 * ax) / Lwe);
                P = 0.00045 * Dwe * Math.log(1 / (1 - u * u));
            } else if (profileType === 'spherical_crown' && Rp > 0) {
                P = Rp - Math.sqrt(Math.max(0, Rp * Rp - xk * xk));
            } else if (profileType === 'custom_log') {
                const u = Math.min(0.9995, (2 * ax) / Lwe);
                const dropMm = (customDropUm || 10) * 1e-3;
                // Scaled logarithmic profile normalized so P(0.95*Lwe/2) ~ dropMm
                P = (dropMm / Math.log(1 / (1 - 0.95 * 0.95))) * Math.log(1 / (1 - u * u));
            } else {
                // Default: log_crb (Eqs. 42-44)
                if (Lwe <= 2.5 * Dwe) {
                    const u = Math.min(0.9995, (2 * ax) / Lwe);
                    P = 0.00035 * Dwe * Math.log(1 / (1 - u * u));
                } else {
                    const flatHalf = (Lwe - 2.5 * Dwe) / 2;
                    if (ax <= flatHalf) {
                        P = 0;
                    } else {
                        const u = Math.min(0.9995, (2 * ax - (Lwe - 2.5 * Dwe)) / (2.5 * Dwe));
                        P = 0.00050 * Dwe * Math.log(1 / (1 - u * u));
                    }
                }
            }

            // ISO/TS 16281 Eq. (60) approximate edge stress concentration factor f[k]
            const arg = 1.985 * Math.abs((2 * k - N - 1) / (2 * N - 2));
            let fk = 1.0;
            if (arg > 0 && arg < 0.9999) {
                fk = 1 - 0.01 / Math.log(arg);
            } else if (arg >= 0.9999) {
                // Near exact end of roller where ln(arg) approaches 0-
                fk = 1 - 0.01 / Math.log(0.9925);
            }

            slices.push({ k, xk, P_mm: P, P_um: P * 1000, fk });
        }
        return slices;
    }

    /**
     * Single-rolling-element basic dynamic load ratings Qci, Qce [N]
     * (and lamina ratings qci, qce [N] for roller bearings).
     *
     * Incorporates Technical Corrigendum 1:2009 fix to Eqs. (19)-(20):
     * denominator uses (cos alpha) * i^0.7 (NOT (cos alpha)_i^0.7).
     */
    function calcElementRatings(params, C_rating, ns = 31) {
        const { bearingClass, arrangement, Dw, Dwe, Lwe, Dpw, Z, i, alphaDeg, ri, re } = params;
        const alphaRad = alphaDeg * Math.PI / 180;
        const rows = (arrangement === 'double' || arrangement === 'db_df') ? 2 : Math.max(1, Math.round(i || 1));
        const isBall = bearingClass === 'radial_ball' || bearingClass === 'thrust_ball';

        if (isBall) {
            const gamma = (Dw * Math.cos(alphaRad)) / Dpw;
            let confTerm = 1.0;
            if (Number.isFinite(ri) && ri > 0) {
                if (!Number.isFinite(re)) {
                    confTerm = Math.pow((2 * ri) / (2 * ri - Dw), 0.41);
                } else if (re > 0) {
                    confTerm = Math.pow((ri / re) * ((2 * re - Dw) / (2 * ri - Dw)), 0.41);
                }
            }

            if (bearingClass === 'radial_ball') {
                // Eqs. (19)-(20) with Corrigendum 1:2009 fix: (cos alpha) * i^0.7
                const ratio = 1.044 * Math.pow((1 - gamma) / (1 + gamma), 1.72) * confTerm;
                const denomBase = Z * Math.cos(alphaRad) * Math.pow(rows, 0.7);
                const Qci = (C_rating / (0.407 * denomBase)) * Math.pow(1 + Math.pow(ratio, 10 / 3), 0.3);
                const Qce = (C_rating / (0.389 * denomBase)) * Math.pow(1 + Math.pow(ratio, -10 / 3), 0.3);
                return { Qci, Qce, formula: 'ISO/TS 16281 Eqs. (19)-(20) + Cor 1:2009' };
            }

            // Thrust ball
            if (alphaDeg >= 90) {
                // Eqs. (23)-(24)
                const ratio = confTerm;
                const Qci = (C_rating / Z) * Math.pow(1 + Math.pow(ratio, 10 / 3), 0.3);
                const Qce = (C_rating / Z) * Math.pow(1 + Math.pow(ratio, -10 / 3), 0.3);
                return { Qci, Qce, formula: 'ISO/TS 16281 Eqs. (23)-(24)' };
            }
            // Eqs. (21)-(22)
            const ratio = Math.pow((1 - gamma) / (1 + gamma), 1.72) * confTerm;
            const denomBase = Z * Math.sin(alphaRad);
            const Qci = (C_rating / denomBase) * Math.pow(1 + Math.pow(ratio, 10 / 3), 0.3);
            const Qce = (C_rating / denomBase) * Math.pow(1 + Math.pow(ratio, -10 / 3), 0.3);
            return { Qci, Qce, formula: 'ISO/TS 16281 Eqs. (21)-(22)' };
        }

        // Roller bearings
        const gamma = (Dwe * Math.cos(alphaRad)) / Dpw;
        const N = Math.max(30, Math.round(ns || 31));
        let Qci, Qce, formula;

        if (bearingClass === 'radial_roller') {
            // Eqs. (47)-(49), lambda*nu = 0.83
            const lambdaNu = 0.83;
            const ratio = 1.038 * Math.pow((1 - gamma) / (1 + gamma), 143 / 108);
            const denomBase = Z * Math.cos(alphaRad) * Math.pow(rows, 7 / 9);
            Qci = (1 / lambdaNu) * (C_rating / (0.378 * denomBase)) * Math.pow(1 + Math.pow(ratio, 4.5), 2 / 9);
            Qce = (1 / lambdaNu) * (C_rating / (0.364 * denomBase)) * Math.pow(1 + Math.pow(ratio, -4.5), 2 / 9);
            formula = 'ISO/TS 16281 Eqs. (47)-(49)';
        } else if (alphaDeg >= 90) {
            // Eqs. (54)-(55), lambda*nu = 0.73
            const lambdaNu = 0.73;
            Qci = (1 / lambdaNu) * (C_rating / Z) * Math.pow(2, 2 / 9);
            Qce = Qci;
            formula = 'ISO/TS 16281 Eqs. (54)-(55)';
        } else {
            // Eqs. (50)-(52), lambda*nu = 0.73
            const lambdaNu = 0.73;
            const ratio = Math.pow((1 - gamma) / (1 + gamma), 143 / 108);
            const denomBase = Z * Math.sin(alphaRad);
            Qci = (1 / lambdaNu) * (C_rating / denomBase) * Math.pow(1 + Math.pow(ratio, 4.5), 2 / 9);
            Qce = (1 / lambdaNu) * (C_rating / denomBase) * Math.pow(1 + Math.pow(ratio, -4.5), 2 / 9);
            formula = 'ISO/TS 16281 Eqs. (50)-(52)';
        }

        // Lamina basic dynamic load ratings (Eqs. 56-57)
        const qci = Qci * Math.pow(1 / N, 7 / 9);
        const qce = Qce * Math.pow(1 / N, 7 / 9);
        return { Qci, Qce, qci, qce, ns: N, formula };
    }

    /**
     * Main ISO/TS 16281 intrinsic calculation.
     */
    function calculate(params, hertzResult, C_rating) {
        const isBall = params.bearingClass === 'radial_ball' || params.bearingClass === 'thrust_ball';
        const refGeom = getReferenceGeometry(params);
        const ns = Math.max(30, Math.round(params.ns || 31));
        const elemRatings = calcElementRatings(params, C_rating, ns);

        if (isBall) {
            const ri = params.ri;
            const re = params.re;
            const Dw = params.Dw;
            const Dpw = params.Dpw;
            const clearance = params.clearanceMm || 0;
            const A = (Number.isFinite(ri) && Number.isFinite(re)) ? (ri + re - Dw) : null;
            let alpha0Deg = params.alphaDeg;
            if (A && A > 0 && params.alphaDeg === 0 && clearance > 0 && clearance < 2 * A) {
                alpha0Deg = Math.acos(1 - clearance / (2 * A)) * 180 / Math.PI;
            }
            const Ri = (Number.isFinite(ri) && ri > 0)
                ? (Dpw / 2 + (ri - Dw / 2) * Math.cos(alpha0Deg * Math.PI / 180))
                : null;

            return {
                isBall: true,
                refGeom,
                cP: hertzResult ? hertzResult.cP : null,
                A,
                alpha0Deg,
                Ri,
                ...elemRatings
            };
        }

        // Roller bearings: Palmgren line-contact stiffness cL and lamina stiffness cs (Eqs. 35, 37)
        const cL = 35948 * Math.pow(params.Lwe, 8 / 9);
        const cs = cL / ns;
        const profileType = params.rollerProfile || refGeom.profileType || 'log_crb';
        const slices = buildRollerProfile(params.Dwe, params.Lwe, ns, profileType, params.customDropUm, refGeom.Rp);

        return {
            isBall: false,
            refGeom,
            cL,
            cs,
            ns,
            profileType,
            slices,
            maxProfileDropUm: slices.length ? Math.max(...slices.map(s => s.P_um)) : 0,
            ...elemRatings
        };
    }

    root.ISOTS16281 = {
        getReferenceGeometry,
        buildRollerProfile,
        calcElementRatings,
        calculate
    };
})(typeof window !== 'undefined' ? window : globalThis);
