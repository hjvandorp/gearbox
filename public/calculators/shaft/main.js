/**
 * main.js — Detailed Shaft Designer Controller & Interactive Zoom/Pan 2D Half-Section Renderer.
 *
 * Enforced Edge Rules:
 *  - Fillet (Radius): permitted anywhere (free ends, step-ups, step-downs).
 *  - DIN 509 Undercuts (E, F, G, H): permitted ONLY when adjacent segment has a LARGER diameter.
 *  - Chamfer (with angle from centerline): permitted ONLY on free ends or step-downs (NOT at step-ups).
 *  - Configured via a clean modal dialog.
 *  - 2D Half-Section supports wheel zoom, drag pan, and double-click to reset view.
 */
(function (root) {
  'use strict';

  const $ = (id) => document.getElementById(id);
  const f2 = (v) => Number(v).toFixed(2);
  const DEG2RAD = Math.PI / 180;

  const state = {
    name: 'Stepped Gearbox Shaft',
    materialId: '4140',
    segments: [
      {
        length: 65, od: 35,
        leftEdge: 'chamfer', leftVal: 2.0, leftAngle: 45,
        rightEdge: 'undercut', rightVal: 1.2, rightAngle: 45,
        rightUndercut: { t1: 0.4, a1: 17.5, t2: 0.3, a2: 17.5 }
      },
      { length: 130, od: 50, leftEdge: 'chamfer', leftVal: 1.5, leftAngle: 45, rightEdge: 'fillet', rightVal: 2.0, rightAngle: 45 },
      { length: 65, od: 35, leftEdge: 'fillet', leftVal: 3.0, leftAngle: 45, rightEdge: 'chamfer', rightVal: 2.0, rightAngle: 30 }
    ],
    bores: [
      { fromEnd: 'left', type: 'blind', id: 16, depth: 90, entryChamfer: 1.5, entryAngle: 45, bottomFillet: 2.5, drillAngle: 180 }
    ],
    centerDrills: {
      left: { enabled: false, form: 'A', size: '3.15/6.7' },
      right: { enabled: true, form: 'B', size: '3.15/6.7' }
    },
    feaStations: null,
    mountedMarkers: [],
    integralFeatures: [],
    integralEdgesById: {},
    lastResult: null
  };

  // 2D Half-Section pan/zoom viewBox state
  let viewBox = null;
  let defaultViewBox = { x: -30, y: -50, w: 320, h: 100 };
  let panState = null;

  // Modal editing target
  let modalTarget = null; // { idx, side: 'left' | 'right' }

  /**
   * Determine what edge features are legally permitted on segment `idx`, side `'left' | 'right'`.
   */
  function getEdgeRule(idx, side) {
    const seg = state.segments[idx];
    const adj = side === 'left' ? state.segments[idx - 1] : state.segments[idx + 1];
    const isFreeEnd = !adj;
    const isStepUp = Boolean(adj && Number(adj.od) > Number(seg.od) + 1e-6);
    const isStepDown = Boolean(adj && Number(adj.od) < Number(seg.od) - 1e-6);

    const options = [
      { v: 'none', l: 'Sharp (None)' },
      { v: 'fillet', l: 'Radius / Fillet' }
    ];
    if (!isStepUp) {
      options.push({ v: 'chamfer', l: 'Chamfer (with ∠°)' });
    }
    if (isStepUp) {
      options.push({ v: 'undercut', l: 'Undercut (r, t₁, α₁, t₂, α₂)' });
    }

    const contextText = isFreeEnd
      ? `Free shaft end (OD ${seg.od} mm) — Radius or Chamfer permitted (no undercuts).`
      : isStepUp
        ? `Inner shoulder step-up (OD ${seg.od} → ${adj.od} mm) — Radius or Parametric Undercut permitted (no chamfer).`
        : isStepDown
          ? `Outer shoulder crest (OD ${seg.od} → ${adj.od} mm) — Radius or Chamfer permitted (no undercut).`
          : `Flush joint (OD ${seg.od} mm) — Radius or Chamfer permitted.`;

    return { isFreeEnd, isStepUp, isStepDown, options, contextText };
  }

  /**
   * Automatically sanitize any segment edge that becomes invalid after OD/reorder/delete edits.
   */
  function sanitizeAllEdges() {
    for (let i = 0; i < state.segments.length; i += 1) {
      for (const side of ['left', 'right']) {
        const edgeKey = `${side}Edge`;
        const rule = getEdgeRule(i, side);
        const cur = state.segments[i][edgeKey] || 'none';
        const allowed = rule.options.some((o) => o.v === cur);
        if (!allowed) {
          state.segments[i][edgeKey] = rule.isStepUp ? 'fillet' : 'none';
        }
      }
    }
  }

  function formatEdgeBadge(seg, side) {
    const type = seg[`${side}Edge`] || 'none';
    const val = Number(seg[`${side}Val`]) || 0;
    const ang = Number(seg[`${side}Angle`] ?? 45);
    if (type === 'none') return { text: 'Sharp', isDin: false };
    if (type === 'fillet') return { text: `R${val}`, isDin: false };
    if (type === 'chamfer') return { text: `${val}×${ang}°`, isDin: false };
    if (type === 'undercut' || type.startsWith('din509_')) {
      const u = seg[`${side}Undercut`] || { t1: 0.4, a1: 17.5, t2: 0.3, a2: 17.5 };
      const incl = 90 - (Number(u.a1) || 17.5) - (Number(u.a2) || 17.5);
      return { text: `UC R${val} (${incl.toFixed(0)}°)`, isDin: true };
    }
    return { text: type, isDin: false };
  }

  function openEdgeModal(idx, side) {
    sanitizeAllEdges();
    modalTarget = { idx, side };
    const seg = state.segments[idx];
    const rule = getEdgeRule(idx, side);

    $('edge-modal-title').textContent = `Segment #${idx + 1} — ${side === 'left' ? 'Left' : 'Right'} Edge Feature`;
    $('edge-modal-context').textContent = rule.contextText;

    const sel = $('edge-modal-type');
    sel.innerHTML = rule.options.map((o) => `<option value="${o.v}">${o.l}</option>`).join('');
    sel.value = seg[`${side}Edge`] || 'none';

    $('edge-modal-val').value = seg[`${side}Val`] || (sel.value === 'undercut' ? 1.2 : 2.0);
    $('edge-modal-angle').value = seg[`${side}Angle`] ?? 45;

    const u = seg[`${side}Undercut`] || { t1: 0.4, a1: 17.5, t2: 0.3, a2: 17.5 };
    $('edge-modal-t1').value = u.t1 ?? 0.4;
    $('edge-modal-a1').value = u.a1 ?? 17.5;
    $('edge-modal-t2').value = u.t2 ?? 0.3;
    $('edge-modal-a2').value = u.a2 ?? 17.5;

    syncEdgeModalFields();
    $('edge-modal-backdrop').classList.remove('hidden');
  }

  function syncEdgeModalFields() {
    const type = $('edge-modal-type').value;
    const valWrap = $('edge-modal-val-wrap');
    const valLbl = $('edge-modal-val-label');
    const angWrap = $('edge-modal-angle-wrap');
    const undWrap = $('edge-modal-undercut-wrap');
    const dinBox = $('edge-modal-din-info');

    valWrap.classList.toggle('hidden', type === 'none');
    angWrap.classList.toggle('hidden', type !== 'chamfer');
    undWrap.classList.toggle('hidden', type !== 'undercut');

    if (type === 'chamfer') {
      valLbl.textContent = 'Axial Chamfer Length c (mm)';
      dinBox.classList.add('hidden');
    } else if (type === 'fillet') {
      valLbl.textContent = 'Fillet Radius r (mm)';
      dinBox.classList.add('hidden');
    } else if (type === 'undercut') {
      valLbl.textContent = 'Undercut Fillet Radius r (mm)';
      const g = root.ShaftEngine.computeUndercutGeometry({
        r: $('edge-modal-val').value,
        t1: $('edge-modal-t1').value,
        a1: $('edge-modal-a1').value,
        t2: $('edge-modal-t2').value,
        a2: $('edge-modal-a2').value
      });
      const warn = g.includedAngleDeg <= 5 ? ' ⚠ Angles sum ≥ 85°!' : '';
      dinBox.innerHTML =
        `<strong>Max Insert Included Angle: ${g.includedAngleDeg.toFixed(1)}°</strong>${warn}<br/>` +
        `Groove axial exit f = ${g.f.toFixed(2)} mm · Face exit height g = ${g.g.toFixed(2)} mm`;
      dinBox.classList.remove('hidden');
    } else {
      dinBox.classList.add('hidden');
    }
  }

  function closeEdgeModal() {
    $('edge-modal-backdrop').classList.add('hidden');
    modalTarget = null;
  }

  function renderExternalTable() {
    sanitizeAllEdges();
    const body = $('ext-seg-body');
    const n = state.segments.length;
    body.innerHTML = state.segments.map((seg, i) => {
      const lBadge = formatEdgeBadge(seg, 'left');
      const rBadge = formatEdgeBadge(seg, 'right');
      const isInt = Boolean(seg.isIntegral);
      const rowStyle = isInt ? 'background:rgba(255,128,13,0.10);' : '';
      const labelCell = isInt
        ? `<span style="font-weight:700;color:#b34d00;font-size:10.5px;" title="Integral gear blank (${seg.integralName}) — Length & OD driven by gear">${seg.integralCode || 'INT'}</span>`
        : `${i + 1}`;
      return `
        <tr data-idx="${i}" style="${rowStyle}">
          <td>${labelCell}</td>
          <td><input type="number" step="5" min="5" data-f="length" value="${seg.length}" ${isInt ? 'disabled title="Driven by integral component face width"' : ''} /></td>
          <td><input type="number" step="1" min="6" data-f="od" value="${seg.od}" ${isInt ? 'disabled title="Driven by integral component blank OD (tip diameter)"' : ''} /></td>
          <td><button type="button" class="edge-pill ${lBadge.isDin ? 'is-din' : ''}" data-edit-edge="left">${lBadge.text}</button></td>
          <td><button type="button" class="edge-pill ${rBadge.isDin ? 'is-din' : ''}" data-edit-edge="right">${rBadge.text}</button></td>
          <td>
            <div class="row-btns">
              <button type="button" class="btn btn-xs" data-mv="-1" ${(i === 0 || isInt) ? 'disabled' : ''}>▲</button>
              <button type="button" class="btn btn-xs" data-mv="1" ${(i === n - 1 || isInt) ? 'disabled' : ''}>▼</button>
              <button type="button" class="btn btn-xs btn-danger" data-del="1" ${(n <= 1 || isInt) ? 'disabled' : ''}>×</button>
            </div>
          </td>
        </tr>
      `;
    }).join('');

    body.querySelectorAll('tr').forEach((tr) => {
      const idx = Number(tr.dataset.idx);
      tr.querySelectorAll('[data-f]').forEach((inp) => {
        inp.addEventListener('change', () => {
          const f = inp.dataset.f;
          state.segments[idx][f] = Math.max(1, Number(inp.value) || 1);
          renderExternalTable();
          calculateAll();
        });
      });
      tr.querySelectorAll('[data-edit-edge]').forEach((btn) => {
        btn.addEventListener('click', () => openEdgeModal(idx, btn.dataset.editEdge));
      });
      tr.querySelectorAll('[data-mv]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const swap = idx + Number(btn.dataset.mv);
          if (swap < 0 || swap >= state.segments.length) return;
          const tmp = state.segments[idx];
          state.segments[idx] = state.segments[swap];
          state.segments[swap] = tmp;
          renderExternalTable();
          calculateAll();
        });
      });
      tr.querySelector('[data-del]')?.addEventListener('click', () => {
        if (state.segments.length <= 1) return;
        state.segments.splice(idx, 1);
        renderExternalTable();
        calculateAll();
      });
    });
  }

  function renderBoreTable() {
    const body = $('bore-body');
    if (!state.bores.length) {
      body.innerHTML = '<tr><td colspan="9" style="color:#4b5563;padding:6px;">Solid shaft (no concentric bores). Click "+ Add Bore" to add a through or blind hole.</td></tr>';
      return;
    }

    body.innerHTML = state.bores.map((b, i) => `
      <tr data-bidx="${i}">
        <td>
          <select data-bf="fromEnd" ${b.type === 'through' ? 'disabled' : ''}>
            <option value="left" ${b.fromEnd === 'left' ? 'selected' : ''}>Left</option>
            <option value="right" ${b.fromEnd === 'right' ? 'selected' : ''}>Right</option>
          </select>
        </td>
        <td>
          <select data-bf="type">
            <option value="blind" ${b.type === 'blind' ? 'selected' : ''}>Blind</option>
            <option value="through" ${b.type === 'through' ? 'selected' : ''}>Through</option>
          </select>
        </td>
        <td><input type="number" step="1" min="2" data-bf="id" value="${b.id}" /></td>
        <td><input type="number" step="5" min="5" data-bf="depth" value="${b.depth}" ${b.type === 'through' ? 'disabled' : ''} /></td>
        <td><input type="number" step="0.5" min="0" data-bf="entryChamfer" value="${b.entryChamfer || 0}" title="Axial chamfer length (mm)" /></td>
        <td><input type="number" step="5" min="5" max="85" data-bf="entryAngle" value="${b.entryAngle ?? 45}" title="Chamfer angle from centerline (°)" /></td>
        <td><input type="number" step="0.5" min="0" data-bf="bottomFillet" value="${b.bottomFillet || 0}" ${b.type === 'through' ? 'disabled' : ''} title="True circular bottom fillet radius (mm)" /></td>
        <td><input type="number" step="2" min="90" max="180" data-bf="drillAngle" value="${b.drillAngle || 180}" ${b.type === 'through' ? 'disabled' : ''} title="180° = flat bottom, 118° = standard drill" /></td>
        <td><button type="button" class="btn btn-xs btn-danger" data-bdel="1">×</button></td>
      </tr>
    `).join('');

    body.querySelectorAll('tr').forEach((tr) => {
      const idx = Number(tr.dataset.bidx);
      tr.querySelectorAll('[data-bf]').forEach((inp) => {
        inp.addEventListener('change', () => {
          const f = inp.dataset.bf;
          state.bores[idx][f] = inp.tagName === 'SELECT' ? inp.value : Math.max(0, Number(inp.value) || 0);
          renderBoreTable();
          calculateAll();
        });
      });
      tr.querySelector('[data-bdel]')?.addEventListener('click', () => {
        state.bores.splice(idx, 1);
        renderBoreTable();
        calculateAll();
      });
    });
  }

  function buildExternalHalfPath(segments, signY) {
    const cmds = [];
    const y = (r) => signY * r;
    const sweepConv = signY < 0 ? 1 : 0;
    const sweepConc = signY < 0 ? 0 : 1;

    const n = segments.length;
    let z = 0;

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
          cmds.push(`M 0,${f2(y(r - dr))} L ${f2(lVal)},${f2(y(r))}`);
        } else if (lEdge === 'fillet' && lVal > 0.05) {
          const rf = Math.min(r * 0.8, lVal);
          cmds.push(`M 0,${f2(y(r - rf))} A ${f2(rf)},${f2(rf)} 0 0 ${sweepConv} ${f2(rf)},${f2(y(r))}`);
        } else {
          cmds.push(`M 0,${f2(y(r))}`);
        }
      } else {
        const prev = segments[i - 1];
        const prevR = Math.max(3, (Number(prev.od) || 40) / 2);
        const stepH = Math.abs(r - prevR);

        if (r > prevR) {
          const pEdge = prev.rightEdge || 'none';
          const pVal = Math.min(Math.max(1, Number(prev.length) || 40) * 0.4, Math.max(0, Number(prev.rightVal) || 0));

          if (pEdge === 'undercut') {
            // Exact parametric turning undercut (tangent to v = -t1, u = -t2, angles a1 & a2)
            const ug = root.ShaftEngine.computeUndercutGeometry({ r: pVal, ...(prev.rightUndercut || {}) });
            const zExit = z - Math.min((Number(prev.length) || 40) * 0.48, ug.f);
            const zT1 = z - ug.uT1;
            const rT1 = Math.max(1, prevR + ug.vT1);
            const zT2 = z - ug.uT2;
            const rT2 = Math.min(r - 0.2, prevR + ug.vT2);
            const rFaceExit = Math.min(r - 0.2, prevR + ug.g);

            cmds.push(`L ${f2(zExit)},${f2(y(prevR))}`);
            cmds.push(`L ${f2(zT1)},${f2(y(rT1))}`);
            cmds.push(`A ${f2(ug.r)},${f2(ug.r)} 0 0 ${sweepConc} ${f2(zT2)},${f2(y(rT2))}`);
            cmds.push(`L ${f2(z)},${f2(y(rFaceExit))}`);
          } else if (pEdge === 'fillet' && pVal > 0.05) {
            const rf = Math.min(stepH * 0.9, pVal);
            cmds.push(`L ${f2(z - rf)},${f2(y(prevR))}`);
            cmds.push(`A ${f2(rf)},${f2(rf)} 0 0 ${sweepConc} ${f2(z)},${f2(y(prevR + rf))}`);
          } else {
            cmds.push(`L ${f2(z)},${f2(y(prevR))}`);
          }

          if (lEdge === 'chamfer' && lVal > 0.05) {
            const dr = Math.min(stepH * 0.85, lVal * Math.tan(lAng));
            cmds.push(`L ${f2(z)},${f2(y(r - dr))} L ${f2(z + lVal)},${f2(y(r))}`);
          } else if (lEdge === 'fillet' && lVal > 0.05) {
            const rf = Math.min(stepH * 0.85, lVal);
            cmds.push(`L ${f2(z)},${f2(y(r - rf))} A ${f2(rf)},${f2(rf)} 0 0 ${sweepConv} ${f2(z + rf)},${f2(y(r))}`);
          } else {
            cmds.push(`L ${f2(z)},${f2(y(r))}`);
          }
        } else if (r < prevR) {
          const pEdge = prev.rightEdge || 'none';
          const pVal = Math.min(Math.max(1, Number(prev.length) || 40) * 0.4, Math.max(0, Number(prev.rightVal) || 0));
          const pAng = Math.max(5, Math.min(85, Number(prev.rightAngle ?? 45))) * DEG2RAD;

          if (pEdge === 'chamfer' && pVal > 0.05) {
            const dr = Math.min(stepH * 0.85, pVal * Math.tan(pAng));
            cmds.push(`L ${f2(z - pVal)},${f2(y(prevR))} L ${f2(z)},${f2(y(prevR - dr))}`);
          } else if (pEdge === 'fillet' && pVal > 0.05) {
            const rf = Math.min(stepH * 0.85, pVal);
            cmds.push(`L ${f2(z - rf)},${f2(y(prevR))} A ${f2(rf)},${f2(rf)} 0 0 ${sweepConv} ${f2(z)},${f2(y(prevR - rf))}`);
          } else {
            cmds.push(`L ${f2(z)},${f2(y(prevR))}`);
          }

          if (lEdge === 'undercut') {
            const ug = root.ShaftEngine.computeUndercutGeometry({ r: lVal, ...(seg.leftUndercut || {}) });
            const rFaceExit = Math.min(prevR - 0.2, r + ug.g);
            const zT2 = z + ug.uT2;
            const rT2 = Math.min(prevR - 0.2, r + ug.vT2);
            const zT1 = z + ug.uT1;
            const rT1 = Math.max(1, r + ug.vT1);
            const zExit = z + Math.min(segL * 0.48, ug.f);

            cmds.push(`L ${f2(z)},${f2(y(rFaceExit))}`);
            cmds.push(`L ${f2(zT2)},${f2(y(rT2))}`);
            cmds.push(`A ${f2(ug.r)},${f2(ug.r)} 0 0 ${sweepConc} ${f2(zT1)},${f2(y(rT1))}`);
            cmds.push(`L ${f2(zExit)},${f2(y(r))}`);
          } else if (lEdge === 'fillet' && lVal > 0.05) {
            const rf = Math.min(stepH * 0.9, lVal);
            cmds.push(`L ${f2(z)},${f2(y(r + rf))}`);
            cmds.push(`A ${f2(rf)},${f2(rf)} 0 0 ${sweepConc} ${f2(z + rf)},${f2(y(r))}`);
          } else {
            cmds.push(`L ${f2(z)},${f2(y(r))}`);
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
          cmds.push(`L ${f2(z - rVal)},${f2(y(r))} L ${f2(z)},${f2(y(r - dr))}`);
        } else if (rEdge === 'fillet' && rVal > 0.05) {
          const rf = Math.min(r * 0.8, rVal);
          cmds.push(`L ${f2(z - rf)},${f2(y(r))} A ${f2(rf)},${f2(rf)} 0 0 ${sweepConv} ${f2(z)},${f2(y(r - rf))}`);
        } else {
          cmds.push(`L ${f2(z)},${f2(y(r))}`);
        }
      }
    }

    cmds.push(`L ${f2(z)},0 L 0,0 Z`);
    return cmds.join(' ');
  }

  function buildBoreSVG(b, L) {
    const rB = Math.max(1, (Number(b.id) || 12) / 2);
    const chLen = Math.max(0, Number(b.entryChamfer) || 0);
    const chAng = Math.max(5, Math.min(85, Number(b.entryAngle ?? 45))) * DEG2RAD;
    const chDr = Math.min(rB * 0.9, chLen * Math.tan(chAng));

    if (b.type === 'through') {
      const d = [
        `M 0,${f2(-(rB + chDr))}`,
        `L ${f2(chLen)},${f2(-rB)}`,
        `L ${f2(L - chLen)},${f2(-rB)}`,
        `L ${f2(L)},${f2(-(rB + chDr))}`,
        `L ${f2(L)},${f2(rB + chDr)}`,
        `L ${f2(L - chLen)},${f2(rB)}`,
        `L ${f2(chLen)},${f2(rB)}`,
        `L 0,${f2(rB + chDr)} Z`
      ].join(' ');
      return `<path d="${d}" fill="#e8ecf1" stroke="#1b1f26" stroke-width="1.4"/>`;
    }

    const depth = Math.min(L - 2, Math.max(4, Number(b.depth) || 40));
    const drillDeg = Math.max(90, Math.min(180, Number(b.drillAngle) || 180));
    const halfConeRad = ((drillDeg / 2) * Math.PI) / 180;
    const isFlat = drillDeg >= 178;
    const rf = Math.min(rB * 0.75, depth * 0.35, Math.max(0, Number(b.bottomFillet) || 0));

    const s = b.fromEnd === 'right' ? -1 : 1;
    const x0 = b.fromEnd === 'right' ? L : 0;
    const xBot = x0 + s * depth;

    if (isFlat) {
      const xArcStart = xBot - s * rf;
      const yArcEnd = rB - rf;
      const sweepTop = s > 0 ? 1 : 0;
      const sweepBot = s > 0 ? 1 : 0;
      const d = [
        `M ${f2(x0)},${f2(-(rB + chDr))}`,
        `L ${f2(x0 + s * chLen)},${f2(-rB)}`,
        `L ${f2(xArcStart)},${f2(-rB)}`,
        rf > 0.05 ? `A ${f2(rf)},${f2(rf)} 0 0 ${sweepTop} ${f2(xBot)},${f2(-yArcEnd)}` : `L ${f2(xBot)},${f2(-rB)}`,
        `L ${f2(xBot)},${f2(yArcEnd)}`,
        rf > 0.05 ? `A ${f2(rf)},${f2(rf)} 0 0 ${sweepBot} ${f2(xArcStart)},${f2(rB)}` : `L ${f2(xBot)},${f2(rB)}`,
        `L ${f2(x0 + s * chLen)},${f2(rB)}`,
        `L ${f2(x0)},${f2(rB + chDr)} Z`
      ].join(' ');
      return `<path d="${d}" fill="#e8ecf1" stroke="#1b1f26" stroke-width="1.4"/>`;
    }

    const tipLen = rB / Math.tan(halfConeRad);
    const xTip = xBot + s * tipLen;
    const beta = (Math.PI - halfConeRad) / 2;
    const tTan = rf > 0.05 ? Math.min(rB * 0.6, rf / Math.tan(beta)) : 0;
    const xArcStart = xBot - s * tTan;
    const xArcEnd = xBot + s * (tTan * Math.cos(halfConeRad));
    const yArcEnd = Math.max(0.2, rB - tTan * Math.sin(halfConeRad));
    const sweepTop = s > 0 ? 1 : 0;
    const sweepBot = s > 0 ? 1 : 0;

    const d = [
      `M ${f2(x0)},${f2(-(rB + chDr))}`,
      `L ${f2(x0 + s * chLen)},${f2(-rB)}`,
      `L ${f2(xArcStart)},${f2(-rB)}`,
      rf > 0.05 ? `A ${f2(rf)},${f2(rf)} 0 0 ${sweepTop} ${f2(xArcEnd)},${f2(-yArcEnd)}` : `L ${f2(xBot)},${f2(-rB)}`,
      `L ${f2(xTip)},0`,
      rf > 0.05 ? `L ${f2(xArcEnd)},${f2(yArcEnd)} A ${f2(rf)},${f2(rf)} 0 0 ${sweepBot} ${f2(xArcStart)},${f2(rB)}` : `L ${f2(xBot)},${f2(rB)}`,
      `L ${f2(x0 + s * chLen)},${f2(rB)}`,
      `L ${f2(x0)},${f2(rB + chDr)} Z`
    ].join(' ');
    return `<path d="${d}" fill="#e8ecf1" stroke="#1b1f26" stroke-width="1.4"/>`;
  }

  function buildCenterDrillSVG(side, cfg, L) {
    if (!cfg?.enabled) return '';
    const [d1, d2] = String(cfg.size || '3.15/6.7').split('/').map(Number);
    const r1 = (d1 || 3.15) / 2;
    const r2 = (d2 || 6.7) / 2;
    const s = side === 'left' ? 1 : -1;
    const x0 = side === 'left' ? 0 : L;
    const pilotLen = d1 * 1.35;
    const tipLen = r1 / Math.tan(59 * DEG2RAD);

    if (cfg.form === 'B') {
      const r3 = r2 * 1.32;
      const guardLen = (r3 - r2) / Math.tan(60 * DEG2RAD);
      const coneLen = (r2 - r1) / Math.tan(30 * DEG2RAD);
      const x1 = x0 + s * guardLen;
      const x2 = x1 + s * coneLen;
      const x3 = x2 + s * pilotLen;
      const xTip = x3 + s * tipLen;
      const d = [
        `M ${f2(x0)},${f2(-r3)} L ${f2(x1)},${f2(-r2)} L ${f2(x2)},${f2(-r1)} L ${f2(x3)},${f2(-r1)}`,
        `L ${f2(xTip)},0`,
        `L ${f2(x3)},${f2(r1)} L ${f2(x2)},${f2(r1)} L ${f2(x1)},${f2(r2)} L ${f2(x0)},${f2(r3)} Z`
      ].join(' ');
      return `<path d="${d}" fill="#fff7ed" stroke="#b34d00" stroke-width="1.15"/>`;
    }

    if (cfg.form === 'R') {
      const arcLen = (r2 - r1) * 1.65;
      const R = ((arcLen * arcLen) + Math.pow(r2 - r1, 2)) / (2 * Math.max(0.2, r2 - r1));
      const x1 = x0 + s * arcLen;
      const x2 = x1 + s * pilotLen;
      const xTip = x2 + s * tipLen;
      const sweepTop = s > 0 ? 0 : 1;
      const sweepBot = s > 0 ? 0 : 1;
      const d = [
        `M ${f2(x0)},${f2(-r2)}`,
        `A ${f2(R)},${f2(R)} 0 0 ${sweepTop} ${f2(x1)},${f2(-r1)}`,
        `L ${f2(x2)},${f2(-r1)} L ${f2(xTip)},0 L ${f2(x2)},${f2(r1)} L ${f2(x1)},${f2(r1)}`,
        `A ${f2(R)},${f2(R)} 0 0 ${sweepBot} ${f2(x0)},${f2(r2)} Z`
      ].join(' ');
      return `<path d="${d}" fill="#fff7ed" stroke="#b34d00" stroke-width="1.15"/>`;
    }

    const coneLen = (r2 - r1) / Math.tan(30 * DEG2RAD);
    const x1 = x0 + s * coneLen;
    const x2 = x1 + s * pilotLen;
    const xTip = x2 + s * tipLen;
    const d = [
      `M ${f2(x0)},${f2(-r2)} L ${f2(x1)},${f2(-r1)} L ${f2(x2)},${f2(-r1)}`,
      `L ${f2(xTip)},0`,
      `L ${f2(x2)},${f2(r1)} L ${f2(x1)},${f2(r1)} L ${f2(x0)},${f2(r2)} Z`
    ].join(' ');
    return `<path d="${d}" fill="#fff7ed" stroke="#b34d00" stroke-width="1.15"/>`;
  }

  function applyViewBox() {
    const svg = $('shaft-svg');
    const vb = viewBox || defaultViewBox;
    svg.setAttribute('viewBox', `${vb.x} ${vb.y} ${vb.w} ${vb.h}`);
  }

  function resetView() {
    viewBox = { ...defaultViewBox };
    applyViewBox();
  }

  function renderShaftSVG(res) {
    const svg = $('shaft-svg');
    const L = Math.max(20, res.totalLen);
    const maxOD = Math.max(20, ...state.segments.map((s) => Number(s.od) || 40));
    const dimFontSize = Math.max(6.5, maxOD * 0.14);
    const dimLineY = maxOD / 2 + Math.max(16, maxOD * 0.24);
    const dimTextY = dimLineY + dimFontSize * 1.3;

    const upperPath = buildExternalHalfPath(state.segments, -1);
    const lowerPath = buildExternalHalfPath(state.segments, +1);
    const boresSVG = state.bores.map((b) => buildBoreSVG(b, L)).join('');
    const cdLeft = buildCenterDrillSVG('left', state.centerDrills.left, L);
    const cdRight = buildCenterDrillSVG('right', state.centerDrills.right, L);

    // Subtle root-diameter reference lines & in-blank label (placed inside the clean unhatched lower half
    // so it never competes with the top callout bubbles!)
    let zIntAcc = 0;
    const integralOverlaySVG = state.segments.map((seg) => {
      const segL = Math.max(1, Number(seg.length) || 40);
      const x0 = zIntAcc;
      zIntAcc += segL;
      if (!seg.isIntegral) return '';
      const rRoot = Math.max(4, (Number(seg.rootDia) || Number(seg.od) || 40) / 2);
      const blankTxt = `${seg.integralCode || 'INT'} Blank`;
      // Auto-scale label to fit comfortably inside the blank's width and lower half-height
      const maxByW = (segL * 0.84) / Math.max(4, blankTxt.length * 0.62);
      const maxByH = rRoot * 0.42;
      const lblFont = Math.max(4.2, Math.min(dimFontSize * 0.85, maxByW, maxByH));
      const lblY = rRoot * 0.56 + lblFont * 0.32;
      return `
        <g pointer-events="none">
          <line x1="${f2(x0)}" y1="${f2(-rRoot)}" x2="${f2(x0 + segL)}" y2="${f2(-rRoot)}" stroke="#b34d00" stroke-width="0.9" stroke-dasharray="3,2" vector-effect="non-scaling-stroke"/>
          <line x1="${f2(x0)}" y1="${f2(rRoot)}" x2="${f2(x0 + segL)}" y2="${f2(rRoot)}" stroke="#b34d00" stroke-width="0.9" stroke-dasharray="3,2" vector-effect="non-scaling-stroke"/>
          ${segL >= 14 ? `<text x="${f2(x0 + segL / 2)}" y="${f2(lblY)}" text-anchor="middle" font-size="${f2(lblFont)}" font-weight="700" fill="#b34d00" opacity="0.88">${blankTxt}</text>` : ''}
        </g>
      `;
    }).join('');

    // Collision-free top callout bubble layout:
    // Computes exact bubble bounding boxes, assigns staggered vertical lanes if adjacent bubbles overlap in X,
    // and guarantees clearance above maxOD/2 (including integral blanks) + auto-expands viewBox!
    const rBub = Math.max(4.8, Math.min(11, maxOD * 0.11));
    const bubHalfH = rBub * 0.85;
    const lanePitch = bubHalfH * 2 + Math.max(4, rBub * 0.45);
    const baseBubCenterY = -(maxOD / 2 + Math.max(12, rBub * 1.35) + bubHalfH);

    const sortedMarkers = (state.mountedMarkers || [])
      .map((m, idx) => {
        const code = m.code || String(idx + 1);
        const halfW = Math.max(rBub * 1.15, (code.length * rBub * 0.58) + rBub * 0.45);
        return { m, idx, code, x: Number(m.z) || 0, halfW };
      })
      .sort((a, b) => a.x - b.x);

    const laneRightEdges = []; // tracks occupied rightmost X in each horizontal lane
    const placedMarkers = sortedMarkers.map((item) => {
      const gap = Math.max(3, rBub * 0.4);
      let lane = 0;
      while (lane < laneRightEdges.length && item.x - item.halfW < laneRightEdges[lane] + gap) {
        lane += 1;
      }
      laneRightEdges[lane] = item.x + item.halfW;
      const cy = baseBubCenterY - lane * lanePitch;
      return { ...item, lane, cy };
    });

    const topMostY = placedMarkers.length > 0
      ? Math.min(...placedMarkers.map((p) => p.cy - bubHalfH)) - Math.max(10, rBub)
      : -(maxOD / 2 + 24);
    const bottomMostY = dimTextY + dimFontSize * 0.9;
    const padX = Math.max(28, L * 0.12);

    defaultViewBox = { x: -padX, y: topMostY, w: L + padX * 2, h: bottomMostY - topMostY };
    if (!viewBox) viewBox = { ...defaultViewBox };
    applyViewBox();

    const markerSVG = placedMarkers.map((p) => `
      <g>
        <line x1="${f2(p.x)}" y1="${f2(p.cy + bubHalfH)}" x2="${f2(p.x)}" y2="${f2(maxOD / 2 + 6)}" stroke="#ff800d" stroke-width="0.9" stroke-dasharray="3,2" vector-effect="non-scaling-stroke"/>
        <rect x="${f2(p.x - p.halfW)}" y="${f2(p.cy - bubHalfH)}" width="${f2(p.halfW * 2)}" height="${f2(bubHalfH * 2)}" rx="${f2(bubHalfH)}" fill="#fff7ed" stroke="#b34d00" stroke-width="1" vector-effect="non-scaling-stroke"/>
        <text x="${f2(p.x)}" y="${f2(p.cy + rBub * 0.36)}" text-anchor="middle" font-size="${(rBub * 1.05).toFixed(2)}" font-weight="800" fill="#b34d00">${p.code}</text>
      </g>
    `).join('');

    const legendEl = $('shaft-legend');
    if (legendEl) {
      if (state.mountedMarkers && state.mountedMarkers.length > 0) {
        legendEl.classList.remove('hidden');
        legendEl.innerHTML = `
          <div class="shaft-legend-title">Mounted Elements</div>
          ${state.mountedMarkers.map((m, idx) => `
            <div class="shaft-legend-row">
              <span class="shaft-legend-num">${m.code || (idx + 1)}</span>
              <span><strong>${m.name}</strong> <span style="color:#4b5563;font-family:var(--mono-font);">@${m.z}mm</span></span>
            </div>
          `).join('')}
        `;
      } else {
        legendEl.classList.add('hidden');
      }
    }

    svg.innerHTML = `
      <defs>
        <pattern id="shaft-hatch" width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
          <line x1="0" y1="0" x2="0" y2="7" stroke="#94a3b8" stroke-width="1.1"/>
        </pattern>
      </defs>
      <path d="${upperPath}" fill="url(#shaft-hatch)" stroke="#1b1f26" stroke-width="1.4" vector-effect="non-scaling-stroke"/>
      <path d="${lowerPath}" fill="#f1f5f9" stroke="#1b1f26" stroke-width="1.4" vector-effect="non-scaling-stroke"/>
      ${boresSVG}
      ${cdLeft}
      ${cdRight}
      ${integralOverlaySVG}
      <line x1="${-14}" y1="0" x2="${L + 14}" y2="0" stroke="#475569" stroke-width="1" stroke-dasharray="10,3,2,3" vector-effect="non-scaling-stroke"/>
      ${markerSVG}
      <!-- Total Length Dimension (guaranteed font-scaled clearance below line) -->
      <line x1="0" y1="${maxOD / 2 + 4}" x2="0" y2="${dimLineY + 4}" stroke="#64748b" stroke-width="0.8" vector-effect="non-scaling-stroke"/>
      <line x1="${L}" y1="${maxOD / 2 + 4}" x2="${L}" y2="${dimLineY + 4}" stroke="#64748b" stroke-width="0.8" vector-effect="non-scaling-stroke"/>
      <line x1="0" y1="${dimLineY}" x2="${L}" y2="${dimLineY}" stroke="#334155" stroke-width="1.1" vector-effect="non-scaling-stroke"/>
      <text x="${L / 2}" y="${dimTextY}" text-anchor="middle" font-size="${dimFontSize.toFixed(2)}" font-weight="700" fill="#1b1f26">L = ${L.toFixed(1)} mm</text>
    `;
  }

  function wireZoomPan() {
    const svg = $('shaft-svg');

    svg.addEventListener('wheel', (e) => {
      e.preventDefault();
      if (!viewBox) viewBox = { ...defaultViewBox };
      const rect = svg.getBoundingClientRect();
      const nx = (e.clientX - rect.left) / Math.max(1, rect.width);
      const ny = (e.clientY - rect.top) / Math.max(1, rect.height);
      const pivotX = viewBox.x + nx * viewBox.w;
      const pivotY = viewBox.y + ny * viewBox.h;

      const factor = e.deltaY > 0 ? 1.15 : 0.87;
      const minW = defaultViewBox.w * 0.04;
      const maxW = defaultViewBox.w * 4.0;
      const newW = Math.max(minW, Math.min(maxW, viewBox.w * factor));
      const scale = newW / viewBox.w;
      const newH = viewBox.h * scale;

      viewBox.x = pivotX - (pivotX - viewBox.x) * scale;
      viewBox.y = pivotY - (pivotY - viewBox.y) * scale;
      viewBox.w = newW;
      viewBox.h = newH;
      applyViewBox();
    }, { passive: false });

    svg.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 && e.button !== 1) return;
      if (!viewBox) viewBox = { ...defaultViewBox };
      panState = { startX: e.clientX, startY: e.clientY, origVB: { ...viewBox } };
      svg.setPointerCapture(e.pointerId);
    });

    svg.addEventListener('pointermove', (e) => {
      if (!panState) return;
      const rect = svg.getBoundingClientRect();
      const dx = ((e.clientX - panState.startX) / Math.max(1, rect.width)) * panState.origVB.w;
      const dy = ((e.clientY - panState.startY) / Math.max(1, rect.height)) * panState.origVB.h;
      viewBox.x = panState.origVB.x - dx;
      viewBox.y = panState.origVB.y - dy;
      applyViewBox();
    });

    const endPan = () => { panState = null; };
    svg.addEventListener('pointerup', endPan);
    svg.addEventListener('pointercancel', endPan);

    // Double-click to reset zoom & pan
    svg.addEventListener('dblclick', () => resetView());
  }

  function calculateAll() {
    sanitizeAllEdges();
    state.name = $('project-name').value.trim() || 'Stepped Shaft';
    state.materialId = $('material-preset').value;
    state.centerDrills.left = { enabled: $('cd-left-en').checked, form: $('cd-left-form').value, size: $('cd-left-size').value };
    state.centerDrills.right = { enabled: $('cd-right-en').checked, form: $('cd-right-form').value, size: $('cd-right-size').value };

    const res = root.ShaftEngine.evaluateShaft(state);
    state.lastResult = res;

    $('total-len-badge').textContent = `L = ${res.totalLen.toFixed(1)} mm · ${res.massKg.toFixed(2)} kg`;
    $('load-source-tag').textContent = state.feaStations ? 'Live Gearbox FEA Loads' : 'Standalone Nominal Load';

    const syCls = res.minSy >= 2.0 ? 'ok' : res.minSy >= 1.3 ? 'warn' : 'bad';
    const sfCls = res.minSf >= 1.5 ? 'ok' : res.minSf >= 1.15 ? 'warn' : 'bad';

    $('kpi-strip').innerHTML = `
      <div class="kpi-item"><span class="kpi-lbl">Total Length</span><span class="kpi-val">${res.totalLen.toFixed(1)} mm</span></div>
      <div class="kpi-item"><span class="kpi-lbl">Shaft Mass</span><span class="kpi-val">${res.massKg.toFixed(2)} kg</span></div>
      <div class="kpi-item"><span class="kpi-lbl">Peak Fillet σ_vM</span><span class="kpi-val">${res.peakStressMPa.toFixed(1)} MPa</span></div>
      <div class="kpi-item"><span class="kpi-lbl">Min Static S_y</span><span class="kpi-val ${syCls}">${res.minSy.toFixed(2)}</span></div>
      <div class="kpi-item"><span class="kpi-lbl">Min Fatigue S_D</span><span class="kpi-val ${sfCls}">${res.minSf.toFixed(2)}</span></div>
    `;

    $('stress-body').innerHTML = res.steps.length
      ? res.steps.map((s) => `
          <tr>
            <td>${s.z.toFixed(1)}</td>
            <td><strong>${s.featureLabel}</strong></td>
            <td>${s.D.toFixed(1)} / ${s.d.toFixed(1)}</td>
            <td>${s.rFillet.toFixed(2)}</td>
            <td>${s.Ktb.toFixed(2)}</td>
            <td>${s.Ktt.toFixed(2)}</td>
            <td>${s.M_Nm.toFixed(1)}</td>
            <td>${s.T_Nm.toFixed(1)}</td>
            <td>${s.sigmaPeak.toFixed(1)}</td>
            <td><strong>${s.S_yield.toFixed(2)}</strong></td>
            <td><strong>${s.S_fatigue.toFixed(2)}</strong></td>
          </tr>
        `).join('')
      : '<tr><td colspan="11" style="color:#4b5563;">Constant-diameter shaft (no shoulder steps).</td></tr>';

    renderShaftSVG(res);
  }

  function loadFromGearbox(data) {
    if (data.label) {
      state.name = data.label;
      $('project-name').value = data.label;
    }

    const saved = data.payload?.shaftState || null;
    if (saved?.materialId) {
      state.materialId = saved.materialId;
      $('material-preset').value = saved.materialId;
    }
    if (saved?.integralEdgesById) {
      state.integralEdgesById = JSON.parse(JSON.stringify(saved.integralEdgesById));
    } else {
      state.integralEdgesById = {};
    }

    let baseSegs = null;
    if (data.geometry?.segments?.length) {
      const savedBase = Array.isArray(saved?.baseSegments) ? saved.baseSegments : (Array.isArray(saved?.segments) ? saved.segments : null);
      baseSegs = data.geometry.segments.map((s, idx, arr) => {
        const sb = savedBase && savedBase.length === arr.length ? savedBase[idx] : null;
        return {
          id: s.id,
          length: Number(s.length) || 50,
          od: Number(s.od) || 40,
          idBore: Number(s.idBore) || 0,
          leftEdge: sb?.leftEdge ?? (idx === 0 ? 'chamfer' : (s.leftEdge || 'fillet')),
          leftVal: sb?.leftVal ?? s.leftVal ?? 2.0,
          leftAngle: sb?.leftAngle ?? s.leftAngle ?? 45,
          leftUndercut: sb?.leftUndercut ?? s.leftUndercut ?? null,
          rightEdge: sb?.rightEdge ?? (idx === arr.length - 1 ? 'chamfer' : (s.rightEdge || 'fillet')),
          rightVal: sb?.rightVal ?? s.rightVal ?? 2.0,
          rightAngle: sb?.rightAngle ?? s.rightAngle ?? 45,
          rightUndercut: sb?.rightUndercut ?? s.rightUndercut ?? null
        };
      });
    } else if (Array.isArray(saved?.segments) && saved.segments.length) {
      baseSegs = JSON.parse(JSON.stringify(saved.segments));
    }

    state.integralFeatures = Array.isArray(data.geometry?.integralFeatures) ? data.geometry.integralFeatures : [];
    if (baseSegs) {
      state.segments = root.ShaftEngine.mergeIntegralFeatures(baseSegs, state.integralFeatures, state.integralEdgesById);
    }

    if (Array.isArray(saved?.bores)) {
      state.bores = JSON.parse(JSON.stringify(saved.bores));
    } else if (data.geometry?.segments?.length) {
      const maxId = Math.max(0, ...data.geometry.segments.map((s) => Number(s.idBore) || 0));
      state.bores = maxId > 0
        ? [{ fromEnd: 'left', type: 'through', id: maxId, depth: 0, entryChamfer: 1.5, entryAngle: 45, bottomFillet: 0, drillAngle: 180 }]
        : [];
    }
    if (saved?.centerDrills) {
      state.centerDrills = JSON.parse(JSON.stringify(saved.centerDrills));
    }

    if (data.loads?.feaStations) state.feaStations = data.loads.feaStations;
    if (data.loads?.mountedMarkers) state.mountedMarkers = data.loads.mountedMarkers;

    $('cd-left-en').checked = Boolean(state.centerDrills.left?.enabled);
    $('cd-left-form').value = state.centerDrills.left?.form || 'A';
    $('cd-left-size').value = state.centerDrills.left?.size || '3.15/6.7';
    $('cd-right-en').checked = Boolean(state.centerDrills.right?.enabled);
    $('cd-right-form').value = state.centerDrills.right?.form || 'A';
    $('cd-right-size').value = state.centerDrills.right?.size || '3.15/6.7';

    viewBox = null;
    renderExternalTable();
    renderBoreTable();
    calculateAll();
  }

  document.addEventListener('DOMContentLoaded', () => {
    $('btn-add-ext').addEventListener('click', () => {
      state.segments.push({ length: 60, od: 40, leftEdge: 'fillet', leftVal: 2.0, leftAngle: 45, rightEdge: 'chamfer', rightVal: 2.0, rightAngle: 45 });
      viewBox = null;
      renderExternalTable();
      calculateAll();
    });

    $('btn-add-bore').addEventListener('click', () => {
      state.bores.push({ fromEnd: 'left', type: 'blind', id: 16, depth: 60, entryChamfer: 1.5, entryAngle: 45, bottomFillet: 2.0, drillAngle: 180 });
      renderBoreTable();
      calculateAll();
    });

    // Edge modal bindings
    ['edge-modal-type', 'edge-modal-val', 'edge-modal-t1', 'edge-modal-a1', 'edge-modal-t2', 'edge-modal-a2'].forEach((id) => {
      $(id).addEventListener('input', syncEdgeModalFields);
      $(id).addEventListener('change', syncEdgeModalFields);
    });
    $('edge-modal-close').addEventListener('click', closeEdgeModal);
    $('edge-modal-cancel').addEventListener('click', closeEdgeModal);
    $('edge-modal-backdrop').addEventListener('click', (e) => {
      if (e.target === $('edge-modal-backdrop')) closeEdgeModal();
    });
    $('edge-modal-apply').addEventListener('click', () => {
      if (!modalTarget) return;
      const { idx, side } = modalTarget;
      const seg = state.segments[idx];
      seg[`${side}Edge`] = $('edge-modal-type').value;
      seg[`${side}Val`] = Math.max(0, Number($('edge-modal-val').value) || 0);
      seg[`${side}Angle`] = Math.max(5, Math.min(85, Number($('edge-modal-angle').value) || 45));
      if (seg[`${side}Edge`] === 'undercut') {
        seg[`${side}Undercut`] = {
          t1: Math.max(0.05, Number($('edge-modal-t1').value) || 0.4),
          a1: Math.max(1, Math.min(82, Number($('edge-modal-a1').value) || 17.5)),
          t2: Math.max(0, Number($('edge-modal-t2').value) || 0),
          a2: Math.max(1, Math.min(82, Number($('edge-modal-a2').value) || 17.5))
        };
      }
      closeEdgeModal();
      renderExternalTable();
      calculateAll();
    });

    ['project-name', 'material-preset', 'cd-left-en', 'cd-left-form', 'cd-left-size', 'cd-right-en', 'cd-right-form', 'cd-right-size'].forEach((id) => {
      $(id).addEventListener('change', calculateAll);
    });
    $('calc-all-btn').addEventListener('click', calculateAll);

    $('btn-export-dxf').addEventListener('click', () => {
      calculateAll();
      const { dxf } = root.ShaftDXF.generateShaftDXF(state, root.ShaftEngine);
      const safeName = (state.name || 'shaft').replace(/[^a-z0-9_-]+/gi, '_').toLowerCase();
      const blob = new Blob([dxf], { type: 'application/dxf' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${safeName}_revolve.dxf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    });

    wireZoomPan();
    renderExternalTable();
    renderBoreTable();
    calculateAll();
  });

  root.ShaftApp = {
    getState: () => state,
    loadFromGearbox,
    calculateAll
  };
})(window);
