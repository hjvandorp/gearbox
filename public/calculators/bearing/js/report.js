/**
 * report.js — Printable / PDF-ready Bearing Rating Engineering Datasheet.
 */
(function (root) {
    'use strict';

    function esc(s) {
        return String(s ?? '').replace(/[&<>"']/g, m => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
    }

    function openReport(state) {
        if (!state || !state.iso76 || !state.iso281) return;
        const U = root.Units;
        const p = state.params;
        const r76 = state.iso76;
        const r281 = state.iso281;
        const r1281 = state.iso1281;
        const r16281 = state.iso16281;
        const ql = state.quickCheck;
        const isBall = r16281.isBall;
        const today = new Date().toLocaleDateString();

        const fLen = v => U.fmtWithUnit(v, 'length');
        const fKN = v => U.fmtWithUnit(v, 'forceKN');
        const fN = v => U.fmtWithUnit(v, 'force');

        // Render high-res 2D Cross-Section & (for roller bearings) Roller Profile Relief snapshots
        let crossSectionDataUrl = '';
        let rollerProfileDataUrl = '';
        if (typeof document !== 'undefined' && root.BearingGraphics2D) {
            const c1 = document.createElement('canvas');
            root.BearingGraphics2D.drawCrossSection(c1, p, { forReport: true, size: { w: 680, h: 380, dpr: 2 } });
            crossSectionDataUrl = c1.toDataURL('image/png');

            if (!isBall && r16281?.slices?.length) {
                const c2 = document.createElement('canvas');
                root.BearingGraphics2D.drawRollerProfile(c2, r16281.slices, p.Lwe, { size: { w: 680, h: 250, dpr: 2 } });
                rollerProfileDataUrl = c2.toDataURL('image/png');
            }
        }

        const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<title>Bearing Rating Report — ${esc(state.projectName)}</title>
<style>
    body { font-family: 'Segoe UI', Roboto, Arial, sans-serif; color: #1b1f26; margin: 24px; font-size: 12px; }
    h1 { font-size: 20px; margin: 0 0 4px; }
    .sub { color: #555; margin-bottom: 14px; font-size: 11px; }
    .kpi-grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 10px; margin-bottom: 16px; }
    .kpi { border: 1px solid #bbb; border-radius: 5px; padding: 8px 10px; background: #f6f8fa; }
    .kpi .lbl { font-size: 10px; text-transform: uppercase; color: #555; }
    .kpi .val { font-size: 17px; font-weight: 700; color: #b34d00; margin-top: 2px; }
    h2 { font-size: 13px; border-bottom: 1.5px solid #ff800d; padding-bottom: 3px; margin: 14px 0 8px; }
    table { width: 100%; border-collapse: collapse; margin-bottom: 10px; }
    th, td { border: 1px solid #d0d5dd; padding: 4px 8px; text-align: left; }
    th { background: #eef1f5; font-weight: 600; width: 32%; }
    .warn { background: #fff7e6; border: 1px solid #d97706; padding: 6px 10px; border-radius: 4px; margin-top: 8px; }
    .fig-grid { display: grid; grid-template-columns: ${rollerProfileDataUrl ? '1fr 1fr' : '1fr'}; gap: 12px; margin: 10px 0 14px; }
    .fig-card { border: 1px solid #c5cbd3; border-radius: 5px; padding: 8px; background: #f8fafc; text-align: center; }
    .fig-card img { max-width: 100%; height: auto; display: block; margin: 0 auto; border-radius: 3px; }
    .fig-cap { font-size: 10.5px; color: #4b5563; font-weight: 600; margin-top: 5px; }
    @media print { body { margin: 10mm; } .no-print { display: none; } }
</style>
</head>
<body>
    <div style="display:flex;justify-content:space-between;align-items:flex-start;">
        <div>
            <h1>Rolling Bearing Rating Datasheet</h1>
            <div class="sub">${esc(state.projectName)} &bull; Units: ${U.isUS() ? 'US Customary' : 'Metric (SI)'} &bull; Generated ${today}</div>
        </div>
        <button class="no-print" onclick="window.print()" style="padding:6px 14px;cursor:pointer;font-weight:600;">Print / Save PDF</button>
    </div>

    <div class="kpi-grid">
        <div class="kpi"><div class="lbl">Basic Dynamic (${r281.symbol})</div><div class="val">${fKN(r281.C)}</div></div>
        <div class="kpi"><div class="lbl">Basic Static (${r76.symbol})</div><div class="val">${fKN(r76.C0)}</div></div>
        <div class="kpi"><div class="lbl">Fatigue Load Limit (C<sub>u</sub>)</div><div class="val">${fKN(r281.fatigue.Cu)}</div></div>
        <div class="kpi"><div class="lbl">Dynamic / Static (C/C<sub>0</sub>)</div><div class="val">${r76.C0 > 0 ? (r281.C / r76.C0).toFixed(2) : '—'}</div></div>
    </div>

    <h2>1. Bearing Configuration &amp; Macrogeometry</h2>
    <table>
        <tr><th>Bearing Class / Subtype</th><td>${esc(p.bearingClass)} / ${esc(p.subtype)}</td><th>Arrangement</th><td>${esc(p.arrangement)} (i = ${p.i}${p.arrangement === 'tandem' ? `, N = ${p.tandemN}` : ''})</td></tr>
        <tr><th>Envelope (d × D × B)</th><td>${p.compInnerRace ? 'No Inner Ring' : fLen(p.d)} × ${p.compOuterRace ? 'No Outer Ring' : fLen(p.D)} × ${fLen(p.B)}</td><th>Pitch Diameter (D<sub>pw</sub>)</th><td>${fLen(p.Dpw)}</td></tr>
        <tr><th>${isBall ? 'Ball Diameter (D<sub>w</sub>)' : 'Roller Dia / Eff. Length (D<sub>we</sub> / L<sub>we</sub>)'}</th><td>${isBall ? fLen(p.Dw) : `${fLen(p.Dwe)} / ${fLen(p.Lwe)}`}</td><th>Rolling Elements / Row (Z)</th><td>${p.Z}</td></tr>
        <tr><th>Nominal Contact Angle (α)</th><td>${p.alphaDeg.toFixed(2)}°</td><th>Geometry Parameter (γ)</th><td>${r281.gamma.toFixed(4)}</td></tr>
        ${state.macro ? `
        <tr><th>Element Clearance / Sum (Z·c)</th><td>${fLen(state.macro.elemClearance)} / ${fLen(state.macro.totalElemClearance)}</td><th>${p.compInnerRace ? 'Max Inscribed Dia (F<sub>w</sub>)' : 'Inner Race OD (F<sub>w</sub>) / Wall'}</th><td>${fLen(state.macro.Fw)}${state.macro.innerWall != null ? ` / ${fLen(state.macro.innerWall)}` : ''}</td></tr>
        <tr><th>${p.compOuterRace ? 'Min Circumscribed Dia (E<sub>w</sub>)' : 'Outer Race ID (E<sub>w</sub>) / Wall'}</th><td>${fLen(state.macro.Ew)}${state.macro.outerWall != null ? ` / ${fLen(state.macro.outerWall)}` : ''}</td><th>Pitch Fill Ratio</th><td>${(state.macro.fillRatio * 100).toFixed(1)}%</td></tr>
        ` : ''}
    </table>

    ${crossSectionDataUrl ? `
    <h2>2. Parametric Cross-Section${rollerProfileDataUrl ? ' &amp; Roller Profile Relief (ISO/TS 16281)' : ''}</h2>
    <div class="fig-grid">
        <div class="fig-card">
            <img src="${crossSectionDataUrl}" alt="2D Bearing Axial Cross-Section" />
            <div class="fig-cap">2D Parametric Axial Cross-Section</div>
        </div>
        ${rollerProfileDataUrl ? `
        <div class="fig-card">
            <img src="${rollerProfileDataUrl}" alt="Roller Profile Relief P(xk) and Edge Stress Factor f[k]" />
            <div class="fig-cap">Logarithmic Roller Profile Relief P(x<sub>k</sub>) &amp; Edge Stress Factor f[k]</div>
        </div>` : ''}
    </div>` : ''}

    <h2>${crossSectionDataUrl ? '3' : '2'}. Static, Dynamic &amp; Fatigue Load Ratings (ISO 76 / ISO 281 / ISO/TR 1281)</h2>
    <table>
        <tr><th>ISO 76:2006+A1:2017 (${r76.symbol})</th><td><strong>${fKN(r76.C0)}</strong> (${fN(r76.C0)})</td><th>Static Factor f<sub>0</sub></th><td>${r76.f0_used != null ? `Analytical: ${r76.f0_analytical?.toFixed(3) ?? '—'} | Table 1: ${r76.f0_table?.toFixed(2) ?? '—'}` : 'N/A (Roller)'}</td></tr>
        <tr><th>ISO 281:2007 (${r281.symbol})</th><td><strong>${fKN(r281.C)}</strong> (b<sub>m</sub>=${r281.bm}, f<sub>c</sub>=${r281.fc_table.toFixed(2)})</td><th>ISO/TR 1281-1 Closed-Form</th><td>${fKN(r1281.C_closedFormActual)} (f<sub>c</sub>=${r1281.fc_closedFormActual.toFixed(2)}, Δ=${r1281.conformityDeltaPct.toFixed(2)}%)</td></tr>
        <tr><th>Fatigue Load Limit C<sub>u</sub> (Annex B)</th><td><strong>${fKN(r281.fatigue.Cu)}</strong> (${r281.fatigue.methodUsed})</td><th>Simplified C<sub>u</sub></th><td>${fKN(r281.fatigue.Cu_simplified)} (Size factor: ${r281.fatigue.sizeFactor.toFixed(3)})</td></tr>
    </table>

    <h2>${crossSectionDataUrl ? '4' : '3'}. ISO/TS 16281:2008 + Cor 1:2009 Contact &amp; Element Ratings</h2>
    <table>
        <tr><th>Single-Element Rating Q<sub>ci</sub></th><td>${fKN(r16281.Qci)}</td><th>Single-Element Rating Q<sub>ce</sub></th><td>${fKN(r16281.Qce)}</td></tr>
        ${isBall
            ? `<tr><th>Groove Conformities (f<sub>i</sub> / f<sub>e</sub>)</th><td>${(p.ri / p.Dw).toFixed(4)} / ${Number.isFinite(p.re) ? (p.re / p.Dw).toFixed(4) : '∞'}</td><th>Point-Contact Stiffness c<sub>P</sub></th><td>${U.fmtWithUnit(r16281.cP, 'stiffnessPoint')}</td></tr>`
            : `<tr><th>Lamina Ratings q<sub>ci</sub> / q<sub>ce</sub> (n<sub>s</sub>=${r16281.ns})</th><td>${fN(r16281.qci)} / ${fN(r16281.qce)}</td><th>Line / Lamina Stiffness c<sub>L</sub> / c<sub>s</sub></th><td>${U.fmtWithUnit(r16281.cL, 'stiffnessLine')} / ${U.fmtWithUnit(r16281.cs, 'stiffnessLine')}</td></tr>`
        }
    </table>

    ${ql ? `
    <h2>${crossSectionDataUrl ? '5' : '4'}. Single-Bearing Quick Check</h2>
    <table>
        <tr><th>Test Loads (F<sub>r</sub> / F<sub>a</sub>)</th><td>${fN(ql.Fr)} / ${fN(ql.Fa)}</td><th>Static Equiv. P<sub>0</sub> &amp; Safety S<sub>0</sub></th><td>${fN(ql.P0)} &bull; S<sub>0</sub> = ${Number.isFinite(ql.S0) ? ql.S0.toFixed(2) : '∞'}</td></tr>
        <tr><th>Dynamic Equiv. Load P</th><td>${fN(ql.P)} (X=${ql.X.toFixed(3)}, Y=${ql.Y.toFixed(3)})</td><th>Basic Life L<sub>10</sub> / L<sub>10h</sub></th><td>${Number.isFinite(ql.L10) ? ql.L10.toFixed(2) + ' Mrev' : '∞'}${ql.L10h ? ` / ${ql.L10h.toFixed(0)} h @ ${ql.speed} rpm` : ''}</td></tr>
    </table>` : ''}

    ${state.warnings.length ? `<div class="warn"><strong>Design &amp; Standard Checks:</strong><ul>${state.warnings.map(w => `<li>${esc(w)}</li>`).join('')}</ul></div>` : ''}
</body>
</html>`;

        if (typeof root.__gbxOpenReportHTML === 'function' && root.__gbxOpenReportHTML(html, `Bearing Report — ${state.projectName || ''}`)) {
            return;
        }
        const win = window.open('', '_blank');
        if (win) {
            win.document.open();
            win.document.write(html);
            win.document.close();
        }
    }

    root.BearingReport = { openReport };
})(typeof window !== 'undefined' ? window : globalThis);
