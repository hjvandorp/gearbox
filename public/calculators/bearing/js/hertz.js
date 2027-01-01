/**
 * hertz.js — Shared Hertzian Point-Contact Mechanics Kernel.
 *
 * Used identically by:
 *   - ISO 76:2006 + A1:2017 Annex B (analytical static load rating factor f0)
 *   - ISO 281:2007 Annex B (advanced fatigue load limit Cu at sigma_Hu = 1500 MPa)
 *   - ISO/TS 16281:2008 Clause 4.2.1 (point-contact stiffness cP)
 *
 * All dimensions in mm, elastic modulus E in MPa (N/mm^2), forces in N.
 */
(function (root) {
    'use strict';

    /**
     * Complete elliptic integrals K(kappa) and E(kappa) where:
     *   kappa = a / b >= 1 (ratio of semi-major to semi-minor axis of contact ellipse)
     *   m = 1 - 1 / kappa^2  (parameter in [0, 1))
     *
     * Computed via Gauss's Arithmetic-Geometric Mean (AGM) to ~1e-15 precision in <= 7 iterations.
     */
    function ellipticKE(kappa) {
        if (!Number.isFinite(kappa) || kappa < 1) {
            return { K: Math.PI / 2, E: Math.PI / 2 };
        }
        if (kappa <= 1 + 1e-12) {
            return { K: Math.PI / 2, E: Math.PI / 2 };
        }
        const m = 1 - 1 / (kappa * kappa);
        let a = 1;
        let b = Math.sqrt(1 - m); // = 1 / kappa
        let sumC2 = m; // 2^0 * c_0^2 where c_0 = sqrt(m)
        let pow2 = 1;

        for (let iter = 0; iter < 30; iter++) {
            const aNext = 0.5 * (a + b);
            const bNext = Math.sqrt(a * b);
            const c = 0.5 * (a - b);
            pow2 *= 2;
            sumC2 += pow2 * c * c;
            a = aNext;
            b = bNext;
            if (Math.abs(a - b) <= 1e-15 * a) break;
        }
        const K = Math.PI / (2 * a);
        const E = K * (1 - 0.5 * sumC2);
        return { K, E };
    }

    /**
     * Evaluate g(kappa) = 1 - [2 / (kappa^2 - 1)] * [K(kappa)/E(kappa) - 1]
     * Smoothly equals 0 as kappa -> 1+ and approaches 1 as kappa -> infinity.
     */
    function fRhoFromKappa(kappa) {
        if (kappa <= 1 + 1e-9) {
            // Series expansion near kappa = 1: m = 1 - 1/kappa^2 -> 0
            // K/E - 1 = m/2 + 5*m^2/16 + ..., 2/(kappa^2-1) = 2*(1-m)/m
            // => g(kappa) = 1 - (1-m)*(1 + 5*m/8) = 3*m/8 + ...
            const m = Math.max(0, 1 - 1 / (kappa * kappa));
            return (3 / 8) * m;
        }
        const { K, E } = ellipticKE(kappa);
        return 1 - (2 / (kappa * kappa - 1)) * (K / E - 1);
    }

    /**
     * Solve ISO 76 (B.1) / ISO 281 (B.2) / ISO/TS 16281 (Eq. 2):
     *   1 - [2 / (kappa^2 - 1)] * [K(kappa)/E(kappa) - 1] - F_rho = 0
     * for kappa >= 1 given relative curvature difference F_rho in [0, 1).
     */
    function solveKappa(fRho) {
        const target = Math.abs(fRho);
        if (!Number.isFinite(target) || target <= 1e-12) {
            return { kappa: 1, K: Math.PI / 2, E: Math.PI / 2 };
        }
        if (target >= 0.9999999) {
            const k = 1e4;
            const { K, E } = ellipticKE(k);
            return { kappa: k, K, E };
        }

        // g(kappa) is strictly monotonically increasing on [1, inf)
        // Bracket in log(kappa - 1) space for ultra-clean convergence even when kappa >> 1
        let lo = 1.0;
        let hi = 2.0;
        while (fRhoFromKappa(hi) < target && hi < 1e7) {
            lo = hi;
            hi *= 2.0;
        }

        // Bisection + secant hybrid for guaranteed 1e-13 accuracy
        for (let iter = 0; iter < 80; iter++) {
            const mid = 0.5 * (lo + hi);
            const fMid = fRhoFromKappa(mid);
            if (Math.abs(fMid - target) < 1e-13 || (hi - lo) < 1e-13 * mid) {
                const { K, E } = ellipticKE(mid);
                return { kappa: mid, K, E };
            }
            if (fMid < target) lo = mid;
            else hi = mid;
        }
        const kappa = 0.5 * (lo + hi);
        const { K, E } = ellipticKE(kappa);
        return { kappa, K, E };
    }

    /**
     * Compute inner and outer ring point-contact Hertzian parameters for a ball bearing.
     *
     * @param {Object} p
     * @param {number} p.Dw   Nominal ball diameter [mm]
     * @param {number} p.Dpw  Pitch diameter [mm]
     * @param {number} p.alphaDeg Nominal contact angle [deg]
     * @param {number} p.ri   Inner ring / shaft washer groove radius [mm] (use Infinity for flat)
     * @param {number} p.re   Outer ring / housing washer groove radius [mm] (use Infinity for flat/cylindrical)
     * @param {number} [p.E=207000]  Elastic modulus [MPa]
     * @param {number} [p.nu=0.3]    Poisson's ratio [-]
     */
    function analyzeBallContacts(p) {
        const Dw = p.Dw;
        const Dpw = p.Dpw;
        const alphaRad = (p.alphaDeg || 0) * Math.PI / 180;
        const gamma = (Dw * Math.cos(alphaRad)) / Dpw;
        const E = p.E || 207000;
        const nu = (p.nu !== undefined && Number.isFinite(p.nu)) ? p.nu : 0.3;

        const inv2ri = (Number.isFinite(p.ri) && p.ri > 0) ? (Dw / (2 * p.ri)) : 0;
        const inv2re = (Number.isFinite(p.re) && p.re > 0) ? (Dw / (2 * p.re)) : 0;

        // Curvature sums (ISO 76 B.4-B.5 / ISO 281 B.5-B.6 / ISO/TS 16281 Eqs. 5-6)
        const denomI = 2 + gamma / (1 - gamma) - inv2ri;
        const denomE = 2 - gamma / (1 + gamma) - inv2re;

        const sumRhoI = (2 / Dw) * denomI;
        const sumRhoE = (2 / Dw) * denomE;

        // Relative curvature differences (ISO 76 B.6-B.7 / ISO 281 B.7-B.8 / ISO/TS 16281 Eqs. 7-8)
        const fRhoI = (gamma / (1 - gamma) + inv2ri) / denomI;
        const fRhoE = (-gamma / (1 + gamma) + inv2re) / denomE;

        const solI = solveKappa(fRhoI);
        const solE = solveKappa(fRhoE);

        // ISO/TS 16281 Eq. (11) combined point-contact stiffness cP [N / mm^(3/2)]
        const termI = solI.K * Math.cbrt(sumRhoI / (solI.kappa * solI.kappa * solI.E));
        const termE = solE.K * Math.cbrt(sumRhoE / (solE.kappa * solE.kappa * solE.E));
        const cP = 1.48 * (E / (1 - nu * nu)) * Math.pow(termI + termE, -1.5);

        return {
            gamma,
            E,
            nu,
            inner: {
                ri: p.ri,
                fi: Number.isFinite(p.ri) ? p.ri / Dw : Infinity,
                denom: denomI,
                sumRho: sumRhoI,
                fRho: fRhoI,
                kappa: solI.kappa,
                K: solI.K,
                E_ell: solI.E
            },
            outer: {
                re: p.re,
                fe: Number.isFinite(p.re) ? p.re / Dw : Infinity,
                denom: denomE,
                sumRho: sumRhoE,
                fRho: fRhoE,
                kappa: solE.kappa,
                K: solE.K,
                E_ell: solE.E
            },
            cP
        };
    }

    /**
     * Single-contact load Q [N] at a given maximum Hertzian contact stress sigma_max [MPa]
     * (ISO 281 Annex B Eq. B.1):
     *   Q = sigma^3 * (32 * pi * kappa / 3) * [ ((1 - nu^2) / E) * (E(kappa) / sumRho) ]^2
     */
    function contactLoadAtStress(contact, sigmaMaxMPa, E = 207000, nu = 0.3) {
        const factor = ((1 - nu * nu) / E) * (contact.E_ell / contact.sumRho);
        return Math.pow(sigmaMaxMPa, 3) * (32 * Math.PI * contact.kappa / 3) * factor * factor;
    }

    root.Hertz = {
        ellipticKE,
        fRhoFromKappa,
        solveKappa,
        analyzeBallContacts,
        contactLoadAtStress
    };
})(typeof window !== 'undefined' ? window : globalThis);
