/**
 * system-report.js — Unified Gearbox Engineering Report Generator (HTML / Print / PDF).
 */

import { formatQty } from '../model/schema.js';
import { openReportWindow } from '../platform/platform.js';

function esc(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

export function generateGearboxReportHTML(store, svgSnapshot = '') {
  const { project, kinematics, fea, systemLife, validation } = store;
  const u = project.meta?.unitSystem || 'metric';
  const sum = kinematics.summary;
  const allWarnings = [...(validation.warnings || []), ...(kinematics.warnings || [])];

  const ratioStr = sum.overallRatio !== null ? `${sum.overallRatio.toFixed(3)} : 1` : '—';
  const effStr = sum.overallEfficiency !== null ? `${(sum.overallEfficiency * 100).toFixed(2)} %` : '—';
  const sysL10 = systemLife?.systemL10h;
  const l10Str = Number.isFinite(sysL10)
    ? (sysL10 > 1e6 ? '> 1,000,000 h' : `${Math.round(sysL10).toLocaleString()} h`)
    : '—';
  const maxStress = (fea?.shafts || []).reduce((m, s) => Math.max(m, s.maxStressMPa || 0), 0);

  const shaftRows = kinematics.shafts.map((s) => {
    const sf = fea?.shaftsById?.get(s.shaftId);
    const shObj = project.shafts.find((x) => x.id === s.shaftId);
    const r = shObj?.ratings;
    return `<tr>
      <td><strong>${esc(s.name)}</strong></td>
      <td>${esc(s.role)}</td>
      <td>${s.solved ? formatQty(s.speedRPM, 'speed', u) : '—'}</td>
      <td>${s.solved ? formatQty(s.torqueNm, 'torque', u) : '—'}</td>
      <td>${s.solved ? formatQty(s.powerKW, 'power', u) : '—'}</td>
      <td>${sf ? formatQty(sf.maxDeflectionUm, 'microLength', u) : '—'}</td>
      <td>${sf ? formatQty(sf.maxStressMPa, 'stress', u) : '—'}</td>
      <td>${r?.Sy ? r.Sy.toFixed(2) : '—'}</td>
      <td>${r?.SD ? r.SD.toFixed(2) : '—'}</td>
    </tr>`;
  }).join('');

  const meshRows = kinematics.meshes.map((m) => {
    const mObj = project.meshes.find((x) => x.id === m.meshId);
    const r = mObj?.ratings;
    const mis = fea?.meshMisalignmentById?.get(m.meshId);
    return `<tr>
      <td><strong>${esc(m.name)}</strong></td>
      <td>${esc(m.meshType)}</td>
      <td>${m.z1} / ${m.z2}</td>
      <td>${m.ratio.toFixed(3)}</td>
      <td>${formatQty(m.Ft, 'force', u)}</td>
      <td>${formatQty(m.Fr, 'force', u)}</td>
      <td>${formatQty(m.Fa, 'force', u)}</td>
      <td>${formatQty(m.vt, 'velocity', u)}</td>
      <td>${mis ? formatQty(mis.fmaUm, 'microLength', u) : '—'}</td>
      <td>${r?.SH ? r.SH.toFixed(2) : '—'}</td>
      <td>${r?.SF ? r.SF.toFixed(2) : '—'}</td>
    </tr>`;
  }).join('');

  const planRows = kinematics.planetary.map((p) => {
    const pObj = project.planetaryStages.find((x) => x.id === p.stageId);
    const r = pObj?.ratings;
    return `<tr>
      <td><strong>${esc(p.name)}</strong></td>
      <td>${p.zs} / ${p.zp} / ${p.zr} (×${p.numPlanets})</td>
      <td>${esc(p.fixedMember)}</td>
      <td>${p.ratio.toFixed(3)}</td>
      <td>${formatQty(p.nSun, 'speed', u)}</td>
      <td>${formatQty(p.nCarrier, 'speed', u)}</td>
      <td>${formatQty(p.nPlanetRelCarrier, 'speed', u)}</td>
      <td>${formatQty(p.Ft, 'force', u)}</td>
      <td>${formatQty(p.Fpin, 'force', u)}</td>
      <td>${r?.SH ? r.SH.toFixed(2) : '—'}</td>
      <td>${r?.SF ? r.SF.toFixed(2) : '—'}</td>
    </tr>`;
  }).join('');

  const brgRows = (fea?.bearings || []).map((b) => {
    const life = systemLife?.bearingLivesById?.get(b.elementId);
    const el = project.elements.find((x) => x.id === b.elementId);
    const r = el?.ratings;
    const l10 = life && Number.isFinite(life.L10h)
      ? (life.L10h > 1e6 ? '>1,000,000 h' : `${Math.round(life.L10h).toLocaleString()} h`)
      : '∞';
    return `<tr>
      <td><strong>${esc(b.name)}</strong></td>
      <td>${esc(b.shaftName)}</td>
      <td>${formatQty(b.Rr, 'force', u)}</td>
      <td>${formatQty(b.Ra, 'force', u)}</td>
      <td>${formatQty(b.dispUm, 'microLength', u)}</td>
      <td>${b.tiltMrad.toFixed(2)} mrad (${b.tiltArcmin.toFixed(1)}')</td>
      <td>${l10}${life?.isEstimated ? ' (est)' : ''}</td>
      <td>${r?.S0 ? r.S0.toFixed(2) : '—'}</td>
    </tr>`;
  }).join('');

  const outRows = (kinematics.outputs || []).map((o) => `<tr>
    <td><strong>${esc(o.name)}</strong></td>
    <td>${esc(o.shaftName)}</td>
    <td>${o.powerSplitPct.toFixed(1)}%</td>
    <td>${formatQty(o.speedRPM, 'speed', u)}</td>
    <td>${formatQty(o.powerKW, 'power', u)}</td>
    <td>${formatQty(o.torqueNm, 'torque', u)}</td>
  </tr>`).join('');

  const useSpec = Boolean(project.useLoadSpectrum && project.loadSpectrum?.length > 0);
  const kaVal = Math.max(1.0, Number(project.applicationFactor ?? 1.0) || 1.0);
  const dutyHtml = useSpec
    ? `<h2>6. Duty Cycle — Load Spectrum (ISO 6336-6 · K_A = 1.00)</h2>
       <table>
         <thead><tr><th>Bin</th><th>Frequency (0–1.0)</th><th>Torque Factor</th><th>Speed Factor</th></tr></thead>
         <tbody>${project.loadSpectrum.map((b, i) => `<tr>
           <td>${i + 1}</td>
           <td>${Number(b.frequency).toFixed(4)}</td>
           <td>${Number(b.torqueFactor).toFixed(3)}</td>
           <td>${Number(b.speedFactor).toFixed(3)}</td>
         </tr>`).join('')}</tbody>
       </table>`
    : `<h2>6. Duty Cycle — Application Factor (ISO 6336-1:2019 Table 4)</h2>
       <p style="margin:4px 0 10px;">Constant nominal load with <strong>K<sub>A</sub> = ${kaVal.toFixed(2)}</strong> (Load Spectrum disabled).</p>`;

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<title>Gearbox Engineering Report — ${esc(project.meta?.name || 'Untitled')}</title>
<style>
  body { font-family: 'Segoe UI', Roboto, sans-serif; color: #1b1f26; background: #f8fafc; margin: 0; padding: 24px; font-size: 12.5px; }
  .sheet { max-width: 1080px; margin: 0 auto; background: #fff; border: 1px solid #cbd5e1; border-radius: 6px; padding: 24px 28px; box-shadow: 0 4px 16px rgba(0,0,0,0.06); }
  .header { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 3px solid #ff800d; padding-bottom: 12px; margin-bottom: 18px; }
  h1 { margin: 0; font-size: 20px; }
  .sub { color: #475569; font-size: 12px; margin-top: 3px; }
  .proj-desc { margin: 0 0 14px; padding: 9px 12px; background: #f8fafc; border-left: 3px solid #ff800d; border-radius: 0 4px 4px 0; color: #334155; font-size: 12px; line-height: 1.5; white-space: pre-line; }
  .print-btn { background: #ff800d; color: #141517; border: none; border-radius: 4px; padding: 7px 14px; font-weight: 700; cursor: pointer; }
  .kpi-grid { display: grid; grid-template-columns: repeat(6, 1fr); gap: 10px; margin-bottom: 18px; }
  .kpi { background: #f1f5f9; border: 1px solid #cbd5e1; border-radius: 5px; padding: 8px 10px; }
  .kpi-l { font-size: 10px; text-transform: uppercase; font-weight: 700; color: #64748b; }
  .kpi-v { font-family: monospace; font-size: 14px; font-weight: 700; color: #b34d00; margin-top: 2px; }
  h2 { font-size: 13.5px; text-transform: uppercase; letter-spacing: 0.04em; color: #334155; border-bottom: 1px solid #cbd5e1; padding-bottom: 4px; margin: 18px 0 8px; }
  table { width: 100%; border-collapse: collapse; font-size: 11.5px; margin-bottom: 10px; }
  th { background: #e2e8f0; text-align: left; padding: 5px 7px; border: 1px solid #cbd5e1; font-weight: 700; }
  td { padding: 5px 7px; border: 1px solid #e2e8f0; font-family: monospace; }
  td:first-child, td:nth-child(2) { font-family: inherit; }
  .svg-box { border: 1px solid #cbd5e1; border-radius: 5px; background: #e2e6eb; padding: 8px; max-height: 360px; overflow: hidden; }
  .svg-box svg { width: 100%; height: 320px; display: block; }
  .warn { background: #fef3c7; border: 1px solid #f59e0b; color: #92400e; padding: 6px 10px; border-radius: 4px; margin-bottom: 6px; }
  @media print { .no-print { display: none; } body { background: #fff; padding: 0; } .sheet { border: none; box-shadow: none; padding: 0; } }
</style>
</head>
<body>
  <div class="sheet">
    <div class="header">
      <div>
        <h1>${esc(project.meta?.name || 'Gearbox System Report')}</h1>
        <div class="sub">Gearbox Design Studio · Unit System: ${u === 'imperial' ? 'US Customary' : 'SI Metric'} · Generated ${new Date().toLocaleString()}</div>
      </div>
      <button class="print-btn no-print" onclick="window.print()">Print / Save PDF</button>
    </div>

    ${project.meta?.description?.trim() ? `<div class="proj-desc">${esc(project.meta.description.trim())}</div>` : ''}

    ${allWarnings.map((w) => `<div class="warn">⚠ ${esc(w)}</div>`).join('')}

    <div class="kpi-grid">
      <div class="kpi"><div class="kpi-l">Overall Ratio</div><div class="kpi-v">${ratioStr}</div></div>
      <div class="kpi"><div class="kpi-l">Input Power</div><div class="kpi-v">${formatQty(sum.totalInputPowerKW, 'power', u)}</div></div>
      <div class="kpi"><div class="kpi-l">Output Power</div><div class="kpi-v">${formatQty(sum.totalOutputPowerKW, 'power', u)}</div></div>
      <div class="kpi"><div class="kpi-l">Efficiency</div><div class="kpi-v">${effStr}</div></div>
      <div class="kpi"><div class="kpi-l">Weibull L10_sys</div><div class="kpi-v">${l10Str}</div></div>
      <div class="kpi"><div class="kpi-l">Max Shaft σ_vM</div><div class="kpi-v">${maxStress > 0 ? formatQty(maxStress, 'stress', u) : '—'}</div></div>
    </div>

    ${svgSnapshot ? `<h2>1. ISO 3952 Kinematic Schematic</h2><div class="svg-box">${svgSnapshot}</div>` : ''}

    <h2>2. Shafts — Kinematics, 3D Timoshenko FEA &amp; DIN 743 Safety Factors</h2>
    <table>
      <thead><tr><th>Shaft</th><th>Role</th><th>Speed</th><th>Torque</th><th>Power</th><th>Max Defl</th><th>Max σ_vM</th><th>S_y</th><th>S_D</th></tr></thead>
      <tbody>${shaftRows}</tbody>
    </table>

    ${meshRows ? `
      <h2>3. Gear Meshes — Forces, Misalignment &amp; ISO 6336 / 10300 Ratings</h2>
      <table>
        <thead><tr><th>Mesh</th><th>Type</th><th>z₁/z₂</th><th>Ratio</th><th>F_t</th><th>F_r</th><th>F_a</th><th>v_t</th><th>f_ma</th><th>S_H</th><th>S_F</th></tr></thead>
        <tbody>${meshRows}</tbody>
      </table>
    ` : ''}

    ${planRows ? `
      <h2>Planetary Stages — Willis Kinematics &amp; ISO 6336 Ratings</h2>
      <table>
        <thead><tr><th>Stage</th><th>z_s/z_p/z_r</th><th>Fixed</th><th>Ratio</th><th>n_sun</th><th>n_car</th><th>n_p/c</th><th>F_t (×K_γ)</th><th>Pin F</th><th>S_H</th><th>S_F</th></tr></thead>
        <tbody>${planRows}</tbody>
      </table>
    ` : ''}

    <h2>4. Rolling Bearings — Coupled FEA Reactions, Tilt &amp; ISO 281 Life</h2>
    <table>
      <thead><tr><th>Bearing</th><th>Shaft</th><th>Radial R_r</th><th>Axial R_a</th><th>Disp.</th><th>Tilt ψ</th><th>ISO 281 L10h</th><th>S_0</th></tr></thead>
      <tbody>${brgRows || '<tr><td colspan="8">No bearings mounted.</td></tr>'}</tbody>
    </table>

    ${outRows ? `
      <h2>5. Power Outputs &amp; Load Splits</h2>
      <table>
        <thead><tr><th>Output Load</th><th>Shaft</th><th>Split %</th><th>Speed</th><th>Consumed Power</th><th>Output Torque</th></tr></thead>
        <tbody>${outRows}</tbody>
      </table>
    ` : ''}

    ${dutyHtml}
  </div>
</body>
</html>`;
}

export function openGearboxReport(store, svgEl) {
  const svgHTML = svgEl ? svgEl.outerHTML : '';
  const html = generateGearboxReportHTML(store, svgHTML);
  const title = `Gearbox Report — ${store.project?.meta?.name || 'Untitled'}`;
  openReportWindow(html, title);
}
