/**
 * main.js — Gearbox Design Studio Bootstrap (Phase 1).
 */

import { GearboxStore } from './model/store.js';
import { PRESET_LIST } from './model/presets.js';
import {
  createBlankProject,
  createShaft,
  createElement,
  createMesh,
  createPlanetaryStage,
  nextId
} from './model/schema.js';
import { GearboxSketcher2D } from './sketcher/canvas2d.js';
import { renderPalette, setActivePaletteItem } from './sketcher/palette.js';
import { findAutoMeshCandidate } from './sketcher/snapping.js';
import { renderInspector } from './ui/inspector.js';
import { renderOperatingStatesPanel } from './ui/operating-states-panel.js';
import { renderLoadSpectrumPanel } from './ui/load-spectrum-panel.js';
import { renderKPIStrip, renderResultsPanel } from './ui/results-panel.js';
import {
  getRuntimeLabel,
  saveProjectFile,
  openProjectFile,
  clearCurrentFileHandle,
  openGroupFile
} from './platform/platform.js';
import { ChildWindowManager } from './bridge/child-manager.js';
import { GearboxAssembly3D } from './view3d/assembly3d.js';
import { openGearboxReport } from './report/system-report.js';

document.addEventListener('DOMContentLoaded', () => {
  const store = new GearboxStore('helical-2stage');
  let activeResultsTab = 'shafts';

  // DOM refs
  const presetSelect = document.getElementById('preset-select');
  const projectNameInput = document.getElementById('project-name');
  const standaloneSelect = document.getElementById('standalone-select');
  const unitSelect = document.getElementById('unit-select');
  const btnUndo = document.getElementById('btn-undo');
  const btnRedo = document.getElementById('btn-redo');
  const btnNew = document.getElementById('btn-new');
  const btnSave = document.getElementById('btn-save');
  const btnSaveAs = document.getElementById('btn-save-as');
  const btnOpen = document.getElementById('btn-open');
  const btnReport = document.getElementById('btn-report');
  const runtimeBadge = document.getElementById('runtime-badge');
  const paletteList = document.getElementById('palette-list');
  const viewportArea = document.getElementById('viewport-area');
  const canvasWrapper = document.getElementById('canvas-wrapper');
  const split2d3d = document.getElementById('splitter-2d3d');
  const view3dWrapper = document.getElementById('view3d-wrapper');
  const view3dHost = document.getElementById('view3d-host');
  const canvasHint = document.getElementById('canvas-hint');
  const legendEl = document.getElementById('sketcher-legend');
  const svgEl = document.getElementById('sketcher-svg');

  let view3d = null;
  let currentViewMode = '2d';
  const kpiStrip = document.getElementById('kpi-strip');
  const resultsBody = document.getElementById('results-body');
  const validationBadge = document.getElementById('validation-badge');
  const inspectorTitle = document.getElementById('inspector-title');
  const inspectorBody = document.getElementById('inspector-body');
  const operatingStatesBody = document.getElementById('operating-states-body');
  const loadSpectrumBody = document.getElementById('load-spectrum-body');
  const loadSpectrumPane = document.getElementById('load-spectrum-pane');
  const toastEl = document.getElementById('toast');

  runtimeBadge.textContent = getRuntimeLabel();

  // Populate presets
  presetSelect.innerHTML = PRESET_LIST.map((p) =>
    `<option value="${p.id}">${p.name} (${p.tag})</option>`
  ).join('');

  let toastTimer = null;
  function showToast(msg, durationMs = 3600) {
    toastEl.textContent = msg;
    toastEl.classList.remove('hidden');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.add('hidden'), durationMs);
  }

  const childManager = new ChildWindowManager(store, {
    onNotify: (msg) => showToast(msg)
  });

  function handleOpenDetailed({ kind, item }) {
    childManager.openForTarget({ kind, item });
  }

  function handleDropElement(paletteType, shaftId, z) {
    store.commit((proj) => {
      let el;
      if (paletteType === 'tapered_bearing') {
        el = createElement('bearing', {
          name: 'Tapered Roller Brg',
          shaftId,
          z,
          bearingType: 'tapered_roller',
          arrangement: 'locating',
          contactDir: 1
        });
      } else if (paletteType === 'power_input') {
        // Inherit existing shaft speed & direction so added motors start kinematically compatible
        const existingSr = store.kinematics.shaftsById.get(shaftId);
        const inheritOverrides = existingSr?.solved && Math.abs(existingSr.speedRPM) > 1e-6
          ? {
            speedRPM: Math.round(Math.abs(existingSr.speedRPM) * 10) / 10,
            direction: existingSr.speedRPM < 0 ? -1 : 1
          }
          : {};
        const motorNum = proj.elements.filter((e) => e.type === 'power_input').length + 1;
        el = createElement('power_input', {
          name: `Motor Input ${motorNum}`,
          shaftId,
          z,
          ...inheritOverrides
        });
      } else if (paletteType === 'power_output') {
        const existingOuts = proj.elements.filter((e) => e.type === 'power_output');
        const outNum = existingOuts.length + 1;
        // Rebalance default splits evenly when dropping an additional output
        const newEvenPct = Math.round((100 / outNum) * 10) / 10;
        let used = 0;
        existingOuts.forEach((o) => {
          o.powerSplitPct = newEvenPct;
          o.loadShare = newEvenPct / 100;
          used += newEvenPct;
        });
        const remPct = Math.round((100 - used) * 10) / 10;
        el = createElement('power_output', {
          name: `Load Output ${outNum}`,
          shaftId,
          z,
          powerSplitPct: remPct,
          loadShare: remPct / 100
        });
      } else {
        el = createElement(paletteType, { shaftId, z });
      }
      proj.elements.push(el);

      const shaftsById = new Map(proj.shafts.map((s) => [s.id, s]));
      const partner = findAutoMeshCandidate(proj, el, shaftsById);
      if (partner) {
        const mesh = createMesh({
          name: `${el.name} / ${partner.name}`,
          meshType: el.type === 'bevel_gear' ? 'bevel' : 'cylindrical',
          gear1Id: partner.id,
          gear2Id: el.id
        });
        proj.meshes.push(mesh);
        el.meshId = mesh.id;
        partner.meshId = mesh.id;
        showToast(`Auto-linked mesh: ${mesh.name}`);
      } else {
        showToast(`Added ${el.name} at z=${z} mm`);
      }

      store.selection = { kind: 'element', id: el.id };
    });
  }

  function renderLegend(entries) {
    const sel = store.selection;
    legendEl.innerHTML = `
      <div class="legend-head">
        <span>Drawing Legend</span>
        <span style="font-weight:500;color:#4b5563;">${entries.length} items</span>
      </div>
      <div class="legend-list">
        ${entries.map((it) => {
          const isSel = store.isSelected(it.kind, it.id);
          return `
            <div class="legend-row ${isSel ? 'is-selected' : ''}" data-leg-kind="${it.kind}" data-leg-id="${it.id}" title="Click to select · Double-click for detailed design">
              <span class="legend-bubble ${it.badgeCls}">${it.code}</span>
              <div style="min-width:0;">
                <div class="legend-desc">${it.name}</div>
                <div class="legend-meta">${it.meta}</div>
              </div>
            </div>
          `;
        }).join('')}
      </div>
    `;

    legendEl.querySelectorAll('.legend-row').forEach((row) => {
      row.addEventListener('click', () => {
        store.setSelection({ kind: row.dataset.legKind, id: row.dataset.legId });
      });
      row.addEventListener('dblclick', () => {
        const k = row.dataset.legKind;
        const id = row.dataset.legId;
        const proj = store.project;
        const item = k === 'shaft' ? proj.shafts.find((s) => s.id === id)
          : k === 'mesh' ? proj.meshes.find((m) => m.id === id)
          : k === 'planetary' ? proj.planetaryStages.find((p) => p.id === id)
          : proj.elements.find((e) => e.id === id);
        if (item) handleOpenDetailed({ kind: k, item });
      });
    });
  }

  // Initialize 2D Sketcher
  const sketcher = new GearboxSketcher2D(svgEl, canvasWrapper, store, {
    onDropElement: handleDropElement,
    onOpenDetailed: handleOpenDetailed,
    onLegendUpdate: renderLegend,
    onPlaceModeChange: (activeType) => {
      setActivePaletteItem(paletteList, activeType);
      if (activeType) {
        canvasHint.textContent = `PLACE MODE (${activeType.replace(/_/g, ' ')}): Click on any shaft to place · Hold Shift to place multiple · Press Esc to cancel`;
      } else {
        canvasHint.textContent = 'Drag or click palette item → click shaft to place · Drag any label to move it · Drag elements along shaft · Scroll to zoom';
      }
    }
  });

  // Render ISO 3952 drag-and-drop + click-to-place palette
  renderPalette(paletteList, {
    onSelectPlaceMode: (type) => sketcher.setPlaceMode(type)
  });

  function syncUI() {
    projectNameInput.value = store.project.meta?.name || '';
    unitSelect.value = store.project.meta?.unitSystem || 'metric';
    btnUndo.disabled = !store.canUndo();
    btnRedo.disabled = !store.canRedo();

    sketcher.render();
    if (view3d && currentViewMode !== '2d') {
      view3d.rebuild();
    }
    renderKPIStrip(kpiStrip, store);
    renderResultsPanel(resultsBody, validationBadge, activeResultsTab, store, { onOpenDetailed: handleOpenDetailed });
    renderInspector(inspectorBody, inspectorTitle, store, { onOpenDetailed: handleOpenDetailed });
    renderOperatingStatesPanel(operatingStatesBody, store, { onNotify: showToast });
    renderLoadSpectrumPanel(loadSpectrumBody, store, { onNotify: showToast });
    childManager.pushLoadsToOpenChildren();
  }

  store.subscribe(syncUI);
  syncUI();
  requestAnimationFrame(() => sketcher.fitToView());

  // Topbar bindings
  presetSelect.addEventListener('change', () => {
    clearCurrentFileHandle();
    store.loadPreset(presetSelect.value);
    requestAnimationFrame(() => {
      sketcher.fitToView();
      if (view3d && currentViewMode !== '2d') view3d.fitCamera();
    });
    showToast(`Loaded preset: ${store.project.meta.name}`);
  });

  btnReport.addEventListener('click', () => {
    openGearboxReport(store, svgEl);
  });

  // 2D / Split / 3D Viewport Mode Switcher
  document.querySelectorAll('[data-view-mode]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const mode = btn.dataset.viewMode;
      currentViewMode = mode;
      document.querySelectorAll('[data-view-mode]').forEach((b) => b.classList.toggle('active', b === btn));
      viewportArea.classList.toggle('mode-split', mode === 'split');
      canvasWrapper.classList.toggle('hidden', mode === '3d');
      split2d3d.classList.toggle('hidden', mode !== 'split');
      view3dWrapper.classList.toggle('hidden', mode === '2d');
      if (mode !== 'split') {
        canvasWrapper.style.flexBasis = '';
      } else {
        const savedPct = Number(localStorage.getItem('gbx_split_2d_pct'));
        if (savedPct >= 20 && savedPct <= 80) canvasWrapper.style.flexBasis = `${savedPct}%`;
      }

      if (mode !== '2d') {
        if (!view3d) {
          view3d = new GearboxAssembly3D(view3dHost, store, { onOpenDetailed: handleOpenDetailed });
        } else {
          view3d.rebuild();
          view3d.resize();
          view3d.fitCamera();
        }
      }
      if (mode !== '3d') {
        requestAnimationFrame(() => sketcher.fitToView());
      }
    });
  });

  document.getElementById('chk-3d-animate').addEventListener('change', (e) => {
    if (view3d) view3d.animateRotation = e.target.checked;
  });
  document.getElementById('chk-3d-defl').addEventListener('change', (e) => {
    if (view3d) {
      view3d.showDeflection = e.target.checked;
      view3d.rebuild();
    }
  });

  projectNameInput.addEventListener('change', () => {
    store.commit((proj) => {
      proj.meta = proj.meta || {};
      proj.meta.name = projectNameInput.value.trim() || 'Untitled Gearbox';
    });
  });

  unitSelect.addEventListener('change', () => {
    store.commit((proj) => {
      proj.meta = proj.meta || {};
      proj.meta.unitSystem = unitSelect.value;
    }, { recordHistory: false });
  });

  standaloneSelect.addEventListener('change', () => {
    const calcType = standaloneSelect.value;
    if (calcType) {
      childManager.openStandalone(calcType);
      standaloneSelect.value = '';
    }
  });

  btnUndo.addEventListener('click', () => store.undo());
  btnRedo.addEventListener('click', () => store.redo());

  async function handleNewProject() {
    if (!confirm('Start a new blank gearbox project? Any unsaved changes to the current project will be lost.')) return;
    clearCurrentFileHandle();
    const u = store.project.meta?.unitSystem || 'metric';
    store.loadProject(createBlankProject(u));
    requestAnimationFrame(() => {
      sketcher.fitToView();
      if (view3d && currentViewMode !== '2d') view3d.fitCamera();
    });
    showToast('Started new blank gearbox project');
  }

  async function handleSaveProject(forceSaveAs = false) {
    const safeName = (store.project.meta?.name || 'gearbox').replace(/[^a-z0-9_-]+/gi, '_').toLowerCase();
    const res = await saveProjectFile(store.toJSON(), `${safeName}.gbx`, { forceSaveAs });
    if (!res.cancelled) showToast(`Saved ${res.fileName}`);
  }

  async function handleOpenProject() {
    const res = await openProjectFile();
    if (res.cancelled || !res.text) return;
    try {
      const parsed = JSON.parse(res.text);
      store.loadProject(parsed);
      requestAnimationFrame(() => {
        sketcher.fitToView();
        if (view3d && currentViewMode !== '2d') view3d.fitCamera();
      });
      showToast(`Loaded ${res.fileName}`);
    } catch (err) {
      showToast(`Failed to parse .gbx file: ${err.message}`);
    }
  }

  btnNew.addEventListener('click', handleNewProject);
  btnSave.addEventListener('click', () => handleSaveProject(false));
  btnSaveAs.addEventListener('click', () => handleSaveProject(true));
  btnOpen.addEventListener('click', handleOpenProject);

  // Add structure buttons
  document.getElementById('btn-add-shaft').addEventListener('click', () => {
    store.commit((proj) => {
      const idx = proj.shafts.length + 1;
      const maxY = proj.shafts.reduce((m, s) => Math.max(m, s.y), 120);
      const s = createShaft({ name: `Shaft S${idx}`, orientation: 'horizontal', x: 140, y: maxY + 145, length: 260 });
      proj.shafts.push(s);
      store.selection = { kind: 'shaft', id: s.id };
    });
    sketcher.fitToView();
  });

  document.getElementById('btn-add-bevel-shaft').addEventListener('click', () => {
    store.commit((proj) => {
      const idx = proj.shafts.length + 1;
      const s = createShaft({ name: `Bevel Shaft S${idx}`, orientation: 'vertical', x: 220, y: 40, length: 200 });
      proj.shafts.push(s);
      store.selection = { kind: 'shaft', id: s.id };
    });
    sketcher.fitToView();
  });

  document.getElementById('btn-add-planetary').addEventListener('click', () => {
    store.commit((proj) => {
      const baseY = proj.shafts.reduce((m, s) => Math.max(m, s.y), 100) + 190;
      const sunId = nextId('sh_sun');
      const pinId = nextId('sh_pin');
      const ringId = nextId('sh_ring');
      const carId = nextId('sh_car');

      const sSun = createShaft({ id: sunId, name: 'Sun Shaft', role: 'coaxial_sun', x: 100, y: baseY, length: 180 });
      const sPin = createShaft({ id: pinId, name: 'Planet Pin (×3)', role: 'planet_pin', x: 205, y: baseY - 88, length: 95 });
      const sRing = createShaft({ id: ringId, name: 'Ring Gear Housing', role: 'coaxial_ring', x: 215, y: baseY - 165, length: 80 });
      const sCar = createShaft({ id: carId, name: 'Carrier Shaft', role: 'coaxial_carrier', x: 300, y: baseY, length: 180 });

      const gSun = createElement('cylindrical_gear', { name: 'Sun Zs', shaftId: sunId, z: 150, gearRole: 'sun', teeth: 24, module: 3.0, helixAngle: 10, hand: 'RH' });
      const gPin = createElement('cylindrical_gear', { name: 'Planet Zp', shaftId: pinId, z: 45, gearRole: 'planet', teeth: 36, module: 3.0, helixAngle: 10, hand: 'LH' });
      const gRing = createElement('cylindrical_gear', { name: 'Ring Zr', shaftId: ringId, z: 35, gearRole: 'ring', teeth: 96, module: 3.0, helixAngle: 10, hand: 'LH' });
      const gnd = createElement('ground_mount', { name: 'Ring Ground', shaftId: ringId, z: 68 });

      const stage = createPlanetaryStage({
        name: `Planetary Stage ${proj.planetaryStages.length + 1}`,
        sunElementId: gSun.id,
        planetElementId: gPin.id,
        ringElementId: gRing.id,
        sunShaftId: sunId,
        carrierShaftId: carId,
        ringShaftId: ringId,
        planetPinShaftId: pinId,
        numPlanets: 3,
        fixedMember: 'ring'
      });

      proj.shafts.push(sSun, sPin, sRing, sCar);
      proj.elements.push(gSun, gPin, gRing, gnd);
      proj.planetaryStages.push(stage);
      store.selection = { kind: 'planetary', id: stage.id };
    });
    sketcher.fitToView();
    showToast('Added Planetary Stage (24 / 36 / 96, 3 planets)');
  });

  document.getElementById('btn-insert-group')?.addEventListener('click', async () => {
    const res = await openGroupFile();
    if (res.cancelled || !res.text) return;
    try {
      const grp = store.insertGroupJSON(res.text);
      requestAnimationFrame(() => {
        sketcher.fitToView();
        if (view3d && currentViewMode !== '2d') view3d.fitCamera();
      });
      showToast(`Inserted locked group "${grp.name}" — drag to position or click Ungroup to edit`);
    } catch (err) {
      showToast(`Failed to insert group: ${err.message}`);
    }
  });

  // Viewport controls
  document.getElementById('btn-fit').addEventListener('click', () => sketcher.fitToView());
  document.getElementById('btn-zoom-in').addEventListener('click', () => sketcher.zoomBy(0.84));
  document.getElementById('btn-zoom-out').addEventListener('click', () => sketcher.zoomBy(1.18));
  document.getElementById('btn-toggle-grid').addEventListener('click', (e) => {
    sketcher.showGrid = !sketcher.showGrid;
    e.currentTarget.classList.toggle('active', sketcher.showGrid);
    sketcher.render();
  });
  document.getElementById('chk-kin-overlay').addEventListener('change', (e) => {
    sketcher.showKinematicsOverlay = e.target.checked;
    sketcher.render();
  });

  document.getElementById('chk-show-legend').addEventListener('change', (e) => {
    legendEl.classList.toggle('hidden', !e.target.checked);
  });

  const feaOverlaySelect = document.getElementById('fea-overlay-select');
  feaOverlaySelect.addEventListener('change', () => {
    sketcher.diagramOverlay = feaOverlaySelect.value;
    sketcher.render();
  });

  const labelScaleInput = document.getElementById('global-label-scale');
  const labelScaleVal = document.getElementById('global-label-scale-val');
  labelScaleInput.addEventListener('input', () => {
    const val = Number(labelScaleInput.value);
    labelScaleVal.textContent = `${Math.round(val * 100)}%`;
    sketcher.setGlobalLabelScale(val);
  });

  // Results drawer tabs & collapse
  document.querySelectorAll('[data-res-tab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('[data-res-tab]').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      activeResultsTab = btn.dataset.resTab;
      renderResultsPanel(resultsBody, validationBadge, activeResultsTab, store, { onOpenDetailed: handleOpenDetailed });
    });
  });

  const drawer = document.getElementById('results-drawer');
  document.getElementById('btn-toggle-drawer').addEventListener('click', (e) => {
    drawer.classList.toggle('collapsed');
    e.currentTarget.textContent = drawer.classList.contains('collapsed') ? '▴' : '▾';
  });

  document.getElementById('btn-toggle-ls-pane').addEventListener('click', (e) => {
    loadSpectrumPane.classList.toggle('collapsed');
    e.currentTarget.textContent = loadSpectrumPane.classList.contains('collapsed') ? '▴' : '▾';
  });

  // Draggable Panel Splitters (Left, Right, Bottom, Right-Vertical) with localStorage persistence
  const leftPanel = document.getElementById('sidebar-left');
  const rightPanel = document.getElementById('sidebar-right');
  const splitLeft = document.getElementById('splitter-left');
  const splitRight = document.getElementById('splitter-right');
  const splitBottom = document.getElementById('splitter-bottom');
  const splitRightV = document.getElementById('splitter-right-v');

  const savedLeftW = Number(localStorage.getItem('gbx_panel_left_w'));
  const savedRightW = Number(localStorage.getItem('gbx_panel_right_w'));
  const savedBottomH = Number(localStorage.getItem('gbx_panel_bottom_h'));
  const savedRightBottomH = Number(localStorage.getItem('gbx_panel_right_bottom_h'));
  if (savedLeftW >= 150 && savedLeftW <= 460) leftPanel.style.width = `${savedLeftW}px`;
  if (savedRightW >= 200 && savedRightW <= 560) rightPanel.style.width = `${savedRightW}px`;
  if (savedBottomH >= 90 && savedBottomH <= 560) drawer.style.height = `${savedBottomH}px`;
  if (savedRightBottomH >= 110 && savedRightBottomH <= 520) loadSpectrumPane.style.height = `${savedRightBottomH}px`;

  function wireSplitter(handle, { axis, targetEl, onDrag, onEnd }) {
    handle.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      handle.classList.add('is-dragging');
      handle.setPointerCapture(e.pointerId);
      const startX = e.clientX;
      const startY = e.clientY;
      const initRect = (targetEl || (axis === 'h' ? drawer : (handle === splitLeft ? leftPanel : rightPanel))).getBoundingClientRect();

      const onMove = (ev) => onDrag(ev.clientX - startX, ev.clientY - startY, initRect);
      const onUp = () => {
        handle.classList.remove('is-dragging');
        handle.removeEventListener('pointermove', onMove);
        handle.removeEventListener('pointerup', onUp);
        handle.removeEventListener('pointercancel', onUp);
        if (onEnd) onEnd();
      };
      handle.addEventListener('pointermove', onMove);
      handle.addEventListener('pointerup', onUp);
      handle.addEventListener('pointercancel', onUp);
    });
  }

  wireSplitter(splitLeft, {
    axis: 'v',
    targetEl: leftPanel,
    onDrag: (dx, _dy, rect) => {
      const w = Math.max(150, Math.min(460, Math.round(rect.width + dx)));
      leftPanel.style.width = `${w}px`;
    },
    onEnd: () => localStorage.setItem('gbx_panel_left_w', String(parseInt(leftPanel.style.width, 10) || 230))
  });

  wireSplitter(splitRight, {
    axis: 'v',
    targetEl: rightPanel,
    onDrag: (dx, _dy, rect) => {
      const w = Math.max(200, Math.min(560, Math.round(rect.width - dx)));
      rightPanel.style.width = `${w}px`;
    },
    onEnd: () => localStorage.setItem('gbx_panel_right_w', String(parseInt(rightPanel.style.width, 10) || 315))
  });

  wireSplitter(splitBottom, {
    axis: 'h',
    targetEl: drawer,
    onDrag: (_dx, dy, rect) => {
      if (drawer.classList.contains('collapsed')) {
        drawer.classList.remove('collapsed');
        document.getElementById('btn-toggle-drawer').textContent = '▾';
      }
      const h = Math.max(90, Math.min(560, Math.round(rect.height - dy)));
      drawer.style.height = `${h}px`;
    },
    onEnd: () => localStorage.setItem('gbx_panel_bottom_h', String(parseInt(drawer.style.height, 10) || 205))
  });

  wireSplitter(splitRightV, {
    axis: 'h',
    targetEl: loadSpectrumPane,
    onDrag: (_dx, dy, rect) => {
      if (loadSpectrumPane.classList.contains('collapsed')) {
        loadSpectrumPane.classList.remove('collapsed');
        document.getElementById('btn-toggle-ls-pane').textContent = '▾';
      }
      const h = Math.max(110, Math.min(520, Math.round(rect.height - dy)));
      loadSpectrumPane.style.height = `${h}px`;
    },
    onEnd: () => localStorage.setItem('gbx_panel_right_bottom_h', String(parseInt(loadSpectrumPane.style.height, 10) || 245))
  });

  // Draggable 2D / 3D Split Resize Handle
  split2d3d.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    split2d3d.classList.add('is-dragging');
    split2d3d.setPointerCapture(e.pointerId);
    const totalW = Math.max(200, viewportArea.getBoundingClientRect().width);
    const initLeftW = canvasWrapper.getBoundingClientRect().width;
    const startX = e.clientX;

    const onMove = (ev) => {
      const pct = Math.max(20, Math.min(80, ((initLeftW + (ev.clientX - startX)) / totalW) * 100));
      canvasWrapper.style.flexBasis = `${pct.toFixed(1)}%`;
      if (view3d) view3d.resize();
    };
    const onUp = () => {
      split2d3d.classList.remove('is-dragging');
      split2d3d.removeEventListener('pointermove', onMove);
      split2d3d.removeEventListener('pointerup', onUp);
      split2d3d.removeEventListener('pointercancel', onUp);
      localStorage.setItem('gbx_split_2d_pct', String(parseFloat(canvasWrapper.style.flexBasis) || 50));
    };
    split2d3d.addEventListener('pointermove', onMove);
    split2d3d.addEventListener('pointerup', onUp);
    split2d3d.addEventListener('pointercancel', onUp);
  });

  // Keyboard shortcuts
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && sketcher.placeModeType) {
      sketcher.setPlaceMode(null);
      return;
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
      e.preventDefault();
      handleSaveProject(e.shiftKey);
      return;
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'o') {
      e.preventDefault();
      handleOpenProject();
      return;
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'n') {
      e.preventDefault();
      handleNewProject();
      return;
    }
    if (e.target.matches('input, select, textarea')) return;
    if (e.key === 'Delete' || e.key === 'Backspace') {
      if (store.selection?.kind === 'group') {
        e.preventDefault();
        store.deleteGroup(store.selection.id);
      } else if (store.multiSelection.length > 0) {
        e.preventDefault();
        store.deleteSelection();
      }
      return;
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
      e.preventDefault();
      if (e.shiftKey) store.redo();
      else store.undo();
    } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
      e.preventDefault();
      store.redo();
    }
  });
});
