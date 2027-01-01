/**
 * materials.js — Standalone ISO 6336-5:2016 Material Database for ISO 10300 Bevel Gear Rating.
 *
 * Supplies sigma_H_lim, sigma_F_lim (MPa), elastic modulus E (MPa), Poisson's ratio nu,
 * density rho (kg/dm^3), ISO 10300 material class (Eh, V, IF, NT, NV, St, GG, GGG, GTS),
 * slip-layer thickness rho_prime (mm) for Y_delta_relT, and default Method B2 bridge factors (ZA, YA).
 */
(function (root) {
    'use strict';

    const MATERIALS = {
        Eh: {
            id: 'Eh',
            name: 'Case-Hardened Wrought Steel (Eh)',
            materialClass: 'Eh',
            hardnessUnit: 'HV',
            defaultHardness: 700,
            E: 206000, nu: 0.30, rho: 7.85,
            rhoPrime: 0.0030, ZA: 0.967, YA: 1.075,
            contact: {
                ML: [{ A: 0, B: 1300, min: 600, max: 800 }],
                MQ: [{ A: 0, B: 1500, min: 660, max: 800 }],
                ME: [{ A: 0, B: 1650, min: 660, max: 800 }]
            },
            bending: {
                ML: [{ A: 0, B: 312, min: 600, max: 800 }],
                MQ: [{ A: 0, B: 461, min: 660, max: 800 }],
                ME: [{ A: 0, B: 525, min: 660, max: 800 }]
            }
        },
        V_alloy: {
            id: 'V_alloy',
            name: 'Through-Hardened Alloy Steel (V alloy)',
            materialClass: 'V',
            hardnessUnit: 'HV',
            defaultHardness: 300,
            E: 206000, nu: 0.30, rho: 7.85,
            rhoPrime: 0.0281, ZA: 1.000, YA: 1.000,
            contact: {
                ML: [{ A: 1.313, B: 188, min: 200, max: 360 }],
                MQ: [{ A: 1.313, B: 373, min: 200, max: 360 }],
                ME: [{ A: 2.213, B: 260, min: 200, max: 390 }]
            },
            bending: {
                ML: [{ A: 0.423, B: 104, min: 200, max: 360 }],
                MQ: [{ A: 0.425, B: 187, min: 200, max: 360 }],
                ME: [{ A: 0.358, B: 231, min: 200, max: 390 }]
            }
        },
        V_carbon: {
            id: 'V_carbon',
            name: 'Through-Hardened Carbon Steel (V carbon)',
            materialClass: 'V',
            hardnessUnit: 'HV',
            defaultHardness: 180,
            E: 206000, nu: 0.30, rho: 7.85,
            rhoPrime: 0.0281, ZA: 1.000, YA: 1.000,
            contact: {
                ML: [{ A: 0.963, B: 283, min: 135, max: 210 }],
                MQ: [{ A: 0.925, B: 360, min: 135, max: 210 }],
                ME: [{ A: 0.838, B: 432, min: 135, max: 210 }]
            },
            bending: {
                ML: [{ A: 0.250, B: 108, min: 115, max: 215 }],
                MQ: [{ A: 0.240, B: 163, min: 115, max: 215 }],
                ME: [{ A: 0.283, B: 202, min: 115, max: 215 }]
            }
        },
        IF: {
            id: 'IF',
            name: 'Induction / Flame-Hardened Steel (IF)',
            materialClass: 'IF',
            hardnessUnit: 'HV',
            defaultHardness: 560,
            E: 206000, nu: 0.30, rho: 7.85,
            rhoPrime: 0.0030, ZA: 0.967, YA: 1.075,
            contact: {
                ML: [{ A: 0.740, B: 602, min: 485, max: 615 }],
                MQ: [{ A: 0.541, B: 882, min: 500, max: 615 }],
                ME: [{ A: 0.505, B: 1013, min: 500, max: 615 }]
            },
            bending: {
                ML: [{ A: 0.305, B: 76, min: 485, max: 615 }],
                MQ: [
                    { A: 0.138, B: 290, min: 500, max: 570 },
                    { A: 0.000, B: 369, min: 570, max: 615 }
                ],
                ME: [{ A: 0.271, B: 237, min: 500, max: 615 }]
            }
        },
        NT: {
            id: 'NT',
            name: 'Nitrided Nitriding Steel (NT)',
            materialClass: 'NT',
            hardnessUnit: 'HV',
            defaultHardness: 750,
            E: 206000, nu: 0.30, rho: 7.85,
            rhoPrime: 0.1005, ZA: 1.000, YA: 1.000,
            contact: {
                ML: [{ A: 0, B: 1125, min: 650, max: 900 }],
                MQ: [{ A: 0, B: 1250, min: 650, max: 900 }],
                ME: [{ A: 0, B: 1450, min: 650, max: 900 }]
            },
            bending: {
                ML: [{ A: 0, B: 270, min: 650, max: 900 }],
                MQ: [{ A: 0, B: 420, min: 650, max: 900 }],
                ME: [{ A: 0, B: 468, min: 650, max: 900 }]
            }
        },
        NV: {
            id: 'NV',
            name: 'Nitrided Through-Hardening Steel (NV)',
            materialClass: 'NV',
            hardnessUnit: 'HV',
            defaultHardness: 550,
            E: 206000, nu: 0.30, rho: 7.85,
            rhoPrime: 0.1005, ZA: 1.000, YA: 1.000,
            contact: {
                ML: [{ A: 0, B: 788, min: 450, max: 650 }],
                MQ: [{ A: 0, B: 998, min: 450, max: 650 }],
                ME: [{ A: 0, B: 1217, min: 450, max: 650 }]
            },
            bending: {
                ML: [{ A: 0, B: 258, min: 450, max: 650 }],
                MQ: [{ A: 0, B: 363, min: 450, max: 650 }],
                ME: [{ A: 0, B: 432, min: 450, max: 650 }]
            }
        },
        St: {
            id: 'St',
            name: 'Normalized Low-Carbon Steel (St)',
            materialClass: 'St',
            hardnessUnit: 'HBW',
            defaultHardness: 160,
            E: 206000, nu: 0.30, rho: 7.85,
            rhoPrime: 0.0833, ZA: 1.000, YA: 1.000,
            contact: {
                ML: [{ A: 1.000, B: 190, min: 110, max: 210 }],
                MQ: [{ A: 1.000, B: 190, min: 110, max: 210 }],
                ME: [{ A: 1.520, B: 250, min: 110, max: 210 }]
            },
            bending: {
                ML: [{ A: 0.455, B: 69, min: 110, max: 210 }],
                MQ: [{ A: 0.455, B: 69, min: 110, max: 210 }],
                ME: [{ A: 0.386, B: 147, min: 110, max: 210 }]
            }
        },
        GGG: {
            id: 'GGG',
            name: 'Nodular / Ductile Cast Iron (GGG)',
            materialClass: 'GGG',
            hardnessUnit: 'HBW',
            defaultHardness: 240,
            E: 173000, nu: 0.30, rho: 7.20,
            rhoPrime: 0.0833, ZA: 1.000, YA: 1.000,
            contact: {
                ML: [{ A: 1.434, B: 211, min: 175, max: 300 }],
                MQ: [{ A: 1.434, B: 211, min: 175, max: 300 }],
                ME: [{ A: 1.500, B: 250, min: 200, max: 300 }]
            },
            bending: {
                ML: [{ A: 0.350, B: 119, min: 175, max: 300 }],
                MQ: [{ A: 0.350, B: 119, min: 175, max: 300 }],
                ME: [{ A: 0.380, B: 134, min: 200, max: 300 }]
            }
        },
        GG: {
            id: 'GG',
            name: 'Grey Cast Iron (GG)',
            materialClass: 'GG',
            hardnessUnit: 'HBW',
            defaultHardness: 200,
            E: 126000, nu: 0.26, rho: 7.20,
            rhoPrime: 0.3124, ZA: 1.000, YA: 1.000,
            contact: {
                ML: [{ A: 1.033, B: 132, min: 150, max: 240 }],
                MQ: [{ A: 1.033, B: 132, min: 150, max: 240 }],
                ME: [{ A: 1.465, B: 122, min: 175, max: 275 }]
            },
            bending: {
                ML: [{ A: 0.256, B: 8, min: 150, max: 240 }],
                MQ: [{ A: 0.256, B: 8, min: 150, max: 240 }],
                ME: [{ A: 0.200, B: 53, min: 175, max: 275 }]
            }
        }
    };

    function evalSegments(segments, hardness) {
        if (!segments || segments.length === 0) return NaN;
        let seg = segments.find(s => hardness >= s.min && hardness <= s.max);
        if (!seg) {
            seg = hardness < segments[0].min ? segments[0] : segments[segments.length - 1];
        }
        const h = Math.max(seg.min, Math.min(seg.max, hardness));
        return seg.A * h + seg.B;
    }

    function getMaterialProps(id = 'Eh', quality = 'MQ', hardness = null) {
        const mat = MATERIALS[id] || MATERIALS.Eh;
        const q = ['ML', 'MQ', 'ME'].includes(quality) ? quality : 'MQ';
        const H = Number.isFinite(Number(hardness)) && Number(hardness) > 0 ? Number(hardness) : mat.defaultHardness;
        const sigmaHlim = evalSegments(mat.contact[q], H);
        const sigmaFlim = evalSegments(mat.bending[q], H);
        return {
            id: mat.id,
            name: mat.name,
            materialClass: mat.materialClass,
            quality: q,
            hardness: H,
            hardnessUnit: mat.hardnessUnit,
            E: mat.E,
            nu: mat.nu,
            rho: mat.rho,
            rhoPrime: mat.rhoPrime,
            ZA: mat.ZA,
            YA: mat.YA,
            sigmaHlim,
            sigmaFlim
        };
    }

    function calcElasticityFactorZE(mat1, mat2) {
        const invE = (1 - mat1.nu * mat1.nu) / mat1.E + (1 - mat2.nu * mat2.nu) / mat2.E;
        return Math.sqrt(1 / (Math.PI * invE));
    }

    const MaterialsDB = {
        MATERIALS,
        getMaterialProps,
        calcElasticityFactorZE
    };

    if (typeof module !== 'undefined' && module.exports) {
        module.exports = MaterialsDB;
    }
    root.MaterialsDB = MaterialsDB;
})(typeof window !== 'undefined' ? window : globalThis);
