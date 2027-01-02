/**
 * help-modal.js — Tabbed Help / User Manual / About modal + Standalone Manual tab.
 */

const APP_VERSION = '0.1.0';

const MANUAL_SECTIONS = [
  {
    id: 'overview',
    title: '1. Overview & Workspace Layout',
    html: `
      <p><strong>Gearbox Design Studio</strong> is an integrated mechanical transmission workbench combining a 2D ISO 3952 kinematic sketcher, an interactive 3D toothed assembly viewer, coupled shaft FEA and power-flow solvers, and live-synced detailed component calculators.</p>
      <ul>
        <li><strong>Top Toolbar:</strong> Load starter presets, edit project name, Undo/Redo, launch standalone calculators, switch SI Metric / US Customary display units (canonical SI is always stored internally), open the printable Unified Report, save/open <code>.gbx</code> files, or open this Help &amp; Manual dialog.</li>
        <li><strong>Left Sidebar:</strong> ISO 3952 drag-and-drop palette, viewport toggles (Grid, Snap Meshes, FEA overlay, label scale, legend), and the Operating States / Clutches panel.</li>
        <li><strong>Center Viewport:</strong> Switch between <em>2D Sketcher</em>, <em>Split 2D/3D</em>, and <em>3D Assembly</em>, with the collapsible multi-tab Results Drawer below (Shafts &amp; Speeds, Shaft FEA &amp; Bearings, Gear Meshes, Planetary Stages, Power Outputs, System Ratings, BOM).</li>
        <li><strong>Right Sidebar:</strong> Context-sensitive Properties Inspector on top and the Load Spectrum / Application Factor (<em>K<sub>A</sub></em>) panel below.</li>
      </ul>
    `
  },
  {
    id: 'sketcher',
    title: '2. 2D ISO 3952 Sketcher',
    html: `
      <ul>
        <li><strong>Adding Structures &amp; Elements:</strong> Click <em>+ Shaft</em> or <em>+ Planetary Stage</em> to add structures. Drag any element from the palette onto a shaft (or click a palette item, then click a shaft) to place it.</li>
        <li><strong>Stepped &amp; Hollow Shafts:</strong> Select a shaft to edit stepped segments (Length, OD, and optional ID Bore for hollow shafts). Elements can be snapped to a segment's Left, Mid, or Right edge in the Inspector.</li>
        <li><strong>Selecting Overlapping Components:</strong> <strong>Right-click</strong> anywhere on the 2D canvas to open a pick menu listing all shafts, elements, meshes, and planetary stages near the cursor — ideal for selecting bearings inside planet gears or coaxial hollow shafts.</li>
        <li><strong>Callout Bubbles &amp; Clutter Control:</strong> Drag any numbered bubble (S#, G#, B#, M#, P#, etc.) to reposition it without moving the part. Use <em>Snap Meshes</em> to toggle between snapped mesh geometry and a manually spaced-out sketcher layout.</li>
        <li><strong>Sub-Assembly Groups:</strong> Shift-click or box-select multiple shafts to group them, save reusable <code>.gbxgroup</code> modules, and insert them into other projects.</li>
      </ul>
    `
  },
  {
    id: 'gears-planetary',
    title: '3. Gear Meshes & Planetary Stages',
    html: `
      <ul>
        <li><strong>Parallel &amp; Bevel Meshes:</strong> Cylindrical gears auto-mesh when placed at matching pitch radii or linked in the Gear Mesh inspector. Changing a shaft's 2D angle is intended for bevel gear pairs — cylindrical gears warn if shafts are not parallel, and bevel mesh shaft angles track the difference between their host shaft angles.</li>
        <li><strong>Bevel Blank Geometry:</strong> Pinion and wheel backing, bore, counterbore, and bolt-circle parameters sync with the Detailed Bevel Designer and reflect in both the 2D backing/toe envelope and the 3D assembly.</li>
        <li><strong>Planetary Stages:</strong> Sun, carrier, and ring shafts remain coaxial/concentric. Planet pin shafts orbit at the kinematic center distance. Each planetary stage uses a shared axial <em>Reference Plane</em> so sun, planets, ring, and carrier align cleanly in 3D regardless of 2D sketcher spacing.</li>
        <li><strong>Carrier Endplates:</strong> Carrier plate OD, ID bore (auto-inheriting hollow carrier shaft bores), and thickness can be edited from either the Planetary Stage Inspector or the Carrier Shaft Inspector.</li>
        <li><strong>Shaft Connection &amp; Integral Gears:</strong> Gears support <em>Integral</em>, <em>Spline</em>, <em>Key</em>, and <em>Free (Idler/Clutchable)</em> connections. Integral gears automatically become part of the host shaft's stepped profile and DXF half-section blank in the Detailed Shaft Designer.</li>
      </ul>
    `
  },
  {
    id: 'bearings',
    title: '4. Bearings & Race Mating',
    html: `
      <ul>
        <li><strong>Locating vs. Floating:</strong> <em>Locating</em> bearings react both radial and axial (thrust) loads in FEA; <em>Floating</em> bearings react radial loads only and allow axial thermal expansion.</li>
        <li><strong>Inner &amp; Outer Race Targets:</strong> Each bearing independently specifies what its inner race and outer race mate to — Ground/Housing, the mounted shaft, a coaxial hollow shaft, or a planet/free gear. Relative speed &Delta;<em>n</em> is computed automatically from the two race speeds.</li>
        <li><strong>Smart Drop Sizing:</strong> Dropping a bearing onto a solid shaft matches <code>bore d = shaft OD</code>; dropping inside a planet/free gear or inside a hollow shaft bore automatically matches <code>OD D</code> to the enclosing bore and links coaxial inner shafts when present.</li>
        <li><strong>Planet-Pin Bearings:</strong> Bearings mounted on a planet pin shaft are automatically instanced inside all <em>N<sub>p</sub></em> orbiting planets in the 3D assembly.</li>
      </ul>
    `
  },
  {
    id: 'view3d',
    title: '5. 3D Assembly & CAD Section View',
    html: `
      <ul>
        <li><strong>Navigation:</strong> Left-drag to orbit, right-drag (or Shift-drag) to pan, scroll to zoom, double-click to reset the camera. Click any 3D part to select it in the Inspector and 2D sketcher.</li>
        <li><strong>Toothed 3D Geometry:</strong> External spur/helical/double-helical gears, internal ring gears, and straight/spiral bevel gears render with watertight toothed profiles and phased mesh engagement.</li>
        <li><strong>Visibility &amp; Transparency:</strong> Every component can be toggled between Visible/Hidden and Opaque/Transparent from either the BOM table or the right-hand Properties Inspector.</li>
        <li><strong>CAD Section View:</strong> Enable <em>Section View</em> in the 3D toolbar for solid-capped section cuts. Choose <em>Assembly Center</em> or any shaft centerline (or click <em>Selected</em>) as the anchor, pick <code>XY</code>, <code>XZ</code>, or <code>YZ</code>, and adjust Offset, Angle, and Flip. Section View also works live while <em>Rotate</em> animation is enabled.</li>
      </ul>
    `
  },
  {
    id: 'solvers',
    title: '6. Kinematics, Shaft FEA & System Ratings',
    html: `
      <ul>
        <li><strong>Kinematic &amp; Power-Flow Solver:</strong> Solves multi-shaft speeds, torques, power splits (including 2-DOF hybrid / e-CVT architectures via Willis equations), mesh efficiency, and multi-output power sharing.</li>
        <li><strong>3D Beam Shaft FEA:</strong> Computes bending moments, shear forces, von Mises stresses, deflections, and bearing reaction forces (<em>F<sub>r</sub></em>, <em>F<sub>a</sub></em>) for every shaft. Enable the <em>FEA Shaft Overlay</em> in 2D or <em>FEA Deflection (500&times;)</em> in 3D to visualize results.</li>
        <li><strong>System Bearing Life:</strong> Computes individual and combined system <em>L</em><sub>10<em>h</em></sub> per ISO 281 using relative race speeds and reaction loads.</li>
        <li><strong>Operating States &amp; Load Spectrum:</strong> Configure clutches/brakes in Operating States to analyze multi-speed or reversible transmissions, and define ISO 6336-6 Load Spectra or Application Factor <em>K<sub>A</sub></em> in the bottom-right pane.</li>
      </ul>
    `
  },
  {
    id: 'calculators',
    title: '7. Detailed Calculators & Live Sync',
    html: `
      <ul>
        <li><strong>Launching:</strong> Double-click any gear, mesh, planetary stage, bearing, shaft, or coupling/spline (or click its Inspector button) to open its detailed engineering calculator with full project context preloaded.</li>
        <li><strong>Live Gear Mounting Sync:</strong> For fixed-axis and bevel gears, shaft diameter <em>d<sub>sh</sub></em>, bearing span <em>l</em>, offset <em>s</em>, and symmetric/cantilever mounting are automatically computed from the sketcher's 2-bearing shaft layout. Shafts with fewer than 2 or 3+ bearings display a warning until you pick a bearing pair, enter manual values, or accept ISO defaults.</li>
        <li><strong>Engineering Defaults:</strong> First-open cylindrical gears prefill ISO 286-1 JS9 center-distance tolerances, speed-based ISO 1328 quality grades, and module-scaled tooth thickness allowances; bevel gears prefill ISO 23509 Annex C proportions and ISO 17485 quality grades; bearings auto-size internal geometry (<code>Dpw</code>, <code>Dw</code>/<code>Dwe</code>, <code>Lwe</code>, <code>Z</code>, <code>&alpha;</code>) and support both Caged and Full-Complement (uncaged) validation.</li>
        <li><strong>Detailed Shaft Designer:</strong> Supports fillets, chamfers, DIN 509 undercuts, concentric through/blind bores, ISO 6411 center drills, integral gear blanks, and 2D half-section DXF export.</li>
      </ul>
    `
  },
  {
    id: 'files-reports',
    title: '8. Files, Presets & Reports',
    html: `
      <ul>
        <li><strong>Project Files (<code>.gbx</code>):</strong> JSON-based project files storing the full 2D layout, shaft/element geometry, detailed calculator payloads, operating states, and load spectra.</li>
        <li><strong>Sub-Assembly Groups (<code>.gbxgroup</code>):</strong> Export and reuse modular gearboxes or stages across projects.</li>
        <li><strong>BOM &amp; Unified Report:</strong> Export the Bill of Materials as <code>.csv</code> from the BOM tab, or click <strong>Report ↗</strong> to generate a printable multi-section engineering report (system summary, kinematics, FEA, gear &amp; bearing ratings, and BOM).</li>
      </ul>
    `
  }
];

