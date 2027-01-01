/**
 * ISO-TR-1281.js — ISO/TR 1281-1:2021 & ISO/TR 1281-2:2008
 * (Explanatory notes on ISO 281 — Closed-form fc for arbitrary conformity,
 *  continuous X/Y/e, operating contact angle alpha', and 3-parameter Weibull a1)
 */
(function (root) {
    'use strict';

    const A1_FACTOR = 98.0665;    // 0.089 * A1 [N, mm]
    const B1_RADIAL = 551.13373;  // 0.483 * B1 [N, mm]
    const B1_THRUST90 = 472.45388;// 0.41  * B1 [N, mm]

    /**
     * Standard ISO/TR 1281-1:2021 Tables 1 & 2 reduction factors & reference conformities.
     */
    function getStandardParameters(bearingClass, subtype, arrangement, alphaDeg) {
        const alphaRad = alphaDeg * Math.PI / 180;
        if (bearingClass === 'radial_ball') {
            if (subtype === 'self_aligning') {
                return { fi_std: 0.53, fe_std: null, lambda: 1.0, eta: 1.0, note: 'Self-aligning ball (λ=1.0)' };
            }
            if (subtype === 'magneto') {
                return { fi_std: 0.52, fe_std: Infinity, lambda: 0.95, eta: 1.0, note: 'Magneto ball (λ=0.95, re=∞)' };
            }
            const isDoubleRadial = (subtype === 'deep_groove' || subtype === 'filling_slot' || subtype === 'insert') &&
                                   (arrangement === 'double' || arrangement === 'db_df');
            return {
                fi_std: 0.52,
                fe_std: 0.52,
                lambda: isDoubleRadial ? 0.90 : 0.95,
                eta: 1.0,
                note: isDoubleRadial ? 'Double-row radial ball (λ=0.90)' : 'Single/ACBB radial ball (λ=0.95)'
            };
        }
        if (bearingClass === 'thrust_ball') {
            return {
                fi_std: 0.535,
                fe_std: 0.535,
                lambda: 0.90,
                eta: 1 - Math.sin(alphaRad) / 3,
                note: 'Thrust ball (λ=0.90, η=1−sin(α)/3)'
            };
        }
        if (bearingClass === 'radial_roller') {
            return { lambdaNu: 0.83, eta: 1.0, note: 'Radial roller (λν=0.83)' };
        }
        return {
            lambdaNu: 0.73,
            eta: 1 - 0.15 * Math.sin(alphaRad),
            note: 'Thrust roller (λν=0.73, η=1−0.15·sin(α))'
        };
    }

    /**
     * Exact closed-form fc per ISO/TR 1281-1:2021 Formulae (15), (20), (25), (34), (38), (42).
     * Supports arbitrary inner/outer groove conformities fi = ri/Dw, fe = re/Dw!
     */
    function calcClosedFormFc(params, fiOverride, feOverride) {
        const { bearingClass, subtype, arrangement, Dw, Dwe, Dpw, alphaDeg } = params;
        const alphaRad = alphaDeg * Math.PI / 180;
        const std = getStandardParameters(bearingClass, subtype, arrangement, alphaDeg);

        if (bearingClass === 'radial_ball') {
            const gamma = (Dw * Math.cos(alphaRad)) / Dpw;
            const fi = Number.isFinite(fiOverride) ? fiOverride : std.fi_std;
            let fe = feOverride !== undefined ? feOverride : std.fe_std;
            if (subtype === 'self_aligning' && !Number.isFinite(fe)) {
                fe = 0.5 * (1 / gamma + 1);
            }
            if (subtype === 'magneto') fe = Infinity;

            const termI = Math.pow((2 * fi) / (2 * fi - 1), 0.41);
            let ratioIE;
            if (!Number.isFinite(fe)) {
                // re -> Infinity => (ri/re)*((2*re - Dw)/(2*ri - Dw)) -> 2*fi / (2*fi - 1)
                ratioIE = (2 * fi) / (2 * fi - 1);
            } else {
                ratioIE = (fi / fe) * ((2 * fe - 1) / (2 * fi - 1));
            }

            const geom = Math.pow(gamma, 0.3) * Math.pow(1 - gamma, 1.39) / Math.pow(1 + gamma, 1 / 3);
            const innerBracket = 1.04 * Math.pow(ratioIE, 0.41) * Math.pow((1 - gamma) / (1 + gamma), 1.72);
            const fc = A1_FACTOR * 0.41 * std.lambda * termI * geom * Math.pow(1 + Math.pow(innerBracket, 10 / 3), -0.3);
            return { fc, gamma, fi, fe, lambda: std.lambda, formula: 'ISO/TR 1281-1 Formula (15)' };
        }

        if (bearingClass === 'thrust_ball') {
            const fi = Number.isFinite(fiOverride) ? fiOverride : std.fi_std;
            const fe = Number.isFinite(feOverride) ? feOverride : std.fe_std;
            const termI = Math.pow((2 * fi) / (2 * fi - 1), 0.41);
            const ratioIE = (fi / fe) * ((2 * fe - 1) / (2 * fi - 1));

            if (alphaDeg >= 90) {
                // Formula (25)
                const gamma = Dw / Dpw;
                const innerBracket = Math.pow(ratioIE, 0.41);
                const fc = A1_FACTOR * std.lambda * std.eta * termI * Math.pow(gamma, 0.3) *
                           Math.pow(1 + Math.pow(innerBracket, 10 / 3), -0.3);
                return { fc, gamma, fi, fe, lambda: std.lambda, eta: std.eta, formula: 'ISO/TR 1281-1 Formula (25)' };
            }
            // Formula (20)
            const gamma = (Dw * Math.cos(alphaRad)) / Dpw;
            const geom = Math.pow(gamma, 0.3) * Math.pow(1 - gamma, 1.39) / Math.pow(1 + gamma, 1 / 3);
            const innerBracket = Math.pow(ratioIE, 0.41) * Math.pow((1 - gamma) / (1 + gamma), 1.72);
            const fc = A1_FACTOR * std.lambda * std.eta * termI * geom * Math.pow(1 + Math.pow(innerBracket, 10 / 3), -0.3);
            return { fc, gamma, fi, fe, lambda: std.lambda, eta: std.eta, formula: 'ISO/TR 1281-1 Formula (20)' };
        }

        if (bearingClass === 'radial_roller') {
            // Formula (34)
            const gamma = (Dwe * Math.cos(alphaRad)) / Dpw;
            const geom = Math.pow(gamma, 2 / 9) * Math.pow(1 - gamma, 29 / 27) / Math.pow(1 + gamma, 0.25);
            const innerBracket = 1.04 * Math.pow((1 - gamma) / (1 + gamma), 143 / 108);
            const fc = B1_RADIAL * 0.377 * std.lambdaNu * geom * Math.pow(1 + Math.pow(innerBracket, 4.5), -2 / 9);
            return { fc, gamma, lambdaNu: std.lambdaNu, formula: 'ISO/TR 1281-1 Formula (34)' };
        }

        // thrust_roller
        if (alphaDeg >= 90) {
            // Formula (42)
            const gamma = Dwe / Dpw;
            const fc = B1_THRUST90 * std.lambdaNu * std.eta * Math.pow(gamma, 2 / 9);
            return { fc, gamma, lambdaNu: std.lambdaNu, eta: std.eta, formula: 'ISO/TR 1281-1 Formula (42)' };
        }
        // Formula (38)
        const gamma = (Dwe * Math.cos(alphaRad)) / Dpw;
        const geom = Math.pow(gamma, 2 / 9) * Math.pow(1 - gamma, 29 / 27) / Math.pow(1 + gamma, 0.25);
        const innerBracket = Math.pow((1 - gamma) / (1 + gamma), 143 / 108);
        const fc = B1_RADIAL * std.lambdaNu * std.eta * geom * Math.pow(1 + Math.pow(innerBracket, 4.5), -2 / 9);
        return { fc, gamma, lambdaNu: std.lambdaNu, eta: std.eta, formula: 'ISO/TR 1281-1 Formula (38)' };
    }

    /**
     * ISO/TR 1281-2:2008 Formula (12) — 3-parameter Weibull reliability factor a1(S).
     * @param {number} reliabilityPct Reliability S in (0, 100), e.g., 90, 95, 99
     */
    function calcA1(reliabilityPct) {
        if (reliabilityPct <= 0 || reliabilityPct >= 100) return NaN;
        return 0.95 * Math.pow(Math.log(100 / reliabilityPct) / Math.log(100 / 90), 2 / 3) + 0.05;
    }

    /**
     * Main ISO/TR 1281 calculation: computes both standard-conformity closed-form fc
     * and actual-conformity closed-form fc (and corresponding Cr/Ca).
     */
    function calculate(params, bm) {
        const isBall = params.bearingClass === 'radial_ball' || params.bearingClass === 'thrust_ball';
        const fcStd = calcClosedFormFc(params);
        const fiActual = (isBall && params.ri > 0 && params.Dw > 0) ? params.ri / params.Dw : undefined;
        const feActual = (isBall && params.re > 0 && params.Dw > 0) ? params.re / params.Dw : undefined;
        const fcActual = isBall ? calcClosedFormFc(params, fiActual, feActual) : fcStd;

        let C_closedFormStd = null;
        let C_closedFormActual = null;
        if (root.ISO281) {
            C_closedFormStd = root.ISO281.calcDynamicRatingFromFc(params, fcStd.fc, bm).C;
            C_closedFormActual = root.ISO281.calcDynamicRatingFromFc(params, fcActual.fc, bm).C;
        }

        const conformityDeltaPct = (C_closedFormStd > 0 && C_closedFormActual > 0)
            ? ((C_closedFormActual - C_closedFormStd) / C_closedFormStd) * 100
            : 0;

        return {
            fc_closedFormStd: fcStd.fc,
            fc_closedFormActual: fcActual.fc,
            C_closedFormStd,
            C_closedFormActual,
            conformityDeltaPct,
            formula: fcActual.formula,
            fiActual: fcActual.fi,
            feActual: fcActual.fe
        };
    }

    root.ISOTR1281 = {
        getStandardParameters,
        calcClosedFormFc,
        calcA1,
        calculate
    };
})(typeof window !== 'undefined' ? window : globalThis);
