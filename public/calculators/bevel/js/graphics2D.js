/**
 * graphics2D.js — 2D Bevel & Hypoid Gear Engineering Visualizations, SVG Charts, & DXF/PNG Export.
 *
 * Views:
 *   1. Axial Cross-Section (Pinion & Wheel blanks, pitch/face/root cones, crown distances, force vectors)
 *   2. Virtual Cylindrical Tooth Mesh (Back-cone normal section at Rm, involute teeth, line of action)
 *   3. Plane of Action / Contact Zone (B1 parallelogram + contact lines, B2 ellipse)
 *   4. ISO 17485 Accuracy Grade Tolerance SVG Chart (for Tab 5 & Reports)
 */
(function (root) {
    'use strict';

    const DEG2RAD = Math.PI / 180;
    const sind = d => Math.sin(d * DEG2RAD);
    const cosd = d => Math.cos(d * DEG2RAD);
    const tand = d => Math.tan(d * DEG2RAD);

    const viewStates = new Map();

    function getState(canvasId) {
        if (!viewStates.has(canvasId)) {
            viewStates.set(canvasId, {
                zoom: 1, panX: 0, panY: 0,
                dragging: false, lastX: 0, lastY: 0,
                showGrid: false, boxZoomMode: false,
                boxStart: null, boxCurrent: null,
                onStateChange: null
            });
        }
        return viewStates.get(canvasId);
    }

    function drawDraftingGrid(ctx, W, H, scale, panX, panY, light) {
        if (!scale || scale <= 0) return;
        const targetPx = 45;
        const rawStep = targetPx / scale;
        const pow10 = Math.pow(10, Math.floor(Math.log10(Math.max(1e-6, rawStep))));
        const norm = rawStep / pow10;
        const stepWorld = (norm < 1.5 ? 1 : (norm < 3.5 ? 2 : (norm < 7.5 ? 5 : 10))) * pow10;
        const stepPx = stepWorld * scale;
        if (stepPx < 8) return;

        const cx = W / 2 + panX;
        const cy = H / 2 + panY;
        const xStart = ((cx % stepPx) + stepPx) % stepPx;
        const yStart = ((cy % stepPx) + stepPx) % stepPx;

        ctx.save();
        ctx.strokeStyle = light ? 'rgba(100, 116, 139, 0.22)' : 'rgba(71, 85, 105, 0.22)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        for (let x = xStart; x < W; x += stepPx) {
            ctx.moveTo(x, 0); ctx.lineTo(x, H);
        }
        for (let y = yStart; y < H; y += stepPx) {
            ctx.moveTo(0, y); ctx.lineTo(W, y);
        }
        ctx.stroke();
        ctx.restore();
    }

    function drawBoxZoomRect(ctx, st) {
        if (!st || !st.boxStart || !st.boxCurrent) return;
        const x = Math.min(st.boxStart.x, st.boxCurrent.x);
        const y = Math.min(st.boxStart.y, st.boxCurrent.y);
        const w = Math.abs(st.boxCurrent.x - st.boxStart.x);
        const h = Math.abs(st.boxCurrent.y - st.boxStart.y);
        if (w < 2 || h < 2) return;
        ctx.save();
        ctx.fillStyle = 'rgba(255, 128, 13, 0.16)';
        ctx.strokeStyle = '#ff800d';
        ctx.lineWidth = 1.5;
        ctx.setLineDash([5, 4]);
        ctx.fillRect(x, y, w, h);
        ctx.strokeRect(x, y, w, h);
        ctx.restore();
    }

    function prepareCanvas2D(canvas, options = {}) {
        const ctx = canvas.getContext('2d');
        const isLive = !options.ignoreViewState && canvas.clientWidth > 0 && canvas.clientHeight > 0;
        const dpr = isLive ? Math.min(window.devicePixelRatio || 1, 2) : 1;
        const W = isLive ? canvas.clientWidth : canvas.width;
        const H = isLive ? canvas.clientHeight : canvas.height;
        const targetW = Math.max(1, Math.round(W * dpr));
        const targetH = Math.max(1, Math.round(H * dpr));
        if (isLive && (canvas.width !== targetW || canvas.height !== targetH)) {
            canvas.width = targetW;
            canvas.height = targetH;
        }
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        return { ctx, W, H, dpr };
    }

    function attachPanZoom(canvas, onRedraw, onStateChange) {
        if (!canvas || canvas.dataset.pzBound) return;
        canvas.dataset.pzBound = '1';
        const st = getState(canvas.id);
        st.onStateChange = onStateChange || null;
        canvas.title = 'Scroll to zoom, drag to pan, double-click to reset view';

        const getLogicalSize = () => ({
            w: canvas.clientWidth > 0 ? canvas.clientWidth : canvas.width,
            h: canvas.clientHeight > 0 ? canvas.clientHeight : canvas.height
        });

        const toCanvasCoords = (e) => {
            const rect = canvas.getBoundingClientRect();
            return {
                x: e.clientX - rect.left,
                y: e.clientY - rect.top
            };
        };

        canvas.addEventListener('wheel', e => {
            e.preventDefault();
            const pt = toCanvasCoords(e);
            const { w, h } = getLogicalSize();
            const factor = e.deltaY < 0 ? 1.12 : 1 / 1.12;
            const newZoom = Math.max(0.25, Math.min(20, st.zoom * factor));
            const ratio = newZoom / st.zoom;
            // Zoom toward cursor position (in 1:1 CSS pixel coordinates)
            const dx = pt.x - w / 2 - st.panX;
            const dy = pt.y - h / 2 - st.panY;
            st.panX -= dx * (ratio - 1);
            st.panY -= dy * (ratio - 1);
            st.zoom = newZoom;
            onRedraw();
        }, { passive: false });

        canvas.addEventListener('dblclick', e => {
            e.preventDefault();
            resetView(canvas.id);
            if (st.boxZoomMode) {
                st.boxZoomMode = false;
                canvas.classList.remove('box-zoom-mode');
                if (st.onStateChange) st.onStateChange(st);
            }
            onRedraw();
        });

        canvas.addEventListener('mousedown', e => {
            if (e.button !== 0) return;
            const pt = toCanvasCoords(e);
            if (st.boxZoomMode) {
                st.boxStart = { x: pt.x, y: pt.y };
                st.boxCurrent = { x: pt.x, y: pt.y };
            } else {
                st.dragging = true;
                st.lastX = e.clientX;
                st.lastY = e.clientY;
            }
        });

        window.addEventListener('mousemove', e => {
            if (st.boxStart) {
                const pt = toCanvasCoords(e);
                st.boxCurrent = { x: pt.x, y: pt.y };
                onRedraw();
                return;
            }
            if (!st.dragging) return;
            st.panX += (e.clientX - st.lastX);
            st.panY += (e.clientY - st.lastY);
            st.lastX = e.clientX;
            st.lastY = e.clientY;
            onRedraw();
        });

        window.addEventListener('mouseup', () => {
            if (st.boxStart && st.boxCurrent) {
                const { w, h } = getLogicalSize();
                const x1 = Math.min(st.boxStart.x, st.boxCurrent.x);
                const y1 = Math.min(st.boxStart.y, st.boxCurrent.y);
                const bw = Math.abs(st.boxCurrent.x - st.boxStart.x);
                const bh = Math.abs(st.boxCurrent.y - st.boxStart.y);
                st.boxStart = null;
                st.boxCurrent = null;
                if (bw >= 12 && bh >= 12) {
                    const bxCenter = x1 + bw / 2;
                    const byCenter = y1 + bh / 2;
                    const zoomFactor = Math.min(w / bw, h / bh);
                    const newZoom = Math.max(0.25, Math.min(20, st.zoom * zoomFactor));
                    const ratio = newZoom / st.zoom;
                    st.panX = (st.panX - (bxCenter - w / 2)) * ratio;
                    st.panY = (st.panY - (byCenter - h / 2)) * ratio;
                    st.zoom = newZoom;
                }
                st.boxZoomMode = false;
                canvas.classList.remove('box-zoom-mode');
                if (st.onStateChange) st.onStateChange(st);
                onRedraw();
            }
            st.dragging = false;
        });

        // Keep 2D canvas pixel dimensions synced 1:1 with CSS size on resize / tab switch
        if (typeof ResizeObserver !== 'undefined') {
            const ro = new ResizeObserver(() => {
                if (canvas.clientWidth > 0 && canvas.clientHeight > 0) onRedraw();
            });
            ro.observe(canvas);
        }
    }

    function toggleGrid(canvasId) {
        const st = getState(canvasId);
        st.showGrid = !st.showGrid;
        if (st.onStateChange) st.onStateChange(st);
        return st.showGrid;
    }

    function toggleBoxZoom(canvasId, canvas) {
        const st = getState(canvasId);
        st.boxZoomMode = !st.boxZoomMode;
        if (canvas) canvas.classList.toggle('box-zoom-mode', st.boxZoomMode);
        if (!st.boxZoomMode) { st.boxStart = null; st.boxCurrent = null; }
        if (st.onStateChange) st.onStateChange(st);
        return st.boxZoomMode;
    }

    function resetView(canvasId) {
        const st = getState(canvasId);
        st.zoom = 1; st.panX = 0; st.panY = 0;
        st.boxStart = null; st.boxCurrent = null;
    }

    /**
     * Computes 2D axial cross-section coordinates in the shaft-angle plane:
     *   Origin (0, 0) = axis crossing point.
     *   Pinion axis = +X (axial distance z along +X, radial distance r along ±Y).
     *   Wheel axis = rotated by Sigma from +X (for Sigma=90°, wheel axis is +Y).
     */
    function buildAxialPolygons(geom, blankOpts = {}) {
        const cb1 = Boolean(blankOpts.cb1 ?? false);
        const cb2 = Boolean(blankOpts.cb2 ?? true);
        const bore1 = Math.max(0, Number(blankOpts.bore1 ?? Math.max(0, geom.dfi1 - (cb1 ? 8 : 4) * geom.mmn)));
        const bore2 = Math.max(0, Number(blankOpts.bore2 ?? Math.max(0, geom.dfi2 - (cb2 ? 8 : 4) * geom.mmn)));
        const back1 = Math.max(geom.he1, Number(blankOpts.backing1 ?? Math.max(geom.he1 * 1.4, 15)));
        const back2 = Math.max(geom.he2, Number(blankOpts.backing2 ?? Math.max(geom.he2 * 1.4, 20)));

        // Local member coordinates (axial x from crossing point, radial r >= 0)
        function memberCoords(isPinion) {
            const d = isPinion ? geom.delta1 : geom.delta2;
            const tzm = isPinion ? geom.tzm1 : geom.tzm2;
            const bi = isPinion ? geom.bi1 : geom.bi2;
            const be = isPinion ? geom.be1 : geom.be2;
            const dm = isPinion ? geom.dm1 : geom.dm2;
            const hai = isPinion ? geom.hai1 : geom.hai2;
            const hae = isPinion ? geom.hae1 : geom.hae2;
            const hfi = isPinion ? geom.hfi1 : geom.hfi2;
            const hfe = isPinion ? geom.hfe1 : geom.hfe2;
            const boreR = (isPinion ? bore1 : bore2) / 2;
            const backing = isPinion ? back1 : back2;

            // Pitch points at toe (i) and heel (e)
            const xi = tzm - bi * cosd(d), ri = 0.5 * dm - bi * sind(d);
            const xe = tzm + be * cosd(d), re = 0.5 * dm + be * sind(d);

            // Normal to pitch cone pointing outward (toward tip): (-sin d, +cos d)
            const nx = -sind(d), nr = cosd(d);
            const tipI = [xi + hai * nx, ri + hai * nr];
            const tipE = [xe + hae * nx, re + hae * nr];
            let rootI = [xi - hfi * nx, Math.max(boreR + 1, ri - hfi * nr)];
            const rootE = [xe - hfe * nx, Math.max(boreR + 1, re - hfe * nr)];

            const backX = Math.max(rootE[0], tipE[0]) + backing;
            const frontX = rootI[0];

            // Match 3D toe geometry:
            //  - Single flat plane at x = rootI[0] when (rootI[0] - tipI[0]) <= 38% of tip axial span
            //    (pinions & miter gears up to ~48° pitch angle) so the entire endface is coplanar.
            //  - High-angle bevel wheels: 1.5*mmn radial topland flat parallel to back face.
            let toothPoly = [rootI, tipI, tipE, rootE];
            if (tipE[0] > tipI[0] + 1e-6 && sind(d) > 0.15) {
                const tanDa = (tipE[1] - tipI[1]) / (tipE[0] - tipI[0]);
                const sRootCut = (rootI[0] - tipI[0]) / (tipE[0] - tipI[0]);
                if (sRootCut > 0 && sRootCut <= 0.38) {
                    const tipAtFront = [rootI[0], tipI[1] + (rootI[0] - tipI[0]) * tanDa];
                    toothPoly = [rootI, tipAtFront, tipE, rootE];
                } else {
                    const cotD = cosd(d) / sind(d);
                    const dzFlat = (1.5 * geom.mmn) / Math.max(0.2, tanDa + cotD);
                    const maxDz = Math.min((tipE[0] - tipI[0]) * 0.85, (hai + 0.25 * hfi) * sind(d));
                    const dzClamped = Math.max(0, Math.min(dzFlat, maxDz));
                    if (dzClamped > 1e-4) {
                        const xFlat = tipI[0] + dzClamped;
                        const tipFlatInner = [xFlat, tipI[1] - dzClamped * cotD];
                        const tipFlatOuter = [xFlat, tipI[1] + dzClamped * tanDa];
                        toothPoly = [rootI, tipFlatInner, tipFlatOuter, tipE, rootE];
                    }
                }
            }
            const outerR = rootE[1];
            const hubR = Math.max(boreR + 4, Math.min(outerR * 0.6, rootI[1]));
            const memberCB = isPinion ? cb1 : cb2;
            const rawCBDia = Number(isPinion ? blankOpts.cbDia1 : blankOpts.cbDia2);
            const defaultCBR = Math.max(boreR + 1.0, rootI[1] - geom.mmn);
            const rCB = Math.max(boreR + 1.0, Math.min(rootI[1], (Number.isFinite(rawCBDia) && rawCBDia > 0) ? 0.5 * rawCBDia : defaultCBR));
            const rawFlange = Number(isPinion ? blankOpts.flangeThick1 : blankOpts.flangeThick2);
            const totalAxial = backX - rootI[0];

            let bodyPoly;
            if (memberCB && rCB > boreR + 1.2 && totalAxial > 2.0) {
                const defaultFlange = Math.max(1.5, Math.min(totalAxial - 1.0, 0.6 * backing));
                const flangeThick = Number.isFinite(rawFlange) && rawFlange > 0
                    ? Math.min(totalAxial - 0.5, Math.max(1.0, rawFlange))
                    : defaultFlange;
                const zWeb = backX - flangeThick;
                bodyPoly = [
                    [rootI[0], rootI[1]],
                    [rootE[0], rootE[1]],
                    [backX, rootE[1]],
                    [backX, boreR],
                    [zWeb, boreR],
                    [zWeb, rCB],
                    [rootI[0], rCB]
                ];
            } else {
                bodyPoly = [
                    [rootI[0], rootI[1]],
                    [rootE[0], rootE[1]],
                    [backX, rootE[1]],
                    [backX, boreR],
                    [frontX, boreR],
                    [frontX, Math.min(hubR, rootI[1])]
                ];
            }
            return {
                pitchI: [xi, ri], pitchE: [xe, re],
                tipI, tipE, rootI, rootE, toothPoly, bodyPoly, backX, boreR
            };
        }

        const p = memberCoords(true);
        const w = memberCoords(false);

        // Transform member local (ax, rad) to world (X, Y)
        // Pinion: axis along +X, meshing side is +Y (sgn = +1) and mirrored side -Y (sgn = -1)
        const toWorldPinion = (pt, sgn = 1) => [pt[0], sgn * pt[1]];

        // Wheel: axis along (cos Sigma, sin Sigma); perpendicular toward pinion (+X) is (sin Sigma, -cos Sigma)
        const cS = cosd(geom.inputs.Sigma), sS = sind(geom.inputs.Sigma);
        const toWorldWheel = (pt, sgn = 1) => [
            pt[0] * cS + sgn * pt[1] * sS,
            pt[0] * sS - sgn * pt[1] * cS
        ];

        return { p, w, toWorldPinion, toWorldWheel };
    }

    function renderAxialSection(canvas, geom, options = {}) {
        if (!canvas || !geom) return;
        const { ctx, W, H } = prepareCanvas2D(canvas, options);
        const st = options.ignoreViewState ? { zoom: 1, panX: 0, panY: 0 } : getState(canvas.id);
        const light = Boolean(options.lightTheme);

        ctx.fillStyle = light ? '#ffffff' : '#d0d5dd';
        ctx.fillRect(0, 0, W, H);

        const { p, w, toWorldPinion, toWorldWheel } = buildAxialPolygons(geom, options.blankOpts);

        // Collect all points to compute bounding box
        const allPts = [[0, 0]];
        [1, -1].forEach(sgn => {
            p.toothPoly.forEach(pt => allPts.push(toWorldPinion(pt, sgn)));
            p.bodyPoly.forEach(pt => allPts.push(toWorldPinion(pt, sgn)));
            w.toothPoly.forEach(pt => allPts.push(toWorldWheel(pt, sgn)));
            w.bodyPoly.forEach(pt => allPts.push(toWorldWheel(pt, sgn)));
        });

        let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
        for (const [x, y] of allPts) {
            if (x < minX) minX = x; if (x > maxX) maxX = x;
            if (y < minY) minY = y; if (y > maxY) maxY = y;
        }
        const spanX = Math.max(10, maxX - minX);
        const spanY = Math.max(10, maxY - minY);
        const baseScale = Math.min((W * 0.78) / spanX, (H * 0.78) / spanY);
        const scale = baseScale * st.zoom;
        const cx = 0.5 * (minX + maxX);
        const cy = 0.5 * (minY + maxY);

        const toCanvas = ([x, y]) => [
            W / 2 + (x - cx) * scale + st.panX,
            H / 2 - (y - cy) * scale + st.panY
        ];

        if (st.showGrid) drawDraftingGrid(ctx, W, H, scale, st.panX - cx * scale, st.panY + cy * scale, light);

        function drawPoly(pts, fill, stroke, lineWidth = 1.6) {
            ctx.beginPath();
            pts.forEach((pt, i) => {
                const [px, py] = toCanvas(pt);
                if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
            });
            ctx.closePath();
            if (fill) { ctx.fillStyle = fill; ctx.fill(); }
            if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = lineWidth; ctx.stroke(); }
        }

        function drawLine(a, b, color, width = 1.2, dash = []) {
            const [ax, ay] = toCanvas(a), [bx, by] = toCanvas(b);
            ctx.save();
            ctx.setLineDash(dash);
            ctx.strokeStyle = color;
            ctx.lineWidth = width;
            ctx.beginPath();
            ctx.moveTo(ax, ay);
            ctx.lineTo(bx, by);
            ctx.stroke();
            ctx.restore();
        }

        // Axes & crossing point
        const axisLen = Math.max(spanX, spanY) * 0.65;
        const axisCol = '#64748b';
        drawLine([-axisLen * 0.2, 0], [axisLen, 0], axisCol, 1.1, [8, 4, 2, 4]);
        drawLine(
            [-axisLen * 0.2 * cosd(geom.inputs.Sigma), -axisLen * 0.2 * sind(geom.inputs.Sigma)],
            [axisLen * cosd(geom.inputs.Sigma), axisLen * sind(geom.inputs.Sigma)],
            axisCol, 1.1, [8, 4, 2, 4]
        );

        // Draw Pinion & Wheel bodies and tooth zones (both halves)
        const pFill = 'rgba(29, 78, 216, 0.16)';
        const pToothFill = 'rgba(29, 78, 216, 0.34)';
        const pStroke = '#1d4ed8';

        const wFill = 'rgba(21, 128, 61, 0.16)';
        const wToothFill = 'rgba(21, 128, 61, 0.34)';
        const wStroke = '#15803d';

        [1, -1].forEach(sgn => {
            drawPoly(p.bodyPoly.map(pt => toWorldPinion(pt, sgn)), pFill, pStroke, 1.5);
            drawPoly(p.toothPoly.map(pt => toWorldPinion(pt, sgn)), pToothFill, pStroke, 1.8);
            drawPoly(w.bodyPoly.map(pt => toWorldWheel(pt, sgn)), wFill, wStroke, 1.5);
            drawPoly(w.toothPoly.map(pt => toWorldWheel(pt, sgn)), wToothFill, wStroke, 1.8);
        });

        // Pitch cone lines from apices to outer pitch points
        const pitchCol = '#b34d00';
        const pApex = [geom.tz1, 0];
        const wApex = [geom.tz2 * cosd(geom.inputs.Sigma), geom.tz2 * sind(geom.inputs.Sigma)];
        [1, -1].forEach(sgn => {
            drawLine(pApex, toWorldPinion(p.pitchE, sgn), pitchCol, 1.3, [6, 4]);
            drawLine(wApex, toWorldWheel(w.pitchE, sgn), pitchCol, 1.3, [6, 4]);
        });

        // Crossing point marker
        const [ox, oy] = toCanvas([0, 0]);
        ctx.fillStyle = '#dc2626';
        ctx.beginPath();
        ctx.arc(ox, oy, 4, 0, Math.PI * 2);
        ctx.fill();

        // Annotations & Legend
        const txtCol = '#1b1f26';
        const mutedCol = '#4b5563';
        const U = root.Units;
        const fmtL = v => U ? U.format(v, 'length', undefined, true) : `${v.toFixed(2)} mm`;

        // Translucent HUD backdrop so legend text stays crisp even when zoomed over geometry
        ctx.fillStyle = light ? 'rgba(255, 255, 255, 0.86)' : 'rgba(208, 213, 221, 0.84)';
        ctx.fillRect(6, 4, W - 12, 82);

        ctx.fillStyle = txtCol;
        ctx.font = '600 14px Roboto, sans-serif';
        ctx.fillText(`Axial Cross-Section — Σ = ${geom.inputs.Sigma.toFixed(1)}°${Math.abs(geom.inputs.a) > 1e-6 ? `, Offset a = ${fmtL(geom.inputs.a)} (projected)` : ''}`, 12, 22);
        ctx.font = '500 12.5px Roboto, sans-serif';
        ctx.fillStyle = pStroke;
        ctx.fillText(`■ Pinion (z1=${geom.inputs.z1}, δ1=${geom.delta1.toFixed(2)}°, dae1=${fmtL(geom.dae1)}, txo1=${fmtL(geom.txo1)})`, 12, 41);
        ctx.fillStyle = wStroke;
        ctx.fillText(`■ Wheel (z2=${geom.inputs.z2}, δ2=${geom.delta2.toFixed(2)}°, dae2=${fmtL(geom.dae2)}, txo2=${fmtL(geom.txo2)})`, 12, 59);
        ctx.fillStyle = pitchCol;
        ctx.fillText(`--- Pitch Cones (Rm1=${fmtL(geom.Rm1)}, Rm2=${fmtL(geom.Rm2)})`, 12, 77);
        drawBoxZoomRect(ctx, st);
    }

    /**
     * 2D Virtual Cylindrical Tooth Mesh (Back-Cone Normal Section at Rm)
     * Generates smooth involute flanks joined to the root circle by tangent circular root fillets
     * of radius rho_a0 (clamped to half the root space width for a fully rounded root).
     */
    function generateVirtualToothFlanks(zvn, mmn, ha, hf, alphaDeg, smn, rho_a0 = 0.25 * mmn, toothCount = 5) {
        const r = 0.5 * zvn * mmn;
        const ra = r + ha;
        const rf = Math.max(0.5 * mmn, r - hf);
        const alpha = alphaDeg * DEG2RAD;
        const rb = r * Math.cos(alpha);
        const invA = Math.tan(alpha) - alpha;
        const halfToothAngle = smn / (2 * r);
        const pitchAngle = (2 * Math.PI) / zvn;

        // Effective fillet radius clamped so adjacent tooth fillets meet cleanly at root midpoint
        const sinA = Math.sin(alpha);
        const cosA = Math.cos(alpha);
        const rStartInv = Math.max(rb, rf + Math.max(0.05, rho_a0) * (1 - sinA));
        const phiJoin = rStartInv > rb ? Math.acos(Math.min(1, rb / rStartInv)) : 0;
        const invJoin = Math.tan(phiJoin) - phiJoin;
        const thetaJoinHalf = halfToothAngle + invA - invJoin;
        // Angular half-width of root space at root circle
        const availSpaceRad = Math.max(0.002, 0.5 * pitchAngle - thetaJoinHalf);
        const maxFilletTanRad = availSpaceRad * rf;
        const rhoEff = Math.max(0.03 * mmn, Math.min(rho_a0, maxFilletTanRad / Math.max(0.25, cosA)));
        const rFilletTop = Math.min(ra - 0.05 * mmn, Math.max(rb, rf + rhoEff * (1 - sinA)));

        const teeth = [];
        const startIdx = -Math.floor(toothCount / 2);
        const flankSteps = 12;
        const filletSteps = 6;

        for (let k = startIdx; k < startIdx + toothCount; k++) {
            const centerAng = k * pitchAngle;
            const pts = [];

            // Compute exact involute start point on right flank
            const phi0 = rFilletTop > rb ? Math.acos(Math.min(1, rb / rFilletTop)) : 0;
            const inv0 = Math.tan(phi0) - phi0;
            const thFlankStart = halfToothAngle + invA - inv0;
            // Angular offset of fillet root tangent point from tooth center
            const filletArcAng = Math.min(0.495 * pitchAngle - thFlankStart, (rhoEff * cosA) / rf);
            const thRootStart = thFlankStart + Math.max(0.001, filletArcAng);

            // Right root fillet (root bottom -> flank tangency, quadratic Bezier tangent to root & flank)
            const p0R = [rf * Math.cos(centerAng - thRootStart), rf * Math.sin(centerAng - thRootStart)];
            const p2R = [rFilletTop * Math.cos(centerAng - thFlankStart), rFilletTop * Math.sin(centerAng - thFlankStart)];
            const p1R = [rf * Math.cos(centerAng - thFlankStart), rf * Math.sin(centerAng - thFlankStart)];
            for (let i = 0; i < filletSteps; i++) {
                const t = i / filletSteps;
                const mt = 1 - t;
                pts.push([
                    mt * mt * p0R[0] + 2 * mt * t * p1R[0] + t * t * p2R[0],
                    mt * mt * p0R[1] + 2 * mt * t * p1R[1] + t * t * p2R[1]
                ]);
            }

            // Right involute flank (fillet tangency -> tip)
            for (let i = 0; i <= flankSteps; i++) {
                const ri = rFilletTop + (ra - rFilletTop) * (i / flankSteps);
                const phi = Math.acos(Math.min(1, rb / ri));
                const invPhi = Math.tan(phi) - phi;
                const theta = centerAng - (halfToothAngle + invA - invPhi);
                pts.push([ri * Math.cos(theta), ri * Math.sin(theta)]);
            }

            // Left involute flank (tip -> fillet tangency)
            for (let i = flankSteps; i >= 0; i--) {
                const ri = rFilletTop + (ra - rFilletTop) * (i / flankSteps);
                const phi = Math.acos(Math.min(1, rb / ri));
                const invPhi = Math.tan(phi) - phi;
                const theta = centerAng + (halfToothAngle + invA - invPhi);
                pts.push([ri * Math.cos(theta), ri * Math.sin(theta)]);
            }

            // Left root fillet (flank tangency -> root bottom)
            const p0L = [rFilletTop * Math.cos(centerAng + thFlankStart), rFilletTop * Math.sin(centerAng + thFlankStart)];
            const p1L = [rf * Math.cos(centerAng + thFlankStart), rf * Math.sin(centerAng + thFlankStart)];
            const p2L = [rf * Math.cos(centerAng + thRootStart), rf * Math.sin(centerAng + thRootStart)];
            for (let i = 1; i <= filletSteps; i++) {
                const t = i / filletSteps;
                const mt = 1 - t;
                pts.push([
                    mt * mt * p0L[0] + 2 * mt * t * p1L[0] + t * t * p2L[0],
                    mt * mt * p0L[1] + 2 * mt * t * p1L[1] + t * t * p2L[1]
                ]);
            }
            teeth.push(pts);
        }
        return { r, ra, rf, rb, rFilletTop, teeth };
    }

    function renderVirtualToothMesh(canvas, geom, virtB1, options = {}) {
        if (!canvas || !geom || !virtB1) return;
        const { ctx, W, H } = prepareCanvas2D(canvas, options);
        const st = options.ignoreViewState ? { zoom: 1, panX: 0, panY: 0 } : getState(canvas.id);
        const light = Boolean(options.lightTheme);

        ctx.fillStyle = light ? '#ffffff' : '#d0d5dd';
        ctx.fillRect(0, 0, W, H);

        const g1 = generateVirtualToothFlanks(virtB1.zvn1, geom.mmn, geom.ham1, geom.hfm1, virtB1.alpha_e, geom.smn1, geom.rho_a01, 5);
        const g2 = generateVirtualToothFlanks(virtB1.zvn2, geom.mmn, geom.ham2, geom.hfm2, virtB1.alpha_e, geom.smn2, geom.rho_a02, 5);

        // Pitch point at (0, 0): Pinion center at (0, -g1.r), Wheel center at (0, +g2.r)
        // Rotate pinion teeth so tooth center aligns at +Y (+PI/2); wheel aligns at -Y (-PI/2) shifted by half pitch
        const viewHalf = Math.max(geom.hm * 3.8, geom.mmn * 9);
        const scale = (Math.min(W, H) * 0.44 / viewHalf) * st.zoom;
        const toCanvas = (x, y) => [W / 2 + x * scale + st.panX, H / 2 - y * scale + st.panY];
        if (st.showGrid) drawDraftingGrid(ctx, W, H, scale, st.panX, st.panY, light);

        function drawGearTeeth(g, cy, rotOffset, fill, stroke) {
            const c = Math.cos(rotOffset), s = Math.sin(rotOffset);
            g.teeth.forEach(pts => {
                ctx.beginPath();
                pts.forEach(([lx, ly], idx) => {
                    const wx = lx * c - ly * s;
                    const wy = cy + lx * s + ly * c;
                    const [px, py] = toCanvas(wx, wy);
                    if (idx === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
                });
                ctx.closePath();
                ctx.fillStyle = fill;
                ctx.fill();
                ctx.strokeStyle = stroke;
                ctx.lineWidth = 1.6;
                ctx.stroke();
            });
            // Pitch circle arc
            const [cx, ccy] = toCanvas(0, cy);
            ctx.save();
            ctx.setLineDash([6, 4]);
            ctx.strokeStyle = '#b34d00';
            ctx.lineWidth = 1.1;
            ctx.beginPath();
            ctx.arc(cx, ccy, g.r * scale, 0, Math.PI * 2);
            ctx.stroke();
            ctx.restore();
        }

        const pStroke = '#1d4ed8';
        const wStroke = '#15803d';
        const wheelHalfPitch = Math.PI / virtB1.zvn2;
        drawGearTeeth(g1, -g1.r, Math.PI / 2, 'rgba(29, 78, 216, 0.22)', pStroke);
        drawGearTeeth(g2, +g2.r, -Math.PI / 2 + wheelHalfPitch, 'rgba(21, 128, 61, 0.22)', wStroke);

        // Line of Action through pitch point (0,0) inclined by alpha_e
        const loaHalf = virtB1.gva * 0.55;
        const aRad = virtB1.alpha_e * DEG2RAD;
        const [lx1, ly1] = toCanvas(-loaHalf * Math.cos(aRad), -loaHalf * Math.sin(aRad));
        const [lx2, ly2] = toCanvas(loaHalf * Math.cos(aRad), loaHalf * Math.sin(aRad));
        ctx.save();
        ctx.strokeStyle = '#dc2626';
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.moveTo(lx1, ly1);
        ctx.lineTo(lx2, ly2);
        ctx.stroke();
        ctx.restore();

        // Pitch point dot
        const [ox, oy] = toCanvas(0, 0);
        ctx.fillStyle = '#dc2626';
        ctx.beginPath();
        ctx.arc(ox, oy, 3.5, 0, Math.PI * 2);
        ctx.fill();

        // Translucent HUD backdrop for crisp readability over zoomed mesh
        ctx.fillStyle = light ? 'rgba(255, 255, 255, 0.86)' : 'rgba(208, 213, 221, 0.84)';
        ctx.fillRect(6, 4, W - 12, geom.rootFillet ? 64 : 46);

        const U = root.Units;
        const fmtL = v => U ? U.format(v, 'length', undefined, true) : `${v.toFixed(2)} mm`;
        ctx.fillStyle = '#1b1f26';
        ctx.font = '600 14px Roboto, sans-serif';
        ctx.fillText(`Virtual Cylindrical Normal Mesh (at Rm) — zvn1=${virtB1.zvn1.toFixed(1)}, zvn2=${virtB1.zvn2.toFixed(1)}, αe=${virtB1.alpha_e.toFixed(2)}°`, 12, 22);
        ctx.font = '500 12.5px Roboto, sans-serif';
        ctx.fillStyle = '#dc2626';
        ctx.fillText(`— Line of Action (gva=${fmtL(virtB1.gva)}, εvα=${virtB1.eps_valpha.toFixed(3)}, εvβ=${virtB1.eps_vbeta.toFixed(3)}, εvγ=${virtB1.eps_vgamma.toFixed(3)})`, 12, 41);
        if (geom.rootFillet) {
            const rfOk = geom.rootFillet.allOk;
            ctx.fillStyle = rfOk ? '#15803d' : '#dc2626';
            ctx.fillText(`Root Fillets: ρa01=${fmtL(geom.rho_a01)}, ρa02=${fmtL(geom.rho_a02)} — ${rfOk ? 'Clear of Working Depth' : 'CHECK INTERFERENCE / CLEARANCE'}`, 12, 59);
        }
        drawBoxZoomRect(ctx, st);
    }

    /**
     * 2D Plane of Action / Contact Zone (B1 Parallelogram & Contact Lines + B2 Ellipse)
     */
    function renderZoneOfAction(canvas, geom, virtB1, options = {}) {
        if (!canvas || !geom || !virtB1) return;
        const { ctx, W, H } = prepareCanvas2D(canvas, options);
        const st = options.ignoreViewState ? { zoom: 1, panX: 0, panY: 0, showGrid: false } : getState(canvas.id);
        const light = Boolean(options.lightTheme);

        ctx.fillStyle = light ? '#ffffff' : '#d0d5dd';
        ctx.fillRect(0, 0, W, H);

        const padX = 70, padY = 64;
        const bv = virtB1.bv;
        const bveff = virtB1.bv_eff;
        const gva = virtB1.gva;
        const baseScale = Math.min((W - 2 * padX) / Math.max(1, bv), (H - 2 * padY) / Math.max(1, gva * 1.4));
        const scale = baseScale * st.zoom;
        const toC = (x, y) => [W / 2 + x * scale + st.panX, H / 2 - y * scale + st.panY];
        if (st.showGrid) drawDraftingGrid(ctx, W, H, scale, st.panX, st.panY, light);

        // Full face rectangle (bv x gva)
        const [rx1, ry1] = toC(-bv / 2, gva / 2);
        const [rx2, ry2] = toC(bv / 2, -gva / 2);
        ctx.save();
        ctx.setLineDash([5, 4]);
        ctx.strokeStyle = '#64748b';
        ctx.lineWidth = 1.2;
        ctx.strokeRect(rx1, ry1, rx2 - rx1, ry2 - ry1);
        ctx.restore();

        // Effective zone of action (bveff x gva) — Method B1 rectangle / parallelogram
        const [ex1, ey1] = toC(-bveff / 2, gva / 2);
        const [ex2, ey2] = toC(bveff / 2, -gva / 2);
        ctx.fillStyle = 'rgba(29, 78, 216, 0.12)';
        ctx.fillRect(ex1, ey1, ex2 - ex1, ey2 - ey1);
        ctx.strokeStyle = '#1d4ed8';
        ctx.lineWidth = 1.8;
        ctx.strokeRect(ex1, ey1, ex2 - ex1, ey2 - ey1);

        // Method B2 inscribed contact ellipse
        const [cx, cy] = toC(0, 0);
        ctx.save();
        ctx.strokeStyle = '#15803d';
        ctx.fillStyle = 'rgba(21, 128, 61, 0.12)';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.ellipse(cx, cy, (bveff / 2) * scale, (gva / 2) * scale, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.restore();

        // Instantaneous contact lines inclined at beta_vb
        const bvbRad = virtB1.beta_vb * DEG2RAD;
        const drawContact = (pt, color, width, label) => {
            if (!pt || pt.lb <= 0) return;
            const halfL = pt.lb / 2;
            const dx = halfL * Math.cos(bvbRad);
            const dy = -halfL * Math.sin(bvbRad);
            const offX = pt.f * Math.sin(bvbRad);
            const offY = pt.f * Math.cos(bvbRad);
            const [p1x, p1y] = toC(offX - dx, offY - dy);
            const [p2x, p2y] = toC(offX + dx, offY + dy);
            ctx.strokeStyle = color;
            ctx.lineWidth = width;
            ctx.beginPath();
            ctx.moveTo(p1x, p1y);
            ctx.lineTo(p2x, p2y);
            ctx.stroke();
            ctx.fillStyle = color;
            ctx.font = '600 12.5px Roboto, sans-serif';
            ctx.fillText(label, p2x + 6, p2y + 4);
        };

        const U = root.Units;
        const fmtL = v => U ? U.format(v, 'length', undefined, true) : `${v.toFixed(2)} mm`;
        drawContact(virtB1.contactPitting.m, '#dc2626', 2.6, `lbm = ${fmtL(virtB1.lbm)}`);
        drawContact(virtB1.contactPitting.t, '#b34d00', 1.6, 'lt');
        drawContact(virtB1.contactPitting.r, '#b34d00', 1.6, 'lr');

        ctx.fillStyle = light ? 'rgba(255, 255, 255, 0.86)' : 'rgba(208, 213, 221, 0.84)';
        ctx.fillRect(6, 4, W - 12, 24);
        ctx.fillRect(6, H - 26, W - 12, 22);

        ctx.fillStyle = '#1b1f26';
        ctx.font = '600 14px Roboto, sans-serif';
        ctx.fillText(`Plane of Action & Contact Zone — bv,eff = ${fmtL(bveff)}, gva = ${fmtL(gva)}, βvb = ${virtB1.beta_vb.toFixed(2)}°`, 12, 21);
        ctx.font = '500 12.5px Roboto, sans-serif';
        ctx.fillStyle = '#1d4ed8';
        ctx.fillText('■ Method B1 Zone (Parallelogram)', 12, H - 10);
        ctx.fillStyle = '#15803d';
        ctx.fillText('● Method B2 Zone (Ellipse)', 240, H - 10);
        ctx.fillStyle = '#dc2626';
        ctx.fillText('— Mean Contact Line lbm', 430, H - 10);
        drawBoxZoomRect(ctx, st);
    }

    /**
     * ISO 17485 Accuracy Tolerance Band SVG Chart (Grades 2-11)
     */
    function buildToleranceChartSVG(tol, geom, lightTheme = false) {
        const W = 740, H = 290;
        const padL = 62, padR = 24, padT = 36, padB = 46;
        const pw = W - padL - padR, ph = H - padT - padB;
        const grades = [2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
        const ISO17485 = root.ISO17485;
        if (!ISO17485 || !tol || !geom) return '';

        const U = root.Units;
        const isUS = Boolean(U && U.isUS());
        const toDisp = v => isUS ? U.fromMetric(v, 'micro') : v;
        const unitLbl = isUS ? 'mil' : 'µm';

        const series1 = grades.map(g => ISO17485.calculateMemberTolerances({ dT: tol.dT1, mmn: geom.mmn, z: geom.inputs.z1, grade: g }));
        const series2 = grades.map(g => ISO17485.calculateMemberTolerances({ dT: tol.dT2, mmn: geom.mmn, z: geom.inputs.z2, grade: g }));
        const maxVal = Math.max(...series2.map(s => s.FpT), 20);
        const maxDisp = toDisp(maxVal);
        const tickDec = isUS ? (maxDisp >= 20 ? 1 : 2) : 0;

        const bg = lightTheme ? '#ffffff' : '#d0d5dd';
        const fg = '#1b1f26';
        const grid = lightTheme ? '#e2e8f0' : '#aab2bd';
        const pCol = '#1d4ed8';
        const wCol = '#15803d';

        const xOf = g => padL + ((g - 2) / 9) * pw;
        const yOf = v => padT + ph - (v / maxVal) * ph;

        function pathOf(arr, key) {
            return arr.map((s, i) => `${i === 0 ? 'M' : 'L'}${xOf(grades[i]).toFixed(1)},${yOf(s[key]).toFixed(1)}`).join(' ');
        }

        let gridSvg = '';
        for (let i = 0; i <= 4; i++) {
            const val = (maxVal * i) / 4;
            const y = yOf(val);
            gridSvg += `<line x1="${padL}" y1="${y.toFixed(1)}" x2="${W - padR}" y2="${y.toFixed(1)}" stroke="${grid}" stroke-width="1"/>`;
            gridSvg += `<text x="${padL - 8}" y="${(y + 4).toFixed(1)}" fill="${fg}" font-size="10.5" text-anchor="end">${toDisp(val).toFixed(tickDec)}</text>`;
        }
        grades.forEach(g => {
            const x = xOf(g);
            gridSvg += `<line x1="${x.toFixed(1)}" y1="${padT}" x2="${x.toFixed(1)}" y2="${H - padB}" stroke="${grid}" stroke-width="1"/>`;
            gridSvg += `<text x="${x.toFixed(1)}" y="${H - padB + 16}" fill="${fg}" font-size="11" text-anchor="middle">G${g}</text>`;
        });

        const curX1 = xOf(tol.pinion.grade);
        const curX2 = xOf(tol.wheel.grade);

        return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" style="font-family:Roboto,sans-serif;background:${bg};border-radius:4px;">
            <text x="${padL}" y="22" fill="${fg}" font-size="13" font-weight="600">ISO 17485:2006 Pitch &amp; Cumulative Tolerances vs Accuracy Grade (${unitLbl})</text>
            ${gridSvg}
            <path d="${pathOf(series2, 'FpT')}" fill="none" stroke="${wCol}" stroke-width="2.2"/>
            <path d="${pathOf(series1, 'FpT')}" fill="none" stroke="${pCol}" stroke-width="2.2"/>
            <path d="${pathOf(series2, 'fptT')}" fill="none" stroke="${wCol}" stroke-width="1.6" stroke-dasharray="5,3"/>
            <path d="${pathOf(series1, 'fptT')}" fill="none" stroke="${pCol}" stroke-width="1.6" stroke-dasharray="5,3"/>
            <circle cx="${curX1.toFixed(1)}" cy="${yOf(tol.pinion.FpT).toFixed(1)}" r="4.5" fill="${pCol}"/>
            <circle cx="${curX2.toFixed(1)}" cy="${yOf(tol.wheel.FpT).toFixed(1)}" r="4.5" fill="${wCol}"/>
            <circle cx="${curX1.toFixed(1)}" cy="${yOf(tol.pinion.fptT).toFixed(1)}" r="3.5" fill="${pCol}"/>
            <circle cx="${curX2.toFixed(1)}" cy="${yOf(tol.wheel.fptT).toFixed(1)}" r="3.5" fill="${wCol}"/>
            <text x="${W / 2}" y="${H - 8}" fill="${fg}" font-size="11" text-anchor="middle">ISO 17485:2006 Accuracy Grade (Selected: Pinion G${tol.pinion.grade}, Wheel G${tol.wheel.grade})</text>
            <g transform="translate(${padL + 12}, ${padT + 14})" font-size="11">
                <line x1="0" y1="0" x2="18" y2="0" stroke="${pCol}" stroke-width="2.2"/><text x="24" y="4" fill="${fg}">Pinion FpT / fptT (dashed)</text>
                <line x1="185" y1="0" x2="203" y2="0" stroke="${wCol}" stroke-width="2.2"/><text x="209" y="4" fill="${fg}">Wheel FpT / fptT (dashed)</text>
            </g>
        </svg>`;
    }

    /* =========================================================================
     * ASCII R12 DXF & PNG Export Helpers
     * ========================================================================= */
    function buildDXF(entities) {
        const lines = [
            '0', 'SECTION', '2', 'HEADER', '9', '$ACADVER', '1', 'AC1009', '0', 'ENDSEC',
            '0', 'SECTION', '2', 'ENTITIES'
        ];
        entities.forEach(e => {
            if (e.type === 'LINE') {
                lines.push('0', 'LINE', '8', e.layer || '0',
                    '10', e.x1.toFixed(5), '20', e.y1.toFixed(5), '30', '0.0',
                    '11', e.x2.toFixed(5), '21', e.y2.toFixed(5), '31', '0.0');
            } else if (e.type === 'POLYLINE' && e.points.length >= 2) {
                for (let i = 0; i < e.points.length; i++) {
                    const a = e.points[i];
                    const b = e.points[(i + 1) % e.points.length];
                    if (!e.closed && i === e.points.length - 1) break;
                    lines.push('0', 'LINE', '8', e.layer || '0',
                        '10', a[0].toFixed(5), '20', a[1].toFixed(5), '30', '0.0',
                        '11', b[0].toFixed(5), '21', b[1].toFixed(5), '31', '0.0');
                }
            }
        });
        lines.push('0', 'ENDSEC', '0', 'EOF');
        return lines.join('\r\n') + '\r\n';
    }

    function triggerDownload(blob, filename) {
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
    }

    function exportAxialDXF(geom, blankOpts = {}, filename = 'bevel_axial_section.dxf') {
        const { p, w, toWorldPinion, toWorldWheel } = buildAxialPolygons(geom, blankOpts);
        const ents = [];
        [1, -1].forEach(sgn => {
            ents.push({ type: 'POLYLINE', layer: 'PINION_BLANK', closed: true, points: p.bodyPoly.map(pt => toWorldPinion(pt, sgn)) });
            ents.push({ type: 'POLYLINE', layer: 'PINION_TEETH', closed: true, points: p.toothPoly.map(pt => toWorldPinion(pt, sgn)) });
            ents.push({ type: 'POLYLINE', layer: 'WHEEL_BLANK', closed: true, points: w.bodyPoly.map(pt => toWorldWheel(pt, sgn)) });
            ents.push({ type: 'POLYLINE', layer: 'WHEEL_TEETH', closed: true, points: w.toothPoly.map(pt => toWorldWheel(pt, sgn)) });
            const pE = toWorldPinion(p.pitchE, sgn);
            const wE = toWorldWheel(w.pitchE, sgn);
            ents.push({ type: 'LINE', layer: 'PITCH_CONES', x1: geom.tz1, y1: 0, x2: pE[0], y2: pE[1] });
            ents.push({ type: 'LINE', layer: 'PITCH_CONES', x1: geom.tz2 * cosd(geom.inputs.Sigma), y1: geom.tz2 * sind(geom.inputs.Sigma), x2: wE[0], y2: wE[1] });
        });
        const dxf = buildDXF(ents);
        triggerDownload(new Blob([dxf], { type: 'application/dxf' }), filename);
    }

    function exportVirtualMeshDXF(geom, virtB1, filename = 'bevel_virtual_mesh.dxf') {
        const g1 = generateVirtualToothFlanks(virtB1.zvn1, geom.mmn, geom.ham1, geom.hfm1, virtB1.alpha_e, geom.smn1, geom.rho_a01, 5);
        const g2 = generateVirtualToothFlanks(virtB1.zvn2, geom.mmn, geom.ham2, geom.hfm2, virtB1.alpha_e, geom.smn2, geom.rho_a02, 5);
        const ents = [];
        const addGear = (g, cy, rot, layer) => {
            const c = Math.cos(rot), s = Math.sin(rot);
            g.teeth.forEach(pts => {
                ents.push({
                    type: 'POLYLINE', layer, closed: true,
                    points: pts.map(([lx, ly]) => [lx * c - ly * s, cy + lx * s + ly * c])
                });
            });
        };
        addGear(g1, -g1.r, Math.PI / 2, 'PINION_VIRTUAL');
        addGear(g2, +g2.r, -Math.PI / 2 + Math.PI / virtB1.zvn2, 'WHEEL_VIRTUAL');
        triggerDownload(new Blob([buildDXF(ents)], { type: 'application/dxf' }), filename);
    }

    function exportCanvasPNG(canvas, filename = 'bevel_view.png') {
        if (!canvas) return;
        canvas.toBlob(blob => {
            if (blob) triggerDownload(blob, filename);
        }, 'image/png');
    }

    function exportSVGAsPNG(svgMarkup, filename = 'bevel_chart.png') {
        const img = new Image();
        const blob = new Blob([svgMarkup], { type: 'image/svg+xml;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        img.onload = () => {
            const c = document.createElement('canvas');
            c.width = img.width * 2;
            c.height = img.height * 2;
            const ctx = c.getContext('2d');
            ctx.scale(2, 2);
            ctx.drawImage(img, 0, 0);
            URL.revokeObjectURL(url);
            exportCanvasPNG(c, filename);
        };
        img.src = url;
    }

    /* =========================================================================
     * ISO/TS 10300-20:2021 Scuffing Contact Temperature Profile SVG Chart
     * ========================================================================= */
    function buildScuffingProfileSVG(scuff, lightTheme = false) {
        if (!scuff || !scuff.points || scuff.points.length < 2) return '';
        const U = root.Units;
        const pts = scuff.points;
        const W = 760, H = 260;
        const padL = 64, padR = 26, padT = 28, padB = 46;
        const plotW = W - padL - padR;
        const plotH = H - padT - padB;

        const bg = lightTheme ? '#ffffff' : '#16191f';
        const gridCol = lightTheme ? '#d7dce2' : '#2b313c';
        const txtCol = lightTheme ? '#1b1f26' : '#d6dbe4';
        const subCol = lightTheme ? '#4b5563' : '#9aa4b2';

        const toDispT = c => U ? U.fromMetric(c, 'temp') : c;
        const toDispL = mm => U ? U.fromMetric(mm, 'length') : mm;
        const tUnit = U ? U.QUANTITIES.temp[U.isUS() ? 'us' : 'metric'].label : '°C';
        const lUnit = U ? U.QUANTITIES.length[U.isUS() ? 'us' : 'metric'].label : 'mm';

        const gMin = pts[0].gY;
        const gMax = pts[pts.length - 1].gY;
        const gSpan = Math.max(1e-6, gMax - gMin);

        const allTempsC = [scuff.theta_Oil, scuff.theta_M, scuff.theta_SC];
        pts.forEach(p => { allTempsC.push(p.theta_C_Y, p.theta_S_Y); });
        const rawMin = Math.min(...allTempsC.map(toDispT));
        const rawMax = Math.max(...allTempsC.map(toDispT));
        const tPad = Math.max(20, (rawMax - rawMin) * 0.12);
        const yMin = Math.floor((rawMin - tPad * 0.5) / 20) * 20;
        const yMax = Math.ceil((rawMax + tPad) / 20) * 20;
        const ySpan = Math.max(1, yMax - yMin);

        const sx = g => padL + ((g - gMin) / gSpan) * plotW;
        const sy = tDisp => padT + plotH - ((tDisp - yMin) / ySpan) * plotH;

        let svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" style="width:100%;max-width:${W}px;height:auto;display:block;">`;
        svg += `<rect width="${W}" height="${H}" rx="4" fill="${bg}"/>`;

        // Horizontal temperature grid lines
        const nTicks = 5;
        for (let k = 0; k <= nTicks; k++) {
            const tv = yMin + (ySpan * k) / nTicks;
            const y = sy(tv);
            svg += `<line x1="${padL}" y1="${y.toFixed(1)}" x2="${W - padR}" y2="${y.toFixed(1)}" stroke="${gridCol}" stroke-width="1"/>`;
            svg += `<text x="${padL - 8}" y="${(y + 4).toFixed(1)}" fill="${subCol}" font-size="11" text-anchor="end" font-family="Roboto,sans-serif">${tv.toFixed(0)}</text>`;
        }

        // Pitch point vertical line (g_Y = 0)
        if (gMin < 0 && gMax > 0) {
            const x0 = sx(0);
            svg += `<line x1="${x0.toFixed(1)}" y1="${padT}" x2="${x0.toFixed(1)}" y2="${padT + plotH}" stroke="${gridCol}" stroke-dasharray="4,3" stroke-width="1.2"/>`;
            svg += `<text x="${x0.toFixed(1)}" y="${padT + plotH + 14}" fill="${subCol}" font-size="10" text-anchor="middle" font-family="Roboto,sans-serif">P (0)</text>`;
        }

        // Start (A) and End (E) X labels
        svg += `<text x="${padL}" y="${padT + plotH + 14}" fill="${subCol}" font-size="10" text-anchor="start" font-family="Roboto,sans-serif">A (${toDispL(gMin).toFixed(2)} ${lUnit})</text>`;
        svg += `<text x="${W - padR}" y="${padT + plotH + 14}" fill="${subCol}" font-size="10" text-anchor="end" font-family="Roboto,sans-serif">E (${toDispL(gMax).toFixed(2)} ${lUnit})</text>`;
        svg += `<text x="${padL + plotW / 2}" y="${H - 8}" fill="${txtCol}" font-size="11" text-anchor="middle" font-family="Roboto,sans-serif">Path of Contact Coordinate g_Y (${lUnit})</text>`;
        svg += `<text x="16" y="${padT + plotH / 2}" fill="${txtCol}" font-size="11" text-anchor="middle" font-family="Roboto,sans-serif" transform="rotate(-90 16 ${padT + plotH / 2})">Temperature (${tUnit})</text>`;

        // Bulk temperature theta_M dashed reference line
        const yM = sy(toDispT(scuff.theta_M));
        svg += `<line x1="${padL}" y1="${yM.toFixed(1)}" x2="${W - padR}" y2="${yM.toFixed(1)}" stroke="#3b82f6" stroke-dasharray="6,4" stroke-width="1.5"/>`;

        // Permissible contact temperature theta_S,Y polyline
        const sPath = pts.map((p, idx) => `${idx === 0 ? 'M' : 'L'}${sx(p.gY).toFixed(1)},${sy(toDispT(p.theta_S_Y)).toFixed(1)}`).join(' ');
        svg += `<path d="${sPath}" fill="none" stroke="#ef4444" stroke-width="2" stroke-dasharray="6,3"/>`;

        // Contact temperature theta_C,Y polyline + subtle area fill above theta_M
        const cPath = pts.map((p, idx) => `${idx === 0 ? 'M' : 'L'}${sx(p.gY).toFixed(1)},${sy(toDispT(p.theta_C_Y)).toFixed(1)}`).join(' ');
        const areaPath = `${cPath} L${sx(gMax).toFixed(1)},${yM.toFixed(1)} L${sx(gMin).toFixed(1)},${yM.toFixed(1)} Z`;
        svg += `<path d="${areaPath}" fill="#ff800d" fill-opacity="0.16"/>`;
        svg += `<path d="${cPath}" fill="none" stroke="#ff800d" stroke-width="2.4"/>`;

        // Points & critical minimum S_S marker
        pts.forEach(p => {
            const cx = sx(p.gY);
            const cy = sy(toDispT(p.theta_C_Y));
            const isCrit = p.Y === scuff.S_S_Y_idx;
            svg += `<circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="${isCrit ? 4.8 : 2.5}" fill="${isCrit ? '#ef4444' : '#ff800d'}" stroke="${bg}" stroke-width="1.2"/>`;
            if (isCrit) {
                const lblY = Math.max(padT + 14, cy - 10);
                const anchor = cx > padL + plotW * 0.72 ? 'end' : (cx < padL + plotW * 0.28 ? 'start' : 'middle');
                svg += `<text x="${cx.toFixed(1)}" y="${lblY.toFixed(1)}" fill="${txtCol}" font-size="11" font-weight="600" text-anchor="${anchor}" font-family="Roboto,sans-serif">Y=${p.Y}: ${toDispT(p.theta_C_Y).toFixed(0)} ${tUnit} (S_S=${p.S_S_Y.toFixed(2)})</text>`;
            }
        });

        // Legend (top bar)
        const legY = 16;
        svg += `<line x1="${padL}" y1="${legY}" x2="${padL + 18}" y2="${legY}" stroke="#ff800d" stroke-width="2.4"/>`;
        svg += `<text x="${padL + 23}" y="${legY + 4}" fill="${txtCol}" font-size="11" font-family="Roboto,sans-serif">Contact Temp θ_C,Y</text>`;
        svg += `<line x1="${padL + 150}" y1="${legY}" x2="${padL + 168}" y2="${legY}" stroke="#3b82f6" stroke-width="1.5" stroke-dasharray="6,4"/>`;
        svg += `<text x="${padL + 173}" y="${legY + 4}" fill="${txtCol}" font-size="11" font-family="Roboto,sans-serif">Bulk Temp θ_M (${toDispT(scuff.theta_M).toFixed(0)} ${tUnit})</text>`;
        svg += `<line x1="${padL + 335}" y1="${legY}" x2="${padL + 353}" y2="${legY}" stroke="#ef4444" stroke-width="2" stroke-dasharray="6,3"/>`;
        svg += `<text x="${padL + 358}" y="${legY + 4}" fill="${txtCol}" font-size="11" font-family="Roboto,sans-serif">Permissible Temp θ_S,Y (${toDispT(scuff.theta_SC).toFixed(0)} ${tUnit})</text>`;

        svg += `</svg>`;
        return svg;
    }

    const Graphics2D = {
        attachPanZoom,
        resetView,
        toggleGrid,
        toggleBoxZoom,
        getViewState: getState,
        renderAxialSection,
        renderVirtualToothMesh,
        renderZoneOfAction,
        buildToleranceChartSVG,
        buildScuffingProfileSVG,
        exportAxialDXF,
        exportVirtualMeshDXF,
        exportCanvasPNG,
        exportSVGAsPNG
    };

    if (typeof module !== 'undefined' && module.exports) module.exports = Graphics2D;
    root.Graphics2D = Graphics2D;
})(typeof window !== 'undefined' ? window : globalThis);
