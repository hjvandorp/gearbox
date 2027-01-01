/**
 * dxf-export.js — Watertight Closed-Contour Revolve Profile DXF Exporter (AutoCAD R12, mm).
 *
 * Outputs exact LINE and ARC entities on layer "PROFILE" forming a single closed 2D half-section
 * loop (X = axial z >= 0, Y = radial r >= 0) ready to import into SolidWorks, Fusion 360,
 * Inventor, Onshape, or FreeCAD and revolve around the "CENTERLINE" axis (Y = 0).
 */
(function (root) {
  'use strict';

  const DEG2RAD = Math.PI / 180;
  const RAD2DEG = 180 / Math.PI;
  const EPS = 1e-5;

  function normDeg(deg) {
    let a = deg % 360;
    if (a < 0) a += 360;
    return a;
  }

  /**
   * Compute exact circle center and CCW DXF arc angles for an arc of radius r
   * from (x1, y1) to (x2, y2).
   * `ccw = true` picks the minor arc curving counter-clockwise from p1 to p2;
   * `ccw = false` picks the minor arc curving clockwise from p1 to p2.
   */
  function makeArcEntity(x1, y1, x2, y2, rInput, ccw, layer = 'PROFILE') {
    const dx = x2 - x1;
    const dy = y2 - y1;
    const chord = Math.hypot(dx, dy);
    if (chord < EPS) return null;

    const r = Math.max(rInput, chord / 2 + 1e-6);
    const mx = (x1 + x2) / 2;
    const my = (y1 + y2) / 2;
    const h = Math.sqrt(Math.max(0, r * r - (chord * chord) / 4));
    // Unit left normal of p1 -> p2
    const nx = -dy / chord;
    const ny = dx / chord;
    const side = ccw ? 1 : -1;
    const cx = mx + side * h * nx;
    const cy = my + side * h * ny;

    const a1 = normDeg(Math.atan2(y1 - cy, x1 - cx) * RAD2DEG);
    const a2 = normDeg(Math.atan2(y2 - cy, x2 - cx) * RAD2DEG);

    // DXF ARC always sweeps CCW from startAngle to endAngle
    return {
      type: 'ARC',
      layer,
      cx,
      cy,
      r,
      startAngle: ccw ? a1 : a2,
      endAngle: ccw ? a2 : a1,
      x1,
      y1,
      x2,
      y2
    };
  }

  function makeLineEntity(x1, y1, x2, y2, layer = 'PROFILE') {
    if (Math.hypot(x2 - x1, y2 - y1) < EPS) return null;
    return { type: 'LINE', layer, x1, y1, x2, y2 };
  }

  /**
   * Build the ordered chain of LINE & ARC entities for a closed revolve half-section (Y >= 0).
   */
  function buildRevolveEntities(state, shaftEngine) {
    const segments = state.segments || [];
    const bores = state.bores || [];
    const centerDrills = state.centerDrills || {};
    if (!segments.length) return [];

    const L = segments.reduce((s, seg) => s + Math.max(1, Number(seg.length) || 0), 0);
    const entities = [];
    let curX = 0;
    let curY = 0;

    const startAt = (x, y) => { curX = x; curY = y; };
    const lineTo = (x, y) => {
      const e = makeLineEntity(curX, curY, x, y, 'PROFILE');
      if (e) entities.push(e);
      curX = x;
      curY = y;
    };
    const arcTo = (x, y, r, ccw) => {
      const e = makeArcEntity(curX, curY, x, y, r, ccw, 'PROFILE');
      if (e) entities.push(e);
      curX = x;
      curY = y;
    };

    // --- 1. EXTERNAL PROFILE (left-to-right, X: 0 -> L, Y > 0) ---
    let startX = 0;
    let startY = 0;
    let z = 0;
    const n = segments.length;

    for (let i = 0; i < n; i += 1) {
      const seg = segments[i];
      const segL = Math.max(1, Number(seg.length) || 40);
      const r = Math.max(3, (Number(seg.od) || 40) / 2);
      const lEdge = seg.leftEdge || 'none';
      const lVal = Math.min(segL * 0.4, Math.max(0, Number(seg.leftVal) || 0));
      const lAng = Math.max(5, Math.min(85, Number(seg.leftAngle ?? 45))) * DEG2RAD;

      if (i === 0) {
        if (lEdge === 'chamfer' && lVal > 0.05) {
          const dr = Math.min(r * 0.85, lVal * Math.tan(lAng));
          startX = 0; startY = r - dr;
          startAt(startX, startY);
          lineTo(lVal, r);
        } else if (lEdge === 'fillet' && lVal > 0.05) {
          const rf = Math.min(r * 0.8, lVal);
          startX = 0; startY = r - rf;
          startAt(startX, startY);
          // Convex left corner in +Y up: sweeps CW (ccw = false)
          arcTo(rf, r, rf, false);
        } else {
          startX = 0; startY = r;
          startAt(startX, startY);
        }
      } else {
        const prev = segments[i - 1];
        const prevR = Math.max(3, (Number(prev.od) || 40) / 2);
        const stepH = Math.abs(r - prevR);

        if (r > prevR) {
          const pEdge = prev.rightEdge || 'none';
          const pVal = Math.min(Math.max(1, Number(prev.length) || 40) * 0.4, Math.max(0, Number(prev.rightVal) || 0));

          if (pEdge === 'undercut' && shaftEngine?.computeUndercutGeometry) {
            const ug = shaftEngine.computeUndercutGeometry({ r: pVal, ...(prev.rightUndercut || {}) });
            const zExit = z - Math.min((Number(prev.length) || 40) * 0.48, ug.f);
            const zT1 = z - ug.uT1;
            const rT1 = Math.max(1, prevR + ug.vT1);
            const zT2 = z - ug.uT2;
            const rT2 = Math.min(r - 0.2, prevR + ug.vT2);
            const rFaceExit = Math.min(r - 0.2, prevR + ug.g);

            lineTo(zExit, prevR);
            lineTo(zT1, rT1);
            // Concave inner corner in +Y up: sweeps CCW (ccw = true)
            arcTo(zT2, rT2, ug.r, true);
            lineTo(z, rFaceExit);
          } else if (pEdge === 'fillet' && pVal > 0.05) {
            const rf = Math.min(stepH * 0.9, pVal);
            lineTo(z - rf, prevR);
            arcTo(z, prevR + rf, rf, true);
          } else {
            lineTo(z, prevR);
          }

          if (lEdge === 'chamfer' && lVal > 0.05) {
            const dr = Math.min(stepH * 0.85, lVal * Math.tan(lAng));
            lineTo(z, r - dr);
            lineTo(z + lVal, r);
          } else if (lEdge === 'fillet' && lVal > 0.05) {
            const rf = Math.min(stepH * 0.85, lVal);
            lineTo(z, r - rf);
            arcTo(z + rf, r, rf, false);
          } else {
            lineTo(z, r);
          }
        } else if (r < prevR) {
          const pEdge = prev.rightEdge || 'none';
          const pVal = Math.min(Math.max(1, Number(prev.length) || 40) * 0.4, Math.max(0, Number(prev.rightVal) || 0));
          const pAng = Math.max(5, Math.min(85, Number(prev.rightAngle ?? 45))) * DEG2RAD;

          if (pEdge === 'chamfer' && pVal > 0.05) {
            const dr = Math.min(stepH * 0.85, pVal * Math.tan(pAng));
            lineTo(z - pVal, prevR);
            lineTo(z, prevR - dr);
          } else if (pEdge === 'fillet' && pVal > 0.05) {
            const rf = Math.min(stepH * 0.85, pVal);
            lineTo(z - rf, prevR);
            arcTo(z, prevR - rf, rf, false);
          } else {
            lineTo(z, prevR);
          }

          if (lEdge === 'undercut' && shaftEngine?.computeUndercutGeometry) {
            const ug = shaftEngine.computeUndercutGeometry({ r: lVal, ...(seg.leftUndercut || {}) });
            const rFaceExit = Math.min(prevR - 0.2, r + ug.g);
            const zT2 = z + ug.uT2;
            const rT2 = Math.min(prevR - 0.2, r + ug.vT2);
            const zT1 = z + ug.uT1;
            const rT1 = Math.max(1, r + ug.vT1);
            const zExit = z + Math.min(segL * 0.48, ug.f);

            lineTo(z, rFaceExit);
            lineTo(zT2, rT2);
            arcTo(zT1, rT1, ug.r, true);
            lineTo(zExit, r);
          } else if (lEdge === 'fillet' && lVal > 0.05) {
            const rf = Math.min(stepH * 0.9, lVal);
            lineTo(z, r + rf);
            arcTo(z + rf, r, rf, true);
          } else {
            lineTo(z, r);
          }
        }
      }

      z += segL;

      if (i === n - 1) {
        const rEdge = seg.rightEdge || 'none';
        const rVal = Math.min(segL * 0.4, Math.max(0, Number(seg.rightVal) || 0));
        const rAng = Math.max(5, Math.min(85, Number(seg.rightAngle ?? 45))) * DEG2RAD;
        if (rEdge === 'chamfer' && rVal > 0.05) {
          const dr = Math.min(r * 0.85, rVal * Math.tan(rAng));
          lineTo(z - rVal, r);
          lineTo(z, r - dr);
        } else if (rEdge === 'fillet' && rVal > 0.05) {
          const rf = Math.min(r * 0.8, rVal);
          lineTo(z - rf, r);
          arcTo(z, r - rf, rf, false);
        } else {
          lineTo(z, r);
        }
      }
    }

    // --- 2. INTERNAL PROFILE (right-to-left, X: L -> 0) ---
    const throughBore = bores.find((b) => b.type === 'through' && Number(b.id) > 0);
    if (throughBore) {
      const rB = Math.max(1, Number(throughBore.id) / 2);
      const chLen = Math.max(0, Number(throughBore.entryChamfer) || 0);
      const chAng = Math.max(5, Math.min(85, Number(throughBore.entryAngle ?? 45))) * DEG2RAD;
      const chDr = Math.min(rB * 0.9, chLen * Math.tan(chAng));

      lineTo(L, rB + chDr);
      if (chLen > 0.05) lineTo(L - chLen, rB);
      lineTo(chLen, rB);
      if (chLen > 0.05) lineTo(0, rB + chDr);
      lineTo(startX, startY);
    } else {
      // Check right-end blind bore or right center drill
      const rightBore = bores.find((b) => b.type === 'blind' && b.fromEnd === 'right' && Number(b.id) > 0);
      const leftBore = bores.find((b) => b.type === 'blind' && b.fromEnd !== 'right' && Number(b.id) > 0);

      if (rightBore) {
        traceBlindBoreRight(rightBore, L, lineTo, arcTo);
      } else if (centerDrills.right?.enabled) {
        traceCenterDrillRight(centerDrills.right, L, lineTo, arcTo);
      } else {
        lineTo(L, 0);
      }

      // Now on centerline Y = 0; trace left-end internal feature in reverse (from tip back to z = 0)
      if (leftBore) {
        traceBlindBoreLeftReverse(leftBore, L, lineTo, arcTo);
      } else if (centerDrills.left?.enabled) {
        traceCenterDrillLeftReverse(centerDrills.left, lineTo, arcTo);
      } else {
        lineTo(0, 0);
      }

      // Close up the left end face back to exact start point
      lineTo(startX, startY);
    }

    // Add revolve axis on CENTERLINE layer
    const axis = makeLineEntity(-12, 0, L + 12, 0, 'CENTERLINE');
    if (axis) entities.push(axis);

    return entities;
  }

  function traceBlindBoreRight(b, L, lineTo, arcTo) {
    const rB = Math.max(1, Number(b.id) / 2);
    const chLen = Math.max(0, Number(b.entryChamfer) || 0);
    const chAng = Math.max(5, Math.min(85, Number(b.entryAngle ?? 45))) * DEG2RAD;
    const chDr = Math.min(rB * 0.9, chLen * Math.tan(chAng));
    const depth = Math.min(L - 2, Math.max(4, Number(b.depth) || 40));
    const drillDeg = Math.max(90, Math.min(180, Number(b.drillAngle) || 180));
    const isFlat = drillDeg >= 178;
    const rf = Math.min(rB * 0.75, depth * 0.35, Math.max(0, Number(b.bottomFillet) || 0));
    const xBot = L - depth;

    lineTo(L, rB + chDr);
    if (chLen > 0.05) lineTo(L - chLen, rB);

    if (isFlat) {
      if (rf > 0.05) {
        lineTo(xBot + rf, rB);
        arcTo(xBot, rB - rf, rf, true);
      } else {
        lineTo(xBot, rB);
      }
      lineTo(xBot, 0);
    } else {
      const halfCone = ((drillDeg / 2) * Math.PI) / 180;
      const xTip = xBot - rB / Math.tan(halfCone);
      const beta = (Math.PI - halfCone) / 2;
      const tTan = rf > 0.05 ? Math.min(rB * 0.6, rf / Math.tan(beta)) : 0;
      if (rf > 0.05) {
        lineTo(xBot + tTan, rB);
        arcTo(xBot - tTan * Math.cos(halfCone), Math.max(0.2, rB - tTan * Math.sin(halfCone)), rf, true);
      } else {
        lineTo(xBot, rB);
      }
      lineTo(xTip, 0);
    }
  }

  function traceBlindBoreLeftReverse(b, L, lineTo, arcTo) {
    const rB = Math.max(1, Number(b.id) / 2);
    const chLen = Math.max(0, Number(b.entryChamfer) || 0);
    const chAng = Math.max(5, Math.min(85, Number(b.entryAngle ?? 45))) * DEG2RAD;
    const chDr = Math.min(rB * 0.9, chLen * Math.tan(chAng));
    const depth = Math.min(L - 2, Math.max(4, Number(b.depth) || 40));
    const drillDeg = Math.max(90, Math.min(180, Number(b.drillAngle) || 180));
    const isFlat = drillDeg >= 178;
    const rf = Math.min(rB * 0.75, depth * 0.35, Math.max(0, Number(b.bottomFillet) || 0));
    const xBot = depth;

    if (isFlat) {
      lineTo(xBot, 0);
      if (rf > 0.05) {
        lineTo(xBot, rB - rf);
        arcTo(xBot - rf, rB, rf, true);
      } else {
        lineTo(xBot, rB);
      }
    } else {
      const halfCone = ((drillDeg / 2) * Math.PI) / 180;
      const xTip = xBot + rB / Math.tan(halfCone);
      const beta = (Math.PI - halfCone) / 2;
      const tTan = rf > 0.05 ? Math.min(rB * 0.6, rf / Math.tan(beta)) : 0;
      lineTo(xTip, 0);
      if (rf > 0.05) {
        lineTo(xBot + tTan * Math.cos(halfCone), Math.max(0.2, rB - tTan * Math.sin(halfCone)));
        arcTo(xBot - tTan, rB, rf, true);
      } else {
        lineTo(xBot, rB);
      }
    }

    if (chLen > 0.05) lineTo(chLen, rB);
    lineTo(0, rB + chDr);
  }

  function traceCenterDrillRight(cfg, L, lineTo, arcTo) {
    const [d1, d2] = String(cfg.size || '3.15/6.7').split('/').map(Number);
    const r1 = (d1 || 3.15) / 2;
    const r2 = (d2 || 6.7) / 2;
    const pilotLen = d1 * 1.35;
    const tipLen = r1 / Math.tan(59 * DEG2RAD);

    if (cfg.form === 'B') {
      const r3 = r2 * 1.32;
      const x1 = L - (r3 - r2) / Math.tan(60 * DEG2RAD);
      const x2 = x1 - (r2 - r1) / Math.tan(30 * DEG2RAD);
      const x3 = x2 - pilotLen;
      lineTo(L, r3); lineTo(x1, r2); lineTo(x2, r1); lineTo(x3, r1); lineTo(x3 - tipLen, 0);
    } else if (cfg.form === 'R') {
      const arcLen = (r2 - r1) * 1.65;
      const R = ((arcLen * arcLen) + Math.pow(r2 - r1, 2)) / (2 * Math.max(0.2, r2 - r1));
      const x1 = L - arcLen;
      const x2 = x1 - pilotLen;
      lineTo(L, r2);
      arcTo(x1, r1, R, false);
      lineTo(x2, r1); lineTo(x2 - tipLen, 0);
    } else {
      const x1 = L - (r2 - r1) / Math.tan(30 * DEG2RAD);
      const x2 = x1 - pilotLen;
      lineTo(L, r2); lineTo(x1, r1); lineTo(x2, r1); lineTo(x2 - tipLen, 0);
    }
  }

  function traceCenterDrillLeftReverse(cfg, lineTo, arcTo) {
    const [d1, d2] = String(cfg.size || '3.15/6.7').split('/').map(Number);
    const r1 = (d1 || 3.15) / 2;
    const r2 = (d2 || 6.7) / 2;
    const pilotLen = d1 * 1.35;
    const tipLen = r1 / Math.tan(59 * DEG2RAD);

    if (cfg.form === 'B') {
      const r3 = r2 * 1.32;
      const x1 = (r3 - r2) / Math.tan(60 * DEG2RAD);
      const x2 = x1 + (r2 - r1) / Math.tan(30 * DEG2RAD);
      const x3 = x2 + pilotLen;
      lineTo(x3 + tipLen, 0); lineTo(x3, r1); lineTo(x2, r1); lineTo(x1, r2); lineTo(0, r3);
    } else if (cfg.form === 'R') {
      const arcLen = (r2 - r1) * 1.65;
      const R = ((arcLen * arcLen) + Math.pow(r2 - r1, 2)) / (2 * Math.max(0.2, r2 - r1));
      const x1 = arcLen;
      const x2 = x1 + pilotLen;
      lineTo(x2 + tipLen, 0); lineTo(x2, r1); lineTo(x1, r1);
      arcTo(0, r2, R, false);
    } else {
      const x1 = (r2 - r1) / Math.tan(30 * DEG2RAD);
      const x2 = x1 + pilotLen;
      lineTo(x2 + tipLen, 0); lineTo(x2, r1); lineTo(x1, r1); lineTo(0, r2);
    }
  }

  /**
   * Generate a complete AutoCAD R12 DXF string (mm) containing the closed PROFILE contour + CENTERLINE.
   */
  function generateShaftDXF(state, shaftEngine = root.ShaftEngine) {
    const entities = buildRevolveEntities(state, shaftEngine);
    const lines = [
      '0', 'SECTION',
      '2', 'HEADER',
      '9', '$ACADVER', '1', 'AC1009',
      '9', '$INSUNITS', '70', '4',
      '0', 'ENDSEC',
      '0', 'SECTION',
      '2', 'TABLES',
      '0', 'TABLE', '2', 'LAYER', '70', '2',
      '0', 'LAYER', '2', 'PROFILE', '70', '0', '62', '7', '6', 'CONTINUOUS',
      '0', 'LAYER', '2', 'CENTERLINE', '70', '0', '62', '1', '6', 'CENTER',
      '0', 'ENDTAB',
      '0', 'ENDSEC',
      '0', 'SECTION',
      '2', 'ENTITIES'
    ];

    for (const e of entities) {
      if (e.type === 'LINE') {
        lines.push(
          '0', 'LINE',
          '8', e.layer,
          '10', e.x1.toFixed(6),
          '20', e.y1.toFixed(6),
          '30', '0.0',
          '11', e.x2.toFixed(6),
          '21', e.y2.toFixed(6),
          '31', '0.0'
        );
      } else if (e.type === 'ARC') {
        lines.push(
          '0', 'ARC',
          '8', e.layer,
          '10', e.cx.toFixed(6),
          '20', e.cy.toFixed(6),
          '30', '0.0',
          '40', e.r.toFixed(6),
          '50', e.startAngle.toFixed(6),
          '51', e.endAngle.toFixed(6)
        );
      }
    }

    lines.push('0', 'ENDSEC', '0', 'EOF', '');
    return { dxf: lines.join('\r\n'), entities };
  }

  root.ShaftDXF = {
    buildRevolveEntities,
    generateShaftDXF
  };
})(typeof window !== 'undefined' ? window : globalThis);
