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
  getShaftTotalLength,
  getShaftSegmentAt,
  getShaftAngle2D,
  getPitchDiameter,
  areShaftsCoaxial,
  reorderItemDrawOrder,
  nextId
} from './model/schema.js';
import { getElement2DBox } from './sketcher/layout.js';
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
import { createHelpModal } from './ui/help-modal.js';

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
  const btnSnapMeshes = document.getElementById('btn-snap-meshes');
  const btnNew = document.getElementById('btn-new');
  const btnSave = document.getElementById('btn-save');
  const btnSaveAs = document.getElementById('btn-save-as');
  const btnOpen = document.getElementById('btn-open');
  const btnReport = document.getElementById('btn-report');
  const btnHelp = document.getElementById('btn-help');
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

  const runtimeLabel = getRuntimeLabel();
  runtimeBadge.textContent = runtimeLabel;

  const helpModal = createHelpModal({
    runtimeLabel,
    onNotify: (msg) => showToast(msg)
  });
  if (btnHelp) {
    btnHelp.addEventListener('click', () => helpModal.open());
  }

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

  let batchRatingState = { running: false, done: 0, total: 0, currentName: '' };
  function getResultsCallbacks() {
    return {
      onOpenDetailed: handleOpenDetailed,
      batchRatingState,
      onRunAllRatings: handleRunAllRatings,
      onCancelBatchRatings: handleCancelBatchRatings
    };
  }
  function handleRunAllRatings({ onlyUnrated = false } = {}) {
    childManager.runAllRatings({
      onlyUnrated,
      onProgress: (st) => {
        batchRatingState = st;
        if (activeResultsTab === 'ratings') {
          renderResultsPanel(resultsBody, validationBadge, activeResultsTab, store, getResultsCallbacks());
        }
      }
    });
  }
  function handleCancelBatchRatings() {
    childManager.cancelBatchRating();
  }

  function handleOpenDetailed({ kind, item }) {
    childManager.openForTarget({ kind, item });
  }

  function handleDropElement(paletteType, shaftId, z, hitInfo = null) {
    store.commit((proj) => {
      let el;
      if (paletteType === 'bearing' || paletteType === 'tapered_bearing') {
        const isTapered = paletteType === 'tapered_bearing';
        const hostShaft = proj.shafts.find((s) => s.id === shaftId);
        const segInfo = hostShaft ? getShaftSegmentAt(hostShaft, z) : null;
        const shaftOD = segInfo ? segInfo.od : 40;
        const shaftID = segInfo ? (Number(segInfo.seg?.idBore) || 0) : 0;

        // 1) Dropped inside a gear on this shaft (e.g. planet gear or free idler gear)?
        const gearAtZ = hostShaft ? proj.elements.find((e) => {
          if (e.shaftId !== shaftId) return false;
          if (e.type !== 'cylindrical_gear' && e.type !== 'bevel_gear') return false;
          if (e.gearRole === 'ring' || e.gearRole === 'internal') return false;
          const fw = Math.max(10, Number(e.faceWidth) || 36);
          return Math.abs(z - (Number(e.z) || 0)) <= fw / 2;
        }) : null;

        const baseOpts = isTapered
          ? { name: 'Tapered Roller Brg', bearingType: 'tapered_roller', arrangement: 'locating', contactDir: 1 }
          : { name: 'Bearing', bearingType: 'deep_groove', arrangement: 'locating' };

        if (gearAtZ && (gearAtZ.gearRole === 'planet' || gearAtZ.hubConnection === 'free' || Number(gearAtZ.bore) > 0)) {
          const dp = getPitchDiameter(gearAtZ);
          const targetOD = Number(gearAtZ.bore) > 0
            ? Number(gearAtZ.bore)
            : Math.max(shaftOD + 14, Math.round(Math.min(dp * 0.72, shaftOD * 1.9) / 2) * 2);
          el = createElement('bearing', {
            ...baseOpts,
            shaftId,
            z,
            bore: shaftOD,
            od: targetOD,
            innerRaceType: 'shaft',
            outerRaceType: 'gear',
            mountedGearId: gearAtZ.id
          });
        } else if (shaftID >= 12 && hitInfo && Number(hitInfo.dist) < shaftID / 2) {
          // 2) Dropped inside a hollow shaft's internal bore -> outer race mates to hollow shaft bore!
          const worldX = (Number(hostShaft.x) || 0) + z;
          const innerShaft = proj.shafts.find((s) => {
            if (s.id === shaftId || !areShaftsCoaxial(hostShaft, s)) return false;
            const sLen = getShaftTotalLength(s);
            const zIn = worldX - (Number(s.x) || 0);
            if (zIn < 0 || zIn > sLen) return false;
            const inSeg = getShaftSegmentAt(s, zIn);
            return inSeg && inSeg.od > 0 && inSeg.od < shaftID - 4;
          });
          if (innerShaft) {
            const zIn = worldX - (Number(innerShaft.x) || 0);
            const inOD = getShaftSegmentAt(innerShaft, zIn).od;
            el = createElement('bearing', {
              ...baseOpts,
              shaftId,
              z,
              bore: inOD,
              od: shaftID,
              innerRaceType: 'shaft',
              innerRaceShaftId: innerShaft.id,
              outerRaceType: 'shaft',
              outerRaceShaftId: shaftId
            });
          } else {
            el = createElement('bearing', {
              ...baseOpts,
              shaftId,
              z,
              bore: Math.max(10, Math.round((shaftID * 0.72) / 2) * 2),
              od: shaftID,
              innerRaceType: 'housing',
              outerRaceType: 'shaft',
              outerRaceShaftId: shaftId
            });
          }
        } else {
          // 3) Standard drop on outside of shaft -> auto-match bore to shaft OD
          const autoOD = Math.max(shaftOD + 20, Math.round((shaftOD * 1.85) / 2) * 2);
          el = createElement('bearing', {
            ...baseOpts,
            shaftId,
            z,
            bore: shaftOD,
            od: autoOD,
            innerRaceType: 'shaft',
            outerRaceType: 'housing'
          });
        }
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

  const btnAddShaft = document.getElementById('btn-add-shaft');
  const btnAddPlanetary = document.getElementById('btn-add-planetary');
  const btnInsertGroup = document.getElementById('btn-insert-group');

  function updateStructureButtonStates(activeSpec) {
    btnAddShaft?.classList.toggle('active', activeSpec?.kind === 'shaft');
    btnAddPlanetary?.classList.toggle('active', activeSpec?.kind === 'planetary');
    btnInsertGroup?.classList.toggle('active', activeSpec?.kind === 'group');
  }

  function handlePlaceStructure(spec, px, py) {
    if (spec.kind === 'shaft') {
      store.commit((proj) => {
        const idx = proj.shafts.length + 1;
        const s = createShaft({
          name: `Shaft S${idx}`,
          orientation: 'horizontal',
          x: Math.round(px - 130),
          y: Math.round(py),
          length: 260
        });
        proj.shafts.push(s);
        store.selection = { kind: 'shaft', id: s.id };
      }, { skipAutoAlign: true });
      showToast(`Placed Shaft at (${Math.round(px)}, ${Math.round(py)})`);
      return;
    }

    if (spec.kind === 'planetary') {
      store.commit((proj) => {
        const sx = Math.round(px - 190);
        const sy = Math.round(py);
        const sunId = nextId('sh_sun');
        const pinId = nextId('sh_pin');
        const ringId = nextId('sh_ring');
        const carId = nextId('sh_car');

        const sSun = createShaft({ id: sunId, name: 'Sun Shaft', role: 'coaxial_sun', x: sx, y: sy, length: 180 });
        const sRing = createShaft({ id: ringId, name: 'Ring Gear Housing', role: 'coaxial_ring', x: sx + 225, y: sy, length: 85 });
        const sPin = createShaft({ id: pinId, name: 'Planet Pin (×3)', role: 'planet_pin', x: sx + 345, y: sy - 92, length: 95 });
        const sCar = createShaft({ id: carId, name: 'Carrier Shaft', role: 'coaxial_carrier', x: sx + 470, y: sy, length: 180 });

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
      }, { skipAutoAlign: true });
      showToast('Placed Planetary Stage (24 / 36 / 96, 3 planets)');
      return;
    }

    if (spec.kind === 'group' && spec.parsedGroup) {
      const gShafts = spec.parsedGroup.shafts || [];
      let gx1 = 0, gy1 = 0, gx2 = 220, gy2 = 80;
      if (gShafts.length > 0) {
        gx1 = Infinity; gy1 = Infinity; gx2 = -Infinity; gy2 = -Infinity;
        for (const s of gShafts) {
          const len = getShaftTotalLength(s);
          const rad = (getShaftAngle2D(s) * Math.PI) / 180;
          const ex = (Number(s.x) || 0) + len * Math.cos(rad);
          const ey = (Number(s.y) || 0) + len * Math.sin(rad);
          gx1 = Math.min(gx1, (Number(s.x) || 0) - 30, ex - 30);
          gx2 = Math.max(gx2, (Number(s.x) || 0) + 30, ex + 30);
          gy1 = Math.min(gy1, (Number(s.y) || 0) - 36, ey - 36);
          gy2 = Math.max(gy2, (Number(s.y) || 0) + 36, ey + 36);
        }
      }
      const ox = Math.round(px - (gx1 + gx2) / 2);
      const oy = Math.round(py - (gy1 + gy2) / 2);
      const grp = store.insertGroupJSON(spec.parsedGroup, { offsetX: ox, offsetY: oy });
      if (view3d && currentViewMode !== '2d') view3d.fitCamera();
      showToast(`Inserted locked group "${grp.name}" at (${Math.round(px)}, ${Math.round(py)})`);
    }
  }

  // Initialize 2D Sketcher
  const sketcher = new GearboxSketcher2D(svgEl, canvasWrapper, store, {
    onDropElement: handleDropElement,
    onPlaceStructure: handlePlaceStructure,
    onOpenDetailed: handleOpenDetailed,
    onLegendUpdate: renderLegend,
    onPlaceModeChange: (activeType) => {
      setActivePaletteItem(paletteList, activeType);
      if (activeType) {
        canvasHint.textContent = `PLACE MODE (${activeType.replace(/_/g, ' ')}): Click on any shaft to place · Hold Shift to place multiple · Press Esc to cancel`;
      } else if (!sketcher.placeStructure) {
        canvasHint.textContent = 'Drag or click palette item → click shaft to place · Drag any label to move it · Drag elements along shaft · Scroll to zoom';
      }
    },
    onPlaceStructureChange: (activeSpec) => {
      updateStructureButtonStates(activeSpec);
      if (activeSpec) {
        canvasHint.textContent = `INSERT MODE (${activeSpec.label}): Click anywhere in the sketcher to place · Hold Shift to place multiple · Press Esc to cancel`;
      } else if (!sketcher.placeModeType) {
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
    if (btnSnapMeshes) btnSnapMeshes.classList.toggle('active', store.meshesSnapped);

    sketcher.render();
    if (view3d && currentViewMode !== '2d') {
      view3d.rebuild();
      syncSectionControlsUI();
    }
    renderKPIStrip(kpiStrip, store);
    renderResultsPanel(resultsBody, validationBadge, activeResultsTab, store, getResultsCallbacks());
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
        syncSectionControlsUI();
      }
      if (mode !== '3d') {
        requestAnimationFrame(() => sketcher.fitToView());
      }
    });
  });

  const chk3dSection = document.getElementById('chk-3d-section');
  const secBar = document.getElementById('view3d-section-bar');
  const selSecAnchor = document.getElementById('sel-3d-sec-anchor');
  const rngSecOffset = document.getElementById('rng-3d-sec-offset');
  const valSecOffset = document.getElementById('val-3d-sec-offset');
  const rngSecAngle = document.getElementById('rng-3d-sec-angle');
  const valSecAngle = document.getElementById('val-3d-sec-angle');
  const btnSecFlip = document.getElementById('btn-3d-sec-flip');

  function syncSectionControlsUI() {
    if (!selSecAnchor) return;
    const shafts = store.project.shafts || [];
    const curAnchor = view3d ? view3d.section.anchor : (selSecAnchor.value || 'center');
    selSecAnchor.innerHTML = `<option value="center">Assembly Center</option>` +
      shafts.map((s, idx) => `<option value="${s.id}">S${idx + 1} · ${s.name}</option>`).join('');
    selSecAnchor.value = shafts.some((s) => s.id === curAnchor) ? curAnchor : 'center';

    if (view3d) {
      const range = view3d.getSectionOffsetRange();
      rngSecOffset.min = String(range.min);
      rngSecOffset.max = String(range.max);
      const clampedOff = Math.max(range.min, Math.min(range.max, view3d.section.offset));
      rngSecOffset.value = String(clampedOff);
      valSecOffset.textContent = `${Math.round(clampedOff)} mm`;
      rngSecAngle.value = String(view3d.section.angleDeg);
      valSecAngle.textContent = `${Math.round(view3d.section.angleDeg)}°`;
      btnSecFlip.classList.toggle('btn-primary', Boolean(view3d.section.flip));
      document.querySelectorAll('[data-sec-plane]').forEach((b) => {
        b.classList.toggle('active', b.dataset.secPlane === view3d.section.plane);
      });
    }
  }

  document.getElementById('chk-3d-animate').addEventListener('change', (e) => {
    if (view3d) view3d.animateRotation = e.target.checked;
  });
  document.getElementById('chk-3d-defl').addEventListener('change', (e) => {
    if (view3d) {
      view3d.showDeflection = e.target.checked;
      view3d.rebuild();
    }
  });
  chk3dSection?.addEventListener('change', (e) => {
    const on = e.target.checked;
    secBar?.classList.toggle('hidden', !on);
    if (view3d) {
      view3d.setSectionOptions({ enabled: on });
      syncSectionControlsUI();
    }
  });
  selSecAnchor?.addEventListener('change', (e) => {
    if (view3d) {
      view3d.setSectionOptions({ anchor: e.target.value, offset: 0 });
      syncSectionControlsUI();
    }
  });
  document.getElementById('btn-3d-sec-use-sel')?.addEventListener('click', () => {
    const sel = store.selection;
    let shaftId = null;
    if (sel?.kind === 'shaft') {
      shaftId = sel.id;
    } else if (sel?.kind === 'element') {
      const el = (store.project.elements || []).find((x) => x.id === sel.id);
      if (el?.shaftId) shaftId = el.shaftId;
    }
    if (!shaftId) {
      showToast('Select a shaft (or mounted element) first to anchor the section plane.');
      return;
    }
    if (view3d) {
      view3d.setSectionOptions({ anchor: shaftId, offset: 0 });
      syncSectionControlsUI();
    }
  });
  document.querySelectorAll('[data-sec-plane]').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (view3d) {
        view3d.setSectionOptions({ plane: btn.dataset.secPlane, offset: 0, angleDeg: 0 });
        syncSectionControlsUI();
      }
    });
  });
  rngSecOffset?.addEventListener('input', (e) => {
    const v = Number(e.target.value) || 0;
    valSecOffset.textContent = `${Math.round(v)} mm`;
    if (view3d) view3d.setSectionOptions({ offset: v });
  });
  rngSecAngle?.addEventListener('input', (e) => {
    const v = Number(e.target.value) || 0;
    valSecAngle.textContent = `${Math.round(v)}°`;
    if (view3d) view3d.setSectionOptions({ angleDeg: v });
  });
  btnSecFlip?.addEventListener('click', () => {
    if (view3d) {
      view3d.setSectionOptions({ flip: !view3d.section.flip });
      syncSectionControlsUI();
    }
  });
  document.getElementById('btn-3d-sec-reset')?.addEventListener('click', () => {
    if (view3d) {
      view3d.setSectionOptions({ offset: 0, angleDeg: 0, flip: false });
      syncSectionControlsUI();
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

  // Add structure buttons — enter click-to-place mode on the 2D sketcher
  btnAddShaft.addEventListener('click', () => {
    sketcher.setPlaceStructure({ kind: 'shaft', label: 'Shaft' });
  });

  btnAddPlanetary.addEventListener('click', () => {
    sketcher.setPlaceStructure({ kind: 'planetary', label: 'Planetary Stage' });
  });

  btnInsertGroup?.addEventListener('click', async () => {
    if (sketcher.placeStructure?.kind === 'group') {
      sketcher.setPlaceStructure(null);
      return;
    }
    const res = await openGroupFile();
    if (res.cancelled || !res.text) return;
    try {
      const parsedGroup = JSON.parse(res.text);
      if (!parsedGroup || !Array.isArray(parsedGroup.shafts)) {
        throw new Error('Invalid .gbxgroup file (missing shafts array).');
      }
      const grpName = parsedGroup.meta?.name || res.fileName || 'Group';
      sketcher.setPlaceStructure({ kind: 'group', label: `Group "${grpName}"`, parsedGroup });
      showToast(`Click anywhere in the sketcher to insert "${grpName}" (Esc to cancel)`);
    } catch (err) {
      showToast(`Failed to read group: ${err.message}`);
    }
  });

  // Viewport controls
  document.getElementById('btn-toggle-grid').addEventListener('click', (e) => {
    sketcher.showGrid = !sketcher.showGrid;
    e.currentTarget.classList.toggle('active', sketcher.showGrid);
    sketcher.render();
  });
  btnSnapMeshes.addEventListener('click', () => {
    const res = store.toggleSnapMeshes();
    sketcher.fitToView();
    if (view3d && currentViewMode !== '2d') view3d.fitCamera();
    if (res.snapped) {
      showToast(res.movedCount > 0 ? `Snapped ${res.movedCount} shaft(s) into mesh alignment` : 'Meshes snapped (already aligned)');
    } else {
      showToast(res.movedCount > 0 ? `Restored manual layout (${res.movedCount} shaft(s))` : 'Snap Meshes off');
    }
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
      renderResultsPanel(resultsBody, validationBadge, activeResultsTab, store, getResultsCallbacks());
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
    if (e.key === 'F1') {
      e.preventDefault();
      helpModal.toggle();
      return;
    }
    if (e.key === 'Escape') {
      if (helpModal.isOpen()) {
        helpModal.close();
        return;
      }
      if (sketcher.isPickMenuOpen()) {
        sketcher.closePickMenu();
        return;
      }
      if (sketcher.placeModeType || sketcher.placeStructure) {
        if (sketcher.placeModeType) sketcher.setPlaceMode(null);
        if (sketcher.placeStructure) sketcher.setPlaceStructure(null);
        return;
      }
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
    if (e.key === '?' && !e.ctrlKey && !e.metaKey && !e.altKey) {
      e.preventDefault();
      helpModal.toggle();
      return;
    }
    if ((e.key === '[' || e.key === ']' || e.key === '{' || e.key === '}') && !e.altKey) {
      const sel = store.selection;
      if (sel && (sel.kind === 'element' || sel.kind === 'shaft')) {
        e.preventDefault();
        const isBack = e.key === '[' || e.key === '{';
        const isExtreme = e.ctrlKey || e.metaKey || e.shiftKey;
        const op = isBack ? (isExtreme ? 'back' : 'backward') : (isExtreme ? 'front' : 'forward');
        store.commit((proj) => {
          let overlapIds = null;
          if (sel.kind === 'element' && !isExtreme) {
            const sMap = new Map((proj.shafts || []).map((s) => [s.id, s]));
            const targetEl = proj.elements.find((x) => x.id === sel.id);
            const tBox = targetEl ? getElement2DBox(targetEl, sMap, proj) : null;
            if (tBox) {
              overlapIds = new Set();
              for (const other of proj.elements || []) {
                if (other.id === sel.id) continue;
                const oBox = getElement2DBox(other, sMap, proj);
                if (oBox && oBox.x2 >= tBox.x1 && oBox.x1 <= tBox.x2 && oBox.y2 >= tBox.y1 && oBox.y1 <= tBox.y2) {
                  overlapIds.add(other.id);
                }
              }
            }
          }
          reorderItemDrawOrder(proj, sel.kind, sel.id, op, overlapIds);
        });
        return;
      }
    }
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
