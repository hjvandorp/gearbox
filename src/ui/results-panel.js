/**
 * results-panel.js — KPI Strip & Live Kinematics / Power-Flow Results Drawer.
 */

import { formatQty, getShaftTotalLength, getPitchDiameter, getShaftDiameterAt } from '../model/schema.js';

export function renderKPIStrip(containerEl, store) {
  const { kinematics, fea, systemLife, project } = store;
  const unitSys = project.meta?.unitSystem || 'metric';
  const sum = kinematics.summary;

  const ratioStr = sum.overallRatio !== null ? `${sum.overallRatio.toFixed(3)} : 1` : '—';
  const effStr = sum.overallEfficiency !== null ? `${(sum.overallEfficiency * 100).toFixed(2)} %` : '—';
  const maxStress = (fea?.shafts || []).reduce((m, s) => Math.max(m, s.maxStressMPa || 0), 0);
  const sysL10 = systemLife?.systemL10h;
  const l10Str = Number.isFinite(sysL10)
    ? (sysL10 > 1e6 ? '> 1,000,000 h' : `${Math.round(sysL10).toLocaleString()} h`)
    : '—';

  containerEl.innerHTML = `
    <div class="kpi-item">
      <span class="kpi-label">Overall Ratio:</span>
      <span class="kpi-val">${ratioStr}</span>
    </div>
    <div class="kpi-item">
      <span class="kpi-label">Input Power:</span>
      <span class="kpi-val">${formatQty(sum.totalInputPowerKW, 'power', unitSys)}</span>
    </div>
    <div class="kpi-item">
      <span class="kpi-label">Output Power:</span>
      <span class="kpi-val">${formatQty(sum.totalOutputPowerKW, 'power', unitSys)}</span>
    </div>
    <div class="kpi-item">
      <span class="kpi-label">Efficiency:</span>
      <span class="kpi-val">${effStr}</span>
    </div>
    <div class="kpi-item" title="Weibull bearing system life L10_sys">
      <span class="kpi-label">System L10h:</span>
      <span class="kpi-val">${l10Str}</span>
    </div>
    <div class="kpi-item" title="Peak von Mises shaft stress from 3D Timoshenko FEA">
      <span class="kpi-label">Max Shaft σ_vM:</span>
      <span class="kpi-val">${maxStress > 0 ? formatQty(maxStress, 'stress', unitSys) : '—'}</span>
    </div>
  `;
}