const STANDARDS_LIST = [
  { code: 'ISO 3952', scope: 'Kinematic diagram symbols for 2D gearbox sketching' },
  { code: 'ISO 6336', scope: 'Cylindrical spur & helical gear load capacity & load spectra (Part 6)' },
  { code: 'ISO 23509 / ISO 10300', scope: 'Bevel & hypoid gear geometry and load capacity rating' },
  { code: 'ISO 281 / ISO TS 16281', scope: 'Rolling bearing dynamic load ratings & modified reference life' },
  { code: 'DIN 743', scope: 'Shaft static & fatigue load capacity analysis' },
  { code: 'DIN 6885 / DIN 5480', scope: 'Parallel keyways and involute spline joint design' },
  { code: 'ISO 286-1 / ISO 1328 / ISO 17485', scope: 'Center-distance tolerances (JS9) and cylindrical/bevel gear accuracy grades' },
  { code: 'DIN 509 / ISO 6411', scope: 'Shaft relief undercuts and center-drill specifications' }
];

function buildQuickHelpHTML() {
  return `
    <div class="help-grid">
      <section class="help-card">
        <h3>2D Sketcher Controls</h3>
        <ul class="help-list">
          <li><strong>Add Parts:</strong> Drag from the left palette onto a shaft, or click a palette item then click a shaft.</li>
          <li><strong>Move Parts &amp; Labels:</strong> Drag shafts, mounted elements, or numbered callout bubbles directly.</li>
          <li><strong>Pick Overlapping Parts:</strong> <strong>Right-click</strong> anywhere on the canvas to pick from all components under the cursor.</li>
          <li><strong>Detailed Design:</strong> <strong>Double-click</strong> any gear, mesh, planetary label, bearing, or shaft to open its detailed calculator.</li>
          <li><strong>Snap Meshes:</strong> Toggle between snapped mesh alignment and a spaced-out sketcher view.</li>
        </ul>
      </section>

      <section class="help-card">
        <h3>3D Assembly &amp; Section View</h3>
        <ul class="help-list">
          <li><strong>Orbit / Pan / Zoom:</strong> Left-drag to orbit, right-drag (or Shift-drag) to pan, scroll to zoom, double-click to reset.</li>
          <li><strong>Select in 3D:</strong> Click any gear, shaft, or bearing to highlight and inspect it.</li>
          <li><strong>Visibility &amp; Transparency:</strong> Toggle <em>Visible/Hidden</em> or <em>Opaque/Transparent</em> per part in the BOM or Inspector.</li>
          <li><strong>Section View:</strong> Enable <em>Section View</em> in the 3D bar to anchor a solid-capped cut to Assembly Center or any shaft axis, then adjust Plane, Offset, Angle, and Flip.</li>
        </ul>
      </section>

      <section class="help-card">
        <h3>Keyboard Shortcuts</h3>
        <div class="shortcut-grid">
          <div class="shortcut-row"><kbd>Ctrl</kbd> + <kbd>Z</kbd><span>Undo</span></div>
          <div class="shortcut-row"><kbd>Ctrl</kbd> + <kbd>Y</kbd><span>Redo (or Ctrl+Shift+Z)</span></div>
          <div class="shortcut-row"><kbd>Ctrl</kbd> + <kbd>S</kbd><span>Save Project (.gbx)</span></div>
          <div class="shortcut-row"><kbd>Ctrl</kbd> + <kbd>Shift</kbd> + <kbd>S</kbd><span>Save Project As</span></div>
          <div class="shortcut-row"><kbd>Ctrl</kbd> + <kbd>O</kbd><span>Open Project (.gbx)</span></div>
          <div class="shortcut-row"><kbd>Ctrl</kbd> + <kbd>N</kbd><span>New Blank Project</span></div>
          <div class="shortcut-row"><kbd>Delete</kbd><span>Delete Selected Item(s)</span></div>
          <div class="shortcut-row"><kbd>Esc</kbd><span>Cancel Placement / Close Modal</span></div>
          <div class="shortcut-row"><kbd>F1</kbd> or <kbd>?</kbd><span>Open / Close Help &amp; Manual</span></div>
        </div>
      </section>

      <section class="help-card">
        <h3>Recommended Workflow</h3>
        <ol class="help-list help-steps">
          <li><strong>Sketch Architecture:</strong> Start from a preset or add shafts, planetary stages, gears, bearings, inputs, and outputs.</li>
          <li><strong>Verify Kinematics &amp; FEA:</strong> Check the KPI strip, Results Drawer tabs, and Validation badge (bottom right).</li>
          <li><strong>Refine Components:</strong> Double-click gears, bearings, and shafts to tune tolerances, internal bearing geometry, fillets, and undercuts.</li>
          <li><strong>Set Duty Cycle:</strong> Configure Operating States (clutches) and Load Spectrum / <em>K<sub>A</sub></em>.</li>
          <li><strong>Export &amp; Report:</strong> Export BOM CSV, shaft DXF half-sections, or open the printable <strong>Report ↗</strong>.</li>
        </ol>
      </section>
    </div>
  `;
}

