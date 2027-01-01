/**
 * ISO-10300-20.js — Scuffing Load Capacity of Bevel & Hypoid Gears (Flash Temperature Method)
 * per ISO/TS 10300-20:2021 (verified against ISO/TR 10300-32:2021 Samples 1–4).
 *
 * Implements Formulae (1)–(103):
 *   - Clause 5: Virtual cylindrical gear path of contact, local contact lines l_b,Y,
 *               local relative curvature rho_rel,Y, local load sharing X_LS,Y, local face load K_Hbeta,Y
 *   - Clause 6: Local modified contact stress sigma_H,mod,Y, Hertzian half-width b_H,Y,
 *               local velocities (w_t1,2vert,Y, v_Sigma,vert,Y, v_g,Y, s_x,Y),
 *               local EHL film thickness lambda_z,Y (Ertl/Grubin + thermal C_th,Y),
 *               local coefficient of friction mu_Y (with X_L, C_RS)
 *   - Clause 7: Power losses P_VZP (Method C), bulk temperature theta_M (Otto/Klein Method B, X_S, X_CA),
 *               local flash temperature theta_fl,Y (B_M, X_E, X_Q), local contact temperature theta_C,Y
 *   - Clause 8: Permissible contact temperature theta_S,Y (FZG tests A/8,3/90, A10/16,6R/90,
 *               S-A10/16,6R/90, Hypoid-scuffing-test; X_W, X_T, theta_SC, contact exposure time t_C,Y)
 *   - Clause 9: Local & minimum scuffing safety factor S_S,Y = (theta_S,Y - theta_Oil) / (theta_C,Y - theta_Oil)
 */
