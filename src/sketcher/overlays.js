/**
 * overlays.js — 2D SVG Engineering Diagram Overlays for Shaft FEA (Deflection, Moment, Shear, Stress).
 */

import { formatQty } from '../model/schema.js';

const OVERLAY_META = {
  deflection: { field: 'deflUm',  qty: 'microLength', color: '#0284c7', fill: 'rgba(2, 132, 199, 0.22)', label: 'δ' },
  moment:     { field: 'M_Nm',    qty: 'torque',      color: '#ea580c', fill: 'rgba(234, 88, 12, 0.22)',  label: 'M' },
  shear:      { field: 'V',       qty: 'force',       color: '#7c3aed', fill: 'rgba(124, 58, 237, 0.20)', label: 'V' },
  stress:     { field: 'sigmaVM', qty: 'stress',      color: '#dc2626', fill: 'rgba(220, 38, 38, 0.22)',  label: 'σ_vM' }
};

/**
 * Render filled FEA diagram curves directly along each shaft in world SVG coordinates.
 */
export function renderFEAOverlaySVG(project, feaResults, mode = 'none') {
  if (!mode || mode === 'none' || !feaResults?.shaftsById) return '';
  const spec = OVERLAY_META[mode];
  if (!spec) return '';
  const unitSys = project.meta?.unitSystem || 'metric';

  const MAX_PLOT_H = 44; // world units perpendicular to shaft axis
  const parts = [];

  for (const shaft of project.shafts || []) {
    const sFea = feaResults.shaftsById.get(shaft.id);
    if (!sFea || !sFea.stations?.length) continue;

    let maxVal = 0;
    let maxIdx = 0;
    for (let i = 0; i < sFea.stations.length; i += 1) {
      const v = Math.abs(sFea.stations[i][spec.field] || 0);
      if (v > maxVal) {
        maxVal = v;
        maxIdx = i;
      }
    }
    if (maxVal < 1e-6) continue;

    const rot = shaft.orientation === 'vertical' ? 90 : 0;
    const pts = sFea.stations.map((st) => {
      const v = Math.abs(st[spec.field] || 0);
      const yPlot = -(v / maxVal) * MAX_PLOT_H;
      return `${st.z.toFixed(1)},${yPlot.toFixed(1)}`;
    });

    const firstZ = sFea.stations[0].z.toFixed(1);
    const lastZ = sFea.stations[sFea.stations.length - 1].z.toFixed(1);
    const polyPts = `${firstZ},0 ${pts.join(' ')} ${lastZ},0`;

    const peakSt = sFea.stations[maxIdx];
    const peakY = -MAX_PLOT_H - 6;
    const peakLabel = `${spec.label}=${formatQty(maxVal, spec.qty, unitSys)}`;
    const boxW = Math.max(82, peakLabel.length * 5.6 + 12);

    parts.push(`
      <g class="fea-overlay-shaft" transform="translate(${shaft.x}, ${shaft.y}) rotate(${rot})" pointer-events="none">
        <polygon points="${polyPts}" fill="${spec.fill}" stroke="none"/>
        <polyline points="${pts.join(' ')}" fill="none" stroke="${spec.color}" stroke-width="2"/>
        <circle cx="${peakSt.z.toFixed(1)}" cy="${(-MAX_PLOT_H).toFixed(1)}" r="3.2" fill="${spec.color}"/>
        <rect x="${(peakSt.z - boxW / 2).toFixed(1)}" y="${(peakY - 12).toFixed(1)}" width="${boxW.toFixed(1)}" height="15" rx="3"
              fill="rgba(255,255,255,0.92)" stroke="${spec.color}" stroke-width="0.9"/>
        <text x="${peakSt.z.toFixed(1)}" y="${(peakY - 1).toFixed(1)}" text-anchor="middle"
              font-size="8.5" font-weight="700" font-family="var(--mono-font)" fill="${spec.color}">
          ${peakLabel}
        </text>
      </g>
    `);
  }

  return `<g id="gbx-fea-overlay-layer">${parts.join('')}</g>`;
}
