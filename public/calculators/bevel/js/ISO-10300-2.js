/**
 * ISO-10300-2.js — Surface Durability (Pitting) of Bevel & Hypoid Gears per ISO 10300-2:2014.
 *
 * Implements:
 *   - Clause 6: Method B1 (sigma_H0-B1, ZM-B, ZLS, ZE, ZK / Annex A ZS, ZHyp, sigma_H, sigma_HP, SH)
 *   - Clause 7: Method B2 (sigma_H0-B2, iterative ZI, ZFW, ZA, sigma_H, sigma_HP, SH)
 *   - Clause 8: Common factors (ZE, ZL, Zv, ZR Method B & C, ZW, ZNT Table 4)
 */
(function (root) {
    'use strict';

    const DEG2RAD = Math.PI / 180;
    const RAD2DEG = 180 / Math.PI;
    const sind = d => Math.sin(d * DEG2RAD);
    const cosd = d => Math.cos(d * DEG2RAD);
    const tand = d => Math.tan(d * DEG2RAD);
    const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
    const acosd = x => Math.acos(clamp(x, -1, 1)) * RAD2DEG;
    const atand = x => Math.atan(x) * RAD2DEG;

    /* =========================================================================
     * Clause 8 — Common Factors (ZNT, ZL, Zv, ZR, ZW)
     * ========================================================================= */
    function calcZNT(materialClass, NL, extendedOpt = false) {
        if (!Number.isFinite(NL) || NL <= 0) return 1.0;
        let N_stat, Z_stat, N_knee;
        if (['GG', 'NT', 'NV'].includes(materialClass)) {
            N_stat = 1e5;
            Z_stat = materialClass === 'NV' ? 1.1 : 1.3;
            N_knee = 2e6;
        } else {
            // St, V, Eh, IF, GGG, GTS
            N_stat = 1e5;
            Z_stat = 1.6;
            N_knee = 5e7;
        }
        if (NL <= N_stat) return Z_stat;
        if (NL <= N_knee) {
            const t = (Math.log10(NL) - Math.log10(N_stat)) / (Math.log10(N_knee) - Math.log10(N_stat));
            return Math.pow(10, Math.log10(Z_stat) * (1 - t));
        }
        if (extendedOpt) return 1.0;
        const N_ext = 1e10;
        if (NL >= N_ext) return 0.85;
        const t = (Math.log10(NL) - Math.log10(N_knee)) / (Math.log10(N_ext) - Math.log10(N_knee));
        return Math.pow(10, Math.log10(0.85) * t);
    }

    function calcLubricantFactors({ nu40 = 100, vmt2 = 5, Rz1 = 3.2, Rz2 = 3.2, rho = 25, sigmaHlimSoft = 1000, method = 'B', finish = 'ground' } = {}) {
        const sh = clamp(sigmaHlimSoft, 850, 1200);
        const Rz10 = 0.5 * (Rz1 + Rz2) * Math.cbrt(10 / Math.max(0.5, rho));                         // (57)
        if (method === 'C') {
            let prod = 0.92;
            if (finish === 'unfinished') prod = 0.85;
            else if (finish === 'lapped') prod = 0.92;
            else prod = Rz10 <= 4.0 ? 1.0 : 0.92;
            return { ZL: prod, Zv: 1.0, ZR: 1.0, ZLvR: prod, Rz10 };
        }
        const CZL = 0.08 * ((sh - 850) / 350) + 0.83;                                               // (54)
        const ZL = CZL + (4 * (1 - CZL)) / Math.pow(1.2 + 134 / Math.max(5, nu40), 2);              // (53)
        const CZV = 0.08 * ((sh - 850) / 350) + 0.85;                                               // (56)
        const Zv = CZV + (2 * (1 - CZV)) / Math.sqrt(0.8 + 32 / Math.max(0.1, vmt2));               // (55)
        const CZR = 0.12 + (1000 - sh) / 5000;                                                      // (59)
        const ZR = Math.pow(3 / Math.max(0.5, Rz10), CZR);                                          // (58)
        return { ZL, Zv, ZR, ZLvR: ZL * Zv * ZR, Rz10 };
    }

    function calcWorkHardeningZW(mat1, mat2, Rz1 = 3.2) {
        const hardClasses = ['Eh', 'IF', 'NT', 'NV'];
        const softClasses = ['St', 'V', 'GGG', 'GTS'];
        if (hardClasses.includes(mat1.materialClass) && softClasses.includes(mat2.materialClass) && Rz1 <= 6.0) {
            const HB = mat2.hardnessUnit === 'HBW' ? mat2.hardness : mat2.hardness * 0.95;
            if (HB < 130) return 1.2;
            if (HB > 470) return 1.0;
            return 1.2 - (HB - 130) / 1700;                                                         // (60)
        }
        return 1.0;
    }

    /* =========================================================================
     * Clause 6 — Method B1 Pitting Calculation
     * ========================================================================= */
    function calcZLS(virtB1, crowning = 'industrial') {
        const e = crowning === 'automotive' ? 3.0 : 1.5;                                            // Table 3
        const fmax = virtB1.fmax;
        function area(pt) {
            if (!pt || pt.lb <= 0 || Math.abs(pt.f) >= fmax) return 0;
            const pStar = 1 - Math.pow(Math.abs(pt.f) / fmax, e);                                   // (7)
            return 0.25 * pStar * pt.lb * Math.PI;                                                  // (8)
        }
        const cp = virtB1.contactPitting;
        const Am = area(cp.m);
        const At = area(cp.t);
        const Ar = area(cp.r);
        const denom = At + Am + Ar;
        return denom > 1e-9 ? Math.sqrt(Am / denom) : 1.0;                                          // (10)
    }

    function calculatePittingB1(geom, virtB1, gen, options = {}) {
        const {
            mat1, mat2, ZE = 189.8,
            NL1 = 5e7, NL2 = 5e7,
            nu40 = 100, Rz1 = 3.2, Rz2 = 3.2,
            lubeMethod = 'B', finish = 'ground',
            crowning = 'industrial',
            useAnnexAZS = false
        } = options;

        // Mid-zone factor ZM-B (Eq. 6 & Table 2)
        const evb = virtB1.eps_vbeta;
        const eva = virtB1.eps_valpha;
        let F1, F2;
        if (evb <= 1e-9) { F1 = 2; F2 = 2 * (eva - 1); }
        else if (evb < 1) { F1 = 2 + (eva - 2) * evb; F2 = 2 * eva - 2 + (2 - eva) * evb; }
        else { F1 = eva; F2 = eva; }

        const t1 = Math.sqrt(Math.max(1e-6, Math.pow(virtB1.dva1 / virtB1.dvb1, 2) - 1)) - F1 * (Math.PI / virtB1.zv1);
        const t2 = Math.sqrt(Math.max(1e-6, Math.pow(virtB1.dva2 / virtB1.dvb2, 2) - 1)) - F2 * (Math.PI / virtB1.zv2);
        const ZMB = tand(virtB1.alpha_vet) / Math.sqrt(Math.max(1e-6, t1 * t2));                    // (6)

        const ZLS = calcZLS(virtB1, crowning);
        const Fn = gen.Fmt1 / (cosd(virtB1.alpha_n_flank) * cosd(geom.beta_m1));                    // (3)
        const ZK = useAnnexAZS ? 1.0 : 0.85;                                                        // (11)

        // Annex A bevel slip factor ZS (optional)
        let ZS1 = 1.0, ZS2 = 1.0;
        if (useAnnexAZS) {
            if (ZMB <= 0.98) { ZS1 = 1.175; ZS2 = 1.0; }
            else if (ZMB >= 1.00) { ZS1 = 1.0; ZS2 = 1.175; }
            else {
                const frac = (ZMB - 0.98) / 0.02;
                ZS1 = 1.175 - 0.175 * frac;
                ZS2 = 1.0 + 0.175 * frac;
            }
        }

        const sigmaH0 = Math.sqrt(Fn / Math.max(1e-6, virtB1.lbm * virtB1.rho_rel)) * ZMB * ZLS * ZE * ZK; // (2)
        const sigmaH = sigmaH0 * Math.sqrt(gen.KA * gen.Kv * gen.KHbeta * gen.KHalpha);             // (1)

        // Hypoid factor ZHyp (Eqs. 12-19)
        let ZHyp = 1.0;
        if (Math.abs(geom.inputs.a) > 1e-6) {
            const vg = gen.vmt1 * cosd(geom.beta_m1) * (tand(geom.beta_m1) - tand(geom.beta_m2));   // (13)
            const vg_par = Math.abs(vg * cosd(Math.abs(virtB1.beta_B)));                            // (14)
            const vSh = Math.abs(2 * gen.vmt1 * cosd(geom.beta_m1) * sind(virtB1.alpha_n_flank));   // (15)
            const vSl = Math.abs(gen.vmt1 * (sind(geom.beta_m1) + (sind(geom.beta_m2) * cosd(geom.beta_m1)) / cosd(geom.beta_m2))); // (16)
            const vS = Math.hypot(vSh, vSl);                                                        // (17)
            const omegaS = Math.abs(atand(vSh / Math.max(1e-9, vSl)));                              // (18)
            const vS_vert = vS * sind(omegaS + Math.abs(virtB1.beta_B));                            // (19)
            ZHyp = clamp(1 - 0.3 * (vg_par / Math.max(1e-6, vS_vert) - 0.15), 0.6, 1.0);            // (12)
        }

        const lube = calcLubricantFactors({
            nu40, vmt2: gen.vmt2, Rz1, Rz2, rho: virtB1.rho_rel,
            sigmaHlimSoft: Math.min(mat1.sigmaHlim, mat2.sigmaHlim),
            method: lubeMethod, finish
        });
        const ZW = calcWorkHardeningZW(mat1, mat2, Rz1);
        const ZNT1 = calcZNT(mat1.materialClass, NL1);
        const ZNT2 = calcZNT(mat2.materialClass, NL2);
        const ZX = 1.0;

        const sigmaHP1 = mat1.sigmaHlim * ZNT1 * ZX * lube.ZLvR * 1.0 * ZHyp * ZS1;                 // (4)
        const sigmaHP2 = mat2.sigmaHlim * ZNT2 * ZX * lube.ZLvR * ZW * ZHyp * ZS2;
        const SH1 = sigmaHP1 / Math.max(1e-6, sigmaH);                                              // (5)
        const SH2 = sigmaHP2 / Math.max(1e-6, sigmaH);

        return {
            method: 'B1',
            Fn, ZMB, ZLS, ZE, ZK, ZS1, ZS2, ZHyp, ZX, ZW,
            ZL: lube.ZL, Zv: lube.Zv, ZR: lube.ZR, Rz10: lube.Rz10,
            ZNT1, ZNT2,
            sigmaH0, sigmaH, sigmaHP1, sigmaHP2, SH1, SH2
        };
    }

    /* =========================================================================
     * Clause 7 — Method B2 Pitting Calculation (Eqs. 20–47)
     * ========================================================================= */
    function calculatePittingB2(geom, virtB2, gen, options = {}) {
        const {
            mat1, mat2, ZE = 189.8,
            NL1 = 5e7, NL2 = 5e7,
            nu40 = 100, Rz1 = 3.2, Rz2 = 3.2,
            lubeMethod = 'B', finish = 'ground',
            rhoRel = null
        } = options;

        const met2 = virtB2.met2;
        const beta_v = virtB2.beta_v; // = beta_m1 - lambda_r
        const alpha_a = virtB2.alpha_a;

        const tanBv = tand(beta_v);
        const isStraightOrZerol = geom.inputs.gearType === 'straight' || geom.inputs.gearType === 'zerol' || Math.abs(beta_v) < 1e-4;

        let lam1 = 0;
        if (!isStraightOrZerol) {
            const cotBm1_lam1 = cosd(geom.zeta_R) / (cosd(geom.beta_m1) * cosd(geom.beta_m2) * tanBv) - tand(geom.beta_m2); // (24)
            const bm1_lam1 = atand(1 / cotBm1_lam1);
            lam1 = geom.beta_m1 - bm1_lam1;                                                         // (25)
        }
        const bm1_lam1 = geom.beta_m1 - lam1;
        const tanW = (sind(alpha_a) * tanBv) / cosd(geom.alpha_lim);                                // (26)
        const w = atand(tanW);
        const cosBbm = 1 / Math.sqrt(tanBv * tanBv * Math.pow(cosd(alpha_a), 2) + 1);               // (27)
        const sinBbm = Math.sqrt(Math.max(0, 1 - cosBbm * cosBbm));
        const tanBbm = sinBbm / cosBbm;
        const pnb = (Math.PI * geom.mmn * cosd(alpha_a) * cosBbm) / (met2 * cosd(beta_v));          // (28)
        const lam2 = beta_v - geom.beta_m2;                                                         // (29)
        const bb = geom.b2 / (met2 * cosd(lam2));                                                   // (30)

        const cosAL1 = cosd(alpha_a) * (1 - ((virtB2.rva1 - virtB2.rvn1) * Math.pow(cosd(geom.beta_m1), 2)) / (virtB2.rva1 - virtB2.rvn1 + virtB2.Rmpt1)); // (31)
        const cosAL2 = cosd(alpha_a) * (1 - ((virtB2.rva2 - virtB2.rvn2) * Math.pow(cosd(geom.beta_m2), 2)) / (virtB2.rva2 - virtB2.rvn2 + virtB2.Rmpt2));
        const aL1 = acosd(cosAL1);
        const aL2 = acosd(cosAL2);
        const rhoD1 = ((virtB2.rva1 - virtB2.rvn1 + virtB2.Rmpt1) / Math.pow(cosd(geom.beta_m1), 2)) * cosAL1 * (tand(aL1) - tand(alpha_a)); // (32)
        const rhoD2 = ((virtB2.rva2 - virtB2.rvn2 + virtB2.Rmpt2) / Math.pow(cosd(geom.beta_m2), 2)) * cosAL2 * (tand(aL2) - tand(alpha_a));
        const rhoDred = cosBbm * (rhoD1 + rhoD2);                                                   // (33)
        const gEta = Math.sqrt(Math.pow(rhoDred * cosBbm, 2) + Math.pow(bb * sinBbm, 2));           // (34)

        // X factor (Eq. 41) — handle straight bevel limit smoothly where beta -> 0 (sin w / sin beta -> sin alpha_a / cos alpha_lim)
        let X;
        if (isStraightOrZerol) {
            X = sind(alpha_a) / cosd(geom.alpha_lim);
        } else {
            X = (Math.pow(sind(w), 2) * cosd(geom.alpha_lim) * cosd(geom.zeta_R - lam1) * cosd(lam1))
                / (Math.pow(sind(bm1_lam1), 2) * sind(alpha_a) * cosd(geom.zeta_R));                // (41)
        }
        const Zi = virtB2.eps_vgamma <= 2.0 ? 2.0 / Math.max(0.5, virtB2.eps_vgamma) : 1.0;         // (44a-b)

        function evalYI(yI) {
            const gEtaI2 = gEta * gEta - 4 * yI * yI;
            if (gEtaI2 <= 1e-6) return null;
            const gEtaI = Math.sqrt(gEtaI2);                                                        // (36)
            let sum3 = Math.pow(gEtaI, 3);
            for (const k of [1, 2, 4]) {
                const tP = gEtaI2 - 4 * k * pnb * (k * pnb + 2 * yI);
                const tM = gEtaI2 - 4 * k * pnb * (k * pnb - 2 * yI);
                if (tP > 0) sum3 += Math.pow(tP, 1.5);
                if (tM > 0) sum3 += Math.pow(tM, 1.5);
            }                                                                                       // (37)
            const epsNI = Math.pow(gEtaI, 3) / Math.max(1e-9, sum3);                                // (38)
            const gc = (gEtaI * bb * rhoDred) / Math.max(1e-9, gEta * gEta);                        // (39)
            const gEtaD = (rhoDred * rhoDred * yI) / gEtaI2 + virtB2.kPrime * gc * tanBbm + (0.5 * rhoDred) / cosBbm - rhoD2; // (40)
            const rho1 = virtB2.Rmpt1 * X + gEtaD;                                                  // (42)
            const rho2 = virtB2.Rmpt2 * X - gEtaD;
            if (rho1 <= 1e-6 || rho2 <= 1e-6) return null;
            const rho_t = (rho1 * rho2) / (rho1 + rho2);                                            // (43)
            const ZI = (gc * rho_t * cosd(alpha_a) * geom.mmn) / (bb * geom.inputs.z1 * Zi * epsNI * met2); // (45)
            return { yI, gEtaI, epsNI, gc, rho1, rho2, rho_t, ZI };
        }

        let best;
        if (isStraightOrZerol) {
            const yI0 = clamp(0.5 * virtB2.gvan - pnb, -0.45 * gEta, 0.45 * gEta);                  // (35)
            best = evalYI(yI0) || evalYI(0);
        } else {
            // ISO 10300-2 Clause 7.4.2.3: start at yI = 0 and step in both directions until local minimum of ZI is found
            best = evalYI(0);
            if (best) {
                const limit = 0.45 * gEta;
                const stepInit = Math.max(1e-4, 0.005 * gEta);
                // Determine downhill direction from yI = 0
                const plus1 = evalYI(stepInit);
                const minus1 = evalYI(-stepInit);
                let dir = 0;
                if (minus1 && minus1.ZI < best.ZI && (!plus1 || minus1.ZI <= plus1.ZI)) dir = -1;
                else if (plus1 && plus1.ZI < best.ZI) dir = 1;

                if (dir !== 0) {
                    let cur = dir < 0 ? minus1 : plus1;
                    best = cur;
                    let y = cur.yI;
                    for (let i = 0; i < 200; i++) {
                        const yNext = y + dir * stepInit;
                        if (Math.abs(yNext) > limit) break;
                        const next = evalYI(yNext);
                        if (!next || next.ZI >= best.ZI) break;
                        best = next;
                        y = yNext;
                    }
                    // Local refinement around the bracket [best.yI - stepInit, best.yI + stepInit]
                    let step = stepInit * 0.5;
                    for (let iter = 0; iter < 14; iter++) {
                        const left = evalYI(best.yI - step);
                        const right = evalYI(best.yI + step);
                        if (left && left.ZI < best.ZI) best = left;
                        else if (right && right.ZI < best.ZI) best = right;
                        step *= 0.5;
                    }
                }
            }
        }

        const ZI = best ? Math.max(0.01, best.ZI) : 0.1;
        const epsNI = best ? best.epsNI : 1.0;
        const rhoEff = Number.isFinite(rhoRel) ? rhoRel : (best ? best.rho_t * met2 : 25);

        // Face width factor ZFW (Eqs. 46a-c)
        const ZFW = geom.b2 < 12.7 ? 0.5 : (geom.b2 > 79.8 ? 0.83 : 0.00492 * geom.b2 + 0.4375);
        const ZA = mat1.ZA ?? 0.967;                                                                // (47)

        const sigmaH0 = Math.sqrt(
            ((gen.Fmt1 * geom.dm1 * ZFW) / (geom.b2 * ZI)) * Math.pow(geom.inputs.z2 / (geom.de2 * geom.inputs.z1), 2)
        ) * ZE;                                                                                     // (21)
        const sigmaH = sigmaH0 * Math.sqrt(gen.KA * gen.Kv * gen.KHbeta) * ZA;                      // (20)

        const lube = calcLubricantFactors({
            nu40, vmt2: gen.vmt2, Rz1, Rz2, rho: rhoEff,
            sigmaHlimSoft: Math.min(mat1.sigmaHlim, mat2.sigmaHlim),
            method: lubeMethod, finish
        });
        const ZW = calcWorkHardeningZW(mat1, mat2, Rz1);
        const ZNT1 = calcZNT(mat1.materialClass, NL1);
        const ZNT2 = calcZNT(mat2.materialClass, NL2);

        const sigmaHP1 = mat1.sigmaHlim * ZNT1 * lube.ZLvR;                                         // (22)
        const sigmaHP2 = mat2.sigmaHlim * ZNT2 * lube.ZLvR * ZW;
        const SH1 = sigmaHP1 / Math.max(1e-6, sigmaH);                                              // (23)
        const SH2 = sigmaHP2 / Math.max(1e-6, sigmaH);

        return {
            method: 'B2',
            ZI, epsNI, ZFW, ZA, Zi, ZE, ZW,
            ZL: lube.ZL, Zv: lube.Zv, ZR: lube.ZR, Rz10: lube.Rz10,
            ZNT1, ZNT2,
            sigmaH0, sigmaH, sigmaHP1, sigmaHP2, SH1, SH2
        };
    }

    const ISO10300_2 = {
        calcZNT,
        calcLubricantFactors,
        calcWorkHardeningZW,
        calcZLS,
        calculatePittingB1,
        calculatePittingB2
    };

    if (typeof module !== 'undefined' && module.exports) {
        module.exports = ISO10300_2;
    }
    root.ISO10300_2 = ISO10300_2;
})(typeof window !== 'undefined' ? window : globalThis);
