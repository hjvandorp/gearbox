/**
 * ISO-23509.js — Bevel and Hypoid Gear Geometry per ISO 23509:2016.
 *
 * Implements:
 *   - Clause 6: Pitch Cone Parameters
 *       * Method 0: Non-offset bevel gears (straight, Zerol, spiral)
 *       * Method 1: Gleason hypoid gears (face milling / face hobbing)
 *       * Method 2: Oerlikon hypoid gears (face hobbing)
 *       * Method 3: Klingelnberg hypoid gears (face hobbing)
 *   - Clause 7: Unified Gear Dimensions (Data Type I & II + Table 4 conversion)
 *   - Clause 8: Pinion & Wheel Undercut Checks across cone distance
 *   - Annex B: Preliminary Sizing Helper
 *   - Annex C: Default Tooth Proportions, Backlash (Table C.3), & Depth Tapers (Tables C.4-C.5)
 *   - Annex D: 3D Mesh Force Analysis (Drive & Coast flanks)
 *   - Annex E: Standard Cutter Radii & Blade Groups (Table E.1)
 *
 * Canonical units: lengths in mm, angles in degrees (public API), forces in N, torques in Nm.
 */
(function (root) {
    'use strict';

    const DEG2RAD = Math.PI / 180;
    const RAD2DEG = 180 / Math.PI;

    const sind = d => Math.sin(d * DEG2RAD);
    const cosd = d => Math.cos(d * DEG2RAD);
    const tand = d => Math.tan(d * DEG2RAD);
    const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
    const asind = x => Math.asin(clamp(x, -1, 1)) * RAD2DEG;
    const acosd = x => Math.acos(clamp(x, -1, 1)) * RAD2DEG;
    const atand = x => Math.atan(x) * RAD2DEG;

    /* =========================================================================
     * Annex E — Standard Cutter Presets (Table E.1)
     * ========================================================================= */
    const CUTTER_PRESETS = {
        faceMillingInch: [2.5, 3.25, 3.5, 3.75, 4.375, 5, 6, 7.5, 9, 10.5, 12, 14, 16, 18].map(diaIn => ({
            label: `${diaIn}" dia (rc0 = ${(diaIn * 12.7).toFixed(2)} mm)`,
            rc0: diaIn * 12.7,
            z0: 0
        })),
        faceMillingMetric: [500, 640, 800, 1000].map(diaMm => ({
            label: `Ø${diaMm} mm (rc0 = ${diaMm / 2} mm)`,
            rc0: diaMm / 2,
            z0: 0
        })),
        faceHobbingTwoPart: [
            [25, 1], [25, 2], [30, 3], [40, 3], [55, 5], [75, 5], [100, 5],
            [135, 5], [170, 5], [210, 5], [260, 5], [270, 3], [350, 3], [450, 3]
        ].map(([rc0, z0]) => ({ label: `Two-part rc0=${rc0} mm, z0=${z0}`, rc0, z0 })),
        faceHobbingTwoBlade: [
            [30, 7], [51, 7], [64, 11], [64, 13], [76, 7], [76, 13], [76, 17],
            [88, 11], [88, 17], [88, 19], [100, 5], [105, 13], [105, 19],
            [125, 13], [150, 17], [175, 19]
        ].map(([rc0, z0]) => ({ label: `Two-blade rc0=${rc0} mm, z0=${z0}`, rc0, z0 })),
        faceHobbingThreeBlade: [
            [39, 5], [49, 7], [62, 5], [74, 11], [88, 7], [88, 13],
            [110, 9], [140, 11], [150, 12], [160, 13], [181, 13]
        ].map(([rc0, z0]) => ({ label: `Three-blade rc0=${rc0} mm, z0=${z0}`, rc0, z0 }))
    };

    /* =========================================================================
     * Annex C — Table C.3 Typical Minimum Outer Normal Backlash jen (mm)
     * ========================================================================= */
    const BACKLASH_TABLE_C3 = [
        { max: 1.25, g47: 0.03, g812: 0.05 },
        { max: 1.50, g47: 0.03, g812: 0.05 },
        { max: 2.00, g47: 0.05, g812: 0.08 },
        { max: 2.50, g47: 0.05, g812: 0.08 },
        { max: 3.00, g47: 0.08, g812: 0.10 },
        { max: 4.00, g47: 0.10, g812: 0.13 },
        { max: 5.00, g47: 0.13, g812: 0.15 },
        { max: 6.00, g47: 0.15, g812: 0.20 },
        { max: 8.00, g47: 0.20, g812: 0.25 },
        { max: 10.0, g47: 0.25, g812: 0.33 },
        { max: 12.0, g47: 0.30, g812: 0.41 },
        { max: 16.0, g47: 0.38, g812: 0.51 },
        { max: 20.0, g47: 0.51, g812: 0.69 },
        { max: Infinity, g47: 0.61, g812: 0.81 }
    ];

    function getRecommendedMinBacklashC3(met2, isoGrade = 6) {
        const row = BACKLASH_TABLE_C3.find(r => met2 <= r.max) || BACKLASH_TABLE_C3[BACKLASH_TABLE_C3.length - 1];
        return isoGrade <= 7 ? row.g47 : row.g812;
    }

    /**
     * Annex C — Default AGMA (Type II) tooth proportions (Tables C.1, C.2, Fig C.1)
     */
    function getDefaultProportionsAnnexC({ gearType = 'spiral', z1, z2, delta1, delta2, zeta_m = 0 }) {
        const u = z2 / z1;
        const eta = asind(sind(zeta_m) * cosd(delta2));
        const ua = Math.sqrt((cosd(delta1) * tand(delta2) * cosd(eta)) / cosd(delta2));
        const invUa2 = 1 / (ua * ua);

        let kd = 2.0;
        let cham = 0.210 + 0.290 * invUa2;
        const kc = 0.125;

        if (gearType === 'spiral') {
            const kdMap = { 11: 1.995, 10: 1.975, 9: 1.940, 8: 1.895, 7: 1.835, 6: 1.765 };
            const chamMap = {
                11: [0.210, 0.280], 10: [0.175, 0.260], 9: [0.145, 0.235],
                8: [0.130, 0.195], 7: [0.110, 0.160], 6: [0.100, 0.115]
            };
            if (kdMap[z1]) kd = kdMap[z1];
            if (chamMap[z1]) cham = chamMap[z1][0] + chamMap[z1][1] * invUa2;
        } else if (gearType === 'hypoid') {
            const kdMap = { 10: 1.950, 9: 1.900, 8: 1.850, 7: 1.800, 6: 1.750 };
            const chamMap = {
                11: [0.210, 0.280], 10: [0.175, 0.260], 9: [0.145, 0.235],
                8: [0.130, 0.195], 7: [0.110, 0.160], 6: [0.100, 0.115]
            };
            if (kdMap[z1]) kd = kdMap[z1];
            if (chamMap[z1]) cham = chamMap[z1][0] + chamMap[z1][1] * invUa2;
        }

        const kt = -0.088 + 0.092 * u - 0.004 * u * u + 0.0016 * (z1 - 30) * (u - 1);
        const typeI = convertTypeIItoI({ kd, kc, cham, kt });
        return { ua, kd, kc, cham, kt, ...typeI };
    }

    /**
     * Table 4 — Data Type II (AGMA) -> Data Type I (ISO/European)
     */
    function convertTypeIItoI({ kd, kc, cham, kt, Wm2, mmn, alpha_nD, alpha_nC }) {
        const xhm1 = kd * (0.5 - cham);
        const khap = kd / 2;
        const khfp = kd * (kc + 0.5);
        let xsmn;
        if (Number.isFinite(kt)) {
            xsmn = kt / 2;
        } else if (Number.isFinite(Wm2) && Number.isFinite(mmn) && mmn > 0) {
            xsmn = 0.5 * (Wm2 / mmn + kd * (kc + 0.5) * (tand(alpha_nD) + tand(alpha_nC)) - Math.PI / 2);
        } else {
            xsmn = 0;
        }
        return { xhm1, khap, khfp, xsmn };
    }

    /**
     * Table 4 — Data Type I (ISO/European) -> Data Type II (AGMA)
     */
    function convertTypeItoII({ xhm1, khap, khfp, xsmn }) {
        const kd = 2 * khap;
        const cham = khap > 0 ? 0.5 * (1 - xhm1 / khap) : 0.5;
        const kc = khap > 0 ? 0.5 * (khfp / khap - 1) : 0.125;
        const kt = 2 * xsmn;
        return { kd, kc, cham, kt };
    }

    /* =========================================================================
     * Clause 6 — Pitch Cone Parameter Solvers (Methods 0, 1, 2, 3)
     * ========================================================================= */

    /**
     * 6.2.1 Method 0 — Non-offset bevel gears (a = 0)
     */
    function solvePitchConesMethod0(inp) {
        const { Sigma, z1, z2, de2, b2, beta_m2 } = inp;
        const u = z2 / z1;                                          // (1)
        const delta1 = atand(sind(Sigma) / (cosd(Sigma) + u));      // (2)
        const delta2 = Sigma - delta1;                              // (3)
        const Re2 = de2 / (2 * sind(delta2));                       // (4)
        const Rm2 = Re2 - b2 / 2;                                   // (5)
        const Rm1 = Rm2;                                            // (5)
        const beta_m1 = beta_m2;                                    // (6)
        const cbe2 = 0.5;                                           // (7)
        return {
            method: 0,
            u, delta1, delta2, Rm1, Rm2, beta_m1, beta_m2, cbe2,
            iterations: 0, converged: true, residual: 0
        };
    }

    /**
     * 6.2.2 Method 1 — Gleason Hypoid (face milling or face hobbing)
     */
    function solvePitchConesMethod1(inp) {
        const { Sigma, a, z1, z2, de2, b2, beta_m1: betaDelta1, rc0, z0 = 0, process = 'face_milling' } = inp;
        if (Math.abs(a) < 1e-9) {
            return { ...solvePitchConesMethod0({ ...inp, beta_m2: betaDelta1 }), method: 1 };
        }

        const u = z2 / z1;                                          // (8)
        const dSigma = Sigma - 90;                                  // (10)
        const delta_int2 = atand((u * cosd(dSigma)) / (1.2 * (1 - u * sind(dSigma)))); // (11)
        const rmpt2 = (de2 - b2 * sind(delta_int2)) / 2;            // (12)
        const eps_i_p = asind((a * sind(delta_int2)) / rmpt2);      // (13)
        const K1 = tand(betaDelta1) * sind(eps_i_p) + cosd(eps_i_p);// (14)
        const rmn1 = (rmpt2 * K1) / u;                              // (15)
        let eta0 = atand(a / (rmpt2 * (tand(delta_int2) * cosd(dSigma) - sind(dSigma)) + rmn1)); // (16)

        function evalEta(eta) {
            const eps2 = asind((a - rmn1 * sind(eta)) / rmpt2);                                     // (17)
            const delta_int1 = atand(sind(eta) / (tand(eps2) * cosd(dSigma)) + tand(dSigma) * cosd(eta)); // (18)
            const eps2_p = asind((sind(eps2) * cosd(dSigma)) / cosd(delta_int1));                   // (19)
            const beta_mint1 = atand((K1 - cosd(eps2_p)) / sind(eps2_p));                           // (20)
            const dK = sind(eps2_p) * (tand(betaDelta1) - tand(beta_mint1));                        // (21)
            const drmpt1 = rmpt2 * (dK / u);                                                        // (22)
            const eps1 = asind(sind(eps2) - (drmpt1 / rmpt2) * sind(eta));                          // (23)
            const delta1 = atand(sind(eta) / (tand(eps1) * cosd(dSigma)) + tand(dSigma) * cosd(eta)); // (24)
            const eps1_p = asind((sind(eps1) * cosd(dSigma)) / cosd(delta1));                       // (25)
            const beta_m1 = atand((K1 + dK - cosd(eps1_p)) / sind(eps1_p));                         // (26)
            const beta_m2 = beta_m1 - eps1_p;                                                       // (27)
            const delta2 = atand(sind(eps1) / (tand(eta) * cosd(dSigma)) + cosd(eps1) * tand(dSigma)); // (28)
            const Rm1 = (rmn1 + drmpt1) / sind(delta1);                                             // (29)
            const Rm2 = rmpt2 / sind(delta2);                                                       // (30)
            const rmpt1 = Rm1 * sind(delta1);                                                       // (31)
            const alpha_lim = atand(
                -((tand(delta1) * tand(delta2)) / cosd(eps1_p)) *
                ((Rm1 * sind(beta_m1) - Rm2 * sind(beta_m2)) / (Rm1 * tand(delta1) + Rm2 * tand(delta2)))
            );                                                                                      // (32)
            const denom = -tand(alpha_lim) * (tand(beta_m1) / (Rm1 * tand(delta1)) + tand(beta_m2) / (Rm2 * tand(delta2)))
                + 1 / (Rm1 * cosd(beta_m1)) - 1 / (Rm2 * cosd(beta_m2));
            const rho_lim = ((1 / cosd(alpha_lim)) * (tand(beta_m1) - tand(beta_m2))) / denom;      // (33)

            let rho_mbeta;
            if (process === 'face_hobbing' && z0 > 0) {
                const zp = z2 / sind(delta2);                                                       // (34)
                const nu = asind((Rm2 * z0 * cosd(beta_m2)) / (rc0 * zp));                          // (35)
                const lam = 90 - beta_m2 + nu;                                                      // (36)
                const rhoP0 = Math.sqrt(Rm2 * Rm2 + rc0 * rc0 - 2 * Rm2 * rc0 * cosd(lam));         // (37)
                const eta1 = acosd(((Rm2 * cosd(beta_m2)) / (rhoP0 * zp)) * (zp + z0));             // (38)
                rho_mbeta = Rm2 * cosd(beta_m2) * (tand(beta_m2) + tand(eta1) / (1 + tand(nu) * (tand(beta_m2) + tand(eta1)))); // (39)
            } else {
                rho_mbeta = rc0;                                                                    // (40)
            }
            const err = rho_mbeta / rho_lim - 1;
            return { eta, delta1, delta2, Rm1, Rm2, rmpt1, beta_m1, beta_m2, alpha_lim, rho_lim, rho_mbeta, err };
        }

        // Secant iteration starting from eta0
        let x0 = eta0;
        let r0 = evalEta(x0);
        let x1 = x0 + (r0.err > 0 ? -0.5 : 0.5);
        let r1 = evalEta(x1);
        let best = Math.abs(r0.err) < Math.abs(r1.err) ? r0 : r1;
        let iter = 1;

        for (let k = 0; k < 40; k++) {
            iter = k + 1;
            if (Math.abs(best.err) <= 1e-6) break;
            const df = r1.err - r0.err;
            let x2;
            if (Math.abs(df) > 1e-12 && Number.isFinite(df)) {
                const step = clamp(-r1.err * (x1 - x0) / df, -5, 5);
                x2 = x1 + step;
            } else {
                x2 = x1 + (r1.err > 0 ? -0.25 : 0.25);
            }
            if (!Number.isFinite(x2) || Math.abs(x2) > 85) break;
            const r2 = evalEta(x2);
            if (!Number.isFinite(r2.err)) break;
            x0 = x1; r0 = r1;
            x1 = x2; r1 = r2;
            if (Math.abs(r2.err) < Math.abs(best.err)) best = r2;
        }

        const cbe2 = (de2 / (2 * sind(best.delta2)) - best.Rm2) / b2;                               // (41)
        return {
            method: 1,
            u,
            delta1: best.delta1,
            delta2: best.delta2,
            Rm1: best.Rm1,
            Rm2: best.Rm2,
            beta_m1: best.beta_m1,
            beta_m2: best.beta_m2,
            cbe2,
            eta: best.eta,
            rho_lim: best.rho_lim,
            rho_mbeta: best.rho_mbeta,
            iterations: iter,
            converged: Math.abs(best.err) <= 0.01,
            residual: best.err
        };
    }

    /**
     * 6.2.3 Method 2 — Oerlikon Hypoid (face hobbing; uses dm2 input)
     */
    function solvePitchConesMethod2(inp) {
        const { Sigma, a, z1, z2, dm2: dm2In, de2, b2, beta_m2, rc0, z0 = 13 } = inp;
        const u = z2 / z1;                                                                          // (44)
        const delta1_app = atand(sind(Sigma) / (u + cosd(Sigma)));                                  // (45)
        const delta2_app = Sigma - delta1_app;                                                      // (46)
        // If user supplies de2 instead of dm2, estimate dm2
        const dm2 = Number.isFinite(dm2In) && dm2In > 0 ? dm2In : (de2 - b2 * sind(delta2_app));

        if (Math.abs(a) < 1e-9) {
            const Rm2 = dm2 / (2 * sind(delta2_app));
            return {
                method: 2, u, delta1: delta1_app, delta2: delta2_app,
                Rm1: Rm2, Rm2, beta_m1: beta_m2, beta_m2, cbe2: 0.5,
                iterations: 0, converged: true, residual: 0
            };
        }

        const nu = asind((z0 * dm2 * cosd(beta_m2)) / (2 * z2 * rc0));                              // (42)
        const lam = 90 - beta_m2 + nu;                                                              // (43)
        const zeta_mapp = asind((2 * a / dm2) / (1 + cosd(delta2_app) / (u * cosd(delta1_app))));   // (47)
        const F_app = cosd(beta_m2) / cosd(beta_m2 + zeta_mapp);                                    // (48)
        const dm1_app = (F_app * dm2) / u;                                                          // (49)
        const phi2 = atand((u * cosd(zeta_mapp)) / (u / tand(delta2_app) + (F_app - 1) * sind(Sigma))); // (50)
        const Rm_app = dm2 / (2 * sind(phi2));                                                      // (51)
        const eta1 = atand((rc0 * cosd(nu) - Rm_app * sind(beta_m2)) / (rc0 * sind(nu) + Rm_app * cosd(beta_m2))); // (52)
        const phi3 = atand(tand(beta_m2 + eta1) / sind(phi2));                                      // (53)
        const delta1_pp = atand((dm1_app * sind(Sigma)) / (dm2 * cosd(zeta_mapp) + dm1_app * cosd(Sigma) - (2 * a) / tand(phi3 + zeta_mapp))); // (54)
        const delta2_pp = Sigma - delta1_pp;                                                        // (55)
        const delta2_imp0 = atand(tand(delta2_pp) * cosd(zeta_mapp));                               // (56)

        function evalDelta2Imp(delta2_imp) {
            const eta_p = atand((sind(zeta_mapp) * cosd(delta2_imp)) / cosd(Sigma - delta2_imp));   // (57)
            const eta_app = atand((2 * a) / (dm2 * tand(delta2_imp) + dm1_app * (cosd(eta_p) * sind(beta_m2 + eta1)) / cosd(Sigma - delta2_imp))); // (58)
            const zeta_m_imp = asind((2 * a) / dm2 - (F_app * tand(eta_app) * sind(delta2_imp) * cosd(eta_p)) / (u * cosd(Sigma - delta2_imp))); // (59)
            const zeta_mp_imp = atand((tand(zeta_m_imp) * sind(Sigma)) / cosd(Sigma - delta2_imp)); // (60)
            const F = cosd(beta_m2) / cosd(beta_m2 + zeta_mp_imp);                                  // (61)
            const dm1_i = (F * dm2) / u;                                                            // (62)
            const phi4 = atand((sind(lam) * sind(Sigma)) / (dm2 / (2 * rc0) - cosd(lam) * sind(delta2_imp))); // (63)
            const delta1_pp_imp = atand((dm1_i * sind(Sigma)) / (dm2 * cosd(zeta_m_imp) + dm1_i * cosd(Sigma) * cosd(eta_p) - (2 * a) / tand(phi4 + zeta_m_imp))); // (64)
            const delta2_pp_imp = Sigma - delta1_pp_imp;                                            // (65)
            const delta2 = atand(tand(delta2_pp_imp) * cosd(zeta_mp_imp));                          // (66)
            const phi5 = atand(tand(delta2) / cosd(zeta_m_imp));                                    // (67)
            const eta_pimp = atand((tand(eta_app) * sind(phi5)) / cosd(Sigma - phi5));              // (68)
            const eta = atand((2 * a) / (dm2 * tand(delta2) + dm1_i * (cosd(eta_pimp) * sind(phi5)) / cosd(Sigma - phi5))); // (69)
            const zeta_m = asind(tand(delta2) * tand(eta));                                         // (70)
            const zeta_mp = atand((tand(zeta_m) * sind(Sigma)) / cosd(Sigma - delta2));             // (71)
            const beta_m1 = beta_m2 + zeta_mp;                                                      // (72)
            const dm1 = (dm2 * cosd(beta_m2)) / (u * cosd(beta_m1));                                // (73)
            const xi = Math.abs(Sigma - 90) < 1e-9
                ? (90 - delta2)                                                                     // (75)
                : (atand(tand(Sigma) * cosd(zeta_m)) - delta2);                                     // (74)
            const delta1 = atand(tand(xi) * cosd(zeta_mp));                                         // (76)
            const Rm1 = dm1 / (2 * sind(delta1));                                                   // (77)
            const Rm2 = dm2 / (2 * sind(delta2));                                                   // (78)
            const rhoP0 = Math.sqrt(rc0 * rc0 + Rm2 * Rm2 - 2 * rc0 * Rm2 * cosd(lam));             // (79)
            const phi6 = asind((rc0 * sind(lam)) / rhoP0);                                          // (80)
            const phi_comp = 180 - zeta_mp - phi6;                                                  // (81)
            const Rmcheck = (Rm2 * sind(phi6)) / sind(phi_comp);                                    // (82)
            const err = Rm1 / Rmcheck - 1;
            return { delta2_imp, delta1, delta2, Rm1, Rm2, beta_m1, beta_m2, Rmcheck, err };
        }

        let x0 = delta2_imp0;
        let r0 = evalDelta2Imp(x0);
        let x1 = x0 + (r0.err < 0 ? 0.5 : -0.5);
        let r1 = evalDelta2Imp(x1);
        let best = Math.abs(r0.err) < Math.abs(r1.err) ? r0 : r1;
        let iter = 1;

        for (let k = 0; k < 40; k++) {
            iter = k + 1;
            if (Math.abs(best.err) <= 1e-6) break;
            const df = r1.err - r0.err;
            let x2;
            if (Math.abs(df) > 1e-12 && Number.isFinite(df)) {
                const step = clamp(-r1.err * (x1 - x0) / df, -5, 5);
                x2 = x1 + step;
            } else {
                x2 = x1 + (r1.err < 0 ? 0.25 : -0.25);
            }
            if (!Number.isFinite(x2) || x2 <= 5 || x2 >= 89) break;
            const r2 = evalDelta2Imp(x2);
            if (!Number.isFinite(r2.err)) break;
            x0 = x1; r0 = r1;
            x1 = x2; r1 = r2;
            if (Math.abs(r2.err) < Math.abs(best.err)) best = r2;
        }

        return {
            method: 2,
            u,
            delta1: best.delta1,
            delta2: best.delta2,
            Rm1: best.Rm1,
            Rm2: best.Rm2,
            beta_m1: best.beta_m1,
            beta_m2: best.beta_m2,
            cbe2: 0.5,                                                                              // (83)
            iterations: iter,
            converged: Math.abs(best.err) <= 0.01,
            residual: best.err
        };
    }

    /**
     * 6.2.4 Method 3 — Klingelnberg Hypoid (face hobbing)
     */
    function solvePitchConesMethod3(inp) {
        const { Sigma, a, z1, z2, de2, b2, beta_m2, rc0, z0 = 5 } = inp;
        if (Math.abs(a) < 1e-9) {
            return { ...solvePitchConesMethod0(inp), method: 3 };
        }

        const u = z2 / z1;                                                                          // (84)
        let F = 1;                                                                                  // (85)
        let delta2 = atand(sind(Sigma) / (F / u + cosd(Sigma)));                                    // (86)
        let delta1 = Sigma - delta2;                                                                // (87)

        let Rm1 = 0, Rm2 = 0, beta_m1 = beta_m2, residual = Infinity, converged = false, iter = 0;

        for (let k = 0; k < 60; k++) {
            iter = k + 1;
            const dm2 = de2 - b2 * sind(delta2);                                                    // (88)
            const zeta_m = asind((2 * a) / (dm2 * (1 + (F * cosd(delta2)) / (u * cosd(delta1)))));  // (89)
            delta1 = asind(cosd(zeta_m) * sind(Sigma) * cosd(delta2) - cosd(Sigma) * sind(delta2)); // (90)
            const zeta_mp = asind((sind(zeta_m) * sind(Sigma)) / cosd(delta1));                     // (91)
            const mmn = (cosd(beta_m2) * dm2) / z2;                                                 // (92)
            beta_m1 = beta_m2 + zeta_mp;                                                            // (93)
            F = cosd(beta_m2) / cosd(beta_m1);                                                      // (94)
            const dm1 = (dm2 / u) * F;                                                              // (95)
            Rm1 = dm1 / (2 * sind(delta1));                                                         // (96)
            Rm2 = dm2 / (2 * sind(delta2));                                                         // (97)
            const nu = asind((z0 * mmn) / (2 * rc0));                                               // (98)
            const vartheta_m = atand(sind(delta2) * tand(zeta_m));                                  // (99)
            const A3 = rc0 * Math.pow(cosd(beta_m2 - nu), 2);                                       // (100)
            const A4 = Rm2 * cosd(beta_m2 + vartheta_m) * cosd(beta_m2);                            // (101)
            const A5 = sind(zeta_mp) * cosd(vartheta_m) * cosd(nu);                                 // (102)
            const A6 = Rm2 * cosd(beta_m2) + rc0 * sind(nu);                                        // (103)
            const A7 = cosd(beta_m1) * cosd(beta_m2 + vartheta_m)
                - (sind(beta_m2 + vartheta_m - nu) * sind(zeta_mp)) / cosd(beta_m2 - nu);           // (104)
            const Rmint = (A3 * A4) / (A5 * A6 + A3 * A7);                                          // (105)

            residual = Math.abs(Rmint - Rm1) / Rm1;
            const passed = residual < 0.0001;                                                       // (106)

            delta1 = asind(dm1 / (2 * Rmint));                                                      // (107)
            delta2 = acosd(
                (sind(delta1) * cosd(zeta_m) * sind(Sigma) + cosd(delta1) * cosd(zeta_mp) * cosd(Sigma))
                / (1 - Math.pow(sind(Sigma) * sind(zeta_m), 2))
            );                                                                                      // (108)

            if (passed) {
                converged = true;
                break;
            }
        }

        return {
            method: 3,
            u, delta1, delta2, Rm1, Rm2, beta_m1, beta_m2,
            cbe2: 0.5,                                                                              // (109)
            iterations: iter,
            converged,
            residual
        };
    }

    /* =========================================================================
     * Clause 7 — Unified Gear Dimensions + Clause 8 Undercut Check
     * ========================================================================= */
    function calculateGeometry(input) {
        const method = Number(input.method ?? 0);
        const process = input.process || (method >= 2 ? 'face_hobbing' : 'face_milling');
        const gearType = input.gearType || (Math.abs(input.a || 0) > 1e-6 ? 'hypoid' : (Math.abs(input.beta_m2 || 0) < 1e-6 ? 'straight' : 'spiral'));
        const Sigma = Number(input.Sigma ?? 90);
        const a = method === 0 ? 0 : Number(input.a ?? 0);
        const z1 = Math.round(Number(input.z1));
        const z2 = Math.round(Number(input.z2));
        const de2In = Number(input.de2);
        const dm2In = Number(input.dm2);
        const b2 = Number(input.b2);
        const beta_m1In = Number(input.beta_m1 ?? input.beta_m2 ?? 0);
        const beta_m2In = Number(input.beta_m2 ?? 0);
        const rc0 = Number(input.rc0 ?? 100);
        const z0 = Number(input.z0 ?? (process === 'face_hobbing' ? 5 : 0));
        const hand1 = input.hand1 || 'LH'; // Pinion spiral hand ('LH' or 'RH')
        const hand2 = hand1 === 'LH' ? 'RH' : 'LH';

        // Stage 1: Pitch Cone Parameters (Clause 6)
        let pc;
        const pcInput = { Sigma, a, z1, z2, de2: de2In, dm2: dm2In, b2, beta_m1: beta_m1In, beta_m2: beta_m2In, rc0, z0, process };
        if (method === 0) pc = solvePitchConesMethod0(pcInput);
        else if (method === 1) pc = solvePitchConesMethod1(pcInput);
        else if (method === 2) pc = solvePitchConesMethod2(pcInput);
        else pc = solvePitchConesMethod3(pcInput);

        const { u, delta1, delta2, Rm1, Rm2, beta_m1, beta_m2, cbe2 } = pc;

        // 7.2 Basic Data (110)-(131)
        const dm1 = 2 * Rm1 * sind(delta1);                                                         // (110)
        const dm2 = 2 * Rm2 * sind(delta2);                                                         // (111)
        const dSigma = Sigma - 90;                                                                  // (112)
        const zeta_m = Math.abs(a) < 1e-9 ? 0 : asind((2 * a) / (dm2 + dm1 * (cosd(delta2) / cosd(delta1)))); // (113)
        const zeta_mp = Math.abs(a) < 1e-9 ? 0 : asind((sind(zeta_m) * sind(Sigma)) / cosd(delta1));          // (114)
        const ap = Rm2 * sind(zeta_mp);                                                             // (115)
        const mmn = (2 * Rm2 * sind(delta2) * cosd(beta_m2)) / z2;                                  // (116)
        const alpha_lim = -atand(
            ((tand(delta1) * tand(delta2)) / cosd(zeta_mp)) *
            ((Rm1 * sind(beta_m1) - Rm2 * sind(beta_m2)) / (Rm1 * tand(delta1) + Rm2 * tand(delta2)))
        );                                                                                          // (117)

        const alpha_dD = Number(input.alpha_dD ?? 20);
        const alpha_dC = Number(input.alpha_dC ?? alpha_dD);
        const falim = Number(input.falim ?? (Math.abs(a) > 1e-6 ? 1 : 0));
        const alpha_nD = alpha_dD + falim * alpha_lim;                                              // (118)
        const alpha_nC = alpha_dC - falim * alpha_lim;                                              // (119)
        const alpha_eD = alpha_nD - alpha_lim;                                                      // (120)
        const alpha_eC = alpha_nC + alpha_lim;                                                      // (121)

        const Re2 = Rm2 + cbe2 * b2;                                                                // (122)
        const Ri2 = Re2 - b2;                                                                       // (123)
        const de2 = 2 * Re2 * sind(delta2);                                                         // (124)
        const di2 = 2 * Ri2 * sind(delta2);                                                         // (125)
        const met2 = de2 / z2;                                                                      // (126)
        const be2 = Re2 - Rm2;                                                                      // (127)
        const bi2 = Rm2 - Ri2;                                                                      // (128)
        const tzm2 = (dm1 * sind(delta2)) / (2 * cosd(delta1))
            - 0.5 * cosd(zeta_m) * tand(dSigma) * (dm2 + (dm1 * cosd(delta2)) / cosd(delta1));      // (129)
        const tzm1 = 0.5 * dm2 * cosd(zeta_m) * cosd(dSigma) - tzm2 * sind(dSigma);                 // (130)
        const tz1 = Rm1 * cosd(delta1) - tzm1;                                                      // (131)
        const tz2 = Rm2 * cosd(delta2) - tzm2;                                                      // (131)

        // Resolve Data Type I vs Type II tooth proportion inputs
        const dataType = input.dataType || 'I';
        let xhm1, khap, khfp, xsmn, kd, kc, cham, kt;
        if (dataType === 'II') {
            kd = Number(input.kd ?? 2.0);
            kc = Number(input.kc ?? 0.125);
            cham = Number(input.cham ?? 0.5);
            const conv = convertTypeIItoI({
                kd, kc, cham,
                kt: Number.isFinite(Number(input.kt)) && input.kt !== '' && input.kt !== null && input.kt !== undefined ? Number(input.kt) : NaN,
                Wm2: Number.isFinite(Number(input.Wm2)) ? Number(input.Wm2) : NaN,
                mmn, alpha_nD, alpha_nC
            });
            xhm1 = conv.xhm1; khap = conv.khap; khfp = conv.khfp; xsmn = conv.xsmn;
            kt = 2 * xsmn;
        } else {
            xhm1 = Number(input.xhm1 ?? 0);
            khap = Number(input.khap ?? 1.0);
            khfp = Number(input.khfp ?? 1.25);
            xsmn = Number(input.xsmn ?? 0);
            const conv = convertTypeItoII({ xhm1, khap, khfp, xsmn });
            kd = conv.kd; kc = conv.kc; cham = conv.cham; kt = conv.kt;
        }
        const xhm2 = -xhm1;

        // 7.3 Tooth Depth at Calculation Point (132)-(139)
        const hmw = 2 * mmn * khap;                                                                 // (132)
        const ham2 = mmn * (khap - xhm1);                                                           // (133)
        const hfm2 = mmn * (khfp + xhm1);                                                           // (134)
        const ham1 = mmn * (khap + xhm1);                                                           // (135)
        const hfm1 = mmn * (khfp - xhm1);                                                           // (136)
        const c = mmn * (khfp - khap);                                                              // (137)
        const hm = ham1 + hfm1;                                                                     // (138)/(139)

        // 7.4 Root Angles and Face Angles (140)-(153)
        const alpha_n = 0.5 * (alpha_nD + alpha_nC);                                                // (201)
        const taperType = input.taperType || 'standard';
        let theta_a2, theta_f2;
        if (taperType === 'custom' && Number.isFinite(Number(input.theta_a2)) && Number.isFinite(Number(input.theta_f2))) {
            theta_a2 = Number(input.theta_a2);
            theta_f2 = Number(input.theta_f2);
        } else if (taperType === 'uniform') {
            theta_a2 = 0;
            theta_f2 = 0;
        } else {
            const sumTfS = atand(hfm1 / Rm2) + atand(hfm2 / Rm2);                                   // (C.3)
            if (taperType === 'standard') {
                theta_a2 = atand(hfm1 / Rm2);                                                       // (C.6)
                theta_f2 = sumTfS - theta_a2;                                                       // (C.7)
            } else {
                const sumTfC = (90 * met2) / (Re2 * tand(alpha_n) * cosd(beta_m2))
                    * (1 - (Rm2 * sind(beta_m2)) / Math.max(rc0, 1e-6));                            // (C.4)
                const sumTf = taperType === 'modified_slot' ? Math.min(sumTfC, 1.3 * sumTfS) : sumTfC; // (C.5)
                theta_a2 = sumTf * (ham2 / hmw);                                                    // (C.8)/(C.10)
                theta_f2 = sumTf - theta_a2;                                                        // (C.9)/(C.11)
            }
        }

        const delta_a2 = delta2 + theta_a2;                                                         // (140)
        const delta_f2 = delta2 - theta_f2;                                                         // (141)
        const phi_R = atand((a * tand(dSigma) * cosd(delta_f2)) / (Rm2 * cosd(theta_f2) - tz2 * cosd(delta_f2))); // (142)
        const phi_o = atand((a * tand(dSigma) * cosd(delta_a2)) / (Rm2 * cosd(theta_a2) - tz2 * cosd(delta_a2))); // (143)
        const zeta_R = asind((a * cosd(phi_R) * sind(delta_f2)) / (Rm2 * cosd(theta_f2) - tz2 * cosd(delta_f2))) - phi_R; // (144)
        const zeta_o = asind((a * cosd(phi_o) * sind(delta_a2)) / (Rm2 * cosd(theta_a2) - tz2 * cosd(delta_a2))) - phi_o; // (145)
        const delta_a1 = asind(sind(dSigma) * sind(delta_f2) + cosd(dSigma) * cosd(delta_f2) * cosd(zeta_R)); // (146)
        const delta_f1 = asind(sind(dSigma) * sind(delta_a2) + cosd(dSigma) * cosd(delta_a2) * cosd(zeta_o)); // (147)
        const theta_a1 = delta_a1 - delta1;                                                         // (148)
        const theta_f1 = delta1 - delta_f1;                                                         // (149)
        const tzF2 = tz2 - (Rm2 * sind(theta_a2) - ham2 * cosd(theta_a2)) / sind(delta_a2);         // (150)
        const tzR2 = tz2 + (Rm2 * sind(theta_f2) - hfm2 * cosd(theta_f2)) / sind(delta_f2);         // (151)
        const tzF1 = (a * sind(zeta_R) * cosd(delta_f2) - tzR2 * sind(delta_f2) - c) / sind(delta_a1); // (152)
        const tzR1 = (a * sind(zeta_o) * cosd(delta_a2) - tzF2 * sind(delta_a2) - c) / sind(delta_f1); // (153)

        // 7.5 Pinion Face Width b1 (154)-(173)
        const bp1 = Math.sqrt(Math.max(0, Re2 * Re2 - ap * ap)) - Math.sqrt(Math.max(0, Ri2 * Ri2 - ap * ap)); // (154)
        const b1A = Math.sqrt(Math.max(0, Rm2 * Rm2 - ap * ap)) - Math.sqrt(Math.max(0, Ri2 * Ri2 - ap * ap)); // (155)
        let b1, be1, bi1;
        if (method === 0) {
            b1 = b2;                                                                                // (156)
            be1 = cbe2 * b1;                                                                        // (157)
            bi1 = b1 - be1;                                                                         // (158)
        } else if (method === 1) {
            const lam_p = atand((sind(zeta_mp) * cosd(delta2)) / (u * cosd(delta1) + cosd(delta2) * cosd(zeta_mp))); // (159)
            const breri1 = (b2 * cosd(lam_p)) / cosd(zeta_mp - lam_p);                              // (160)
            const dbx1 = hmw * sind(zeta_R) * (1 - 1 / u);                                          // (161)
            const dgxe = (cbe2 * breri1 / cosd(theta_a1)) * cosd(delta_a1) + dbx1 - (hfm2 - c) * sind(delta1); // (162)
            const dgxi = ((1 - cbe2) * breri1 / cosd(theta_a1)) * cosd(delta_a1) + dbx1 + (hfm2 - c) * sind(delta1); // (163)
            be1 = ((dgxe + ham1 * sind(delta1)) / cosd(delta_a1)) * cosd(theta_a1);                 // (164)
            bi1 = (dgxi - ham1 * sind(delta1)) / (cosd(delta1) - tand(theta_a1) * sind(delta1));    // (165)
            b1 = bi1 + be1;                                                                         // (166)
        } else if (method === 2) {
            b1 = b2 * (1 + Math.pow(tand(zeta_mp), 2));                                             // (167)
            be1 = cbe2 * b1;                                                                        // (168)
            bi1 = b1 - be1;                                                                         // (169)
        } else {
            b1 = Math.floor(bp1 + 3 * mmn * Math.abs(tand(zeta_mp)) + 1);                           // (170)
            const bx = (b1 - bp1) / 2;                                                              // (171)
            bi1 = b1A + bx;                                                                         // (172)
            be1 = b1 - bi1;                                                                         // (173)
        }

        // 7.6 Inner and Outer Spiral Angles (174)-(194)
        const Re21 = Math.sqrt(Rm2 * Rm2 + be1 * be1 + 2 * Rm2 * be1 * cosd(zeta_mp));              // (174)
        const Ri21 = Math.sqrt(Rm2 * Rm2 + bi1 * bi1 - 2 * Rm2 * bi1 * cosd(zeta_mp));              // (175)
        let nu = 0, rhoP0 = 0, rhob = 0;
        let beta_e21, beta_i21, beta_e2, beta_i2;

        if (gearType === 'straight' && Math.abs(beta_m2) < 1e-6 && Math.abs(a) < 1e-9) {
            beta_e21 = 0; beta_i21 = 0; beta_e2 = 0; beta_i2 = 0;
        } else if (process === 'face_hobbing' && z0 > 0) {
            nu = asind((z0 * mmn) / (2 * rc0));                                                     // (176)
            rhoP0 = Math.sqrt(Rm2 * Rm2 + rc0 * rc0 - 2 * Rm2 * rc0 * sind(beta_m2 - nu));          // (177)
            rhob = rhoP0 / (1 + (z0 / z2) * sind(delta2));                                          // (178)
            const phi_e21 = acosd((Re21 * Re21 + rhoP0 * rhoP0 - rc0 * rc0) / (2 * Re21 * rhoP0));  // (179)
            const phi_i21 = acosd((Ri21 * Ri21 + rhoP0 * rhoP0 - rc0 * rc0) / (2 * Ri21 * rhoP0));  // (180)
            beta_e21 = atand((Re21 - rhob * cosd(phi_e21)) / (rhob * sind(phi_e21)));               // (181)
            beta_i21 = atand((Ri21 - rhob * cosd(phi_i21)) / (rhob * sind(phi_i21)));               // (182)
            const phi_e2 = acosd((Re2 * Re2 + rhoP0 * rhoP0 - rc0 * rc0) / (2 * Re2 * rhoP0));      // (189)
            const phi_i2 = acosd((Ri2 * Ri2 + rhoP0 * rhoP0 - rc0 * rc0) / (2 * Ri2 * rhoP0));      // (190)
            beta_e2 = atand((Re2 - rhob * cosd(phi_e2)) / (rhob * sind(phi_e2)));                   // (191)
            beta_i2 = atand((Ri2 - rhob * cosd(phi_i2)) / (rhob * sind(phi_i2)));                   // (192)
        } else {
            beta_e21 = asind((2 * Rm2 * rc0 * sind(beta_m2) - Rm2 * Rm2 + Re21 * Re21) / (2 * Re21 * rc0)); // (183)
            beta_i21 = asind((2 * Rm2 * rc0 * sind(beta_m2) - Rm2 * Rm2 + Ri21 * Ri21) / (2 * Ri21 * rc0)); // (184)
            beta_e2 = asind((2 * Rm2 * rc0 * sind(beta_m2) - Rm2 * Rm2 + Re2 * Re2) / (2 * Re2 * rc0));     // (193)
            beta_i2 = asind((2 * Rm2 * rc0 * sind(beta_m2) - Rm2 * Rm2 + Ri2 * Ri2) / (2 * Ri2 * rc0));     // (194)
        }
        const zeta_ep21 = Math.abs(ap) < 1e-9 ? 0 : asind(ap / Re21);                               // (185)
        const zeta_ip21 = Math.abs(ap) < 1e-9 ? 0 : asind(ap / Ri21);                               // (186)
        const beta_e1 = beta_e21 + zeta_ep21;                                                       // (187)
        const beta_i1 = beta_i21 + zeta_ip21;                                                       // (188)

        // 7.7 Outer and Inner Tooth Depth (195)-(200)
        const hae1 = ham1 + be1 * tand(theta_a1);                                                   // (195)
        const hae2 = ham2 + be2 * tand(theta_a2);
        const hfe1 = hfm1 + be1 * tand(theta_f1);                                                   // (196)
        const hfe2 = hfm2 + be2 * tand(theta_f2);
        const he1 = hae1 + hfe1;                                                                    // (197)
        const he2 = hae2 + hfe2;
        const hai1 = ham1 - bi1 * tand(theta_a1);                                                   // (198)
        const hai2 = ham2 - bi2 * tand(theta_a2);
        const hfi1 = hfm1 - bi1 * tand(theta_f1);                                                   // (199)
        const hfi2 = hfm2 - bi2 * tand(theta_f2);
        const hi1 = hai1 + hfi1;                                                                    // (200)
        const hi2 = hai2 + hfi2;

        // 7.8 Tooth Thickness (201)-(215)
        const backlashMode = input.backlashMode || 'jen';
        const backlashVal = Number(input.backlashVal ?? 0.15);
        let jTerm;
        let jen, jet2, jmn, jmt2;
        if (backlashMode === 'jen') {
            jen = backlashVal;
            jTerm = jen * (1 / (4 * mmn * cosd(alpha_n))) * ((Rm2 * cosd(beta_m2)) / (Re2 * cosd(beta_e2)));
            jmn = jen * ((Rm2 * cosd(beta_m2)) / (Re2 * cosd(beta_e2)));
            jmt2 = jmn / (cosd(alpha_n) * cosd(beta_m2));
            jet2 = jen / (cosd(alpha_n) * cosd(beta_e2));
        } else if (backlashMode === 'jet2') {
            jet2 = backlashVal;
            jTerm = jet2 * ((Rm2 * cosd(beta_m2)) / (4 * mmn * Re2));
            jen = jet2 * cosd(alpha_n) * cosd(beta_e2);
            jmn = jen * ((Rm2 * cosd(beta_m2)) / (Re2 * cosd(beta_e2)));
            jmt2 = jmn / (cosd(alpha_n) * cosd(beta_m2));
        } else if (backlashMode === 'jmn') {
            jmn = backlashVal;
            jTerm = jmn / (4 * mmn * cosd(alpha_n));
            jen = jmn * ((Re2 * cosd(beta_e2)) / (Rm2 * cosd(beta_m2)));
            jmt2 = jmn / (cosd(alpha_n) * cosd(beta_m2));
            jet2 = jen / (cosd(alpha_n) * cosd(beta_e2));
        } else {
            jmt2 = backlashVal;
            jTerm = jmt2 * (cosd(beta_m2) / (4 * mmn));
            jmn = jmt2 * cosd(alpha_n) * cosd(beta_m2);
            jen = jmn * ((Re2 * cosd(beta_e2)) / (Rm2 * cosd(beta_m2)));
            jet2 = jen / (cosd(alpha_n) * cosd(beta_e2));
        }

        const xsm1 = xsmn - jTerm;                                                                  // (202)-(205)
        const xsm2 = -xsmn - jTerm;                                                                 // (207)-(210)
        const smn1 = 0.5 * mmn * Math.PI + 2 * mmn * (xsm1 + xhm1 * tand(alpha_n));                 // (206)
        const smn2 = 0.5 * mmn * Math.PI + 2 * mmn * (xsm2 - xhm1 * tand(alpha_n));                 // (211)
        const smt1 = smn1 / cosd(beta_m1);                                                          // (212)
        const smt2 = smn2 / cosd(beta_m2);
        const dmn1 = dm1 / ((1 - Math.pow(sind(beta_m1) * cosd(alpha_n), 2)) * cosd(delta1));       // (213)
        const dmn2 = dm2 / ((1 - Math.pow(sind(beta_m2) * cosd(alpha_n), 2)) * cosd(delta2));
        const smnc1 = dmn1 * Math.sin(smn1 / dmn1);                                                 // (214)
        const smnc2 = dmn2 * Math.sin(smn2 / dmn2);
        const hamc1 = ham1 + 0.5 * dmn1 * cosd(delta1) * (1 - Math.cos(smn1 / dmn1));               // (215)
        const hamc2 = ham2 + 0.5 * dmn2 * cosd(delta2) * (1 - Math.cos(smn2 / dmn2));

        // 7.9 Remaining (Blank) Dimensions (216)-(226)
        const Re1 = Rm1 + be1;                                                                      // (216)
        const Ri1 = Rm1 - bi1;                                                                      // (217)
        const de1 = 2 * Re1 * sind(delta1);                                                         // (218)
        const di1 = 2 * Ri1 * sind(delta1);                                                         // (219)
        const dae1 = de1 + 2 * hae1 * cosd(delta1);                                                 // (220)
        const dae2 = de2 + 2 * hae2 * cosd(delta2);
        const dfe1 = de1 - 2 * hfe1 * cosd(delta1);                                                 // (221)
        const dfe2 = de2 - 2 * hfe2 * cosd(delta2);
        const dai1 = di1 + 2 * hai1 * cosd(delta1);                                                 // (222)
        const dai2 = di2 + 2 * hai2 * cosd(delta2);
        const dfi1 = di1 - 2 * hfi1 * cosd(delta1);                                                 // (223)
        const dfi2 = di2 - 2 * hfi2 * cosd(delta2);
        const txo1 = tzm1 + be1 * cosd(delta1) - hae1 * sind(delta1);                               // (224)
        const txo2 = tzm2 + be2 * cosd(delta2) - hae2 * sind(delta2);
        const txi1 = tzm1 - bi1 * cosd(delta1) - hai1 * sind(delta1);                               // (225)
        const txi2 = tzm2 - bi2 * cosd(delta2) - hai2 * sind(delta2);
        const ht1 = ((tzF1 + txo1) / cosd(delta_a1)) * sind(theta_a1 + theta_f1)
            - (tzR1 - tzF1) * sind(delta_f1);                                                       // (226)

        // Clause 8 — Undercut Check at inner, mean, and outer cone distances
        const undercut = computeUndercut({
            gearType, process, z1, z2, delta1, delta2, zeta_mp, ap, Rm1, Rm2, Ri1, Re1, Ri2, Re2,
            beta_m2, rc0, z0, rhoP0, rhob, alpha_n, alpha_nD, alpha_nC, mmn, khap, xhm1, theta_a2, theta_f2
        });

        // Useful derived metrics
        const met1 = de1 / z1;
        const mmt1 = dm1 / z1;
        const mmt2 = dm2 / z2;
        const bOverRe = b2 / Re2;
        const bOverMmn = b2 / mmn;

        // Cutter blade edge radii (default 0.25 * mmn if not explicitly specified)
        const rho_a01 = (Number.isFinite(Number(input.rho_a01)) && Number(input.rho_a01) > 0)
            ? Number(input.rho_a01)
            : Number((0.25 * mmn).toFixed(3));
        const rho_a02 = (Number.isFinite(Number(input.rho_a02)) && Number(input.rho_a02) > 0)
            ? Number(input.rho_a02)
            : Number((0.25 * mmn).toFixed(3));

        // Root Fillet & Tip-to-Root Interference Analysis (Stadtfeld / Gleason Dimension Sheet + Virtual Gear SAP)
        const rootFillet = computeRootFilletAnalysis({
            z1, z2, delta1, delta2, beta_m1, beta_m2, beta_i1, beta_i2, beta_e1, beta_e2,
            Ri1, Rm1, Re1, Ri2, Rm2, Re2, b1, b2, rc0, mmn,
            alpha_n, alpha_nD, alpha_nC, alpha_eD, alpha_eC,
            ham1, ham2, hfm1, hfm2, hai1, hai2, hfi1, hfi2, hae1, hae2, hfe1, hfe2,
            smn1, smn2, c, rho_a01, rho_a02
        });

        return {
            inputs: { method, process, gearType, Sigma, a, z1, z2, b2, rc0, z0, hand1, hand2, dataType, taperType, alpha_dD, alpha_dC, falim, backlashMode, backlashVal, rho_a01, rho_a02 },
            pitchCones: pc,
            u, delta1, delta2, Rm1, Rm2, beta_m1, beta_m2, cbe2,
            dm1, dm2, dSigma, zeta_m, zeta_mp, ap, mmn, mmt1, mmt2, met1, met2,
            alpha_lim, alpha_nD, alpha_nC, alpha_n, alpha_eD, alpha_eC,
            Re1, Ri1, Re2, Ri2, de1, di1, de2, di2, be1, bi1, be2, bi2, b1, b2, bp1, b1A,
            tzm1, tzm2, tz1, tz2, tzF1, tzF2, tzR1, tzR2,
            xhm1, xhm2, khap, khfp, xsmn, kd, kc, cham, kt,
            hmw, ham1, ham2, hfm1, hfm2, c, hm,
            theta_a1, theta_f1, theta_a2, theta_f2,
            delta_a1, delta_f1, delta_a2, delta_f2,
            zeta_R, zeta_o,
            beta_e1, beta_i1, beta_e2, beta_i2,
            hae1, hae2, hfe1, hfe2, he1, he2, hai1, hai2, hfi1, hfi2, hi1, hi2,
            jen, jet2, jmn, jmt2, xsm1, xsm2,
            smn1, smn2, smt1, smt2, dmn1, dmn2, smnc1, smnc2, hamc1, hamc2,
            dae1, dae2, dfe1, dfe2, dai1, dai2, dfi1, dfi2, txo1, txo2, txi1, txi2, ht1,
            bOverRe, bOverMmn,
            rho_a01, rho_a02,
            undercut,
            rootFillet
        };
    }

    /**
     * Root Fillet & Tip-to-Root Interference Analysis (Stadtfeld, Gear Technology 2026-07).
     * Evaluates slot widths (toe/mean/heel), WROW_max (fully rounded root / Gothic arc limit),
     * virtual-gear SAP vs. root fillet form diameter rFf (tip-to-fillet interference limit),
     * and top-root clearance criterion (c >= rho_a0).
     */
    function computeRootFilletAnalysis(p) {
        const a1 = p.alpha_nD;
        const a2 = p.alpha_nC;
        const wrowDenom = (cosd(a1) + cosd(a2)) - (1 - sind(a1)) * tand(a1) - (1 - sind(a2)) * tand(a2);
        const tanSum = tand(a1) + tand(a2);
        const alpha_e = Math.min(p.alpha_eD, p.alpha_eC);
        const sinAe = sind(alpha_e);
        const cosAe = cosd(alpha_e);

        // Virtual normal gear radii at mean point for SAP / form diameter check
        const beta_v = 0.5 * (p.beta_m1 + p.beta_m2);
        const beta_vb = asind(sind(beta_v) * cosAe);
        const cosBvb2 = Math.pow(cosd(beta_vb), 2);
        const rvn1 = (p.Rm1 * tand(p.delta1)) / Math.max(0.1, cosBvb2);
        const rvn2 = (p.Rm2 * tand(p.delta2)) / Math.max(0.1, cosBvb2);
        const avn = rvn1 + rvn2;

        function analyzeMember(isPinion) {
            const z = isPinion ? p.z1 : p.z2;
            const delta = isPinion ? p.delta1 : p.delta2;
            const Ri = isPinion ? p.Ri1 : p.Ri2;
            const Rm = isPinion ? p.Rm1 : p.Rm2;
            const Re = isPinion ? p.Re1 : p.Re2;
            const b = isPinion ? p.b1 : p.b2;
            const biDeg = isPinion ? p.beta_i1 : p.beta_i2;
            const bmDeg = isPinion ? p.beta_m1 : p.beta_m2;
            const beDeg = isPinion ? p.beta_e1 : p.beta_e2;
            const hfi = isPinion ? p.hfi1 : p.hfi2;
            const hfm = isPinion ? p.hfm1 : p.hfm2;
            const hfe = isPinion ? p.hfe1 : p.hfe2;
            const haiMate = isPinion ? p.hai2 : p.hai1;
            const hamMate = isPinion ? p.ham2 : p.ham1;
            const haeMate = isPinion ? p.hae2 : p.hae1;
            const smn = isPinion ? p.smn1 : p.smn2;
            const rho_a0 = isPinion ? p.rho_a01 : p.rho_a02;

            // Pitch-line space width ratio at mean point
            const pmn = Math.PI * p.mmn;
            const emn = Math.max(0.05, pmn - smn);
            const spaceFrac = emn / pmn;

            // Slot bottom widths at Toe, Mean, Heel
            const m_i = (2 * Ri * sind(delta) * cosd(biDeg)) / z;
            const m_m = (2 * Rm * sind(delta) * cosd(bmDeg)) / z;
            const m_e = (2 * Re * sind(delta) * cosd(beDeg)) / z;

            // Hourglass effect note when b > 0.26 * rc0 (Stadtfeld p. 49)
            const isHourglass = b > 0.26 * p.rc0;
            const slotToe = Math.max(0.05, Math.PI * m_i * spaceFrac - hfi * tanSum);
            const slotMean = Math.max(0.05, Math.PI * m_m * spaceFrac - hfm * tanSum);
            const slotHeel = Math.max(0.05, Math.PI * m_e * spaceFrac - hfe * tanSum);

            const minSlot = Math.min(slotToe, slotMean, slotHeel);
            const minSlotLocation = minSlot === slotMean ? 'Midface' : (minSlot === slotToe ? 'Toe' : 'Heel');
            // Finishing cutter blade point width (10 µm below narrowest slot width, Stadtfeld p. 46)
            const bladePointWP = Math.max(0.05, minSlot - 0.010);

            // 1. Maximal Cutter Blade Radius (fully rounded root / Gothic arc limit, Stadtfeld Eq. p. 46)
            const maxRadiusCutter = bladePointWP / Math.max(0.1, wrowDenom);

            // 2. Top-root clearance at toe, mean, heel
            const cToe = hfi - haiMate;
            const cMean = hfm - hamMate;
            const cHeel = hfe - haeMate;
            const minClearance = Math.min(cToe, cMean, cHeel);

            // 3. Virtual normal gear Start of Active Profile (SAP) vs. Root Fillet Form Radius (rFf)
            const rvn = isPinion ? rvn1 : rvn2;
            const rvnMate = isPinion ? rvn2 : rvn1;
            const rvbn = rvn * cosAe;
            const rvbnMate = rvnMate * cosAe;
            const rvanMate = rvnMate + hamMate;

            // Active profile start (SAP) tangent length along line of action
            const tanLenTipMate = Math.sqrt(Math.max(0, rvanMate * rvanMate - rvbnMate * rvbnMate));
            const tanLenSAP = avn * sinAe - tanLenTipMate;
            const rSAP = Math.sqrt(rvbn * rvbn + Math.pow(Math.max(0, tanLenSAP), 2));
            const hActiveBelowPitch = rvn - rSAP;

            // Fillet transition radius rFf for a given blade edge radius rho:
            // rack-form tangency depth below pitch line is y_t = hfm - rho * (1 - sin(alpha_e))
            function calcFilletFormRadius(rho) {
                const yt = hfm - rho * (1 - sinAe);
                const tanLenFf = rvn * sinAe - yt / Math.max(0.1, sinAe);
                const rFf = Math.sqrt(rvbn * rvbn + Math.pow(Math.max(0, tanLenFf), 2));
                return { yt, tanLenFf, rFf };
            }

            const curFf = calcFilletFormRadius(rho_a0);
            const filletHeightFromRoot = rho_a0 * (1 - sinAe);
            const radialMargin = rSAP - curFf.rFf; // > 0 means fillet ends safely below SAP

            // Solve for exact interference limit radius where tanLenFf == tanLenSAP
            // rvn*sinAe - (hfm - rho*(1 - sinAe))/sinAe = tanLenSAP
            // => rho_int_max = (hfm - (rvn*sinAe - tanLenSAP)*sinAe) / (1 - sinAe)
            const ytAtSAP = (rvn * sinAe - Math.max(0, tanLenSAP)) * sinAe;
            const maxRadiusInterferenceRaw = (hfm - ytAtSAP) / Math.max(0.05, 1 - sinAe);
            const maxRadiusInterference = Math.max(0, maxRadiusInterferenceRaw);

            // Practical recommended limit: min of Cutter Blade limit, Interference limit, and Top-Root Clearance
            const maxRadiusRecommended = Math.max(0, Math.min(maxRadiusCutter, maxRadiusInterference, minClearance));

            const cutterLimitOk = rho_a0 <= maxRadiusCutter + 1e-4;
            const interferenceOk = rho_a0 <= maxRadiusInterference + 1e-4 && radialMargin >= -1e-4;
            const clearanceOk = rho_a0 <= minClearance + 1e-4;
            const allOk = cutterLimitOk && interferenceOk && clearanceOk;

            return {
                rho_a0,
                slotToe, slotMean, slotHeel, minSlot, minSlotLocation, isHourglass,
                bladePointWP,
                maxRadiusCutter,
                maxRadiusInterference,
                minClearance, cToe, cMean, cHeel,
                maxRadiusRecommended,
                rvn, rSAP, rFf: curFf.rFf, hActiveBelowPitch, filletHeightFromRoot, radialMargin,
                cutterLimitOk, interferenceOk, clearanceOk, allOk
            };
        }

        const pinion = analyzeMember(true);
        const wheel = analyzeMember(false);
        return {
            pinion,
            wheel,
            allOk: pinion.allOk && wheel.allOk
        };
    }

    /**
     * Clause 8 — Pinion & Wheel Undercut Check at Inner, Mean, Outer checkpoints
     */
    function computeUndercut(p) {
        function betaX2At(Rx2) {
            if (p.gearType === 'straight' && Math.abs(p.beta_m2) < 1e-6 && Math.abs(p.ap) < 1e-9) return 0;
            if (p.process === 'face_hobbing' && p.z0 > 0) {
                const phi_x2 = acosd((Rx2 * Rx2 + p.rhoP0 * p.rhoP0 - p.rc0 * p.rc0) / (2 * Rx2 * p.rhoP0));
                return atand((Rx2 - p.rhob * cosd(phi_x2)) / (p.rhob * sind(phi_x2)));
            }
            return asind((2 * p.Rm2 * p.rc0 * sind(p.beta_m2) - p.Rm2 * p.Rm2 + Rx2 * Rx2) / (2 * Rx2 * p.rc0));
        }

        function checkPinion(label, Rx1) {
            const Rx2 = Math.sqrt(p.Rm2 * p.Rm2 + Math.pow(p.Rm1 - Rx1, 2) - 2 * p.Rm2 * (p.Rm1 - Rx1) * cosd(p.zeta_mp)); // (228)
            const beta_x2 = betaX2At(Rx2);
            const zeta_xp2 = Math.abs(p.ap) < 1e-9 ? 0 : asind(p.ap / Rx2);                         // (232)
            const beta_x1 = beta_x2 + zeta_xp2;                                                     // (233)
            const dx1 = 2 * Rx1 * sind(p.delta1);                                                   // (234)
            const dx2 = 2 * Rx2 * sind(p.delta2);                                                   // (235)
            const mxn = (dx2 / p.z2) * cosd(beta_x2);                                               // (236)
            const dEx1 = dx2 * ((p.z1 * cosd(beta_x2)) / (p.z2 * cosd(beta_x1)));                   // (237)
            const REx1 = dEx1 / (2 * sind(p.delta1));                                               // (238)
            const znx1 = p.z1 / ((1 - Math.pow(sind(beta_x1) * cosd(p.alpha_n), 2)) * cosd(beta_x1) * cosd(p.delta1)); // (239)
            const alpha_limx = -atand(
                ((tand(p.delta1) * tand(p.delta2)) / cosd(p.zeta_mp)) *
                ((REx1 * sind(beta_x1) - Rx2 * sind(beta_x2)) / (REx1 * tand(p.delta1) + Rx2 * tand(p.delta2)))
            );                                                                                      // (240)
            const alpha_eDx = p.alpha_nD - alpha_limx;                                              // (241)
            const alpha_eCx = p.alpha_nC + alpha_limx;                                              // (242)
            const alpha_eminx = Math.min(alpha_eCx, alpha_eDx);                                     // (243)-(244)
            const khapx = p.khap + ((Rx2 - p.Rm2) * tand(p.theta_a2)) / p.mmn;                      // (245)
            const xhx1 = 1.1 * khapx - (znx1 * mxn * Math.pow(sind(alpha_eminx), 2)) / (2 * p.mmn); // (246)
            const xhm_min_x1 = xhx1 + ((dEx1 - dx1) * cosd(p.delta1)) / (2 * p.mmn);                // (247)
            return { label, Rx1, Rx2, xhm_min_x1, ok: p.xhm1 > xhm_min_x1 };
        }

        function checkWheel(label, Rx2) {
            const beta_x2 = betaX2At(Rx2);
            const dx2 = 2 * Rx2 * sind(p.delta2);                                                   // (252)
            const mxn = (dx2 / p.z2) * cosd(beta_x2);                                               // (253)
            const znx2 = p.z2 / ((1 - Math.pow(sind(beta_x2) * cosd(p.alpha_n), 2)) * cosd(beta_x2) * cosd(p.delta2)); // (254)
            const alpha_eminx = Math.min(p.alpha_nC, p.alpha_nD);                                   // (255)-(256)
            const khapx = p.khap + ((Rx2 - p.Rm2) * tand(p.theta_f2)) / p.mmn;                      // (257)
            const xhm_max_x1 = -(1.1 * khapx - (znx2 * mxn * Math.pow(sind(alpha_eminx), 2)) / (2 * p.mmn)); // (258)
            return { label, Rx2, xhm_max_x1, ok: p.xhm1 < xhm_max_x1 };
        }

        const pinion = [
            checkPinion('Inner (Toe)', p.Ri1),
            checkPinion('Mean', p.Rm1),
            checkPinion('Outer (Heel)', p.Re1)
        ];
        const wheel = [
            checkWheel('Inner (Toe)', p.Ri2),
            checkWheel('Mean', p.Rm2),
            checkWheel('Outer (Heel)', p.Re2)
        ];
        return {
            pinion,
            wheel,
            pinionOk: pinion.every(c => c.ok),
            wheelOk: wheel.every(c => c.ok)
        };
    }

    /**
     * Annex D — 3D Mesh Force Analysis (Drive & Coast flanks)
     */
    function calculateMeshForces(geom, { T1 = 0, T2 = null, loadedFlank = 'drive' } = {}) {
        const torque2 = Number.isFinite(T2) && T2 !== null ? T2 : T1 * geom.u;
        const torque1 = Number.isFinite(T1) && T1 !== 0 ? T1 : torque2 / geom.u;
        const Fmt2 = (2000 * torque2) / geom.dm2;                                                   // (D.1)
        const Fmt1 = (2000 * torque1) / geom.dm1;                                                   // (D.2)

        const isDrive = loadedFlank === 'drive';
        const alpha = isDrive ? geom.alpha_nD : geom.alpha_nC;
        const sgn1 = isDrive ? 1 : -1;
        const sgn2 = isDrive ? -1 : 1;

        const Fax1 = (tand(alpha) * sind(geom.delta1) / cosd(geom.beta_m1) + sgn1 * tand(geom.beta_m1) * cosd(geom.delta1)) * Fmt1;
        const Fax2 = (tand(alpha) * sind(geom.delta2) / cosd(geom.beta_m2) + sgn2 * tand(geom.beta_m2) * cosd(geom.delta2)) * Fmt2;
        const Frad1 = (tand(alpha) * cosd(geom.delta1) / cosd(geom.beta_m1) - sgn1 * tand(geom.beta_m1) * sind(geom.delta1)) * Fmt1;
        const Frad2 = (tand(alpha) * cosd(geom.delta2) / cosd(geom.beta_m2) - sgn2 * tand(geom.beta_m2) * sind(geom.delta2)) * Fmt2;

        return {
            loadedFlank,
            T1: torque1, T2: torque2,
            Fmt1, Fmt2,
            Fax1, Fax2,
            Frad1, Frad2,
            Fres1: Math.sqrt(Fmt1 * Fmt1 + Fax1 * Fax1 + Frad1 * Frad1),
            Fres2: Math.sqrt(Fmt2 * Fmt2 + Fax2 * Fax2 + Frad2 * Frad2)
        };
    }

    /**
     * Annex D Table D.1 — Determine loaded flank from driver hand & rotation
     */
    function determineLoadedFlank(driverHand, driverRotation) {
        // RH + CW -> coast; RH + CCW -> drive; LH + CW -> drive; LH + CCW -> coast
        if (driverHand === 'RH') return driverRotation === 'CW' ? 'coast' : 'drive';
        return driverRotation === 'CW' ? 'drive' : 'coast';
    }

    /**
     * Annex B — Preliminary Sizing Helper (estimates de1, de2, b2, z1, z2 from T1 and u)
     */
    /**
     * Iterative Preliminary Sizing Solver (ISO 23509:2016 Annex B + Clause 6/7/8 + Annex E + ISO 10300-1/2/3:2014).
     * Iteratively sizes de2, b2, z1, z2, xhm1, cutter (rc0, z0), taper, and root fillets (rho_a01, rho_a02)
     * while avoiding undercut, pitch-cone non-convergence, toe-depth collapse, cutter/fillet interference,
     * and ISO 10300-1/2/3 safety-factor violations.
     */
    function preliminarySizing({ T1 = 200, n1 = 1500, u = 3.0, gearType = 'spiral', materialClass = 'Eh', method = null, a = 0, lifeHours = 10000, fullFilletRoot = false } = {}) {
        // Material factor KM from ISO 23509:2016 Annex B Table B.1
        const KMTable = { Eh: 1.0, IF: 1.15, NT: 1.15, V: 1.5, GG: 2.0, GGG: 1.7 };
        const KM = KMTable[materialClass] || 1.0;
        const typeFactor = gearType === 'straight' ? 1.12 : 1.0;
        const uSafe = Math.max(1.0, Number(u) || 3.0);
        const effMethod = gearType === 'hypoid' ? ([1, 2, 3].includes(Number(method)) ? Number(method) : 1) : 0;
        const process = effMethod >= 2 ? 'face_hobbing' : 'face_milling';
        const gcd = (x, y) => y === 0 ? x : gcd(y, x % y);

        const makeHuntingZ2 = (z1Val) => {
            let z2Val = Math.max(z1Val, Math.round(z1Val * uSafe));
            if (uSafe > 1.05 && gcd(z1Val, z2Val) > 1) {
                if (gcd(z1Val, z2Val + 1) === 1) z2Val += 1;
                else if (z2Val - 1 >= z1Val && gcd(z1Val, z2Val - 1) === 1) z2Val -= 1;
            }
            return z2Val;
        };

        // Initial empirical estimate from ISO 23509:2016 Annex B Figure B.2
        const de1Init = Math.max(25, 11.2 * Math.cbrt(Math.max(T1, 1) * (1 + 1 / uSafe)) * KM * typeFactor);
        let de2 = Math.round(de1Init * uSafe * 10) / 10;

        // Initial tooth count guidelines by gear type and ratio
        let z1;
        if (gearType === 'straight' || gearType === 'zerol') {
            z1 = uSafe <= 1.2 ? 20 : (uSafe <= 2.5 ? 17 : (uSafe <= 4.0 ? 15 : 14));
        } else if (gearType === 'hypoid') {
            z1 = uSafe <= 2.5 ? 13 : (uSafe <= 4.0 ? 11 : 9);
        } else {
            z1 = uSafe <= 1.2 ? 18 : (uSafe <= 2.5 ? 15 : (uSafe <= 4.0 ? 13 : 11));
        }
        let z2 = makeHuntingZ2(z1);

        const userA = effMethod > 0 && Number(a) > 0 ? Number(a) : 0;
        let hypoidAFrac = 0.12;
        let beta_m1 = gearType === 'straight' || gearType === 'zerol' ? 0 : (effMethod === 1 ? 48 : 35);
        let beta_m2 = gearType === 'straight' || gearType === 'zerol' ? 0 : (effMethod === 2 ? 28 : (effMethod === 3 ? 32 : 35));
        let taperType = effMethod >= 2 ? 'uniform' : 'standard';
        let xhm1 = uSafe <= 1.05 ? 0 : Math.min(0.45, Math.max(0.15, 0.46 * (1 - 1 / (uSafe * uSafe))));
        let khfp = fullFilletRoot ? 1.38 : 1.25;
        let alpha_d = 20.0;
        let cutterBias = 1.0;

        const cutterPool = process === 'face_hobbing'
            ? [...CUTTER_PRESETS.faceHobbingTwoBlade, ...CUTTER_PRESETS.faceHobbingThreeBlade, ...CUTTER_PRESETS.faceHobbingTwoPart]
            : [...CUTTER_PRESETS.faceMillingInch, ...CUTTER_PRESETS.faceMillingMetric];

        const pickCutter = (Rm2, b2, z1Val, z2Val, mmnEst) => {
            const targetRc0 = (process === 'face_hobbing' ? 0.85 : 1.0) * Rm2 * cutterBias;
            let best = cutterPool[0];
            let bestScore = Infinity;
            for (const c of cutterPool) {
                let score = Math.abs(c.rc0 - targetRc0) / Math.max(10, targetRc0);
                if (c.rc0 < 1.15 * b2) score += 10;
                if (process === 'face_hobbing') {
                    const sinNu = (c.z0 * mmnEst) / Math.max(1, 2 * c.rc0);
                    if (sinNu > 0.48) score += 20;
                    if (gcd(c.z0, z1Val) > 1 || gcd(c.z0, z2Val) > 1) score += 0.15;
                }
                if (score < bestScore) { bestScore = score; best = c; }
            }
            return best;
        };

        // Optional ISO 10300-1/2/3:2014 rating check when modules are loaded
        const canRate = Boolean(root.ISO10300_1 && root.ISO10300_2 && root.ISO10300_3 && root.MaterialsDB);
        const matIdMap = { Eh: 'Eh', IF: 'IF', NT: 'NT', V: 'V_alloy', GGG: 'GGG', GG: 'GG' };
        const matId = matIdMap[materialClass] || 'Eh';
        const targetSH = 1.15;
        const targetSF = (gearType === 'straight' || gearType === 'zerol') ? 1.60 : 1.40;
        const matProps = canRate ? root.MaterialsDB.getMaterialProps(matId, 'MQ') : null;

        let bestState = null;
        let iterations = 0;

        for (let iter = 1; iter <= 20; iter++) {
            iterations = iter;
            const de1 = de2 / uSafe;
            const Re = 0.5 * Math.sqrt(de1 * de1 + de2 * de2);
            // Keep b2 inside both ISO 23509:2016 Annex B (<= 0.28*Re) and ISO 10300-1:2014 (b2/mmn <= 12)
            const mmnApprox = (de2 / z2) * 0.85 * cosd(beta_m2);
            const b2MaxByMmn = 11.8 * Math.max(0.5, mmnApprox);
            const b2 = Math.round(Math.min(0.28 * Re, b2MaxByMmn, Math.max(0.20 * Re, 10 * (de2 / 40))) * 10) / 10;
            const Rm2 = Math.max(10, Re - 0.5 * b2);
            const dm2 = Math.round(de2 * (Rm2 / Math.max(1, Re)) * 10) / 10;
            const hypoidA = effMethod === 0
                ? 0
                : (userA > 0 ? Math.min(userA, 0.22 * de2) : Math.round(Math.min(0.16 * de2, Math.max(5, hypoidAFrac * de2)) * 2) / 2);

            const cutter = pickCutter(Rm2, b2, z1, z2, Math.max(0.5, mmnApprox));
            const jenDefault = getRecommendedMinBacklashC3(de2 / z2, 6);

            const geom = calculateGeometry({
                method: effMethod, process, gearType,
                Sigma: 90, a: hypoidA, z1, z2, de2, dm2, b2,
                beta_m1, beta_m2, rc0: cutter.rc0, z0: cutter.z0, hand1: 'LH',
                alpha_dD: alpha_d, alpha_dC: alpha_d, falim: effMethod >= 1 ? 1 : 0,
                dataType: 'I', xhm1, khap: 1.0, khfp, xsmn: 0.03,
                taperType, backlashMode: 'jen', backlashVal: jenDefault
            });

            // 1. Pitch cone convergence check (Hypoid M1-M3)
            if (!geom.pitchCones.converged) {
                if (effMethod > 0 && userA === 0 && hypoidAFrac > 0.06) {
                    hypoidAFrac *= 0.85;
                } else {
                    cutterBias = Math.min(1.45, cutterBias * 1.12);
                }
                continue;
            }

            // 2. Undercut mitigation (ISO 23509:2016 Clause 8):
            //    Priority: (a) adjust xhm1 inside safe window, (b) increment z1, (c) step up pressure angle alpha_d (20 -> 22.5 -> 25)
            const minX = geom.undercut.minXhm1;
            const maxX = geom.undercut.maxXhm1;
            if (minX + 0.06 > maxX) {
                if (z1 < 24) {
                    z1 += 1;
                    z2 = makeHuntingZ2(z1);
                    continue;
                }
                if (alpha_d < 25.0) {
                    alpha_d = alpha_d < 22.5 ? 22.5 : 25.0;
                    continue;
                }
                if (fullFilletRoot && khfp > 1.25) {
                    khfp = Number(Math.max(1.25, khfp - 0.04).toFixed(3));
                    continue;
                }
            }
            if (!geom.undercut.pinionOk || !geom.undercut.wheelOk) {
                const nomX = uSafe <= 1.05 ? 0 : Math.min(0.45, 0.46 * (1 - 1 / (uSafe * uSafe)));
                const targetX = Number(clamp(nomX, minX + 0.03, maxX - 0.03).toFixed(3));
                if (Math.abs(targetX - xhm1) > 1e-4) {
                    xhm1 = targetX;
                    continue;
                } else if (z1 < 26) {
                    z1 += 1;
                    z2 = makeHuntingZ2(z1);
                    continue;
                } else if (alpha_d < 25.0) {
                    alpha_d = alpha_d < 22.5 ? 22.5 : 25.0;
                    continue;
                }
            }

            // 3. Cutter curvature / spiral angle sweep check (spiral & hypoid)
            if (gearType === 'spiral' || gearType === 'hypoid') {
                const badSpiral = geom.beta_i1 < 1.5 || geom.beta_i2 < 1.5 || geom.beta_e1 > 56 || geom.beta_e2 > 56;
                if (badSpiral && cutterBias < 1.40) {
                    cutterBias *= 1.15;
                    continue;
                }
            }

            // 4. Depthwise taper / toe depth collapse check (ISO 23509:2016 Cl. 7.7)
            if ((geom.hi1 < 0.45 * geom.he1 || geom.hi2 < 0.45 * geom.he2) && taperType !== 'uniform') {
                taperType = taperType === 'standard' ? 'constant_slot' : 'uniform';
                continue;
            }

            // 5. Maximize root fillet radius safely (compromise between bending strength, tip-to-root interference,
            //    WROW_max full-root limit, clearance c_min, and contact ratio)
            const rf1 = geom.rootFillet.pinion;
            const rf2 = geom.rootFillet.wheel;
            if (fullFilletRoot) {
                // If WROW_max or interference is tighter than clearance c_min, tune khfp so the slot isn't unnecessarily narrow
                const geomLimit1 = Math.min(rf1.maxRadiusCutter, rf1.maxRadiusInterference);
                const geomLimit2 = Math.min(rf2.maxRadiusCutter, rf2.maxRadiusInterference);
                const limitingClearance = Math.min(rf1.minClearance, rf2.minClearance);
                const limitingNonClear = Math.min(geomLimit1, geomLimit2);
                if (limitingNonClear < limitingClearance * 0.88 && khfp > 1.26) {
                    const idealKhfp = clamp(1.0 + (limitingNonClear * 1.05) / Math.max(0.5, geom.mmn), 1.25, 1.38);
                    if (Math.abs(idealKhfp - khfp) > 0.02) {
                        khfp = Number(idealKhfp.toFixed(3));
                        continue;
                    }
                }
            }
            const filletFactorUtil = fullFilletRoot ? 0.94 : 0.92;
            const rho_a01 = Math.max(0.05, Number(Math.min(0.42 * geom.mmn, rf1.maxRadiusRecommended * filletFactorUtil).toFixed(3)));
            const rho_a02 = Math.max(0.05, Number(Math.min(0.42 * geom.mmn, rf2.maxRadiusRecommended * filletFactorUtil).toFixed(3)));

            let minSH = null, minSF = null, eva = null;
            if (canRate && matProps) {
                const geomRated = calculateGeometry({
                    method: effMethod, process, gearType,
                    Sigma: 90, a: hypoidA, z1, z2, de2, dm2, b2,
                    beta_m1, beta_m2, rc0: cutter.rc0, z0: cutter.z0, hand1: 'LH',
                    alpha_dD: alpha_d, alpha_dC: alpha_d, falim: effMethod >= 1 ? 1 : 0,
                    dataType: 'I', xhm1, khap: 1.0, khfp, xsmn: 0.03,
                    taperType, backlashMode: 'jen', backlashVal: jenDefault,
                    rho_a01, rho_a02
                });
                const virtB1 = root.ISO10300_1.computeVirtualGearB1(geomRated, { flank: 'drive' });
                eva = virtB1.eps_valpha;
                if (eva < 1.08 && z1 < 28) {
                    z1 += 1;
                    z2 = makeHuntingZ2(z1);
                    continue;
                }
                const ZLS = root.ISO10300_2.calcZLS(virtB1, 'industrial');
                const gen = root.ISO10300_1.calculateGeneralFactors(geomRated, virtB1, {
                    T1, n1, KA: 1.0, isoGrade1: 6, isoGrade2: 6,
                    mountingType: 'one', contactPatternCheck: 'light_test_each',
                    ZLS, mat1: matProps, mat2: matProps
                });
                const NL1 = Math.max(1e4, 60 * n1 * lifeHours);
                const NL2 = NL1 / geomRated.u;
                const pit = root.ISO10300_2.calculatePittingB1(geomRated, virtB1, gen, {
                    mat1: matProps, mat2: matProps, ZE: gen.ZE, ZLS, NL1, NL2, nu40: 150, Rz1: 3.2, Rz2: 3.2
                });
                const bnd = root.ISO10300_3.calculateBendingB1(geomRated, virtB1, gen, {
                    mat1: matProps, mat2: matProps, NL1, NL2, Rz1: 3.2, Rz2: 3.2
                });
                minSH = Math.min(pit.SH1, pit.SH2);
                minSF = Math.min(bnd.SF1, bnd.SF2);

                bestState = {
                    de1, de2, dm2, Re, Rm2, b2, z1, z2,
                    method: effMethod, process, a: hypoidA,
                    beta_m1, beta_m2, rc0: cutter.rc0, z0: cutter.z0,
                    taperType, xhm1: Number(xhm1.toFixed(3)), khfp, alpha_d,
                    rho_a01, rho_a02, jen: jenDefault, matId,
                    KM, iterations, minSH, minSF, fullFilletRoot, converged: true
                };

                const underSized = minSH < targetSH || minSF < targetSF;
                const overSized = iter <= 8 && minSH > targetSH * 1.45 && minSF > targetSF * 1.45 && de2 > 45;
                if (underSized || overSized) {
                    const sH = Math.pow(targetSH / Math.max(0.15, minSH), 2 / 3);
                    const sF = Math.pow(targetSF / Math.max(0.15, minSF), 1 / 3);
                    const rawScale = Math.max(sH, sF);
                    const scale = clamp(rawScale, 0.80, 1.32);
                    const nextDe2 = clamp(Math.round(de2 * scale * 10) / 10, 35, 2500);
                    if (Math.abs(nextDe2 - de2) < 0.5) break;
                    de2 = nextDe2;
                    continue;
                }
                break;
            } else {
                bestState = {
                    de1, de2, dm2, Re, Rm2, b2, z1, z2,
                    method: effMethod, process, a: hypoidA,
                    beta_m1, beta_m2, rc0: cutter.rc0, z0: cutter.z0,
                    taperType, xhm1: Number(xhm1.toFixed(3)), khfp, alpha_d,
                    rho_a01, rho_a02, jen: jenDefault, matId,
                    KM, iterations, minSH, minSF, fullFilletRoot, converged: true
                };
                break;
            }
        }

        return bestState || {
            de1: de2 / uSafe, de2, dm2: de2 * 0.85, Re: de2 * 0.6, Rm2: de2 * 0.5, b2: de2 * 0.16,
            z1, z2, method: effMethod, process, a: effMethod > 0 ? de2 * 0.12 : 0,
            beta_m1, beta_m2, rc0: cutterPool[0].rc0, z0: cutterPool[0].z0,
            taperType, xhm1: Number(xhm1.toFixed(3)), khfp, alpha_d, rho_a01: null, rho_a02: null,
            jen: 0.12, matId, KM, iterations, minSH: null, minSF: null, fullFilletRoot, converged: false
        };
    }

    /* =========================================================================
     * Annex F — Official Worked Example Presets (F.2, F.3, F.4, F.5) + Straight
     * ========================================================================= */
    const PRESETS = {
        straightBevel: {
            name: 'Straight Bevel (90°, z=16/40)',
            gearType: 'straight', method: 0, process: 'face_milling',
            Sigma: 90, a: 0, z1: 16, z2: 40, de2: 160, dm2: 0, b2: 24,
            beta_m1: 0, beta_m2: 0, rc0: 100, z0: 0, hand1: 'LH',
            alpha_dD: 20, alpha_dC: 20, falim: 0,
            dataType: 'I', xhm1: 0.35, khap: 1.0, khfp: 1.25, xsmn: 0.03,
            taperType: 'standard', backlashMode: 'jen', backlashVal: 0.13
        },
        isoF2: {
            name: 'ISO 23509:2016 F.2 — Spiral Bevel (Method 0, FM)',
            gearType: 'spiral', method: 0, process: 'face_milling',
            Sigma: 90, a: 0, z1: 14, z2: 39, de2: 176.893, dm2: 0, b2: 25.4,
            beta_m1: 35, beta_m2: 35, rc0: 114.3, z0: 0, hand1: 'LH',
            alpha_dD: 20, alpha_dC: 20, falim: 0,
            dataType: 'II', cham: 0.24737, kd: 2.0, kc: 0.125, kt: 0.0915,
            taperType: 'custom', theta_a2: 2.1342, theta_f2: 6.4934,
            backlashMode: 'jen', backlashVal: 0.127
        },
        isoF3: {
            name: 'ISO 23509:2016 F.3 — Hypoid Gleason (Method 1, FM)',
            gearType: 'hypoid', method: 1, process: 'face_milling',
            Sigma: 90, a: 15, z1: 13, z2: 42, de2: 170, dm2: 0, b2: 30,
            beta_m1: 50, beta_m2: 38.6, rc0: 63.5, z0: 0, hand1: 'LH',
            alpha_dD: 20, alpha_dC: 20, falim: 1,
            dataType: 'II', cham: 0.35, kd: 2.0, kc: 0.125, kt: 0.1,
            taperType: 'custom', theta_a2: 1.0, theta_f2: 4.0,
            backlashMode: 'jet2', backlashVal: 0.2
        },
        isoF4: {
            name: 'ISO 23509:2016 F.4 — Hypoid Oerlikon (Method 2, FH)',
            gearType: 'hypoid', method: 2, process: 'face_hobbing',
            Sigma: 90, a: 31.75, z1: 9, z2: 34, de2: 169.91, dm2: 146.7, b2: 26.0,
            beta_m1: 45, beta_m2: 21.009, rc0: 76.0, z0: 13, hand1: 'LH',
            alpha_dD: 20, alpha_dC: 20, falim: 1,
            dataType: 'II', cham: 0.275, kd: 2.0, kc: 0.125, kt: 0.1,
            taperType: 'uniform', theta_a2: 0, theta_f2: 0,
            backlashMode: 'jet2', backlashVal: 0.2
        },
        isoF5: {
            name: 'ISO 23509:2016 F.5 — Hypoid Klingelnberg (Method 3, FH)',
            gearType: 'hypoid', method: 3, process: 'face_hobbing',
            Sigma: 90, a: 40, z1: 12, z2: 49, de2: 400, dm2: 0, b2: 60,
            beta_m1: 42.9, beta_m2: 30, rc0: 135, z0: 5, hand1: 'LH',
            alpha_dD: 19, alpha_dC: 21, falim: 0,
            dataType: 'I', xhm1: 0.2, khap: 1.0, khfp: 1.25, xsmn: 0.031,
            taperType: 'uniform', theta_a2: 0, theta_f2: 0,
            backlashMode: 'jet2', backlashVal: 0
        }
    };

    const ISO23509 = {
        PRESETS,
        CUTTER_PRESETS,
        BACKLASH_TABLE_C3,
        getRecommendedMinBacklashC3,
        getDefaultProportionsAnnexC,
        convertTypeIItoI,
        convertTypeItoII,
        solvePitchConesMethod0,
        solvePitchConesMethod1,
        solvePitchConesMethod2,
        solvePitchConesMethod3,
        calculateGeometry,
        calculateMeshForces,
        determineLoadedFlank,
        preliminarySizing
    };

    if (typeof module !== 'undefined' && module.exports) {
        module.exports = ISO23509;
    }
    root.ISO23509 = ISO23509;
})(typeof window !== 'undefined' ? window : globalThis);
