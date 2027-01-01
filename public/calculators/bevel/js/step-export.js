/**
 * step-export.js — Pure JavaScript ISO 10303-21 (AP214) Watertight B-Rep STEP Exporter
 * for Bevel & Hypoid Gears (Straight, Zerol, Spiral, Hypoid; Counterbored Flanges,
 * Bore & Mounting Bolt Holes, and Meshed 3D Assemblies).
 *
 * - Tooth flanks, root fillets, & tip lands: Smooth clamped cubic B-spline surfaces
 *   (exact local transverse involute + C1-tangent root fillets + spiral twist).
 * - Outer rim, counterbore wall, center bore, & mounting bolt holes: Exact CYLINDRICAL_SURFACE.
 * - Back face, counterbore shoulder, recessed flange, & flat pinion toe face: Exact PLANE.
 * - Full assembly: AP214 NEXT_ASSEMBLY_USAGE_OCCURRENCE placement at exact shaft angle Σ,
 *   hypoid offset a, and meshed roll phase.
 */
(function (root) {
    'use strict';

    const DEG2RAD = Math.PI / 180;
    const sind = d => Math.sin(d * DEG2RAD);
    const cosd = d => Math.cos(d * DEG2RAD);
    const tand = d => Math.tan(d * DEG2RAD);

    // =========================================================================
    // 1. NUMERICAL HELPERS & CLAMPED B-SPLINE INTERPOLATION
    // =========================================================================
    function fmtNum(v) {
        if (!isFinite(v) || Math.abs(v) < 1e-11) return '0.';
        let s = v.toFixed(6);
        s = s.replace(/0+$/, '');
        if (s === '-0.') return '0.';
        return s;
    }

    function evalBasis3(u, U, nCtrl) {
        const p = 3;
        let span = p;
        if (u >= U[nCtrl]) {
            span = nCtrl - 1;
        } else {
            let lo = p, hi = nCtrl;
            while (lo <= hi) {
                const mid = (lo + hi) >> 1;
                if (u < U[mid]) hi = mid - 1;
                else if (u >= U[mid + 1]) lo = mid + 1;
                else { span = mid; break; }
            }
        }
        const N = [1, 0, 0, 0];
        const left = [0, 0, 0, 0];
        const right = [0, 0, 0, 0];
        for (let j = 1; j <= p; j++) {
            left[j] = u - U[span + 1 - j];
            right[j] = U[span + j] - u;
            let saved = 0;
            for (let r = 0; r < j; r++) {
                const denom = right[r + 1] + left[j - r];
                const temp = denom > 1e-14 ? (N[r] / denom) : 0;
                N[r] = saved + right[r + 1] * temp;
                saved = left[j - r] * temp;
            }
            N[j] = saved;
        }
        return { span, N };
    }

    function solveLinearSystem(A, rhs) {
        const n = rhs.length;
        const M = A.map((row, idx) => {
            const r = new Float64Array(n + 1);
            r.set(row);
            r[n] = rhs[idx];
            return r;
        });
        for (let i = 0; i < n; i++) {
            let piv = i;
            for (let r = i + 1; r < n; r++) {
                if (Math.abs(M[r][i]) > Math.abs(M[piv][i])) piv = r;
            }
            if (piv !== i) { const tmp = M[i]; M[i] = M[piv]; M[piv] = tmp; }
            const diag = M[i][i] || 1e-12;
            for (let r = i + 1; r < n; r++) {
                const f = M[r][i] / diag;
                for (let c = i; c <= n; c++) M[r][c] -= f * M[i][c];
            }
        }
        const sol = new Float64Array(n);
        for (let i = n - 1; i >= 0; i--) {
            let s = M[i][n];
            for (let c = i + 1; c < n; c++) s -= M[i][c] * sol[c];
            sol[i] = s / (M[i][i] || 1e-12);
        }
        return sol;
    }

    function buildUniformClampedBasis(n) {
        if (n <= 2) return { degree: 1, knots: [0, 1], mults: [2, 2], A: null };
        if (n === 3) return { degree: 2, knots: [0, 1], mults: [3, 3], A: null };
        const p = 3;
        const params = new Float64Array(n);
        for (let i = 0; i < n; i++) params[i] = i / (n - 1);
        const mKnot = n + p + 1;
        const U = new Float64Array(mKnot);
        for (let i = 0; i <= p; i++) U[i] = 0.0;
        for (let i = n; i < mKnot; i++) U[i] = 1.0;
        for (let j = 1; j <= n - p - 1; j++) {
            U[j + p] = (params[j] + params[j + 1] + params[j + 2]) / 3.0;
        }
        const A = Array.from({ length: n }, () => new Float64Array(n));
        A[0][0] = 1;
        A[n - 1][n - 1] = 1;
        for (let i = 1; i < n - 1; i++) {
            const { span, N } = evalBasis3(params[i], U, n);
            for (let k = 0; k <= 3; k++) {
                const col = span - 3 + k;
                if (col >= 0 && col < n) A[i][col] = N[k];
            }
        }
        const knots = [], mults = [];
        for (let i = 0; i < mKnot; i++) {
            if (knots.length === 0 || Math.abs(U[i] - knots[knots.length - 1]) > 1e-9) {
                knots.push(U[i]); mults.push(1);
            } else {
                mults[mults.length - 1]++;
            }
        }
        return { degree: 3, knots, mults, A };
    }

    function fitCurve1D(pts, basis) {
        const n = pts.length;
        if (n <= 2) {
            return { degree: 1, ctrl: pts.map(p => ({ x: p.x, y: p.y, z: p.z })), knots: [0, 1], mults: [2, 2] };
        }
        if (n === 3) {
            const q1 = {
                x: 2 * pts[1].x - 0.5 * (pts[0].x + pts[2].x),
                y: 2 * pts[1].y - 0.5 * (pts[0].y + pts[2].y),
                z: 2 * pts[1].z - 0.5 * (pts[0].z + pts[2].z)
            };
            return {
                degree: 2,
                ctrl: [{ x: pts[0].x, y: pts[0].y, z: pts[0].z }, q1, { x: pts[2].x, y: pts[2].y, z: pts[2].z }],
                knots: [0, 1], mults: [3, 3]
            };
        }
        const b = basis || buildUniformClampedBasis(n);
        const qx = solveLinearSystem(b.A, pts.map(p => p.x));
        const qy = solveLinearSystem(b.A, pts.map(p => p.y));
        const qz = solveLinearSystem(b.A, pts.map(p => p.z));
        const ctrl = [];
        for (let i = 0; i < n; i++) ctrl.push({ x: qx[i], y: qy[i], z: qz[i] });
        ctrl[0] = { x: pts[0].x, y: pts[0].y, z: pts[0].z };
        ctrl[n - 1] = { x: pts[n - 1].x, y: pts[n - 1].y, z: pts[n - 1].z };
        return { degree: b.degree, ctrl, knots: b.knots, mults: b.mults };
    }

    /**
     * Exact tensor-product B-spline surface interpolation of a 3D point grid `grid[u][v]`.
     * Guarantees exact boundary curves matching `fitCurve1D` along u=0, u=nU-1, v=0, v=nV-1!
     */
    function fitSurfaceGrid(grid, basisU, basisV) {
        const nU = grid.length;
        const nV = grid[0].length;
        const bU = basisU || buildUniformClampedBasis(nU);
        const bV = basisV || buildUniformClampedBasis(nV);

        // Pass 1: fit along U for each V column
        const mid = Array.from({ length: nU }, () => new Array(nV));
        for (let j = 0; j < nV; j++) {
            const col = [];
            for (let i = 0; i < nU; i++) col.push(grid[i][j]);
            const fitted = fitCurve1D(col, bU);
            for (let i = 0; i < nU; i++) mid[i][j] = fitted.ctrl[i];
        }
        // Pass 2: fit along V for each U control row
        const ctrlGrid = Array.from({ length: nU }, () => new Array(nV));
        for (let i = 0; i < nU; i++) {
            const fitted = fitCurve1D(mid[i], bV);
            for (let j = 0; j < nV; j++) ctrlGrid[i][j] = fitted.ctrl[j];
        }
        return {
            uDeg: bU.degree, vDeg: bV.degree,
            uKnots: bU.knots, uMults: bU.mults,
            vKnots: bV.knots, vMults: bV.mults,
            ctrlGrid
        };
    }

    // =========================================================================
    // 2. STEP AP214 ENTITY WRITER
    // =========================================================================
    class StepWriter {
        constructor(docName) {
            this.docName = String(docName || 'BevelGear').replace(/['\r\n]/g, '_');
            this.lines = [];
            this.nextId = 1;
        }

        add(entityStr) {
            const id = this.nextId++;
            this.lines.push(`#${id}=${entityStr};`);
            return id;
        }

        pt(x, y, z) {
            return this.add(`CARTESIAN_POINT('',(${fmtNum(x)},${fmtNum(y)},${fmtNum(z)}))`);
        }

        dir(x, y, z) {
            const len = Math.hypot(x, y, z) || 1;
            return this.add(`DIRECTION('',(${fmtNum(x / len)},${fmtNum(y / len)},${fmtNum(z / len)}))`);
        }

        axis2(ox, oy, oz, zx, zy, zz, xx, xy, xz) {
            const p = this.pt(ox, oy, oz);
            const dz = this.dir(zx, zy, zz);
            const dx = this.dir(xx, xy, xz);
            return this.add(`AXIS2_PLACEMENT_3D('',#${p},#${dz},#${dx})`);
        }

        vertex(x, y, z) {
            const p = this.pt(x, y, z);
            return this.add(`VERTEX_POINT('',#${p})`);
        }

        lineCurve(p0, p1) {
            const dx = p1.x - p0.x, dy = p1.y - p0.y, dz = p1.z - p0.z;
            const len = Math.hypot(dx, dy, dz) || 1;
            const o = this.pt(p0.x, p0.y, p0.z);
            const d = this.dir(dx / len, dy / len, dz / len);
            const vec = this.add(`VECTOR('',#${d},1.)`);
            return this.add(`LINE('',#${o},#${vec})`);
        }

        bSplineCurve(spline) {
            const ctrlIds = spline.ctrl.map(p => `#${this.pt(p.x, p.y, p.z)}`).join(',');
            const multStr = spline.mults.join(',');
            const knotStr = spline.knots.map(fmtNum).join(',');
            return this.add(
                `B_SPLINE_CURVE_WITH_KNOTS('',${spline.degree},(${ctrlIds}),.UNSPECIFIED.,.F.,.F.,(${multStr}),(${knotStr}),.UNSPECIFIED.)`
            );
        }

        bSplineSurface(surf) {
            const rowsStr = surf.ctrlGrid.map(row =>
                '(' + row.map(p => `#${this.pt(p.x, p.y, p.z)}`).join(',') + ')'
            ).join(',');
            return this.add(
                `B_SPLINE_SURFACE_WITH_KNOTS('',${surf.uDeg},${surf.vDeg},(${rowsStr}),.UNSPECIFIED.,.F.,.F.,.F.,(${surf.uMults.join(',')}),(${surf.vMults.join(',')}),(${surf.uKnots.map(fmtNum).join(',')}),(${surf.vKnots.map(fmtNum).join(',')}),.UNSPECIFIED.)`
            );
        }

        edgeCurve(vStart, vEnd, curveId) {
            return this.add(`EDGE_CURVE('',#${vStart},#${vEnd},#${curveId},.T.)`);
        }

        orientedEdge(edgeId, sense) {
            return this.add(`ORIENTED_EDGE('',*,*,#${edgeId},${sense ? '.T.' : '.F.'})`);
        }

        edgeLoop(oeIds) {
            return this.add(`EDGE_LOOP('',(${oeIds.map(id => `#${id}`).join(',')}))`);
        }

        faceOuterBound(loopId) {
            return this.add(`FACE_OUTER_BOUND('',#${loopId},.T.)`);
        }

        faceBound(loopId) {
            return this.add(`FACE_BOUND('',#${loopId},.T.)`);
        }

        advancedFace(boundIds, surfId, sameSense) {
            return this.add(`ADVANCED_FACE('',(${boundIds.map(id => `#${id}`).join(',')}),#${surfId},${sameSense ? '.T.' : '.F.'})`);
        }

        createContext() {
            const lenUnit = this.add(`(LENGTH_UNIT()NAMED_UNIT(*)SI_UNIT(.MILLI.,.METRE.))`);
            const angUnit = this.add(`(NAMED_UNIT(*)PLANE_ANGLE_UNIT()SI_UNIT($,.RADIAN.))`);
            const solUnit = this.add(`(NAMED_UNIT(*)SOLID_ANGLE_UNIT()SI_UNIT($,.STERADIAN.))`);
            const unc = this.add(`UNCERTAINTY_MEASURE_WITH_UNIT(LENGTH_MEASURE(1.E-04),#${lenUnit},'distance_accuracy_value','Maximum model space distance between geometric entities')`);
            const ctx = this.add(`(GEOMETRIC_REPRESENTATION_CONTEXT(3)GLOBAL_UNCERTAINTY_ASSIGNED_CONTEXT((#${unc}))GLOBAL_UNIT_ASSIGNED_CONTEXT((#${lenUnit},#${angUnit},#${solUnit}))REPRESENTATION_CONTEXT('Context3D','3D Context with UNIT and UNCERTAINTY'))`);
            const appCtx = this.add(`APPLICATION_CONTEXT('automotive_design')`);
            this.add(`APPLICATION_PROTOCOL_DEFINITION('international standard','automotive_design',2000,#${appCtx})`);
            const prodCtx = this.add(`PRODUCT_CONTEXT('',#${appCtx},'mechanical')`);
            const defCtx = this.add(`PRODUCT_DEFINITION_CONTEXT('part definition',#${appCtx},'design')`);
            return { ctx, prodCtx, defCtx };
        }

        createProductPart(name, ctxBundle, repItemId) {
            const safeName = String(name || 'BevelGear').replace(/['\r\n]/g, '_');
            const prod = this.add(`PRODUCT('${safeName}','${safeName}','',(#${ctxBundle.prodCtx}))`);
            const pdf = this.add(`PRODUCT_DEFINITION_FORMATION('','',#${prod})`);
            const pd = this.add(`PRODUCT_DEFINITION('design','',#${pdf},#${ctxBundle.defCtx})`);
            const pds = this.add(`PRODUCT_DEFINITION_SHAPE('','',#${pd})`);
            const origin = this.axis2(0, 0, 0, 0, 0, 1, 1, 0, 0);
            const items = repItemId ? `#${origin},#${repItemId}` : `#${origin}`;
            const shapeRep = repItemId
                ? this.add(`ADVANCED_BREP_SHAPE_REPRESENTATION('${safeName}',(${items}),#${ctxBundle.ctx})`)
                : this.add(`SHAPE_REPRESENTATION('${safeName}',(${items}),#${ctxBundle.ctx})`);
            this.add(`SHAPE_DEFINITION_REPRESENTATION(#${pds},#${shapeRep})`);
            this.add(`PRODUCT_RELATED_PRODUCT_CATEGORY('part',$,(#${prod}))`);
            return { prod, pdf, pd, pds, shapeRep, origin };
        }

        toString() {
            const now = new Date().toISOString().replace(/\.\d+Z$/, '');
            const header = [
                'ISO-10303-21;',
                'HEADER;',
                `FILE_DESCRIPTION(('Bevel & Hypoid Gear B-Rep Solid (ISO 23509:2016)'),'2;1');`,
                `FILE_NAME('${this.docName}.step','${now}',('Bevel Gear Design'),(''),'step-export.js','Bevel Gear Design','');`,
                `FILE_SCHEMA(('AUTOMOTIVE_DESIGN { 1 0 10303 214 1 1 1 1 }'));`,
                'ENDSEC;',
                'DATA;'
            ].join('\n');
            return `${header}\n${this.lines.join('\n')}\nENDSEC;\nEND-ISO-10303-21;\n`;
        }
    }

    /**
     * Builds a watertight cylindrical hole/wall feature split into 2 semicircular arcs along [z0, z1] (z0 < z1).
     */
    function buildCylinderFeature(w, cx, cy, r, z0, z1, isOuter) {
        const vF0 = w.vertex(cx + r, cy, z0);
        const vF1 = w.vertex(cx - r, cy, z0);
        const vB0 = w.vertex(cx + r, cy, z1);
        const vB1 = w.vertex(cx - r, cy, z1);

        const axF = w.axis2(cx, cy, z0, 0, 0, 1, 1, 0, 0);
        const axB = w.axis2(cx, cy, z1, 0, 0, 1, 1, 0, 0);
        const cF1 = w.add(`CIRCLE('',#${axF},${fmtNum(r)})`);
        const cF2 = w.add(`CIRCLE('',#${axF},${fmtNum(r)})`);
        const cB1 = w.add(`CIRCLE('',#${axB},${fmtNum(r)})`);
        const cB2 = w.add(`CIRCLE('',#${axB},${fmtNum(r)})`);

        const eF1 = w.edgeCurve(vF0, vF1, cF1);
        const eF2 = w.edgeCurve(vF1, vF0, cF2);
        const eB1 = w.edgeCurve(vB0, vB1, cB1);
        const eB2 = w.edgeCurve(vB1, vB0, cB2);

        const l0 = w.lineCurve({ x: cx + r, y: cy, z: z0 }, { x: cx + r, y: cy, z: z1 });
        const l1 = w.lineCurve({ x: cx - r, y: cy, z: z0 }, { x: cx - r, y: cy, z: z1 });
        const eS0 = w.edgeCurve(vF0, vB0, l0);
        const eS1 = w.edgeCurve(vF1, vB1, l1);

        const cylSurf = w.add(`CYLINDRICAL_SURFACE('',#${axF},${fmtNum(r)})`);

        let f1, f2;
        if (isOuter) {
            const loop1 = w.edgeLoop([
                w.orientedEdge(eF1, true), w.orientedEdge(eS1, true),
                w.orientedEdge(eB1, false), w.orientedEdge(eS0, false)
            ]);
            const loop2 = w.edgeLoop([
                w.orientedEdge(eF2, true), w.orientedEdge(eS0, true),
                w.orientedEdge(eB2, false), w.orientedEdge(eS1, false)
            ]);
            f1 = w.advancedFace([w.faceOuterBound(loop1)], cylSurf, true);
            f2 = w.advancedFace([w.faceOuterBound(loop2)], cylSurf, true);
        } else {
            const loop1 = w.edgeLoop([
                w.orientedEdge(eF1, false), w.orientedEdge(eS0, true),
                w.orientedEdge(eB1, true), w.orientedEdge(eS1, false)
            ]);
            const loop2 = w.edgeLoop([
                w.orientedEdge(eF2, false), w.orientedEdge(eS1, true),
                w.orientedEdge(eB2, true), w.orientedEdge(eS0, false)
            ]);
            f1 = w.advancedFace([w.faceOuterBound(loop1)], cylSurf, false);
            f2 = w.advancedFace([w.faceOuterBound(loop2)], cylSurf, false);
        }
        return { frontEdges: [eF1, eF2], backEdges: [eB1, eB2], faces: [f1, f2] };
    }

    // =========================================================================
    // 3. BEVEL / HYPOID GEAR B-REP SOLID BUILDER (MANIFOLD_SOLID_BREP)
    // =========================================================================
    function buildBevelGearSolidBRep(w, geom, isPinion, blankOpts = {}, name = 'BevelGear') {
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
        const tanA = Math.tan(alpha);

        const cbEnabled = Boolean(isPinion ? (blankOpts.cb1 ?? false) : (blankOpts.cb2 ?? true));
        const rawBore = isPinion ? blankOpts.bore1 : blankOpts.bore2;
        const defaultBore = Math.max(0, (isPinion ? geom.dfi1 : geom.dfi2) - (cbEnabled ? 8 : 4) * geom.mmn);
        const boreR = Math.max(0, (rawBore !== undefined && rawBore !== null && Number.isFinite(Number(rawBore))) ? Number(rawBore) : defaultBore) / 2;
        const backing = Math.max(isPinion ? geom.he1 : geom.he2, Number(isPinion ? blankOpts.backing1 : blankOpts.backing2) || (isPinion ? geom.he1 * 1.3 : geom.he2 * 1.3));

        const sD = sind(delta), cD = cosd(delta);
        const pitchStep = (2 * Math.PI) / z;
        const smt = isPinion ? geom.smt1 : geom.smt2;
        const toothFrac = Math.max(0.28, Math.min(0.68, smt / ((Math.PI * (isPinion ? geom.dm1 : geom.dm2)) / z)));
        const rho_a0 = isPinion ? (geom.rho_a01 || 0.25 * geom.mmn) : (geom.rho_a02 || 0.25 * geom.mmn);

        const isCurved = Math.abs(beta_m) > 1.0 || Math.abs(beta_e - beta_i) > 0.5;
        const zPitch0 = tzm - bi * cD, rPitch0 = Math.max(1, Ri * sD);
        const zPitch1 = tzm + be * cD, rPitch1 = Math.max(1, Re * sD);
        const zTipI = zPitch0 - hai * sD, rTipI = rPitch0 + hai * cD;
        const zTipE = zPitch1 - hae * sD, rTipE = rPitch1 + hae * cD;
        const zRootI = zPitch0 + hfi * sD;
        const zRootE = zPitch1 + hfe * sD;
        const sRootCut = (zTipE > zTipI + 1e-6) ? (zRootI - zTipI) / (zTipE - zTipI) : 1;
        const useFullFlatToe = (zTipE > zTipI + 1e-6) && (sRootCut > 0) && (sRootCut <= 0.38);

        let zToeFlatCut = -Infinity;
        if (!useFullFlatToe && zTipE > zTipI + 1e-6 && sD > 0.15) {
            const tanDa = (rTipE - rTipI) / (zTipE - zTipI);
            const cotD = cD / sD;
            const dzFlat = (1.5 * geom.mmn) / Math.max(0.2, tanDa + cotD);
            const maxDz = Math.min((zTipE - zTipI) * 0.85, (hai + 0.25 * hfi) * sD);
            const dzClamped = Math.max(0, Math.min(dzFlat, maxDz));
            if (dzClamped > 1e-4) zToeFlatCut = zTipI + dzClamped;
        }

        // Dense spiral-angle LUT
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
            return spiralLUT[i0] + (sc - i0) * (spiralLUT[i0 + 1] - spiralLUT[i0]);
        };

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

        const evalCrossSectionParams = (st) => {
            const rSafe = Math.max(1, st.rPitch);
            const cosBeta = Math.max(0.45, cosd(st.bDeg));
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

            const involuteHalfArc = (h) => {
                const rV = rVirt + h;
                let arc;
                if (rV <= rBase * 1.0001) {
                    arc = rV * angBase;
                } else {
                    const phi = Math.acos(Math.min(1, rBase / rV));
                    arc = rV * (angBase - (Math.tan(phi) - phi));
                }
                return Math.max(0.04 * pitchStep * rSafe, Math.min(0.485 * pitchStep * rSafe, arc));
            };
            const flankSlope = (h) => {
                const dh = Math.max(1e-4, 0.005 * (st.ha + st.hf));
                return (involuteHalfArc(h + dh) - involuteHalfArc(h - dh)) / (2 * dh);
            };
            const desiredRhoTrans = (rho_a0 / cosBeta) * (st.R / Math.max(1, Rm));
            const hTrial = Math.min(0, -st.hf + desiredRhoTrans * (1 - sinAt));
            const rVTrial = rVirt + hTrial;
            const phiJoin = rVTrial > rBase * 1.0001 ? Math.acos(Math.min(1, rBase / rVTrial)) : 0;
            const maxFilletH = Math.min(st.hf * 0.85, (st.ha + st.hf) * 0.45);
            const filletH = Math.max(0.02, Math.min(desiredRhoTrans * Math.max(0.35, 1 - Math.sin(phiJoin)), maxFilletH));
            const hJoin = -st.hf + filletH;
            const xJoin = involuteHalfArc(hJoin);
            const dxDh = flankSlope(hJoin);
            const maxRootX = 0.498 * pitchStep * rSafe;
            const xCorner = Math.max(0.02 * pitchStep * rSafe, Math.min(maxRootX - 0.01, xJoin - dxDh * filletH));
            const legLen = Math.hypot(xJoin - xCorner, filletH);
            const xRootTan = Math.min(maxRootX, xCorner + legLen);
            return { rSafe, involuteHalfArc, hJoin, xJoin, xCorner, xRootTan, hf: st.hf };
        };

        // Compact, CAD-grade station counts for smooth cubic NURBS surfaces
        const nV = isCurved ? 6 : 2;
        const nTipU = 3;     // left tip corner, mid tip, right tip corner
        const nValleyU = 9;  // right tip -> right flank -> root -> left flank -> left tip (next tooth)
        const basisV = buildUniformClampedBasis(nV);
        const basisTipU = buildUniformClampedBasis(nTipU);
        const basisValU = buildUniformClampedBasis(nValleyU);
        const basisLin = buildUniformClampedBasis(2);

        const toPt3 = (ang, r, zVal) => ({ x: r * Math.cos(ang), y: r * Math.sin(ang), z: zVal });

        // Build 2*z closed segment grids: for each tooth t = 0..z-1:
        //   seg 2*t     = tip land [nTipU][nV] (left corner -> right corner, CCW in +Z)
        //   seg 2*t + 1 = valley   [nValleyU][nV] (right corner of tooth t -> root -> left corner of tooth t+1)
        const nx = -sD, nr = cD;
        const makeProfilePt = (tParam, stBase, pBase, uRef, evalFn) => {
            if (!useFullFlatToe) {
                const { ang, h } = evalFn(stBase, pBase);
                return [ang + stBase.twist, Math.max(boreR + 1.2, stBase.rPitch + h * nr), stBase.zPitch + h * nx];
            }
            const z0 = zRootI - uRef * (hai + hfi) * sD;
            const z1 = zRootE - uRef * (hae + hfe) * sD;
            const sStart = Math.max(0, Math.min(0.85, (zRootI - z0) / Math.max(1e-4, z1 - z0)));
            const sLoc = sStart + tParam * (1 - sStart);
            const stLoc = makeConeState(sLoc);
            const pLoc = evalCrossSectionParams(stLoc);
            const { ang, h } = evalFn(stLoc, pLoc);
            const zVal = (tParam === 0) ? zRootI : (stLoc.zPitch + h * nx);
            return [ang + stLoc.twist, Math.max(boreR + 1.2, stLoc.rPitch + h * nr), zVal];
        };

        // Precompute template tip [nTipU][nV] and valley [nValleyU][nV] in (ang, r, z) for tooth 0
        const tipTpl = Array.from({ length: nTipU }, () => new Array(nV));
        const valTpl = Array.from({ length: nValleyU }, () => new Array(nV));

        for (let j = 0; j < nV; j++) {
            const tParam = j / (nV - 1);
            const stB = makeConeState(tParam);
            const pB = evalCrossSectionParams(stB);
            const totalH = Math.max(1e-4, stB.ha + stB.hf);

            // Tip points: left (-1) -> mid (0) -> right (+1)
            for (let i = 0; i < nTipU; i++) {
                const frac = -1 + 2 * (i / (nTipU - 1));
                tipTpl[i][j] = makeProfilePt(tParam, stB, pB, 1.0, (sL, pL) => {
                    const xTip = pL.involuteHalfArc(sL.ha);
                    const halfTip = Math.min(0.47 * pitchStep, Math.max(0.05 * pitchStep, xTip / pL.rSafe));
                    return { ang: frac * halfTip, h: sL.ha };
                });
            }

            // Valley points (9 points from right tip corner of tooth 0 -> root midpoint -> left tip corner of tooth 1):
            //   0: right tip corner (exact match to tipTpl[nTipU-1])
            //   1: upper-mid right flank
            //   2: right flank/fillet join (hJoin)
            //   3: mid right fillet (Bezier t=0.5)
            //   4: root midpoint (between tooth 0 and tooth 1, ang = +0.5*pitchStep, h = -hf)
            //   5: mid left fillet of tooth 1 (Bezier t=0.5)
            //   6: left flank/fillet join of tooth 1
            //   7: upper-mid left flank of tooth 1
            //   8: left tip corner of tooth 1 (exact match to tipTpl[0] + pitchStep)
            const uJoin = Math.max(0, Math.min(1, (pB.hJoin + stB.hf) / totalH));
            const uMidFlank = 0.5 * (uJoin + 1.0);
            const uMidFillet = 0.25 * uJoin;

            valTpl[0][j] = tipTpl[nTipU - 1][j];
            valTpl[1][j] = makeProfilePt(tParam, stB, pB, uMidFlank, (sL, pL) => {
                const h = 0.5 * (pL.hJoin + sL.ha);
                const ang = Math.min(0.48 * pitchStep, Math.max(0.04 * pitchStep, pL.involuteHalfArc(h) / pL.rSafe));
                return { ang: +ang, h };
            });
            valTpl[2][j] = makeProfilePt(tParam, stB, pB, uJoin, (sL, pL) => {
                const ang = Math.min(0.48 * pitchStep, Math.max(0.04 * pitchStep, pL.xJoin / pL.rSafe));
                return { ang: +ang, h: pL.hJoin };
            });
            valTpl[3][j] = makeProfilePt(tParam, stB, pB, uMidFillet, (sL, pL) => {
                const xArc = 0.25 * pL.xRootTan + 0.5 * pL.xCorner + 0.25 * pL.xJoin;
                const hArc = 0.75 * (-pL.hf) + 0.25 * pL.hJoin;
                const ang = Math.min(0.498 * pitchStep, Math.max(0.01 * pitchStep, xArc / pL.rSafe));
                return { ang: +ang, h: hArc };
            });
            valTpl[4][j] = makeProfilePt(tParam, stB, pB, 0.0, (sL) => ({ ang: 0.5 * pitchStep, h: -sL.hf }));
            valTpl[5][j] = makeProfilePt(tParam, stB, pB, uMidFillet, (sL, pL) => {
                const xArc = 0.25 * pL.xRootTan + 0.5 * pL.xCorner + 0.25 * pL.xJoin;
                const hArc = 0.75 * (-pL.hf) + 0.25 * pL.hJoin;
                const ang = Math.min(0.498 * pitchStep, Math.max(0.01 * pitchStep, xArc / pL.rSafe));
                return { ang: pitchStep - ang, h: hArc };
            });
            valTpl[6][j] = makeProfilePt(tParam, stB, pB, uJoin, (sL, pL) => {
                const ang = Math.min(0.48 * pitchStep, Math.max(0.04 * pitchStep, pL.xJoin / pL.rSafe));
                return { ang: pitchStep - ang, h: pL.hJoin };
            });
            valTpl[7][j] = makeProfilePt(tParam, stB, pB, uMidFlank, (sL, pL) => {
                const h = 0.5 * (pL.hJoin + sL.ha);
                const ang = Math.min(0.48 * pitchStep, Math.max(0.04 * pitchStep, pL.involuteHalfArc(h) / pL.rSafe));
                return { ang: pitchStep - ang, h };
            });
            valTpl[8][j] = [tipTpl[0][j][0] + pitchStep, tipTpl[0][j][1], tipTpl[0][j][2]];
        }

        const nSegs = 2 * z;
        const segGrids = new Array(nSegs);
        const segBasesU = new Array(nSegs);
        for (let t = 0; t < z; t++) {
            const baseA = t * pitchStep;
            segGrids[2 * t] = tipTpl.map(row => row.map(p => toPt3(baseA + p[0], p[1], p[2])));
            segBasesU[2 * t] = basisTipU;
            segGrids[2 * t + 1] = valTpl.map(row => row.map(p => toPt3(baseA + p[0], p[1], p[2])));
            segBasesU[2 * t + 1] = basisValU;
        }

        // Exact key dimensions (matched 1:1 with graphics3D.js)
        const stToe0 = makeConeState(0);
        const stHeel0 = makeConeState(1);
        const zFront = stToe0.zPitch + stToe0.hf * sD;
        const zHeelRoot = stHeel0.zPitch + stHeel0.hf * sD;
        const zBack = zHeelRoot + backing;
        const rToeRoot = Math.max(boreR + 1.2, stToe0.rPitch - stToe0.hf * cD);
        const rOuter = Math.max(boreR + 1.2, stHeel0.rPitch - stHeel0.hf * cD);
        const rBoreSafe = Math.max(0.5, boreR);

        // Counterbore & mounting holes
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

        const rWebOuter = useCounterbore ? rCB : rToeRoot;
        const rawNumHoles = isPinion ? blankOpts.numHoles1 : (blankOpts.numHoles2 ?? 6);
        const rawBCD = isPinion ? blankOpts.bcd1 : blankOpts.bcd2;
        const rawHoleDia = isPinion ? blankOpts.holeDia1 : blankOpts.holeDia2;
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

        // Create shared corner vertices for toe tooth profile, heel tooth profile, outer heel rim, outer back rim, and (if !useFullFlatToe) toe root rim
        const vToe = new Array(nSegs);
        const vHeel = new Array(nSegs);
        const vRimHeel = new Array(nSegs);
        const vRimBack = new Array(nSegs);
        const vRimToe = useFullFlatToe ? null : new Array(nSegs);
        const ptRimHeel = new Array(nSegs);
        const ptRimBack = new Array(nSegs);
        const ptRimToe = useFullFlatToe ? null : new Array(nSegs);

        for (let k = 0; k < nSegs; k++) {
            const pT = segGrids[k][0][0];
            const pH = segGrids[k][0][nV - 1];
            vToe[k] = w.vertex(pT.x, pT.y, pT.z);
            vHeel[k] = w.vertex(pH.x, pH.y, pH.z);

            const angH = Math.atan2(pH.y, pH.x);
            ptRimHeel[k] = { x: rOuter * Math.cos(angH), y: rOuter * Math.sin(angH), z: zHeelRoot };
            ptRimBack[k] = { x: rOuter * Math.cos(angH), y: rOuter * Math.sin(angH), z: zBack };
            vRimHeel[k] = w.vertex(ptRimHeel[k].x, ptRimHeel[k].y, ptRimHeel[k].z);
            vRimBack[k] = w.vertex(ptRimBack[k].x, ptRimBack[k].y, ptRimBack[k].z);

            if (!useFullFlatToe) {
                const angT = Math.atan2(pT.y, pT.x);
                ptRimToe[k] = { x: rToeRoot * Math.cos(angT), y: rToeRoot * Math.sin(angT), z: zFront };
                vRimToe[k] = w.vertex(ptRimToe[k].x, ptRimToe[k].y, ptRimToe[k].z);
            }
        }

        // Shared side edges along tip corners (toe -> heel)
        const eSide = new Array(nSegs);
        const eHeelRadial = new Array(nSegs);
        const eRimSeam = new Array(nSegs);
        const eToeRadial = useFullFlatToe ? null : new Array(nSegs);

        for (let k = 0; k < nSegs; k++) {
            const sidePts = [];
            for (let j = 0; j < nV; j++) sidePts.push(segGrids[k][0][j]);
            const cSide = nV <= 2
                ? w.lineCurve(sidePts[0], sidePts[nV - 1])
                : w.bSplineCurve(fitCurve1D(sidePts, basisV));
            eSide[k] = w.edgeCurve(vToe[k], vHeel[k], cSide);

            const pH = segGrids[k][0][nV - 1];
            eHeelRadial[k] = w.edgeCurve(vHeel[k], vRimHeel[k], w.lineCurve(pH, ptRimHeel[k]));
            eRimSeam[k] = w.edgeCurve(vRimHeel[k], vRimBack[k], w.lineCurve(ptRimHeel[k], ptRimBack[k]));

            if (!useFullFlatToe) {
                const pT = segGrids[k][0][0];
                eToeRadial[k] = w.edgeCurve(vToe[k], vRimToe[k], w.lineCurve(pT, ptRimToe[k]));
            }
        }

        // Shared circular axes for outer rim & toe root rim
        const axRimHeel = w.axis2(0, 0, zHeelRoot, 0, 0, 1, 1, 0, 0);
        const axRimBack = w.axis2(0, 0, zBack, 0, 0, 1, 1, 0, 0);
        const axRimToe = useFullFlatToe ? null : w.axis2(0, 0, zFront, 0, 0, 1, 1, 0, 0);
        const cylOuterSurf = w.add(`CYLINDRICAL_SURFACE('',#${axRimHeel},${fmtNum(rOuter)})`);

        const eToe = new Array(nSegs);
        const eHeel = new Array(nSegs);
        const eRimHeel = new Array(nSegs);
        const eRimBack = new Array(nSegs);
        const eRimToe = useFullFlatToe ? null : new Array(nSegs);

        const faces = [];

        // 1. Tooth surfaces + 2. Heel caps + 3. Outer rim cylinder strips + 4. Toe caps (when !useFullFlatToe)
        for (let k = 0; k < nSegs; k++) {
            const kNext = (k + 1) % nSegs;
            const grid = segGrids[k];
            const bU = segBasesU[k];
            const nU = grid.length;

            // Toe & Heel boundary curves for segment k
            const toePts = [], heelPts = [];
            for (let i = 0; i < nU; i++) {
                toePts.push(grid[i][0]);
                heelPts.push(grid[i][nV - 1]);
            }
            const cToe = w.bSplineCurve(fitCurve1D(toePts, bU));
            const cHeel = w.bSplineCurve(fitCurve1D(heelPts, bU));
            eToe[k] = w.edgeCurve(vToe[k], vToe[kNext], cToe);
            eHeel[k] = w.edgeCurve(vHeel[k], vHeel[kNext], cHeel);

            // Tooth B-spline surface (u: CCW around gear, v: toe -> heel (+Z); du x dv points radially outward!)
            const toothSurfId = w.bSplineSurface(fitSurfaceGrid(grid, bU, basisV));
            const toothLoop = w.edgeLoop([
                w.orientedEdge(eToe[k], true),
                w.orientedEdge(eSide[kNext], true),
                w.orientedEdge(eHeel[k], false),
                w.orientedEdge(eSide[k], false)
            ]);
            faces.push(w.advancedFace([w.faceOuterBound(toothLoop)], toothSurfId, true));

            // Outer rim circles at heel & back
            const cRH = w.add(`CIRCLE('',#${axRimHeel},${fmtNum(rOuter)})`);
            const cRB = w.add(`CIRCLE('',#${axRimBack},${fmtNum(rOuter)})`);
            eRimHeel[k] = w.edgeCurve(vRimHeel[k], vRimHeel[kNext], cRH);
            eRimBack[k] = w.edgeCurve(vRimBack[k], vRimBack[kNext], cRB);

            // Heel cap ruled B-spline surface (u: CCW, v: tooth heel -> outer rim; normal points +Z!)
            const heelRimPts = [];
            const angH0 = Math.atan2(ptRimHeel[k].y, ptRimHeel[k].x);
            let dAngH = Math.atan2(ptRimHeel[kNext].y, ptRimHeel[kNext].x) - angH0;
            while (dAngH < 0) dAngH += 2 * Math.PI;
            while (dAngH > Math.PI) dAngH -= 2 * Math.PI;
            for (let i = 0; i < nU; i++) {
                const a = angH0 + dAngH * (i / (nU - 1));
                heelRimPts.push({ x: rOuter * Math.cos(a), y: rOuter * Math.sin(a), z: zHeelRoot });
            }
            const heelCapGrid = [];
            for (let i = 0; i < nU; i++) heelCapGrid.push([heelPts[i], heelRimPts[i]]);
            const heelCapSurfId = w.bSplineSurface(fitSurfaceGrid(heelCapGrid, bU, basisLin));
            const heelCapLoop = w.edgeLoop([
                w.orientedEdge(eHeel[k], true),
                w.orientedEdge(eHeelRadial[kNext], true),
                w.orientedEdge(eRimHeel[k], false),
                w.orientedEdge(eHeelRadial[k], false)
            ]);
            faces.push(w.advancedFace([w.faceOuterBound(heelCapLoop)], heelCapSurfId, false));

            // Outer cylindrical rim face strip (exact CYLINDRICAL_SURFACE, outward normal)
            const rimLoop = w.edgeLoop([
                w.orientedEdge(eRimHeel[k], true),
                w.orientedEdge(eRimSeam[kNext], true),
                w.orientedEdge(eRimBack[k], false),
                w.orientedEdge(eRimSeam[k], false)
            ]);
            faces.push(w.advancedFace([w.faceOuterBound(rimLoop)], cylOuterSurf, true));

            // Toe cap ruled B-spline surface (only for high-angle wheels where toe is not a single plane)
            if (!useFullFlatToe) {
                const cRT = w.add(`CIRCLE('',#${axRimToe},${fmtNum(rToeRoot)})`);
                eRimToe[k] = w.edgeCurve(vRimToe[k], vRimToe[kNext], cRT);

                const toeRimPts = [];
                const angT0 = Math.atan2(ptRimToe[k].y, ptRimToe[k].x);
                let dAngT = Math.atan2(ptRimToe[kNext].y, ptRimToe[kNext].x) - angT0;
                while (dAngT < 0) dAngT += 2 * Math.PI;
                while (dAngT > Math.PI) dAngT -= 2 * Math.PI;
                for (let i = 0; i < nU; i++) {
                    const a = angT0 + dAngT * (i / (nU - 1));
                    toeRimPts.push({ x: rToeRoot * Math.cos(a), y: rToeRoot * Math.sin(a), z: zFront });
                }
                const toeCapGrid = [];
                for (let i = 0; i < nU; i++) toeCapGrid.push([toePts[i], toeRimPts[i]]);
                const toeCapSurfId = w.bSplineSurface(fitSurfaceGrid(toeCapGrid, bU, basisLin));
                const toeCapLoop = w.edgeLoop([
                    w.orientedEdge(eToe[k], false),
                    w.orientedEdge(eToeRadial[k], true),
                    w.orientedEdge(eRimToe[k], true),
                    w.orientedEdge(eToeRadial[kNext], false)
                ]);
                faces.push(w.advancedFace([w.faceOuterBound(toeCapLoop)], toeCapSurfId, true));
            }
        }

        // 5. Center bore & mounting bolt holes (exact CYLINDRICAL_SURFACE from zWeb to zBack)
        const boreFeat = buildCylinderFeature(w, 0, 0, rBoreSafe, zWeb, zBack, false);
        faces.push(...boreFeat.faces);
        const holeFeats = boltHoles.map(h => {
            const f = buildCylinderFeature(w, h.x, h.y, h.r, zWeb, zBack, false);
            faces.push(...f.faces);
            return f;
        });

        // Helper: reversed loop of a closed edge array (CCW -> CW for -Z facing outer bounds)
        const makeReversedLoop = (edgeArr) => {
            const oes = [];
            for (let k = edgeArr.length - 1; k >= 0; k--) oes.push(w.orientedEdge(edgeArr[k], false));
            return w.edgeLoop(oes);
        };
        const makeForwardLoop = (edgeArr) => w.edgeLoop(edgeArr.map(e => w.orientedEdge(e, true)));

        // 6. Front face(s) & Counterbore (exact PLANE + CYLINDRICAL_SURFACE)
        const frontOuterEdges = useFullFlatToe ? eToe : eRimToe;
        const planeFront = w.add(`PLANE('',#${w.axis2(0, 0, zFront, 0, 0, -1, 1, 0, 0)})`);

        if (useCounterbore) {
            const cbFeat = buildCylinderFeature(w, 0, 0, rCB, zFront, zWeb, false);
            faces.push(...cbFeat.faces);

            // Flat annular rim shoulder at zFront (outer: frontOuterEdges CW; inner: cbFeat.frontEdges CCW)
            const shoulderBounds = [
                w.faceOuterBound(makeReversedLoop(frontOuterEdges)),
                w.faceBound(makeForwardLoop(cbFeat.frontEdges))
            ];
            faces.push(w.advancedFace(shoulderBounds, planeFront, true));

            // Recessed flange face at zWeb (facing -Z; outer: cbFeat.backEdges CW; inner: bore + holes CCW)
            const planeWeb = w.add(`PLANE('',#${w.axis2(0, 0, zWeb, 0, 0, -1, 1, 0, 0)})`);
            const webBounds = [
                w.faceOuterBound(makeReversedLoop(cbFeat.backEdges)),
                w.faceBound(makeForwardLoop(boreFeat.frontEdges))
            ];
            for (const hf of holeFeats) webBounds.push(w.faceBound(makeForwardLoop(hf.frontEdges)));
            faces.push(w.advancedFace(webBounds, planeWeb, true));
        } else {
            // Flush front face at zFront (facing -Z; outer: frontOuterEdges CW; inner: bore + holes CCW)
            const frontBounds = [
                w.faceOuterBound(makeReversedLoop(frontOuterEdges)),
                w.faceBound(makeForwardLoop(boreFeat.frontEdges))
            ];
            for (const hf of holeFeats) frontBounds.push(w.faceBound(makeForwardLoop(hf.frontEdges)));
            faces.push(w.advancedFace(frontBounds, planeFront, true));
        }

        // 7. Back flat face at zBack (exact PLANE facing +Z; outer: eRimBack CCW; inner: bore + holes CW)
        const planeBack = w.add(`PLANE('',#${w.axis2(0, 0, zBack, 0, 0, 1, 1, 0, 0)})`);
        const backBounds = [
            w.faceOuterBound(makeForwardLoop(eRimBack)),
            w.faceBound(makeReversedLoop(boreFeat.backEdges))
        ];
        for (const hf of holeFeats) backBounds.push(w.faceBound(makeReversedLoop(hf.backEdges)));
        faces.push(w.advancedFace(backBounds, planeBack, true));

        // Assemble CLOSED_SHELL + MANIFOLD_SOLID_BREP
        const shell = w.add(`CLOSED_SHELL('',(${faces.map(id => `#${id}`).join(',')}))`);
        const safeName = String(name || 'BevelGear').replace(/['\r\n]/g, '_');
        return w.add(`MANIFOLD_SOLID_BREP('${safeName}',#${shell})`);
    }

    // =========================================================================
    // 4. PUBLIC EXPORT FUNCTIONS
    // =========================================================================
    function downloadStepFile(stepText, filename) {
        const blob = new Blob([stepText], { type: 'application/step;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        setTimeout(() => URL.revokeObjectURL(url), 1000);
    }

    function generateSingleGearSTEP(geom, isPinion, blankOpts = {}, baseName = 'BevelGear') {
        const w = new StepWriter(baseName);
        const ctxBundle = w.createContext();
        const brepId = buildBevelGearSolidBRep(w, geom, isPinion, blankOpts, baseName);
        w.createProductPart(baseName, ctxBundle, brepId);
        return w.toString();
    }

    function generateAssemblySTEP(geom, blankOpts = {}, phaseTeeth = 0, baseName = 'BevelGear_Assembly') {
        const w = new StepWriter(baseName);
        const ctxBundle = w.createContext();
        const asmPart = w.createProductPart(baseName, ctxBundle, null);

        // Build Pinion & Wheel solids once
        const brep1 = buildBevelGearSolidBRep(w, geom, true, blankOpts, 'Pinion');
        const part1 = w.createProductPart('Pinion', ctxBundle, brep1);
        const brep2 = buildBevelGearSolidBRep(w, geom, false, blankOpts, 'Wheel');
        const part2 = w.createProductPart('Wheel', ctxBundle, brep2);

        const theta1 = (Number(phaseTeeth) || 0) * (2 * Math.PI / Math.max(1, geom.inputs.z1));
        const theta2 = (Math.PI / Math.max(1, geom.inputs.z2)) - theta1 / geom.u;
        const sigmaRad = geom.inputs.Sigma * DEG2RAD;
        const cS = Math.cos(sigmaRad), sS = Math.sin(sigmaRad);

        const placePart = (childPart, occName, targetAxis) => {
            const xform = w.add(`ITEM_DEFINED_TRANSFORMATION('','',#${childPart.origin},#${targetAxis})`);
            const repRel = w.add(`(REPRESENTATION_RELATIONSHIP('','',#${childPart.shapeRep},#${asmPart.shapeRep})REPRESENTATION_RELATIONSHIP_WITH_TRANSFORMATION(#${xform})SHAPE_REPRESENTATION_RELATIONSHIP())`);
            const nauo = w.add(`NEXT_ASSEMBLY_USAGE_OCCURRENCE('${occName}','${occName}','',#${asmPart.pd},#${childPart.pd},$)`);
            const pdsOcc = w.add(`PRODUCT_DEFINITION_SHAPE('','',#${nauo})`);
            w.add(`CONTEXT_DEPENDENT_SHAPE_REPRESENTATION(#${repRel},#${pdsOcc})`);
        };

        // Pinion placement: axis along +X, offset Y = a, rotated by theta1
        const axPinion = w.axis2(0, geom.inputs.a || 0, 0, 1, 0, 0, 0, Math.sin(theta1), -Math.cos(theta1));
        placePart(part1, 'Pinion_1', axPinion);

        // Wheel placement: axis at shaft angle Sigma in XZ plane, rotated by theta2
        const axWheel = w.axis2(0, 0, 0, cS, 0, sS, Math.cos(theta2) * sS, Math.sin(theta2), -Math.cos(theta2) * cS);
        placePart(part2, 'Wheel_1', axWheel);

        return w.toString();
    }

    function exportSingleGearSTEP(geom, isPinion, blankOpts = {}, filename = 'bevel_gear.step') {
        if (!geom) {
            alert('No bevel gear geometry available to export. Please run "Calculate All" first.');
            return;
        }
        const baseName = filename.replace(/\.step$/i, '');
        const stepText = generateSingleGearSTEP(geom, isPinion, blankOpts, baseName);
        downloadStepFile(stepText, filename);
    }

    function exportAssemblySTEP(geom, blankOpts = {}, phaseTeeth = 0, filename = 'bevel_assembly.step') {
        if (!geom) {
            alert('No bevel gear assembly available to export. Please run "Calculate All" first.');
            return;
        }
        const baseName = filename.replace(/\.step$/i, '');
        const stepText = generateAssemblySTEP(geom, blankOpts, phaseTeeth, baseName);
        downloadStepFile(stepText, filename);
    }

    const BevelStepExport = {
        generateSingleGearSTEP,
        generateAssemblySTEP,
        exportSingleGearSTEP,
        exportAssemblySTEP
    };

    if (typeof module !== 'undefined' && module.exports) module.exports = BevelStepExport;
    root.BevelStepExport = BevelStepExport;
})(typeof window !== 'undefined' ? window : globalThis);