export function renderResultsPanel(containerEl, badgeEl, activeTab, store, { onOpenDetailed } = {}) {
  const { kinematics, validation, project } = store;
  const unitSys = project.meta?.unitSystem || 'metric';

  const allWarnings = [...(validation.warnings || []), ...(kinematics.warnings || [])];
  if (allWarnings.length > 0) {
    badgeEl.textContent = `${allWarnings.length} Warning${allWarnings.length > 1 ? 's' : ''}`;
    badgeEl.className = 'validation-badge warn';
  } else {
    badgeEl.textContent = 'Solved OK';
    badgeEl.className = 'validation-badge ok';
  }

  const warnHTML = allWarnings.map((w) => `<div class="warning-banner">⚠ ${w}</div>`).join('');

  if (activeTab === 'shafts') {
    const rows = kinematics.shafts.map((s) => `
      <tr>
        <td><strong>${s.name}</strong></td>
        <td>${s.role}</td>
        <td>${s.solved ? formatQty(s.speedRPM, 'speed', unitSys) : '—'}</td>
        <td>${s.solved ? formatQty(s.torqueNm, 'torque', unitSys) : '—'}</td>
        <td>${s.solved ? formatQty(s.powerKW, 'power', unitSys) : '—'}</td>
        <td>${s.notes.join(', ') || (s.solved ? 'Solved' : 'Disconnected')}</td>
      </tr>
    `).join('');

    containerEl.innerHTML = `${warnHTML}
      <table class="data-table">
        <thead>
          <tr><th>Shaft</th><th>Role</th><th>Speed</th><th>Torque</th><th>Power</th><th>Status</th></tr>
        </thead>
        <tbody>${rows}</tbody>
      </table>
    `;
    return;
  }

  if (activeTab === 'fea') {
    const fea = store.fea;
    const sysLife = store.systemLife;
    const shaftRows = (fea?.shafts || []).map((s) => `
      <tr>
        <td><strong>${s.name}</strong></td>
        <td>${formatQty(s.maxDeflectionUm, 'microLength', unitSys)}</td>
        <td>${s.maxSlopeMrad.toFixed(2)} mrad</td>
        <td>${formatQty(s.maxMomentNm, 'torque', unitSys)}</td>
        <td>${formatQty(s.maxStressMPa, 'stress', unitSys)}</td>
        <td>${s.converged ? `OK (${s.iterations} it.)` : 'Max it.'}</td>
      </tr>
    `).join('');

    const brgRows = (fea?.bearings || []).map((b) => {
      const life = sysLife?.bearingLivesById?.get(b.elementId);
      const l10Str = life && Number.isFinite(life.L10h)
        ? (life.L10h > 1e6 ? '>1,000,000 h' : `${Math.round(life.L10h).toLocaleString()} h`)
        : '∞';
      return `
        <tr>
          <td><strong>${b.name}</strong></td>
          <td>${b.shaftName}</td>
          <td>${formatQty(b.Rr, 'force', unitSys)}</td>
          <td>${formatQty(b.Ra, 'force', unitSys)}</td>
          <td>${formatQty(b.dispUm, 'microLength', unitSys)}</td>
          <td>${b.tiltMrad.toFixed(2)} mrad (${b.tiltArcmin.toFixed(1)}')</td>
          <td>${l10Str} ${life?.isEstimated ? '<span style="color:#64748b;">(est)</span>' : ''}</td>
        </tr>
      `;
    }).join('');

    containerEl.innerHTML = `${warnHTML}
      <table class="data-table" style="margin-bottom:8px;">
        <thead>
          <tr><th>Shaft (3D Timoshenko FEA)</th><th>Max Defl δ</th><th>Max Slope ψ</th><th>Max Moment M</th><th>Max σ_vM</th><th>Coupling</th></tr>
        </thead>
        <tbody>${shaftRows}</tbody>
      </table>
      <table class="data-table">
        <thead>
          <tr><th>Bearing Reaction</th><th>Shaft</th><th>Radial R_r</th><th>Axial R_a</th><th>Disp.</th><th>Tilt ψ</th><th>ISO 281 L10h</th></tr>
        </thead>
        <tbody>${brgRows || '<tr><td colspan="7">No bearings mounted.</td></tr>'}</tbody>
      </table>
    `;
    return;
  }

  if (activeTab === 'meshes') {
    if (!kinematics.meshes.length) {
      containerEl.innerHTML = `${warnHTML}<div class="empty-state">No fixed-axis or bevel gear meshes in this project.</div>`;
      return;
    }

    const rows = kinematics.meshes.map((m) => {
      const mis = store.fea?.meshMisalignmentById?.get(m.meshId);
      const fmaStr = mis ? formatQty(mis.fmaUm, 'microLength', unitSys) : '—';
      return `
        <tr>
          <td><strong>${m.name}</strong></td>
          <td>${m.meshType}</td>
          <td>${m.z1} / ${m.z2}</td>
          <td>${m.ratio.toFixed(3)}</td>
          <td>${formatQty(m.Ft, 'force', unitSys)}</td>
          <td>${formatQty(m.Fr, 'force', unitSys)}</td>
          <td>${formatQty(m.Fa, 'force', unitSys)}</td>
          <td>${formatQty(m.vt, 'velocity', unitSys)}</td>
          <td>${fmaStr}</td>
        </tr>
      `;
    }).join('');

    containerEl.innerHTML = `${warnHTML}
      <table class="data-table">
        <thead>
          <tr><th>Mesh</th><th>Type</th><th>z₁ / z₂</th><th>Ratio u</th><th>F_t</th><th>F_r</th><th>F_a</th><th>v_t</th><th>Mesh f_ma</th></tr>
        </thead>
        <tbody>${rows}</tbody>
      </table>
    `;
    return;
  }

  if (activeTab === 'planetary') {
    if (!kinematics.planetary.length) {
      containerEl.innerHTML = `${warnHTML}<div class="empty-state">No planetary stages in this project. Click "+ Planetary Stage" or load the Planetary preset.</div>`;
      return;
    }

    const rows = kinematics.planetary.map((p) => `
      <tr>
        <td><strong>${p.name}</strong></td>
        <td>${p.zs} / ${p.zp} / ${p.zr} (×${p.numPlanets})</td>
        <td>${p.fixedMember === 'none' ? 'Free (2-DOF)' : p.fixedMember}</td>
        <td>${formatQty(p.nSun, 'speed', unitSys)}</td>
        <td>${formatQty(p.nCarrier, 'speed', unitSys)}</td>
        <td>${formatQty(p.nRing, 'speed', unitSys)}</td>
        <td>${formatQty(p.nPlanetRelCarrier, 'speed', unitSys)}</td>
        <td>${formatQty(p.Ft, 'force', unitSys)}</td>
        <td>${formatQty(p.Fpin, 'force', unitSys)}</td>
      </tr>
    `).join('');

    containerEl.innerHTML = `${warnHTML}
      <table class="data-table">
        <thead>
          <tr><th>Stage</th><th>z_s / z_p / z_r</th><th>Fixed</th><th>n_sun</th><th>n_carrier</th><th>n_ring</th><th>n_planet/c</th><th>F_t (×K_γ)</th><th>Pin Force</th></tr>
        </thead>
        <tbody>${rows}</tbody>
      </table>
    `;
    return;
  }

  if (activeTab === 'outputs') {
    const outs = kinematics.outputs || [];
    if (!outs.length) {
      containerEl.innerHTML = `${warnHTML}<div class="empty-state">No Power Output elements placed yet. Drag or click "Load Output" to add one.</div>`;
      return;
    }

    const rows = outs.map((o) => `
      <tr>
        <td><strong>${o.name}</strong></td>
        <td>${o.shaftName}</td>
        <td>${o.loadMode === 'fixed_torque' ? 'Fixed Torque' : `${o.powerSplitPct.toFixed(1)}%`}</td>
        <td>${formatQty(o.speedRPM, 'speed', unitSys)}</td>
        <td>${formatQty(o.powerKW, 'power', unitSys)}</td>
        <td>${formatQty(o.torqueNm, 'torque', unitSys)}</td>
      </tr>
    `).join('');

    containerEl.innerHTML = `${warnHTML}
      <table class="data-table">
        <thead>
          <tr><th>Load Output</th><th>Shaft</th><th>Power Split</th><th>Speed</th><th>Consumed Power</th><th>Output Torque</th></tr>
        </thead>
        <tbody>${rows}</tbody>
      </table>
    `;
    return;
  }

  if (activeTab === 'ratings') {
    const items = [];

    for (const m of project.meshes || []) {
      const r = m.ratings;
      items.push({
        kind: 'mesh',
        item: m,
        name: m.name,
        category: m.meshType === 'bevel' ? 'Bevel Gear (ISO 10300)' : 'Cylindrical Gear (ISO 6336)',
        status: r ? 'Synced ✓' : 'Not Rated',
        metric1: r && Number.isFinite(r.SH) ? `S_H = ${r.SH.toFixed(2)}` : '—',
        metric2: r && Number.isFinite(r.SF) ? `S_F = ${r.SF.toFixed(2)}` : '—',
        metric3: '—'
      });
    }

    for (const p of project.planetaryStages || []) {
      const r = p.ratings;
      items.push({
        kind: 'planetary',
        item: p,
        name: p.name,
        category: 'Planetary Stage (ISO 6336)',
        status: r ? 'Synced ✓' : 'Not Rated',
        metric1: r && Number.isFinite(r.SH) ? `S_H = ${r.SH.toFixed(2)}` : '—',
        metric2: r && Number.isFinite(r.SF) ? `S_F = ${r.SF.toFixed(2)}` : '—',
        metric3: `×${p.numPlanets} planets`
      });
    }

    for (const s of project.shafts || []) {
      const r = s.ratings;
      items.push({
        kind: 'shaft',
        item: s,
        name: s.name,
        category: 'Shaft (Peterson / DIN 743)',
        status: r ? 'Synced ✓' : 'Not Rated',
        metric1: r && Number.isFinite(r.Sy) ? `S_y = ${r.Sy.toFixed(2)}` : '—',
        metric2: r && Number.isFinite(r.SD) ? `S_D = ${r.SD.toFixed(2)}` : '—',
        metric3: r && Number.isFinite(r.massKg) ? `${r.massKg.toFixed(2)} kg` : '—'
      });
    }

    for (const b of (project.elements || []).filter((e) => e.type === 'bearing')) {
      const r = b.ratings;
      items.push({
        kind: 'element',
        item: b,
        name: b.name,
        category: `Bearing (${b.bearingType.replace(/_/g, ' ')})`,
        status: r ? 'Synced ✓' : 'Not Rated',
        metric1: r && Number.isFinite(r.L10mh) ? `L10mh = ${Math.round(r.L10mh).toLocaleString()} h` : (r && Number.isFinite(r.L10h) ? `L10h = ${Math.round(r.L10h).toLocaleString()} h` : '—'),
        metric2: r && Number.isFinite(r.S0) ? `S_0 = ${r.S0.toFixed(2)}` : '—',
        metric3: r && Number.isFinite(r.C_N) ? `C = ${formatQty(r.C_N, 'forceShort', unitSys)}` : '—'
      });
    }

    const rows = items.map((it, idx) => `
      <tr>
        <td><strong>${it.name}</strong></td>
        <td>${it.category}</td>
        <td><span class="validation-badge ${it.status.includes('Synced') ? 'ok' : 'warn'}">${it.status}</span></td>
        <td>${it.metric1}</td>
        <td>${it.metric2}</td>
        <td>${it.metric3}</td>
        <td><button class="btn btn-xs btn-primary" data-open-rating-idx="${idx}">Open ↗</button></td>
      </tr>
    `).join('');

    containerEl.innerHTML = `${warnHTML}
      <table class="data-table">
        <thead>
          <tr><th>Component</th><th>Standard / Type</th><th>Status</th><th>Primary Rating</th><th>Secondary</th><th>Intrinsic</th><th>Action</th></tr>
        </thead>
        <tbody>${rows}</tbody>
      </table>
    `;

    containerEl.querySelectorAll('[data-open-rating-idx]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const entry = items[Number(btn.dataset.openRatingIdx)];
        if (entry && onOpenDetailed) onOpenDetailed({ kind: entry.kind, item: entry.item });
      });
    });
    return;
  }

  if (activeTab === 'bom') {
    const STEEL_RHO = 7850e-9; // kg / mm^3
    const shaftsById = new Map((project.shafts || []).map((s) => [s.id, s]));
    const planetQtyByElId = new Map();
    const planetQtyByShaftId = new Map();
    for (const st of project.planetaryStages || []) {
      const np = Math.max(1, Number(st.numPlanets) || 3);
      if (st.planetElementId) planetQtyByElId.set(st.planetElementId, np);
      if (st.planetPinShaftId) planetQtyByShaftId.set(st.planetPinShaftId, np);
    }

    const bomItems = [];

    // 1. Shafts
    (project.shafts || []).forEach((s, idx) => {
      const totalL = getShaftTotalLength(s);
      const maxOD = Math.max(...(s.segments || []).map((seg) => Number(seg.od) || 40), 40);
      const qty = planetQtyByShaftId.get(s.id) || 1;
      let vol = 0;
      for (const seg of s.segments || []) {
        const od = Number(seg.od) || 40;
        const idB = Number(seg.idBore) || 0;
        vol += (Math.PI / 4) * Math.max(0, od * od - idB * idB) * (Number(seg.length) || 0);
      }
      const unitMass = Number.isFinite(s.ratings?.massKg) ? s.ratings.massKg : vol * STEEL_RHO;
      bomItems.push({
        code: `S${idx + 1}`,
        kind: 'shaft',
        id: s.id,
        item: s,
        name: s.name,
        category: 'Shaft',
        qty,
        dims: `Max Ø${maxOD} × L ${totalL} mm`,
        spec: s.material?.name || '4140 Steel',
        massKg: unitMass * qty
      });
    });

    // 2. Mounted Elements
    const counts = { B: 0, G: 0, C: 0, I: 0, O: 0, F: 0 };
    for (const el of project.elements || []) {
      const pfx = el.type === 'bearing' ? 'B'
        : (el.type === 'cylindrical_gear' || el.type === 'bevel_gear') ? 'G'
        : el.type === 'coupling' ? 'C'
        : el.type === 'power_input' ? 'I'
        : el.type === 'power_output' ? 'O' : 'F';
      counts[pfx] += 1;
      const code = `${pfx}${counts[pfx]}`;
      const qty = planetQtyByElId.get(el.id) || 1;
      const sh = shaftsById.get(el.shaftId);
      const shOD = sh ? getShaftDiameterAt(sh, el.z) : 40;

      let category = el.type;
      let dims = '—';
      let spec = '—';
      let unitMass = 0;

      if (el.type === 'cylindrical_gear' || el.type === 'bevel_gear') {
        const dp = getPitchDiameter(el);
        const b = Number(el.faceWidth) || 36;
        const bore = Number(el.bore) > 0 ? Number(el.bore) : shOD;
        category = el.type === 'bevel_gear' ? 'Bevel Gear' : (el.gearRole === 'ring' ? 'Internal Ring Gear' : 'Cylindrical Gear');
        dims = `z=${el.teeth}, m=${el.module}, b=${b} mm, d=${dp.toFixed(1)} mm`;
        spec = `${el.toothType || 'helical'} · ${el.hubConnection === 'free' ? 'Free/Idler' : 'Fixed'}`;
        const vol = el.gearRole === 'ring'
          ? (Math.PI / 4) * ((dp + 6 * el.module) ** 2 - dp * dp) * b
          : (Math.PI / 4) * Math.max(0, dp * dp - bore * bore) * b;
        unitMass = vol * STEEL_RHO;
      } else if (el.type === 'bearing') {
        const d = Number(el.bore) || 40;
        const D = Number(el.od) || 90;
        const B = Number(el.width) || 24;
        category = 'Rolling Bearing';
        dims = `d=${d} / D=${D} / B=${B} mm`;
        spec = `${(el.bearingType || 'deep_groove').replace(/_/g, ' ')} (${el.arrangement || 'locating'})`;
        unitMass = (Math.PI / 4) * Math.max(0, D * D - d * d) * B * STEEL_RHO * 0.65;
      } else if (el.type === 'coupling') {
        const w = Number(el.width) || 40;
        category = el.couplingType === 'clutch' ? 'Clutch / Synchronizer' : 'Coupling';
        dims = `W=${w} mm${Number(el.axialTravel) > 0 ? ` (+${el.axialTravel} travel)` : ''}`;
        spec = el.shaftConnection || 'keyway';
        unitMass = (Math.PI / 4) * ((shOD + 24) ** 2 - shOD * shOD) * w * STEEL_RHO;
      } else if (el.type === 'power_input') {
        category = el.controlMode === 'speed_variator' ? 'Variator (MG/Hydrostat)' : 'Power Input';
        dims = `W=${Number(el.width) || 20} mm`;
        spec = el.controlMode === 'speed_variator' ? `${el.speedRPM} rpm (signed)` : `${el.powerKW} kW @ ${el.speedRPM} rpm`;
      } else if (el.type === 'power_output') {
        category = 'Power Output';
        dims = `W=${Number(el.width) || 20} mm`;
        spec = el.loadMode === 'fixed_torque' ? `${el.loadTorqueNm} N·m` : `${el.powerSplitPct ?? 100}% split`;
      } else if (el.type === 'ground_mount') {
        category = 'Housing Ground';
        spec = el.mountType || 'fixed_housing';
      }

      bomItems.push({ code, kind: 'element', id: el.id, item: el, name: el.name, category, qty, dims, spec, massKg: unitMass * qty });
    }

    const totalMassKg = bomItems.reduce((sum, it) => sum + (it.massKg || 0), 0);
    const totalParts = bomItems.reduce((sum, it) => sum + it.qty, 0);

    const rows = bomItems.map((it, idx) => {
      const isSel = store.isSelected(it.kind, it.id);
      return `
        <tr data-bom-idx="${idx}" class="bom-row ${isSel ? 'is-selected' : ''}" style="cursor:pointer;${isSel ? 'background:rgba(255,128,13,0.18);' : ''}" title="Click to select in 2D & 3D · Double-click for detailed design">
          <td><strong>${it.code}</strong></td>
          <td><strong>${it.name}</strong></td>
          <td>${it.category}</td>
          <td>${it.qty}</td>
          <td>${it.dims}</td>
          <td>${it.spec}</td>
          <td>${it.massKg > 0.005 ? `${it.massKg.toFixed(2)} kg` : '—'}</td>
        </tr>
      `;
    }).join('');

    containerEl.innerHTML = `${warnHTML}
      <div style="display:flex;align-items:center;justify-content:space-between;padding:4px 8px;background:#e8ecf1;border-bottom:1px solid var(--card-border);font-size:11.5px;">
        <span>Total Line Items: <strong>${bomItems.length}</strong> (${totalParts} parts) · Est. Rotating/Component Mass: <strong>${totalMassKg.toFixed(2)} kg</strong></span>
        <button id="btn-export-bom-csv" type="button" class="btn btn-xs btn-primary">Export BOM (.csv)</button>
      </div>
      <table class="data-table">
        <thead>
          <tr><th>Code</th><th>Component</th><th>Category</th><th>Qty</th><th>Key Dimensions</th><th>Material / Spec</th><th>Est. Mass</th></tr>
        </thead>
        <tbody>${rows}</tbody>
      </table>
    `;

    containerEl.querySelectorAll('[data-bom-idx]').forEach((row) => {
      row.addEventListener('click', (e) => {
        const entry = bomItems[Number(row.dataset.bomIdx)];
        if (!entry) return;
        const sel = { kind: entry.kind, id: entry.id };
        if (e.ctrlKey || e.metaKey) store.toggleSelection(sel);
        else store.setSelection(sel);
      });
      row.addEventListener('dblclick', () => {
        const entry = bomItems[Number(row.dataset.bomIdx)];
        if (entry && onOpenDetailed) onOpenDetailed({ kind: entry.kind, item: entry.item });
      });
    });

    containerEl.querySelector('#btn-export-bom-csv')?.addEventListener('click', () => {
      const esc = (v) => {
        const s = String(v ?? '');
        return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
      };
      const csvRows = [
        ['Code', 'Component', 'Category', 'Qty', 'Key Dimensions', 'Material / Spec', 'Est. Mass (kg)'],
        ...bomItems.map((it) => [it.code, it.name, it.category, it.qty, it.dims, it.spec, it.massKg > 0.005 ? it.massKg.toFixed(3) : ''])
      ];
      const csv = csvRows.map((r) => r.map(esc).join(',')).join('\r\n') + '\r\n';
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      const slug = (project.meta?.name || 'gearbox').replace(/[^a-z0-9_-]+/gi, '_').toLowerCase();
      a.href = url;
      a.download = `${slug}_bom.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    });
  }
}
