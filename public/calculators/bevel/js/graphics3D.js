/**
 * graphics3D.js — Interactive Three.js r145 3D Bevel & Hypoid Gear Viewer + Binary STL Export.
 *
 * Builds high-fidelity, smooth-shaded indexed 3D bevel/hypoid gear meshes (Pinion, Wheel, and
 * Full Meshing Assembly) with accurate pitch/face/root cones, depth taper, back-cone involute
 * flanks, tangent circular root fillets, crisp machined creases, straight/Zerol/spiral tooth
 * twist, solid conical blank + bore, synchronized mesh rotation animation, and STL export.
 */
(function (root) {
    'use strict';

    const DEG2RAD = Math.PI / 180;
    const sind = d => Math.sin(d * DEG2RAD);
    const cosd = d => Math.cos(d * DEG2RAD);
    const tand = d => Math.tan(d * DEG2RAD);

    const viewers = new Map();
    let animRunning = false;

    /**
     * Builds an indexed, crease-split Three.js BufferGeometry for a single bevel/hypoid gear member
     * oriented with its rotation axis along +Z (apex toward -Z, back face toward +Z,
     * crossing point at Z = 0).
     *
     * Smooth curved regions (involute flanks + root fillets, tip lands, outer rim, bore) share
     * vertices for smooth interpolated vertex normals, while sharp machined boundaries (tip edges,
     * toe/heel faces, back face) use split vertices so edges stay razor-sharp.
     */
    function buildBevelGearGeometry(geom, isPinion, blankOpts = {}) {
        const THREE = root.THREE;
        const z = isPinion ? geom.inputs.z1 : geom.inputs.z2;
        const delta = isPinion ? geom.delta1 : geom.delta2;
        const Ri = isPinion ? geom.Ri1 : geom.Ri2;
        const Rm = isPinion ? geom.Rm1 : geom.Rm2;
        const Re = isPinion ? geom.Re1 : geom.Re2;
        const tzm = isPinion ? geom.tzm1 : geom.tzm2;
        const bi = isPinion ? geom.bi1 : geom.bi2;
        const be = isPinion ? geom.be1 : geom.be2;
        const hai = isPinion ? geom.hai1 : geom.hai2;
        const hae = isPinion ? geom.hae1 : geom.hae2;
        const hfi = isPinion ? geom.hfi1 : geom.hfi2;
        const hfe = isPinion ? geom.hfe1 : geom.hfe2;
        const beta_i = isPinion ? geom.beta_i1 : geom.beta_i2;
        const beta_m = isPinion ? geom.beta_m1 : geom.beta_m2;
        const beta_e = isPinion ? geom.beta_e1 : geom.beta_e2;
        const hand = isPinion ? geom.inputs.hand1 : geom.inputs.hand2;
        const handSign = hand === 'RH' ? 1 : -1;
        const alpha = geom.alpha_n * DEG2RAD;

        const cbEnabled = Boolean(isPinion ? (blankOpts.cb1 ?? false) : (blankOpts.cb2 ?? true));
        const rawBore = isPinion ? blankOpts.bore1 : blankOpts.bore2;
        const defaultBore = Math.max(0, (isPinion ? geom.dfi1 : geom.dfi2) - (cbEnabled ? 8 : 4) * geom.mmn);
        const boreR = Math.max(0, (rawBore !== undefined && rawBore !== null && Number.isFinite(Number(rawBore))) ? Number(rawBore) : defaultBore) / 2;
        const backing = Math.max(isPinion ? geom.he1 : geom.he2, Number(isPinion ? blankOpts.backing1 : blankOpts.backing2) || (isPinion ? geom.he1 * 1.3 : geom.he2 * 1.3));

        const sD = sind(delta), cD = cosd(delta);
        const pitchStep = (2 * Math.PI) / z;
        const smt = isPinion ? geom.smt1 : geom.smt2;
        const toothFrac = Math.max(0.28, Math.min(0.68, smt / ((Math.PI * (isPinion ? geom.dm1 : geom.dm2)) / z)));

        // Higher lengthwise resolution for curved spiral/hypoid teeth
        const isCurved = Math.abs(beta_m) > 1.0 || Math.abs(beta_e - beta_i) > 0.5;
        const nStationsBase = isCurved ? 24 : 12;

        // Determine toe end-face geometry:
        //  - When the axial plane through the toe root (z = zRootI) trims <= 38% of the tip facewidth
        //    (all pinions and miter gears up to ~48° pitch angle), slice the entire toe cleanly on the
        //    single flat plane z = zRootI so the bore/rim face and all tooth end faces are 100% coplanar
        //    with zero grooves between teeth.
        //  - For high-angle bevel wheels where zRootI would trim too much facewidth, keep a 1.5*mmn radial
        //    flat on the toe topland (z = zToeFlatCut) and a separate flat rim disk at z = zRootI.
        const zPitch0 = tzm - bi * cD, rPitch0 = Math.max(1, Ri * sD);
        const zPitch1 = tzm + be * cD, rPitch1 = Math.max(1, Re * sD);
        const zTipI = zPitch0 - hai * sD, rTipI = rPitch0 + hai * cD;
        const zTipE = zPitch1 - hae * sD, rTipE = rPitch1 + hae * cD;
        const zRootI = zPitch0 + hfi * sD;
        const zRootE = zPitch1 + hfe * sD;
        const sRootCut = (zTipE > zTipI + 1e-6) ? (zRootI - zTipI) / (zTipE - zTipI) : 1;
        const useFullFlatToe = (zTipE > zTipI + 1e-6) && (sRootCut > 0) && (sRootCut <= 0.38);

        let zToeFlatCut = -Infinity;
        let sFlatEnd = -1;
        if (!useFullFlatToe && zTipE > zTipI + 1e-6 && sD > 0.15) {
            const tanDa = (rTipE - rTipI) / (zTipE - zTipI);
            const cotD = cD / sD;
            const flatWidth = 1.5 * geom.mmn;
            const dzFlat = flatWidth / Math.max(0.2, tanDa + cotD);
            // Clamp so toe tooth is never truncated below pitch-0.25*hfi or past heel tip
            const maxDz = Math.min((zTipE - zTipI) * 0.85, (hai + 0.25 * hfi) * sD);
            const dzClamped = Math.max(0, Math.min(dzFlat, maxDz));
            if (dzClamped > 1e-4) {
                zToeFlatCut = zTipI + dzClamped;
                sFlatEnd = dzClamped / (zTipE - zTipI);
            }
        }

        // Dense spiral-angle lookup table for continuous evaluation at any cone parameter s in [0, 1]
        const nSpiralLUT = 64;
        const spiralLUT = [0];
        for (let i = 1; i <= nSpiralLUT; i++) {
            const sm = (i - 0.5) / nSpiralLUT;
            const dR = (Re - Ri) / nSpiralLUT;
            const rMid = Math.max(1, (Ri + sm * (Re - Ri)) * sD);
            const bMid = (1 - sm) * (1 - sm) * beta_i + 2 * (1 - sm) * sm * beta_m + sm * sm * beta_e;
            spiralLUT.push(spiralLUT[i - 1] + handSign * (dR * tand(bMid)) / rMid);
        }
        const midTwist = spiralLUT[nSpiralLUT / 2];
        for (let i = 0; i <= nSpiralLUT; i++) spiralLUT[i] -= midTwist;
        const spiralAt = (s) => {
            const sc = Math.max(0, Math.min(1, s)) * nSpiralLUT;
            const i0 = Math.min(nSpiralLUT - 1, Math.floor(sc));
            const f = sc - i0;
            return spiralLUT[i0] + f * (spiralLUT[i0 + 1] - spiralLUT[i0]);
        };

        // Build station parameter list t in [0, 1], inserting an exact station at sFlatEnd when needed
        const sVals = [];
        for (let i = 0; i <= nStationsBase; i++) sVals.push(i / nStationsBase);
        if (!useFullFlatToe && sFlatEnd > 0.005 && sFlatEnd < 0.995) {
            const nearest = sVals.reduce((best, v) => Math.abs(v - sFlatEnd) < Math.abs(best - sFlatEnd) ? v : best, sVals[0]);
            if (Math.abs(nearest - sFlatEnd) > 0.004) {
                sVals.push(sFlatEnd);
                sVals.sort((a, b) => a - b);
            }
        }
        const nStations = sVals.length - 1;

        const makeConeState = (s) => {
            const R = Ri + s * (Re - Ri);
            const distFromMean = -bi + s * (bi + be);
            const zPitch = tzm + distFromMean * cD;
            const rPitch = Math.max(1, R * sD);
            let ha = hai + s * (hae - hai);
            const hf = hfi + s * (hfe - hfi);
            if (!useFullFlatToe && Number.isFinite(zToeFlatCut)) {
                const haFlatMax = (zPitch - zToeFlatCut) / sD;
                if (haFlatMax < ha) ha = haFlatMax;
            }
            const bDeg = (1 - s) * (1 - s) * beta_i + 2 * (1 - s) * s * beta_m + s * s * beta_e;
            return { s, R, zPitch, rPitch, ha, hf, bDeg, twist: spiralAt(s) };
        };
        const stations = sVals.map(makeConeState);

        // High-fidelity tooth profile: tangent circular root fillets + back-cone involute flanks + curved tip land
        const rho_a0 = isPinion ? (geom.rho_a01 || 0.25 * geom.mmn) : (geom.rho_a02 || 0.25 * geom.mmn);
        const sinA = Math.sin(alpha), cosA = Math.cos(alpha), tanA = Math.tan(alpha);
        const invA = tanA - alpha;
        const filletFactor = (1 - sinA) / Math.max(0.2, cosA);
        const nFilletSeg = 8; // 9 points per fillet arc
        const nFlankSeg = 8;  // 8 smooth involute segments per flank
        const nTipSeg = 2;    // 3 points across tip land (left corner, mid, right corner)

        function evalCrossSectionParams(st) {
            const rSafe = Math.max(1, st.rPitch);
            const cosBeta = Math.max(0.45, cosd(st.bDeg));
            // Exact local transverse pressure angle on the back-cone section: tan(alpha_t) = tan(alpha_n) / cos(beta)
            const tanAt = tanA / cosBeta;
            const alphaT = Math.atan(tanAt);
            const sinAt = Math.sin(alphaT);
            const cosAt = Math.cos(alphaT);
            const invAt = tanAt - alphaT;

            const halfP = 0.5 * toothFrac * pitchStep;
            const xPitch = halfP * rSafe;
            const rVirt = rSafe / Math.max(0.15, cD);
            const rBase = rVirt * cosAt;
            const angBase = xPitch / rVirt + invAt;

            // C1-continuous transverse involute half-arc: radial continuation below rBase eliminates any chamfer kink
            const involuteHalfArc = (h) => {
                const rV = rVirt + h;
                let arc;
                if (rV <= rBase * 1.0001) {
                    arc = rV * angBase;
                } else {
                    const phi = Math.acos(Math.min(1, rBase / rV));
                    const invPhi = Math.tan(phi) - phi;
                    arc = rV * (angBase - invPhi);
                }
                return Math.max(0.04 * pitchStep * rSafe, Math.min(0.485 * pitchStep * rSafe, arc));
            };

            // Exact flank slope d(arc)/dh at height h via central difference
            const flankSlope = (h) => {
                const dh = Math.max(1e-4, 0.005 * (st.ha + st.hf));
                return (involuteHalfArc(h + dh) - involuteHalfArc(h - dh)) / (2 * dh);
            };

            const desiredRhoTrans = (rho_a0 / cosBeta) * (st.R / Math.max(1, Rm));
            // Compute tangent join height hJoin from desired fillet radius, clamped below pitch line
            const hTrial = Math.min(0, -st.hf + desiredRhoTrans * (1 - sinAt));
            const rVTrial = rVirt + hTrial;
            const phiJoin = rVTrial > rBase * 1.0001 ? Math.acos(Math.min(1, rBase / rVTrial)) : 0;
            const maxFilletH = Math.min(st.hf * 0.85, (st.ha + st.hf) * 0.45);
            const filletH = Math.max(0.02, Math.min(desiredRhoTrans * Math.max(0.35, 1 - Math.sin(phiJoin)), maxFilletH));
            const hJoin = -st.hf + filletH;
            const xJoin = involuteHalfArc(hJoin);
            const dxDh = flankSlope(hJoin);

            // Exact intersection of flank tangent at (xJoin, hJoin) with root line h = -st.hf
            const maxRootX = 0.498 * pitchStep * rSafe;
            const xCorner = Math.max(0.02 * pitchStep * rSafe, Math.min(maxRootX - 0.01, xJoin - dxDh * filletH));
            const legLen = Math.hypot(xJoin - xCorner, filletH);
            // Symmetric tangent leg along root circle, clamped to root space midpoint for full-radius trough
            const xRootTan = Math.min(maxRootX, xCorner + legLen);

            return { rSafe, involuteHalfArc, hJoin, xJoin, xCorner, xRootTan, hf: st.hf };
        }

        function buildStationProfile(st) {
            const nx = -sD, nr = cD;
            const tParam = st.s; // loft station parameter in [0, 1]
            const baseParams = evalCrossSectionParams(st);
            const totalHBase = Math.max(1e-4, st.ha + st.hf);

            // Map a profile point at relative height u = (h + hf) / (ha + hf) onto the cone ray
            // starting from the flat plane z = zRootI when useFullFlatToe is enabled.
            const makePt = (uRef, computeAtState) => {
                if (!useFullFlatToe) {
                    const { ang, h } = computeAtState(st, baseParams);
                    return [
                        ang + st.twist,
                        Math.max(boreR + 1.2, st.rPitch + h * nr),
                        st.zPitch + h * nx
                    ];
                }
                const z0 = zRootI - uRef * (hai + hfi) * sD;
                const z1 = zRootE - uRef * (hae + hfe) * sD;
                const sStart = Math.max(0, Math.min(0.85, (zRootI - z0) / Math.max(1e-4, z1 - z0)));
                const sLoc = sStart + tParam * (1 - sStart);
                const stLoc = makeConeState(sLoc);
                const pLoc = evalCrossSectionParams(stLoc);
                const { ang, h } = computeAtState(stLoc, pLoc);
                const zVal = (tParam === 0) ? zRootI : (stLoc.zPitch + h * nx);
                return [
                    ang + stLoc.twist,
                    Math.max(boreR + 1.2, stLoc.rPitch + h * nr),
                    zVal
                ];
            };

            // C1-smooth quadratic Bezier root fillet: P0=(xRootTan,-hf) -> P1=(xCorner,-hf) -> P2=(xJoin,hJoin)
            const evalFillet = (pL, frac, sign) => {
                const mt = 1 - frac;
                const xArc = mt * mt * pL.xRootTan + 2 * mt * frac * pL.xCorner + frac * frac * pL.xJoin;
                const hArc = mt * mt * (-pL.hf) + 2 * mt * frac * (-pL.hf) + frac * frac * pL.hJoin;
                const angArc = Math.min(0.498 * pitchStep, Math.max(0.01 * pitchStep, xArc / pL.rSafe));
                return { ang: sign * angArc, h: hArc };
            };

            const filletL = [];
            for (let f = 0; f <= nFilletSeg; f++) {
                const frac = f / nFilletSeg;
                const hBase = (1 - frac) * (1 - frac) * (-st.hf) + 2 * (1 - frac) * frac * (-st.hf) + frac * frac * baseParams.hJoin;
                const uRef = Math.max(0, Math.min(1, (hBase + st.hf) / totalHBase));
                filletL.push(makePt(uRef, (sL, pL) => evalFillet(pL, frac, -1)));
            }
            const filletR = [];
            for (let f = nFilletSeg; f >= 0; f--) {
                const frac = f / nFilletSeg;
                const hBase = (1 - frac) * (1 - frac) * (-st.hf) + 2 * (1 - frac) * frac * (-st.hf) + frac * frac * baseParams.hJoin;
                const uRef = Math.max(0, Math.min(1, (hBase + st.hf) / totalHBase));
                filletR.push(makePt(uRef, (sL, pL) => evalFillet(pL, frac, +1)));
            }

            // Smooth involute flanks from hJoin -> st.ha (exact C1 join at hJoin)
            const flankL = [];
            const flankR = [];
            for (let k = 1; k <= nFlankSeg; k++) {
                const t = k / nFlankSeg;
                const hBase = baseParams.hJoin + (st.ha - baseParams.hJoin) * t;
                const uRef = Math.max(0, Math.min(1, (hBase + st.hf) / totalHBase));
                flankL.push(makePt(uRef, (sL, pL) => {
                    const h = pL.hJoin + (sL.ha - pL.hJoin) * t;
                    const x = pL.involuteHalfArc(h);
                    const ang = Math.min(0.48 * pitchStep, Math.max(0.04 * pitchStep, x / pL.rSafe));
                    return { ang: -ang, h };
                }));
            }
            for (let k = nFlankSeg; k >= 1; k--) {
                const t = k / nFlankSeg;
                const hBase = baseParams.hJoin + (st.ha - baseParams.hJoin) * t;
                const uRef = Math.max(0, Math.min(1, (hBase + st.hf) / totalHBase));
                flankR.push(makePt(uRef, (sL, pL) => {
                    const h = pL.hJoin + (sL.ha - pL.hJoin) * t;
                    const x = pL.involuteHalfArc(h);
                    const ang = Math.min(0.48 * pitchStep, Math.max(0.04 * pitchStep, x / pL.rSafe));
                    return { ang: +ang, h };
                }));
            }

            // Tip land points (left tip corner -> mid -> right tip corner)
            const tipPts = [];
            for (let k = 0; k <= nTipSeg; k++) {
                const frac = -1 + 2 * (k / nTipSeg);
                tipPts.push(makePt(1.0, (sL, pL) => {
                    const xTip = pL.involuteHalfArc(sL.ha);
                    const halfTip = Math.min(0.47 * pitchStep, Math.max(0.05 * pitchStep, xTip / pL.rSafe));
                    return { ang: frac * halfTip, h: sL.ha };
                }));
            }

            // Full closed tooth profile for end caps (no duplicate corner points)
            const fullProfile = [...filletL, ...flankL, ...tipPts.slice(1, -1), ...flankR, ...filletR];

            // Split into smooth strips for crease-free lofting:
            //   1) tipStrip: tipPts (nTipSeg + 1 points)
            //   2) valleyStrip (from right tip corner of tooth t -> root valley -> left tip corner of tooth t+1):
            //      flankR + filletR (on tooth t) + filletL + flankL (on tooth t+1)
            const zRoot = st.zPitch - st.hf * nx;
            const rRoot = Math.max(boreR + 1.2, st.rPitch - st.hf * nr);

            const toXYZ = (p, baseA) => {
                const a = baseA + p[0];
                return [p[1] * Math.cos(a), p[1] * Math.sin(a), p[2]];
            };

            const fullRing = [];
            const tipStrips = [];
            const valleyStrips = [];
            for (let t = 0; t < z; t++) {
                const baseA = t * pitchStep;
                const nextA = (t + 1) * pitchStep;
                for (let p = 0; p < fullProfile.length; p++) {
                    fullRing.push(toXYZ(fullProfile[p], baseA));
                }
                tipStrips.push(tipPts.map(p => toXYZ(p, baseA)));
                const valley = [
                    ...flankR.map(p => toXYZ(p, baseA)),
                    ...filletR.map(p => toXYZ(p, baseA)),
                    ...filletL.map(p => toXYZ(p, nextA)),
                    ...flankL.map(p => toXYZ(p, nextA))
                ];
                valleyStrips.push(valley);
            }

            return { fullRing, tipStrips, valleyStrips, zRoot, rRoot };
        }

        const rings = stations.map(buildStationProfile);
        const ringCount = rings[0].fullRing.length;

        // Indexed geometry builder
        const positions = [];
        const indices = [];
        const addVert = (v) => {
            const idx = positions.length / 3;
            positions.push(v[0], v[1], v[2]);
            return idx;
        };
        const addQuadIdx = (a, b, c, d) => {
            indices.push(a, b, c, a, c, d);
        };

        // Helper: add a smooth indexed loft grid of dimensions [nStations+1][nCols]
        function addSmoothLoft(grid) {
            const rows = grid.length;
            const cols = grid[0].length;
            const baseIdx = positions.length / 3;
            for (let r = 0; r < rows; r++) {
                for (let c = 0; c < cols; c++) {
                    const v = grid[r][c];
                    positions.push(v[0], v[1], v[2]);
                }
            }
            for (let r = 0; r < rows - 1; r++) {
                for (let c = 0; c < cols - 1; c++) {
                    const a = baseIdx + r * cols + c;
                    const b = baseIdx + (r + 1) * cols + c;
                    const cc = baseIdx + (r + 1) * cols + (c + 1);
                    const d = baseIdx + r * cols + (c + 1);
                    addQuadIdx(a, b, cc, d);
                }
            }
        }

        // 1. Loft smooth tooth tip lands and flank+fillet valleys (crease-split at tip corners)
        for (let t = 0; t < z; t++) {
            const tipGrid = rings.map(r => r.tipStrips[t]);
            const valleyGrid = rings.map(r => r.valleyStrips[t]);
            addSmoothLoft(tipGrid);
            addSmoothLoft(valleyGrid);
        }

        // 2. Smooth cylindrical outer rim, counterbore (wheel), mounting holes, and inner bore
        const stToe = rings[0];
        const stHeel = rings[nStations];
        const zBack = stHeel.zRoot + backing;
        const zFront = stToe.zRoot;
        const rBoreSafe = Math.max(0.5, boreR);
        const rOuter = stHeel.rRoot;
        const nCylSeg = Math.max(72, z * 4);

        // Helper: append a smooth cylindrical wall from zA to zB at radius r centered at (cx, cy)
        function addCylinderWall(cx, cy, r, zA, zB, segs, invertWinding = false) {
            const baseIdx = positions.length / 3;
            for (let i = 0; i <= segs; i++) {
                const ang = (i / segs) * 2 * Math.PI;
                const ca = Math.cos(ang), sa = Math.sin(ang);
                positions.push(cx + r * ca, cy + r * sa, zA);
                positions.push(cx + r * ca, cy + r * sa, zB);
            }
            for (let i = 0; i < segs; i++) {
                const a = baseIdx + i * 2;
                const b = a + 1;
                const c = a + 3;
                const d = a + 2;
                if (invertWinding) addQuadIdx(a, d, c, b);
                else addQuadIdx(a, b, c, d);
            }
        }

        // Helper: append a flat circular face at z = zPlane with circular cutouts via THREE.ShapeGeometry
        function addFlatPerforatedDisk(rExt, zPlane, holes, flipNormal) {
            const shape = new THREE.Shape();
            shape.absarc(0, 0, rExt, 0, Math.PI * 2, false);
            for (const h of holes) {
                if (h.r <= 0.1) continue;
                const path = new THREE.Path();
                path.absarc(h.x, h.y, h.r, 0, Math.PI * 2, true);
                shape.holes.push(path);
            }
            const sg = new THREE.ShapeGeometry(shape, Math.max(24, Math.min(48, Math.round(nCylSeg / 2))));
            const sp = sg.attributes.position;
            const si = sg.index;
            const baseIdx = positions.length / 3;
            for (let i = 0; i < sp.count; i++) {
                positions.push(sp.getX(i), sp.getY(i), zPlane);
            }
            if (si) {
                for (let i = 0; i < si.count; i += 3) {
                    const a = baseIdx + si.getX(i);
                    const b = baseIdx + si.getX(i + 1);
                    const c = baseIdx + si.getX(i + 2);
                    if (flipNormal) indices.push(a, c, b);
                    else indices.push(a, b, c);
                }
            }
            sg.dispose();
        }

        // Outer rim cylinder (smooth radial normals)
        addCylinderWall(0, 0, rOuter, stHeel.zRoot, zBack, nCylSeg, false);

        // Determine counterbore flange + mounting holes (supported symmetrically for both Pinion and Wheel)
        const rToeRoot = stToe.rRoot;
        const rawCBDia = Number(isPinion ? blankOpts.cbDia1 : blankOpts.cbDia2);
        const defaultCBR = Math.max(rBoreSafe + 1.0, rToeRoot - geom.mmn);
        const rCB = Math.max(rBoreSafe + 1.0, Math.min(rToeRoot, (Number.isFinite(rawCBDia) && rawCBDia > 0) ? 0.5 * rawCBDia : defaultCBR));
        const totalAxial = zBack - zFront;
        const useCounterbore = cbEnabled && (rCB > rBoreSafe + 1.2) && (totalAxial > 2.0);
        const rawFlange = Number(isPinion ? blankOpts.flangeThick1 : blankOpts.flangeThick2);
        const defaultFlange = Math.max(1.5, Math.min(totalAxial - 1.0, 0.6 * backing));
        const flangeThick = useCounterbore
            ? (Number.isFinite(rawFlange) && rawFlange > 0 ? Math.min(totalAxial - 0.5, Math.max(1.0, rawFlange)) : defaultFlange)
            : totalAxial;
        const zWeb = useCounterbore ? (zBack - flangeThick) : zFront;

        // Mounting bolt holes (work both with counterbored flange and flush through-web)
        const rWebOuter = useCounterbore ? rCB : rToeRoot;
        const rawNumHoles = isPinion ? blankOpts.numHoles1 : (blankOpts.numHoles2 ?? blankOpts.wheelNumHoles ?? 6);
        const rawBCD = isPinion ? blankOpts.bcd1 : (blankOpts.bcd2 ?? blankOpts.wheelBCD);
        const rawHoleDia = isPinion ? blankOpts.holeDia1 : (blankOpts.holeDia2 ?? blankOpts.wheelHoleDia);
        const nHoles = Math.max(0, Math.round(Number(rawNumHoles ?? 0)));
        const boltHoles = [];
        if (nHoles > 0 && rWebOuter > rBoreSafe + 2.0) {
            const webW = rWebOuter - rBoreSafe;
            const bcdDefault = 2 * (rBoreSafe + 0.5 * webW);
            const holeDiaDefault = webW > 2 ? Math.min(webW * 0.48, 2.2 * geom.mmn) : 0;
            const bcdR = 0.5 * (Number.isFinite(Number(rawBCD)) && Number(rawBCD) > 0 ? Number(rawBCD) : bcdDefault);
            const holeR = 0.5 * (Number.isFinite(Number(rawHoleDia)) && Number(rawHoleDia) > 0 ? Number(rawHoleDia) : holeDiaDefault);
            const maxRByRadial = Math.min(bcdR - rBoreSafe - 0.6, rWebOuter - bcdR - 0.6);
            const maxRByPitch = nHoles > 1 ? (bcdR * Math.sin(Math.PI / nHoles) - 0.6) : maxRByRadial;
            const safeHoleR = Math.min(holeR, maxRByRadial, maxRByPitch);
            if (safeHoleR >= 0.6) {
                for (let k = 0; k < nHoles; k++) {
                    const ang = (k / nHoles) * 2 * Math.PI;
                    boltHoles.push({ x: bcdR * Math.cos(ang), y: bcdR * Math.sin(ang), r: safeHoleR });
                }
            }
        }

        // Inner bore cylinder (from zBack to zWeb)
        addCylinderWall(0, 0, rBoreSafe, zBack, zWeb, nCylSeg, false);

        // Smooth cylindrical walls for each mounting hole (from zBack to zWeb)
        for (const h of boltHoles) {
            addCylinderWall(h.x, h.y, h.r, zBack, zWeb, 24, false);
        }

        const allCutouts = [{ x: 0, y: 0, r: rBoreSafe }, ...boltHoles];
        if (useCounterbore) {
            // Flat rim shoulder at zFront between toe root (rToeRoot) and counterbore rim (rCB)
            if (rToeRoot > rCB + 0.05) {
                addFlatPerforatedDisk(rToeRoot, zFront, [{ x: 0, y: 0, r: rCB }], true);
            }
            // Smooth counterbore inner cylindrical wall from zFront down to recessed web zWeb
            addCylinderWall(0, 0, rCB, zWeb, zFront, nCylSeg, false);
            // Recessed mounting web face (facing -Z)
            addFlatPerforatedDisk(rCB, zWeb, allCutouts, true);
        } else {
            // Always render a clean flat front disk inside rToeRoot (with bore + any bolt holes)
            addFlatPerforatedDisk(rToeRoot, zFront, allCutouts, true);
        }
        // Back flat face with center bore + any mounting holes (facing +Z)
        addFlatPerforatedDisk(rOuter, zBack, allCutouts, false);

        // Toe tooth end face (facing -Z) & Heel tooth end face (facing +Z)
        const rToeInnerCap = rToeRoot;
        for (let i = 0; i < ringCount; i++) {
            const j = (i + 1) % ringCount;
            const pTI = stToe.fullRing[i], pTJ = stToe.fullRing[j];
            const angTI = Math.atan2(pTI[1], pTI[0]);
            const angTJ = Math.atan2(pTJ[1], pTJ[0]);
            const bToeI = [rToeInnerCap * Math.cos(angTI), rToeInnerCap * Math.sin(angTI), zFront];
            const bToeJ = [rToeInnerCap * Math.cos(angTJ), rToeInnerCap * Math.sin(angTJ), zFront];
            addQuadIdx(addVert(pTJ), addVert(bToeJ), addVert(bToeI), addVert(pTI));

            const pHI = stHeel.fullRing[i], pHJ = stHeel.fullRing[j];
            const angHI = Math.atan2(pHI[1], pHI[0]);
            const angHJ = Math.atan2(pHJ[1], pHJ[0]);
            const rimI = [rOuter * Math.cos(angHI), rOuter * Math.sin(angHI), stHeel.zRoot];
            const rimJ = [rOuter * Math.cos(angHJ), rOuter * Math.sin(angHJ), stHeel.zRoot];
            addQuadIdx(addVert(pHI), addVert(rimI), addVert(rimJ), addVert(pHJ));
        }

        const geometry = new THREE.BufferGeometry();
        geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
        geometry.setIndex(indices);
        geometry.computeVertexNormals();
        return geometry;
    }

    function createViewer(containerId) {
        const THREE = root.THREE;
        const container = document.getElementById(containerId);
        if (!container || !THREE) return null;
        if (viewers.has(containerId)) return viewers.get(containerId);

        const w = Math.max(300, container.clientWidth || 560);
        const h = Math.max(300, container.clientHeight || 420);

        const scene = new THREE.Scene();
        scene.background = new THREE.Color(0xd0d5dd);

        const camera = new THREE.PerspectiveCamera(40, w / h, 0.5, 10000);
        camera.position.set(220, 170, 240);

        const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
        renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
        renderer.setSize(w, h);
        renderer.domElement.style.width = '100%';
        renderer.domElement.style.height = '100%';
        renderer.domElement.style.display = 'block';
        container.innerHTML = '';
        container.appendChild(renderer.domElement);

        const ControlsCtor = THREE.OrbitControls || root.OrbitControls;
        const controls = new ControlsCtor(camera, renderer.domElement);
        controls.enableDamping = true;
        controls.dampingFactor = 0.08;

        // Zoom-to-cursor (matched to cylindrical gear design UI)
        renderer.domElement.addEventListener('wheel', (event) => {
            event.preventDefault();
            event.stopImmediatePropagation();
            const zoomFactor = event.deltaY > 0 ? 1.1 : 1 / 1.1;
            const rect = renderer.domElement.getBoundingClientRect();
            const ndcX = ((event.clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1;
            const ndcY = -((event.clientY - rect.top) / Math.max(1, rect.height)) * 2 + 1;
            const raycaster = new THREE.Raycaster();
            raycaster.setFromCamera(new THREE.Vector2(ndcX, ndcY), camera);
            const cameraDir = new THREE.Vector3();
            camera.getWorldDirection(cameraDir);
            const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(cameraDir, controls.target);
            const worldPoint = new THREE.Vector3();
            if (!raycaster.ray.intersectPlane(plane, worldPoint)) return;
            const scale = 1 - zoomFactor;
            camera.position.addScaledVector(new THREE.Vector3().subVectors(worldPoint, camera.position), scale);
            controls.target.addScaledVector(new THREE.Vector3().subVectors(worldPoint, controls.target), scale);
            controls.update();
        }, { capture: true, passive: false });

        // Double-click to reset 3D view
        renderer.domElement.title = 'Left-drag to orbit, right-drag to pan, scroll to zoom, double-click to reset view';
        renderer.domElement.addEventListener('dblclick', (event) => {
            event.preventDefault();
            resetView(containerId);
        });

        // Balanced lighting matched to cylindrical gear design 3D views (matte drafting slate)
        scene.add(new THREE.AmbientLight(0xffffff, 0.35));
        const hemiLight = new THREE.HemisphereLight(0xffffff, 0x475569, 0.45);
        hemiLight.position.set(0, 500, 0);
        scene.add(hemiLight);
        const mainLight = new THREE.DirectionalLight(0xffffff, 0.7);
        mainLight.position.set(200, 300, 200);
        scene.add(mainLight);
        const fillLight = new THREE.PointLight(0xffffff, 0.25);
        fillLight.position.set(-200, -100, 100);
        scene.add(fillLight);

        const rootGroup = new THREE.Group();
        scene.add(rootGroup);

        const state = {
            containerId, container, scene, camera, renderer, controls, rootGroup,
            meshes: [], animCallback: null, resetPos: null, resetTarget: null,
            assemblyMeta: null, manualRotateDir: 0, rotateSpeedTeethPerSec: 1.0
        };
        viewers.set(containerId, state);

        // Automatically resize WebGL buffer whenever the container becomes visible or changes size
        if (typeof ResizeObserver !== 'undefined') {
            const ro = new ResizeObserver(() => {
                const cw = container.clientWidth;
                const ch = container.clientHeight;
                if (cw === 0 || ch === 0) return;
                camera.aspect = cw / ch;
                camera.updateProjectionMatrix();
                renderer.setSize(cw, ch, false);
                renderer.render(scene, camera);
            });
            ro.observe(container);
            state.resizeObserver = ro;
        }

        let lastTime = performance.now();
        function animate(now) {
            requestAnimationFrame(animate);
            const dt = Math.min(0.1, Math.max(0, ((now || performance.now()) - lastTime) / 1000));
            lastTime = now || performance.now();
            if (!container.offsetParent) return; // skip hidden tab
            if (state.animCallback) state.animCallback(dt);
            controls.update();
            renderer.render(scene, camera);
        }
        animate(performance.now());

        return state;
    }

    function fitCameraToGroup(viewer, group) {
        const THREE = root.THREE;
        const box = new THREE.Box3().setFromObject(group);
        if (box.isEmpty()) return;
        const center = box.getCenter(new THREE.Vector3());
        const size = box.getSize(new THREE.Vector3());
        const maxDim = Math.max(size.x, size.y, size.z, 20);
        const dist = maxDim * 1.65;
        const fitPos = new THREE.Vector3(center.x + dist * 0.72, center.y + dist * 0.52, center.z + dist * 0.78);
        viewer.resetPos = fitPos.clone();
        viewer.resetTarget = center.clone();
        viewer.controls.target.copy(center);
        viewer.camera.position.copy(fitPos);
        viewer.camera.near = Math.max(0.1, maxDim * 0.005);
        viewer.camera.far = maxDim * 25;
        viewer.camera.updateProjectionMatrix();
        viewer.controls.update();
    }

    function resetView(containerId) {
        const viewer = viewers.get(containerId);
        if (!viewer) return;
        if (viewer.resetPos && viewer.resetTarget) {
            viewer.camera.position.copy(viewer.resetPos);
            viewer.controls.target.copy(viewer.resetTarget);
            viewer.controls.update();
            viewer.renderer.render(viewer.scene, viewer.camera);
        } else {
            fitCameraToGroup(viewer, viewer.rootGroup);
        }
    }

    function clearGroup(viewer) {
        while (viewer.rootGroup.children.length > 0) {
            const obj = viewer.rootGroup.children.pop();
            obj.traverse(n => {
                if (n.geometry) n.geometry.dispose();
                if (n.material) n.material.dispose();
            });
        }
        viewer.meshes = [];
        viewer.animCallback = null;
    }

    function renderSingleGear(containerId, geom, isPinion, blankOpts = {}) {
        const THREE = root.THREE;
        const viewer = createViewer(containerId);
        if (!viewer || !geom) return;
        clearGroup(viewer);

        const geo = buildBevelGearGeometry(geom, isPinion, blankOpts);
        const mat = new THREE.MeshPhongMaterial({
            color: 0x525b66,
            specular: 0x222222,
            shininess: 35,
            side: THREE.DoubleSide,
            flatShading: false
        });
        const mesh = new THREE.Mesh(geo, mat);
        viewer.rootGroup.add(mesh);
        viewer.meshes = [mesh];
        if (!viewer.cameraFitted) {
            fitCameraToGroup(viewer, viewer.rootGroup);
            viewer.cameraFitted = true;
        }
        viewer.renderer.render(viewer.scene, viewer.camera);
    }

    function renderAssembly(containerId, geom, blankOpts = {}) {
        const THREE = root.THREE;
        const viewer = createViewer(containerId);
        if (!viewer || !geom) return;
        clearGroup(viewer);

        const geo1 = buildBevelGearGeometry(geom, true, blankOpts);
        const geo2 = buildBevelGearGeometry(geom, false, blankOpts);

        const mat1 = new THREE.MeshPhongMaterial({
            color: 0x525b66,
            specular: 0x222222,
            shininess: 35,
            side: THREE.DoubleSide,
            flatShading: false
        });
        const mat2 = new THREE.MeshPhongMaterial({
            color: 0x525b66,
            specular: 0x222222,
            shininess: 35,
            side: THREE.DoubleSide,
            flatShading: false
        });

        // Pinion pivot: axis along +X (rotate local +Z to +X via rotation.y = +PI/2), offset along Y by hypoid offset a
        const pinionPivot = new THREE.Group();
        pinionPivot.position.set(0, geom.inputs.a || 0, 0);
        pinionPivot.rotation.y = Math.PI / 2;
        const pinionMesh = new THREE.Mesh(geo1, mat1);
        pinionPivot.add(pinionMesh);

        // Wheel pivot: axis rotated by Sigma in XZ plane (for Sigma=90°, wheel axis is +Z)
        const wheelPivot = new THREE.Group();
        const sigmaRad = geom.inputs.Sigma * DEG2RAD;
        wheelPivot.rotation.y = Math.PI / 2 - sigmaRad;
        const wheelMesh = new THREE.Mesh(geo2, mat2);
        wheelMesh.rotation.z = Math.PI / geom.inputs.z2;
        wheelPivot.add(wheelMesh);

        viewer.rootGroup.add(pinionPivot, wheelPivot);
        viewer.meshes = [pinionMesh, wheelMesh];

        const axes = new THREE.AxesHelper(Math.max(geom.de2 * 0.35, 30));
        viewer.rootGroup.add(axes);

        if (!viewer.cameraFitted) {
            fitCameraToGroup(viewer, viewer.rootGroup);
            viewer.cameraFitted = true;
        }

        const u = geom.u;
        const z1 = Math.max(1, geom.inputs.z1);
        const baseWheelOffset = Math.PI / geom.inputs.z2;
        const prevPhase = viewer.assemblyMeta ? viewer.assemblyMeta.phaseTeeth : 0;
        viewer.assemblyMeta = { pinionMesh, wheelMesh, z1, u, baseWheelOffset, phaseTeeth: prevPhase };

        const applyPhase = (phaseTeeth) => {
            const theta1 = phaseTeeth * (2 * Math.PI / z1);
            pinionMesh.rotation.z = theta1;
            wheelMesh.rotation.z = baseWheelOffset - theta1 / u;
        };
        applyPhase(prevPhase);

        viewer.animCallback = (dt) => {
            const meta = viewer.assemblyMeta;
            if (!meta) return;
            const speed = Math.max(0.05, Number(viewer.rotateSpeedTeethPerSec) || 1.0);
            if (viewer.manualRotateDir !== 0) {
                meta.phaseTeeth += viewer.manualRotateDir * speed * dt;
                applyPhase(meta.phaseTeeth);
            } else if (animRunning) {
                meta.phaseTeeth += speed * dt;
                applyPhase(meta.phaseTeeth);
            }
        };
        viewer.renderer.render(viewer.scene, viewer.camera);
    }

    function setAssemblyPhase(containerId, phaseTeeth) {
        const viewer = viewers.get(containerId);
        if (!viewer || !viewer.assemblyMeta) return;
        const m = viewer.assemblyMeta;
        m.phaseTeeth = Number(phaseTeeth) || 0;
        const theta1 = m.phaseTeeth * (2 * Math.PI / m.z1);
        m.pinionMesh.rotation.z = theta1;
        m.wheelMesh.rotation.z = m.baseWheelOffset - theta1 / m.u;
        viewer.renderer.render(viewer.scene, viewer.camera);
    }

    function setAssemblyRotateDir(containerId, dir) {
        const viewer = viewers.get(containerId);
        if (viewer) viewer.manualRotateDir = dir;
    }

    function setAssemblySpeed(containerId, teethPerSec) {
        const viewer = viewers.get(containerId);
        if (viewer) viewer.rotateSpeedTeethPerSec = Math.max(0.05, Number(teethPerSec) || 1.0);
    }

    function resizeAll() {
        viewers.forEach(v => {
            if (!v.container.offsetParent) return;
            const w = Math.max(300, v.container.clientWidth);
            const h = Math.max(300, v.container.clientHeight);
            v.camera.aspect = w / h;
            v.camera.updateProjectionMatrix();
            v.renderer.setSize(w, h, false);
        });
    }

    function setAnimationRunning(flag) {
        animRunning = Boolean(flag);
    }

    /**
     * Binary STL Export for any viewer's current meshes (supports both indexed and non-indexed BufferGeometry!)
     */
    function exportViewerSTL(containerId, filename = 'bevel_gear.stl') {
        const THREE = root.THREE;
        const viewer = viewers.get(containerId);
        if (!viewer || !viewer.meshes || viewer.meshes.length === 0) return;

        viewer.rootGroup.updateMatrixWorld(true);
        let totalTris = 0;
        viewer.meshes.forEach(m => {
            const idx = m.geometry.index;
            const pos = m.geometry.attributes.position;
            totalTris += Math.floor((idx ? idx.count : pos.count) / 3);
        });

        const buf = new ArrayBuffer(84 + totalTris * 50);
        const dv = new DataView(buf);
        const header = 'Bevel Gear Design App Binary STL';
        for (let i = 0; i < header.length; i++) dv.setUint8(i, header.charCodeAt(i));
        dv.setUint32(80, totalTris, true);

        const vA = new THREE.Vector3(), vB = new THREE.Vector3(), vC = new THREE.Vector3();
        const cb = new THREE.Vector3(), ab = new THREE.Vector3();
        let offset = 84;

        viewer.meshes.forEach(m => {
            const pos = m.geometry.attributes.position;
            const idx = m.geometry.index;
            const count = idx ? idx.count : pos.count;
            const mat = m.matrixWorld;
            for (let i = 0; i < count; i += 3) {
                const i0 = idx ? idx.getX(i) : i;
                const i1 = idx ? idx.getX(i + 1) : i + 1;
                const i2 = idx ? idx.getX(i + 2) : i + 2;
                vA.fromBufferAttribute(pos, i0).applyMatrix4(mat);
                vB.fromBufferAttribute(pos, i1).applyMatrix4(mat);
                vC.fromBufferAttribute(pos, i2).applyMatrix4(mat);
                cb.subVectors(vC, vB);
                ab.subVectors(vA, vB);
                cb.cross(ab).normalize();
                dv.setFloat32(offset, cb.x, true); offset += 4;
                dv.setFloat32(offset, cb.y, true); offset += 4;
                dv.setFloat32(offset, cb.z, true); offset += 4;
                for (const v of [vA, vB, vC]) {
                    dv.setFloat32(offset, v.x, true); offset += 4;
                    dv.setFloat32(offset, v.y, true); offset += 4;
                    dv.setFloat32(offset, v.z, true); offset += 4;
                }
                dv.setUint16(offset, 0, true); offset += 2;
            }
        });

        const blob = new Blob([buf], { type: 'application/octet-stream' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
    }

    const Graphics3D = {
        renderSingleGear,
        renderAssembly,
        resetView,
        resizeAll,
        setAnimationRunning,
        setAssemblyPhase,
        setAssemblyRotateDir,
        setAssemblySpeed,
        exportViewerSTL
    };

    if (typeof module !== 'undefined' && module.exports) module.exports = Graphics3D;
    root.Graphics3D = Graphics3D;
})(typeof window !== 'undefined' ? window : globalThis);
