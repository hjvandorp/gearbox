/**
 * report.js — Self-Contained Printable HTML / Save-as-PDF Engineering Report Generator
 * for Bevel & Hypoid Gear Design (ISO 23509, ISO 17485, ISO/TR 22849, ISO 10300-1/2/3).
 */
(function (root) {
    'use strict';

    function generateReport(state) {
        if (!state || !state.geom) {
            alert('Please run "Calculate All" before generating a report.');
            return;
        }
        const U = root.Units;
        const { geom, tol, design, rating, efficiency, forces, warnings, projectName, blankOpts } = state;
        const fL = v => U.format(v, 'length', undefined, true);
        const fA = v => U.formatAngle(v, 3);
        const fS = v => U.format(v, 'stress', undefined, true);
        const fF = v => U.format(v, 'force', undefined, true);
        const fT = v => U.format(v, 'torque', undefined, true);
        const fP = v => U.format(v, 'power', undefined, true);
        const fTemp = v => U.format(v, 'temp', 1, true);
        const fTol = v => v === null || v === undefined ? '—' : U.format(v, 'tolMicro', undefined, true);

        // Render light-theme 2D snapshots offscreen
        const snapAxial = document.createElement('canvas');
        snapAxial.width = 1100; snapAxial.height = 680;
        root.Graphics2D.renderAxialSection(snapAxial, geom, { ignoreViewState: true, lightTheme: true, blankOpts });
        const axialUrl = snapAxial.toDataURL('image/png');

        const snapMesh = document.createElement('canvas');
        snapMesh.width = 1100; snapMesh.height = 680;
        if (rating && rating.b1) {
            root.Graphics2D.renderVirtualToothMesh(snapMesh, geom, rating.b1.virtual, { ignoreViewState: true, lightTheme: true });
        }
        const meshUrl = snapMesh.toDataURL('image/png');

        const tolSvg = root.Graphics2D.buildToleranceChartSVG(tol, geom, true);

        const b1 = rating ? rating.b1 : null;
        const b2 = rating ? rating.b2 : null;
        const spec = rating ? rating.spectrum : null;
        const scuff = rating ? rating.scuffing : null;
        const scuffSvg = scuff ? root.Graphics2D.buildScuffingProfileSVG(scuff, true) : '';

        const now = new Date();
        const pad2 = n => String(n).padStart(2, '0');
        const timestampStr = `${now.getFullYear()}-${pad2(now.getMonth() + 1)}-${pad2(now.getDate())} ${pad2(now.getHours())}:${pad2(now.getMinutes())}`;
        const escHtml = s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
        const escCssStr = s => String(s ?? '').replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\r?\n/g, ' ');
        const footerLeftText = escCssStr(`${projectName || 'Bevel & Hypoid Gear Design'}  |  ${timestampStr}`);

        let savedPreparedBy = '';
        try { savedPreparedBy = localStorage.getItem('gearReportPreparedBy') || ''; } catch (e) { /* ignore */ }

        const gearTypeMap = {
            straight: 'Straight Bevel',
            zerol: 'Zerol Bevel',
            spiral: 'Spiral Bevel',
            hypoid: 'Hypoid Gear'
        };
        const gearTypeLabel = gearTypeMap[geom.inputs.gearType] || geom.inputs.gearType.toUpperCase();
        const processLabel = geom.inputs.process === 'face_hobbing' ? 'Face Hobbing' : 'Face Milling';

        const sfMin = (geom.inputs.gearType === 'straight' || Math.abs(geom.beta_m2) <= 5) ? 1.5 : 1.3;
        const minSH = b1 ? Math.min(b1.pitting.SH1, b1.pitting.SH2) : NaN;
        const minSF = b1 ? Math.min(b1.bending.SF1, b1.bending.SF2) : NaN;
        const minSS = scuff ? scuff.S_S : NaN;
        const shCls = Number.isFinite(minSH) ? (minSH >= 1.0 ? 'pass' : 'fail') : '';
        const sfCls = Number.isFinite(minSF) ? (minSF >= sfMin ? 'pass' : 'fail') : '';
        const ssCls = Number.isFinite(minSS) ? (minSS >= 1.5 ? 'pass' : (minSS < 1.0 ? 'fail' : 'warn')) : '';

        const execSummaryHTML = `
    <div class="kpi-strip">
        <div class="kpi-cell">
            <div class="kpi-label">Gear Ratio</div>
            <div class="kpi-value">${geom.u.toFixed(3)} : 1</div>
            <div class="kpi-sub">z<sub>1</sub> = ${geom.inputs.z1} / z<sub>2</sub> = ${geom.inputs.z2} &bull; m<sub>mn</sub> = ${U.format(geom.mmn, 'pitch', undefined, true)}</div>
        </div>
        <div class="kpi-cell">
            <div class="kpi-label">Gear Type</div>
            <div class="kpi-value">${gearTypeLabel}</div>
            <div class="kpi-sub">&Sigma; = ${geom.inputs.Sigma.toFixed(1)}&deg; &bull; &beta;<sub>m2</sub> = ${geom.beta_m2.toFixed(1)}&deg;${Math.abs(geom.inputs.a) > 1e-6 ? ` &bull; a = ${fL(geom.inputs.a)}` : ''}</div>
        </div>
        <div class="kpi-cell">
            <div class="kpi-label">Transmitted Power</div>
            <div class="kpi-value">${b1 ? fP(b1.general.P) : '—'}</div>
            <div class="kpi-sub">${b1 ? `Pinion Speed: ${b1.general.n1.toFixed(1)} RPM` : ''}</div>
        </div>
        ${b1 ? `
        <div class="kpi-cell">
            <div class="kpi-label">Min. ISO 10300 Safety (B1)</div>
            <div class="kpi-value"><span class="${shCls}">S<sub>H</sub> ${minSH.toFixed(2)}</span><span class="kpi-sep">/</span><span class="${sfCls}">S<sub>F</sub> ${minSF.toFixed(2)}</span></div>
            <div class="kpi-sub">${Number.isFinite(minSS) ? `Scuffing S<sub>S</sub>: <span class="${ssCls}">${minSS.toFixed(2)}</span>` : `B2: S<sub>H</sub> ${Math.min(b2.pitting.SH1, b2.pitting.SH2).toFixed(2)} / S<sub>F</sub> ${Math.min(b2.bending.SF1, b2.bending.SF2).toFixed(2)}`}</div>
        </div>` : ''}
    </div>`;

        const tocEntries = [
            { show: true, id: 'sec-1', label: '1. Design Checks &amp; Warnings' },
            { show: true, id: 'sec-2', label: '2. ISO 23509:2016 Macrogeometry &amp; Blanks' },
            { show: true, id: 'sec-3', label: '3. ISO 17485:2006 Tolerances &amp; ISO/TR 22849' },
            { show: Boolean(b1 && b2), id: 'sec-4', label: '4. ISO 10300-1/2/3:2014 Load Capacity Rating' },
            { show: Boolean(spec), id: 'sec-4b', label: '4b. Variable-Load Spectrum Lifetime' },
            { show: Boolean(scuff), id: 'sec-4c', label: '4c. ISO/TS 10300-20:2021 Scuffing Capacity' },
            { show: true, id: 'sec-5', label: '5. 3D Mesh Forces &amp; Efficiency' },
            { show: true, id: 'sec-6', label: '6. 2D Engineering Views' }
        ].filter(e => e.show);

        const tocHTML = `
    <nav class="toc-box">
        <div class="toc-title">Contents</div>
        <div class="toc-grid">
            ${tocEntries.map(e => `<a class="toc-link" href="#${e.id}">${e.label}</a>`).join('')}
        </div>
    </nav>`;

        const warnHtml = (warnings || []).map(w =>
            `<li class="w-${w.severity}"><strong>[${w.code}]</strong> ${w.message}</li>`
        ).join('');

        const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<title>${projectName || 'Bevel Gear Design'} — Engineering Report</title>
<link href="https://fonts.googleapis.com/css2?family=Roboto:wght@400;500;600;700&display=swap" rel="stylesheet">
<style>
    @page {
        size: letter portrait;
        margin: 0.45in 0.45in 0.6in 0.45in;
        @bottom-left {
            content: "${footerLeftText}";
            font-family: 'Roboto', 'Segoe UI', system-ui, sans-serif;
            font-size: 7.5pt;
            color: #4b5563;
            border-top: 0.5pt solid #cbd5e1;
            padding-top: 4pt;
            vertical-align: top;
        }
        @bottom-right {
            content: "Page " counter(page) " of " counter(pages);
            font-family: 'Roboto', 'Segoe UI', system-ui, sans-serif;
            font-size: 7.5pt;
            font-weight: 500;
            color: #4b5563;
            border-top: 0.5pt solid #cbd5e1;
            padding-top: 4pt;
            vertical-align: top;
        }
    }
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body { font-family: 'Roboto', 'Segoe UI', system-ui, -apple-system, sans-serif; font-variant-numeric: tabular-nums; color: #1b1f26; background: #c5cbd3; padding: 0 16px 32px 16px; line-height: 1.4; }
    .rep-toolbar { position: sticky; top: 0; z-index: 100; max-width: 8.5in; margin: 0 auto 14px auto; background: #2c313a; color: #f1f5f9; padding: 8px 14px; display: flex; align-items: center; justify-content: space-between; gap: 12px; border-bottom: 2px solid #ff800d; box-shadow: 0 2px 8px rgba(0,0,0,0.2); }
    .rep-toolbar-left { display: flex; align-items: center; gap: 8px; font-size: 0.85rem; }
    .rep-toolbar label { color: #cbd5e1; font-weight: 500; white-space: nowrap; }
    .rep-toolbar input { background: #edf0f3; color: #1b1f26; border: 1px solid #9da6b3; border-radius: 3px; padding: 4px 8px; font-family: inherit; font-size: 0.85rem; width: 210px; }
    .rep-toolbar input:focus { outline: 2px solid #ff800d; outline-offset: -1px; }
    .btn-print { background: #ff800d; color: #141517; border: none; padding: 6px 14px; border-radius: 4px; font-family: inherit; font-size: 0.85rem; font-weight: 600; cursor: pointer; display: inline-flex; align-items: center; gap: 6px; }
    .btn-print:hover { background: #e87000; }
    .sheet { max-width: 8.5in; margin: 0 auto; background: #fff; padding: 0.42in 0.45in; border: 1px solid #9da6b3; box-shadow: 0 2px 12px rgba(0,0,0,0.14); }
    .title-block { border-top: 3px solid #e87000; border-bottom: 1.5px solid #1b1f26; border-left: 1px solid #cbd5e1; border-right: 1px solid #cbd5e1; margin-bottom: 10px; }
    .title-block-top { display: flex; justify-content: space-between; align-items: stretch; }
    .title-main { flex: 1.25; padding: 8px 12px; border-right: 1px solid #cbd5e1; display: flex; flex-direction: column; justify-content: center; }
    .title-main h1 { margin: 0; font-size: 14.5pt; font-weight: 700; color: #1b1f26; line-height: 1.2; }
    .title-meta { flex: 1; display: grid; grid-template-columns: auto 1fr; font-size: 8pt; }
    .title-meta-lbl { padding: 3px 8px; background: #f1f5f9; color: #4b5563; font-weight: 600; border-bottom: 1px solid #e2e8f0; border-right: 1px solid #e2e8f0; white-space: nowrap; }
    .title-meta-val { padding: 3px 8px; color: #1b1f26; font-weight: 500; border-bottom: 1px solid #e2e8f0; }
    .title-meta-lbl:nth-last-child(2), .title-meta-val:last-child { border-bottom: none; }
    .title-standards { padding: 3px 12px; background: #f8fafc; border-top: 1px solid #cbd5e1; font-size: 7.4pt; color: #4b5563; display: flex; justify-content: space-between; gap: 12px; }
    .kpi-strip { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); border: 1px solid #cbd5e1; background: #f8fafc; margin-bottom: 10px; break-inside: avoid; page-break-inside: avoid; }
    .kpi-cell { padding: 6px 9px; border-right: 1px solid #cbd5e1; }
    .kpi-cell:last-child { border-right: none; }
    .kpi-label { font-size: 7pt; font-weight: 600; text-transform: uppercase; letter-spacing: 0.5px; color: #4b5563; margin-bottom: 2px; }
    .kpi-value { font-size: 10.5pt; font-weight: 700; color: #1b1f26; }
    .kpi-sub { font-size: 7.4pt; color: #4b5563; margin-top: 1px; }
    .kpi-sep { color: #94a3b8; margin: 0 3px; font-weight: 400; }
    .toc-box { border: 1px solid #cbd5e1; background: #f8fafc; padding: 6px 10px; margin-bottom: 12px; break-inside: avoid; page-break-inside: avoid; }
    .toc-title { font-size: 7.4pt; font-weight: 700; text-transform: uppercase; letter-spacing: 0.6px; color: #4b5563; margin-bottom: 4px; border-bottom: 1px solid #e2e8f0; padding-bottom: 2px; }
    .toc-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 2px 16px; }
    .toc-link { font-size: 8.2pt; font-weight: 500; color: #1b1f26; text-decoration: none; padding: 1px 0; }
    .toc-link:hover { color: #b34d00; text-decoration: underline; }
    .warn { color: #b45309; font-weight: 600; }
    h1 { font-size: 1.55rem; color: #1b1f26; }
    .meta { font-size: 0.85rem; color: #4b5563; margin-top: 4px; }
    .print-btn { background: #ff800d; color: #141517; border: 1px solid #ff800d; padding: 8px 16px; border-radius: 4px; font-family: inherit; font-weight: 600; cursor: pointer; }
    .print-btn:hover { background: #e87000; border-color: #e87000; }
    h2 { font-size: 1.06rem; color: #b34d00; border-bottom: 1px solid #d7dce2; padding-bottom: 4px; margin: 22px 0 10px; }
    table { width: 100%; border-collapse: collapse; font-size: 0.84rem; margin-bottom: 12px; }
    th, td { border: 1px solid #d7dce2; padding: 5px 8px; text-align: left; }
    th { background: #e2e6eb; color: #1b1f26; font-weight: 600; }
    td.num, th.num { text-align: right; font-variant-numeric: tabular-nums; }
    .grid-2 { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; }
    .snap { width: 100%; border: 1px solid #aab2bd; border-radius: 4px; }
    ul.warn-list { list-style: none; display: flex; flex-direction: column; gap: 6px; font-size: 0.85rem; }
    ul.warn-list li { padding: 6px 10px; border-radius: 5px; border-left: 3px solid #4b5563; background: #edf0f3; }
    ul.warn-list li.w-ok { border-color: #15803d; background: #d4e8da; }
    ul.warn-list li.w-warn { border-color: #b45309; background: #f0e4cd; }
    ul.warn-list li.w-error { border-color: #b91c1c; background: #f2dcdc; }
    .pass { color: #15803d; font-weight: 600; }
    .fail { color: #b91c1c; font-weight: 600; }
    @media print {
        body { background: #fff; padding: 0; margin: 0; }
        .sheet { border: none; box-shadow: none; padding: 0; max-width: 100%; width: 100%; margin: 0; }
        .no-print { display: none !important; }
        .page-break { page-break-before: always; }
    }
</style>
</head>
<body>
<div class="rep-toolbar no-print">
    <div class="rep-toolbar-left">
        <label for="prepared-by-input">Prepared By:</label>
        <input type="text" id="prepared-by-input" value="${escHtml(savedPreparedBy)}" placeholder="Engineer Name / Initials" autocomplete="name">
    </div>
    <button class="btn-print" onclick="window.print()">
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path><polyline points="7 10 12 15 17 10"></polyline><line x1="12" y1="15" x2="12" y2="3"></line></svg>
        Print / Save as PDF
    </button>
</div>

<div class="sheet">
    <header class="title-block">
        <div class="title-block-top">
            <div class="title-main">
                <h1>${escHtml(projectName || 'Bevel & Hypoid Gear Design Report')}</h1>
            </div>
            <div class="title-meta">
                <div class="title-meta-lbl">Prepared By</div>
                <div class="title-meta-val" id="rep-prepared-by">${escHtml(savedPreparedBy) || '—'}</div>
                <div class="title-meta-lbl">Date / Time</div>
                <div class="title-meta-val">${timestampStr}</div>
                <div class="title-meta-lbl">Unit System</div>
                <div class="title-meta-val">${U.isUS() ? 'US Customary (in, lbf-ft, hp, ksi)' : 'Metric SI (mm, Nm, kW, MPa)'}</div>
                <div class="title-meta-lbl">Method</div>
                <div class="title-meta-val">ISO 23509 Method ${geom.inputs.method} (${processLabel})</div>
            </div>
        </div>
        <div class="title-standards">
            <span><strong>Standards:</strong> ISO 23509:2016 &bull; ISO 10300-1/2/3/20 &bull; ISO 17485:2006 &bull; ISO/TR 22849:2011</span>
            <span>Bevel &amp; Hypoid Gear Design</span>
        </div>
    </header>

    ${execSummaryHTML}
    ${tocHTML}

    <h2 id="sec-1">1. Design Checks &amp; Warnings</h2>
    <ul class="warn-list">${warnHtml}</ul>

    <h2 id="sec-2">2. ISO 23509:2016 Macrogeometry &amp; Blank Dimensions</h2>
    <table>
        <thead><tr><th>Parameter</th><th>Symbol</th><th class="num">Pinion (1)</th><th class="num">Wheel (2)</th></tr></thead>
        <tbody>
            <tr><td>Number of teeth</td><td>z</td><td class="num">${geom.inputs.z1}</td><td class="num">${geom.inputs.z2}</td></tr>
            <tr><td>Shaft angle / Hypoid offset</td><td>Σ / a</td><td class="num" colspan="2">${fA(geom.inputs.Sigma)} / ${fL(geom.inputs.a)} (Ratio u = ${geom.u.toFixed(4)})</td></tr>
            <tr><td>Pitch angle</td><td>δ</td><td class="num">${fA(geom.delta1)}</td><td class="num">${fA(geom.delta2)}</td></tr>
            <tr><td>Face angle / Root angle</td><td>δa / δf</td><td class="num">${fA(geom.delta_a1)} / ${fA(geom.delta_f1)}</td><td class="num">${fA(geom.delta_a2)} / ${fA(geom.delta_f2)}</td></tr>
            <tr><td>Mean spiral angle (hand)</td><td>βm</td><td class="num">${fA(geom.beta_m1)} (${geom.inputs.hand1})</td><td class="num">${fA(geom.beta_m2)} (${geom.inputs.hand2})</td></tr>
            <tr><td>Outer / Inner spiral angle</td><td>βe / βi</td><td class="num">${fA(geom.beta_e1)} / ${fA(geom.beta_i1)}</td><td class="num">${fA(geom.beta_e2)} / ${fA(geom.beta_i2)}</td></tr>
            <tr><td>Mean / Outer cone distance</td><td>Rm / Re</td><td class="num">${fL(geom.Rm1)} / ${fL(geom.Re1)}</td><td class="num">${fL(geom.Rm2)} / ${fL(geom.Re2)}</td></tr>
            <tr><td>Face width</td><td>b</td><td class="num">${fL(geom.b1)}</td><td class="num">${fL(geom.b2)}</td></tr>
            <tr><td>Mean pitch diameter</td><td>dm</td><td class="num">${fL(geom.dm1)}</td><td class="num">${fL(geom.dm2)}</td></tr>
            <tr><td>Outer pitch / tip / root diameter</td><td>de / dae / dfe</td><td class="num">${fL(geom.de1)} / ${fL(geom.dae1)} / ${fL(geom.dfe1)}</td><td class="num">${fL(geom.de2)} / ${fL(geom.dae2)} / ${fL(geom.dfe2)}</td></tr>
            <tr><td>Mean normal module / Outer trans. module</td><td>mmn / met2</td><td class="num" colspan="2">${U.format(geom.mmn, 'pitch', undefined, true)} / ${U.format(geom.met2, 'pitch', undefined, true)}</td></tr>
            <tr><td>Mean addendum / dedendum / depth</td><td>ham / hfm / hm</td><td class="num">${fL(geom.ham1)} / ${fL(geom.hfm1)} / ${fL(geom.hm)}</td><td class="num">${fL(geom.ham2)} / ${fL(geom.hfm2)} / ${fL(geom.hm)}</td></tr>
            <tr><td>Mean normal tooth thickness / chordal</td><td>smn / smnc</td><td class="num">${fL(geom.smn1)} / ${fL(geom.smnc1)}</td><td class="num">${fL(geom.smn2)} / ${fL(geom.smnc2)}</td></tr>
            <tr><td>Chordal addendum (caliper height)</td><td>hamc</td><td class="num">${fL(geom.hamc1)}</td><td class="num">${fL(geom.hamc2)}</td></tr>
            <tr><td>Crown to crossing point (outer / inner)</td><td>txo / txi</td><td class="num">${fL(geom.txo1)} / ${fL(geom.txi1)}</td><td class="num">${fL(geom.txo2)} / ${fL(geom.txi2)}</td></tr>
            <tr><td>Outer normal / transverse backlash</td><td>jen / jet2</td><td class="num" colspan="2">${fL(geom.jen)} / ${fL(geom.jet2)}</td></tr>
            <tr><td>Undercut check (ISO 23509:2016 Cl. 8)</td><td>xhm1</td><td class="num ${geom.undercut.pinionOk ? 'pass' : 'fail'}">${geom.undercut.pinionOk ? 'PASS' : 'UNDERCUT'}</td><td class="num ${geom.undercut.wheelOk ? 'pass' : 'fail'}">${geom.undercut.wheelOk ? 'PASS' : 'UNDERCUT'}</td></tr>
            ${geom.rootFillet ? `
            <tr><td>Cutter blade edge radius / Safe max</td><td>ρa0 / max</td><td class="num">${fL(geom.rootFillet.pinion.rho_a0)} / ${fL(geom.rootFillet.pinion.maxRadiusRecommended)}</td><td class="num">${fL(geom.rootFillet.wheel.rho_a0)} / ${fL(geom.rootFillet.wheel.maxRadiusRecommended)}</td></tr>
            <tr><td>Root fillet &amp; tip interference check</td><td>rSAP − rFf</td><td class="num ${geom.rootFillet.pinion.allOk ? 'pass' : 'fail'}">${geom.rootFillet.pinion.allOk ? 'PASS' : 'CHECK'} (${fL(geom.rootFillet.pinion.radialMargin)})</td><td class="num ${geom.rootFillet.wheel.allOk ? 'pass' : 'fail'}">${geom.rootFillet.wheel.allOk ? 'PASS' : 'CHECK'} (${fL(geom.rootFillet.wheel.radialMargin)})</td></tr>
            ` : ''}
        </tbody>
    </table>

    <h2 id="sec-3">3. ISO 17485:2006 Tolerances &amp; ISO/TR 22849:2011 Design</h2>
    <div class="grid-2">
        <table>
            <thead><tr><th>ISO 17485:2006 Tolerance</th><th class="num">Pinion (G${tol.pinion.grade})</th><th class="num">Wheel (G${tol.wheel.grade})</th></tr></thead>
            <tbody>
                <tr><td>Tolerance diameter dT</td><td class="num">${fL(tol.dT1)}</td><td class="num">${fL(tol.dT2)}</td></tr>
                <tr><td>Single pitch fptT</td><td class="num">${fTol(tol.pinion.fptT)}</td><td class="num">${fTol(tol.wheel.fptT)}</td></tr>
                <tr><td>Cumulative pitch FpT</td><td class="num">${fTol(tol.pinion.FpT)}</td><td class="num">${fTol(tol.wheel.FpT)}</td></tr>
                <tr><td>Runout FrT</td><td class="num">${fTol(tol.pinion.FrT)}</td><td class="num">${fTol(tol.wheel.FrT)}</td></tr>
                <tr><td>Single flank mesh fisT max</td><td class="num">${fTol(tol.pinion.fisT_max)}</td><td class="num">${fTol(tol.wheel.fisT_max)}</td></tr>
                <tr><td>Total single flank FisT</td><td class="num">${fTol(tol.pinion.FisT)}</td><td class="num">${fTol(tol.wheel.FisT)}</td></tr>
            </tbody>
        </table>
        <table>
            <thead><tr><th>ISO/TR 22849:2011 Recommendation</th><th class="num">Value</th></tr></thead>
            <tbody>
                <tr><td>Suggested outer normal backlash</td><td class="num">${fL(design.backlash.jenMin)} – ${fL(design.backlash.jenMax)}</td></tr>
                <tr><td>Backlash Δj per +0.1 mm pinion shim</td><td class="num">${fL(design.shimming.djPer01Pinion)}</td></tr>
                <tr><td>Backlash Δj per +0.1 mm wheel shim</td><td class="num">${fL(design.shimming.djPer01Wheel)}</td></tr>
                <tr><td>Axis intersection / offset tol.</td><td class="num">±${fL(design.blanks.axisPosTol)}</td></tr>
                <tr><td>Min tooth backing (Pinion / Wheel)</td><td class="num">${fL(design.blanks.minBacking1)} / ${fL(design.blanks.minBacking2)}</td></tr>
                <tr><td>Blank runout / Shaft angle tol.</td><td class="num">${fL(design.blanks.blankRunout)} / ${design.blanks.shaftAngleTol}</td></tr>
            </tbody>
        </table>
    </div>
    <div style="margin:10px 0;">${tolSvg}</div>

    <div class="page-break"></div>
    <h2 id="sec-4">4. ISO 10300-1/2/3:2014 Load Capacity Rating (Method B1 vs Method B2)</h2>
    ${b1 && b2 ? `
    <table>
        <thead><tr><th>Rating Result</th><th class="num">Method B1 (ISO)</th><th class="num">Method B2 (AGMA)</th></tr></thead>
        <tbody>
            <tr><td>General Factors (KA / Kv / KHβ / KFβ / KHα)</td><td class="num" colspan="2">${b1.general.KA.toFixed(2)} / ${b1.general.Kv.toFixed(3)} / ${b1.general.KHbeta.toFixed(3)} / ${b1.general.KFbeta.toFixed(3)} / ${b1.general.KHalpha.toFixed(3)}</td></tr>
            <tr><td>Virtual Contact Ratios (εvα / εvβ / εvγ)</td><td class="num">${b1.virtual.eps_valpha.toFixed(3)} / ${b1.virtual.eps_vbeta.toFixed(3)} / ${b1.virtual.eps_vgamma.toFixed(3)}</td><td class="num">${b2.virtual.eps_valpha.toFixed(3)} / ${b2.virtual.eps_vbeta.toFixed(3)} / ${b2.virtual.eps_vgamma.toFixed(3)}</td></tr>
            <tr><td>Contact Stress σH</td><td class="num">${fS(b1.pitting.sigmaH)}</td><td class="num">${fS(b2.pitting.sigmaH)}</td></tr>
            <tr><td>Permissible Contact Stress σHP (Pinion / Wheel)</td><td class="num">${fS(b1.pitting.sigmaHP1)} / ${fS(b1.pitting.sigmaHP2)}</td><td class="num">${fS(b2.pitting.sigmaHP1)} / ${fS(b2.pitting.sigmaHP2)}</td></tr>
            <tr><td><strong>Pitting Safety Factor SH (Pinion / Wheel)</strong></td><td class="num"><strong>${b1.pitting.SH1.toFixed(2)} / ${b1.pitting.SH2.toFixed(2)}</strong></td><td class="num"><strong>${b2.pitting.SH1.toFixed(2)} / ${b2.pitting.SH2.toFixed(2)}</strong></td></tr>
            <tr><td>Root Bending Stress σF (Pinion / Wheel)</td><td class="num">${fS(b1.bending.sigmaF1)} / ${fS(b1.bending.sigmaF2)}</td><td class="num">${fS(b2.bending.sigmaF1)} / ${fS(b2.bending.sigmaF2)}</td></tr>
            <tr><td>Permissible Root Stress σFP (Pinion / Wheel)</td><td class="num">${fS(b1.bending.sigmaFP1)} / ${fS(b1.bending.sigmaFP2)}</td><td class="num">${fS(b2.bending.sigmaFP1)} / ${fS(b2.bending.sigmaFP2)}</td></tr>
            <tr><td><strong>Bending Safety Factor SF (Pinion / Wheel)</strong></td><td class="num"><strong>${b1.bending.SF1.toFixed(2)} / ${b1.bending.SF2.toFixed(2)}</strong></td><td class="num"><strong>${b2.bending.SF1.toFixed(2)} / ${b2.bending.SF2.toFixed(2)}</strong></td></tr>
        </tbody>
    </table>` : ''}

    ${spec ? `
    <h2 id="sec-4b">4b. Variable-Load Spectrum Lifetime (Palmgren-Miner, ${spec.binCount} bins, ${spec.totalHours.toFixed(1)} h)</h2>
    <table>
        <thead><tr><th>Failure Mode</th><th class="num">Pinion Damage U / SF / Life</th><th class="num">Wheel Damage U / SF / Life</th></tr></thead>
        <tbody>
            <tr><td>Pitting (SH)</td><td class="num">${spec.pitting1.U.toExponential(2)} / ${spec.pitting1.S.toFixed(2)} / ${Number.isFinite(spec.pitting1.lifeHours) ? spec.pitting1.lifeHours.toFixed(0) + ' h' : '∞'}</td><td class="num">${spec.pitting2.U.toExponential(2)} / ${spec.pitting2.S.toFixed(2)} / ${Number.isFinite(spec.pitting2.lifeHours) ? spec.pitting2.lifeHours.toFixed(0) + ' h' : '∞'}</td></tr>
            <tr><td>Bending (SF)</td><td class="num">${spec.bending1.U.toExponential(2)} / ${spec.bending1.S.toFixed(2)} / ${Number.isFinite(spec.bending1.lifeHours) ? spec.bending1.lifeHours.toFixed(0) + ' h' : '∞'}</td><td class="num">${spec.bending2.U.toExponential(2)} / ${spec.bending2.S.toFixed(2)} / ${Number.isFinite(spec.bending2.lifeHours) ? spec.bending2.lifeHours.toFixed(0) + ' h' : '∞'}</td></tr>
        </tbody>
    </table>` : ''}

    ${scuff ? `
    <h2 id="sec-4c">4c. ISO/TS 10300-20:2021 Scuffing Load Capacity (Flash Temperature Method)</h2>
    <table>
        <thead><tr><th>Scuffing Parameter</th><th>Symbol</th><th class="num">Value</th></tr></thead>
        <tbody>
            <tr><td>Oil / Bulk Temperature</td><td>θ_Oil / θ_M</td><td class="num">${fTemp(scuff.theta_Oil)} / ${fTemp(scuff.theta_M)}</td></tr>
            <tr><td>Max Flash Temperature / Max Contact Temperature</td><td>θ_fl,max / θ_C,max</td><td class="num">${(U.isUS() ? scuff.theta_fl_max * 1.8 : scuff.theta_fl_max).toFixed(1)} ${U.isUS() ? '°F' : 'K'} / ${fTemp(scuff.theta_C_max)} (at Y=${scuff.theta_C_max_Y_idx})</td></tr>
            <tr><td>Scuffing Test Limit / Temperature Factor / Permissible Temp</td><td>θ_S,DIN / X_T / θ_SC</td><td class="num">${fTemp(scuff.theta_SDIN)} / ${scuff.X_T.toFixed(3)} / ${fTemp(scuff.theta_SC)}</td></tr>
            <tr><td>Meshing Power Loss / Mean Friction Coefficient</td><td>P_VZP / μ_m</td><td class="num">${fP(scuff.P_VZP)} / ${scuff.mu_m.toFixed(4)}</td></tr>
            <tr><td>Influence Factors (X_S / X_CA / X_L / X_W / X_E / X_Q)</td><td>—</td><td class="num">${scuff.X_S.toFixed(2)} / ${scuff.X_CA.toFixed(2)} / ${scuff.X_L.toFixed(2)} / ${scuff.X_W.toFixed(2)} / ${scuff.X_E.toFixed(2)} / ${scuff.X_Q.toFixed(2)}</td></tr>
            <tr><td><strong>Minimum Scuffing Safety Factor</strong></td><td><strong>S_S,min</strong></td><td class="num ${scuff.S_S >= 1.5 ? 'pass' : (scuff.S_S < 1.0 ? 'fail' : '')}"><strong>${scuff.S_S.toFixed(2)}</strong> (at Y=${scuff.S_S_Y_idx})</td></tr>
        </tbody>
    </table>
    <div style="margin:10px 0;">${scuffSvg}</div>` : ''}

    <h2 id="sec-5">5. 3D Mesh Forces (ISO 23509:2016 Annex D) &amp; Efficiency (ISO/TR 22849:2011 Cl. 6)</h2>
    <div class="grid-2">
        <table>
            <thead><tr><th>Force Component (${forces.loadedFlank})</th><th class="num">Pinion</th><th class="num">Wheel</th></tr></thead>
            <tbody>
                <tr><td>Torque T</td><td class="num">${fT(forces.T1)}</td><td class="num">${fT(forces.T2)}</td></tr>
                <tr><td>Tangential Fmt</td><td class="num">${fF(forces.Fmt1)}</td><td class="num">${fF(forces.Fmt2)}</td></tr>
                <tr><td>Axial Fax (+ away from apex)</td><td class="num">${fF(forces.Fax1)}</td><td class="num">${fF(forces.Fax2)}</td></tr>
                <tr><td>Radial Frad (+ separating)</td><td class="num">${fF(forces.Frad1)}</td><td class="num">${fF(forces.Frad2)}</td></tr>
                <tr><td>Resultant Fres</td><td class="num">${fF(forces.Fres1)}</td><td class="num">${fF(forces.Fres2)}</td></tr>
            </tbody>
        </table>
        <table>
            <thead><tr><th>Efficiency &amp; Lubrication</th><th class="num">Value</th></tr></thead>
            <tbody>
                <tr><td>Input / Output Power</td><td class="num">${fP(efficiency.P_in)} / ${fP(efficiency.P_out)}</td></tr>
                <tr><td>Total Mesh Efficiency ηff</td><td class="num"><strong>${efficiency.eta_ff.toFixed(2)} %</strong></td></tr>
                <tr><td>Profile / Hypoid / Churning η</td><td class="num">${efficiency.eta_ffp.toFixed(2)}% / ${efficiency.eta_ffl.toFixed(2)}% / ${efficiency.eta_ffc.toFixed(2)}%</td></tr>
                <tr><td>Friction Coeff μm / Pitch Vel vet2</td><td class="num">${efficiency.mu_m.toFixed(4)} / ${U.format(efficiency.vet2, 'velocity', undefined, true)}</td></tr>
                <tr><td>Recommended Oil Viscosity νK (40°C)</td><td class="num">${efficiency.nuK40.toFixed(1)} cSt</td></tr>
                <tr><td>Min Oil Flow / Method</td><td class="num">${U.format(efficiency.minOilFlowLpm, 'flow', undefined, true)} (${efficiency.lubeMethod})</td></tr>
            </tbody>
        </table>
    </div>

    <h2 id="sec-6">6. 2D Engineering Views</h2>
    <div class="grid-2">
        <img class="snap" src="${axialUrl}" alt="Axial Cross-Section">
        <img class="snap" src="${meshUrl}" alt="Virtual Cylindrical Tooth Mesh">
    </div>
</div>
<script>
    (function() {
        const inp = document.getElementById('prepared-by-input');
        const out = document.getElementById('rep-prepared-by');
        if (inp && out) {
            inp.addEventListener('input', () => {
                const v = inp.value.trim();
                out.textContent = v || '—';
                try { localStorage.setItem('gearReportPreparedBy', v); } catch (e) {}
            });
        }
    })();
</script>
</body>
</html>`;

        if (typeof window.__gbxOpenReportHTML === 'function' && window.__gbxOpenReportHTML(html, 'Bevel Gear Design Report')) {
            return;
        }
        const win = window.open('', '_blank');
        if (!win) {
            alert('Report popup was blocked by your browser.');
            return;
        }
        win.document.open();
        win.document.write(html);
        win.document.close();
    }

    const ReportGenerator = { generateReport };
    if (typeof module !== 'undefined' && module.exports) module.exports = ReportGenerator;
    root.ReportGenerator = ReportGenerator;
})(typeof window !== 'undefined' ? window : globalThis);
