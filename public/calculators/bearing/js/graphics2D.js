/**
 * graphics2D.js — 2D Parametric Bearing Cross-Section & Engineering Charts (Canvas).
 *
 * Draws:
 *   1. Parametric axial cross-section (rings, rolling element(s), pitch circle Dpw,
 *      contact angle α line of action, bore/OD/width callouts) with interactive pan,
 *      wheel-zoom, and double-click view reset.
 *   2. Roller profile relief P(xk) [µm] and edge stress riser f[k] chart (ISO/TS 16281).
 *   3. ISO 281 Table 3 load-dependent e & Y curves vs. relative axial load.
 */
(function (root) {
    'use strict';

    // Per-canvas interactive pan/zoom state (WeakMap so offscreen report canvases stay stateless)
    const viewStates = new WeakMap();

    function getViewState(canvas) {
        let st = viewStates.get(canvas);
        if (!st) {
            st = { zoom: 1, panX: 0, panY: 0, bound: false, lastParams: null };
            viewStates.set(canvas, st);
        }
        return st;
    }

    function bindPanZoom(canvas) {
        const st = getViewState(canvas);
        if (st.bound) return;
        st.bound = true;

        canvas.style.cursor = 'grab';
        canvas.title = 'Scroll to zoom · Drag to pan · Double-click to reset view';

        let dragging = false;
        let lastX = 0;
        let lastY = 0;

        canvas.addEventListener('wheel', (e) => {
            e.preventDefault();
            const rect = canvas.getBoundingClientRect();
            const mx = e.clientX - rect.left;
            const my = e.clientY - rect.top;
            const factor = e.deltaY < 0 ? 1.15 : (1 / 1.15);
            const nextZoom = Math.max(0.35, Math.min(8.0, st.zoom * factor));
            const ratio = nextZoom / st.zoom;

            // Zoom smoothly around cursor relative to canvas center
            const cx = rect.width * 0.5;
            const cy = rect.height * 0.52;
            st.panX = (mx - cx) - ((mx - cx) - st.panX) * ratio;
            st.panY = (my - cy) - ((my - cy) - st.panY) * ratio;
            st.zoom = nextZoom;

            if (st.lastParams) drawCrossSection(canvas, st.lastParams);
        }, { passive: false });

        canvas.addEventListener('pointerdown', (e) => {
            if (e.button !== 0) return;
            dragging = true;
            lastX = e.clientX;
            lastY = e.clientY;
            canvas.style.cursor = 'grabbing';
            canvas.setPointerCapture(e.pointerId);
        });

        canvas.addEventListener('pointermove', (e) => {
            if (!dragging) return;
            st.panX += (e.clientX - lastX);
            st.panY += (e.clientY - lastY);
            lastX = e.clientX;
            lastY = e.clientY;
            if (st.lastParams) drawCrossSection(canvas, st.lastParams);
        });

        const endDrag = () => {
            dragging = false;
            canvas.style.cursor = 'grab';
        };
        canvas.addEventListener('pointerup', endDrag);
        canvas.addEventListener('pointercancel', endDrag);

        canvas.addEventListener('dblclick', () => {
            st.zoom = 1;
            st.panX = 0;
            st.panY = 0;
            if (st.lastParams) drawCrossSection(canvas, st.lastParams);
        });
    }

    function setupCanvas(canvas, explicitSize) {
        if (!canvas) return null;
        let w, h, dpr;
        if (explicitSize) {
            w = explicitSize.w;
            h = explicitSize.h;
            dpr = explicitSize.dpr || 2;
        } else {
            const rect = canvas.getBoundingClientRect();
            w = Math.max(320, Math.round(rect.width || canvas.clientWidth || 500));
            h = Math.max(200, Math.round(rect.height || canvas.clientHeight || 360));
            dpr = Math.min(window.devicePixelRatio || 1, 2);
        }
        canvas.width = Math.round(w * dpr);
        canvas.height = Math.round(h * dpr);
        const ctx = canvas.getContext('2d');
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        return { ctx, w, h };
    }

    /**
     * 1. Parametric 2D Axial Cross-Section (upper half + centerline + mirrored lower ghost).
     */
    function drawCrossSection(canvas, p, options = {}) {
        const forReport = Boolean(options.forReport);
        const setup = setupCanvas(canvas, options.size || null);
        if (!setup || !p) return;
        const { ctx, w, h } = setup;

        let zoom = 1;
        let panX = 0;
        let panY = 0;
        if (!forReport) {
            bindPanZoom(canvas);
            const st = getViewState(canvas);
            st.lastParams = p;
            zoom = st.zoom;
            panX = st.panX;
            panY = st.panY;
        }

        ctx.fillStyle = '#d0d5dd';
        ctx.fillRect(0, 0, w, h);

        const isBall = p.bearingClass === 'radial_ball' || p.bearingClass === 'thrust_ball';
        const isThrust = p.bearingClass === 'thrust_ball' || p.bearingClass === 'thrust_roller';
        const isDouble = p.arrangement === 'double' || p.arrangement === 'db_df' || p.i >= 2;

        const Dw = isBall ? p.Dw : p.Dwe;
        const Lwe = isBall ? p.Dw : p.Lwe;
        const d = p.compInnerRace ? Math.max(2, p.Dpw - Dw * 1.4) : Math.max(2, p.d);
        const D = p.compOuterRace ? Math.max(d + 4, p.Dpw + Dw * 1.4) : Math.max(d + 4, p.D);
        const B = Math.max(2, p.B);
        const Dpw = Math.max(d + 1, Math.min(D - 1, p.Dpw));
        const alphaRad = (p.alphaDeg || 0) * Math.PI / 180;

        // Coordinate mapping: axial x (horizontal), radial r (vertical, r=0 at centerline)
        const margin = 52;
        const spanX = Math.max(B * 1.45, D * 0.65);
        const spanY = D * 1.15;
        const baseScale = Math.min((w - 2 * margin) / spanX, (h - 2 * margin) / spanY);
        const scale = baseScale * zoom;

        const cx = w * 0.5 + panX;
        const cy = h * 0.52 + panY;
        const tx = x => cx + x * scale;
        const ty = r => cy - r * scale; // +r upward

        // Subtle engineering grid (moves/scales smoothly with pan & zoom)
        ctx.strokeStyle = 'rgba(27,31,38,0.06)';
        ctx.lineWidth = 1;
        const gridStep = Math.max(18, Math.min(60, 30 * zoom));
        const startGx = ((cx % gridStep) + gridStep) % gridStep;
        const startGy = ((cy % gridStep) + gridStep) % gridStep;
        for (let gx = startGx; gx < w; gx += gridStep) {
            ctx.beginPath(); ctx.moveTo(gx, 0); ctx.lineTo(gx, h); ctx.stroke();
        }
        for (let gy = startGy; gy < h; gy += gridStep) {
            ctx.beginPath(); ctx.moveTo(0, gy); ctx.lineTo(w, gy); ctx.stroke();
        }

        // Shaft axis centerline (dash-dot)
        ctx.save();
        ctx.strokeStyle = '#4b5563';
        ctx.lineWidth = 1.2;
        ctx.setLineDash([12, 4, 2, 4]);
        ctx.beginPath();
        ctx.moveTo(16, cy);
        ctx.lineTo(w - 16, cy);
        ctx.stroke();
        ctx.restore();

        const drawHalf = (sign) => {
            const ry = r => cy - sign * r * scale;
            const rInner = d / 2;
            const rOuter = D / 2;
            const rPitch = Dpw / 2;
            const halfB = B / 2;

            // Rings / Washers
            ctx.fillStyle = sign > 0 ? '#9aa5b4' : 'rgba(154,165,180,0.45)';
            ctx.strokeStyle = '#1b1f26';
            ctx.lineWidth = 1.5;

            if (!isThrust) {
                const rFw = rPitch - Dw * 0.5;
                const rEw = rPitch + Dw * 0.5;
                const innerTop = Math.max(rInner + 0.6, isBall ? rPitch - Dw * 0.34 : rFw);
                const outerBot = Math.min(rOuter - 0.6, isBall ? rPitch + Dw * 0.34 : rEw);

                if (!p.compInnerRace) {
                    ctx.beginPath();
                    ctx.rect(tx(-halfB), Math.min(ry(innerTop), ry(rInner)), B * scale, Math.abs(ry(innerTop) - ry(rInner)));
                    ctx.fill(); ctx.stroke();
                } else if (sign > 0) {
                    ctx.save();
                    ctx.strokeStyle = '#b34d00';
                    ctx.lineWidth = 1.5;
                    ctx.setLineDash([6, 3]);
                    ctx.beginPath();
                    ctx.moveTo(tx(-halfB * 1.15), ry(rFw));
                    ctx.lineTo(tx(halfB * 1.15), ry(rFw));
                    ctx.stroke();
                    ctx.restore();
                }

                if (!p.compOuterRace) {
                    ctx.beginPath();
                    ctx.rect(tx(-halfB), Math.min(ry(rOuter), ry(outerBot)), B * scale, Math.abs(ry(rOuter) - ry(outerBot)));
                    ctx.fill(); ctx.stroke();
                } else if (sign > 0) {
                    ctx.save();
                    ctx.strokeStyle = '#b34d00';
                    ctx.lineWidth = 1.5;
                    ctx.setLineDash([6, 3]);
                    ctx.beginPath();
                    ctx.moveTo(tx(-halfB * 1.15), ry(rEw));
                    ctx.lineTo(tx(halfB * 1.15), ry(rEw));
                    ctx.stroke();
                    ctx.restore();
                }
            } else {
                const washW = Math.max(1.2, (B - Dw * 0.72) / 2);
                ctx.beginPath();
                ctx.rect(tx(-halfB), Math.min(ry(rOuter), ry(rInner)), washW * scale, Math.abs(ry(rOuter) - ry(rInner)));
                ctx.fill(); ctx.stroke();

                ctx.beginPath();
                ctx.rect(tx(halfB - washW), Math.min(ry(rOuter), ry(rInner)), washW * scale, Math.abs(ry(rOuter) - ry(rInner)));
                ctx.fill(); ctx.stroke();
            }

            // Rolling element(s)
            const rowOffsets = isDouble ? [-B * 0.24, B * 0.24] : [0];
            rowOffsets.forEach((xOff, idx) => {
                const ex = tx(xOff);
                const ey = ry(rPitch);
                const rowSign = isDouble ? (idx === 0 ? -1 : 1) : 1;

                if (sign > 0) {
                    const lineLen = Dw * 0.92 * scale;
                    const aPlot = isThrust ? (Math.PI / 2 - alphaRad) : alphaRad * rowSign;
                    const dx = Math.sin(aPlot) * lineLen;
                    const dy = -Math.cos(aPlot) * lineLen;
                    ctx.save();
                    ctx.strokeStyle = '#ff800d';
                    ctx.lineWidth = 1.8;
                    ctx.setLineDash([5, 3]);
                    ctx.beginPath();
                    ctx.moveTo(ex - dx, ey - dy);
                    ctx.lineTo(ex + dx, ey + dy);
                    ctx.stroke();
                    ctx.restore();
                }

                ctx.save();
                ctx.translate(ex, ey);
                if (isBall) {
                    const rad = (Dw / 2) * scale;
                    const grad = ctx.createRadialGradient(-rad * 0.3, -rad * 0.3, rad * 0.1, 0, 0, rad);
                    grad.addColorStop(0, '#f8fafc');
                    grad.addColorStop(0.7, '#cbd5e1');
                    grad.addColorStop(1, '#64748b');
                    ctx.fillStyle = sign > 0 ? grad : 'rgba(203,213,225,0.55)';
                    ctx.beginPath();
                    ctx.arc(0, 0, Math.max(2, rad), 0, Math.PI * 2);
                    ctx.fill();
                    ctx.strokeStyle = '#1b1f26';
                    ctx.lineWidth = 1.5;
                    ctx.stroke();
                } else {
                    const rot = isThrust
                        ? (sign * (Math.PI / 2 - alphaRad))
                        : (-sign * rowSign * alphaRad);
                    ctx.rotate(rot);
                    const rw = Lwe * scale;
                    const rh = Dw * scale;
                    ctx.fillStyle = sign > 0 ? '#dbe2ea' : 'rgba(219,226,234,0.5)';
                    ctx.strokeStyle = '#1b1f26';
                    ctx.lineWidth = 1.5;

                    if (p.subtype === 'spherical') {
                        ctx.beginPath();
                        ctx.ellipse(0, 0, Math.max(2, rw / 2), Math.max(2, rh / 2), 0, 0, Math.PI * 2);
                        ctx.fill(); ctx.stroke();
                    } else if (p.subtype === 'tapered') {
                        const taper = rh * 0.12;
                        ctx.beginPath();
                        ctx.moveTo(-rw / 2, -rh / 2 + taper);
                        ctx.lineTo(rw / 2, -rh / 2);
                        ctx.lineTo(rw / 2, rh / 2);
                        ctx.lineTo(-rw / 2, rh / 2 - taper);
                        ctx.closePath();
                        ctx.fill(); ctx.stroke();
                    } else {
                        const cr = Math.min(rw, rh) * 0.12;
                        ctx.beginPath();
                        ctx.roundRect(-rw / 2, -rh / 2, rw, rh, cr);
                        ctx.fill(); ctx.stroke();
                    }
                }
                ctx.restore();
            });
        };

        drawHalf(-1);
        drawHalf(1);

        // Pitch diameter dashed reference line
        ctx.save();
        ctx.strokeStyle = '#15803d';
        ctx.lineWidth = 1.2;
        ctx.setLineDash([4, 4]);
        ctx.beginPath();
        ctx.moveTo(tx(-B * 0.72), ty(Dpw / 2));
        ctx.lineTo(tx(B * 0.72), ty(Dpw / 2));
        ctx.stroke();
        ctx.restore();

        // Larger, crisp dimension callout box (fixed in screen space so always readable during zoom/pan)
        const U = root.Units;
        const lines = [
            { text: p.compInnerRace ? `Fw (Shaft Race) = ${U.fmtWithUnit(Dpw - Dw, 'lengthCoarse')}` : `d = ${U.fmtWithUnit(p.d, 'lengthCoarse')}`, color: '#1b1f26' },
            { text: p.compOuterRace ? `Ew (Bore Race) = ${U.fmtWithUnit(Dpw + Dw, 'lengthCoarse')}` : `D = ${U.fmtWithUnit(p.D, 'lengthCoarse')}`, color: '#1b1f26' },
            { text: `B = ${U.fmtWithUnit(B, 'lengthCoarse')}`, color: '#1b1f26' },
            { text: `Dpw = ${U.fmtWithUnit(Dpw, 'lengthCoarse')}`, color: '#15803d' },
            { text: `α = ${p.alphaDeg.toFixed(1)}°`, color: '#b34d00' }
        ];

        ctx.save();
        ctx.font = '600 14px Roboto, Segoe UI, sans-serif';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'top';
        const lineH = 20;
        const maxTw = Math.max(...lines.map(l => ctx.measureText(l.text).width));
        const boxX = 10, boxY = 10, boxW = maxTw + 20, boxH = lines.length * lineH + 14;

        ctx.fillStyle = 'rgba(237, 240, 243, 0.90)';
        ctx.strokeStyle = 'rgba(157, 166, 179, 0.9)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.roundRect(boxX, boxY, boxW, boxH, 5);
        ctx.fill();
        ctx.stroke();

        lines.forEach((l, i) => {
            ctx.fillStyle = l.color;
            ctx.fillText(l.text, boxX + 10, boxY + 8 + i * lineH);
        });

        // Subtle zoom/pan hint in interactive mode only
        if (!forReport) {
            const zoomPct = Math.round(zoom * 100);
            const hint = `${zoomPct}% · Scroll to zoom · Drag to pan · Double-click to reset`;
            ctx.font = '500 11.5px Roboto, Segoe UI, sans-serif';
            const hw = ctx.measureText(hint).width;
            ctx.fillStyle = 'rgba(237, 240, 243, 0.86)';
            ctx.beginPath();
            ctx.roundRect(w - hw - 20, h - 28, hw + 12, 20, 4);
            ctx.fill();
            ctx.fillStyle = '#4b5563';
            ctx.textAlign = 'right';
            ctx.fillText(hint, w - 14, h - 23);
        }
        ctx.restore();
    }

    /**
     * 2. Roller Profile P(xk) [µm] and Edge Stress Riser f[k] chart (Tab 2 & Report).
     */
    function drawRollerProfile(canvas, slices, Lwe, options = {}) {
        const setup = setupCanvas(canvas, options.size || null);
        if (!setup || !slices || !slices.length) return;
        const { ctx, w, h } = setup;

        ctx.fillStyle = '#edf0f3';
        ctx.fillRect(0, 0, w, h);

        const padL = 54, padR = 54, padT = 28, padB = 34;
        const pw = w - padL - padR;
        const ph = h - padT - padB;

        const maxP = Math.max(1, ...slices.map(s => s.P_um));
        const maxF = Math.max(1.2, ...slices.map(s => s.fk));
        const minF = 1.0;

        // Axes box
        ctx.strokeStyle = '#9da6b3';
        ctx.lineWidth = 1;
        ctx.strokeRect(padL, padT, pw, ph);

        // Plot P(xk) in orange
        ctx.strokeStyle = '#ff800d';
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        slices.forEach((s, idx) => {
            const x = padL + ((s.xk + Lwe / 2) / Lwe) * pw;
            const y = padT + ph - (s.P_um / maxP) * ph;
            if (idx === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
        });
        ctx.stroke();

        // Plot f[k] in teal dashed
        ctx.save();
        ctx.strokeStyle = '#15803d';
        ctx.lineWidth = 1.8;
        ctx.setLineDash([5, 3]);
        ctx.beginPath();
        slices.forEach((s, idx) => {
            const x = padL + ((s.xk + Lwe / 2) / Lwe) * pw;
            const y = padT + ph - ((s.fk - minF) / (maxF - minF)) * ph;
            if (idx === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
        });
        ctx.stroke();
        ctx.restore();

        // Labels (larger & crisp)
        ctx.font = '600 12.5px Roboto, Segoe UI, sans-serif';
        ctx.fillStyle = '#b34d00';
        ctx.textAlign = 'left';
        ctx.fillText(`Profile Relief P(xk) max: ${maxP.toFixed(1)} µm`, padL + 2, 18);
        ctx.fillStyle = '#15803d';
        ctx.textAlign = 'right';
        ctx.fillText(`Edge Stress Factor f[k] max: ${maxF.toFixed(2)}`, w - padR - 2, 18);
        ctx.fillStyle = '#4b5563';
        ctx.textAlign = 'center';
        ctx.fillText(`Axial Position xk (−${(Lwe / 2).toFixed(1)} to +${(Lwe / 2).toFixed(1)} mm)`, padL + pw / 2, h - 10);
    }

    /**
     * 3. ISO 281 Table 3 load-dependent e & Y curves vs. relative axial load (Tab 4).
     */
    function drawFactorsChart(canvas, curve, options = {}) {
        const setup = setupCanvas(canvas, options.size || null);
        if (!setup || !curve || !curve.length) return;
        const { ctx, w, h } = setup;

        ctx.fillStyle = '#edf0f3';
        ctx.fillRect(0, 0, w, h);

        const padL = 48, padR = 48, padT = 26, padB = 34;
        const pw = w - padL - padR;
        const ph = h - padT - padB;

        const maxX = Math.max(...curve.map(c => c.relLoad));
        const maxY = Math.max(2.5, ...curve.map(c => c.Y_gt));
        const maxE = Math.max(0.6, ...curve.map(c => c.e));

        ctx.strokeStyle = '#9da6b3';
        ctx.lineWidth = 1;
        ctx.strokeRect(padL, padT, pw, ph);

        ctx.strokeStyle = '#ff800d';
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        curve.forEach((c, idx) => {
            const x = padL + (c.relLoad / maxX) * pw;
            const y = padT + ph - (c.Y_gt / maxY) * ph;
            if (idx === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
        });
        ctx.stroke();

        ctx.strokeStyle = '#15803d';
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        curve.forEach((c, idx) => {
            const x = padL + (c.relLoad / maxX) * pw;
            const y = padT + ph - (c.e / maxE) * ph;
            if (idx === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
        });
        ctx.stroke();

        ctx.font = '600 12px Roboto, Segoe UI, sans-serif';
        ctx.fillStyle = '#b34d00';
        ctx.textAlign = 'left';
        ctx.fillText(`Y (>e): ${curve[0].Y_gt.toFixed(2)} → ${curve[curve.length - 1].Y_gt.toFixed(2)}`, padL + 4, 17);
        ctx.fillStyle = '#15803d';
        ctx.textAlign = 'right';
        ctx.fillText(`e: ${curve[0].e.toFixed(2)} → ${curve[curve.length - 1].e.toFixed(2)}`, w - padR - 4, 17);
        ctx.fillStyle = '#4b5563';
        ctx.textAlign = 'center';
        ctx.fillText(`Relative Axial Load (0 to ${maxX.toFixed(2)})`, padL + pw / 2, h - 10);
    }

    root.BearingGraphics2D = {
        drawCrossSection,
        drawRollerProfile,
        drawFactorsChart
    };
})(typeof window !== 'undefined' ? window : globalThis);