function buildManualTabHTML() {
  const tocItems = MANUAL_SECTIONS.map((s, idx) =>
    `<button type="button" class="manual-toc-item${idx === 0 ? ' active' : ''}" data-manual-target="${s.id}">${s.title}</button>`
  ).join('');

  const sectionsHtml = MANUAL_SECTIONS.map((s) => `
    <article class="manual-section" id="manual-sec-${s.id}" data-manual-sec="${s.id}">
      <h3>${s.title}</h3>
      ${s.html}
    </article>
  `).join('');

  return `
    <div class="manual-layout">
      <aside class="manual-toc">
        <div class="manual-toc-search-wrap">
          <input type="search" id="manual-search-input" class="manual-search-input" placeholder="Filter manual..." aria-label="Filter manual sections" />
        </div>
        <nav class="manual-toc-list" id="manual-toc-list">
          ${tocItems}
        </nav>
      </aside>
      <div class="manual-content" id="manual-content">
        ${sectionsHtml}
        <div id="manual-no-results" class="empty-state hidden">No manual sections match your search.</div>
      </div>
    </div>
  `;
}

function buildAboutTabHTML(runtimeLabel) {
  const stdRows = STANDARDS_LIST.map((s) =>
    `<tr><td class="about-std-code">${s.code}</td><td>${s.scope}</td></tr>`
  ).join('');

  return `
    <div class="about-layout">
      <div class="about-hero">
        <span class="brand-mark about-mark">GBX</span>
        <div>
          <div class="about-title">Gearbox Design Studio <span class="about-ver">v${APP_VERSION}</span></div>
          <div class="about-sub">ISO 3952 Kinematic Sketcher, 3D Toothed Assembly Viewer &amp; Integrated Transmission Engineering Suite</div>
          <div class="about-meta">Runtime: <strong>${runtimeLabel}</strong> &middot; Internal Canonical Units: <strong>SI Metric (mm, N, N&middot;m, rpm, kW)</strong></div>
        </div>
      </div>

      <section class="help-card">
        <h3>Referenced Engineering Standards</h3>
        <table class="about-std-table">
          <thead>
            <tr><th>Standard</th><th>Scope</th></tr>
          </thead>
          <tbody>${stdRows}</tbody>
        </table>
      </section>

      <section class="help-card about-disclaimer">
        <h3>Engineering Disclaimer</h3>
        <p>Gearbox Design Studio is provided as a preliminary engineering design, visualization, and calculation aid. All sizing, FEA deflection/stress estimates, gear ratings, and bearing life predictions should be independently verified against full project specifications, material certifications, manufacturing tolerances, and applicable safety codes prior to production release.</p>
      </section>
    </div>
  `;
}

