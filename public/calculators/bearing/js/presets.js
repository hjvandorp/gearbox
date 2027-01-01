/**
 * presets.js — Standard representative bearing presets across all 4 ISO bearing classes.
 * All dimensions in canonical SI Metric (mm, deg, MPa).
 */
(function (root) {
    'use strict';

    const PRESETS = {
        dgbb_6208: {
            name: '6208 — Deep Groove Ball Bearing',
            bearingClass: 'radial_ball',
            subtype: 'deep_groove',
            arrangement: 'single',
            d: 40, D: 80, B: 18,
            Dw: 11.906, Dwe: 11.906, Lwe: 12, Dpw: 60,
            Z: 9, i: 1, tandemN: 2, alphaDeg: 0,
            fi: 0.515, fe: 0.525, clearanceMm: 0.015,
            E: 207000, nu: 0.3, bmOverride: '',
            rollerProfile: 'log_crb', ns: 31, customDropUm: 10,
            quickFr: 5000, quickFa: 1200, quickSpeed: 1500
        },
        acbb_7208b: {
            name: '7208 B — 40° Angular Contact Ball Bearing',
            bearingClass: 'radial_ball',
            subtype: 'angular_contact',
            arrangement: 'single',
            d: 40, D: 80, B: 18,
            Dw: 12.7, Dwe: 12.7, Lwe: 12, Dpw: 60,
            Z: 13, i: 1, tandemN: 2, alphaDeg: 40,
            fi: 0.515, fe: 0.525, clearanceMm: 0,
            E: 207000, nu: 0.3, bmOverride: '',
            rollerProfile: 'log_crb', ns: 31, customDropUm: 10,
            quickFr: 6000, quickFa: 4500, quickSpeed: 1800
        },
        acbb_7208b_db: {
            name: '7208 B DB — Matched Back-to-Back ACBB Pair',
            bearingClass: 'radial_ball',
            subtype: 'angular_contact',
            arrangement: 'db_df',
            d: 40, D: 80, B: 36,
            Dw: 12.7, Dwe: 12.7, Lwe: 12, Dpw: 60,
            Z: 13, i: 2, tandemN: 2, alphaDeg: 40,
            fi: 0.515, fe: 0.525, clearanceMm: 0,
            E: 207000, nu: 0.3, bmOverride: '',
            rollerProfile: 'log_crb', ns: 31, customDropUm: 10,
            quickFr: 10000, quickFa: 6000, quickSpeed: 1800
        },
        sabb_2208: {
            name: '2208 — Double-Row Self-Aligning Ball Bearing',
            bearingClass: 'radial_ball',
            subtype: 'self_aligning',
            arrangement: 'double',
            d: 40, D: 80, B: 23,
            Dw: 10.319, Dwe: 10.319, Lwe: 10, Dpw: 60,
            Z: 16, i: 2, tandemN: 2, alphaDeg: 12.5,
            fi: 0.53, fe: 3.48, clearanceMm: 0.02,
            E: 207000, nu: 0.3, bmOverride: '',
            rollerProfile: 'log_crb', ns: 31, customDropUm: 10,
            quickFr: 4500, quickFa: 600, quickSpeed: 1200
        },
        crb_nu208: {
            name: 'NU 208 — Cylindrical Roller Bearing',
            bearingClass: 'radial_roller',
            subtype: 'cylindrical',
            arrangement: 'single',
            d: 40, D: 80, B: 18,
            Dw: 11, Dwe: 11.0, Lwe: 11.5, Dpw: 60,
            Z: 14, i: 1, tandemN: 2, alphaDeg: 0,
            fi: 0.52, fe: 0.53, clearanceMm: 0.03,
            E: 207000, nu: 0.3, bmOverride: '',
            rollerProfile: 'log_crb', ns: 31, customDropUm: 10,
            quickFr: 12000, quickFa: 0, quickSpeed: 1500
        },
        trb_30208: {
            name: '30208 — Single-Row Tapered Roller Bearing',
            bearingClass: 'radial_roller',
            subtype: 'tapered',
            arrangement: 'single',
            d: 40, D: 80, B: 19.75,
            Dw: 10.1, Dwe: 10.1, Lwe: 13.0, Dpw: 60.5,
            Z: 17, i: 1, tandemN: 2, alphaDeg: 14.3,
            fi: 0.52, fe: 0.53, clearanceMm: 0,
            E: 207000, nu: 0.3, bmOverride: '',
            rollerProfile: 'log_trb', ns: 31, customDropUm: 10,
            quickFr: 14000, quickFa: 4000, quickSpeed: 1200
        },
        srb_22210: {
            name: '22210 — Double-Row Spherical Roller Bearing',
            bearingClass: 'radial_roller',
            subtype: 'spherical',
            arrangement: 'double',
            d: 50, D: 90, B: 23,
            Dw: 10.5, Dwe: 10.5, Lwe: 8.2, Dpw: 70,
            Z: 18, i: 2, tandemN: 2, alphaDeg: 10.2,
            fi: 0.52, fe: 0.53, clearanceMm: 0.04,
            E: 207000, nu: 0.3, bmOverride: '',
            rollerProfile: 'spherical_crown', ns: 31, customDropUm: 10,
            quickFr: 22000, quickFa: 3500, quickSpeed: 1000
        },
        tbb_51208: {
            name: '51208 — Single-Direction Thrust Ball Bearing (90°)',
            bearingClass: 'thrust_ball',
            subtype: 'thrust_ball',
            arrangement: 'single_direction',
            d: 40, D: 68, B: 19,
            Dw: 9.525, Dwe: 9.525, Lwe: 9.5, Dpw: 54,
            Z: 15, i: 1, tandemN: 2, alphaDeg: 90,
            fi: 0.54, fe: 0.54, clearanceMm: 0,
            E: 207000, nu: 0.3, bmOverride: '',
            rollerProfile: 'log_crb', ns: 31, customDropUm: 10,
            quickFr: 0, quickFa: 8000, quickSpeed: 1000
        },
        tsrb_29412: {
            name: '29412 — Spherical Thrust Roller Bearing (50°)',
            bearingClass: 'thrust_roller',
            subtype: 'spherical',
            arrangement: 'single_direction',
            d: 60, D: 130, B: 42,
            Dw: 17.5, Dwe: 17.5, Lwe: 22.0, Dpw: 98,
            Z: 14, i: 1, tandemN: 2, alphaDeg: 50,
            fi: 0.54, fe: 0.54, clearanceMm: 0,
            E: 207000, nu: 0.3, bmOverride: '',
            rollerProfile: 'spherical_crown', ns: 31, customDropUm: 10,
            quickFr: 10000, quickFa: 60000, quickSpeed: 600
        }
    };

    root.BearingPresets = PRESETS;
})(typeof window !== 'undefined' ? window : globalThis);
