/**
 * ISO-22849.js — Design Recommendations, Blank Tolerances, Backlash/Shimming,
 * Analytical Mesh Efficiency, Lubrication, and Validation Engine per ISO/TR 22849:2011.
 *
 * Canonical units: lengths in mm, angles in degrees, power in kW, torque in Nm,
 * speed in rpm, velocity in m/s, viscosity in cSt (mm^2/s), flow in L/min.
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
     * Table 5 — Suggested Outer Normal Backlash jen [mm]
     * ========================================================================= */
    const BACKLASH_TABLE_5 = [
        { max: 1.25, g25: [0.03, 0.05], g611: [0.05, 0.08] },
        { max: 1.50, g25: [0.03, 0.05], g611: [0.05, 0.10] },
        { max: 2.00, g25: [0.05, 0.10], g611: [0.08, 0.13] },
        { max: 2.50, g25: [0.05, 0.10], g611: [0.08, 0.13] },
        { max: 3.00, g25: [0.08, 0.13], g611: [0.10, 0.20] },
        { max: 4.00, g25: [0.10, 0.15], g611: [0.13, 0.25] },
        { max: 5.00, g25: [0.13, 0.18], g611: [0.15, 0.33] },
        { max: 6.00, g25: [0.15, 0.20], g611: [0.20, 0.41] },
        { max: 7.00, g25: [0.20, 0.28], g611: [0.25, 0.46] },
        { max: 10.0, g25: [0.25, 0.33], g611: [0.33, 0.56] },
        { max: 12.0, g25: [0.30, 0.41], g611: [0.41, 0.66] },
        { max: 16.0, g25: [0.38, 0.51], g611: [0.51, 0.81] },
        { max: 20.0, g25: [0.51, 0.66], g611: [0.69, 1.07] },
        { max: Infinity, g25: [0.61, 0.76], g611: [0.81, 1.17] }
    ];

    function getSuggestedBacklash(met2, isoGrade = 6, alpha_n = 20, beta_e2 = 0) {
        const row = BACKLASH_TABLE_5.find(r => met2 <= r.max) || BACKLASH_TABLE_5[BACKLASH_TABLE_5.length - 1];
        const [jenMin, jenMax] = isoGrade <= 5 ? row.g25 : row.g611;
        const factor = 1 / Math.max(0.1, cosd(alpha_n) * cosd(beta_e2));
        return {
            jenMin, jenMax,
            jetMin: jenMin * factor,
            jetMax: jenMax * factor
        };
    }

    /**
     * Equations 6–10 — Axial Shimming for Backlash Adjustment
     * Given a desired backlash change deltaJ (mm), computes pinion/wheel split & axial shims.
     * Also returns sensitivity (mm of backlash change per 0.1 mm axial shim of pinion/wheel).
     */
    function calculateAxialShimming(geom, deltaJ = 0.05) {
        const td1 = tand(geom.delta1);
        const td2 = tand(geom.delta2);
        const sumTd = td1 + td2;
        const dj1 = (deltaJ * td1) / sumTd;                                                         // (7)
        const dj2 = (deltaJ * td2) / sumTd;                                                         // (8)
        const da1 = dj1 / (2 * tand(geom.alpha_n) * sind(geom.delta1));                             // (9)
        const da2 = dj2 / (2 * tand(geom.alpha_n) * sind(geom.delta2));                             // (10)

        // Sensitivity: backlash change per +0.10 mm axial shift away from crossing point
        const djPer01Pinion = 0.1 * 2 * tand(geom.alpha_n) * sind(geom.delta1);
        const djPer01Wheel = 0.1 * 2 * tand(geom.alpha_n) * sind(geom.delta2);

        return { deltaJ, dj1, dj2, da1, da2, djPer01Pinion, djPer01Wheel };
    }

    /**
     * Tables 2, 3, 4, 7 — Blank & Mounting Tolerances
     */
    function getBlankAndMountingTolerances(geom, isoGrade = 6, bore1 = 25, bore2 = 60) {
        const m = geom.mmn;
        let faceAngleDistTol, backAngleDistTol;
        if (m <= 0.3) { faceAngleDistTol = '+0.00 / -0.03'; backAngleDistTol = '±0.03'; }
        else if (m <= 0.5) { faceAngleDistTol = '+0.00 / -0.08'; backAngleDistTol = '±0.05'; }
        else if (m <= 1.25) { faceAngleDistTol = '+0.00 / -0.10'; backAngleDistTol = '±0.08'; }
        else if (m < 10) { faceAngleDistTol = '+0.00 / -0.10'; backAngleDistTol = '±0.10'; }
        else { faceAngleDistTol = '+0.00 / -0.13'; backAngleDistTol = '±0.13'; }

        function boreTol(d) {
            if (isoGrade <= 3) {
                if (d <= 25) return '+0.005 / -0';
                if (d <= 100) return '+0.008 / -0';
                return '+0.013 / -0';
            }
            if (isoGrade <= 5) {
                if (d <= 100) return '+0.013 / -0';
                if (d <= 500) return '+0.025 / -0';
                return '+0.050 / -0';
            }
            if (d <= 100) return '+0.030 / -0';
            if (d <= 250) return '+0.050 / -0';
            if (d <= 500) return '+0.080 / -0';
            return '+0.100 / -0';
        }

        const blankRunout = m <= 5 ? 0.03 : (m <= 10 ? 0.05 : 0.07);
        const axisPosTol = geom.de2 <= 300 ? 0.03 : (geom.de2 <= 600 ? 0.05 : 0.08);
        const minBacking1 = Math.max(geom.he1, 3.5 * geom.mmn);
        const minBacking2 = Math.max(geom.he2, 3.5 * geom.mmn);

        return {
            faceAngleDistTol,
            backAngleDistTol,
            boreTol1: boreTol(bore1),
            boreTol2: boreTol(bore2),
            blankRunout,
            axisPosTol,
            shaftAngleTol: "+0° 2' / -0° 0'",
            maxAxisSeparation: 0.08,
            maxPinionAxialDefl: 0.08,
            maxWheelAxialDefl: geom.u <= 1.15 ? 0.08 : 0.25,
            minBacking1,
            minBacking2,
            recommendBoltedRing: geom.de2 > 180
        };
    }

    /**
     * Clause 6 — Analytical Mesh Efficiency & Lubrication Model (Eqs. 11–44, Table 8)
     */
    function calculateEfficiencyAndLubrication(geom, {
        n1 = 1500,
        T1 = 200,
        nuOperating = 40,   // operating kinematic viscosity [cSt = mm^2/s]
        dipFactor = 0.25    // fg in [0, 1] for churning loss
    } = {}) {
        const n2 = n1 / geom.u;
        const P_in = (T1 * n1) / 9549.2966;                                                         // kW
        const vet2 = (geom.de2 * n2) / 19098.593;                                                   // m/s at outer end
        const vmt2 = (geom.dm2 * n2) / 19098.593;

        // Virtual diameters (Eqs. 12-17)
        const dv1 = 2 * geom.Rm1 * tand(geom.delta1);
        const dv2 = 2 * geom.Rm2 * tand(geom.delta2);
        const dva1 = dv1 + 2 * geom.ham1;
        const dva2 = dv2 + 2 * geom.ham2;
        const beta_v = 0.5 * (geom.beta_m1 + geom.beta_m2);
        const alpha_vt = atand(tand(geom.alpha_n) / cosd(beta_v));
        const alpha_vat1 = acosd((dv1 * cosd(alpha_vt)) / dva1);
        const alpha_vat2 = acosd((dv2 * cosd(alpha_vt)) / dva2);
        const da_t1 = alpha_vat1 - alpha_vt;
        const da_t2 = alpha_vat2 - alpha_vt;
        const av = 0.5 * (dv1 + dv2);
        const R2 = Math.sqrt(Math.pow(dva1 / 2, 2) + av * av - dva1 * av * cosd(da_t1));            // (25)
        const sinTheta2 = ((dva1 / 2) * sind(da_t1)) / Math.max(R2, 1e-6);                          // (26)

        // Friction coefficient mu_m (Eqs. 37-38)
        const K_raw = (1000 * Math.abs(T1) * (geom.inputs.z1 + geom.inputs.z2))
            / Math.max(1e-6, 2 * geom.b2 * Math.pow(dv1 / 2, 2) * geom.inputs.z2);                  // (38)
        const K_clamped = clamp(K_raw, 1.4, 14.0);
        const vet_clamped = clamp(vet2, 2.0, 25.0);
        const nu_clamped = Math.max(5.0, nuOperating);
        const mu_m = (Math.pow(nu_clamped, -0.223) * Math.pow(K_clamped, -0.40))
            / (3.239 * Math.pow(vet_clamped, 0.70));                                                // (37)

        // Profile sliding efficiency (Eq. 28)
        const eta_ffp = 1 - mu_m * (
            geom.ham2 * (dva2 / 2) * sind(da_t2) + geom.ham1 * R2 * sinTheta2
        ) / Math.max(1e-6, dv2 * (geom.ham2 + geom.ham1));

        // Hypoid lengthwise sliding efficiency (Eq. 36)
        const isHypoid = Math.abs(geom.inputs.a) > 1e-6;
        const eta_ffl = isHypoid
            ? (1 + (mu_m * tand(geom.beta_m2)) / cosd(geom.alpha_n)) / (1 + (mu_m * tand(geom.beta_m1)) / cosd(geom.alpha_n))
            : 1.0;

        // Churning / windage losses (Eqs. 39-43)
        const Ag = 0.2;
        const fg = clamp(dipFactor, 0, 1);
        const Rf = Math.max(1.0, 7.93 - 4.648 / Math.max(0.7, geom.mmt2));                          // (39)
        const betaEff1 = Math.max(10, Math.abs(geom.beta_m1));
        const betaEff2 = Math.max(10, Math.abs(geom.beta_m2));

        const P_sides1 = (1.474 * fg * nu_clamped * Math.pow(n1, 3) * Math.pow(geom.dm1, 5.7)) / (Ag * 1e26);
        const P_sides2 = (1.474 * fg * nu_clamped * Math.pow(n2, 3) * Math.pow(geom.dm2, 5.7)) / (Ag * 1e26);
        const P_teeth1 = (7.37 * fg * nu_clamped * Math.pow(n1, 3) * Math.pow(geom.dm1, 4.7) * geom.b1 * (Rf / Math.sqrt(tand(betaEff1)))) / (Ag * 1e26);
        const P_teeth2 = (7.37 * fg * nu_clamped * Math.pow(n2, 3) * Math.pow(geom.dm2, 4.7) * geom.b2 * (Rf / Math.sqrt(tand(betaEff2)))) / (Ag * 1e26);
        const P_churn = P_sides1 + P_sides2 + P_teeth1 + P_teeth2;
        const eta_ffc = P_in > 1e-6 ? Math.max(0.5, 1 - P_churn / P_in) : 1.0;                      // (43)

        // Total mesh efficiency % (Eq. 11)
        const eta_ff = clamp(100 * (eta_ffp + eta_ffl + eta_ffc - 2.0), 0, 100);
        const P_loss_profile = P_in * (1 - eta_ffp);
        const P_loss_lengthwise = P_in * (1 - eta_ffl);
        const P_loss_churn = P_in * (1 - eta_ffc);
        const P_loss_total = P_in * (1 - eta_ff / 100);

        // Oil viscosity selection at 40 °C (Eq. 44) & Table 8 lubrication
        const nuK40 = 35.56 / Math.sqrt(Math.max(2.5, vet2));                                       // (44)
        const minOilFlowLpm = 0.08 * geom.b2;
        const minJets = Math.max(1, Math.ceil(geom.b2 / 25));
        let lubeMethod, jetLocation;
        if (vet2 <= 15) {
            lubeMethod = 'Splash lubrication adequate';
            jetLocation = 'None required (dip or mist)';
        } else if (vet2 <= 25) {
            lubeMethod = 'Forced jet recommended (or baffled splash)';
            jetLocation = 'Into mesh (lubrication primary, cooling secondary)';
        } else if (vet2 <= 60) {
            lubeMethod = 'Forced jet mandatory';
            jetLocation = 'Out-of-mesh or into mesh (cooling primary)';
        } else {
            lubeMethod = 'High-speed precision jet + scavenging';
            jetLocation = 'Out-of-mesh cooling jets + into-mesh lube jet';
        }

        return {
            P_in, P_out: Math.max(0, P_in - P_loss_total),
            P_loss_profile, P_loss_lengthwise, P_loss_churn, P_loss_total,
            eta_ffp: eta_ffp * 100,
            eta_ffl: eta_ffl * 100,
            eta_ffc: eta_ffc * 100,
            eta_ff,
            mu_m, K_raw, vet2, vmt2,
            nuK40, minOilFlowLpm, minJets, lubeMethod, jetLocation
        };
    }

    /**
     * Centralized Design Warning & Validation Engine (ISO 23509 + ISO 10300 + ISO/TR 22849)
     */
    function evaluateDesignWarnings(geom, rating = null, tol = null) {
        const warnings = [];
        const add = (severity, code, message) => warnings.push({ severity, code, message });

        if (!geom.pitchCones.converged) {
            add('error', 'ISO 23509:2016 Cl. 6', `Pitch cone solver (Method ${geom.inputs.method}) did not fully converge (residual ${(geom.pitchCones.residual * 100).toFixed(2)}%). Check offset, spiral angle, and cutter radius.`);
        }
        if (!geom.undercut.pinionOk) {
            add('error', 'ISO 23509:2016 Cl. 8.1', `Pinion undercut detected (xhm1 = ${geom.xhm1.toFixed(3)} ≤ xhm,min). Increase profile shift xhm1 or tooth count z1.`);
        }
        if (!geom.undercut.wheelOk) {
            add('error', 'ISO 23509:2016 Cl. 8.2', `Wheel undercut detected (xhm1 = ${geom.xhm1.toFixed(3)} ≥ xhm,max). Reduce profile shift xhm1.`);
        }
        if (geom.bOverRe > 0.30) {
            add('warn', 'ISO 23509:2016 Annex B', `Face width ratio b2 / Re2 = ${geom.bOverRe.toFixed(3)} exceeds recommended maximum 0.30.`);
        }
        if (geom.bOverMmn > 13.0) {
            add('warn', 'ISO 10300-1:2014 Cl. 1', `Face width b2 / mmn = ${geom.bOverMmn.toFixed(2)} exceeds 13; confirm load distribution by experience or LTCA.`);
        }
        if (0.5 * (Math.abs(geom.beta_m1) + Math.abs(geom.beta_m2)) > 45) {
            add('warn', 'ISO 10300-1:2014 Cl. 1', `Mean spiral angle ${(0.5 * (geom.beta_m1 + geom.beta_m2)).toFixed(1)}° exceeds 45°; confirm rating by experience.`);
        }
        if (geom.alpha_eD > 30 || geom.alpha_eC > 30) {
            add('warn', 'ISO 10300-1:2014 Cl. 1', `Effective pressure angle exceeds 30° (αeD=${geom.alpha_eD.toFixed(1)}°, αeC=${geom.alpha_eC.toFixed(1)}°).`);
        }
        if (geom.hi1 < 0.4 * geom.he1 || geom.hi2 < 0.4 * geom.he2) {
            add('warn', 'ISO 23509:2016 Cl. 7.7', `Very steep depth taper: toe depth is less than 40% of heel depth. Check tooth tip width at toe.`);
        }

        // Root Fillet & Tip-to-Root Interference checks (Stadtfeld / Gleason Dimension Sheet)
        if (geom.rootFillet) {
            [['Pinion', geom.rootFillet.pinion], ['Wheel', geom.rootFillet.wheel]].forEach(([label, rf]) => {
                if (!rf.cutterLimitOk) {
                    add('error', 'Root Fillet (Cutter)', `${label} blade edge radius ρa0 = ${rf.rho_a0.toFixed(3)} mm exceeds max cutter radius WROW_max = ${rf.maxRadiusCutter.toFixed(3)} mm (risk of Gothic-arc root notch).`);
                }
                if (!rf.interferenceOk) {
                    add('error', 'Root Interference', `${label} tip-to-root fillet interference: ρa0 = ${rf.rho_a0.toFixed(3)} mm exceeds interference limit ${rf.maxRadiusInterference.toFixed(3)} mm (fillet intrudes into active working depth). Reduce ρa0 or add tip relief.`);
                }
                if (!rf.clearanceOk) {
                    add('warn', 'Root Clearance', `${label} top-root clearance c_min = ${rf.minClearance.toFixed(3)} mm < blade edge radius ρa0 = ${rf.rho_a0.toFixed(3)} mm. Risk of interference under load deflections unless tip relief is applied.`);
                }
            });
        }

        if (rating && rating.b1) {
            const eva = rating.b1.virtual.eps_valpha;
            if (eva >= 2.0) {
                add('warn', 'ISO 10300-1:2014 Cl. 1', `Virtual transverse contact ratio εvα = ${eva.toFixed(3)} ≥ 2.0 (outside ISO 10300-1:2014 scope).`);
            }
            if (eva < 1.05) {
                add('warn', 'ISO 10300-1:2014', `Low virtual transverse contact ratio εvα = ${eva.toFixed(3)}.`);
            }
            const sfMin = (geom.inputs.gearType === 'straight' || Math.abs(geom.beta_m2) <= 5) ? 1.5 : 1.3;
            const shMin = 1.0;
            const minSH = Math.min(rating.b1.pitting.SH1, rating.b1.pitting.SH2);
            const minSF = Math.min(rating.b1.bending.SF1, rating.b1.bending.SF2);
            if (minSH < shMin) {
                add('error', 'ISO 10300-2:2014', `Pitting safety factor (Method B1) SH = ${minSH.toFixed(2)} < ${shMin.toFixed(1)} recommended minimum.`);
            }
            if (minSF < sfMin) {
                add('error', 'ISO 10300-3:2014', `Bending safety factor (Method B1) SF = ${minSF.toFixed(2)} < ${sfMin.toFixed(1)} recommended minimum.`);
            }
        }
        if (rating && rating.scuffing) {
            const ss = rating.scuffing.S_S;
            if (ss < 1.0) {
                add('error', 'ISO/TS 10300-20:2021', `Scuffing safety factor S_S = ${ss.toFixed(2)} < 1.0 (θ_C,max = ${rating.scuffing.theta_C_max.toFixed(0)} °C ≥ θ_S = ${rating.scuffing.theta_S_min.toFixed(0)} °C). High scuffing risk.`);
            } else if (ss < 1.5) {
                add('warn', 'ISO/TS 10300-20:2021', `Marginal scuffing safety factor S_S = ${ss.toFixed(2)} (< 1.5 recommended). Consider higher EP oil, lower oil temperature, or injection cooling.`);
            }
        }

        if (tol) {
            tol.pinion.outOfRange.forEach(msg => add('info', 'ISO 17485:2006', `Pinion: ${msg}`));
            tol.wheel.outOfRange.forEach(msg => add('info', 'ISO 17485:2006', `Wheel: ${msg}`));
        }

        if (warnings.length === 0) {
            add('ok', 'All Standards', 'Geometry, undercut, ISO 17485:2006 bounds, and ISO 10300:2014 safety checks all pass.');
        }

        return warnings;
    }

    const ISO22849 = {
        BACKLASH_TABLE_5,
        getSuggestedBacklash,
        calculateAxialShimming,
        getBlankAndMountingTolerances,
        calculateEfficiencyAndLubrication,
        evaluateDesignWarnings
    };

    if (typeof module !== 'undefined' && module.exports) {
        module.exports = ISO22849;
    }
    root.ISO22849 = ISO22849;
})(typeof window !== 'undefined' ? window : globalThis);