/**
 * Open a clean, printable, searchable standalone User Manual in a new browser tab.
 */
export function openStandaloneManual() {
  const tocLinks = MANUAL_SECTIONS.map((s) =>
    `<a class="toc-link" href="#${s.id}">${s.title}</a>`
  ).join('');

  const bodySections = MANUAL_SECTIONS.map((s) => `
    <section class="doc-sec" id="${s.id}">
      <h2>${s.title}</h2>
      ${s.html}
    </section>
  `).join('');

  const stdRows = STANDARDS_LIST.map((s) =>
    `<tr><td><strong>${s.code}</strong></td><td>${s.scope}</td></tr>`
  ).join('');

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Gearbox Design Studio — User Manual (v${APP_VERSION})</title>
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      font-family: 'Roboto', 'Segoe UI', system-ui, -apple-system, sans-serif;
      color: #1b1f26;
      background: #e2e6eb;
      line-height: 1.55;
      font-size: 14px;
    }
    .doc-header {
      position: sticky;
      top: 0;
      z-index: 10;
      background: #1b1f26;
      color: #f8fafc;
      padding: 12px 24px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 16px;
      border-bottom: 3px solid #ff800d;
    }
    .doc-brand { display: flex; align-items: center; gap: 10px; }
    .mark {
      background: #ff800d;
      color: #141517;
      font-weight: 800;
      font-size: 12px;
      padding: 4px 7px;
      border-radius: 3px;
      font-family: ui-monospace, Consolas, monospace;
    }
    .doc-title { font-weight: 700; font-size: 15px; }
    .doc-sub { font-size: 11.5px; color: #cbd5e1; }
    .doc-actions { display: flex; align-items: center; gap: 10px; }
    .doc-search {
      padding: 6px 10px;
      border-radius: 4px;
      border: 1px solid #475569;
      background: #0f172a;
      color: #f8fafc;
      font-size: 12.5px;
      width: 220px;
    }
    .print-btn {
      padding: 6px 12px;
      border-radius: 4px;
      border: 1px solid #ff800d;
      background: #ff800d;
      color: #141517;
      font-weight: 700;
      font-size: 12.5px;
      cursor: pointer;
    }
    .print-btn:hover { background: #e87000; }
    .doc-shell {
      max-width: 1120px;
      margin: 22px auto 48px;
      padding: 0 20px;
      display: grid;
      grid-template-columns: 250px minmax(0, 1fr);
      gap: 22px;
      align-items: start;
    }
    .toc {
      position: sticky;
      top: 76px;
      background: #f4f6f8;
      border: 1px solid #aab2bd;
      border-radius: 6px;
      padding: 14px;
    }
    .toc-title {
      font-size: 11px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.05em;
      color: #4b5563;
      margin-bottom: 8px;
    }
    .toc-link {
      display: block;
      padding: 5px 8px;
      border-radius: 4px;
      color: #1b1f26;
      text-decoration: none;
      font-size: 12.5px;
      margin-bottom: 2px;
    }
    .toc-link:hover { background: #dde2e8; color: #b34d00; }
    .doc-main {
      background: #ffffff;
      border: 1px solid #aab2bd;
      border-radius: 6px;
      padding: 26px 32px;
      box-shadow: 0 2px 10px rgba(0, 0, 0, 0.06);
    }
    .doc-sec {
      padding-bottom: 20px;
      margin-bottom: 22px;
      border-bottom: 1px solid #e2e8f0;
      scroll-margin-top: 76px;
    }
    .doc-sec:last-child { border-bottom: none; margin-bottom: 0; padding-bottom: 0; }
    .doc-sec h2 {
      font-size: 17px;
      color: #1b1f26;
      margin-bottom: 10px;
      padding-left: 10px;
      border-left: 3px solid #ff800d;
    }
    .doc-sec p { margin-bottom: 10px; color: #334155; }
    .doc-sec ul { padding-left: 20px; display: flex; flex-direction: column; gap: 7px; color: #334155; }
    code {
      font-family: ui-monospace, Consolas, monospace;
      font-size: 12px;
      background: #f1f5f9;
      border: 1px solid #cbd5e1;
      border-radius: 3px;
      padding: 1px 4px;
    }
    table { width: 100%; border-collapse: collapse; margin-top: 8px; font-size: 13px; }
    th, td { text-align: left; padding: 7px 10px; border-bottom: 1px solid #e2e8f0; }
    th { background: #f8fafc; font-size: 11.5px; text-transform: uppercase; color: #475569; }
    .hidden { display: none !important; }
    @media (max-width: 820px) {
      .doc-shell { grid-template-columns: 1fr; }
      .toc { position: static; }
    }
    @media print {
      body { background: #ffffff; }
      .doc-header, .toc { display: none !important; }
      .doc-shell { display: block; max-width: none; margin: 0; padding: 0; }
      .doc-main { border: none; box-shadow: none; padding: 0; }
    }
  </style>
</head>
<body>
  <header class="doc-header">
    <div class="doc-brand">
      <span class="mark">GBX</span>
      <div>
        <div class="doc-title">Gearbox Design Studio — User Manual</div>
        <div class="doc-sub">Version ${APP_VERSION} &middot; ISO 3952 Sketcher, 3D Assembly &amp; Integrated Transmission Calculators</div>
      </div>
    </div>
    <div class="doc-actions">
      <input type="search" id="standalone-search" class="doc-search" placeholder="Filter sections..." />
      <button type="button" class="print-btn" onclick="window.print()">Print / Save PDF</button>
    </div>
  </header>
  <div class="doc-shell">
    <aside class="toc">
      <div class="toc-title">Contents</div>
      ${tocLinks}
      <a class="toc-link" href="#standards">9. Referenced Standards</a>
    </aside>
    <main class="doc-main">
      ${bodySections}
      <section class="doc-sec" id="standards">
        <h2>9. Referenced Engineering Standards</h2>
        <table>
          <thead><tr><th>Standard</th><th>Scope</th></tr></thead>
          <tbody>${stdRows}</tbody>
        </table>
      </section>
    </main>
  </div>
  <script>
    const input = document.getElementById('standalone-search');
    const sections = Array.from(document.querySelectorAll('.doc-sec'));
    input.addEventListener('input', () => {
      const q = input.value.trim().toLowerCase();
      sections.forEach((sec) => {
        const match = !q || sec.textContent.toLowerCase().includes(q);
        sec.classList.toggle('hidden', !match);
      });
    });
  </script>
</body>
</html>`;

  const win = window.open('', '_blank');
  if (!win) return false;
  win.document.open();
  win.document.write(html);
  win.document.close();
  return true;
}

/**
 * Create and manage the tabbed Help / Manual / About modal.
 */
export function createHelpModal({ runtimeLabel = 'Web Browser', onNotify = null } = {}) {
  let activeTab = 'help';
  let overlay = null;

  function ensureMounted() {
    if (overlay) return overlay;

    overlay = document.createElement('div');
    overlay.id = 'help-modal-overlay';
    overlay.className = 'help-modal-overlay hidden';
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.setAttribute('aria-labelledby', 'help-modal-title');

    overlay.innerHTML = `
      <div class="help-modal">
        <div class="help-modal-header">
          <div class="help-modal-title-group">
            <span class="brand-mark">GBX</span>
            <h2 id="help-modal-title" class="help-modal-title">Help, User Manual &amp; About</h2>
          </div>
          <div class="help-modal-tabs" role="tablist">
            <button type="button" class="help-tab-btn active" role="tab" data-help-tab="help" aria-selected="true">Quick Help</button>
            <button type="button" class="help-tab-btn" role="tab" data-help-tab="manual" aria-selected="false">Manual</button>
            <button type="button" class="help-tab-btn" role="tab" data-help-tab="about" aria-selected="false">About</button>
          </div>
          <div class="help-modal-actions">
            <button type="button" id="btn-open-manual-tab" class="btn btn-xs" title="Open the full printable User Manual in a new tab">Open Manual in New Tab ↗</button>
            <button type="button" id="btn-close-help-modal" class="btn btn-icon help-close-btn" title="Close (Esc)" aria-label="Close">&times;</button>
          </div>
        </div>
        <div class="help-modal-body">
          <div class="help-tab-pane" data-help-pane="help">${buildQuickHelpHTML()}</div>
          <div class="help-tab-pane hidden" data-help-pane="manual">${buildManualTabHTML()}</div>
          <div class="help-tab-pane hidden" data-help-pane="about">${buildAboutTabHTML(runtimeLabel)}</div>
        </div>
      </div>
    `;

    document.body.appendChild(overlay);

    // Backdrop click closes
    overlay.addEventListener('click', (e) => {
      if (e.target === overlay) close();
    });

    // Close button
    overlay.querySelector('#btn-close-help-modal').addEventListener('click', close);

    // Open Manual in New Tab
    overlay.querySelector('#btn-open-manual-tab').addEventListener('click', () => {
      const ok = openStandaloneManual();
      if (!ok && onNotify) {
        onNotify('Popup blocked — allow popups for this site to open the standalone manual tab.');
      }
    });

    // Tab switching
    overlay.querySelectorAll('[data-help-tab]').forEach((btn) => {
      btn.addEventListener('click', () => setTab(btn.dataset.helpTab));
    });

    // Manual TOC navigation
    const tocList = overlay.querySelector('#manual-toc-list');
    const manualContent = overlay.querySelector('#manual-content');
    const searchInput = overlay.querySelector('#manual-search-input');
    const noResults = overlay.querySelector('#manual-no-results');

    tocList.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-manual-target]');
      if (!btn) return;
      const targetId = btn.dataset.manualTarget;
      const sec = manualContent.querySelector(`#manual-sec-${targetId}`);
      if (sec) {
        sec.scrollIntoView({ behavior: 'smooth', block: 'start' });
        tocList.querySelectorAll('.manual-toc-item').forEach((b) =>
          b.classList.toggle('active', b === btn)
        );
      }
    });

    // Manual filter search
    searchInput.addEventListener('input', () => {
      const q = searchInput.value.trim().toLowerCase();
      let visibleCount = 0;
      manualContent.querySelectorAll('.manual-section').forEach((sec) => {
        const match = !q || sec.textContent.toLowerCase().includes(q);
        sec.classList.toggle('hidden', !match);
        const tocBtn = tocList.querySelector(`[data-manual-target="${sec.dataset.manualSec}"]`);
        if (tocBtn) tocBtn.classList.toggle('hidden', !match);
        if (match) visibleCount++;
      });
      noResults.classList.toggle('hidden', visibleCount > 0);
    });

    return overlay;
  }

  function setTab(tab) {
    activeTab = tab;
    const el = ensureMounted();
    el.querySelectorAll('[data-help-tab]').forEach((btn) => {
      const isActive = btn.dataset.helpTab === tab;
      btn.classList.toggle('active', isActive);
      btn.setAttribute('aria-selected', isActive ? 'true' : 'false');
    });
    el.querySelectorAll('[data-help-pane]').forEach((pane) => {
      pane.classList.toggle('hidden', pane.dataset.helpPane !== tab);
    });
  }

  function open(tab) {
    const el = ensureMounted();
    setTab(tab || activeTab);
    el.classList.remove('hidden');
  }

  function close() {
    if (overlay) overlay.classList.add('hidden');
  }

  function isOpen() {
    return !!(overlay && !overlay.classList.contains('hidden'));
  }

  function toggle(tab) {
    if (isOpen()) close();
    else open(tab);
  }

  return { open, close, isOpen, toggle };
}
