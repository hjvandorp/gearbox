/**
 * ISO-10300-3.js — Tooth Root Strength (Bending) of Bevel & Hypoid Gears per ISO 10300-3:2014.
 *
 * Implements:
 *   - Clause 6: Method B1 (30° tangent critical section, generated transcendental theta solver &
 *               non-generated wheel, YFa, YSa, Yeps, YBS, YLS, Ydelta_relT, YR_relT, sigma_F, SF)
 *   - Clause 7: Method B2 (Lewis parabola iterative YJ for non-offset bevel & hypoid, Dolan-Broghamer Yf,
 *               Yi, bce, YA, sigma_F, SF)
 *   - Clause 8: Common factors (size factor YX, life factor YNT Table 2)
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
    const invRad = rad => Math.tan(rad) - rad;

    /* =========================================================================
     * Clause 8 — Common Factors (YX, YNT)
     * ========================================================================= */
    function calcYX(materialClass, mmn) {
        if (['Eh', 'IF', 'NT', 'NV'].includes(materialClass)) {
            return clamp(1.05 - 0.01 * mmn, 0.80, 1.0);                                             // (188)
        }
        if (materialClass === 'GG') {
            return clamp(1.075 - 0.015 * mmn, 0.70, 1.0);                                           // (189)
        }
        return clamp(1.03 - 0.006 * mmn, 0.85, 1.0);                                                // (187)
    }

    function calcYNT(materialClass, NL, extendedOpt = false) {
        if (!Number.isFinite(NL) || NL <= 0) return 1.0;
        let N_stat = 1e3, Y_stat = 2.5;
        if (['V', 'GGG', 'GTS'].includes(materialClass)) { N_stat = 1e4; Y_stat = 2.5; }
        else if (['Eh', 'IF'].includes(materialClass)) { N_stat = 1e3; Y_stat = 2.5; }
        else if (materialClass === 'NV') { N_stat = 1e3; Y_stat = 1.1; }
        else { N_stat = 1e3; Y_stat = 1.6; } // St, NT, GG

        const N_knee = 3e6;
        if (NL <= N_stat) return Y_stat;
        if (NL <= N_knee) {
            const t = (Math.log10(NL) - Math.log10(N_stat)) / (Math.log10(N_knee) - Math.log10(N_stat));
            return Math.pow(10, Math.log10(Y_stat) * (1 - t));
        }
        if (extendedOpt) return 1.0;
        const N_ext = 1e10;
        if (NL >= N_ext) return 0.85;
        const t = (Math.log10(NL) - Math.log10(N_knee)) / (Math.log10(N_ext) - Math.log10(N_knee));
        return Math.pow(10, Math.log10(0.85) * t);
    }

    function calcYRrelTB1(materialClass, Rz = 6.3) {
        const isHard = ['Eh', 'IF', 'V', 'GGG', 'GTS'].includes(materialClass);
        const isCastOrNitr = ['GG', 'NT', 'NV'].includes(materialClass);
        if (Rz < 1.0) return isCastOrNitr ? 1.025 : (isHard ? 1.12 : 1.07);                         // (36)-(38)
        const rz = clamp(Rz, 1.0, 40.0);
        if (isCastOrNitr) return 4.299 - 3.259 * Math.pow(rz + 1, 0.005);                           // (41)
        if (isHard) return 1.674 - 0.529 * Math.pow(rz + 1, 0.1);                                   // (39)
        return 5.306 - 4.203 * Math.pow(rz + 1, 0.01);                                              // (40)
    }

    function calcYdeltaRelTB1(mat, qs) {
        const rhoPrime = mat.rhoPrime ?? 0.003;
        const chi = 0.2 * (1 + 2 * Math.max(0.5, qs));                                              // (43)
        return (1 + Math.sqrt(rhoPrime * chi)) / (1 + Math.sqrt(rhoPrime * 1.2));                   // (42)
    }

    /* =========================================================================
     * Clause 6 — Method B1 Bending Calculation (Eqs. 1–43)
     * ========================================================================= */
    function solveTheta30(G, zvn, H) {
        // Solve theta = (2*G/zvn)*tan(theta) - H (Eq. 10, in radians)
        let th = Math.PI / 6;
        for (let i = 0; i < 40; i++) {
            const f = th - (2 * G / zvn) * Math.tan(th) + H;
            const sec = 1 / Math.cos(th);
            const df = 1 - (2 * G / zvn) * sec * sec;
            if (Math.abs(df) < 1e-9) break;
            const step = clamp(f / df, -0.25, 0.25);
            th -= step;
            th = clamp(th, 0.01, Math.PI / 2 - 0.05);
            if (Math.abs(step) < 1e-7) break;
        }
        return th;
    }

    function calcMemberFormB1({
        mmn, zvn, dvan, dvbn, xhm, xsm, alpha_n, alpha_e, alpha_eD, alpha_eC, ha0, rho_a0, spr = 0, isNonGenerated = false
    }) {
        const aD = Number.isFinite(alpha_eD) ? alpha_eD : alpha_e;
        const aC = Number.isFinite(alpha_eC) ? alpha_eC : alpha_e;

        if (isNonGenerated) {
            const ED = (Math.PI / 4 - xsm) * mmn - ha0 * tand(aD) - (rho_a0 * (1 - sind(aD)) - spr) / cosd(aD); // (19)
            const EC = (Math.PI / 4 - xsm) * mmn - ha0 * tand(aC) - (rho_a0 * (1 - sind(aC)) - spr) / cosd(aC);
            const sFnD = Math.max(0.2 * mmn, Math.PI * mmn - 2 * ED - 2 * rho_a0 * cosd(30));       // (18)
            const sFnC = Math.max(0.2 * mmn, Math.PI * mmn - 2 * EC - 2 * rho_a0 * cosd(30));
            const sFn = 0.5 * (sFnD + sFnC);                                                        // (20)
            const rhoF = Math.max(0.05 * mmn, rho_a0);                                              // (21)
            const hFa = Math.max(0.3 * mmn, ha0 - 0.5 * rho_a0 + mmn - (Math.PI / 4 + xsm - tand(alpha_n)) * mmn * tand(alpha_n)); // (22)
            const YFa = (6 * (hFa / mmn)) / Math.pow(sFn / mmn, 2);                                 // (23)
            const La = sFn / hFa;                                                                   // (25)
            const qs = clamp(sFn / (2 * rhoF), 0.8, 8.0);                                           // (26)
            const YSa = (1.2 + 0.13 * La) * Math.pow(qs, 1 / (1.21 + 2.3 / La));                    // (24)
            return { sFn, hFa, rhoF, qs, YFa, YSa };
        }

        // Generated gear (Eqs. 6-17): compute both drive (D) and coast (C) chords and average per Eq. (12)
        const G = rho_a0 / mmn - ha0 / mmn + xhm;                                                   // (8)
        function sideChord(aSide) {
            const E = (Math.PI / 4 - xsm) * mmn - ha0 * tand(aSide) - (rho_a0 * (1 - sind(aSide)) - spr) / cosd(aSide); // (7)
            const H = (2 / zvn) * (Math.PI / 2 - E / mmn) - Math.PI / 3;                            // (9)
            const th = solveTheta30(G, zvn, H);                                                     // (10)
            const sF = Math.max(0.2 * mmn, mmn * zvn * Math.sin(Math.PI / 3 - th) + mmn * Math.sqrt(3) * (G / Math.cos(th) - rho_a0 / mmn)); // (11)
            return { th, sF };
        }
        const sideD = sideChord(aD);
        const sideC = sideChord(aC);
        const activeSide = Math.abs(alpha_e - aD) <= Math.abs(alpha_e - aC) ? sideD : sideC;
        const theta = activeSide.th;
        const sFn = 0.5 * (sideD.sF + sideC.sF);                                                    // (12)
        const rhoF = Math.max(0.05 * mmn, rho_a0 + (2 * G * G * mmn) / (Math.cos(theta) * Math.max(0.1, zvn * Math.pow(Math.cos(theta), 2) - 2 * G))); // (13)

        const alpha_an = Math.acos(clamp(dvbn / Math.max(dvbn, dvan), -1, 1));                      // (16) rad
        const alpha_eRad = alpha_e * DEG2RAD;
        const gamma_a = (1 / zvn) * (Math.PI / 2 + 2 * (xhm * Math.tan(alpha_eRad) + xsm)) + invRad(alpha_eRad) - invRad(alpha_an); // (17) rad
        const alpha_Fan = alpha_an - gamma_a;                                                       // (15) rad
        const hFa = Math.max(0.3 * mmn, 0.5 * mmn * (
            (Math.cos(gamma_a) - Math.sin(gamma_a) * Math.tan(alpha_Fan)) * (dvan / mmn)
            - zvn * Math.cos(Math.PI / 3 - theta)
            - G / Math.cos(theta) + rho_a0 / mmn
        ));                                                                                         // (14)

        const YFa = (6 * (hFa / mmn) * Math.cos(alpha_Fan)) / (Math.pow(sFn / mmn, 2) * cosd(alpha_n)); // (6)
        const La = sFn / hFa;                                                                       // (25)
        const qs = clamp(sFn / (2 * rhoF), 0.8, 8.0);                                               // (26)
        const YSa = (1.2 + 0.13 * La) * Math.pow(qs, 1 / (1.21 + 2.3 / La));                        // (24)
        return { sFn, hFa, rhoF, qs, YFa, YSa, alpha_FanDeg: alpha_Fan * RAD2DEG };
    }

    function calculateBendingB1(geom, virtB1, gen, options = {}) {
        const {
            mat1, mat2,
            NL1 = 3e6, NL2 = 3e6,
            Rz1 = 6.3, Rz2 = 6.3,
            ZLS = 0.85,
            rho_a01 = null, rho_a02 = null,
            wheelNonGenerated = false
        } = options;

        const ra01 = Number.isFinite(rho_a01) ? rho_a01 : 0.25 * geom.mmn;
        const ra02 = Number.isFinite(rho_a02) ? rho_a02 : 0.25 * geom.mmn;
        const ha01 = geom.hfm1 + geom.xhm1 * geom.mmn; // = khfp * mmn
        const ha02 = geom.hfm2 + geom.xhm2 * geom.mmn;

        const m1 = calcMemberFormB1({
            mmn: geom.mmn, zvn: virtB1.zvn1, dvan: virtB1.dvan1, dvbn: virtB1.dvbn1,
            xhm: geom.xhm1, xsm: geom.xsm1, alpha_n: virtB1.alpha_n_flank, alpha_e: virtB1.alpha_e,
            alpha_eD: geom.alpha_eD, alpha_eC: geom.alpha_eC,
            ha0: ha01, rho_a0: ra01, isNonGenerated: false
        });
        const m2 = calcMemberFormB1({
            mmn: geom.mmn, zvn: virtB1.zvn2, dvan: virtB1.dvan2, dvbn: virtB1.dvbn2,
            xhm: geom.xhm2, xsm: geom.xsm2, alpha_n: virtB1.alpha_n_flank, alpha_e: virtB1.alpha_e,
            alpha_eD: geom.alpha_eD, alpha_eC: geom.alpha_eC,
            ha0: ha02, rho_a0: ra02, isNonGenerated: wheelNonGenerated
        });

        // Contact ratio factor Y_eps (Eqs. 27a-c)
        const evb = virtB1.eps_vbeta;
        const eva = Math.max(0.8, virtB1.eps_valpha);
        let Yeps;
        if (evb <= 1e-9) Yeps = Math.max(0.25 + 0.75 / eva, 0.625);                                 // (27a)
        else if (evb <= 1.0) Yeps = Math.max(0.25 + 0.75 / eva - evb * (0.75 / eva - 0.375), 0.625); // (27b)
        else Yeps = 0.625;                                                                          // (27c)

        // Bevel spiral angle factor YBS (Eqs. 28-34)
        const ba = virtB1.bv / cosd(virtB1.beta_v);                                                 // (32)
        const lbb = virtB1.lbmRoot * (cosd(virtB1.beta_vb) / cosd(virtB1.beta_v));                  // (33)
        const h = geom.hm;                                                                          // (34)
        const bah = clamp(ba / Math.max(0.5, h), 1.5, 12.0);
        const aBS = -0.0182 * bah * bah + 0.4736 * bah - 0.32;                                      // (29)
        const bBS = -0.0032 * bah * bah + 0.0526 * bah + 0.712;                                     // (30)
        const cBS = -0.0050 * bah * bah + 0.0850 * bah + 0.54;                                      // (31)
        const YBS = Math.max(0.65, (aBS / Math.max(0.1, cBS)) * Math.pow(lbb / Math.max(1e-6, ba) - 1.05 * bBS, 2) + 1); // (28)

        const YLS = ZLS * ZLS;                                                                      // (35)

        const baseStress = gen.Fvmt / Math.max(1e-6, virtB1.bv * geom.mmn);
        const sigmaF01 = baseStress * m1.YFa * m1.YSa * Yeps * YBS * YLS;                           // (2)
        const sigmaF02 = baseStress * m2.YFa * m2.YSa * Yeps * YBS * YLS;
        const Kprod = gen.KA * gen.Kv * gen.KFbeta * gen.KFalpha;
        const sigmaF1 = sigmaF01 * Kprod;                                                           // (1)
        const sigmaF2 = sigmaF02 * Kprod;

        const YST = 2.0;
        const YNT1 = calcYNT(mat1.materialClass, NL1);
        const YNT2 = calcYNT(mat2.materialClass, NL2);
        const Ydelta1 = calcYdeltaRelTB1(mat1, m1.qs);
        const Ydelta2 = calcYdeltaRelTB1(mat2, m2.qs);
        const YR1 = calcYRrelTB1(mat1.materialClass, Rz1);
        const YR2 = calcYRrelTB1(mat2.materialClass, Rz2);
        const YX1 = calcYX(mat1.materialClass, geom.mmn);
        const YX2 = calcYX(mat2.materialClass, geom.mmn);

        const sigmaFP1 = mat1.sigmaFlim * YST * YNT1 * Ydelta1 * YR1 * YX1;                         // (4)
        const sigmaFP2 = mat2.sigmaFlim * YST * YNT2 * Ydelta2 * YR2 * YX2;
        const SF1 = sigmaFP1 / Math.max(1e-6, sigmaF1);                                             // (5)
        const SF2 = sigmaFP2 / Math.max(1e-6, sigmaF2);

        return {
            method: 'B1',
            pinion: m1, wheel: m2,
            YFa1: m1.YFa, YFa2: m2.YFa, YSa1: m1.YSa, YSa2: m2.YSa,
            qs1: m1.qs, qs2: m2.qs,
            Yeps, YBS, YLS, YST,
            YNT1, YNT2, Ydelta1, Ydelta2, YR1, YR2, YX1, YX2,
            sigmaF01, sigmaF02, sigmaF1, sigmaF2, sigmaFP1, sigmaFP2, SF1, SF2
        };
    }

    /* =========================================================================
     * Clause 7 — Method B2 Bending Calculation (Lewis Parabola YJ, Eqs. 44–186)
     * ========================================================================= */
    function solveLewisParabola(rvn, svmn, hvfm, rho_va0, alpha_n, dry0) {
        const g0 = 0.5 * svmn + hvfm * tand(alpha_n) + rho_va0 * (1 - sind(alpha_n)) / cosd(alpha_n); // (71)
        const gyb = Math.max(0.01, hvfm - rho_va0);                                                 // (72)

        function evalGf0(gf0) {
            const xi = gf0 / rvn;                                                                   // (74) rad
            const gxb = gf0 - g0;                                                                   // (75)
            const gza = gyb * Math.cos(xi) - gxb * Math.sin(xi);                                    // (76)
            const gzb = gyb * Math.sin(xi) + gxb * Math.cos(xi);                                    // (77)
            const tau = Math.atan2(gza, gzb);                                                       // (78) rad
            const sN = Math.max(0.01, rvn * Math.sin(xi) - rho_va0 * Math.cos(tau) - gzb);          // (79)
            const hN = Math.max(0.01, dry0 + rvn * (1 - Math.cos(xi)) + rho_va0 * Math.sin(tau) + gza); // (80)
            const ratio = (sN / Math.max(1e-6, Math.tan(tau))) / hN;                                // (81) target = 2.0
            return { gf0, sN, hN, ratio, err: ratio - 2.0 };
        }

        let x0 = g0 + gyb;                                                                          // (73)
        let r0 = evalGf0(x0);
        let x1 = x0 + 0.02 * gyb;
        let r1 = evalGf0(x1);
        let best = Math.abs(r0.err) < Math.abs(r1.err) ? r0 : r1;

        for (let i = 0; i < 30; i++) {
            if (Math.abs(best.err) < 0.001) break;
            const df = r1.err - r0.err;
            let x2 = Math.abs(df) > 1e-9 ? x1 - r1.err * (x1 - x0) / df : x1 + 0.01 * gyb;
            x2 = clamp(x2, g0 * 0.2, g0 + 4 * gyb);
            const r2 = evalGf0(x2);
            x0 = x1; r0 = r1;
            x1 = x2; r1 = r2;
            if (Math.abs(r2.err) < Math.abs(best.err)) best = r2;
        }
        return best;
    }

    /* =========================================================================
     * Clause 7.4.5 — Method B2 Hypoid Geometry Factor Solver (Eqs. 84–172)
     * ========================================================================= */
    function solveRootSecant(fn, x0, x1, tol = 1e-6, maxIter = 50, lo = -1e6, hi = 1e6) {
        let a = x0, b = x1;
        let fa = fn(a), fb = fn(b);
        if (!Number.isFinite(fa)) fa = 1e9;
        if (!Number.isFinite(fb)) fb = 1e9;
        let bestX = Math.abs(fa) < Math.abs(fb) ? a : b;
        let bestF = Math.abs(fa) < Math.abs(fb) ? fa : fb;
        for (let i = 0; i < maxIter; i++) {
            if (Math.abs(bestF) < tol) break;
            const df = fb - fa;
            let c;
            if (Math.abs(df) > 1e-12) {
                c = b - fb * (b - a) / df;
            } else {
                c = b + (b - a) * 0.5;
            }
            c = clamp(c, lo, hi);
            const fc = fn(c);
            if (!Number.isFinite(fc)) break;
            if (Math.abs(fc) < Math.abs(bestF)) { bestX = c; bestF = fc; }
            a = b; fa = fb;
            b = c; fb = fc;
            if (Math.abs(b - a) < 1e-9) break;
        }
        return bestX;
    }

    function solveHypoidB2Geometry(geom, virtB2) {
        const met2 = virtB2.met2;
        const rvn1 = virtB2.rvn1, rvn2 = virtB2.rvn2;
        const rva1 = virtB2.rva1, rva2 = virtB2.rva2;
        const hvfm1 = virtB2.hvfm1, hvfm2 = virtB2.hvfm2;
        const rho_va01 = virtB2.rho_va01, rho_va02 = virtB2.rho_va02;
        const theta_v2 = virtB2.theta_v2; // rad

        const aDnf = (geom.alpha_nD - geom.theta_f2 * sind(geom.beta_m2)) * DEG2RAD;                // (84) rad
        const aCnf = (geom.alpha_nC + geom.theta_f2 * sind(geom.beta_m2)) * DEG2RAD;                // (85) rad
        const dAlpha1 = 0.5 * (aDnf - aCnf);                                                        // (86) rad
        const af = (geom.alpha_lim - geom.theta_f2 * sind(geom.beta_m2)) * DEG2RAD;                 // (87) rad
        const tanAf = Math.tan(af);

        const aAvg = 0.5 * (geom.alpha_nD + geom.alpha_nC) * DEG2RAD;
        // Wheel mean slot width Wm2 (ISO 23509): derived from mean normal tooth thickness & dedendum
        const Wm2 = Math.max(0.1, (geom.smn1 + 0.5 * (geom.jmn || 0)) - geom.hfm2 * (tand(geom.alpha_nD) + tand(geom.alpha_nC)));
        const grb = ((0.5 * Wm2 + geom.hfm2 * Math.tan(aAvg)) * Math.cos(aAvg)) / met2;             // (88)
        const etaD = (grb - hvfm2 * Math.sin(aDnf)) / Math.cos(aDnf);                               // (89)
        const etaC = -(grb - hvfm2 * Math.sin(aCnf)) / Math.cos(aCnf);                              // (90)

        const tanBetaA = (0.5 * Wm2 / met2 - rho_va02 * (1 / Math.cos(aAvg) - Math.tan(aAvg))) / Math.max(1e-6, hvfm2 - rho_va02); // (91)
        const betaA = Math.atan(tanBetaA);
        const betaD_da = betaA - dAlpha1;                                                           // (92)
        const betaC_da = -betaA - dAlpha1;                                                          // (93)
        const g1 = (hvfm2 - rho_va02) / Math.cos(betaA);                                            // (94)
        const dThetaD = Math.atan((g1 * Math.sin(betaD_da)) / (rvn2 - g1 * Math.cos(betaD_da)));    // (95)
        const dThetaC = Math.atan((g1 * Math.sin(betaC_da)) / (rvn2 - g1 * Math.cos(betaC_da)));    // (96)
        const dTheta2 = 0.5 * (theta_v2 + dThetaD + dThetaC);                                       // (97)

        const y1 = rvn2 - (rvn2 - g1 * Math.cos(betaD_da)) * Math.cos(dTheta2 - dThetaD) / Math.cos(dThetaD); // (98)
        const x1 = (rvn2 - g1 * Math.cos(betaD_da)) * Math.sin(dTheta2 - dThetaD) / Math.cos(dThetaD);        // (99)
        const aLN2 = aDnf - dTheta2;                                                                // (100)

        const mu1D = etaD + (hvfm1 + hvfm2) * Math.tan(aDnf) + rho_va01 * (1 / Math.cos(aDnf) - Math.tan(aDnf)); // (101)
        const mu1C = etaC - (hvfm1 + hvfm2) * Math.tan(aCnf) - rho_va01 * (1 / Math.cos(aCnf) - Math.tan(aCnf)); // (102)
        const thDLS = Math.atan(mu1D / (rvn2 + hvfm1));                                             // (103)
        const thCLS = Math.atan(mu1C / (rvn2 + hvfm1));                                             // (104)
        const RDL2 = (rvn2 + hvfm1) / Math.cos(thDLS);                                              // (105)
        const RCL2 = (rvn2 + hvfm1) / Math.cos(thCLS);                                              // (106)

        // Helper: exp(theta * tan(af)) - 1
        const expMinus1 = th => Math.exp(th * tanAf) - 1.0;
        const solveAngleFromDr = (rRef, dr) => Math.abs(tanAf) > 1e-9
            ? Math.log(Math.max(1e-6, 1.0 + dr / rRef)) / tanAf
            : dr / rRef;

        // Eq. (107)-(109): solve theta_D1
        function evalD1(th) {
            const dr1 = rvn2 * expMinus1(th);
            const h1 = (rvn2 + dr1) * Math.sin(aDnf + th) - (rvn2 * Math.sin(aDnf) - grb);
            const c1 = Math.cos(aDnf + th), s1 = Math.sin(aDnf + th);
            const rad = rva1 * rva1 - Math.pow((rvn1 - dr1) * c1, 2);
            const h1o = Math.sqrt(Math.max(0, rad)) - (rvn1 - dr1) * s1;
            return { dr1, h1, h1o };
        }
        const thD1 = solveRootSecant(th => { const r = evalD1(th); return r.h1 - r.h1o; }, theta_v2, theta_v2 * 0.8, 1e-6, 40, -0.5, 0.5);
        const resD1 = evalD1(thD1);

        // Eq. (110): solve theta_D2o
        const thD2o = solveRootSecant(th => rvn2 * Math.exp(th * tanAf) * Math.sin(th) - mu1D, 0.5 * theta_v2, 0.45 * theta_v2, 1e-7, 40, -0.5, 0.5);
        // Eq. (111): solve theta_C2o
        const thC2o = solveRootSecant(th => rvn2 * Math.exp(th * tanAf) * Math.sin(th) - mu1C, -0.5 * theta_v2, -0.55 * theta_v2, 1e-7, 40, -0.5, 0.5);

        // Eq. (112)-(113): theta_D1o, theta_C1o
        const thD1o = solveAngleFromDr(rvn1, -rvn2 * expMinus1(thD2o));
        const thC1o = solveAngleFromDr(rvn1, -rvn2 * expMinus1(thC2o));
        const dThD2o = thDLS - thD2o;                                                               // (114)
        const dThC2o = thCLS - thC2o;                                                               // (115)
        const dThD1o = Math.atan((-RDL2 * Math.sin(dThD2o)) / (rvn2 + rvn1 - RDL2 * Math.cos(dThD2o))); // (116)
        const dThC1o = Math.atan((-RCL2 * Math.sin(dThC2o)) / (rvn2 + rvn1 - RCL2 * Math.cos(dThC2o))); // (117)
        const dTh1 = 0.5 * (thD1o + thC1o + dThD1o + dThC1o);                                       // (118)

        // Eq. (120)-(121): solve theta_D (h = 0)
        const thD = solveRootSecant(th => {
            const dr = rvn2 * expMinus1(th);
            return (rvn2 + dr) * Math.sin(aDnf + th) - (rvn2 * Math.sin(aDnf) - grb);
        }, -theta_v2 / 3, -theta_v2 / 4, 1e-7, 40, -0.5, 0.5);
        const drD = rvn2 * expMinus1(thD);

        // Eq. (122)-(125): solve theta_D2 (uses wheel tip/pitch radii rva2, rvn2)
        const thD2Init = (rvn2 + drD) > rva2 ? 0.8 * thD : ((rvn2 + drD) < rva2 ? 1.2 * thD : thD);
        const sgn2o = (rvn2 * Math.sin(aDnf) - grb) < 0 ? 1 : -1;
        function evalD2(th) {
            const dr2 = rvn2 * expMinus1(th);
            const h2 = (rvn2 + dr2) * Math.sin(aDnf + th) - (rvn2 * Math.sin(aDnf) - grb);
            const c2 = Math.cos(aDnf + th), s2 = Math.sin(aDnf + th);
            const rad = rva2 * rva2 - Math.pow((rvn2 + dr2) * c2, 2);
            const h2o = sgn2o * Math.sqrt(Math.max(0, rad)) + (rvn2 + dr2) * s2;
            return { dr2, h2, h2o };
        }
        const thD2 = solveRootSecant(th => { const r = evalD2(th); return r.h2 - r.h2o; }, thD2Init, thD2Init * 1.15, 1e-6, 40, -0.5, 0.5);
        const resD2 = evalD2(thD2);

        // Eq. (127)-(136)
        const gv1 = Math.sqrt(Math.max(0, resD1.h1 * resD1.h1 + Math.pow(resD1.dr1 - drD, 2) - 2 * resD1.h1 * (resD1.dr1 - drD) * Math.sin(aDnf + thD1))); // (127)
        const gv2 = Math.sqrt(Math.max(0, resD2.h2 * resD2.h2 + Math.pow(resD2.dr2 - drD, 2) - 2 * resD2.h2 * (resD2.dr2 - drD) * Math.sin(aDnf + thD2))); // (128)
        const gvanH = gv1 + gv2;                                                                    // (129)
        const eps_valphanH = gvanH / virtB2.pmn;                                                    // (130)
        const eps_vgammaH = Math.hypot(eps_valphanH, virtB2.eps_vbeta);                             // (131)
        const eps_f = eps_vgammaH < 2.0 ? (1.0 - 0.5 * eps_vgammaH) : 0.0;                          // (132)
        const eps_b = eps_vgammaH < 2.0 ? Math.sqrt(Math.max(0, 4.0 * eps_vgammaH - 4.0)) : eps_vgammaH; // (133)

        // Eq. (134)-(136)
        const c134 = (virtB2.pmn * eps_valphanH * eps_valphanH) / Math.max(1e-6, eps_vgammaH * eps_vgammaH);
        const t134A = (0.5 * eps_vgammaH * eps_vgammaH) / Math.max(1e-6, eps_valphanH);
        const t134B = (virtB2.eps_vbeta * eps_b * virtB2.kPrime) / Math.max(1e-6, virtB2.eps_valpha);
        const gv3 = Math.abs(c134 * (t134A - t134B + eps_f) - gv1);                                 // (134)
        const gv4 = Math.abs(c134 * (t134A + t134B + eps_f) - gv2);                                 // (135)
        const gJ1 = gvanH - gv3;                                                                    // (136)
        const gJ2 = gvanH - gv4;

        // Eq. (137)-(139): solve theta_D3
        function evalD3(th) {
            const dr3 = rvn2 * expMinus1(th);
            const h3 = (rvn2 + dr3) * Math.sin(aDnf + th) - (rvn2 * Math.sin(aDnf) - grb);
            const c3 = Math.cos(aDnf + th), s3 = Math.sin(aDnf + th);
            const d3 = dr3 - drD;
            const h3o = Math.sqrt(Math.max(0, gv3 * gv3 - Math.pow(d3 * c3, 2))) - Math.abs(d3) * Math.sin(aDnf + th);
            return { dr3, h3, h3o };
        }
        const thD3 = solveRootSecant(th => { const r = evalD3(th); return r.h3 - r.h3o; }, -0.5 * theta_v2, 0.25 * theta_v2, 1e-6, 50, -0.5, 0.5);
        const resD3 = evalD3(thD3);

        // Eq. (140)-(142): solve theta_D4
        function evalD4(th) {
            const dr4 = rvn2 * expMinus1(th);
            const h4 = (rvn2 + dr4) * Math.sin(aDnf + th) - (rvn2 * Math.sin(aDnf) - grb);
            const c4 = Math.cos(aDnf + th), s4 = Math.sin(aDnf + th);
            const d4 = dr4 - drD;
            const h4o = Math.sqrt(Math.max(0, gv4 * gv4 - Math.pow(d4 * c4, 2))) - Math.abs(d4) * Math.sin(aDnf + th);
            return { dr4, h4, h4o };
        }
        const thD4 = solveRootSecant(th => { const r = evalD4(th); return r.h4 - r.h4o; }, theta_v2 / 3, 0.5 * theta_v2, 1e-6, 50, -0.5, 0.5);
        const resD4 = evalD4(thD4);

        // Eq. (143)-(148): Wheel critical section (alpha_2oo)
        const drLN2 = ((rvn2 + resD3.dr3) * Math.cos(aDnf + thD3)) / Math.cos(aLN2) - rvn2;         // (143)
        function evalWheelCrit(a2oo) {
            const sN2 = x1 - rho_va02 * Math.cos(a2oo);                                             // (144)
            const y2 = y1 + rho_va02 * Math.sin(a2oo);                                              // (145)
            const hN2 = y2 + drLN2;                                                                 // (146)
            const hN2o = sN2 / Math.max(1e-6, 2.0 * Math.tan(a2oo));                                // (147)
            return { sN2, hN2, hN2o };
        }
        const a2oo = solveRootSecant(a => { const r = evalWheelCrit(a); return r.hN2 - r.hN2o; }, 2 * aDnf, 2 * aDnf + 0.1, 1e-6, 50, 0.05, Math.PI / 2 - 0.05);
        const wCrit = evalWheelCrit(a2oo);
        const xN2 = (wCrit.sN2 * wCrit.sN2) / Math.max(1e-6, wCrit.hN2);                            // (148)

        // Eq. (149)-(151): Pinion load point
        const thD5 = solveAngleFromDr(rvn1, -resD4.dr4);                                            // (149)
        const aLN1 = aDnf + thD4 - thD5 + dTh1;                                                     // (150)
        const r41o = ((rvn1 - resD4.dr4) * Math.cos(aDnf + thD4)) / Math.cos(aLN1);                 // (151)

        // Eq. (152)-(166): Pinion critical section (nested iteration on alpha_Do and theta_D2oo)
        function evalPinionCrit(aDo) {
            // Enclosed iteration for theta_D2oo: muD = mu1D + muD2
            const thD2oo = solveRootSecant(th => {
                const dr5 = rvn2 * Math.exp(th * tanAf);                                            // (152)
                const muD2 = (rvn2 + hvfm1 - rho_va01 - dr5 * Math.cos(th)) / Math.max(1e-6, Math.tan(aDo)); // (153)
                const muD = dr5 * Math.sin(th);                                                     // (154)
                return muD - (mu1D + muD2);
            }, 0.5 * theta_v2, 0.8 * theta_v2, 1e-6, 40, -0.5, 0.5);

            const thD1oo = solveAngleFromDr(rvn1, -rvn2 * expMinus1(thD2oo));                       // (155)
            const thL2o = Math.atan((mu1D - rho_va01 * Math.cos(aDo)) / (rvn2 + hvfm1 - rho_va01 + rho_va01 * Math.sin(aDo))); // (156)
            const dThD2oo = thL2o - thD2oo;                                                         // (157)
            const rL2o = (rvn2 + hvfm1 - rho_va01 + rho_va01 * Math.sin(aDo)) / Math.cos(thL2o);    // (158)
            const dThD1oo = Math.atan((-rL2o * Math.sin(dThD2oo)) / (rvn2 + rvn1 - rL2o * Math.cos(dThD2oo))); // (159)
            const rL1o = (rvn2 + rvn1 - rL2o * Math.cos(dThD2oo)) / Math.cos(dThD1oo);              // (160)
            const dTh1_L1o = dTh1 - thD1oo - dThD1oo;                                               // (161)
            const a1 = aDo - thD2oo + thD1oo;                                                       // (162)
            const sN1 = rL1o * Math.sin(dTh1_L1o);                                                  // (163)
            const hN1 = r41o - rL1o * Math.cos(dTh1_L1o);                                           // (164)
            const hN1o = sN1 / Math.max(1e-6, 2.0 * Math.tan(a1));                                  // (165)
            return { sN1, hN1, hN1o };
        }
        const aDoInit = (geom.alpha_nD + geom.alpha_nC) * DEG2RAD;
        const aDo = solveRootSecant(a => { const r = evalPinionCrit(a); return r.hN1 - r.hN1o; }, aDoInit, aDoInit - 0.1, 1e-5, 40, 0.15, 1.3);
        const pCrit = evalPinionCrit(aDo);
        const xN1 = (pCrit.sN1 * pCrit.sN1) / Math.max(1e-6, pCrit.hN1);                            // (166)

        // Eq. (167): Tooth form factors Y1, Y2
        const Y1 = (2 / 3) * (1 / Math.max(1e-6, 1 / xN1 - Math.tan(aLN1) / (3 * pCrit.sN1)));
        const Y2 = (2 / 3) * (1 / Math.max(1e-6, 1 / xN2 - Math.tan(aLN2) / (3 * wCrit.sN2)));

        // Eq. (168)-(172): Transverse radius to point of load application
        const bk1 = (geom.b1 * eps_valphanH * virtB2.eps_vbeta) / Math.max(1e-6, eps_vgammaH * eps_vgammaH); // (168)
        const bk2 = (geom.b2 * eps_valphanH * virtB2.eps_vbeta) / Math.max(1e-6, eps_vgammaH * eps_vgammaH);
        const xoo1 = virtB2.kPrime * bk1 - (geom.b1 * eps_f * virtB2.eps_vbeta) / Math.max(1e-6, eps_vgammaH * eps_vgammaH); // (169)
        const xoo2 = virtB2.kPrime * bk2 - (geom.b2 * eps_f * virtB2.eps_vbeta) / Math.max(1e-6, eps_vgammaH * eps_vgammaH); // (170)
        const rmy01 = (0.5 * geom.dm1) * ((geom.Rm2 + xoo1) / geom.Rm2) + (r41o - rvn1) * met2;     // (171)
        const rmy02 = (0.5 * geom.dm2) * ((geom.Rm2 + xoo2) / geom.Rm2) + drLN2 * met2;             // (172)

        return {
            gvanH, eps_valphanH, eps_vgammaH, gJ1, gJ2,
            pinion: { sN: pCrit.sN1, hN: pCrit.hN1, Y: Y1, xoo: xoo1, rmy0: rmy01, gJ: gJ1 },
            wheel:  { sN: wCrit.sN2, hN: wCrit.hN2, Y: Y2, xoo: xoo2, rmy0: rmy02, gJ: gJ2 }
        };
    }

    function calculateBendingB2(geom, virtB2, gen, options = {}) {
        const {
            mat1, mat2,
            NL1 = 3e6, NL2 = 3e6,
            Rz1 = 6.3, Rz2 = 6.3
        } = options;

        const met2 = virtB2.met2;
        const isStraightOrZerol = geom.inputs.gearType === 'straight' || geom.inputs.gearType === 'zerol' || Math.abs(virtB2.beta_v) < 1e-4;
        const gEta2 = Math.pow(virtB2.gvan, 2) * Math.pow(cosd(virtB2.beta_vb), 4) + Math.pow(virtB2.bv * sind(virtB2.beta_vb), 2); // (55)
        const gEta = Math.sqrt(Math.max(1e-6, gEta2));
        const pa = (Math.PI * geom.mmn * cosd(virtB2.alpha_a)) / met2;
        const yJ = virtB2.eps_vgamma <= 2.0 ? clamp(pa - 0.5 * gEta, -0.45 * gEta, 0.45 * gEta) : 0; // (52)-(53)
        const gJ = Math.sqrt(Math.max(1e-6, gEta2 - 4 * yJ * yJ));                                  // (59)

        // Load sharing factor epsN (Eqs. 68-69; 1.0 for hypoid per Eq. 126)
        let epsN = 1.0;
        if (!virtB2.isHypoid) {
            let sum3 = Math.pow(gJ, 3);
            for (const k of [1, 2, 3]) {
                const tP = gJ * gJ - 4 * k * pa * (k * pa + 2 * yJ);
                const tM = gJ * gJ - 4 * k * pa * (k * pa - 2 * yJ);
                if (tP > 0) sum3 += Math.pow(tP, 1.5);
                if (tM > 0) sum3 += Math.pow(tM, 1.5);
            }
            epsN = Math.pow(gJ, 3) / Math.max(1e-9, sum3);
        }

        const hyp = virtB2.isHypoid ? solveHypoidB2Geometry(geom, virtB2) : null;
        const epsVgammaEff = hyp ? hyp.eps_vgammaH : virtB2.eps_vgamma;
        const Yi = epsVgammaEff < 2.0 ? 2.0 / Math.max(0.5, epsVgammaEff) : 1.0;                    // (178a-b)
        const an = virtB2.isHypoid ? geom.alpha_nD : geom.alpha_n;
        const L = 0.3254545 - 0.0072727 * an;                                                       // (175)
        const M = 0.3318182 - 0.0090909 * an;                                                       // (176)
        const O = 0.2681818 + 0.0090909 * an;                                                       // (177)

        function calcMemberB2(idx) {
            const isPinion = idx === 1;
            const sgn = isPinion ? 1 : -1;
            const rvn = isPinion ? virtB2.rvn1 : virtB2.rvn2;
            const rvnMate = isPinion ? virtB2.rvn2 : virtB2.rvn1;
            const rvaMate = isPinion ? virtB2.rva2 : virtB2.rva1;
            const rvbn = rvn * cosd(an);
            const rvbnMate = rvnMate * cosd(an);
            const svmn = isPinion ? virtB2.svmn1 : virtB2.svmn2;
            const hvfm = isPinion ? virtB2.hvfm1 : virtB2.hvfm2;
            const rho_va0 = isPinion ? virtB2.rho_va01 : virtB2.rho_va02;
            const Rm = isPinion ? geom.Rm1 : geom.Rm2;
            const rmpt = isPinion ? 0.5 * geom.dm1 : 0.5 * geom.dm2;
            const b = isPinion ? geom.b1 : geom.b2;
            const bm = isPinion ? geom.beta_m1 : geom.beta_m2;
            const mmt = isPinion ? geom.mmt1 : geom.mmt2;
            const Fmt = isPinion ? gen.Fmt1 : gen.Fmt2;

            let sN, hN, Y, xoo, rmy0, gJUse, gvanUse;
            if (hyp) {
                const m = isPinion ? hyp.pinion : hyp.wheel;
                sN = m.sN; hN = m.hN; Y = m.Y; xoo = m.xoo; rmy0 = m.rmy0;
                gJUse = m.gJ; gvanUse = hyp.gvanH;
            } else {
                const y3 = isStraightOrZerol
                    ? 0.5 * virtB2.gvan + (virtB2.gvan * virtB2.gvan * yJ) / gEta2                  // (56)
                    : 0.5 * virtB2.gvan + (virtB2.gvan * virtB2.gvan * yJ * Math.pow(cosd(virtB2.beta_vb), 2)
                        + sgn * virtB2.bv * virtB2.gvan * gJ * virtB2.kPrime * sind(virtB2.beta_vb)) / gEta2; // (57)-(58)

                xoo = isStraightOrZerol
                    ? (virtB2.gvan * gJ * virtB2.kPrime * met2) / gEta2                             // (60)
                    : (virtB2.bv * virtB2.gvan * gJ * virtB2.kPrime * Math.pow(cosd(virtB2.beta_vb), 2) * met2
                        - sgn * virtB2.bv * virtB2.bv * yJ * sind(virtB2.beta_vb) * met2) / gEta2;  // (61)-(62)

                const tanAL = (y3 + virtB2.avn * sind(an) - Math.sqrt(Math.max(0, rvaMate * rvaMate - rvbnMate * rvbnMate))) / Math.max(1e-6, rvbn); // (63)
                const aL = Math.atan(tanAL); // rad
                const xih = svmn / (2 * rvn) - invRad(aL) + invRad(an * DEG2RAD);                   // (64)
                const ah = aL - xih;                                                                // (66)
                const dry0 = rvbn / Math.cos(ah) - rvn;                                             // (65)
                rmy0 = rmpt * ((Rm + xoo) / Rm) + dry0 * met2;                                      // (67)

                const lewis = solveLewisParabola(rvn, svmn, hvfm, rho_va0, an, dry0);
                sN = lewis.sN; hN = lewis.hN;
                const xN = (sN * sN) / hN;                                                          // (82)
                Y = (2 / 3) * (1 / Math.max(1e-6, 1 / xN - Math.tan(ah) / (3 * sN)));               // (83)
                gJUse = gJ; gvanUse = virtB2.gvan;
            }

            // Dolan-Broghamer stress concentration factor Yf (Eqs. 173-177)
            const rmf = Math.pow(Math.max(0.01, hvfm - rho_va0), 2) / (rvn + hvfm - rho_va0) + rho_va0; // (173)
            const Yf = L + Math.pow((2 * sN) / rmf, M) * Math.pow((2 * sN) / hN, O);                // (174)

            // Effective face width bce (Eqs. 179-183)
            const gEta2Eff = hyp
                ? Math.pow(gvanUse, 2) * Math.pow(cosd(virtB2.beta_vb), 4) + Math.pow(virtB2.bv * sind(virtB2.beta_vb), 2)
                : gEta2;
            const gK = (b * gvanUse * gJUse * Math.pow(cosd(virtB2.beta_vb), 2)) / gEta2Eff;        // (179)
            let dbi = (b - gK) / (2 * cosd(bm)) - xoo / cosd(bm);                                   // (180)
            let dbe = (b - gK) / (2 * cosd(bm)) + xoo / cosd(bm);                                   // (181)
            if (dbi < 0) { dbe = Math.max(0, (b - gK) / cosd(bm)); dbi = 0; }
            else if (dbe < 0) { dbi = Math.max(0, (b - gK) / cosd(bm)); dbe = 0; }
            const hNa = Math.max(0.1, hN * 25.4);                                                   // (183) uses 25.4 mm/in base
            const bce = Math.min(b, hNa * cosd(bm) * (Math.atan(dbi / hNa) + Math.atan(dbe / hNa)) + gK);

            const YJ = Math.max(0.05, (Y / (Yf * epsN * Yi)) * (rmy0 / rmpt) * (bce / b) * (mmt / met2)); // (51)
            const YA = (isPinion ? mat1.YA : mat2.YA) ?? 1.075;                                     // (184)
            const sigmaF0 = (Fmt / b) * (mmt / (met2 * met2)) * (YA / YJ);                          // (47)
            const sigmaF = sigmaF0 * gen.KA * gen.Kv * gen.KFbeta * gen.KFalpha;                    // (44)
            const qs = sN / Math.max(0.05, rmf);
            return { Y, Yf, bce, YJ, YA, sigmaF0, sigmaF, qs };
        }

        const p = calcMemberB2(1);
        const w = calcMemberB2(2);

        const YST = 2.0;
        const YNT1 = calcYNT(mat1.materialClass, NL1);
        const YNT2 = calcYNT(mat2.materialClass, NL2);
        const Ydelta1 = p.qs >= 1.5 ? 1.0 : 0.95;                                                   // (186a-b)
        const Ydelta2 = w.qs >= 1.5 ? 1.0 : 0.95;
        const YR1 = Rz1 <= 16 ? 1.0 : calcYRrelTB1(mat1.materialClass, Rz1);                        // (185)
        const YR2 = Rz2 <= 16 ? 1.0 : calcYRrelTB1(mat2.materialClass, Rz2);
        const YX1 = calcYX(mat1.materialClass, geom.mmn);
        const YX2 = calcYX(mat2.materialClass, geom.mmn);

        const sigmaFP1 = mat1.sigmaFlim * YST * YNT1 * Ydelta1 * YR1 * YX1;                         // (49)
        const sigmaFP2 = mat2.sigmaFlim * YST * YNT2 * Ydelta2 * YR2 * YX2;
        const SF1 = sigmaFP1 / Math.max(1e-6, p.sigmaF);                                            // (50)
        const SF2 = sigmaFP2 / Math.max(1e-6, w.sigmaF);

        return {
            method: 'B2',
            YJ1: p.YJ, YJ2: w.YJ, Yf1: p.Yf, Yf2: w.Yf, bce1: p.bce, bce2: w.bce,
            YA1: p.YA, YA2: w.YA, epsN, Yi, YST,
            YNT1, YNT2, Ydelta1, Ydelta2, YR1, YR2, YX1, YX2,
            sigmaF01: p.sigmaF0, sigmaF02: w.sigmaF0,
            sigmaF1: p.sigmaF, sigmaF2: w.sigmaF,
            sigmaFP1, sigmaFP2, SF1, SF2
        };
    }

    const ISO10300_3 = {
        calcYX,
        calcYNT,
        calcYRrelTB1,
        calcYdeltaRelTB1,
        calculateBendingB1,
        calculateBendingB2
    };

    if (typeof module !== 'undefined' && module.exports) {
        module.exports = ISO10300_3;
    }
    root.ISO10300_3 = ISO10300_3;
})(typeof window !== 'undefined' ? window : globalThis);