(function (root) {
    'use strict';

    const DEG2RAD = Math.PI / 180;
    const RAD2DEG = 180 / Math.PI;
    const sind = d => Math.sin(d * DEG2RAD);
    const cosd = d => Math.cos(d * DEG2RAD);
    const tand = d => Math.tan(d * DEG2RAD);
    const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
    const atand = x => Math.atan(x) * RAD2DEG;

    /* =========================================================================
     * ISO/TS 10300-20:2021 Reference Tables
     * ========================================================================= */

    // Exponent e for local load sharing factor X_LS,Y (ISO 10300-2 Table 3 / ISO 10300-20 Cl. 5.2.4)
    const CROWNING_EXPONENTS = {
        industrial: 1.5,
        automotive: 3.0
    };

    // Table 4 — Lubricant factor X_L & alpha_38 correlation family
    const OIL_TYPES = {
        mineral: {
            id: 'mineral',
            name: 'Mineral Oil (EP / Gear Oil)',
            XL: 1.0,
            alphaFamily: 'mineral',
            lambdaOil: 0.133,
            defaultRho15: 890
        },
        pao: {
            id: 'pao',
            name: 'Polyalphaolefin (PAO)',
            XL: 0.8,
            alphaFamily: 'pao',
            lambdaOil: 0.133,
            defaultRho15: 855
        },
        pg_non_water: {
            id: 'pg_non_water',
            name: 'Polyglycol (Non-Water-Soluble)',
            XL: 0.7,
            alphaFamily: 'pag',
            lambdaOil: 0.150,
            defaultRho15: 990
        },
        pg_water: {
            id: 'pg_water',
            name: 'Polyglycol (Water-Soluble)',
            XL: 0.6,
            alphaFamily: 'pag',
            lambdaOil: 0.160,
            defaultRho15: 1050
        },
        phosphate_ester: {
            id: 'phosphate_ester',
            name: 'Phosphate Ester',
            XL: 1.3,
            alphaFamily: 'mineral',
            lambdaOil: 0.133,
            defaultRho15: 1130
        },
        traction: {
            id: 'traction',
            name: 'Traction Fluid',
            XL: 1.5,
            alphaFamily: 'mineral',
            lambdaOil: 0.133,
            defaultRho15: 900
        }
    };

    // Clause 7.3.3 — Lubrication modes
    const LUBRICATION_TYPES = {
        dip:       { id: 'dip',       name: 'Dip (Splash) Lubrication' },
        injection: { id: 'injection', name: 'Injection (Spray/Jet) Lubrication' }
    };

    // Clause 6.4 Formulae (66)–(67) — Flank surface texture exponent epsilon for C_RS
    const SURFACE_FINISH_TYPES = {
        ground: { id: 'ground', name: 'Ground / Milled / Hard Cut (ε = 2.0)', epsilon: 2.0 },
        lapped: { id: 'lapped', name: 'Randomly Textured / Lapped (ε = 0.5)', epsilon: 0.5 }
    };

    // Table 6 — Pinion torque T_1T [Nm] at FZG failure load stage (ISO 14635-1)
    const FZG_LOAD_STAGES = {
        1: 3.3,
        2: 13.7,
        3: 35.3,
        4: 60.8,
        5: 94.1,
        6: 135.5,
        7: 183.4,
        8: 239.3,
        9: 302.0,
        10: 372.6,
        11: 450.1,
        12: 534.5
    };

    // Clause 8.1 Formulae (87)–(90) — Standard Scuffing Test Methods
    const FZG_TEST_METHODS = {
        'A/8,3/90':       { id: 'A/8,3/90',       name: 'FZG A/8,3/90 (ISO 14635-1)' },
        'A10/16,6R/90':   { id: 'A10/16,6R/90',   name: 'FZG A10/16,6R/90 (ISO 14635-2)' },
        'S-A10/16,6R/90': { id: 'S-A10/16,6R/90', name: 'FZG S-A10/16,6R/90 (Shock Test)' },
        'hypoid':         { id: 'hypoid',         name: 'Hypoid-Scuffing-Test (Klein)' },
        'direct':         { id: 'direct',         name: 'Direct Limit Temp θ_S,DIN' }
    };

    // Table 7 — Structure factor X_W (relative to standard test gear X_WT = 1.0)
    const STRUCTURE_FACTORS = {
        case_avg:        { id: 'case_avg',        name: 'Carburized steel, average austenite (10–20%)', XW: 1.00 },
        case_low:        { id: 'case_low',        name: 'Carburized steel, low austenite (<10%)',       XW: 1.15 },
        case_high:       { id: 'case_high',       name: 'Carburized steel, high austenite (>20%)',      XW: 0.85 },
        through:         { id: 'through',         name: 'Through-hardened steel',                       XW: 1.00 },
        nitrided:        { id: 'nitrided',        name: 'Bath or gas nitrided steel',                   XW: 1.50 },
        phosphated:      { id: 'phosphated',      name: 'Phosphate-coated steel (not run-in)',          XW: 1.25 },
        copper_coated:   { id: 'copper_coated',   name: 'Copper-coated steel (not run-in)',             XW: 1.50 },
        austenitic:      { id: 'austenitic',      name: 'Austenitic stainless steel',                   XW: 0.45 }
    };

    /* =========================================================================
     * Clause 6.3 — Oil Viscosity, Density & Pressure-Viscosity (Formulae 48–60)
     * ========================================================================= */

    /**
     * Estimate kinematic viscosity at 100 °C from nu40 (typical VI ~ 95 mineral gear oil)
     * when nu100 is not explicitly supplied.
     */
    function estimateNu100(nu40) {
        const v40 = Math.max(5, nu40 || 150);
        return Math.max(2.0, 0.43 * Math.pow(v40, 0.708));
    }

    /**
     * Approximate density at 15 °C for mineral oils if not given (Formula 53) [kg/m^3].
     */
    function estimateRho15(nu40) {
        return 43.37 * Math.log10(Math.max(2, nu40 || 150)) + 805.5;                                 // (53)
    }

    /**
     * Calculate oil kinematic viscosity nu_theta [mm^2/s], density rho_theta [kg/m^3],
     * and dynamic viscosity eta_theta [Pa*s] at temperature theta [deg C]
     * per ISO/TS 10300-20:2021 Formulae (48)–(52).
     */
    function calcOilAtTemp(theta, nu40, nu100, rho15) {
        const v40 = Math.max(2, nu40);
        const v100 = Math.max(1, Number.isFinite(nu100) && nu100 > 0 ? nu100 : estimateNu100(v40));
        const r15 = Number.isFinite(rho15) && rho15 > 0 ? rho15 : estimateRho15(v40);

        const logV40 = Math.log10(v40 + 0.7);
        const logV100 = Math.log10(v100 + 0.7);
        const A = Math.log10(logV40 / logV100) / Math.log10(313 / 373);                             // (50)
        const B = Math.log10(logV40) - A * Math.log10(313);                                         // (51)
        const T_K = Math.max(250, theta + 273);
        const nu_theta = Math.pow(10, Math.pow(10, A * Math.log10(T_K) + B)) - 0.7;                 // (49)
        const rho_theta = r15 * (1 - 0.7 * ((theta + 273 - 288) / r15));                            // (52)
        const eta_theta = 1e-6 * nu_theta * rho_theta;                                              // (48) [Pa*s = N*s/m^2]
        return { nu_theta, rho_theta, eta_theta, eta_mPas: eta_theta * 1000, A, B };
    }

    /**
     * Pressure-viscosity coefficient alpha_p,theta [m^2/N = 1/Pa] (Formulae 57–60).
     */
    function calcAlphaP(theta, eta38_Pas, alphaFamily = 'mineral') {
        const e38 = Math.max(1e-5, eta38_Pas);
        let alpha38;
        if (alphaFamily === 'pao') {
            alpha38 = 1.466e-8 * Math.pow(e38, 0.0507);                                             // (59)
        } else if (alphaFamily === 'pag') {
            alpha38 = 1.392e-8 * Math.pow(e38, 0.1572);                                             // (60)
        } else {
            alpha38 = 2.657e-8 * Math.pow(e38, 0.1348);                                             // (58)
        }
        return alpha38 * (1 + 516 * (1 / (theta + 273) - 1 / 311));                                 // (57)
    }

    /**
     * Thermal contact coefficient B_M = sqrt(rho_M * c_M * lambda_M) (Table 5 & Formula 78).
     * Standard steel: rho_M = 7800 kg/m^3, c_M = 440 J/(kg*K), lambda_M = 45 W/(m*K) -> 12427.389.
     */
    function getThermalContactCoeff(mat) {
        if (mat && Number.isFinite(mat.BM) && mat.BM > 0) return mat.BM;
        const cls = mat ? mat.materialClass : 'Eh';
        if (cls === 'GG' || cls === 'GGG') {
            return Math.sqrt(7200 * 500 * 42);
        }
        return Math.sqrt(7800 * 440 * 45);                                                          // (78) = 12427.389
    }

    /* =========================================================================
     * Master ISO/TS 10300-20:2021 Scuffing Calculation (Formulae 1–103)
     * ========================================================================= */
    function calculateScuffing(geom, virtB1, gen, options = {}) {
        const {
            mat1 = { E: 206000, nu: 0.30, materialClass: 'Eh' },
            mat2 = { E: 206000, nu: 0.30, materialClass: 'Eh' },
            ZE = 189.8,
            nu40 = 150,
            nu100 = null,
            rho15 = null,
            oilType = 'mineral',
            thetaOil = 90,
            lubricationType = 'dip',
            ed = null,                  // Immersion depth [mm]; default 0.2 * de2 for dip
            D_rot = 0.3,                // Rotating direction factor D for dip lubrication (Cl. 7.3.3)
            Ra1 = null,
            Ra2 = null,
            Rz1 = 3.2,
            Rz2 = 3.2,
            surfaceFinish = 'ground',   // 'ground' (eps=2.0) or 'lapped' (eps=0.5)
            runIn = true,               // X_E = 1.0 if run-in, else Formula (80)
            crowning = 'industrial',    // 'industrial' (e=1.5) or 'automotive' (e=3.0)
            isoGrade = 6,               // Accuracy grade B for X_CA (Formulae 74 & 76)
            CA_over_Ceff = 1.0,         // C_A / C_eff for X_CA when B <= 5
            fzgTest = 'A/8,3/90',
            fzgLoadStage = 12,
            T1T_override = null,
            thetaSDIN_override = null,
            structureId = 'case_avg',
            XW_override = null,
            XWT = 1.0,
            drivingGear = 'pinion',     // 'pinion' or 'wheel'
            numSteps = 10,              // i = 10 sections -> 11 points Y = 0..10
            KHbeta_override = null,
            KA_override = null,
            Kv_override = null,
            KHalpha_override = null,
            C_Tn = 100,                 // Formula (95) [K]
            C_Th = 0,                   // Formula (96) [K]
            C_S = 18,                   // Clause 8.3 [K/us]
            t_K = 18                    // Clause 8.3 [us]
        } = options;

        const oil = OIL_TYPES[oilType] || OIL_TYPES.mineral;
        const surf = SURFACE_FINISH_TYPES[surfaceFinish] || SURFACE_FINISH_TYPES.ground;
        const struct = STRUCTURE_FACTORS[structureId] || STRUCTURE_FACTORS.case_avg;

        const iSteps = Math.max(4, Math.round(numSteps));
        const eExp = CROWNING_EXPONENTS[crowning] ?? 1.5;
        const XL = oil.XL;                                                                          // Table 4
        const XW = Number.isFinite(XW_override) ? XW_override : struct.XW;                          // Table 7
        const XWrelT = XW / Math.max(1e-6, XWT);                                                    // (91)

        // Mean roughness Rz & Ra [um] (Formula 54)
        const Rz = 0.5 * (Rz1 + Rz2);                                                               // (54)
        const ra1 = Number.isFinite(Ra1) && Ra1 > 0 ? Ra1 : Math.max(0.05, Rz1 / 6);
        const ra2 = Number.isFinite(Ra2) && Ra2 > 0 ? Ra2 : Math.max(0.05, Rz2 / 6);
        const Ra = 0.5 * (ra1 + ra2);

        // Load factors
        const KA = Number.isFinite(KA_override) ? KA_override : gen.KA;
        const Kv = Number.isFinite(Kv_override) ? Kv_override : gen.Kv;
        const KHbeta = Number.isFinite(KHbeta_override) ? KHbeta_override : gen.KHbeta;
        const KHalpha = Number.isFinite(KHalpha_override) ? KHalpha_override : gen.KHalpha;

        // Reduced elastic modulus E' [MPa] (Formula 27)
        const E1 = mat1.E || 206000, nu1 = mat1.nu ?? 0.30;
        const E2 = mat2.E || 206000, nu2 = mat2.nu ?? 0.30;
        const E_prime = 2.0 / ((1 - nu1 * nu1) / E1 + (1 - nu2 * nu2) / E2);                        // (27)

        // Thermal contact coefficients B_M1, B_M2 (Formula 78)
        const BM1 = getThermalContactCoeff(mat1);
        const BM2 = getThermalContactCoeff(mat2);

        // Nominal normal force Fn [N]
        const Fn = gen.Fmt1 / (cosd(virtB1.alpha_n_flank) * cosd(geom.beta_m1));

        // Clause 5.2.1 — Path of contact (Formulae 1–4)
        const gva1 = 0.5 * (Math.sqrt(Math.max(0, virtB1.dva1 * virtB1.dva1 - virtB1.dvb1 * virtB1.dvb1)) - virtB1.dv1 * sind(virtB1.alpha_vet)); // (1)
        const gva2 = 0.5 * (Math.sqrt(Math.max(0, virtB1.dva2 * virtB1.dva2 - virtB1.dvb2 * virtB1.dvb2)) - virtB1.dv2 * sind(virtB1.alpha_vet)); // (2)
        const gva = gva1 + gva2;                                                                    // (3)
        const gva_max = Math.max(gva1, gva2, 1e-6);

        const isStraight = Math.abs(virtB1.beta_vb) < 1e-4;
        const ks = isStraight ? 0.001 : 0.0;                                                        // (4)
        const cosBvb = cosd(virtB1.beta_vb);
        const sinBvb = sind(virtB1.beta_vb);
        const tanBvb = tand(virtB1.beta_vb);
        const tanGamma = tand(virtB1.gamma_p) / cosd(virtB1.alpha_vet);
        const fmax = virtB1.fmax;
        const pvetCosBvb = virtB1.pvet * cosBvb;
        const bv_eff = virtB1.bv_eff;
        const bv = virtB1.bv;

        // Clause 5.2.2 — Contact line endpoints & length at distance fY (Formulae 8–15)
        function evalContactLineY(fY) {
            if (Math.abs(fY) > fmax) {
                return { f: fY, x1: 0, x2: 0, y1: 0, y2: 0, lb0: 0, Clb: 0, lb: 0 };
            }
            let x1, x2, y1, y2;
            if (isStraight) {
                x1 = 0;                                                                             // (8)
                x2 = bv_eff;                                                                        // (9)
                y1 = fY;
                y2 = fY;
            } else {
                const denom = tanGamma + tanBvb;
                const base = fY * cosBvb + tanBvb * (fY * sinBvb + 0.5 * bv_eff);
                if (Math.abs(denom) < 1e-9) {
                    x1 = 0; x2 = bv_eff;
                } else {
                    x1 = clamp((base + 0.5 * (gva + bv_eff * tanGamma)) / denom, 0, bv_eff);        // (10)
                    x2 = clamp((base - 0.5 * (gva - bv_eff * tanGamma)) / denom, 0, bv_eff);        // (11)
                }
                y1 = -x1 * tanBvb + base;                                                           // (12)
                y2 = -x2 * tanBvb + base;
            }
            const lb0 = Math.hypot(x1 - x2, y1 - y2);                                               // (14)
            const Clb = Math.sqrt(Math.max(0, (1 - Math.pow(fY / fmax, 2)) * Math.pow(1 - Math.sqrt(bv_eff / bv), 2))); // (15)
            const lb = lb0 * (1 - Clb);                                                             // (13)
            return { f: fY, x1, x2, y1, y2, lb0, Clb, lb };
        }

        // Clause 7.2 & 7.3 — Power losses P_VZP & Bulk temperature theta_M (Formulae 69–76)
        const arel = gen.arel;
        const P_VZP = (0.00012 * Math.pow(arel, 1.234) + 1.993e-5)
            * Math.pow(Math.max(1e-6, Math.abs(gen.T1)), 1.05)
            * Math.pow(Math.max(1e-6, gen.n1), 0.65)
            * Math.pow(Math.max(0.05, Ra), 0.25)
            * XL;                                                                                   // (69) [kW]

        const ab_V = 0.5 * (geom.dm1 + geom.dm2) * 0.5 * (geom.b1 + geom.b2);                       // (71) [mm^2]

        // Lubrication factor X_S (Formulae 72–73)
        let XS;
        const edEff = lubricationType === 'dip'
            ? (Number.isFinite(ed) && ed > 0 ? Math.min(ed, geom.de2) : 0.2 * geom.de2)
            : 0;
        if (lubricationType === 'injection') {
            XS = 1.2;                                                                               // (72)
        } else {
            const edRatio = clamp(edEff / Math.max(1e-6, geom.de2), 0.01, 1.0);
            XS = clamp(0.8 * Math.pow(edRatio, -D_rot), 0.8, 3.7);                                  // (73)
        }

        // Tip relief factor X_CA (Formulae 74–76)
        const eps_v1 = gva1 / Math.max(1e-6, virtB1.pvet);                                          // (75)
        const eps_v2 = gva2 / Math.max(1e-6, virtB1.pvet);                                          // (75)
        const eps_vmax = Math.max(eps_v1, eps_v2);
        let X_CA = 1.0;
        if (isoGrade <= 5) {
            X_CA = 1.0 + (0.06 + 0.18 * CA_over_Ceff) * eps_vmax + (0.02 + 0.69 * CA_over_Ceff) * eps_vmax * eps_vmax; // (74)
        }                                                                                           // (76)

        // Bulk temperature theta_M (Formula 70)
        const theta_M = thetaOil + 7400 * Math.pow(Math.max(0, P_VZP / Math.max(1e-6, ab_V)), 0.72) * (XS / (1.2 * X_CA)); // (70) [deg C]

        // Clause 6.3 — Oil properties at 38 °C and at bulk temperature theta_M (Formulae 47–60)
        const oil38 = calcOilAtTemp(38, nu40, nu100, rho15);
        const oilM = calcOilAtTemp(theta_M, nu40, nu100, rho15);
        const alpha_pM = calcAlphaP(theta_M, oil38.eta_theta, oil.alphaFamily);                     // (57)–(60)
        const G_mat = 1e6 * alpha_pM * E_prime;                                                     // (56)
        const alpha_th = Math.abs(theta_M - 38) > 1e-3
            ? Math.log(Math.max(1e-9, oil38.eta_theta / Math.max(1e-9, oilM.eta_theta))) / (theta_M - 38)
            : 0.03;                                                                                 // (47)

        // Clause 6.4 — Surface roughness structure factor C_RS (Formulae 65–67)
        const beta_B = Math.abs(virtB1.beta_B);
        const C_RS = 1.0 + Math.pow(0.30 * sind(beta_B), surf.epsilon);                             // (65)

        // Clause 7.4 — Running-in factor X_E (Formulae 79–80) & Driving direction factor X_Q (Formulae 81–86)
        const XE = runIn ? 1.0 : (1.0 + 30.0 * (Ra / Math.max(0.1, virtB1.rho_rel)));              // (79)–(80)
        const eps_f = drivingGear === 'wheel' ? eps_v1 : eps_v2;                                    // (85)–(86)
        const eps_a = drivingGear === 'wheel' ? eps_v2 : eps_v1;
        const epsRatio = eps_f / Math.max(1e-6, eps_a);
        let XQ_star;
        if (epsRatio <= 1.0) XQ_star = 1.0;                                                         // (82)
        else if (epsRatio <= 2.0) XQ_star = 1.4 - 0.4 * epsRatio;                                   // (83)
        else XQ_star = 0.6;                                                                         // (84)
        const XQ = Math.min(1.0, XQ_star + ((1.0 - XQ_star) / 0.4) * Math.min(0.4, arel));          // (81)

        // Clause 6.2 — Constant lengthwise velocities (Formulae 28, 40)
        const vmt1 = gen.vmt1;
        const vmt2 = gen.vmt2;
        const beta_m1 = geom.beta_m1;
        const beta_m2 = geom.beta_m2;
        const alpha_n = virtB1.alpha_n_flank;
        const alpha_vet = virtB1.alpha_vet;

        const w_t1s = vmt1 * sind(beta_m1);                                                         // (28)
        const w_t2s = vmt2 * sind(beta_m2);                                                         // (28)
        const v_gs = vmt1 * cosd(beta_m1) * (tand(beta_m1) - tand(beta_m2));                        // (40)

        // First pass: local geometry, contact stress sigma_H,Y, and local velocities for Y = 0..iSteps
        const points = [];
        let maxSigmaHY = 0;

        for (let Y = 0; Y <= iSteps; Y++) {
            const gY = (-gva2 + ks * gva) + Y * ((1 - 2 * ks) * gva) / iSteps;                      // (4)
            const fmY = (gva2 - 0.5 * gva + gY) * cosBvb;                                           // (5)
            const ftY = fmY + pvetCosBvb;                                                           // (6)
            const frY = fmY - pvetCosBvb;                                                           // (7)

            const cl_m = evalContactLineY(fmY);
            const cl_t = evalContactLineY(ftY);
            const cl_r = evalContactLineY(frY);

            // Local curvature factor X_Y & rho_rel,Y (Formulae 16–17)
            const r1Term = (0.5 * virtB1.dv1 * sind(alpha_vet) + gY) / Math.max(1e-6, 0.5 * virtB1.dvb1);
            const r2Term = (0.5 * virtB1.dv2 * sind(alpha_vet) - gY) / Math.max(1e-6, 0.5 * virtB1.dvb2);
            const XY = tand(alpha_vet) / Math.sqrt(Math.max(1e-9, r1Term * r2Term));                // (17)
            const rho_rel_Y = virtB1.rho_rel / (XY * XY);                                           // (16)

            // Local load sharing factor X_LS,Y (Formulae 18–20)
            const areaStar = cl => {
                if (!cl || cl.lb <= 0 || Math.abs(cl.f) >= fmax) return 0;
                const pStar = Math.max(0, 1 - Math.pow(Math.abs(cl.f) / fmax, eExp));               // (20)
                return 0.25 * Math.PI * pStar * cl.lb;                                              // (19)
            };
            const Am = areaStar(cl_m);
            const At = areaStar(cl_t);
            const Ar = areaStar(cl_r);
            const sumA = At + Am + Ar;
            const X_LS_Y = sumA > 1e-12 ? Math.sqrt(Am / sumA) : 1.0;                               // (18)

            // Local face load factor K_Hbeta,Y (Formulae 21–23)
            let KHbeta_Y = KHbeta;
            if (KHbeta > 1.0001 && cl_m.lb > 1e-9) {
                const dx = 0.5 * bv_eff - 0.5 * (cl_m.x1 + cl_m.x2);
                const dy = (gva2 - 0.5 * gva + gY) - 0.5 * (cl_m.y1 + cl_m.y2);
                const zY = Math.min(0.5 * cl_m.lb, Math.hypot(dx, dy));                             // (22)
                const aExp = 1.0 / (KHbeta - 1.0);                                                  // (23)
                const bY = 2.0 / cl_m.lb;                                                           // (23)
                KHbeta_Y = Math.max(0, KHbeta * (1.0 - Math.pow(clamp(bY * zY, 0, 1), aExp)));      // (21)
            }

            // Local contact stress sigma_H,Y (Formula 25)
            const sigma_H_Y = (cl_m.lb > 1e-9 && rho_rel_Y > 1e-9)
                ? Math.sqrt((Fn * KA * Kv * KHbeta_Y * KHalpha) / (cl_m.lb * rho_rel_Y)) * ZE * X_LS_Y
                : 0;                                                                                // (25)
            if (sigma_H_Y > maxSigmaHY) maxSigmaHY = sigma_H_Y;

            // Local surface velocities (Formulae 29–42)
            const w_t1h_Y = vmt1 * cosd(beta_m1) * (sind(alpha_n) + gY / (0.5 * virtB1.dv1));       // (29)
            const w_t2h_Y = vmt2 * cosd(beta_m2) * (sind(alpha_n) - gY / (0.5 * virtB1.dv2));       // (30)
            const w_t1_Y = Math.hypot(w_t1s, w_t1h_Y);                                              // (31)
            const w_t2_Y = Math.hypot(w_t2s, w_t2h_Y);                                              // (31)

            const omega1_Y = isStraight ? 90 : atand(w_t1h_Y / Math.max(1e-9, Math.abs(w_t1s)));    // (33)–(34)
            const omega2_Y = isStraight ? 90 : atand(w_t2h_Y / Math.max(1e-9, Math.abs(w_t2s)));    // (33)–(34)

            const w_t_vert1_Y = w_t1_Y * sind(beta_B + Math.abs(omega1_Y));                         // (32)
            const w_t_vert2_Y = w_t2_Y * sind(beta_B + Math.abs(omega2_Y));                         // (32)
            const v_S_vert_Y = w_t_vert1_Y + w_t_vert2_Y;                                           // (38)

            const v_gh_Y = 2.0 * vmt1 * gY * (1.0 / virtB1.dv1 + 1.0 / virtB1.dv2);                 // (41)
            const v_g_Y = Math.hypot(v_gh_Y, v_gs);                                                 // (39)
            const s_x_Y = v_g_Y / Math.max(1e-9, v_S_vert_Y);                                       // (42)

            points.push({
                Y, gY, fmY, ftY, frY,
                lbmY: cl_m.lb, lbtY: cl_t.lb, lbrY: cl_r.lb,
                XY, rho_rel_Y, X_LS_Y, KHbeta_Y, sigma_H_Y,
                w_t1h_Y, w_t2h_Y, w_t1_Y, w_t2_Y,
                w_t_vert1_Y, w_t_vert2_Y, v_S_vert_Y,
                v_gh_Y, v_gs, v_g_Y, s_x_Y
            });
        }

        // Clause 8 — Permissible contact temperature base values (Formulae 87–99)
        const T1T = Number.isFinite(T1T_override) && T1T_override > 0
            ? T1T_override
            : (FZG_LOAD_STAGES[clamp(Math.round(fzgLoadStage), 1, 12)] || 534.5);

        let theta_SDIN;
        if (fzgTest === 'direct' && Number.isFinite(thetaSDIN_override)) {
            theta_SDIN = thetaSDIN_override;
        } else if (fzgTest === 'A10/16,6R/90') {
            theta_SDIN = 90 + 0.3 * XL * T1T + 3.2 * XL * XWrelT * Math.pow(T1T, 0.83);             // (88)
        } else if (fzgTest === 'S-A10/16,6R/90') {
            theta_SDIN = 90 + 0.3 * XL * T1T + 6.4 * XL * XWrelT * Math.pow(T1T, 0.83);             // (89)
        } else if (fzgTest === 'hypoid') {
            theta_SDIN = 90 + 0.2 * XL * T1T + 2.75 * XL * XWrelT * Math.pow(T1T, 0.83);            // (90)
        } else {
            // Default: FZG A/8,3/90 (ISO 14635-1) — Formula (87)
            theta_SDIN = 80 + 0.23 * XL * T1T + 1.4 * XL * XWrelT * Math.pow(T1T, 0.83) * Math.pow(100 / Math.max(5, nu40), 0.02);
        }

        // Temperature factor X_T (Formulae 97–99)
        const a_ref = 91.5;                                                                         // (98) [mm]
        const theta_Oil_ref = 90.0;                                                                 // (99) [deg C]
        const X_T = 0.45 * (thetaOil / theta_Oil_ref) * (XS / 1.0)
            * Math.pow(Math.exp((2.0 * a_ref) / Math.max(1e-6, geom.dm1 + geom.dm2)), 0.8);         // (97)

        // Permissible temperature theta_SC (Formulae 93–96)
        const theta_SC = X_T <= 1.0
            ? theta_SDIN + (X_T - 1.0) * C_Tn                                                       // (93)
            : theta_SDIN + (X_T - 1.0) * C_Th;                                                      // (94)

        // Second pass: sigma_H,mod,Y, b_H,Y, EHL film lambda_z,Y, friction mu_Y, flash temp theta_fl,Y, safety S_S,Y
        let maxThetaFl = 0;
        let maxThetaC = theta_M;
        let maxThetaC_Y = 0;
        let minSS = Infinity;
        let minSS_Y = 0;
        let minThetaS = Infinity;
        let sumMu = 0;

        for (const pt of points) {
            // Local modified contact stress & Hertzian half-width (Formulae 24, 26)
            pt.sigma_H_mod_Y = pt.sigma_H_Y + (eExp / 6.0 + 0.25) * maxSigmaHY * Math.pow(Math.abs(pt.gY) / gva_max, 4); // (24)
            pt.b_H_Y = 4.0 * pt.rho_rel_Y * (pt.sigma_H_mod_Y / E_prime);                           // (26) [mm]

            // Local EHL film thickness lambda_z,Y (Formulae 43–46, 55, 61–62)
            const U_Y = (oilM.eta_theta * pt.v_S_vert_Y) / Math.max(1e-9, 2000.0 * pt.rho_rel_Y * E_prime); // (61)
            const W_Y = (2.0 * Math.PI * pt.sigma_H_mod_Y * pt.sigma_H_mod_Y) / (E_prime * E_prime); // (62)
            const h0_prime_Y = 1.95e3 * pt.rho_rel_Y * Math.pow(Math.max(1e-9, G_mat), 0.73)
                * Math.pow(Math.max(1e-18, U_Y), 0.73)
                * Math.pow(Math.max(1e-18, W_Y), -0.09);                                            // (55) [um]
            const L_Y = (oilM.eta_theta * alpha_th * pt.v_S_vert_Y * pt.v_S_vert_Y) / (4.0 * oil.lambdaOil); // (46) (0.001 * eta_mPas = eta_Pas)
            const C_th_Y = 3.94 / (3.94 + Math.pow(Math.max(0, L_Y), 0.62));                        // (45)
            const h0_Y = h0_prime_Y * C_th_Y * 1.05 * Math.exp(-0.16 * Rz);                         // (44) [um]
            const lambda_z_Y = h0_Y / Math.max(0.05, Rz);                                           // (43)

            // Local coefficient of friction mu_Y (Formula 63)
            const mu_Y = (pt.s_x_Y > 1e-12 && pt.sigma_H_mod_Y > 1e-6)
                ? 0.036 * Math.pow(pt.sigma_H_mod_Y, 0.10)
                    * Math.pow(Math.max(1e-6, pt.v_S_vert_Y), -0.2)
                    * Math.pow(pt.s_x_Y, 0.05)
                    * Math.pow(Math.max(1e-9, lambda_z_Y), -0.10)
                    * XL * C_RS
                : 0;                                                                                // (63)

            // Local flash temperature theta_fl,Y & contact temperature theta_C,Y (Formulae 68, 77)
            const denomThermal = BM1 * Math.sqrt(Math.max(1e-9, pt.w_t_vert1_Y)) + BM2 * Math.sqrt(Math.max(1e-9, pt.w_t_vert2_Y));
            const sqrtTerm = Math.sqrt(Math.max(0, (8.0 * pt.rho_rel_Y * pt.sigma_H_mod_Y) / (1000.0 * E_prime)));
            const theta_fl_Y = (Math.sqrt(Math.PI) / 2.0) * mu_Y * pt.sigma_H_mod_Y
                * ((pt.v_g_Y * 1e6) / Math.max(1e-9, denomThermal))
                * sqrtTerm * (XE / Math.max(1e-6, XQ));                                             // (77) [K]
            const theta_C_Y = theta_M + theta_fl_Y;                                                 // (68) [deg C]

            // Contact exposure time t_C,Y & local permissible temperature theta_S,Y (Formulae 100–102)
            const t_C1_Y = (2.0 * pt.b_H_Y / Math.max(1e-9, pt.w_t_vert1_Y)) * 1000.0;              // (102) [us]
            const t_C2_Y = (2.0 * pt.b_H_Y / Math.max(1e-9, pt.w_t_vert2_Y)) * 1000.0;              // (102) [us]
            const t_C_Y = Math.max(t_C1_Y, t_C2_Y);                                                 // (102) [us]
            const theta_S_Y = t_C_Y >= t_K ? theta_SC : (theta_SC + C_S * (t_K - t_C_Y));           // (100)–(101)

            // Local scuffing safety factor S_S,Y (Formula 103)
            const denomSS = theta_C_Y - thetaOil;
            const S_S_Y = denomSS > 1e-6 ? (theta_S_Y - thetaOil) / denomSS : 99.9;                 // (103)

            pt.h0_Y = h0_Y;
            pt.lambda_z_Y = lambda_z_Y;
            pt.mu_Y = mu_Y;
            pt.theta_fl_Y = theta_fl_Y;
            pt.theta_C_Y = theta_C_Y;
            pt.t_C_Y = t_C_Y;
            pt.theta_S_Y = theta_S_Y;
            pt.S_S_Y = S_S_Y;

            sumMu += mu_Y;
            if (theta_fl_Y > maxThetaFl) maxThetaFl = theta_fl_Y;
            if (theta_C_Y > maxThetaC) {
                maxThetaC = theta_C_Y;
                maxThetaC_Y = pt.Y;
            }
            if (S_S_Y < minSS) {
                minSS = S_S_Y;
                minSS_Y = pt.Y;
            }
            if (theta_S_Y < minThetaS) minThetaS = theta_S_Y;
        }

        const mu_m = points.length > 0 ? sumMu / points.length : 0;

        return {
            // Headline results
            S_S: minSS,
            S_S_Y_idx: minSS_Y,
            theta_M,
            theta_fl_max: maxThetaFl,
            theta_C_max: maxThetaC,
            theta_C_max_Y_idx: maxThetaC_Y,
            theta_SDIN,
            theta_SC,
            theta_S_min: minThetaS,
            theta_Oil: thetaOil,

            // Key intermediate factors
            X_T,
            X_S: XS,
            X_CA,
            X_L: XL,
            X_W: XW,
            X_WrelT: XWrelT,
            X_E: XE,
            X_Q: XQ,
            C_RS,
            T1T,
            fzgTest,
            fzgLoadStage,
            mu_m,
            P_VZP,
            ab_V,
            BM1,
            BM2,
            E_prime,
            Ra,
            Rz,
            nu_M: oilM.nu_theta,
            eta_M_mPas: oilM.eta_mPas,
            rho_M: oilM.rho_theta,
            gva1, gva2, gva, gva_max,
            eExp,
            edEff,
            points
        };
    }

    const ISO10300_20 = {
        CROWNING_EXPONENTS,
        OIL_TYPES,
        LUBRICATION_TYPES,
        SURFACE_FINISH_TYPES,
        FZG_LOAD_STAGES,
        FZG_TEST_METHODS,
        STRUCTURE_FACTORS,
        estimateNu100,
        estimateRho15,
        calcOilAtTemp,
        calcAlphaP,
        getThermalContactCoeff,
        calculateScuffing
    };

    if (typeof module !== 'undefined' && module.exports) {
        module.exports = ISO10300_20;
    }
    root.ISO10300_20 = ISO10300_20;
})(typeof window !== 'undefined' ? window : globalThis);
