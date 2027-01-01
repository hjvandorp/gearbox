/**
 * main.js — Interactive Dual-Interface Keyway & Spline Designer Controller + 2D Cross-Section SVG.
 * Supports Interface 1 (Shaft-Side) and optional Interface 2 (Outer / Gear-Hub / Mating-Side),
 * each with independent Keyway (DIN 6885) or Involute Spline (DIN 5480 / ISO 4156) geometry.
 */
(function (root) {
  'use strict';

  const $ = (id) => document.getElementById(id);

  function makeDefaultInterface(mode = 'keyway', shaftDia = 40, length = 40) {
    const din = root.JointEngine.lookupDIN6885(shaftDia);
    const spM = 2.0;
    const spZ = Math.max(8, Math.round(shaftDia / spM));
    return {
      mode,
      materials: { shaftMat: '4140', hubMat: '4140', keyMat: 'key_c45k' },
      keyway: {
        shaftDia,
        hubOD: Math.round(shaftDia * 1.75),
        b: din.b,
        h: din.h,
        t1: din.t1,
        t2: din.t2,
        length,
        form: 'A',
        numKeys: 1
      },
      spline: {
        module: spM,
        teeth: spZ,
        pressureAngle: 30,
        length,
        hubOD: Math.round(spZ * spM * 1.55),
        Klambda: 1.25
      }
    };
  }

  const state = {
    torqueNm: 350,
    KA: 1.0,
    hasSecondInterface: false,
    hasThirdInterface: false,
    activeIdx: 0, // 0 = Interface 1, 1 = Interface 2, 2 = Interface 3
    interfaces: [
      makeDefaultInterface('keyway', 40, 45),
      makeDefaultInterface('spline', 64, 32),
      makeDefaultInterface('spline', 64, 32)
    ],
    lastResults: [null, null, null]
  };

  // Interactive SVG viewBox pan/zoom
  let vb = { x: -100, y: -100, w: 200, h: 200 };
  let baseVb = { x: -100, y: -100, w: 200, h: 200 };

  function curIface() {
    return state.interfaces[state.activeIdx] || state.interfaces[0];
  }

  function syncInputsFromState() {
    const iface = curIface();
    $('in-torque').value = String(state.torqueNm);
    $('in-ka').value = String(state.KA);
    $('chk-enable-iface2').checked = Boolean(state.hasSecondInterface);
    $('chk-enable-iface3').checked = Boolean(state.hasThirdInterface);
    $('btn-iface-1').classList.toggle('hidden', !state.hasSecondInterface);
    $('btn-iface-2').classList.toggle('hidden', !state.hasThirdInterface);
    $('btn-iface-0').classList.toggle('active', state.activeIdx === 0);
    $('btn-iface-1').classList.toggle('active', state.activeIdx === 1);
    $('btn-iface-2').classList.toggle('active', state.activeIdx === 2);

    $('mat-shaft').value = iface.materials.shaftMat;
    $('mat-hub').value = iface.materials.hubMat;
    $('mat-key').value = iface.materials.keyMat;

    $('kw-d').value = String(iface.keyway.shaftDia);
    $('kw-hub-od').value = String(iface.keyway.hubOD);
    $('kw-b').value = String(iface.keyway.b);
    $('kw-h').value = String(iface.keyway.h);
    $('kw-t1').value = String(iface.keyway.t1);
    $('kw-t2').value = String(iface.keyway.t2);
    $('kw-len').value = String(iface.keyway.length);
    $('kw-form').value = iface.keyway.form;
    $('kw-nkeys').value = String(iface.keyway.numKeys);

    $('sp-m').value = String(iface.spline.module);
    $('sp-z').value = String(iface.spline.teeth);
    $('sp-alpha').value = String(iface.spline.pressureAngle);
    $('sp-len').value = String(iface.spline.length);
    $('sp-hub-od').value = String(iface.spline.hubOD);
    $('sp-klambda').value = String(iface.spline.Klambda);

    $('btn-mode-keyway').classList.toggle('active', iface.mode === 'keyway');
    $('btn-mode-spline').classList.toggle('active', iface.mode === 'spline');
    $('card-keyway').classList.toggle('hidden', iface.mode !== 'keyway');
    $('card-spline').classList.toggle('hidden', iface.mode !== 'spline');
  }

  function readStateFromInputs() {
    const iface = curIface();
    state.torqueNm = Math.max(0, parseFloat($('in-torque').value) || 0);
    state.KA = Math.max(1.0, parseFloat($('in-ka').value) || 1.0);

    iface.materials.shaftMat = $('mat-shaft').value;
    iface.materials.hubMat = $('mat-hub').value;
    iface.materials.keyMat = $('mat-key').value;

    iface.keyway.shaftDia = Math.max(6, parseFloat($('kw-d').value) || 40);
    iface.keyway.hubOD = Math.max(iface.keyway.shaftDia + 6, parseFloat($('kw-hub-od').value) || 72);
    iface.keyway.b = Math.max(1, parseFloat($('kw-b').value) || 12);
    iface.keyway.h = Math.max(1, parseFloat($('kw-h').value) || 8);
    iface.keyway.t1 = Math.max(0.5, parseFloat($('kw-t1').value) || 5.0);
    iface.keyway.t2 = Math.max(0.5, parseFloat($('kw-t2').value) || 3.3);
    iface.keyway.length = Math.max(6, parseFloat($('kw-len').value) || 45);
    iface.keyway.form = $('kw-form').value;
    iface.keyway.numKeys = parseInt($('kw-nkeys').value, 10) || 1;

    iface.spline.module = parseFloat($('sp-m').value) || 2.0;
    iface.spline.teeth = Math.max(6, parseInt($('sp-z').value, 10) || 18);
    iface.spline.pressureAngle = parseFloat($('sp-alpha').value) || 30;
    iface.spline.length = Math.max(4, parseFloat($('sp-len').value) || 32);
    iface.spline.hubOD = Math.max(16, parseFloat($('sp-hub-od').value) || 62);
    iface.spline.Klambda = Math.max(1.0, parseFloat($('sp-klambda').value) || 1.25);
  }

  function sfClass(sf) {
    if (!Number.isFinite(sf) || sf >= 1.5) return 'ok';
    if (sf >= 1.1) return 'warn';
    return 'fail';
  }

  function fmtSF(sf) {
    return !Number.isFinite(sf) || sf > 999 ? '> 999' : sf.toFixed(2);
  }

  function solveInterface(iface) {
    return iface.mode === 'spline'
      ? root.JointEngine.analyzeSpline({ ...iface.spline, ...iface.materials, torqueNm: state.torqueNm, KA: state.KA })
      : root.JointEngine.analyzeKeyway({ ...iface.keyway, ...iface.materials, torqueNm: state.torqueNm, KA: state.KA });
  }

  function buildStressRowsHTML(res, materials) {
    const matShaft = root.JointEngine.MATERIALS[materials.shaftMat];
    const matHub = root.JointEngine.MATERIALS[materials.hubMat];
    const matKey = root.JointEngine.MATERIALS[materials.keyMat];
    const rows = res.mode === 'keyway'
      ? [
          { name: 'Key Shear Stress (τ_key)', val: `${res.tauKey.toFixed(1)} MPa`, lim: `${(0.577 * matKey.Sy).toFixed(0)} MPa`, sf: res.sfShear },
          { name: 'Shaft Groove Bearing (p_shaft)', val: `${res.pShaft.toFixed(1)} MPa`, lim: `${Math.min(matShaft.pAllow, matKey.pAllow)} MPa`, sf: res.sfShaftBear },
          { name: 'Hub Groove Bearing (p_hub)', val: `${res.pHub.toFixed(1)} MPa`, lim: `${Math.min(matHub.pAllow, matKey.pAllow)} MPa`, sf: res.sfHubBear },
          { name: 'Net Shaft Torsion (τ_shaft)', val: `${res.tauShaft.toFixed(1)} MPa`, lim: `${(0.577 * matShaft.Sy).toFixed(0)} MPa`, sf: res.sfShaft }
        ]
      : [
          { name: 'Spline Flank Bearing (σ_c)', val: `${res.sigmaFlank.toFixed(1)} MPa`, lim: `${Math.min(matShaft.pAllow, matHub.pAllow)} MPa`, sf: res.sfBearing },
          { name: 'Spline Tooth Shear (τ_tooth)', val: `${res.tauTooth.toFixed(1)} MPa`, lim: `${(0.577 * Math.min(matShaft.Sy, matHub.Sy)).toFixed(0)} MPa`, sf: res.sfShear },
          { name: 'Shaft Minor-Dia Torsion (τ_f)', val: `${res.tauShaft.toFixed(1)} MPa`, lim: `${(0.577 * matShaft.Sy).toFixed(0)} MPa`, sf: res.sfShaft }
        ];

    return rows.map((r) => {
      const cls = sfClass(r.sf);
      const label = cls === 'ok' ? 'PASS' : cls === 'warn' ? 'MARGINAL' : 'FAIL';
      return `<tr>
        <td>${r.name}</td>
        <td>${r.val}</td>
        <td>${r.lim}</td>
        <td><strong>${fmtSF(r.sf)}</strong></td>
        <td><span class="pill ${cls}">${label}</span></td>
      </tr>`;
    }).join('');
  }

  function renderCrossSectionSVG(res, ifaceLabel, resetView = false) {
    const svg = $('joint-svg');
    if (!svg || !res) return;

    const Rmax = (res.hubOD || 80) / 2;
    const pad = Rmax * 0.42;
    baseVb = { x: -(Rmax + pad), y: -(Rmax + pad), w: 2 * (Rmax + pad), h: 2 * (Rmax + pad) };
    if (resetView) vb = { ...baseVb };
    svg.setAttribute('viewBox', `${vb.x} ${vb.y} ${vb.w} ${vb.h}`);

    const strokeW = Math.max(0.25, Rmax * 0.014);
    const fs = Math.max(2.6, Rmax * 0.082);
    let content = `
      <line x1="${-(Rmax + pad * 0.7)}" y1="0" x2="${Rmax + pad * 0.7}" y2="0" stroke="#64748b" stroke-width="${strokeW * 0.6}" stroke-dasharray="${strokeW * 6},${strokeW * 3},${strokeW * 1.5},${strokeW * 3}" />
      <line x1="0" y1="${-(Rmax + pad * 0.7)}" x2="0" y2="${Rmax + pad * 0.7}" stroke="#64748b" stroke-width="${strokeW * 0.6}" stroke-dasharray="${strokeW * 6},${strokeW * 3},${strokeW * 1.5},${strokeW * 3}" />
    `;

    if (res.mode === 'keyway') {
      const rShaft = res.d / 2;
      const rHub = res.hubOD / 2;
      const hb = res.b / 2;
      content += `<circle cx="0" cy="0" r="${rHub}" fill="#cbd5e1" stroke="#1b1f26" stroke-width="${strokeW}" />`;
      content += `<circle cx="0" cy="0" r="${rShaft}" fill="#94a3b8" stroke="#1b1f26" stroke-width="${strokeW}" />`;
      const drawKeyAt = (signY) => {
        const yShaftBot = signY * (rShaft - res.t1);
        const yHubTop = signY * (rShaft + res.t2);
        return `<rect x="${-hb}" y="${Math.min(yShaftBot, yHubTop)}" width="${res.b}" height="${Math.abs(yHubTop - yShaftBot)}" fill="#ff800d" stroke="#141517" stroke-width="${strokeW}" rx="${strokeW * 0.4}" />`;
      };
      content += drawKeyAt(-1);
      if (res.numKeys === 2) content += drawKeyAt(1);
      content += `
        <text x="${-Rmax - pad * 0.85}" y="${-Rmax - pad * 0.55}" font-size="${fs}" font-weight="700" fill="#1b1f26">${ifaceLabel} · d=${res.d.toFixed(1)} · D_h=${res.hubOD.toFixed(1)} mm</text>
        <text x="${-Rmax - pad * 0.85}" y="${-Rmax - pad * 0.55 + fs * 1.35}" font-size="${fs * 0.92}" font-weight="600" fill="#b34d00">Key ${res.b}×${res.h} (t₁=${res.t1}, t₂=${res.t2}, L_eff=${res.Leff.toFixed(1)} mm)</text>
      `;
    } else {
      const rHub = res.hubOD / 2;
      const rMaj = res.dMajor / 2;
      const rMin = res.dMinor / 2;
      const rPitch = res.dPitch / 2;
      const z = res.z;
      const step = (2 * Math.PI) / z;
      content += `<circle cx="0" cy="0" r="${rHub}" fill="#cbd5e1" stroke="#1b1f26" stroke-width="${strokeW}" />`;
      const pts = [];
      for (let i = 0; i < z; i += 1) {
        const a0 = i * step;
        const a1 = a0 + step * 0.22;
        const a2 = a0 + step * 0.34;
        const a3 = a0 + step * 0.66;
        const a4 = a0 + step * 0.78;
        pts.push(
          `${(rMin * Math.cos(a0)).toFixed(3)},${(rMin * Math.sin(a0)).toFixed(3)}`,
          `${(rMin * Math.cos(a1)).toFixed(3)},${(rMin * Math.sin(a1)).toFixed(3)}`,
          `${(rMaj * Math.cos(a2)).toFixed(3)},${(rMaj * Math.sin(a2)).toFixed(3)}`,
          `${(rMaj * Math.cos(a3)).toFixed(3)},${(rMaj * Math.sin(a3)).toFixed(3)}`,
          `${(rMin * Math.cos(a4)).toFixed(3)},${(rMin * Math.sin(a4)).toFixed(3)}`
        );
      }
      content += `<polygon points="${pts.join(' ')}" fill="#94a3b8" stroke="#1b1f26" stroke-width="${strokeW * 0.85}" />`;
      content += `<circle cx="0" cy="0" r="${rPitch}" fill="none" stroke="#ff800d" stroke-width="${strokeW * 0.8}" stroke-dasharray="${strokeW * 4},${strokeW * 2.5}" />`;
      content += `
        <text x="${-Rmax - pad * 0.85}" y="${-Rmax - pad * 0.55}" font-size="${fs}" font-weight="700" fill="#1b1f26">${ifaceLabel} · DIN 5480 m=${res.m} z=${res.z} α=${res.alphaDeg}°</text>
        <text x="${-Rmax - pad * 0.85}" y="${-Rmax - pad * 0.55 + fs * 1.35}" font-size="${fs * 0.92}" font-weight="600" fill="#b34d00">d=${res.dPitch.toFixed(1)} · d_a=${res.dMajor.toFixed(1)} · d_f=${res.dMinor.toFixed(1)} · L=${res.L} mm</text>
      `;
    }

    svg.innerHTML = content;
  }

  function calculateAll(resetView = false) {
    readStateFromInputs();
    const r0 = solveInterface(state.interfaces[0]);
    const r1 = state.hasSecondInterface ? solveInterface(state.interfaces[1]) : null;
    const r2 = state.hasThirdInterface ? solveInterface(state.interfaces[2]) : null;
    state.lastResults = [r0, r1, r2];

    const iface = curIface();
    const res = state.lastResults[state.activeIdx] || r0;
    const ifaceNum = state.activeIdx + 1;
    const ifaceLabel = `Interface ${ifaceNum}`;

    $('section-badge').textContent = res.mode === 'spline'
      ? `IF${ifaceNum} · DIN 5480 ${res.dPitch.toFixed(1)}×${res.m}×${res.z}`
      : `IF${ifaceNum} · DIN 6885-${iface.keyway.form} ${res.b}×${res.h}×${res.L}`;

    // Multi-Interface Governing Summary Bar
    const dualBar = $('dual-summary-bar');
    const activeEntries = [
      { idx: 0, label: 'Interface 1', res: r0 },
      ...(r1 ? [{ idx: 1, label: 'Interface 2', res: r1 }] : []),
      ...(r2 ? [{ idx: 2, label: 'Interface 3', res: r2 }] : [])
    ];
    if (activeEntries.length > 1) {
      let gov = activeEntries[0];
      for (const e of activeEntries) {
        if (e.res.minSF < gov.res.minSF) gov = e;
      }
      dualBar.classList.remove('hidden');
      dualBar.innerHTML = activeEntries.map((e) =>
        `<div><div class="ds-lbl">${e.label} (${state.interfaces[e.idx].mode})</div><div class="ds-val ${sfClass(e.res.minSF)}">Min SF: ${fmtSF(e.res.minSF)}</div></div>`
      ).join('') + `<div><div class="ds-lbl">Governing (${gov.label})</div><div class="ds-val ${sfClass(gov.res.minSF)}">Min SF: ${fmtSF(gov.res.minSF)}</div></div>`;
    } else {
      dualBar.classList.add('hidden');
    }

    $('kpi-strip').innerHTML = `
      <div class="kpi"><div class="kpi-l">Design Torque (T·K_A)</div><div class="kpi-v">${res.Tdesign.toFixed(1)} N·m</div></div>
      <div class="kpi"><div class="kpi-l">IF${ifaceNum} Min Safety Factor</div><div class="kpi-v ${sfClass(res.minSF)}">${fmtSF(res.minSF)}</div></div>
      <div class="kpi"><div class="kpi-l">Bearing / Flank SF</div><div class="kpi-v ${sfClass(res.sfBearing)}">${fmtSF(res.sfBearing)}</div></div>
      <div class="kpi"><div class="kpi-l">Shear Safety Factor</div><div class="kpi-v ${sfClass(res.sfShear)}">${fmtSF(res.sfShear)}</div></div>
    `;

    $('stress-body').innerHTML = buildStressRowsHTML(res, iface.materials);

    const showTag = activeEntries.length > 1;
    const allWarns = [
      ...r0.warnings.map((w) => (showTag ? `[Interface 1] ${w}` : w)),
      ...(r1 ? r1.warnings.map((w) => `[Interface 2] ${w}`) : []),
      ...(r2 ? r2.warnings.map((w) => `[Interface 3] ${w}`) : [])
    ];
    const wBox = $('warnings-box');
    if (allWarns.length > 0) {
      wBox.classList.remove('hidden');
      wBox.innerHTML = allWarns.map((w) => `<div>⚠ ${w}</div>`).join('');
    } else {
      wBox.classList.add('hidden');
      wBox.innerHTML = '';
    }

    renderCrossSectionSVG(res, ifaceLabel, resetView);
  }

  function bindSvgPanZoom() {
    const host = $('svg-host');
    const svg = $('joint-svg');
    if (!host || !svg) return;

    let dragging = false;
    let lastX = 0, lastY = 0;

    host.addEventListener('wheel', (e) => {
      e.preventDefault();
      const factor = e.deltaY < 0 ? 0.88 : 1.14;
      const rect = svg.getBoundingClientRect();
      const fx = (e.clientX - rect.left) / Math.max(1, rect.width);
      const fy = (e.clientY - rect.top) / Math.max(1, rect.height);
      const nw = Math.max(baseVb.w * 0.15, Math.min(baseVb.w * 4, vb.w * factor));
      const nh = nw * (vb.h / vb.w);
      vb.x += (vb.w - nw) * fx;
      vb.y += (vb.h - nh) * fy;
      vb.w = nw;
      vb.h = nh;
      svg.setAttribute('viewBox', `${vb.x} ${vb.y} ${vb.w} ${vb.h}`);
    }, { passive: false });

    host.addEventListener('pointerdown', (e) => {
      dragging = true;
      lastX = e.clientX;
      lastY = e.clientY;
      host.setPointerCapture(e.pointerId);
    });
    host.addEventListener('pointermove', (e) => {
      if (!dragging) return;
      const rect = svg.getBoundingClientRect();
      vb.x -= ((e.clientX - lastX) / Math.max(1, rect.width)) * vb.w;
      vb.y -= ((e.clientY - lastY) / Math.max(1, rect.height)) * vb.h;
      lastX = e.clientX;
      lastY = e.clientY;
      svg.setAttribute('viewBox', `${vb.x} ${vb.y} ${vb.w} ${vb.h}`);
    });
    host.addEventListener('pointerup', () => { dragging = false; });
    host.addEventListener('pointercancel', () => { dragging = false; });
    host.addEventListener('dblclick', () => {
      vb = { ...baseVb };
      svg.setAttribute('viewBox', `${vb.x} ${vb.y} ${vb.w} ${vb.h}`);
    });
  }

  function openReport() {
    calculateAll(false);
    const r0 = state.lastResults[0];
    const r1 = state.hasSecondInterface ? state.lastResults[1] : null;
    const svgHTML = $('joint-svg')?.outerHTML || '';
    const html = `<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8"><title>Keyway & Spline Report</title>
      <style>body{font-family:'Segoe UI',Roboto,sans-serif;margin:24px;color:#1b1f26;font-size:12.5px;}h1{margin:0 0 4px;}h2{font-size:13.5px;border-bottom:1.5px solid #ff800d;padding-bottom:3px;margin:16px 0 8px;}table{width:100%;border-collapse:collapse;margin:10px 0;}th,td{border:1px solid #cbd5e1;padding:6px 8px;text-align:left;}th{background:#e2e8f0;}.svg-box{width:340px;height:340px;border:1px solid #cbd5e1;margin:10px 0;background:#edf0f3;}@media print{.no-print{display:none;}}</style>
    </head><body>
      <div style="display:flex;justify-content:space-between;align-items:center;border-bottom:3px solid #ff800d;padding-bottom:10px;">
        <div><h1>${$('project-name').value || 'Shaft-Hub Connection'}</h1><div>Design Torque = ${r0.Tdesign.toFixed(1)} N·m (K_A = ${state.KA.toFixed(2)})${r1 ? ` · Governing Overall Min SF = ${fmtSF(Math.min(r0.minSF, r1.minSF))}` : ''}</div></div>
        <button class="no-print" onclick="window.print()" style="background:#ff800d;border:none;padding:7px 14px;font-weight:700;border-radius:4px;cursor:pointer;">Print / Save PDF</button>
      </div>
      <h2>Interface 1 (${r0.mode === 'spline' ? `DIN 5480 m=${r0.m} z=${r0.z}` : `DIN 6885 ${r0.b}×${r0.h}×${r0.L}`}) · Min SF = ${fmtSF(r0.minSF)}</h2>
      <table><thead><tr><th>Check</th><th>Stress</th><th>Limit</th><th>Safety Factor</th><th>Status</th></tr></thead><tbody>${buildStressRowsHTML(r0, state.interfaces[0].materials)}</tbody></table>
      ${r1 ? `
        <h2>Interface 2 (${r1.mode === 'spline' ? `DIN 5480 m=${r1.m} z=${r1.z}` : `DIN 6885 ${r1.b}×${r1.h}×${r1.L}`}) · Min SF = ${fmtSF(r1.minSF)}</h2>
        <table><thead><tr><th>Check</th><th>Stress</th><th>Limit</th><th>Safety Factor</th><th>Status</th></tr></thead><tbody>${buildStressRowsHTML(r1, state.interfaces[1].materials)}</tbody></table>
      ` : ''}
      <div class="svg-box">${svgHTML}</div>
    </body></html>`;

    if (typeof window.__gbxOpenReportHTML === 'function' && window.__gbxOpenReportHTML(html, 'Keyway & Spline Report')) {
      return;
    }
    const w = window.open('', '_blank');
    if (w) { w.document.open(); w.document.write(html); w.document.close(); }
  }

  function loadFromGearbox(msg) {
    if (msg.label && $('project-name')) $('project-name').value = msg.label;
    const saved = msg.payload?.jointState;
    if (saved?.interfaces?.length >= 2) {
      state.hasSecondInterface = Boolean(saved.hasSecondInterface);
      state.hasThirdInterface = Boolean(saved.hasThirdInterface);
      state.interfaces = saved.interfaces.map((x) => JSON.parse(JSON.stringify(x)));
      while (state.interfaces.length < 3) {
        state.interfaces.push(makeDefaultInterface('spline', 64, 32));
      }
    } else if (saved?.mode) {
      state.interfaces[0].mode = saved.mode;
      if (saved.keyway) Object.assign(state.interfaces[0].keyway, saved.keyway);
      if (saved.spline) Object.assign(state.interfaces[0].spline, saved.spline);
      if (saved.materials) Object.assign(state.interfaces[0].materials, saved.materials);
    }

    if (msg.geometry) {
      if (msg.geometry.shaftConnection) state.interfaces[0].mode = msg.geometry.shaftConnection;
      if (typeof msg.geometry.hasSecondInterface === 'boolean') state.hasSecondInterface = msg.geometry.hasSecondInterface;
      if (msg.geometry.secondConnection) state.interfaces[1].mode = msg.geometry.secondConnection;
      if (typeof msg.geometry.hasThirdInterface === 'boolean') state.hasThirdInterface = msg.geometry.hasThirdInterface;
      if (msg.geometry.thirdConnection) state.interfaces[2].mode = msg.geometry.thirdConnection;

      if (Number.isFinite(msg.geometry.shaftDia) && msg.geometry.shaftDia >= 6) {
        const d = msg.geometry.shaftDia;
        state.interfaces[0].keyway.shaftDia = d;
        if (!saved) {
          const din = root.JointEngine.lookupDIN6885(d);
          Object.assign(state.interfaces[0].keyway, din);
          state.interfaces[0].keyway.hubOD = Math.round(d * 1.75);
          state.interfaces[0].spline.teeth = Math.max(8, Math.round(d / state.interfaces[0].spline.module));
          state.interfaces[0].spline.hubOD = Math.round(d * 1.6);

          const d2 = Math.round(d * 1.5);
          const len2 = Number(msg.geometry.engagedWidth2) || Number(msg.geometry.width) || 18;
          const len3 = Number(msg.geometry.engagedWidth3) || len2;
          state.interfaces[1] = makeDefaultInterface(msg.geometry.secondConnection || 'spline', d2, len2);
          state.interfaces[2] = makeDefaultInterface(msg.geometry.thirdConnection || 'spline', d2, len3);
        }
      }
      if (Number.isFinite(msg.geometry.engagedWidth1) && msg.geometry.engagedWidth1 > 0) {
        state.interfaces[0].keyway.length = msg.geometry.engagedWidth1;
        state.interfaces[0].spline.length = msg.geometry.engagedWidth1;
      }
      if (Number.isFinite(msg.geometry.engagedWidth2) && msg.geometry.engagedWidth2 > 0) {
        state.interfaces[1].keyway.length = msg.geometry.engagedWidth2;
        state.interfaces[1].spline.length = msg.geometry.engagedWidth2;
      }
      if (Number.isFinite(msg.geometry.engagedWidth3) && msg.geometry.engagedWidth3 > 0) {
        state.interfaces[2].keyway.length = msg.geometry.engagedWidth3;
        state.interfaces[2].spline.length = msg.geometry.engagedWidth3;
      }
    }
    if (state.activeIdx === 1 && !state.hasSecondInterface) state.activeIdx = 0;
    if (state.activeIdx === 2 && !state.hasThirdInterface) state.activeIdx = 0;

    if (msg.loads && Number.isFinite(msg.loads.torqueNm)) {
      state.torqueNm = Math.round(Math.abs(msg.loads.torqueNm) * 10) / 10;
    }
    if (msg.operating && Number.isFinite(msg.operating.applicationFactor)) {
      state.KA = msg.operating.useLoadSpectrum ? 1.0 : Math.max(1.0, msg.operating.applicationFactor);
    }
    syncInputsFromState();
    calculateAll(true);
  }

  document.addEventListener('DOMContentLoaded', () => {
    syncInputsFromState();
    bindSvgPanZoom();

    $('chk-enable-iface2').addEventListener('change', (e) => {
      state.hasSecondInterface = e.target.checked;
      if (!state.hasSecondInterface && state.activeIdx === 1) state.activeIdx = 0;
      syncInputsFromState();
      calculateAll(true);
    });
    $('chk-enable-iface3').addEventListener('change', (e) => {
      state.hasThirdInterface = e.target.checked;
      if (!state.hasThirdInterface && state.activeIdx === 2) state.activeIdx = 0;
      syncInputsFromState();
      calculateAll(true);
    });

    $('btn-iface-0').addEventListener('click', () => {
      readStateFromInputs();
      state.activeIdx = 0;
      syncInputsFromState();
      calculateAll(true);
    });
    $('btn-iface-1').addEventListener('click', () => {
      readStateFromInputs();
      state.activeIdx = 1;
      syncInputsFromState();
      calculateAll(true);
    });
    $('btn-iface-2').addEventListener('click', () => {
      readStateFromInputs();
      state.activeIdx = 2;
      syncInputsFromState();
      calculateAll(true);
    });

    $('btn-mode-keyway').addEventListener('click', () => {
      curIface().mode = 'keyway';
      syncInputsFromState();
      calculateAll(true);
    });
    $('btn-mode-spline').addEventListener('click', () => {
      curIface().mode = 'spline';
      syncInputsFromState();
      calculateAll(true);
    });

    $('btn-din-lookup').addEventListener('click', () => {
      const iface = curIface();
      const d = Math.max(6, parseFloat($('kw-d').value) || 40);
      const din = root.JointEngine.lookupDIN6885(d);
      iface.keyway.shaftDia = d;
      Object.assign(iface.keyway, din);
      syncInputsFromState();
      calculateAll(true);
    });

    $('btn-spline-autosize').addEventListener('click', () => {
      const iface = curIface();
      const d = Math.max(10, iface.keyway.shaftDia || 40);
      const m = parseFloat($('sp-m').value) || 2.0;
      iface.spline.module = m;
      iface.spline.teeth = Math.max(8, Math.round(d / m));
      iface.spline.hubOD = Math.round(iface.spline.teeth * m * 1.55);
      syncInputsFromState();
      calculateAll(true);
    });

    $('calc-all-btn').addEventListener('click', () => calculateAll(false));
    $('btn-report').addEventListener('click', openReport);

    document.querySelectorAll('input, select').forEach((el) => {
      if (el.id === 'project-name' || el.id === 'chk-enable-iface2' || el.id === 'chk-enable-iface3') return;
      el.addEventListener('change', () => calculateAll(false));
    });

    calculateAll(true);
  });

  root.JointApp = {
    getState: () => state,
    calculateAll,
    loadFromGearbox
  };
})(typeof window !== 'undefined' ? window : globalThis);
