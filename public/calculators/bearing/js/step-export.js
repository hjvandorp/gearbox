/**
 * step-export.js — Pure JavaScript ISO 10303-21 (AP214) Watertight B-Rep STEP Exporter
 * for Rolling Bearings (Radial Ball, Thrust Ball, Cylindrical/Needle/Tapered/Spherical Roller).
 *
 * Generates an exact analytical AP214 assembly:
 *   - Inner Ring / Shaft Washer: exact CYLINDRICAL_SURFACE + PLANE caps (MANIFOLD_SOLID_BREP)
 *   - Outer Ring / Housing Washer: exact CYLINDRICAL_SURFACE + PLANE caps (MANIFOLD_SOLID_BREP)
 *   - Balls: exact 2-hemisphere SPHERICAL_SURFACE (MANIFOLD_SOLID_BREP), instanced Z × rows via NAUO
 *   - Rollers: exact CYLINDRICAL_SURFACE or CONICAL_SURFACE + PLANE caps, instanced Z × rows via NAUO
 * All dimensions exported in millimeters (SI_UNIT(.MILLI.,.METRE.)).
 */
(function (root) {
    'use strict';

    function fmt(v) {
        if (!Number.isFinite(v) || Math.abs(v) < 1e-11) return '0.';
        let s = v.toFixed(6).replace(/0+$/, '');
        if (s === '-0.') return '0.';
        return s;
    }

    function cleanStr(s) {
        return String(s || 'Bearing').replace(/['\r\n]/g, '_');
    }

    function normalize3(x, y, z) {
        const l = Math.hypot(x, y, z) || 1;
        return [x / l, y / l, z / l];
    }

    function cross3(a, b) {
        return [
            a[1] * b[2] - a[2] * b[1],
            a[2] * b[0] - a[0] * b[2],
            a[0] * b[1] - a[1] * b[0]
        ];
    }

    class StepWriter {
        constructor(fileName) {
            this.fileName = cleanStr(fileName);
            this.lines = [];
            this.nextId = 1;
        }

        add(expr) {
            const id = this.nextId++;
            this.lines.push(`#${id}=${expr};`);
            return id;
        }

        pt(x, y, z) {
            return this.add(`CARTESIAN_POINT('',(${fmt(x)},${fmt(y)},${fmt(z)}))`);
        }

        dir(x, y, z) {
            const [nx, ny, nz] = normalize3(x, y, z);
            return this.add(`DIRECTION('',(${fmt(nx)},${fmt(ny)},${fmt(nz)}))`);
        }

        vec(x, y, z, mag = 1) {
            const d = this.dir(x, y, z);
            return this.add(`VECTOR('',#${d},${fmt(mag)})`);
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

        lineEdge(v1, v2, p1, p2) {
            const dx = p2[0] - p1[0], dy = p2[1] - p1[1], dz = p2[2] - p1[2];
            const len = Math.hypot(dx, dy, dz) || 1;
            const p = this.pt(p1[0], p1[1], p1[2]);
            const v = this.vec(dx, dy, dz, len);
            const line = this.add(`LINE('',#${p},#${v})`);
            return this.add(`EDGE_CURVE('',#${v1},#${v2},#${line},.T.)`);
        }

        circleEdge(v1, v2, circleId) {
            return this.add(`EDGE_CURVE('',#${v1},#${v2},#${circleId},.T.)`);
        }

        oe(edgeId, sameSense) {
            return this.add(`ORIENTED_EDGE('',*,*,#${edgeId},${sameSense ? '.T.' : '.F.'})`);
        }

        edgeLoop(oes) {
            return this.add(`EDGE_LOOP('',(${oes.map(id => `#${id}`).join(',')}))`);
        }

        faceOuterBound(loopId, sameSense = true) {
            return this.add(`FACE_OUTER_BOUND('',#${loopId},${sameSense ? '.T.' : '.F.'})`);
        }

        faceBound(loopId, sameSense = true) {
            return this.add(`FACE_BOUND('',#${loopId},${sameSense ? '.T.' : '.F.'})`);
        }

        advancedFace(bounds, surfId, sameSense = true) {
            return this.add(`ADVANCED_FACE('',(${bounds.map(b => `#${b}`).join(',')}),#${surfId},${sameSense ? '.T.' : '.F.'})`);
        }

        createContext() {
            const appCtx = this.add(`APPLICATION_CONTEXT('automotive_design')`);
            this.add(`APPLICATION_PROTOCOL_DEFINITION('international standard','automotive_design',2000,#${appCtx})`);
            const prodCtx = this.add(`PRODUCT_CONTEXT('',#${appCtx},'mechanical')`);
            const designCtx = this.add(`PRODUCT_DEFINITION_CONTEXT('part definition',#${appCtx},'design')`);

            const lenUnit = this.add(`(LENGTH_UNIT()NAMED_UNIT(*)SI_UNIT(.MILLI.,.METRE.))`);
            const angUnit = this.add(`(NAMED_UNIT(*)PLANE_ANGLE_UNIT()SI_UNIT($,.RADIAN.))`);
            const solidAng = this.add(`(NAMED_UNIT(*)SI_UNIT($,.STERADIAN.)SOLID_ANGLE_UNIT())`);
            const unc = this.add(`UNCERTAINTY_MEASURE_WITH_UNIT(LENGTH_MEASURE(1.E-05),#${lenUnit},'distance_accuracy_value','confusion accuracy')`);
            const geomCtx = this.add(`(GEOMETRIC_REPRESENTATION_CONTEXT(3)GLOBAL_UNCERTAINTY_ASSIGNED_CONTEXT((#${unc}))GLOBAL_UNIT_ASSIGNED_CONTEXT((#${lenUnit},#${angUnit},#${solidAng}))REPRESENTATION_CONTEXT('Context3D','3D Context'))`);
            const originAx = this.axis2(0, 0, 0, 0, 0, 1, 1, 0, 0);

            return { prodCtx, designCtx, geomCtx, originAx };
        }

        createProductPart(name, ctx, brepId) {
            const safe = cleanStr(name);
            const prod = this.add(`PRODUCT('${safe}','${safe}','',(#${ctx.prodCtx}))`);
            const pdf = this.add(`PRODUCT_DEFINITION_FORMATION('','',#${prod})`);
            const pd = this.add(`PRODUCT_DEFINITION('design','',#${pdf},#${ctx.designCtx})`);
            const pds = this.add(`PRODUCT_DEFINITION_SHAPE('','',#${pd})`);

            const shapeRep = brepId
                ? this.add(`ADVANCED_BREP_SHAPE_REPRESENTATION('${safe}',(#${brepId},#${ctx.originAx}),#${ctx.geomCtx})`)
                : this.add(`SHAPE_REPRESENTATION('${safe}',(#${ctx.originAx}),#${ctx.geomCtx})`);

            this.add(`SHAPE_DEFINITION_REPRESENTATION(#${pds},#${shapeRep})`);
            return { prod, pd, pds, shapeRep };
        }

        addAssemblyInstance(parentPart, childPart, ctx, placementAx, instanceName) {
            const safe = cleanStr(instanceName);
            const nauo = this.add(`NEXT_ASSEMBLY_USAGE_OCCURRENCE('${safe}','${safe}','',#${parentPart.pd},#${childPart.pd},$)`);
            const pds = this.add(`PRODUCT_DEFINITION_SHAPE('','',#${nauo})`);
            const xform = this.add(`ITEM_DEFINED_TRANSFORMATION('','',#${ctx.originAx},#${placementAx})`);
            const repRel = this.add(`(REPRESENTATION_RELATIONSHIP('','',#${childPart.shapeRep},#${parentPart.shapeRep})REPRESENTATION_RELATIONSHIP_WITH_TRANSFORMATION(#${xform})SHAPE_REPRESENTATION_RELATIONSHIP())`);
            this.add(`CONTEXT_DEPENDENT_SHAPE_REPRESENTATION(#${repRel},#${pds})`);
        }

        toString() {
            const ts = new Date().toISOString().replace(/\.\d+Z$/, '');
            const header = [
                'ISO-10303-21;',
                'HEADER;',
                `FILE_DESCRIPTION(('Gearbox Design Studio - Rolling Bearing AP214 Assembly'),'2;1');`,
                `FILE_NAME('${this.fileName}.step','${ts}',('Gearbox Design Studio'),(''),'ISO-10303-21 JS Exporter','','');`,
                `FILE_SCHEMA(('AUTOMOTIVE_DESIGN { 1 0 10303 214 1 1 1 1 }'));`,
                'ENDSEC;',
                'DATA;'
            ];
            return header.concat(this.lines, ['ENDSEC;', 'END-ISO-10303-21;', '']).join('\n');
        }
    }

    /**
     * Helper: add a cylinder/cone wall split into 2 exact 180-degree faces between z0 and z1.
     */
    function buildRevolvedCylinderOrCone(w, r0, r1, z0, z1, outward) {
        const ax0 = w.axis2(0, 0, z0, 0, 0, 1, 1, 0, 0);
        const ax1 = w.axis2(0, 0, z1, 0, 0, 1, 1, 0, 0);
        const c0 = w.add(`CIRCLE('',#${ax0},${fmt(r0)})`);
        const c1 = w.add(`CIRCLE('',#${ax1},${fmt(r1)})`);

        const v0p = w.vertex(r0, 0, z0);
        const v0m = w.vertex(-r0, 0, z0);
        const v1p = w.vertex(r1, 0, z1);
        const v1m = w.vertex(-r1, 0, z1);

        // Two 180-deg arcs on each circle (CCW around +Z)
        const e0_a = w.circleEdge(v0p, v0m, c0); // 0 -> pi
        const e0_b = w.circleEdge(v0m, v0p, c0); // pi -> 2pi
        const e1_a = w.circleEdge(v1p, v1m, c1);
        const e1_b = w.circleEdge(v1m, v1p, c1);

        // Two axial seam lines (z0 -> z1)
        const es_p = w.lineEdge(v0p, v1p, [r0, 0, z0], [r1, 0, z1]);
        const es_m = w.lineEdge(v0m, v1m, [-r0, 0, z0], [-r1, 0, z1]);

        let surf;
        const dr = r1 - r0;
        const dz = z1 - z0;
        if (Math.abs(dr) < 1e-4) {
            surf = w.add(`CYLINDRICAL_SURFACE('',#${ax0},${fmt(r0)})`);
        } else if (dr > 0) {
            const halfAngle = Math.atan(dr / dz);
            surf = w.add(`CONICAL_SURFACE('',#${ax0},${fmt(r0)},${fmt(halfAngle)})`);
        } else {
            // Radius decreases along +Z: flip cone axis to -Z starting at z1 with smaller radius r1
            const axFlip = w.axis2(0, 0, z1, 0, 0, -1, 1, 0, 0);
            const halfAngle = Math.atan(Math.abs(dr) / dz);
            surf = w.add(`CONICAL_SURFACE('',#${axFlip},${fmt(r1)},${fmt(halfAngle)})`);
        }

        // Face A (0..pi): loop v0p -> v0m -> v1m -> v1p -> v0p
        const loopA = w.edgeLoop([
            w.oe(e0_a, true),
            w.oe(es_m, true),
            w.oe(e1_a, false),
            w.oe(es_p, false)
        ]);
        // Face B (pi..2pi): loop v0m -> v0p -> v1p -> v1m -> v0m
        const loopB = w.edgeLoop([
            w.oe(e0_b, true),
            w.oe(es_p, true),
            w.oe(e1_b, false),
            w.oe(es_m, false)
        ]);

        const sameSense = dr < -1e-4 ? !outward : outward;
        const faceA = w.advancedFace([w.faceOuterBound(loopA, true)], surf, sameSense);
        const faceB = w.advancedFace([w.faceOuterBound(loopB, true)], surf, sameSense);

        return {
            faces: [faceA, faceB],
            bottomEdges: [e0_a, e0_b],
            topEdges: [e1_a, e1_b]
        };
    }

    /**
     * Watertight hollow ring (Inner Ring / Outer Ring / Thrust Washer) along Z in [z0, z1].
     */
    function buildHollowCylinderBRep(w, rIn, rOut, z0, z1, name) {
        const outerWall = buildRevolvedCylinderOrCone(w, rOut, rOut, z0, z1, true);
        const innerWall = buildRevolvedCylinderOrCone(w, rIn, rIn, z0, z1, false);

        const axBot = w.axis2(0, 0, z0, 0, 0, -1, 1, 0, 0);
        const axTop = w.axis2(0, 0, z1, 0, 0, 1, 1, 0, 0);
        const plBot = w.add(`PLANE('',#${axBot})`);
        const plTop = w.add(`PLANE('',#${axTop})`);

        // Bottom cap (-Z normal): outer loop reversed (CW from +Z = CCW from -Z), inner loop forward
        const botOuter = w.edgeLoop([w.oe(outerWall.bottomEdges[1], false), w.oe(outerWall.bottomEdges[0], false)]);
        const botInner = w.edgeLoop([w.oe(innerWall.bottomEdges[0], true), w.oe(innerWall.bottomEdges[1], true)]);
        const fBot = w.advancedFace([w.faceOuterBound(botOuter, true), w.faceBound(botInner, true)], plBot, true);

        // Top cap (+Z normal): outer loop forward (CCW), inner loop reversed (CW)
        const topOuter = w.edgeLoop([w.oe(outerWall.topEdges[0], true), w.oe(outerWall.topEdges[1], true)]);
        const topInner = w.edgeLoop([w.oe(innerWall.topEdges[1], false), w.oe(innerWall.topEdges[0], false)]);
        const fTop = w.advancedFace([w.faceOuterBound(topOuter, true), w.faceBound(topInner, true)], plTop, true);

        const allFaces = [...outerWall.faces, ...innerWall.faces, fBot, fTop];
        const shell = w.add(`CLOSED_SHELL('',(${allFaces.map(f => `#${f}`).join(',')}))`);
        return w.add(`MANIFOLD_SOLID_BREP('${cleanStr(name)}',#${shell})`);
    }

    /**
     * Watertight solid roller (cylindrical or tapered frustum) centered at origin along Z.
     */
    function buildRollerBRep(w, r0, r1, length, name) {
        const z0 = -length / 2;
        const z1 = length / 2;
        const wall = buildRevolvedCylinderOrCone(w, r0, r1, z0, z1, true);

        const axBot = w.axis2(0, 0, z0, 0, 0, -1, 1, 0, 0);
        const axTop = w.axis2(0, 0, z1, 0, 0, 1, 1, 0, 0);
        const plBot = w.add(`PLANE('',#${axBot})`);
        const plTop = w.add(`PLANE('',#${axTop})`);

        const botLoop = w.edgeLoop([w.oe(wall.bottomEdges[1], false), w.oe(wall.bottomEdges[0], false)]);
        const topLoop = w.edgeLoop([w.oe(wall.topEdges[0], true), w.oe(wall.topEdges[1], true)]);
        const fBot = w.advancedFace([w.faceOuterBound(botLoop, true)], plBot, true);
        const fTop = w.advancedFace([w.faceOuterBound(topLoop, true)], plTop, true);

        const allFaces = [...wall.faces, fBot, fTop];
        const shell = w.add(`CLOSED_SHELL('',(${allFaces.map(f => `#${f}`).join(',')}))`);
        return w.add(`MANIFOLD_SOLID_BREP('${cleanStr(name)}',#${shell})`);
    }

    /**
     * Watertight analytical sphere (2 hemispheres joined at equator) centered at origin.
     */
    function buildSphereBRep(w, radius, name) {
        const ax = w.axis2(0, 0, 0, 0, 0, 1, 1, 0, 0);
        const sph = w.add(`SPHERICAL_SURFACE('',#${ax},${fmt(radius)})`);
        const eqCircle = w.add(`CIRCLE('',#${ax},${fmt(radius)})`);

        const vp = w.vertex(radius, 0, 0);
        const vm = w.vertex(-radius, 0, 0);
        const e1 = w.circleEdge(vp, vm, eqCircle);
        const e2 = w.circleEdge(vm, vp, eqCircle);

        const loopUpper = w.edgeLoop([w.oe(e1, true), w.oe(e2, true)]);
        const loopLower = w.edgeLoop([w.oe(e2, false), w.oe(e1, false)]);

        const fUpper = w.advancedFace([w.faceOuterBound(loopUpper, true)], sph, true);
        const fLower = w.advancedFace([w.faceOuterBound(loopLower, true)], sph, true);

        const shell = w.add(`CLOSED_SHELL('',(#${fUpper},#${fLower}))`);
        return w.add(`MANIFOLD_SOLID_BREP('${cleanStr(name)}',#${shell})`);
    }

    /**
     * Build complete AP214 STEP file text for a rolling bearing parameter set `p`.
     */
    function generateBearingSTEP(p, projectName = 'Rolling_Bearing') {
        if (!p) throw new Error('Missing bearing parameters for STEP export.');

        const isBall = p.bearingClass === 'radial_ball' || p.bearingClass === 'thrust_ball';
        const isThrust = p.bearingClass === 'thrust_ball' || p.bearingClass === 'thrust_roller';
        const isDouble = p.arrangement === 'double' || p.arrangement === 'db_df' || (Number(p.i) || 1) >= 2;

        const Dw = Math.max(1.0, isBall ? (Number(p.Dw) || 8) : (Number(p.Dwe) || 8));
        const Lwe = Math.max(1.0, isBall ? Dw : (Number(p.Lwe) || 10));
        const d = p.compInnerRace ? Math.max(2, (Number(p.Dpw) || 60) - Dw * 1.4) : Math.max(2, Number(p.d) || 40);
        const D = p.compOuterRace ? Math.max(d + 4, (Number(p.Dpw) || 60) + Dw * 1.4) : Math.max(d + 4, Number(p.D) || 80);
        const B = Math.max(2, Number(p.B) || 18);
        const Dpw = Math.max(d + 1, Math.min(D - 1, Number(p.Dpw) || (d + D) / 2));
        const Z = Math.max(3, Math.round(Number(p.Z) || 10));
        const alphaRad = ((Number(p.alphaDeg) || 0) * Math.PI) / 180;

        const rInner = d / 2;
        const rOuter = D / 2;
        const rPitch = Dpw / 2;

        const baseName = cleanStr(projectName).replace(/\s+/g, '_');
        const w = new StepWriter(baseName);
        const ctx = w.createContext();

        // Top-level assembly product
        const asmPart = w.createProductPart(baseName, ctx, null);

        // 1. Rings / Washers
        if (!isThrust) {
            const rFw = rPitch - Dw * 0.5;
            const rEw = rPitch + Dw * 0.5;
            const innerTop = Math.max(rInner + 0.5, isBall ? rPitch - Dw * 0.34 : rFw);
            const outerBot = Math.min(rOuter - 0.5, isBall ? rPitch + Dw * 0.34 : rEw);

            if (!p.compInnerRace && innerTop > rInner + 0.2) {
                const innerBrep = buildHollowCylinderBRep(w, rInner, innerTop, -B / 2, B / 2, 'Inner_Ring');
                const innerPart = w.createProductPart('Inner_Ring', ctx, innerBrep);
                w.addAssemblyInstance(asmPart, innerPart, ctx, ctx.originAx, 'Inner_Ring_1');
            }
            if (!p.compOuterRace && rOuter > outerBot + 0.2) {
                const outerBrep = buildHollowCylinderBRep(w, outerBot, rOuter, -B / 2, B / 2, 'Outer_Ring');
                const outerPart = w.createProductPart('Outer_Ring', ctx, outerBrep);
                w.addAssemblyInstance(asmPart, outerPart, ctx, ctx.originAx, 'Outer_Ring_1');
            }
        } else {
            const washW = Math.max(1.0, (B - Dw * 0.72) / 2);
            const shaftWasherBrep = buildHollowCylinderBRep(w, rInner, rOuter, -B / 2, -B / 2 + washW, 'Shaft_Washer');
            const shaftWasherPart = w.createProductPart('Shaft_Washer', ctx, shaftWasherBrep);
            w.addAssemblyInstance(asmPart, shaftWasherPart, ctx, ctx.originAx, 'Shaft_Washer_1');

            const housingWasherBrep = buildHollowCylinderBRep(w, rInner, rOuter, B / 2 - washW, B / 2, 'Housing_Washer');
            const housingWasherPart = w.createProductPart('Housing_Washer', ctx, housingWasherBrep);
            w.addAssemblyInstance(asmPart, housingWasherPart, ctx, ctx.originAx, 'Housing_Washer_1');
        }

        // 2. Rolling Element Master Part (built ONCE, instanced Z × rows times)
        let elemBrep;
        let elemName;
        if (isBall) {
            elemName = 'Ball';
            elemBrep = buildSphereBRep(w, Dw / 2, elemName);
        } else if (p.subtype === 'tapered') {
            elemName = 'Tapered_Roller';
            const rSmall = Math.max(0.5, (Dw / 2) * 0.88);
            const rLarge = Math.max(rSmall + 0.05, (Dw / 2) * 1.06);
            elemBrep = buildRollerBRep(w, rSmall, rLarge, Lwe, elemName);
        } else {
            elemName = p.subtype === 'spherical' ? 'Spherical_Roller' : 'Cylindrical_Roller';
            elemBrep = buildRollerBRep(w, Dw / 2, Dw / 2, Lwe, elemName);
        }
        const elemPart = w.createProductPart(elemName, ctx, elemBrep);

        // 3. Place Rolling Elements around pitch circle Dpw/2
        const rowOffsets = isDouble ? [-B * 0.24, B * 0.24] : [0];
        let instNum = 0;

        rowOffsets.forEach((zOff, rowIdx) => {
            const rowSign = isDouble ? (rowIdx === 0 ? -1 : 1) : 1;
            const phase = rowIdx * (Math.PI / Z); // stagger double-row balls/rollers

            for (let k = 0; k < Z; k += 1) {
                instNum += 1;
                const theta = (2 * Math.PI * k) / Z + phase;
                const cosT = Math.cos(theta);
                const sinT = Math.sin(theta);
                const px = rPitch * cosT;
                const py = rPitch * sinT;

                let ax;
                if (isBall) {
                    ax = w.axis2(px, py, zOff, 0, 0, 1, 1, 0, 0);
                } else {
                    // Roller local Z-axis points along roller axis:
                    // For radial roller tilted by alpha: u_z = sin(a)*e_r + cos(a)*e_z
                    // For thrust roller (alpha=90°): roller axis points radially along e_r!
                    const tilt = isThrust ? (Math.PI / 2 - alphaRad) : (rowSign * alphaRad);
                    const zAxis = isThrust
                        ? normalize3(Math.cos(tilt) * cosT, Math.cos(tilt) * sinT, Math.sin(tilt))
                        : normalize3(Math.sin(tilt) * cosT, Math.sin(tilt) * sinT, Math.cos(tilt));
                    const tangent = [-sinT, cosT, 0];
                    const xAxis = normalize3(...cross3(tangent, zAxis));
                    ax = w.axis2(px, py, zOff, zAxis[0], zAxis[1], zAxis[2], xAxis[0], xAxis[1], xAxis[2]);
                }

                w.addAssemblyInstance(asmPart, elemPart, ctx, ax, `${elemName}_${instNum}`);
            }
        });

        return w.toString();
    }

    function exportBearingSTEP(params, projectName = 'Rolling_Bearing') {
        const stepText = generateBearingSTEP(params, projectName);
        const safeName = cleanStr(projectName).replace(/[^a-z0-9_-]+/gi, '_');
        const blob = new Blob([stepText], { type: 'application/step;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `${safeName}.step`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        setTimeout(() => URL.revokeObjectURL(url), 1000);
    }

    root.BearingSTEP = {
        generateBearingSTEP,
        exportBearingSTEP
    };
})(typeof window !== 'undefined' ? window : globalThis);
