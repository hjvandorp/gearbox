/**
 * ISO-10300-1.js — Load Capacity of Bevel Gears, Part 1: Introduction & General Influence Factors
 * per ISO 10300-1:2014.
 *
 * Implements:
 *   - Annex A (normative): Method B1 Virtual Cylindrical Gear (inscribed parallelogram)
 *   - Annex B (normative): Method B2 Virtual Cylindrical Gear (inscribed ellipse, base 1/met2)
 *   - Clause 6: Nominal forces (Fmt, Fvmt), torque, power, pitch line velocity, KA (Table C.1)
 *   - Clause 7: Dynamic factor Kv (Method B resonance & Method C empirical, with hypoid arel damping)
 *   - Clause 8: Face load factors KHbeta-C (Table 4) & KFbeta-C (with lengthwise curvature KF0)
 *   - Clause 9: Transverse load factors KHalpha & KFalpha (Method B & C, running-in y_alpha, hypoid arel)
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
     * Annex C Table C.1 — Application Factor KA
     * ========================================================================= */
    const KA_TABLE = {
        uniform: { uniform: 1.00, light: 1.25, medium: 1.50, heavy: 1.75 },
        light:   { uniform: 1.10, light: 1.35, medium: 1.60, heavy: 1.85 },
        medium:  { uniform: 1.25, light: 1.50, medium: 1.75, heavy: 2.00 },
        heavy:   { uniform: 1.50, light: 1.75, medium: 2.00, heavy: 2.25 }
    };

    function getApplicationFactorKA(driving = 'uniform', driven = 'uniform', isSpeedIncreasing = false, u = 1) {
        const row = KA_TABLE[driving] || KA_TABLE.uniform;
        let KA = row[driven] ?? 1.0;
        if (isSpeedIncreasing) KA += 0.01 * u * u;
        return KA;
    }

    /* =========================================================================
     * Table 4 — Mounting Factor KHbeta-be
     * ========================================================================= */
    const KHBETA_BE_TABLE = {
        full_load_each:  { none: 1.00, one: 1.00, both: 1.00 },
        light_test_each: { none: 1.05, one: 1.10, both: 1.25 },
        sample_full:     { none: 1.20, one: 1.32, both: 1.50 }
    };

    /* =========================================================================
     * Annex A — Method B1 Virtual Cylindrical Gear (Eqs. A.1–A.43)
     * ========================================================================= */
    function computeVirtualGearB1(geom, { flank = 'drive', b2effRatio = 0.85 } = {}) {
        const isDrive = flank === 'drive';
        const alpha_e = isDrive ? geom.alpha_eD : geom.alpha_eC;
        const alpha_n_flank = isDrive ? geom.alpha_nD : geom.alpha_nC;

        const dv1 = geom.dm1 / cosd(geom.delta1);                                                   // (A.1)
        const dv2 = geom.dm2 / cosd(geom.delta2);
        const av = 0.5 * (dv1 + dv2);                                                               // (A.5)
        const dva1 = dv1 + 2 * geom.ham1;                                                           // (A.6)
        const dva2 = dv2 + 2 * geom.ham2;
        const dvf1 = dv1 - 2 * geom.hfm1;                                                           // (A.7)
        const dvf2 = dv2 - 2 * geom.hfm2;
        const beta_v = 0.5 * (geom.beta_m1 + geom.beta_m2);                                         // (A.8)
        const alpha_vet = atand(tand(alpha_e) / cosd(beta_v));                                      // (A.10)
        const dvb1 = dv1 * cosd(alpha_vet);                                                         // (A.9)
        const dvb2 = dv2 * cosd(alpha_vet);
        const mvt = geom.mmn / cosd(beta_v);                                                        // (A.11)
        const zv1 = dv1 / mvt;                                                                      // (A.12)
        const zv2 = dv2 / mvt;
        const uv = zv2 / zv1;                                                                       // (A.13)
        const beta_vb = asind(sind(beta_v) * cosd(alpha_e));                                        // (A.16)
        const pvet = (Math.PI * geom.mmn * cosd(alpha_vet)) / cosd(beta_v);                         // (A.17)

        const gva = 0.5 * (
            (Math.sqrt(Math.max(0, dva1 * dva1 - dvb1 * dvb1)) - dv1 * sind(alpha_vet)) +
            (Math.sqrt(Math.max(0, dva2 * dva2 - dvb2 * dvb2)) - dv2 * sind(alpha_vet))
        );                                                                                          // (A.18)

        const b2_eff = clamp(b2effRatio, 0.5, 1.0) * geom.b2;
        const vartheta_mp = atand(sind(geom.delta2) * tand(geom.zeta_m));                           // (A.21)
        const gamma_p = vartheta_mp - 0.5 * geom.zeta_mp;                                           // (A.20)
        const bv_eff = (b2_eff / cosd(0.5 * geom.zeta_mp) - gva * cosd(alpha_vet) * tand(0.5 * geom.zeta_mp))
            / (1 - tand(gamma_p) * tand(0.5 * geom.zeta_mp));                                       // (A.19)
        const bv = geom.b2 * (bv_eff / b2_eff);                                                     // (A.22)

        const eps_valpha = gva / pvet;                                                              // (A.23)
        const eps_vbeta = (bv_eff * sind(beta_v)) / (Math.PI * geom.mmn);                           // (A.24)
        const eps_vgamma = eps_valpha + eps_vbeta;                                                  // (A.25)

        // Contact line lengths lb(f) (Table A.2 & Eqs. A.26-A.34)
        const tanGamma = tand(gamma_p) / cosd(alpha_vet);                                           // (A.33)
        const tanBvb = tand(beta_vb);
        const fmaxB = 0.5 * (gva + bv_eff * (tanGamma + tanBvb)) * cosd(beta_vb);                   // (A.31)
        const fmax0 = 0.5 * (gva - bv_eff * (tanGamma + tanBvb)) * cosd(beta_vb);                   // (A.32)
        const fmax = Math.max(Math.abs(fmaxB), Math.abs(fmax0), 1e-6);

        function evalContactLine(f) {
            if (Math.abs(f) >= fmax) return { f, lb0: 0, Clb: 0, lb: 0 };
            const denom = tanGamma + tanBvb;
            let lb0;
            if (Math.abs(denom) < 1e-9) {
                lb0 = bv_eff / cosd(beta_vb);
            } else {
                const base = f * cosd(beta_vb) + tanBvb * (f * sind(beta_vb) + 0.5 * bv_eff);
                const x1 = clamp((base + 0.5 * gva + 0.5 * bv_eff * tanGamma) / denom, 0, bv_eff);   // (A.28)
                const x2 = clamp((base - 0.5 * gva + 0.5 * bv_eff * tanGamma) / denom, 0, bv_eff);   // (A.29)
                const y1 = -x1 * tanBvb + base;
                const y2 = -x2 * tanBvb + base;
                lb0 = Math.hypot(x1 - x2, y1 - y2);
            }
            const Clb = Math.sqrt(Math.max(0, (1 - Math.pow(f / fmax, 2)) * Math.pow(1 - Math.sqrt(bv_eff / bv), 2))); // (A.34)
            return { f, lb0, Clb, lb: lb0 * (1 - Clb) };                                            // (A.26)
        }

        const f0 = (pvet - 0.5 * pvet * eps_valpha) * cosd(beta_vb);
        const s = pvet * cosd(beta_vb);

        function contactSet(sign) {
            let fm;
            if (eps_vbeta <= 1e-9) fm = sign * f0;
            else if (eps_vbeta < 1) fm = sign * f0 * (1 - eps_vbeta);
            else fm = 0;
            return {
                m: evalContactLine(fm),
                t: evalContactLine(fm + s),
                r: evalContactLine(fm - s)
            };
        }
        const contactPitting = contactSet(-1);
        const contactRoot = contactSet(+1);

        // Relative curvature rho_rel (Eqs. A.35-A.37)
        const beta_B = atand(tand(beta_v) * sind(alpha_e));                                         // (A.36)
        const geomTerm = (cosd(geom.beta_m1) * cosd(geom.beta_m2) / cosd(geom.zeta_mp))
            * (1 / (geom.Rm2 * tand(geom.delta2)) + 1 / (geom.Rm1 * tand(geom.delta1)));
        let denomAlpha;
        if (isDrive) {
            denomAlpha = cosd(geom.alpha_nD) * (tand(geom.alpha_nD) - tand(geom.alpha_lim)) + tand(geom.zeta_mp) * tand(beta_B);
        } else {
            denomAlpha = cosd(geom.alpha_nC) * (tand(-geom.alpha_nC) - tand(geom.alpha_lim)) - tand(geom.zeta_mp) * tand(beta_B);
        }
        const rho_t = Math.abs(denomAlpha / Math.max(1e-12, geomTerm));
        const rho_rel = rho_t * Math.pow(cosd(beta_B), 2);                                          // (A.35)

        // Normal section (Eqs. A.38-A.43)
        const zvn1 = zv1 / (Math.pow(cosd(beta_vb), 2) * cosd(beta_v));                             // (A.38)
        const zvn2 = uv * zvn1;                                                                     // (A.39)
        const dvn1 = dv1 / Math.pow(cosd(beta_vb), 2);                                              // (A.40)
        const dvn2 = dv2 / Math.pow(cosd(beta_vb), 2);
        const dvan1 = dvn1 + 2 * geom.ham1;                                                         // (A.41)
        const dvan2 = dvn2 + 2 * geom.ham2;
        const dvbn1 = dvn1 * cosd(alpha_e);                                                         // (A.42)
        const dvbn2 = dvn2 * cosd(alpha_e);
        const eps_valphan = eps_valpha / Math.pow(cosd(beta_vb), 2);                                // (A.43)

        return {
            flank, alpha_e, alpha_n_flank,
            dv1, dv2, av, dva1, dva2, dvf1, dvf2, dvb1, dvb2,
            beta_v, alpha_vet, mvt, zv1, zv2, uv, beta_vb, pvet, gva,
            b2_eff, bv_eff, bv, gamma_p,
            eps_valpha, eps_vbeta, eps_vgamma,
            fmax, contactPitting, contactRoot, lbm: contactPitting.m.lb, lbmRoot: contactRoot.m.lb,
            beta_B, rho_t, rho_rel,
            zvn1, zvn2, dvn1, dvn2, dvan1, dvan2, dvbn1, dvbn2, eps_valphan
        };
    }

    /* =========================================================================
     * Annex B — Method B2 Virtual Cylindrical Gear (Base 1/met2, Eqs. B.1–B.24)
     * ========================================================================= */
    function computeVirtualGearB2(geom, { rho_a01 = null, rho_a02 = null } = {}) {
        const met2 = geom.met2;
        const isHypoid = Math.abs(geom.inputs.a) > 1e-6;
        const bv = geom.b2 / met2;                                                                  // (B.1)
        const Rmpt1 = (geom.Rm1 * tand(geom.delta1)) / met2;                                        // (B.2)
        const Rmpt2 = (geom.Rm2 * tand(geom.delta2)) / met2;

        let eps_vbeta, beta_v;
        if (isHypoid) {
            const cotZR_lam = (1 / tand(geom.zeta_R)) * (1 + (geom.inputs.z1 * cosd(geom.delta_f2)) / (geom.inputs.z2 * cosd(geom.delta_a1) * cosd(geom.zeta_R))); // (B.3)
            eps_vbeta = (cosd(geom.beta_m2) / cotZR_lam + sind(geom.beta_m2)) * (geom.b2 / (Math.PI * geom.mmn)); // (B.4b)
            beta_v = atand(
                (geom.Rm2 * tand(geom.delta_f2) * tand(geom.beta_m1) + geom.Rm1 * tand(geom.delta_a1) * tand(geom.beta_m2))
                / (geom.Rm2 * tand(geom.delta_f2) + geom.Rm1 * tand(geom.delta_a1))
            );                                                                                      // (B.12b)/(B.13)
        } else {
            eps_vbeta = (geom.b2 * sind(geom.beta_m2)) / (Math.PI * geom.mmn);                      // (B.4a)
            beta_v = geom.beta_m2;                                                                  // (B.12a)
        }

        const rvn1 = Rmpt1 / Math.pow(cosd(geom.beta_m1), 2);                                       // (B.5)
        const rvn2 = Rmpt2 / Math.pow(cosd(geom.beta_m2), 2);
        const avn = rvn1 + rvn2;                                                                    // (B.6)
        const hvfm1 = geom.hfm1 / met2;                                                             // (B.7)
        const hvfm2 = geom.hfm2 / met2;
        const svmn1 = geom.smn1 / met2;                                                             // (B.8)
        const svmn2 = geom.smn2 / met2;
        const rva1 = rvn1 + geom.ham1 / met2;                                                       // (B.9)
        const rva2 = rvn2 + geom.ham2 / met2;
        const theta_v2 = (Math.PI * geom.mmn) / (met2 * rvn2);                                      // (B.10) [rad]

        // Default cutter edge radius ~ 0.25 * mmn if not specified
        const ra01 = Number.isFinite(rho_a01) ? rho_a01 : 0.25 * geom.mmn;
        const ra02 = Number.isFinite(rho_a02) ? rho_a02 : 0.25 * geom.mmn;
        const rho_va01 = ra01 / met2;                                                               // (B.11)
        const rho_va02 = ra02 / met2;

        const alpha_a = geom.alpha_eD - (90 * cosd(geom.delta2) * cosd(geom.beta_m2)) / geom.inputs.z2; // (B.14)
        const beta_vb = asind(sind(beta_v) * cosd(alpha_a));                                        // (B.15)
        const rvbn1 = rvn1 * cosd(alpha_a);                                                         // (B.16)
        const rvbn2 = rvn2 * cosd(alpha_a);

        const gvana = Math.sqrt(Math.max(0, rva1 * rva1 - rvbn1 * rvbn1)) - rvn1 * sind(alpha_a);   // (B.17)
        const gvanr = Math.sqrt(Math.max(0, rva2 * rva2 - rvbn2 * rvbn2)) - rvn2 * sind(alpha_a);   // (B.18)
        const gvan = gvana + gvanr;                                                                 // (B.19)
        const pmn = (2.0 * Math.PI * geom.mmn) / (met2 * cosd(alpha_a) * (Math.pow(cosd(geom.beta_m1), 2) + Math.pow(cosd(geom.beta_m2), 2) + 2.0 * Math.pow(tand(alpha_a), 2))); // (B.20)
        const eps_valphan = gvan / pmn;                                                             // (B.21)
        const eps_valpha = eps_valphan * Math.pow(cosd(beta_vb), 2);                                // (B.22)
        const eps_vgamma = Math.hypot(eps_valpha, eps_vbeta);                                       // (B.23)
        const kPrime = (geom.inputs.z2 - geom.inputs.z1) / (3.2 * geom.inputs.z2 + 4.0 * geom.inputs.z1); // (B.24)

        return {
            met2, isHypoid, bv, Rmpt1, Rmpt2,
            rvn1, rvn2, avn, hvfm1, hvfm2, svmn1, svmn2, rva1, rva2, theta_v2,
            ra01, ra02, rho_va01, rho_va02,
            beta_v, alpha_a, beta_vb, rvbn1, rvbn2,
            gvana, gvanr, gvan, pmn, eps_valphan, eps_valpha, eps_vbeta, eps_vgamma, kPrime
        };
    }

    /* =========================================================================
     * Running-in Allowance y_alpha (Clause 9.4, Eqs. 41-44)
     * ========================================================================= */
    function calcRunningInYalpha(fpt, vmt2, mat1, mat2) {
        function one(mat) {
            const cls = mat.materialClass;
            if (cls === 'Eh' || cls === 'IF' || cls === 'NT' || cls === 'NV') {
                return Math.min(3.0, 0.075 * fpt);                                                  // (43)
            }
            if (cls === 'GG') {
                let y = 0.275 * fpt;                                                                // (42)
                if (vmt2 > 10) y = Math.min(y, 11);
                else if (vmt2 > 5) y = Math.min(y, 22);
                return y;
            }
            // Through hardened / structural steel / GGG
            const sh = Math.max(300, mat.sigmaHlim || 600);
            let y = (160 / sh) * fpt;                                                               // (41)
            if (vmt2 > 10) y = Math.min(y, 6400 / sh);
            else if (vmt2 > 5) y = Math.min(y, 12800 / sh);
            return y;
        }
        return 0.5 * (one(mat1) + one(mat2));                                                       // (44)
    }

    /* =========================================================================
     * Clause 8 — Lengthwise Curvature Factor KF0 & Face Load Factors KHbeta, KFbeta
     * ========================================================================= */
    function calcFaceLoadFactors(geom, { mounting = 'one', contactCheck = 'light_test_each', finishingProcess = null } = {}) {
        const row = KHBETA_BE_TABLE[contactCheck] || KHBETA_BE_TABLE.light_test_each;
        const KHbeta_be = row[mounting] ?? 1.10;
        const KHbeta = 1.5 * KHbeta_be;                                                             // (27)

        let KF0 = 1.0;
        const isStraightOrZerol = geom.inputs.gearType === 'straight' || geom.inputs.gearType === 'zerol' || Math.abs(geom.beta_m2) < 5;
        const proc = finishingProcess || geom.inputs.process;
        if (!isStraightOrZerol) {
            let rho_mbeta;
            if (proc === 'face_hobbing' && geom.inputs.z0 > 0) {
                const nu0 = asind((geom.mmn * geom.inputs.z0) / (2 * geom.inputs.rc0));             // (32)
                const denomRoot = Math.sqrt(Math.max(1e-6, geom.Rm2 * geom.Rm2 + geom.inputs.rc0 * geom.inputs.rc0 - 2 * geom.Rm2 * geom.inputs.rc0 * sind(geom.beta_m2 - nu0)));
                const eta1 = acosd((geom.Rm2 * cosd(geom.beta_m2) / denomRoot) * (1 + (geom.inputs.z0 / geom.inputs.z2) * sind(geom.delta2))); // (33)
                rho_mbeta = geom.Rm2 * cosd(geom.beta_m2) * (tand(geom.beta_m2) + tand(eta1) / (1 + tand(nu0) * (tand(geom.beta_m2) + tand(eta1)))); // (31b)
            } else {
                rho_mbeta = geom.inputs.rc0;                                                        // (31a)
            }
            if (rho_mbeta <= geom.Rm2 || Math.abs(geom.inputs.a) > 1e-6) {
                const q = 0.279 / Math.log10(Math.max(0.05, Math.abs(sind(geom.beta_m2))));          // (30)
                KF0 = clamp(0.211 * Math.pow(Math.max(0.1, rho_mbeta / geom.Rm2), q) + 0.789, 1.0, 1.15); // (29b)
            }
        }
        const KFbeta = KHbeta / KF0;                                                                // (28)
        return { KHbeta_be, KHbeta, KF0, KFbeta };
    }

    /* =========================================================================
     * Clauses 6–9 — Master General Influence Factors Calculation
     * ========================================================================= */
    function calculateGeneralFactors(geom, virtB1, options = {}) {
        const {
            n1 = 1500,
            T1 = 200,
            KA = 1.0,
            kvMethod = 'B',         // 'B' or 'C'
            kaAlphaMethod = 'B',    // 'B' or 'C'
            mounting = 'one',
            contactCheck = 'light_test_each',
            isoGrade1 = 6,
            isoGrade2 = 6,
            fpt1 = 14,
            fpt2 = 18,
            mat1 = { materialClass: 'Eh', sigmaHlim: 1500, rho: 7.85 },
            mat2 = { materialClass: 'Eh', sigmaHlim: 1500, rho: 7.85 },
            ZLS = 0.85,
            YLS = 0.72,
            eps_vgamma_override = null,
            eps_valpha_override = null,
            finishingProcess = null
        } = options;

        const n2 = n1 / geom.u;
        const T2 = T1 * geom.u;
        const P = (T1 * n1) / 9549.2966;                                                            // (4)
        const Fmt1 = (2000 * Math.abs(T1)) / geom.dm1;                                              // (1)
        const Fmt2 = (2000 * Math.abs(T2)) / geom.dm2;
        const Fvmt = Fmt1 * (cosd(virtB1.beta_v) / cosd(geom.beta_m1));                             // (2)
        const vmt1 = (geom.dm1 * n1) / 19098.593;                                                   // (5)
        const vmt2 = (geom.dm2 * n2) / 19098.593;
        const vet2 = vmt2 * (geom.de2 / geom.dm2);                                                  // (22)

        const arel = (2 * Math.abs(geom.inputs.a)) / geom.dm2;                                      // (7)
        const fpt = Math.max(fpt1, fpt2);
        const y_alpha = calcRunningInYalpha(fpt, vmt2, mat1, mat2);
        const fp_eff = Math.max(0, fpt - y_alpha);                                                  // (16)

        // Specific load & stiffness
        const specLoad = (Fvmt * KA) / Math.max(1e-6, virtB1.bv_eff);
        const CF = specLoad >= 100 ? 1.0 : Math.max(0.05, specLoad / 100);                          // (12a-b)
        const c_gamma = 20 * CF;                                                                    // (11)
        const c_prime = 14 * CF;                                                                    // (17)

        // Dynamic factor Kv (Clause 7)
        const rho1 = (mat1.rho || 7.85) * 1e-6; // kg/mm^3
        const rho2 = (mat2.rho || 7.85) * 1e-6;
        const cosAn2 = Math.pow(cosd(geom.alpha_n), 2);
        const m1Star = (1 / 8) * rho1 * Math.PI * (geom.dm1 * geom.dm1) / cosAn2;                   // (13)
        const m2Star = (1 / 8) * rho2 * Math.PI * (geom.dm2 * geom.dm2) / cosAn2;
        const mred = (m1Star * m2Star) / (m1Star + m2Star);                                         // (10)
        const nE1 = (30000 / (Math.PI * geom.inputs.z1)) * Math.sqrt(c_gamma / Math.max(1e-9, mred)); // (9)
        const N = n1 / Math.max(1e-6, nE1);                                                         // (8)

        const evg = Math.max(1.01, Number.isFinite(eps_vgamma_override) ? eps_vgamma_override : virtB1.eps_vgamma);
        const evaEff = Math.max(0.5, Number.isFinite(eps_valpha_override) ? eps_valpha_override : virtB1.eps_valpha);
        const cv12 = evg <= 2 ? (0.32 + 0.34) : (0.32 + 0.57 / (evg - 0.3));
        const cv3 = evg <= 2 ? 0.23 : 0.096 / (evg - 1.56);
        const cv4 = evg <= 2 ? 0.90 : (0.57 - 0.05 * evg) / (evg - 1.44);
        const cv56 = evg <= 2 ? (0.47 + 0.47) : (0.47 + 0.12 / (evg - 1.74));
        const cv7 = evg <= 1.5 ? 0.75 : (evg <= 2.5 ? 0.125 * Math.sin(Math.PI * (evg - 2)) + 0.875 : 1.0);

        const loadTerm = (virtB1.bv * fp_eff * c_prime) / Math.max(1e-6, Fvmt * KA);
        const KvB_125 = loadTerm * cv12 + cv4 + 1;
        const KvB_150 = loadTerm * cv56 + cv7 + 1;
        let KvStar;
        if (kvMethod === 'C') {
            const B = clamp(Math.max(isoGrade1, isoGrade2), 4.01, 11);
            if (B < 5) {
                KvStar = 1.05;
            } else {
                const X = 0.25 * Math.pow(B - 4.0, 0.667);                                          // (24)
                const A = 50 + 56 * (1 - X);                                                        // (23)
                KvStar = Math.pow(A / (A + Math.sqrt(200 * Math.max(0, vet2))), -X);                // (21)
            }
        } else {
            if (N <= 0.75) KvStar = N * (loadTerm * cv12 + cv3) + 1;                                // (14)-(15)
            else if (N <= 1.25) KvStar = KvB_125;                                                   // (18)
            else if (N >= 1.5) KvStar = KvB_150;                                                    // (19)
            else KvStar = KvB_150 + ((KvB_125 - KvB_150) / 0.25) * (1.5 - N);                       // (20)
        }
        const Kv = Math.max(1.0, KvStar - ((KvStar - 1) / 0.1) * arel);                             // (6)

        // Face load factors KHbeta, KFbeta (Clause 8)
        const face = calcFaceLoadFactors(geom, { mounting, contactCheck, finishingProcess });

        // Transverse load factors KHalpha, KFalpha (Clause 9)
        const FmtH = Fvmt * KA * Kv * face.KHbeta;                                                  // (37)
        let KHaStar, KFaStar;
        if (kaAlphaMethod === 'C') {
            const worstGrade = Math.max(isoGrade1, isoGrade2);
            const isSurfHard = ['Eh', 'IF', 'NT', 'NV'].includes(mat1.materialClass) || ['Eh', 'IF', 'NT', 'NV'].includes(mat2.materialClass);
            const isStraight = geom.inputs.gearType === 'straight' || Math.abs(geom.beta_m2) < 1;
            const lowLoad = specLoad < 100;
            if (isStraight) {
                const lim = isSurfHard ? [6, 7, 8] : [7, 8, 9];
                if (lowLoad || worstGrade > lim[2]) {
                    KHaStar = Math.max(1 / (ZLS * ZLS), 1.2);
                    KFaStar = Math.max(1 / YLS, 1.2);
                } else {
                    const v = worstGrade <= lim[0] ? 1.0 : (worstGrade === lim[1] ? 1.1 : 1.2);
                    KHaStar = v; KFaStar = v;
                }
            } else {
                const lim = isSurfHard ? [5, 6, 7, 8] : [6, 7, 8, 9];
                if (lowLoad || worstGrade > lim[3]) {
                    const v = Math.max(virtB1.eps_valphan, 1.4);
                    KHaStar = v; KFaStar = v;
                } else {
                    const v = worstGrade <= lim[0] ? 1.0 : (worstGrade === lim[1] ? 1.1 : (worstGrade === lim[2] ? 1.2 : 1.4));
                    KHaStar = v; KFaStar = v;
                }
            }
        } else {
            const base = evg <= 2
                ? 0.5 * evg * (0.9 + 0.4 * (c_gamma * fp_eff) / Math.max(1e-6, FmtH / virtB1.bv))   // (36)
                : 0.9 + 0.4 * Math.sqrt((2 * (evg - 1)) / evg) * ((c_gamma * fp_eff) / Math.max(1e-6, FmtH / virtB1.bv)); // (38)
            KHaStar = base;
            KFaStar = base;
        }

        const KHaMax = evg / Math.max(1e-6, evaEff * ZLS * ZLS);                                    // (39a)
        const KFaMax = evg / Math.max(1e-6, evaEff * YLS);                                          // (40a)
        const KHalpha_raw = clamp(KHaStar, 1.0, Math.max(1.0, KHaMax));
        const KFalpha_raw = clamp(KFaStar, 1.0, Math.max(1.0, KFaMax));

        const KHalpha = Math.max(1.0, KHalpha_raw - ((KHalpha_raw - 1) / 0.1) * arel);              // (34)
        const KFalpha = Math.max(1.0, KFalpha_raw - ((KFalpha_raw - 1) / 0.1) * arel);

        return {
            n1, n2, T1, T2, P,
            Fmt1, Fmt2, Fvmt, vmt1, vmt2, vet2,
            arel, fpt, y_alpha, fp_eff, specLoad, CF, c_gamma, c_prime,
            nE1, N, KvStar, Kv,
            KA,
            KHbeta_be: face.KHbeta_be, KHbeta: face.KHbeta, KF0: face.KF0, KFbeta: face.KFbeta,
            FmtH, KHalpha, KFalpha
        };
    }

    const ISO10300_1 = {
        KA_TABLE,
        KHBETA_BE_TABLE,
        getApplicationFactorKA,
        computeVirtualGearB1,
        computeVirtualGearB2,
        calcRunningInYalpha,
        calcFaceLoadFactors,
        calculateGeneralFactors
    };

    if (typeof module !== 'undefined' && module.exports) {
        module.exports = ISO10300_1;
    }
    root.ISO10300_1 = ISO10300_1;
})(typeof window !== 'undefined' ? window : globalThis);
