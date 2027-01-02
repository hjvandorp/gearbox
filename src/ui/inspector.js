/**
 * inspector.js — Right-hand Properties Inspector for Shafts, Elements, Meshes & Planetary Stages.
 */

import {
  nextId,
  createMesh,
  getPitchDiameter,
  getShaftTotalLength,
  getShaftSegmentAt,
  getShaftAngle2D,
  formatQty,
  isElementConnectedToShaft,
  isGearConnectedToShaft,
  getClutchActiveElementId,
  computeWorkingCenterDistance,
  getElementAxialWidth,
  getElementRefZ,
  setElementRefZ,
  computeSnapZForClutchElement,
  getClutchRequiredEngagedWidth,
  normalizeShaftConnection,
  getIntegralBlankGeometry,
  getBearingRaceTargets,
  getBearingRelativeRPM,
  computeGearMountingGeometry,
  areShaftsCoaxial,
  reorderItemDrawOrder
} from '../model/schema.js';
import { getElement2DBox } from '../sketcher/layout.js';
import { saveGroupFile } from '../platform/platform.js';
import { getOutputSplitPct } from '../solver/kinematics.js';
import { enforcePlanetaryCoaxialAlignment } from '../sketcher/layout.js';

const ICON_EYE_15 = `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink:0;"><path d="M1 12s4-7 11-7 11 7 11 7-4 7-11 7S1 12 1 12z"/><circle cx="12" cy="12" r="3"/></svg>`;
const ICON_EYE_OFF_15 = `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink:0;"><path d="M17.94 17.94A10.94 10.94 0 0 1 12 19c-7 0-11-7-11-7a21.77 21.77 0 0 1 5.06-5.94M9.9 4.24A10.8 10.8 0 0 1 12 4c7 0 11 8 11 8a21.8 21.8 0 0 1-2.16 3.19"/><line x1="1" y1="1" x2="23" y2="23"/></svg>`;
const ICON_TRANS_15 = `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="flex-shrink:0;"><circle cx="12" cy="12" r="9"/><path d="M12 3a9 9 0 0 1 0 18z" fill="currentColor"/></svg>`;

export function renderInspector(containerEl, titleEl, store, { onOpenDetailed } = {}) {
  const { project, selection, multiSelection = [], kinematics } = store;
  const unitSys = project.meta?.unitSystem || 'metric';

  if (multiSelection.length > 1) {
    const shaftCount = multiSelection.filter((s) => s.kind === 'shaft').length;
    const elCount = multiSelection.filter((s) => s.kind === 'element').length;
    titleEl.textContent = `Multi-Selection (${multiSelection.length})`;
    const itemLabels = multiSelection.map((s) => {
      if (s.kind === 'shaft') return `Shaft: ${project.shafts.find((x) => x.id === s.id)?.name || s.id}`;
      if (s.kind === 'element') return `Element: ${project.elements.find((x) => x.id === s.id)?.name || s.id}`;
      if (s.kind === 'mesh') return `Mesh: ${project.meshes.find((x) => x.id === s.id)?.name || s.id}`;
      return `Planetary: ${project.planetaryStages.find((x) => x.id === s.id)?.name || s.id}`;
    });

    containerEl.innerHTML = `
      <div class="insp-card">
        <div class="insp-card-title">Selected Items (${multiSelection.length})</div>
        <div class="empty-state" style="padding:2px 0;">
          • Shafts: <strong>${shaftCount}</strong> · Elements: <strong>${elCount}</strong><br/>
          <div style="max-height:160px;overflow-y:auto;margin-top:6px;font-size:11.5px;line-height:1.5;">
            ${itemLabels.map((l) => `<div>• ${l}</div>`).join('')}
          </div>
        </div>
        <div style="font-size:11px;color:var(--text-muted);margin-top:4px;">
          Drag any selected item to move all together · Hold <strong>Ctrl + Drag</strong> to duplicate · Press <strong>Delete</strong> to remove.
        </div>
        <div style="display:flex;gap:6px;margin-top:6px;">
          <button id="btn-multi-group" type="button" class="btn btn-primary" style="flex:1;" title="Lock selected items into a reusable Group">🔒 Group Selected</button>
          <button id="btn-multi-dup" type="button" class="btn" style="flex:1;">Duplicate</button>
        </div>
        <div style="display:flex;gap:6px;margin-top:4px;">
          <button id="btn-multi-del" type="button" class="btn btn-danger" style="flex:1;">Delete Selected</button>
          <button id="btn-multi-clear" type="button" class="btn btn-sm" style="flex:1;">Clear Selection</button>
        </div>
      </div>
    `;

    containerEl.querySelector('#btn-multi-group')?.addEventListener('click', () => {
      const name = prompt('Enter a name for this Sub-Assembly Group:', 'Sub-Assembly Group');
      if (name === null) return;
      store.groupSelection(name || 'Sub-Assembly Group');
    });
    containerEl.querySelector('#btn-multi-dup')?.addEventListener('click', () => {
      store.duplicateSelection({ dx: 30, dy: 60 });
    });
    containerEl.querySelector('#btn-multi-del')?.addEventListener('click', () => {
      store.deleteSelection();
    });
    containerEl.querySelector('#btn-multi-clear')?.addEventListener('click', () => {
      store.setSelection(null);
    });
    return;
  }

  if (selection?.kind === 'group') {
    const grp = (project.groups || []).find((g) => g.id === selection.id);
    if (!grp) return;
    const isEditing = store.editingGroupId === grp.id;
    titleEl.textContent = `Group: ${grp.name}`;
    containerEl.innerHTML = `
      <div class="insp-card">
        <div class="insp-card-title">
          <span>${isEditing ? '🔓 Editing Group In-Place' : '🔒 Sub-Assembly Group'}</span>
          ${grp.modified ? '<span class="validation-badge warn" title="Group has unsaved edits — Save Group (.gbxgroup) to clear">Modified</span>' : ''}
        </div>
        <div class="field-grid">
          <div class="field-row full">
            <label>Group Name</label>
            <input type="text" data-field="name" value="${grp.name}" />
          </div>
          <div class="field-row full">
            <label>Orientation Angle (°)</label>
            <input type="number" step="5" data-field="groupAngle" value="${Number(grp.angleDeg) || 0}" />
          </div>
        </div>
        <div style="display:flex;gap:6px;margin-top:4px;">
          <button id="btn-grp-mirror-x" type="button" class="btn btn-sm" style="flex:1;">⇄ Mirror X</button>
          <button id="btn-grp-mirror-y" type="button" class="btn btn-sm" style="flex:1;">⇅ Mirror Y</button>
        </div>
        <div class="empty-state" style="padding:6px 0 4px;">
          • Shafts: <strong>${(grp.shaftIds || []).length}</strong><br/>
          • Elements: <strong>${(grp.elementIds || []).length}</strong><br/>
          • Internal Meshes: <strong>${(grp.meshIds || []).length}</strong><br/>
          • Planetary Stages: <strong>${(grp.planetaryStageIds || []).length}</strong>
        </div>
        <div style="font-size:11px;color:var(--text-muted);line-height:1.45;">
          ${isEditing
            ? 'In-place edit mode is active: click any shaft, gear, bearing, or coupling inside this group to edit it directly without ungrouping.'
            : 'Click <strong>Edit Group</strong> (or double-click the group) to edit members in-place without ungrouping, or drag to move as one unit.'}
        </div>
        <div style="display:flex;flex-direction:column;gap:6px;margin-top:8px;">
          <button id="btn-grp-edit-toggle" type="button" class="btn ${isEditing ? 'btn-primary' : 'btn-accent-outline'}">
            ${isEditing ? '✓ Done Editing Group' : '✎ Edit Group In-Place'}
          </button>
          <button id="btn-grp-save" type="button" class="btn btn-primary">Save Group (.gbxgroup)${grp.modified ? ' *' : ''}</button>
          <div style="display:flex;gap:6px;">
            <button id="btn-grp-dup" type="button" class="btn" style="flex:1;">Duplicate</button>
            <button id="btn-grp-ungroup" type="button" class="btn" style="flex:1;">🔓 Ungroup</button>
          </div>
          <button id="btn-grp-delete" type="button" class="btn btn-danger">Delete Group</button>
        </div>
      </div>
    `;

    bindBasicFields(containerEl, (field, val) => {
      if (field === 'name') {
        store.renameGroup(grp.id, val);
      } else if (field === 'groupAngle') {
        store.rotateGroup(grp.id, Number(val));
      }
    });

    containerEl.querySelector('#btn-grp-edit-toggle')?.addEventListener('click', () => {
      store.setEditingGroup(isEditing ? null : grp.id);
    });
    containerEl.querySelector('#btn-grp-mirror-x')?.addEventListener('click', () => {
      store.mirrorGroup(grp.id, 'x');
    });
    containerEl.querySelector('#btn-grp-mirror-y')?.addEventListener('click', () => {
      store.mirrorGroup(grp.id, 'y');
    });
    containerEl.querySelector('#btn-grp-save')?.addEventListener('click', async () => {
      const json = store.exportGroupJSON(grp.id);
      const safe = (grp.name || 'subassembly').replace(/[^a-z0-9_-]+/gi, '_').toLowerCase();
      const res = await saveGroupFile(json, `${safe}.gbxgroup`);
      if (res !== false) store.markGroupSaved(grp.id);
    });
    containerEl.querySelector('#btn-grp-dup')?.addEventListener('click', () => {
      store.duplicateGroup(grp.id, { dx: 40, dy: 90 });
    });
    containerEl.querySelector('#btn-grp-ungroup')?.addEventListener('click', () => {
      store.ungroup(grp.id);
    });
    containerEl.querySelector('#btn-grp-delete')?.addEventListener('click', () => {
      store.deleteGroup(grp.id);
    });
    return;
  }

  if (!selection) {
    titleEl.textContent = 'Project Overview';
    const escHtml = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    containerEl.innerHTML = `
      <div class="insp-card">
        <div class="insp-card-title">Gearbox Summary</div>
        <div class="empty-state" style="display:flex;flex-direction:column;gap:8px;">
          <div><strong>${escHtml(project.meta?.name || 'Untitled Gearbox')}</strong></div>
          <div class="field-row full">
            <label for="project-desc-input">Description</label>
            <textarea id="project-desc-input" rows="4" placeholder="Add gearbox architecture notes, design targets, or duty summary…" style="width:100%;resize:vertical;min-height:68px;padding:6px 7px;background:var(--input-bg);border:1px solid var(--input-border);border-radius:4px;color:var(--text-main);font-family:inherit;font-size:12px;line-height:1.4;">${escHtml(project.meta?.description || '')}</textarea>
          </div>
          <div>
            • Shafts: <strong>${project.shafts.length}</strong><br/>
            • Elements: <strong>${project.elements.length}</strong><br/>
            • Fixed/Bevel Meshes: <strong>${project.meshes.length}</strong><br/>
            • Planetary Stages: <strong>${project.planetaryStages.length}</strong>
          </div>
          <div style="font-size:11.5px;color:var(--text-muted);">
            Click any shaft, gear, bearing, mesh badge, or planetary stage on the 2D sketcher to inspect and edit its parameters.
          </div>
        </div>
      </div>
    `;

    const descEl = containerEl.querySelector('#project-desc-input');
    if (descEl) {
      descEl.addEventListener('input', () => {
        if (!store.project.meta) store.project.meta = {};
        store.project.meta.description = descEl.value;
      });
      descEl.addEventListener('change', () => {
        store.commit((proj) => {
          if (!proj.meta) proj.meta = {};
          proj.meta.description = descEl.value;
        }, { skipAutoAlign: true });
      });
    }
    return;
  }

  if (selection.kind === 'shaft') {
    const shaft = project.shafts.find((s) => s.id === selection.id);
    if (!shaft) return;
    const sr = kinematics.shaftsById.get(shaft.id);
    titleEl.textContent = `Shaft: ${shaft.name}`;

    const segCount = shaft.segments.length;
    const segRows = shaft.segments.map((seg, idx) => `
      <div class="seg-row" data-seg-idx="${idx}">
        <input type="number" step="5" min="10" data-seg-field="length" value="${seg.length}" title="Segment length (mm)" />
        <input type="number" step="2" min="8" data-seg-field="od" value="${seg.od}" title="Outer diameter (mm)" />
        <input type="number" step="2" min="0" data-seg-field="idBore" value="${seg.idBore || 0}" title="Hollow bore ID (mm)" />
        <div class="seg-actions">
          <button type="button" class="btn btn-xs" data-move-seg="${idx}" data-dir="-1" title="Move segment earlier" ${idx === 0 ? 'disabled' : ''}>▲</button>
          <button type="button" class="btn btn-xs" data-move-seg="${idx}" data-dir="1" title="Move segment later" ${idx === segCount - 1 ? 'disabled' : ''}>▼</button>
          <button type="button" class="btn btn-xs btn-danger" data-del-seg="${idx}" title="Delete segment" ${segCount <= 1 ? 'disabled' : ''}>×</button>
        </div>
      </div>
    `).join('');

    const shaftWarnings = (store.validation?.warnings || []).filter(
      (w) => w.includes(`"${shaft.name}"`)
    );

    const carrierStages = (project.planetaryStages || []).filter((st) => st.carrierShaftId === shaft.id);
    const carrierPlateCardsHTML = carrierStages.map((st) => {
      const sunElP = project.elements.find((e) => e.id === st.sunElementId);
      const planElP = project.elements.find((e) => e.id === st.planetElementId);
      const pinShaftP = project.shafts.find((s) => s.id === st.planetPinShaftId);
      const defaultOff = Math.round(((Number(sunElP?.faceWidth) || 32) / 2) + 10);
      const effAttachZ = (st.carrierAttachZ !== null && st.carrierAttachZ !== undefined && Number.isFinite(Number(st.carrierAttachZ)))
        ? Number(st.carrierAttachZ)
        : 0;
      const carSegP = getShaftSegmentAt(shaft, effAttachZ);
      const pinODP = pinShaftP ? getShaftSegmentAt(pinShaftP, Number(planElP?.z) || 0).od : 22;
      const orbitRP = (sunElP && planElP) ? (getPitchDiameter(sunElP) + getPitchDiameter(planElP)) / 2 : 60;
      const autoPlateOD = Math.round(Math.max(2 * (orbitRP + pinODP / 2 + 4), carSegP ? carSegP.od : 0));
      const autoPlateID = carSegP ? (Number(carSegP.seg?.idBore) || 0) : 0;
      return `
        <div class="insp-card" data-carrier-stage="${st.id}">
          <div class="insp-card-title">Carrier Endplate · ${st.name}</div>
          <div class="field-grid">
            <div class="field-row"><label title="Signed axial distance (mm) from planetary midplane to carrier flange (+ right, − left)">Carrier Offset (mm)</label><input type="number" step="2" data-carrier-field="carrierAxialOffset" value="${Number.isFinite(Number(st.carrierAxialOffset)) && st.carrierAxialOffset !== null ? st.carrierAxialOffset : defaultOff}" /></div>
            <div class="field-row"><label title="Axial station z (mm) along carrier shaft where carrier flange attaches">Carrier Attach z (mm)</label><input type="number" step="2" min="0" data-carrier-field="carrierAttachZ" value="${effAttachZ}" /></div>
            <div class="field-row"><label title="Carrier endplate outer diameter (mm); leave blank for Auto">Plate OD (mm)</label><input type="number" step="2" min="10" placeholder="Auto (${autoPlateOD})" data-carrier-field="carrierPlateOD" value="${st.carrierPlateOD !== null && st.carrierPlateOD !== undefined ? st.carrierPlateOD : ''}" /></div>
            <div class="field-row"><label title="Carrier endplate center bore ID (mm); leave blank to inherit carrier shaft ID bore">Plate ID Bore (mm)</label><input type="number" step="2" min="0" placeholder="Auto (${autoPlateID})" data-carrier-field="carrierPlateID" value="${st.carrierPlateID !== null && st.carrierPlateID !== undefined ? st.carrierPlateID : ''}" /></div>
            <div class="field-row"><label title="Carrier endplate axial thickness (mm)">Plate Thick (mm)</label><input type="number" step="1" min="2" placeholder="7" data-carrier-field="carrierPlateThickness" value="${st.carrierPlateThickness !== null && st.carrierPlateThickness !== undefined ? st.carrierPlateThickness : ''}" /></div>
          </div>
        </div>
      `;
    }).join('');

    containerEl.innerHTML = `
      <div class="insp-card">
        <div class="insp-card-title">Shaft Geometry</div>
        ${shaftWarnings.map((w) => `<div class="warning-banner" style="margin-bottom:6px;">⚠ ${w}</div>`).join('')}
        <div class="field-grid">
          <div class="field-row full">
            <label>Name</label>
            <input type="text" data-field="name" value="${shaft.name}" />
          </div>
          <div class="field-row">
            <label title="2D schematic orientation angle in degrees (0°=Right, 90°=Down, 180°=Left, 270°=Up, or any arbitrary angle)">2D Angle (°)</label>
            <input type="number" step="5" data-field="angle2D" value="${getShaftAngle2D(shaft)}" />
          </div>
          <div class="field-row">
            <label>Role</label>
            <select data-field="role">
              <option value="fixed_axis" ${shaft.role === 'fixed_axis' ? 'selected' : ''}>Fixed Axis</option>
              <option value="coaxial_sun" ${shaft.role === 'coaxial_sun' ? 'selected' : ''}>Planetary Sun</option>
              <option value="coaxial_carrier" ${shaft.role === 'coaxial_carrier' ? 'selected' : ''}>Planetary Carrier</option>
              <option value="coaxial_ring" ${shaft.role === 'coaxial_ring' ? 'selected' : ''}>Planetary Ring</option>
              <option value="planet_pin" ${shaft.role === 'planet_pin' ? 'selected' : ''}>Planet Pin</option>
            </select>
          </div>
          <div class="field-row">
            <label>Origin X (mm)</label>
            <input type="number" step="5" data-field="x" value="${shaft.x}" />
          </div>
          <div class="field-row">
            <label>Origin Y (mm)</label>
            <input type="number" step="5" data-field="y" value="${shaft.y}" />
          </div>
          <div class="field-row full">
            <label title="3D azimuth angle around mating parent shaft (0°=Right, 90°=Top, 180°=Left, 270°=Bottom). Controls 3D layout and FEA gear force vector directions.">3D Position Angle θ (°)</label>
            <input type="number" step="5" min="0" max="360" data-field="angleDeg" value="${shaft.angleDeg ?? 270}" />
          </div>
          <div class="field-row">
            <label>Label Size (×)</label>
            <input type="number" step="0.1" min="0.6" max="2.2" data-field="labelScale" value="${(shaft.labelScale || 1.0).toFixed(1)}" />
          </div>
          <div class="field-row" style="justify-content:flex-end;">
            <button id="btn-reset-label" class="btn btn-sm" style="margin-top:14px;">Reset Label Pos</button>
          </div>
          <div class="field-row full" style="gap:4px;">
            <label>3D Display</label>
            <div style="display:flex;gap:6px;">
              <button type="button" id="btn-toggle-hide-3d" class="btn btn-sm ${shaft.hidden3D ? 'active' : ''}" style="flex:1;display:inline-flex;align-items:center;justify-content:center;gap:5px;" title="Hide or show this shaft in the 3D view">${shaft.hidden3D ? `${ICON_EYE_OFF_15}<span>Hidden</span>` : `${ICON_EYE_15}<span>Visible</span>`}</button>
              <button type="button" id="btn-toggle-trans-3d" class="btn btn-sm ${shaft.transparent3D ? 'active' : ''}" style="flex:1;display:inline-flex;align-items:center;justify-content:center;gap:5px;" title="Toggle translucent display in the 3D view">${ICON_TRANS_15}<span>${shaft.transparent3D ? 'Transparent' : 'Opaque'}</span></button>
            </div>
          </div>
          <div class="field-row full" style="gap:4px;">
            <label>2D Layer Order</label>
            <div style="display:grid;grid-template-columns:repeat(4,1fr);gap:4px;">
              <button type="button" class="btn btn-xs" data-layer-op="back" title="Send to Back (Ctrl+[)">⤓ Back</button>
              <button type="button" class="btn btn-xs" data-layer-op="backward" title="Send Backward ([)">↓ Bwd</button>
              <button type="button" class="btn btn-xs" data-layer-op="forward" title="Bring Forward (])">↑ Fwd</button>
              <button type="button" class="btn btn-xs" data-layer-op="front" title="Bring to Front (Ctrl+])">⤒ Front</button>
            </div>
          </div>
        </div>
      </div>

      <div class="insp-card">
        <div class="insp-card-title">
          <span>Stepped Segments · Total L: <strong style="color:var(--result-accent);font-family:var(--mono-font);">${formatQty(getShaftTotalLength(shaft), 'length', unitSys)}</strong></span>
          <button id="btn-add-seg" class="btn btn-xs">+ Add</button>
        </div>
        <div class="seg-row seg-header">
          <span>Length</span><span>OD</span><span>ID Bore</span><span></span>
        </div>
        ${segRows}
      </div>

      ${carrierPlateCardsHTML}

      ${sr?.solved ? `
        <div class="insp-card">
          <div class="insp-card-title">Solved Kinematics</div>
          <div class="empty-state">
            Speed: <strong>${formatQty(sr.speedRPM, 'speed', unitSys)}</strong><br/>
            Torque: <strong>${formatQty(sr.torqueNm, 'torque', unitSys)}</strong><br/>
            Power: <strong>${formatQty(sr.powerKW, 'power', unitSys)}</strong>
          </div>
        </div>
      ` : ''}

      <button id="btn-open-shaft-detailed" class="btn btn-primary">Open Detailed Shaft Designer ↗</button>
      <button id="btn-delete-selected" class="btn btn-danger">Delete Shaft</button>
    `;

    bindBasicFields(containerEl, (field, val) => {
      store.commit((proj) => {
        const s = proj.shafts.find((x) => x.id === shaft.id);
        if (!s) return;
        if (field === 'angle2D') {
          const ang = (((Number(val) || 0) % 360) + 360) % 360;
          s.angle2D = Number(ang.toFixed(2));
          s.orientation = Math.abs(s.angle2D - 90) < 1e-3 || Math.abs(s.angle2D - 270) < 1e-3 ? 'vertical' : 'horizontal';
          enforcePlanetaryCoaxialAlignment(proj, [s.id]);
          return;
        }
        s[field] = (field === 'x' || field === 'y' || field === 'angleDeg' || field === 'labelScale') ? Number(val) : val;
        if (field === 'x' || field === 'y') {
          enforcePlanetaryCoaxialAlignment(proj, [s.id]);
        }
      });
    });

    containerEl.querySelector('#btn-reset-label')?.addEventListener('click', () => {
      store.commit((proj) => {
        const s = proj.shafts.find((x) => x.id === shaft.id);
        if (s) {
          s.labelOffset = { dx: 0, dy: 0 };
          s.labelScale = 1.0;
        }
      });
    });

    containerEl.querySelector('#btn-toggle-hide-3d')?.addEventListener('click', () => {
      store.commit((proj) => {
        const s = proj.shafts.find((x) => x.id === shaft.id);
        if (s) s.hidden3D = !s.hidden3D;
      }, { recordHistory: false, skipAutoAlign: true });
    });

    containerEl.querySelector('#btn-toggle-trans-3d')?.addEventListener('click', () => {
      store.commit((proj) => {
        const s = proj.shafts.find((x) => x.id === shaft.id);
        if (s) s.transparent3D = !s.transparent3D;
      }, { recordHistory: false, skipAutoAlign: true });
    });

    containerEl.querySelectorAll('[data-layer-op]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const op = btn.dataset.layerOp;
        store.commit((proj) => {
          reorderItemDrawOrder(proj, 'shaft', shaft.id, op);
        }, { skipAutoAlign: true });
      });
    });

    containerEl.querySelectorAll('[data-seg-idx] input').forEach((inp) => {
      inp.addEventListener('change', () => {
        const idx = Number(inp.closest('[data-seg-idx]').dataset.segIdx);
        const field = inp.dataset.segField;
        const val = Math.max(0, Number(inp.value) || 0);
        store.commit((proj) => {
          const s = proj.shafts.find((x) => x.id === shaft.id);
          if (s?.segments[idx]) s.segments[idx][field] = val;
        });
      });
    });

    containerEl.querySelectorAll('[data-carrier-stage] [data-carrier-field]').forEach((inp) => {
      inp.addEventListener('change', () => {
        const stageId = inp.closest('[data-carrier-stage]').dataset.carrierStage;
        const field = inp.dataset.carrierField;
        const raw = inp.value;
        store.commit((proj) => {
          const st = (proj.planetaryStages || []).find((x) => x.id === stageId);
          if (!st) return;
          if (['carrierPlateOD', 'carrierPlateID', 'carrierPlateThickness'].includes(field)) {
            st[field] = (raw === '' || raw === null || raw === undefined) ? null : Number(raw);
          } else {
            st[field] = Number(raw);
          }
        });
      });
    });

    containerEl.querySelector('#btn-add-seg')?.addEventListener('click', () => {
      store.commit((proj) => {
        const s = proj.shafts.find((x) => x.id === shaft.id);
        if (s) s.segments.push({ id: nextId('seg'), length: 60, od: 45, idBore: 0 });
      });
    });

    containerEl.querySelectorAll('[data-move-seg]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.dataset.moveSeg);
        const dir = Number(btn.dataset.dir);
        const swapIdx = idx + dir;
        store.commit((proj) => {
          const s = proj.shafts.find((x) => x.id === shaft.id);
          if (!s || swapIdx < 0 || swapIdx >= s.segments.length) return;
          const tmp = s.segments[idx];
          s.segments[idx] = s.segments[swapIdx];
          s.segments[swapIdx] = tmp;
        });
      });
    });

    containerEl.querySelectorAll('[data-del-seg]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.dataset.delSeg);
        store.commit((proj) => {
          const s = proj.shafts.find((x) => x.id === shaft.id);
          if (!s || s.segments.length <= 1) return;
          s.segments.splice(idx, 1);
          const newTotal = s.segments.reduce((sum, seg) => sum + (Number(seg.length) || 0), 0);
          proj.elements.forEach((el) => {
            if (el.shaftId === s.id && el.z > newTotal - 5) {
              el.z = Math.max(5, newTotal - 5);
            }
          });
        });
      });
    });

    containerEl.querySelector('#btn-open-shaft-detailed')?.addEventListener('click', () => {
      if (onOpenDetailed) onOpenDetailed({ kind: 'shaft', item: shaft });
    });

    containerEl.querySelector('#btn-delete-selected')?.addEventListener('click', () => {
      store.commit((proj) => {
        const removedElIds = new Set(proj.elements.filter((e) => e.shaftId === shaft.id).map((e) => e.id));
        proj.shafts = proj.shafts.filter((s) => s.id !== shaft.id);
        proj.elements = proj.elements.filter((e) => e.shaftId !== shaft.id);
        proj.meshes = proj.meshes.filter((m) => !removedElIds.has(m.gear1Id) && !removedElIds.has(m.gear2Id));
        proj.planetaryStages = proj.planetaryStages.filter((p) =>
          p.sunShaftId !== shaft.id && p.carrierShaftId !== shaft.id && p.ringShaftId !== shaft.id && p.planetPinShaftId !== shaft.id
        );
      });
      store.setSelection(null);
    });
    return;
  }

  if (selection.kind === 'element') {
    const el = project.elements.find((e) => e.id === selection.id);
    if (!el) return;
    titleEl.textContent = `Element: ${el.name}`;

    const renderGearMountingBlock = (gearEl) => {
      const mg = computeGearMountingGeometry(gearEl, project);
      const mode = gearEl.mountingMode || 'auto';
      const brgs = mg.shaftBearings || [];
      const selA = Array.isArray(gearEl.supportBearingIds) ? (gearEl.supportBearingIds[0] || '') : '';
      const selB = Array.isArray(gearEl.supportBearingIds) ? (gearEl.supportBearingIds[1] || '') : '';
      const showControls = brgs.length !== 2 || mode !== 'auto';
      const summary = mg.hasSpan
        ? `d_sh = Ø${mg.dsh} mm · ${mg.mountType === 'cantilever' ? 'Overhung' : 'Symmetric'} · l = ${mg.bearingSpan} mm · s = ${mg.spanOffset} mm`
        : `d_sh = Ø${mg.dsh} mm · Using ISO Defaults for span/offset`;

      return `
        <div class="insp-card">
          <div class="insp-card-title">Mounting Geometry (ISO 6336 / 10300)</div>
          ${mg.warning ? `<div class="warning-banner" style="margin-bottom:6px;">⚠ ${mg.warning}</div>` : ''}
          <div style="font-size:11px;color:var(--text-muted);margin-bottom:${showControls ? '6px' : '0'};">${summary}</div>
          ${showControls ? `
            <div class="field-grid">
              <div class="field-row full">
                <label>Mounting Source</label>
                <select data-field="mountingMode">
                  <option value="auto" ${mode === 'auto' ? 'selected' : ''}>Auto (${brgs.length === 2 ? '2 Shaft Bearings' : brgs.length >= 3 ? 'Select 2 of ' + brgs.length + ' Bearings' : brgs.length + ' Bearing' + (brgs.length === 1 ? '' : 's')})</option>
                  <option value="manual" ${mode === 'manual' ? 'selected' : ''}>Manual Override (l, s, Arrangement)</option>
                  <option value="default" ${mode === 'default' ? 'selected' : ''}>Use ISO Defaults (Dismiss Warning)</option>
                </select>
              </div>
              ${mode === 'auto' && brgs.length >= 3 ? `
                <div class="field-row">
                  <label>Bearing A</label>
                  <select data-mount-brg="0">
                    <option value="">— Pick —</option>
                    ${brgs.map((b) => `<option value="${b.id}" ${b.id === selA ? 'selected' : ''}>${b.name} (z=${b.z})</option>`).join('')}
                  </select>
                </div>
                <div class="field-row">
                  <label>Bearing B</label>
                  <select data-mount-brg="1">
                    <option value="">— Pick —</option>
                    ${brgs.map((b) => `<option value="${b.id}" ${b.id === selB ? 'selected' : ''}>${b.name} (z=${b.z})</option>`).join('')}
                  </select>
                </div>
              ` : ''}
              ${mode === 'manual' ? `
                <div class="field-row"><label>Bearing Span l (mm)</label><input type="number" step="5" min="1" data-field="manualBearingSpan" value="${gearEl.manualBearingSpan ?? ''}" placeholder="e.g. 160" /></div>
                <div class="field-row"><label>Span Offset s (mm)</label><input type="number" step="1" min="0" data-field="manualSpanOffset" value="${gearEl.manualSpanOffset ?? 0}" /></div>
                <div class="field-row full">
                  <label>Arrangement</label>
                  <select data-field="manualMountType">
                    <option value="symmetric" ${(gearEl.manualMountType || 'symmetric') === 'symmetric' ? 'selected' : ''}>Symmetric between bearings</option>
                    <option value="cantilever" ${gearEl.manualMountType === 'cantilever' ? 'selected' : ''}>Cantilevered / Overhung</option>
                  </select>
                </div>
              ` : ''}
            </div>
          ` : ''}
        </div>
      `;
    };

    let specificHTML = '';
    if (el.type === 'cylindrical_gear') {
      const gearCodeById = new Map();
      let gNum = 0;
      for (const e of project.elements) {
        if (e.type === 'cylindrical_gear' || e.type === 'bevel_gear') {
          gNum += 1;
          gearCodeById.set(e.id, `G${gNum}`);
        }
      }
      const shaftLabelById = new Map(project.shafts.map((s, idx) => [s.id, `S${idx + 1}`]));
      const fmtGearOpt = (g) => {
        const gCode = gearCodeById.get(g.id) || 'G';
        const sCode = shaftLabelById.get(g.shaftId) || '';
        return `${gCode} · ${g.name} (${sCode ? `${sCode}, ` : ''}z=${g.teeth})`;
      };
      const otherGears = project.elements.filter((g) => g.type === 'cylindrical_gear' && g.id !== el.id && g.shaftId !== el.shaftId);
      const gearMeshes = project.meshes.filter((m) => m.gear1Id === el.id || m.gear2Id === el.id);
      const gearStats = kinematics?.gearMeshStatsById?.get(el.id) || null;
      const trainBadgeHTML = gearStats?.isIdler
        ? `<div class="field-row full" style="display:block;font-size:11px;color:#b45309;font-weight:600;background:rgba(217,119,6,0.10);border:1px solid rgba(217,119,6,0.35);border-radius:4px;padding:4px 7px;line-height:1.4;">⇄ Idler Gear (${gearStats.incomingCount} in / ${gearStats.outgoingCount} out) · ISO 6336-3 Y<sub>M</sub> = 0.70${gearStats.contactsPerRev > 1 ? ` · ${gearStats.contactsPerRev}× cyc/rev` : ''}</div>`
        : (gearStats && gearStats.contactsPerRev > 1
          ? `<div class="field-row full" style="display:block;font-size:11px;color:#1d4ed8;font-weight:600;background:rgba(37,99,235,0.08);border:1px solid rgba(37,99,235,0.3);border-radius:4px;padding:4px 7px;line-height:1.4;">⑂ Multi-Mesh Gear · ${gearStats.contactsPerRev}× load cycles/rev (Z<sub>NT</sub> / Y<sub>NT</sub>)</div>`
          : '');

      specificHTML = `
        <div class="insp-card">
          <div class="insp-card-title">Cylindrical Gear (ISO 21771 / 6336)</div>
          <div class="field-grid">
            <div class="field-row"><label>Teeth z</label><input type="number" min="6" data-field="teeth" value="${el.teeth}" /></div>
            <div class="field-row"><label>Normal Module m_n (mm)</label><input type="number" step="0.25" min="0.5" data-field="module" value="${el.module}" /></div>
            <div class="field-row"><label>Helix Angle β (°)</label><input type="number" step="0.5" min="0" max="45" data-field="helixAngle" value="${el.helixAngle}" /></div>
            <div class="field-row"><label>Face Width b (mm)</label><input type="number" step="1" min="4" data-field="faceWidth" value="${el.faceWidth}" /></div>
            <div class="field-row"><label title="0 = direct on shaft; >0 = explicit bore diameter (e.g. for bearing outer ring)">Gear Bore d_b (mm)</label><input type="number" step="1" min="0" data-field="bore" value="${Number(el.bore) || 0}" /></div>
            <div class="field-row"><label>Profile Shift x</label><input type="number" step="0.05" min="-2" max="2" data-field="profileShift" value="${Number(el.profileShift || 0)}" title="ISO 21771 profile shift coefficient x" /></div>
            <div class="field-row"><label>Ref. Pitch Dia d</label><input type="text" value="${formatQty(getPitchDiameter(el), 'length', unitSys)}" disabled /></div>
            <div class="field-row">
              <label>Tooth Type</label>
              <select data-field="toothType">
                <option value="spur" ${el.toothType === 'spur' ? 'selected' : ''}>Spur</option>
                <option value="helical" ${el.toothType === 'helical' ? 'selected' : ''}>Helical</option>
                <option value="double_helical" ${el.toothType === 'double_helical' ? 'selected' : ''}>Double-Helical</option>
              </select>
            </div>
            <div class="field-row">
              <label>Hand</label>
              <select data-field="hand">
                <option value="RH" ${el.hand === 'RH' ? 'selected' : ''}>Right (RH)</option>
                <option value="LH" ${el.hand === 'LH' ? 'selected' : ''}>Left (LH)</option>
                <option value="NONE" ${el.hand === 'NONE' ? 'selected' : ''}>None</option>
              </select>
            </div>
            <div class="field-row">
              <label title="ISO 6336-5 material quality grade">Material Quality</label>
              <select data-field="materialQuality">
                <option value="ML" ${el.materialQuality === 'ML' ? 'selected' : ''}>ML (Standard)</option>
                <option value="MQ" ${(el.materialQuality || 'MQ') === 'MQ' ? 'selected' : ''}>MQ (Industrial)</option>
                <option value="ME" ${el.materialQuality === 'ME' ? 'selected' : ''}>ME (High / Aerospace)</option>
              </select>
            </div>
            <div class="field-row full">
              <label>Shaft Connection</label>
              <select data-field="hubConnection">
                <option value="integral" ${normalizeShaftConnection(el.hubConnection) === 'integral' ? 'selected' : ''}>Integral (Part of Shaft)</option>
                <option value="spline" ${normalizeShaftConnection(el.hubConnection) === 'spline' ? 'selected' : ''}>Spline</option>
                <option value="key" ${normalizeShaftConnection(el.hubConnection) === 'key' ? 'selected' : ''}>Key</option>
                <option value="free" ${normalizeShaftConnection(el.hubConnection) === 'free' ? 'selected' : ''}>Free (Idler / Clutchable)</option>
              </select>
            </div>
            ${el.hubConnection === 'free' ? (() => {
              const engagedBy = project.elements.find((e) => e.type === 'coupling' && e.couplingType === 'clutch' && e.shaftId === el.shaftId && e.engagedGearId === el.id);
              return `<div class="field-row full" style="font-size:11px;color:${engagedBy ? '#15803d' : '#b45309'};font-weight:600;">
                ${engagedBy ? `✓ Engaged to shaft via ${engagedBy.name}` : '○ Free-spinning (unclutched / idler)'}
              </div>`;
            })() : ''}
            ${trainBadgeHTML}
            <div class="field-row full">
              <label>Meshed Partners (${gearMeshes.length})</label>
              <div style="display:flex;flex-direction:column;gap:4px;">
                ${gearMeshes.map((m) => {
                  const pid = m.gear1Id === el.id ? m.gear2Id : m.gear1Id;
                  const pg = project.elements.find((g) => g.id === pid);
                  return `<div style="display:flex;align-items:center;justify-content:space-between;gap:4px;background:var(--input-bg);border:1px solid var(--input-border);border-radius:4px;padding:3px 6px;font-size:11.5px;">
                    <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${pg ? fmtGearOpt(pg) : m.name}</span>
                    <div style="display:flex;gap:3px;flex-shrink:0;">
                      <button type="button" class="btn btn-xs" data-open-mesh="${m.id}" title="Open Detailed Cylindrical Gear Calculator for ${m.name}">Open ↗</button>
                      <button type="button" class="btn btn-xs btn-danger" data-unlink-mesh="${m.id}" title="Unlink mesh">×</button>
                    </div>
                  </div>`;
                }).join('')}
                <select id="mesh-partner-add">
                  <option value="">+ Add Meshed Partner…</option>
                  ${otherGears
                    .filter((g) => !project.meshes.some((m) => (m.gear1Id === el.id && m.gear2Id === g.id) || (m.gear2Id === el.id && m.gear1Id === g.id)))
                    .map((g) => `<option value="${g.id}">${fmtGearOpt(g)}</option>`).join('')}
                </select>
              </div>
            </div>
          </div>
          ${gearMeshes.length <= 1 ? '<button id="btn-open-detailed" class="btn btn-primary">Open Cylindrical Gear Calculator ↗</button>' : ''}
        </div>
        ${renderGearMountingBlock(el)}
      `;
    } else if (el.type === 'bevel_gear') {
      const gearCodeById = new Map();
      let gNum = 0;
      for (const e of project.elements) {
        if (e.type === 'cylindrical_gear' || e.type === 'bevel_gear') {
          gNum += 1;
          gearCodeById.set(e.id, `G${gNum}`);
        }
      }
      const shaftLabelById = new Map(project.shafts.map((s, idx) => [s.id, `S${idx + 1}`]));
      const fmtGearOpt = (g) => {
        const gCode = gearCodeById.get(g.id) || 'G';
        const sCode = shaftLabelById.get(g.shaftId) || '';
        return `${gCode} · ${g.name} (${sCode ? `${sCode}, ` : ''}z=${g.teeth})`;
      };
      const otherBevels = project.elements.filter((g) => g.type === 'bevel_gear' && g.id !== el.id && g.shaftId !== el.shaftId);
      const linkedMesh = project.meshes.find((m) => m.id === el.meshId);
      const partnerId = linkedMesh ? (linkedMesh.gear1Id === el.id ? linkedMesh.gear2Id : linkedMesh.gear1Id) : '';

      specificHTML = `
        <div class="insp-card">
          <div class="insp-card-title">Bevel Gear (ISO 23509 / 10300)</div>
          <div class="field-grid">
            <div class="field-row"><label>Teeth z</label><input type="number" min="6" data-field="teeth" value="${el.teeth}" /></div>
            <div class="field-row"><label>Outer Module m_et (mm)</label><input type="number" step="0.25" min="0.5" data-field="module" value="${el.module}" /></div>
            <div class="field-row"><label>Spiral Angle β_m (°)</label><input type="number" step="1" min="0" max="45" data-field="spiralAngle" value="${el.spiralAngle}" /></div>
            <div class="field-row"><label>Face Width b (mm)</label><input type="number" step="1" min="4" data-field="faceWidth" value="${el.faceWidth}" /></div>
            <div class="field-row"><label title="0 = direct on shaft; >0 = explicit bore diameter (e.g. for bearing outer ring)">Gear Bore d_b (mm)</label><input type="number" step="1" min="0" data-field="bore" value="${Number(el.bore) || 0}" /></div>
            <div class="field-row"><label title="Included shaft angle Σ between meshing bevel axes (e.g. 45°, 60°, 90°, 120°)">Shaft Angle Σ (°)</label><input type="number" step="5" min="10" max="170" data-field="shaftAngle" value="${Number(el.shaftAngle) || 90}" /></div>
            <div class="field-row">
              <label>Cone Facing</label>
              <select data-field="coneSide">
                <option value="1" ${Number(el.coneSide ?? 1) >= 0 ? 'selected' : ''}>+Z (Right)</option>
                <option value="-1" ${Number(el.coneSide ?? 1) < 0 ? 'selected' : ''}>−Z (Left)</option>
              </select>
            </div>
            <div class="field-row">
              <label>Tooth Type</label>
              <select data-field="toothType">
                <option value="spiral" ${el.toothType === 'spiral' ? 'selected' : ''}>Spiral</option>
                <option value="straight" ${el.toothType === 'straight' ? 'selected' : ''}>Straight</option>
                <option value="zerol" ${el.toothType === 'zerol' ? 'selected' : ''}>Zerol</option>
              </select>
            </div>
            <div class="field-row">
              <label>Hand</label>
              <select data-field="hand">
                <option value="LH" ${el.hand === 'LH' ? 'selected' : ''}>Left (LH)</option>
                <option value="RH" ${el.hand === 'RH' ? 'selected' : ''}>Right (RH)</option>
              </select>
            </div>
            <div class="field-row">
              <label title="ISO 6336-5 / ISO 10300 material quality grade">Material Quality</label>
              <select data-field="materialQuality">
                <option value="ML" ${el.materialQuality === 'ML' ? 'selected' : ''}>ML (Standard)</option>
                <option value="MQ" ${(el.materialQuality || 'MQ') === 'MQ' ? 'selected' : ''}>MQ (Industrial)</option>
                <option value="ME" ${el.materialQuality === 'ME' ? 'selected' : ''}>ME (High / Aerospace)</option>
              </select>
            </div>
            <div class="field-row full">
              <label>Shaft Connection</label>
              <select data-field="hubConnection">
                <option value="integral" ${normalizeShaftConnection(el.hubConnection) === 'integral' ? 'selected' : ''}>Integral (Part of Shaft)</option>
                <option value="spline" ${normalizeShaftConnection(el.hubConnection) === 'spline' ? 'selected' : ''}>Spline</option>
                <option value="key" ${normalizeShaftConnection(el.hubConnection) === 'key' ? 'selected' : ''}>Key</option>
                <option value="free" ${normalizeShaftConnection(el.hubConnection) === 'free' ? 'selected' : ''}>Free (Idler / Clutchable)</option>
              </select>
            </div>
            <div class="field-row full">
              <label>Meshed With</label>
              <select id="mesh-partner-select">
                <option value="">— Unlinked —</option>
                ${otherBevels.map((g) => `<option value="${g.id}" ${g.id === partnerId ? 'selected' : ''}>${fmtGearOpt(g)}</option>`).join('')}
              </select>
            </div>
          </div>
          <button id="btn-open-detailed" class="btn btn-primary">Open Bevel Gear Calculator ↗</button>
        </div>
        ${renderGearMountingBlock(el)}
      `;
    } else if (el.type === 'bearing') {
      const sameShaftGears = project.elements.filter(
        (g) => (g.type === 'cylindrical_gear' || g.type === 'bevel_gear') && g.shaftId === el.shaftId
      );
      const { inner: innerTgt, outer: outerTgt } = getBearingRaceTargets(el, project);
      const innerVal = innerTgt.kind === 'housing' ? 'housing' : `shaft:${innerTgt.shaftId || el.shaftId}`;
      const outerVal = outerTgt.kind === 'gear'
        ? `gear:${outerTgt.gearId}`
        : outerTgt.kind === 'shaft'
          ? `shaft:${outerTgt.shaftId || el.shaftId}`
          : 'housing';
      const relRPM = getBearingRelativeRPM(el, project, kinematics);
      const parentShaft = project.shafts.find((s) => s.id === el.shaftId);
      const coaxialShafts = parentShaft
        ? [parentShaft, ...project.shafts.filter((s) => s.id !== parentShaft.id && areShaftsCoaxial(parentShaft, s))]
        : [...project.shafts];
      const hollowCoaxialShafts = coaxialShafts.filter((s) =>
        (s.segments || []).some((seg) => (Number(seg.idBore) || 0) > 0)
      );
      const fmtShaftOD = (s) => {
        const seg = getShaftSegmentAt(s, s.id === el.shaftId ? el.z : Math.max(0, Math.min(getShaftTotalLength(s), (Number(el.z) || 0) + ((Number(parentShaft?.x) || 0) - (Number(s.x) || 0)))));
        return `${s.id === el.shaftId ? 'Mounted: ' : ''}${s.name} (OD Ø${seg.od} mm)`;
      };
      const fmtShaftBore = (s) => {
        const seg = getShaftSegmentAt(s, s.id === el.shaftId ? el.z : Math.max(0, Math.min(getShaftTotalLength(s), (Number(el.z) || 0) + ((Number(parentShaft?.x) || 0) - (Number(s.x) || 0)))));
        const idB = Number(seg.seg?.idBore) || 0;
        return `${s.id === el.shaftId ? 'Mounted: ' : ''}${s.name}${idB > 0 ? ` (ID Ø${idB} mm)` : ' (Solid at z)'}`;
      };
      specificHTML = `
        <div class="insp-card">
          <div class="insp-card-title">Rolling Bearing (ISO 281 / TS 16281)</div>
          <div class="field-grid">
            <div class="field-row full">
              <label>Bearing Type</label>
              <select data-field="bearingType">
                <option value="deep_groove" ${el.bearingType === 'deep_groove' ? 'selected' : ''}>Deep Groove Ball</option>
                <option value="angular_contact" ${el.bearingType === 'angular_contact' ? 'selected' : ''}>Angular Contact Ball</option>
                <option value="tapered_roller" ${el.bearingType === 'tapered_roller' ? 'selected' : ''}>Tapered Roller (TRB)</option>
                <option value="cylindrical_roller" ${el.bearingType === 'cylindrical_roller' ? 'selected' : ''}>Cylindrical Roller (CRB)</option>
                <option value="spherical_roller" ${el.bearingType === 'spherical_roller' ? 'selected' : ''}>Spherical Roller (SRB)</option>
              </select>
            </div>
            <div class="field-row">
              <label>Arrangement</label>
              <select data-field="arrangement">
                <option value="locating" ${el.arrangement === 'locating' ? 'selected' : ''}>Locating</option>
                <option value="floating" ${el.arrangement === 'floating' ? 'selected' : ''}>Floating</option>
              </select>
            </div>
            <div class="field-row">
              <label>Thrust Dir</label>
              <select data-field="contactDir">
                <option value="1" ${Number(el.contactDir) >= 0 ? 'selected' : ''}>+Z (Right)</option>
                <option value="-1" ${Number(el.contactDir) < 0 ? 'selected' : ''}>−Z (Left)</option>
              </select>
            </div>
            <div class="field-row"><label>Bore d (mm)</label><input type="number" step="1" min="4" data-field="bore" value="${el.bore}" /></div>
            <div class="field-row"><label>OD D (mm)</label><input type="number" step="1" min="10" data-field="od" value="${el.od}" /></div>
            <div class="field-row"><label>Width B (mm)</label><input type="number" step="1" min="4" data-field="width" value="${Number(el.width) || 24}" /></div>
            <div class="field-row full">
              <label title="Component mated to the bearing inner race (bore d) — restricted to coaxial shafts or stationary spindle">Inner Race Mates To</label>
              <select data-field="innerRaceTarget">
                <option value="housing" ${innerVal === 'housing' ? 'selected' : ''}>— Housing / Fixed Spindle (Ground) —</option>
                ${coaxialShafts.map((s) => `<option value="shaft:${s.id}" ${innerVal === `shaft:${s.id}` ? 'selected' : ''}>${fmtShaftOD(s)}</option>`).join('')}
              </select>
            </div>
            <div class="field-row full">
              <label title="Component mated to the bearing outer race (OD D) — restricted to housing, hollow coaxial shafts, or gears on this shaft">Outer Race Mates To</label>
              <select data-field="outerRaceTarget">
                <option value="housing" ${outerVal === 'housing' ? 'selected' : ''}>— Housing (Ground) —</option>
                ${hollowCoaxialShafts.length > 0 ? `
                  <optgroup label="Hollow Coaxial Shaft Bore">
                    ${hollowCoaxialShafts.map((s) => `<option value="shaft:${s.id}" ${outerVal === `shaft:${s.id}` ? 'selected' : ''}>${fmtShaftBore(s)}</option>`).join('')}
                  </optgroup>
                ` : ''}
                ${sameShaftGears.length > 0 ? `
                  <optgroup label="Gear Bore (Same Shaft)">
                    ${sameShaftGears.map((g) => `<option value="gear:${g.id}" ${outerVal === `gear:${g.id}` ? 'selected' : ''}>${g.name}${Number(g.bore) > 0 ? ` (Bore Ø${g.bore} mm)` : ' (No bore set)'}</option>`).join('')}
                  </optgroup>
                ` : ''}
              </select>
            </div>
            <div class="field-row full" style="font-size:11px;color:var(--text-muted);margin-top:-2px;">
              Relative Speed: <strong>Δn = ${relRPM.toFixed(1)} rpm</strong>
            </div>
          </div>
          <button id="btn-open-detailed" class="btn btn-primary">Open Bearing Calculator ↗</button>
        </div>
      `;
    } else if (el.type === 'power_input') {
      const dType = el.driveType || 'direct';
      const Dp = Math.max(10, Number(el.pitchDiameter) || 160);
      const F0 = Math.max(0, Number(el.pretensionN) || 0);
      const rpm = Math.abs(Number(el.speedRPM) || 0);
      const T = rpm > 1e-6 ? (Math.abs(Number(el.powerKW) || 0) * 30000) / (Math.PI * rpm) : 0;
      const Fe = (2000 * T) / Dp;
      const Fhub = dType === 'direct' ? 0 : (2 * F0 + Fe);

      // Detect kinematic speed/direction incompatibility for this motor (only when connected & standard mode)
      const isConn = isElementConnectedToShaft(el, project);
      const ctrlMode = el.controlMode || 'power_speed';
      const isVariator = ctrlMode === 'speed_variator';
      const isAssist = ctrlMode === 'power_assist';
      const inRes = (kinematics.inputs || []).find((x) => x.elementId === el.id);
      const compat = (isConn && !isVariator && !isAssist && !kinematics.summary?.solvedSimultaneously)
        ? detectMotorIncompatibility(el, project, kinematics)
        : { incompatible: false };

      specificHTML = `
        <div class="insp-card">
          <div class="insp-card-title">
            <span>${isVariator ? 'Variator (MG / Hydrostat)' : isAssist ? 'Power Assist Motor (MG2)' : 'Power Input'}</span>
            ${!isConn ? '<span class="validation-badge" style="background:#f1f5f9;color:#475569;border:1px solid #cbd5e1;">Disconnected</span>' : ''}
            ${inRes?.modeLabel === 'Generating' || inRes?.modeLabel === 'Regenerating' ? `<span class="validation-badge" style="background:#dbeafe;color:#1d4ed8;border:1px solid #93c5fd;">${inRes.modeLabel}</span>` : ''}
            ${compat.incompatible ? '<span class="validation-badge warn">Conflict</span>' : ''}
          </div>
          ${compat.incompatible ? `
            <div class="warning-banner" style="margin-bottom:4px;">
              ⚠ ${compat.reason}
              <button id="btn-snap-motor" type="button" class="btn btn-xs btn-primary" style="margin-top:5px;width:100%;">
                Reset to Compatible (${compat.targetRPM.toFixed(1)} rpm ${compat.targetDir > 0 ? 'CW' : 'CCW'})
              </button>
            </div>
          ` : ''}
          <div class="field-grid">
            <div class="field-row full">
              <label>Control Mode</label>
              <select data-field="controlMode">
                <option value="power_speed" ${ctrlMode === 'power_speed' ? 'selected' : ''}>Power &amp; Speed Source (Prime Mover)</option>
                <option value="speed_variator" ${isVariator ? 'selected' : ''}>Speed-Controlled Variator (MG1 / Hydrostat)</option>
                <option value="power_assist" ${isAssist ? 'selected' : ''}>Power Assist — Follows Shaft Speed (MG2)</option>
              </select>
            </div>
            <div class="field-row full">
              <label>Shaft Connection</label>
              <select data-field="hubConnection">
                <option value="integral" ${normalizeShaftConnection(el.hubConnection) === 'integral' ? 'selected' : ''}>Integral (Part of Shaft)</option>
                <option value="spline" ${normalizeShaftConnection(el.hubConnection) === 'spline' ? 'selected' : ''}>Spline</option>
                <option value="key" ${normalizeShaftConnection(el.hubConnection) === 'key' ? 'selected' : ''}>Key</option>
                <option value="free" ${normalizeShaftConnection(el.hubConnection) === 'free' ? 'selected' : ''}>Free (Idler / Clutchable)</option>
              </select>
            </div>
            ${isAssist ? `
              <div class="field-row full">
                <label title="Signed assist power in kW (+ = motoring/assist, 0 = coasting, − = regenerating)">Assist Power (kW, signed)</label>
                <input type="number" step="1" data-field="powerKW" value="${el.powerKW}" />
              </div>
            ` : !isVariator ? `
              <div class="field-row"><label>Power (kW)</label><input type="number" step="1" min="0" data-field="powerKW" value="${el.powerKW}" /></div>
              <div class="field-row"><label>Speed (rpm)</label><input type="number" step="10" min="0" data-field="speedRPM" value="${el.speedRPM}" /></div>
              <div class="field-row">
                <label>Rotation Direction</label>
                <select data-field="direction">
                  <option value="1" ${el.direction >= 0 ? 'selected' : ''}>+1 (CW)</option>
                  <option value="-1" ${el.direction < 0 ? 'selected' : ''}>−1 (CCW)</option>
                </select>
              </div>
            ` : `
              <div class="field-row full">
                <label title="Signed variator speed in RPM (positive = CW, 0 = locked, negative = CCW / reverse)">Controlled Speed (rpm, signed)</label>
                <input type="number" step="50" data-field="speedRPM" value="${el.speedRPM}" />
              </div>
            `}
            <div class="field-row"><label>Width (mm)</label><input type="number" step="2" min="4" data-field="width" value="${Number(el.width) || 20}" /></div>
            <div class="field-row full">
              <label>Drive Connection</label>
              <select data-field="driveType">
                <option value="direct" ${dType === 'direct' ? 'selected' : ''}>Direct Coupling</option>
                <option value="belt_pulley" ${dType === 'belt_pulley' ? 'selected' : ''}>Belt Pulley</option>
                <option value="chain_sprocket" ${dType === 'chain_sprocket' ? 'selected' : ''}>Chain Sprocket</option>
              </select>
            </div>
            ${dType !== 'direct' ? `
              <div class="field-row"><label>Pitch Dia D_p (mm)</label><input type="number" step="5" min="20" data-field="pitchDiameter" value="${Dp}" /></div>
              <div class="field-row"><label>Pretension F₀ / strand (N)</label><input type="number" step="50" min="0" data-field="pretensionN" value="${F0}" /></div>
              <div class="field-row"><label>Pull Angle φ (°)</label><input type="number" step="15" data-field="pullAngleDeg" value="${el.pullAngleDeg ?? 270}" /></div>
              <div class="field-row"><label>Total Radial Pull</label><input type="text" value="${formatQty(Fhub, 'force', unitSys)}" disabled /></div>
            ` : ''}
          </div>
          ${inRes ? `
            <div class="empty-state">
              Mode: <strong>${inRes.modeLabel}</strong><br/>
              Solved Power: <strong>${inRes.powerKW >= 0 ? '+' : ''}${formatQty(inRes.powerKW, 'power', unitSys)}</strong><br/>
              Solved Torque: <strong>${formatQty(inRes.torqueNm, 'torque', unitSys)}</strong>
            </div>
          ` : ''}
        </div>
      `;
    } else if (el.type === 'power_output') {
      const isOutConn = isElementConnectedToShaft(el, project);
      const loadMode = el.loadMode || 'power_split';
      const isFixedTorque = loadMode === 'fixed_torque';
      const pct = getOutputSplitPct(el);
      const totalPct = kinematics.summary?.totalOutputSplitPct ?? pct;
      const otherPctSum = Math.max(0, totalPct - (isOutConn ? pct : 0));
      const remainderPct = Math.max(0, Math.round((100 - otherPctSum) * 10) / 10);
      const outRes = (kinematics.outputs || []).find((o) => o.elementId === el.id);
      const splitOk = isFixedTorque || !isOutConn || Math.abs(totalPct - 100) <= 0.1;
      const dType = el.driveType || 'direct';
      const Dp = Math.max(10, Number(el.pitchDiameter) || 200);
      const F0 = Math.max(0, Number(el.pretensionN) || 0);
      const Fe = outRes ? (2000 * Math.abs(outRes.torqueNm)) / Dp : 0;
      const Fhub = dType === 'direct' ? 0 : (2 * F0 + Fe);

      specificHTML = `
        <div class="insp-card">
          <div class="insp-card-title">
            <span>Power Output &amp; Load</span>
            ${!isOutConn
              ? '<span class="validation-badge" style="background:#f1f5f9;color:#475569;border:1px solid #cbd5e1;">Disconnected</span>'
              : isFixedTorque
                ? '<span class="validation-badge ok">Fixed Torque</span>'
                : `<span class="validation-badge ${splitOk ? 'ok' : 'warn'}">Sum: ${totalPct.toFixed(0)}%</span>`}
          </div>
          ${!splitOk ? `
            <div class="warning-banner" style="margin-bottom:4px;">
              ⚠ Output splits sum to ${totalPct.toFixed(1)}% (must be 100%).
              <div style="display:flex;gap:4px;margin-top:5px;">
                <button id="btn-snap-output-rem" type="button" class="btn btn-xs btn-primary" style="flex:1;">Snap to ${remainderPct}%</button>
                <button id="btn-normalize-splits" type="button" class="btn btn-xs" style="flex:1;">Normalize All</button>
              </div>
            </div>
          ` : ''}
          <div class="field-grid">
            <div class="field-row full">
              <label>Load Mode</label>
              <select data-field="loadMode">
                <option value="power_split" ${!isFixedTorque ? 'selected' : ''}>% Power Split</option>
                <option value="fixed_torque" ${isFixedTorque ? 'selected' : ''}>Fixed Load Torque (N·m)</option>
              </select>
            </div>
            <div class="field-row full">
              <label>Shaft Connection</label>
              <select data-field="hubConnection">
                <option value="integral" ${normalizeShaftConnection(el.hubConnection) === 'integral' ? 'selected' : ''}>Integral (Part of Shaft)</option>
                <option value="spline" ${normalizeShaftConnection(el.hubConnection) === 'spline' ? 'selected' : ''}>Spline</option>
                <option value="key" ${normalizeShaftConnection(el.hubConnection) === 'key' ? 'selected' : ''}>Key</option>
                <option value="free" ${normalizeShaftConnection(el.hubConnection) === 'free' ? 'selected' : ''}>Free (Idler / Clutchable)</option>
              </select>
            </div>
            ${!isFixedTorque ? `
              <div class="field-row">
                <label>Power Split (%)</label>
                <input type="number" step="5" min="0" max="100" data-field="powerSplitPct" value="${pct}" />
              </div>
            ` : `
              <div class="field-row">
                <label>Load Torque (N·m)</label>
                <input type="number" step="10" min="0" data-field="loadTorqueNm" value="${Number(el.loadTorqueNm ?? 200)}" />
              </div>
            `}
            <div class="field-row">
              <label>Width (mm)</label>
              <input type="number" step="2" min="4" data-field="width" value="${Number(el.width) || 20}" />
            </div>
            <div class="field-row full">
              <label>Drive Connection</label>
              <select data-field="driveType">
                <option value="direct" ${dType === 'direct' ? 'selected' : ''}>Direct Coupling</option>
                <option value="belt_pulley" ${dType === 'belt_pulley' ? 'selected' : ''}>Belt Pulley</option>
                <option value="chain_sprocket" ${dType === 'chain_sprocket' ? 'selected' : ''}>Chain Sprocket</option>
              </select>
            </div>
            ${dType !== 'direct' ? `
              <div class="field-row"><label>Pitch Dia D_p (mm)</label><input type="number" step="5" min="20" data-field="pitchDiameter" value="${Dp}" /></div>
              <div class="field-row"><label>Pretension F₀ / strand (N)</label><input type="number" step="50" min="0" data-field="pretensionN" value="${F0}" /></div>
              <div class="field-row"><label>Pull Angle φ (°)</label><input type="number" step="15" data-field="pullAngleDeg" value="${el.pullAngleDeg ?? 270}" /></div>
              <div class="field-row"><label>Total Radial Pull</label><input type="text" value="${formatQty(Fhub, 'force', unitSys)}" disabled /></div>
            ` : ''}
          </div>
          ${outRes ? `
            <div class="empty-state">
              Consumed Power: <strong>${formatQty(outRes.powerKW, 'power', unitSys)}</strong><br/>
              Output Torque: <strong>${formatQty(outRes.torqueNm, 'torque', unitSys)}</strong><br/>
              Speed: <strong>${formatQty(outRes.speedRPM, 'speed', unitSys)}</strong>
            </div>
          ` : ''}
        </div>
      `;
    } else if (el.type === 'coupling') {
      const cType = el.couplingType || 'flexible';
      const codeById = new Map();
      const counts = { G: 0, I: 0, O: 0 };
      for (const e of project.elements) {
        if (e.type === 'cylindrical_gear' || e.type === 'bevel_gear') {
          counts.G += 1;
          codeById.set(e.id, `G${counts.G}`);
        } else if (e.type === 'power_input') {
          counts.I += 1;
          codeById.set(e.id, `I${counts.I}`);
        } else if (e.type === 'power_output') {
          counts.O += 1;
          codeById.set(e.id, `O${counts.O}`);
        }
      }
      const clutchableTypes = new Set(['cylindrical_gear', 'bevel_gear', 'power_input', 'power_output']);
      const freeElsOnShaft = project.elements.filter(
        (g) => clutchableTypes.has(g.type) && g.shaftId === el.shaftId && g.hubConnection === 'free'
      );
      const fmtClutchOpt = (g) => {
        const code = codeById.get(g.id) || '';
        const extra = (g.type === 'cylindrical_gear' || g.type === 'bevel_gear') ? ` (z=${g.teeth})` : '';
        return `${code ? `${code} · ` : ''}${g.name}${extra}`;
      };
      const el1Id = el.engagedElement1Id || (el.clutchState === undefined ? el.engagedGearId : null) || '';
      const el2Id = el.engagedElement2Id || '';
      const el1Obj = freeElsOnShaft.find((g) => g.id === el1Id);
      const el2Obj = freeElsOnShaft.find((g) => g.id === el2Id);
      const curState = el.clutchState || (el.engagedGearId ? 'element1' : 'neutral');

      const reqAxialSpace = (Number(el.width) || 40) + Math.max(0, Number(el.axialTravel) || 0);
      specificHTML = `
        <div class="insp-card">
          <div class="insp-card-title">
            <span>Coupling / Clutch · Required Axial Space: <strong style="color:var(--result-accent);font-family:var(--mono-font);">${formatQty(reqAxialSpace, 'length', unitSys)}</strong></span>
          </div>
          <div class="field-grid">
            <div class="field-row full">
              <label>Type</label>
              <select data-field="couplingType">
                <option value="flexible" ${cType === 'flexible' ? 'selected' : ''}>Flexible Coupling</option>
                <option value="rigid" ${cType === 'rigid' ? 'selected' : ''}>Rigid Coupling</option>
                <option value="clutch" ${cType === 'clutch' ? 'selected' : ''}>Clutch / Synchronizer</option>
              </select>
            </div>
            <div class="field-row">
              <label>Overall Width (mm)</label>
              <input type="number" step="2" min="4" data-field="width" value="${Number(el.width) || 40}" />
            </div>
            <div class="field-row">
              <label>Axial Travel (mm)</label>
              <input type="number" step="1" min="0" data-field="axialTravel" value="${Math.max(0, Number(el.axialTravel) || 0)}" />
            </div>
            <div class="field-row">
              <label>Interface 1</label>
              <select data-field="shaftConnection">
                <option value="keyway" ${(el.shaftConnection || 'keyway') === 'keyway' ? 'selected' : ''}>Keyway (DIN 6885)</option>
                <option value="spline" ${el.shaftConnection === 'spline' ? 'selected' : ''}>Spline (DIN 5480)</option>
              </select>
            </div>
            <div class="field-row">
              <label>Engaged Width 1 (mm)</label>
              <input type="number" step="1" min="2" data-field="engagedWidth1" value="${Number(el.engagedWidth1) || Math.round((Number(el.width) || 40) * 0.45)}" />
            </div>
            <div class="field-row full">
              <label style="display:flex;align-items:center;gap:6px;cursor:pointer;color:var(--text-main);">
                <input type="checkbox" id="chk-coup-dual" ${el.hasSecondInterface ? 'checked' : ''} style="accent-color:var(--primary-color);" />
                <span>Enable Interface 2</span>
              </label>
            </div>
            ${el.hasSecondInterface ? `
              <div class="field-row">
                <label>Interface 2</label>
                <select data-field="secondConnection">
                  <option value="spline" ${(el.secondConnection || 'spline') === 'spline' ? 'selected' : ''}>Spline (DIN 5480)</option>
                  <option value="keyway" ${el.secondConnection === 'keyway' ? 'selected' : ''}>Keyway (DIN 6885)</option>
                </select>
              </div>
              <div class="field-row">
                <label>Engaged Width 2 (mm)</label>
                <input type="number" step="1" min="2" data-field="engagedWidth2" value="${Number(el.engagedWidth2) || Math.round((Number(el.width) || 40) * 0.45)}" />
              </div>
            ` : ''}
            <div class="field-row full">
              <label style="display:flex;align-items:center;gap:6px;cursor:pointer;color:var(--text-main);">
                <input type="checkbox" id="chk-coup-triple" ${el.hasThirdInterface ? 'checked' : ''} style="accent-color:var(--primary-color);" />
                <span>Enable Interface 3</span>
              </label>
            </div>
            ${el.hasThirdInterface ? `
              <div class="field-row">
                <label>Interface 3</label>
                <select data-field="thirdConnection">
                  <option value="spline" ${(el.thirdConnection || 'spline') === 'spline' ? 'selected' : ''}>Spline (DIN 5480)</option>
                  <option value="keyway" ${el.thirdConnection === 'keyway' ? 'selected' : ''}>Keyway (DIN 6885)</option>
                </select>
              </div>
              <div class="field-row">
                <label>Engaged Width 3 (mm)</label>
                <input type="number" step="1" min="2" data-field="engagedWidth3" value="${Number(el.engagedWidth3) || Number(el.engagedWidth2) || Math.round((Number(el.width) || 40) * 0.45)}" />
              </div>
            ` : ''}
            ${cType !== 'clutch' ? `
              <div class="field-row full">
                <label title="Optional 1:1 coaxial shaft-to-shaft speed &amp; torque transfer (e.g. Differential output → Planetary sun)">Linked Coaxial Shaft</label>
                <select data-field="linkedShaftId">
                  <option value="" ${!el.linkedShaftId ? 'selected' : ''}>— None (Local Only) —</option>
                  ${project.shafts.filter((s) => s.id !== el.shaftId).map((s) => `<option value="${s.id}" ${el.linkedShaftId === s.id ? 'selected' : ''}>${s.name}</option>`).join('')}
                </select>
              </div>
            ` : ''}
            ${cType === 'clutch' ? `
              <div class="field-row full">
                <label>State</label>
                <select data-field="clutchState">
                  <option value="neutral" ${curState === 'neutral' ? 'selected' : ''}>Neutral (Disengaged)</option>
                  <option value="element1" ${curState === 'element1' ? 'selected' : ''}>Element 1${el1Obj ? ` (${fmtClutchOpt(el1Obj)})` : ''}</option>
                  <option value="element2" ${curState === 'element2' ? 'selected' : ''}>Element 2${el2Obj ? ` (${fmtClutchOpt(el2Obj)})` : ''}</option>
                </select>
              </div>
              <div class="field-row full">
                <label>Element 1 (Side 1)</label>
                <select data-field="engagedElement1Id">
                  <option value="" ${!el1Id ? 'selected' : ''}>— None —</option>
                  ${freeElsOnShaft.map((g) => `<option value="${g.id}" ${el1Id === g.id ? 'selected' : ''}>${fmtClutchOpt(g)}</option>`).join('')}
                </select>
              </div>
              <div class="field-row full">
                <label>Element 2 (Side 2)</label>
                <select data-field="engagedElement2Id">
                  <option value="" ${!el2Id ? 'selected' : ''}>— None —</option>
                  ${freeElsOnShaft.map((g) => `<option value="${g.id}" ${el2Id === g.id ? 'selected' : ''}>${fmtClutchOpt(g)}</option>`).join('')}
                </select>
              </div>
              ${freeElsOnShaft.length === 0 ? `
                <div class="field-row full" style="font-size:11px;color:var(--text-muted);">
                  Set a gear, motor, or load's Hub Connection to <strong>Free on Shaft (Clutchable)</strong> to engage it with this clutch.
                </div>
              ` : ''}
            ` : ''}
          </div>
          <button id="btn-open-detailed" class="btn btn-primary" style="margin-top:6px;">Open Keyway / Spline Designer ↗</button>
        </div>
      `;
    }

      const elW = getElementAxialWidth(el);
      const zRef = el.zRef || 'center';
      const refZVal = getElementRefZ(el);
      const zLeft = (Number(el.z) || 0) - elW / 2;
      const zRight = (Number(el.z) || 0) + elW / 2;

      // Detect positioning warnings for this element so we can offer one-click Snap actions
      const snapActions = [];
      const hostShaft = project.shafts.find((s) => s.id === el.shaftId);
      const hostLen = hostShaft ? getShaftTotalLength(hostShaft) : 0;
      if (el.type === 'coupling') {
        const bodyW = Math.max(0, Number(el.width) || 40);
        const eng1 = Math.min(bodyW, Math.max(0, Number(el.engagedWidth1) || bodyW * 0.45));
        const shOv = Math.max(0, Math.min(hostLen, zRight) - Math.max(0, zLeft));
        if (hostShaft && shOv < eng1 - 1e-3) {
          snapActions.push({
            kind: 'coupling_to_shaft',
            msg: `Engaged width on "${hostShaft.name}" is ${shOv.toFixed(1)} mm (needs ${eng1.toFixed(1)} mm).`,
            btnLabel: 'Snap Coupling onto Shaft'
          });
        }
        if (el.couplingType === 'clutch') {
          const slots = [
            { slot: 1, id: el.engagedElement1Id || (el.clutchState === undefined ? el.engagedGearId : null), label: 'Element 1' },
            { slot: 2, id: el.engagedElement2Id, label: 'Element 2' }
          ];
          for (const sl of slots) {
            if (!sl.id) continue;
            const tgt = project.elements.find((x) => x.id === sl.id);
            if (!tgt || tgt.shaftId !== el.shaftId) continue;
            const tw = getElementAxialWidth(tgt);
            const tz = Number(tgt.z) || 0;
            const ov = Math.max(0, Math.min(zRight, tz + tw / 2) - Math.max(zLeft, tz - tw / 2));
            const reqEng = getClutchRequiredEngagedWidth(el, sl.slot);
            if (Math.abs(ov - reqEng) > 0.5) {
              snapActions.push({
                kind: 'snap_clutch_to_element',
                clutchId: el.id,
                targetId: tgt.id,
                slot: sl.slot,
                msg: `${sl.label} "${tgt.name}" overlap is ${ov.toFixed(1)} mm (should be ${reqEng.toFixed(1)} mm).`,
                btnLabel: `Snap Clutch to ${sl.label} "${tgt.name}"`
              });
            }
          }
        }
      } else {
        // Check if this element is associated with any clutch on the same shaft
        let isClutched = false;
        for (const c of project.elements) {
          if (c.type !== 'coupling' || c.couplingType !== 'clutch' || c.shaftId !== el.shaftId) continue;
          const e1 = c.engagedElement1Id || (c.clutchState === undefined ? c.engagedGearId : null);
          const e2 = c.engagedElement2Id;
          const slot = e1 === el.id ? 1 : (e2 === el.id ? 2 : 0);
          if (!slot) continue;
          isClutched = true;
          const cw = getElementAxialWidth(c);
          const cz = Number(c.z) || 0;
          const ov = Math.max(0, Math.min(zRight, cz + cw / 2) - Math.max(zLeft, cz - cw / 2));
          const reqEng = getClutchRequiredEngagedWidth(c, slot);
          if (Math.abs(ov - reqEng) > 0.5) {
            snapActions.push({
              kind: 'snap_element_to_clutch',
              clutchId: c.id,
              targetId: el.id,
              slot,
              msg: `Overlap with clutch "${c.name}" is ${ov.toFixed(1)} mm (should be ${reqEng.toFixed(1)} mm).`,
              btnLabel: `Snap to Clutch "${c.name}"`
            });
          }
        }
        const allowOffShaft = (el.type === 'power_input' || el.type === 'power_output') && el.hubConnection === 'free' && isClutched;
        if (hostShaft && !allowOffShaft && (zLeft < -1e-3 || zRight > hostLen + 1e-3)) {
          snapActions.push({
            kind: 'element_to_shaft',
            msg: `Span [${zLeft.toFixed(1)}, ${zRight.toFixed(1)} mm] extends outside "${hostShaft.name}" [0, ${hostLen} mm].`,
            btnLabel: 'Snap Inside Shaft Bounds'
          });
        }

        // Diameter compatibility snap actions for Bearings & Gears
        if (el.type === 'bearing' && hostShaft) {
          const { inner: innerTgt, outer: outerTgt } = getBearingRaceTargets(el, project);
          const brgBore = Number(el.bore) || 0;
          const brgOD = Number(el.od) || 0;
          if (innerTgt.kind === 'shaft' && innerTgt.shaft && Math.abs(brgBore - innerTgt.diameter) > 0.5) {
            snapActions.push({
              kind: 'match_brg_bore_to_shaft',
              targetDia: innerTgt.diameter,
              msg: `Bearing inner bore Ø${brgBore} mm ≠ "${innerTgt.shaft.name}" OD Ø${innerTgt.diameter} mm.`,
              btnLabel: `Match Bearing Bore → Ø${innerTgt.diameter} mm`
            });
          }
          if (outerTgt.kind === 'shaft' && outerTgt.shaft) {
            if (outerTgt.diameter > 0 && Math.abs(brgOD - outerTgt.diameter) > 0.5) {
              snapActions.push({
                kind: 'match_brg_od_to_gear',
                targetDia: outerTgt.diameter,
                msg: `Bearing outer OD Ø${brgOD} mm ≠ "${outerTgt.shaft.name}" internal bore Ø${outerTgt.diameter} mm.`,
                btnLabel: `Match Bearing OD → Ø${outerTgt.diameter} mm`
              });
            }
          } else if (outerTgt.kind === 'gear' && outerTgt.gear) {
            const g = outerTgt.gear;
            const gBore = Number(g.bore) || 0;
            if (gBore <= 0) {
              snapActions.push({
                kind: 'set_gear_bore',
                gearId: g.id,
                targetDia: brgOD,
                msg: `Associated gear "${g.name}" has no bore diameter set.`,
                btnLabel: `Set "${g.name}" Bore → Ø${brgOD} mm`
              });
            } else if (Math.abs(brgOD - gBore) > 0.5) {
              snapActions.push({
                kind: 'match_brg_od_to_gear',
                targetDia: gBore,
                msg: `Bearing OD Ø${brgOD} mm ≠ "${g.name}" bore Ø${gBore} mm.`,
                btnLabel: `Match Bearing OD → Ø${gBore} mm`
              });
            }
          }
        } else if ((el.type === 'cylindrical_gear' || el.type === 'bevel_gear') && hostShaft && el.hubConnection !== 'integral') {
          const assocBrg = project.elements.find((b) => b.type === 'bearing' && b.mountedGearId === el.id);
          const gBore = Number(el.bore) || 0;
          if (assocBrg) {
            const brgOD = Number(assocBrg.od) || 0;
            if (Math.abs(gBore - brgOD) > 0.5) {
              snapActions.push({
                kind: 'set_gear_bore',
                gearId: el.id,
                targetDia: brgOD,
                msg: `Gear bore Ø${gBore} mm ≠ associated bearing "${assocBrg.name}" OD Ø${brgOD} mm.`,
                btnLabel: `Match Gear Bore → Ø${brgOD} mm`
              });
            }
          } else if (gBore > 0) {
            const segOD = getShaftSegmentAt(hostShaft, el.z).od;
            if (Math.abs(gBore - segOD) > 0.5) {
              snapActions.push({
                kind: 'set_gear_bore',
                gearId: el.id,
                targetDia: segOD,
                msg: `Gear bore Ø${gBore} mm ≠ "${hostShaft.name}" diameter Ø${segOD} mm.`,
                btnLabel: `Match Gear Bore → Ø${segOD} mm`
              });
            }
          }
        }
      }

    containerEl.innerHTML = `
      <div class="insp-card">
        <div class="insp-card-title">Placement</div>
        ${snapActions.map((act, idx) => `
          <div class="warning-banner" style="margin-bottom:6px;">
            ⚠ ${act.msg}
            <button type="button" class="btn btn-xs btn-primary" data-snap-idx="${idx}" style="margin-top:4px;width:100%;">${act.btnLabel}</button>
          </div>
        `).join('')}
        <div class="field-grid">
          <div class="field-row full"><label>Name</label><input type="text" data-field="name" value="${el.name}" /></div>
          <div class="field-row">
            <label>Axial Position z (mm)</label>
            <input type="number" step="1" data-field="refZ" value="${Number(refZVal.toFixed(2))}" />
          </div>
          <div class="field-row">
            <label>Reference Plane</label>
            <select data-field="zRef">
              <option value="left" ${zRef === 'left' ? 'selected' : ''}>Left Face</option>
              <option value="center" ${zRef === 'center' ? 'selected' : ''}>Midplane</option>
              <option value="right" ${zRef === 'right' ? 'selected' : ''}>Right Face</option>
            </select>
          </div>
          ${elW > 0 ? `
            <div class="field-row full" style="font-size:10.5px;color:var(--text-muted);">
              <span>Span: <strong>${zLeft.toFixed(1)} – ${zRight.toFixed(1)} mm</strong> · Midplane: ${Number(el.z).toFixed(1)} mm</span>
            </div>
          ` : ''}
          ${hostShaft && elW > 0 ? (() => {
            const segInfo = getShaftSegmentAt(hostShaft, el.z);
            return `
              <div class="field-row full" style="gap:4px;">
                <label style="font-size:10.5px;">Segment #${segInfo.index + 1} (${segInfo.zStart.toFixed(0)}–${segInfo.zEnd.toFixed(0)} mm, Ø${segInfo.od} mm)</label>
                <div style="display:flex;gap:4px;">
                  <button type="button" id="btn-snap-seg-left" class="btn btn-xs" style="flex:1;" title="Align component Left Face to Segment #${segInfo.index + 1} left edge (${segInfo.zStart} mm)">⇤ Seg Left</button>
                  <button type="button" id="btn-snap-seg-mid" class="btn btn-xs" style="flex:1;" title="Center component Midplane on Segment #${segInfo.index + 1}">Seg Mid</button>
                  <button type="button" id="btn-snap-seg-right" class="btn btn-xs" style="flex:1;" title="Align component Right Face to Segment #${segInfo.index + 1} right edge (${segInfo.zEnd} mm)">Seg Right ⇥</button>
                </div>
              </div>
            `;
          })() : ''}
          <div class="field-row full">
            <label>Mounted Shaft</label>
            <select data-field="shaftId">
              ${project.shafts.map((s) => `<option value="${s.id}" ${s.id === el.shaftId ? 'selected' : ''}>${s.name}</option>`).join('')}
            </select>
          </div>
          <div class="field-row">
            <label>Label Size (×)</label>
            <input type="number" step="0.1" min="0.6" max="2.2" data-field="labelScale" value="${(el.labelScale || 1.0).toFixed(1)}" />
          </div>
          <div class="field-row" style="justify-content:flex-end;">
            <button id="btn-reset-label" class="btn btn-sm" style="margin-top:14px;">Reset Label Pos</button>
          </div>
          <div class="field-row full" style="gap:4px;">
            <label>3D Display</label>
            <div style="display:flex;gap:6px;">
              <button type="button" id="btn-toggle-hide-3d" class="btn btn-sm ${el.hidden3D ? 'active' : ''}" style="flex:1;display:inline-flex;align-items:center;justify-content:center;gap:5px;" title="Hide or show this component in the 3D view">${el.hidden3D ? `${ICON_EYE_OFF_15}<span>Hidden</span>` : `${ICON_EYE_15}<span>Visible</span>`}</button>
              <button type="button" id="btn-toggle-trans-3d" class="btn btn-sm ${el.transparent3D ? 'active' : ''}" style="flex:1;display:inline-flex;align-items:center;justify-content:center;gap:5px;" title="Toggle translucent display in the 3D view">${ICON_TRANS_15}<span>${el.transparent3D ? 'Transparent' : 'Opaque'}</span></button>
            </div>
          </div>
          <div class="field-row full" style="gap:4px;">
            <label>2D Layer Order</label>
            <div style="display:grid;grid-template-columns:repeat(4,1fr);gap:4px;">
              <button type="button" class="btn btn-xs" data-layer-op="back" title="Send to Back (Ctrl+[)">⤓ Back</button>
              <button type="button" class="btn btn-xs" data-layer-op="backward" title="Send Backward ([)">↓ Bwd</button>
              <button type="button" class="btn btn-xs" data-layer-op="forward" title="Bring Forward (])">↑ Fwd</button>
              <button type="button" class="btn btn-xs" data-layer-op="front" title="Bring to Front (Ctrl+])">⤒ Front</button>
            </div>
          </div>
        </div>
      </div>
      ${specificHTML}
      <button id="btn-delete-selected" class="btn btn-danger">Delete Element</button>
    `;

    const numericFields = new Set(['z', 'refZ', 'labelScale', 'teeth', 'module', 'helixAngle', 'spiralAngle', 'shaftAngle', 'coneSide', 'profileShift', 'faceWidth', 'bore', 'od', 'width', 'axialTravel', 'engagedWidth1', 'engagedWidth2', 'engagedWidth3', 'powerKW', 'speedRPM', 'direction', 'contactDir', 'powerSplitPct', 'loadTorqueNm', 'pitchDiameter', 'pretensionN', 'pullAngleDeg']);
    bindBasicFields(containerEl, (field, val) => {
      store.commit((proj) => {
        const target = proj.elements.find((x) => x.id === el.id);
        if (!target) return;
        if (field === 'refZ') {
          setElementRefZ(target, Number(val));
          return;
        }
        if (field === 'zRef') {
          target.zRef = val;
          return;
        }
        // Keep Left/Right face anchored if width, axialTravel, or faceWidth changes while zRef is left/right
        const prevRefZ = (field === 'width' || field === 'axialTravel' || field === 'faceWidth') && (target.zRef === 'left' || target.zRef === 'right')
          ? getElementRefZ(target)
          : null;
        target[field] = numericFields.has(field) ? Number(val) : val;
        if (field === 'shaftAngle' && target.type === 'bevel_gear') {
          const newSig = Math.max(10, Math.min(170, Number(val) || 90));
          target.shaftAngle = newSig;
          const bMesh = proj.meshes.find((m) => m.meshType === 'bevel' && (m.gear1Id === target.id || m.gear2Id === target.id));
          if (bMesh) {
            bMesh.shaftAngle = newSig;
            const otherId = bMesh.gear1Id === target.id ? bMesh.gear2Id : bMesh.gear1Id;
            const otherGear = proj.elements.find((x) => x.id === otherId);
            const sMy = proj.shafts.find((s) => s.id === target.shaftId);
            const sOther = otherGear ? proj.shafts.find((s) => s.id === otherGear.shaftId) : null;
            if (otherGear) otherGear.shaftAngle = newSig;
            if (sMy && sOther && sMy.id !== sOther.id) {
              const aMy = (getShaftAngle2D(sMy) * Math.PI) / 180;
              const aOther = (getShaftAngle2D(sOther) * Math.PI) / 180;
              const sideMy = target.coneSide < 0 ? -1 : 1;
              const sideOther = otherGear?.coneSide < 0 ? -1 : 1;
              const vMyX = sideMy * Math.cos(aMy);
              const vMyY = sideMy * Math.sin(aMy);
              const vOx = sideOther * Math.cos(aOther);
              const vOy = sideOther * Math.sin(aOther);
              const cross = vOx * vMyY - vOy * vMyX;
              const sideSign = cross >= 0 ? 1 : -1;
              const angVO = Math.atan2(vOy, vOx) * (180 / Math.PI);
              const targetVMyAng = angVO + sideSign * newSig;
              const nextAng = (((targetVMyAng + (sideMy < 0 ? 180 : 0)) % 360) + 360) % 360;
              sMy.angle2D = Number(nextAng.toFixed(2));
              sMy.orientation = Math.abs(sMy.angle2D - 90) < 1e-3 || Math.abs(sMy.angle2D - 270) < 1e-3 ? 'vertical' : 'horizontal';
            }
          }
        }
        if (prevRefZ !== null) {
          setElementRefZ(target, prevRefZ);
        }
        if (field === 'manualBearingSpan' || field === 'manualSpanOffset') {
          target[field] = (val === '' || val === null || val === undefined) ? null : Number(val);
          return;
        }
        if (field === 'mountingMode' || field === 'manualMountType') {
          target[field] = val;
          return;
        }
        if (field === 'powerSplitPct') {
          target.loadShare = Number(val) / 100;
        }
        if (field === 'shaftId' && target.type === 'bearing') {
          const newShaft = proj.shafts.find((s) => s.id === val);
          const inS = target.innerRaceShaftId ? proj.shafts.find((s) => s.id === target.innerRaceShaftId) : null;
          const outS = target.outerRaceShaftId ? proj.shafts.find((s) => s.id === target.outerRaceShaftId) : null;
          if (inS && !areShaftsCoaxial(newShaft, inS)) {
            target.innerRaceType = 'shaft';
            target.innerRaceShaftId = null;
          }
          if (outS && !areShaftsCoaxial(newShaft, outS)) {
            target.outerRaceType = 'housing';
            target.outerRaceShaftId = null;
          }
          if (target.mountedGearId) {
            const mg = proj.elements.find((x) => x.id === target.mountedGearId);
            if (!mg || mg.shaftId !== val) {
              target.mountedGearId = null;
              if (target.outerRaceType === 'gear') target.outerRaceType = 'housing';
            }
          }
          return;
        }
        if (field === 'innerRaceTarget') {
          const mountedShaft = proj.shafts.find((s) => s.id === target.shaftId);
          const mountedIsHollow = Boolean((mountedShaft?.segments || []).some((seg) => (Number(seg.idBore) || 0) > 0));
          if (val === 'housing') {
            target.innerRaceType = 'housing';
            target.innerRaceShaftId = null;
            // Keep at least one race bound to Mounted Shaft
            const curOutType = target.outerRaceType || (target.mountedGearId ? 'gear' : 'housing');
            const outBoundToMounted = (curOutType === 'shaft' && (!target.outerRaceShaftId || target.outerRaceShaftId === target.shaftId))
              || curOutType === 'gear';
            if (!outBoundToMounted && mountedIsHollow) {
              target.outerRaceType = 'shaft';
              target.outerRaceShaftId = null;
              target.mountedGearId = null;
            }
          } else if (String(val).startsWith('shaft:')) {
            const sid = String(val).slice(6);
            target.innerRaceType = 'shaft';
            target.innerRaceShaftId = sid === target.shaftId ? null : sid;
            if (sid !== target.shaftId && mountedIsHollow) {
              const curOutType = target.outerRaceType || (target.mountedGearId ? 'gear' : 'housing');
              if (curOutType === 'housing') {
                target.outerRaceType = 'shaft';
                target.outerRaceShaftId = null;
              }
            }
          }
          return;
        }
        if (field === 'outerRaceTarget') {
          if (val === 'housing') {
            target.outerRaceType = 'housing';
            target.outerRaceShaftId = null;
            target.mountedGearId = null;
            // Keep at least one race bound to Mounted Shaft
            if (target.innerRaceType === 'housing' || (target.innerRaceShaftId && target.innerRaceShaftId !== target.shaftId)) {
              target.innerRaceType = 'shaft';
              target.innerRaceShaftId = null;
            }
          } else if (String(val).startsWith('shaft:')) {
            const sid = String(val).slice(6);
            target.outerRaceType = 'shaft';
            target.outerRaceShaftId = sid === target.shaftId ? null : sid;
            target.mountedGearId = null;
          } else if (String(val).startsWith('gear:')) {
            const gid = String(val).slice(5);
            target.outerRaceType = 'gear';
            target.outerRaceShaftId = null;
            target.mountedGearId = gid || null;
          }
          return;
        }
        if (field === 'mountedGearId') {
          target.mountedGearId = val || null;
          target.outerRaceType = val ? 'gear' : 'housing';
          target.outerRaceShaftId = null;
          return;
        }
        if (field === 'toothType' && val === 'spur') {
          target.helixAngle = 0;
          target.hand = 'NONE';
        }
        if (target.type === 'coupling' && (field === 'clutchState' || field === 'engagedElement1Id' || field === 'engagedElement2Id' || field === 'couplingType')) {
          if (field === 'engagedElement1Id' || field === 'engagedElement2Id') {
            target[field] = val || null;
          }
          target.engagedGearId = getClutchActiveElementId(target);
          proj.activeOperatingStateId = null;
        }
      });
    });

    containerEl.querySelectorAll('[data-mount-brg]').forEach((sel) => {
      sel.addEventListener('change', () => {
        const slot = Number(sel.dataset.mountBrg);
        const brgId = sel.value || null;
        store.commit((proj) => {
          const target = proj.elements.find((x) => x.id === el.id);
          if (!target) return;
          const prev = Array.isArray(target.supportBearingIds) ? [...target.supportBearingIds] : [null, null];
          prev[slot] = brgId;
          target.supportBearingIds = prev;
        });
      });
    });

    containerEl.querySelector('#chk-coup-dual')?.addEventListener('change', (e) => {
      store.commit((proj) => {
        const target = proj.elements.find((x) => x.id === el.id);
        if (target) target.hasSecondInterface = e.target.checked;
      });
    });

    containerEl.querySelector('#chk-coup-triple')?.addEventListener('change', (e) => {
      store.commit((proj) => {
        const target = proj.elements.find((x) => x.id === el.id);
        if (target) target.hasThirdInterface = e.target.checked;
      });
    });

    containerEl.querySelector('#btn-snap-seg-left')?.addEventListener('click', () => {
      store.commit((proj) => {
        const target = proj.elements.find((x) => x.id === el.id);
        const sh = target ? proj.shafts.find((s) => s.id === target.shaftId) : null;
        if (!target || !sh) return;
        const seg = getShaftSegmentAt(sh, target.z);
        const w = getElementAxialWidth(target);
        target.z = Number((seg.zStart + w / 2).toFixed(3));
      });
    });

    containerEl.querySelector('#btn-snap-seg-mid')?.addEventListener('click', () => {
      store.commit((proj) => {
        const target = proj.elements.find((x) => x.id === el.id);
        const sh = target ? proj.shafts.find((s) => s.id === target.shaftId) : null;
        if (!target || !sh) return;
        const seg = getShaftSegmentAt(sh, target.z);
        target.z = Number(((seg.zStart + seg.zEnd) / 2).toFixed(3));
      });
    });

    containerEl.querySelector('#btn-snap-seg-right')?.addEventListener('click', () => {
      store.commit((proj) => {
        const target = proj.elements.find((x) => x.id === el.id);
        const sh = target ? proj.shafts.find((s) => s.id === target.shaftId) : null;
        if (!target || !sh) return;
        const seg = getShaftSegmentAt(sh, target.z);
        const w = getElementAxialWidth(target);
        target.z = Number((seg.zEnd - w / 2).toFixed(3));
      });
    });

    containerEl.querySelector('#btn-toggle-hide-3d')?.addEventListener('click', () => {
      store.commit((proj) => {
        const target = proj.elements.find((x) => x.id === el.id);
        if (target) target.hidden3D = !target.hidden3D;
      }, { recordHistory: false, skipAutoAlign: true });
    });

    containerEl.querySelector('#btn-toggle-trans-3d')?.addEventListener('click', () => {
      store.commit((proj) => {
        const target = proj.elements.find((x) => x.id === el.id);
        if (target) target.transparent3D = !target.transparent3D;
      }, { recordHistory: false, skipAutoAlign: true });
    });

    containerEl.querySelectorAll('[data-layer-op]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const op = btn.dataset.layerOp;
        store.commit((proj) => {
          const sMap = new Map((proj.shafts || []).map((s) => [s.id, s]));
          const targetEl = proj.elements.find((x) => x.id === el.id);
          const tBox = targetEl ? getElement2DBox(targetEl, sMap, proj) : null;
          const overlapIds = new Set();
          if (tBox) {
            for (const other of proj.elements || []) {
              if (other.id === el.id) continue;
              const oBox = getElement2DBox(other, sMap, proj);
              if (oBox && oBox.x2 >= tBox.x1 && oBox.x1 <= tBox.x2 && oBox.y2 >= tBox.y1 && oBox.y1 <= tBox.y2) {
                overlapIds.add(other.id);
              }
            }
          }
          reorderItemDrawOrder(proj, 'element', el.id, op, overlapIds);
        }, { skipAutoAlign: true });
      });
    });

    containerEl.querySelectorAll('[data-snap-idx]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const act = snapActions[Number(btn.dataset.snapIdx)];
        if (!act) return;
        store.commit((proj) => {
          if (act.kind === 'snap_clutch_to_element') {
            const clutch = proj.elements.find((x) => x.id === act.clutchId);
            const tgt = proj.elements.find((x) => x.id === act.targetId);
            if (!clutch || !tgt) return;
            const reqEng = getClutchRequiredEngagedWidth(clutch, act.slot);
            // Move the selected CLUTCH to overlap target by reqEng
            clutch.z = computeSnapZForClutchElement(tgt, clutch, reqEng);
          } else if (act.kind === 'snap_element_to_clutch') {
            const clutch = proj.elements.find((x) => x.id === act.clutchId);
            const tgt = proj.elements.find((x) => x.id === act.targetId);
            if (!clutch || !tgt) return;
            const reqEng = getClutchRequiredEngagedWidth(clutch, act.slot);
            // Move the selected ELEMENT to overlap clutch by reqEng
            tgt.z = computeSnapZForClutchElement(clutch, tgt, reqEng);
          } else if (act.kind === 'coupling_to_shaft') {
            const target = proj.elements.find((x) => x.id === el.id);
            const sh = target ? proj.shafts.find((s) => s.id === target.shaftId) : null;
            if (!target || !sh) return;
            const totalLen = getShaftTotalLength(sh);
            const cw = getElementAxialWidth(target);
            const bodyW = Math.max(0, Number(target.width) || 40);
            const eng1 = Math.min(bodyW, Math.max(0, Number(target.engagedWidth1) || bodyW * 0.45));
            target.z = (Number(target.z) || 0) < totalLen / 2
              ? Number((eng1 - cw / 2).toFixed(3))
              : Number((totalLen - eng1 + cw / 2).toFixed(3));
          } else if (act.kind === 'element_to_shaft') {
            const target = proj.elements.find((x) => x.id === el.id);
            const sh = target ? proj.shafts.find((s) => s.id === target.shaftId) : null;
            if (!target || !sh) return;
            const totalLen = getShaftTotalLength(sh);
            const w = getElementAxialWidth(target);
            target.z = Number(Math.max(w / 2, Math.min(totalLen - w / 2, Number(target.z) || 0)).toFixed(3));
          } else if (act.kind === 'match_brg_bore_to_shaft') {
            const target = proj.elements.find((x) => x.id === el.id);
            if (target) target.bore = act.targetDia;
          } else if (act.kind === 'match_brg_od_to_gear') {
            const target = proj.elements.find((x) => x.id === el.id);
            if (target) target.od = act.targetDia;
          } else if (act.kind === 'set_gear_bore') {
            const g = proj.elements.find((x) => x.id === act.gearId);
            if (g) g.bore = act.targetDia;
          }
        });
      });
    });

    containerEl.querySelector('#btn-snap-motor')?.addEventListener('click', () => {
      const compat = detectMotorIncompatibility(el, project, kinematics);
      if (!compat.incompatible) return;
      store.commit((proj) => {
        const target = proj.elements.find((x) => x.id === el.id);
        if (!target) return;
        target.speedRPM = Number(compat.targetRPM.toFixed(2));
        target.direction = compat.targetDir;
      });
    });

    containerEl.querySelector('#btn-snap-output-rem')?.addEventListener('click', () => {
      store.commit((proj) => {
        const target = proj.elements.find((x) => x.id === el.id);
        if (!target) return;
        const otherSum = proj.elements
          .filter((x) => x.type === 'power_output' && x.id !== el.id)
          .reduce((s, o) => s + getOutputSplitPct(o), 0);
        const rem = Math.max(0, Math.round((100 - otherSum) * 10) / 10);
        target.powerSplitPct = rem;
        target.loadShare = rem / 100;
      });
    });

    containerEl.querySelector('#btn-normalize-splits')?.addEventListener('click', () => {
      store.commit((proj) => {
        const outs = proj.elements.filter((x) => x.type === 'power_output');
        const sum = outs.reduce((s, o) => s + getOutputSplitPct(o), 0);
        if (outs.length === 0) return;
        if (sum <= 1e-6) {
          const even = Math.round((100 / outs.length) * 10) / 10;
          outs.forEach((o) => { o.powerSplitPct = even; o.loadShare = even / 100; });
        } else {
          let running = 0;
          outs.forEach((o, i) => {
            const pct = i === outs.length - 1
              ? Math.round((100 - running) * 10) / 10
              : Math.round(((getOutputSplitPct(o) / sum) * 100) * 10) / 10;
            running += pct;
            o.powerSplitPct = pct;
            o.loadShare = pct / 100;
          });
        }
      });
    });

    containerEl.querySelector('#btn-reset-label')?.addEventListener('click', () => {
      store.commit((proj) => {
        const target = proj.elements.find((x) => x.id === el.id);
        if (target) {
          target.labelOffset = { dx: 0, dy: 0 };
          target.labelScale = 1.0;
        }
      });
    });

    containerEl.querySelectorAll('[data-open-mesh]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const meshId = btn.dataset.openMesh;
        const m = store.project.meshes.find((x) => x.id === meshId);
        if (m) onOpenDetailed?.({ kind: 'mesh', item: m });
      });
    });

    containerEl.querySelectorAll('[data-unlink-mesh]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const meshId = btn.dataset.unlinkMesh;
        store.commit((proj) => {
          const oldMesh = proj.meshes.find((m) => m.id === meshId);
          proj.meshes = proj.meshes.filter((m) => m.id !== meshId);
          if (oldMesh) {
            [oldMesh.gear1Id, oldMesh.gear2Id].forEach((gid) => {
              const g = proj.elements.find((x) => x.id === gid);
              if (g && g.meshId === meshId) {
                const another = proj.meshes.find((m) => m.gear1Id === gid || m.gear2Id === gid);
                g.meshId = another ? another.id : null;
              }
            });
          }
        });
      });
    });

    containerEl.querySelector('#mesh-partner-add')?.addEventListener('change', (e) => {
      const partnerId = e.target.value;
      if (!partnerId) return;
      store.commit((proj) => {
        const curr = proj.elements.find((x) => x.id === el.id);
        const partner = proj.elements.find((x) => x.id === partnerId);
        if (!curr || !partner) return;
        const mesh = createMesh({
          name: `${curr.name} / ${partner.name}`,
          meshType: curr.type === 'bevel_gear' ? 'bevel' : 'cylindrical',
          gear1Id: curr.id,
          gear2Id: partner.id
        });
        proj.meshes.push(mesh);
        if (!curr.meshId) curr.meshId = mesh.id;
        if (!partner.meshId) partner.meshId = mesh.id;
      });
    });

    containerEl.querySelector('#mesh-partner-select')?.addEventListener('change', (e) => {
      const partnerId = e.target.value;
      store.commit((proj) => {
        const curr = proj.elements.find((x) => x.id === el.id);
        if (!curr) return;
        // Remove existing mesh for curr
        if (curr.meshId) {
          const oldMesh = proj.meshes.find((m) => m.id === curr.meshId);
          if (oldMesh) {
            const p1 = proj.elements.find((x) => x.id === oldMesh.gear1Id);
            const p2 = proj.elements.find((x) => x.id === oldMesh.gear2Id);
            if (p1) p1.meshId = null;
            if (p2) p2.meshId = null;
          }
          proj.meshes = proj.meshes.filter((m) => m.id !== curr.meshId);
        }
        if (partnerId) {
          const partner = proj.elements.find((x) => x.id === partnerId);
          if (partner) {
            const mesh = createMesh({
              name: `${curr.name} / ${partner.name}`,
              meshType: curr.type === 'bevel_gear' ? 'bevel' : 'cylindrical',
              gear1Id: curr.id,
              gear2Id: partner.id
            });
            proj.meshes.push(mesh);
            curr.meshId = mesh.id;
            partner.meshId = mesh.id;
          }
        }
      });
    });

    containerEl.querySelector('#btn-open-detailed')?.addEventListener('click', () => {
      if (onOpenDetailed) onOpenDetailed({ kind: 'element', item: el });
    });

    containerEl.querySelector('#btn-open-shaft-detailed')?.addEventListener('click', () => {
      if (onOpenDetailed) onOpenDetailed({ kind: 'shaft', item: shaft });
    });

    containerEl.querySelector('#btn-delete-selected')?.addEventListener('click', () => {
      store.commit((proj) => {
        proj.elements = proj.elements.filter((x) => x.id !== el.id);
        proj.meshes = proj.meshes.filter((m) => m.gear1Id !== el.id && m.gear2Id !== el.id);
      });
      store.setSelection(null);
    });
    return;
  }

  if (selection.kind === 'planetary') {
    const stage = project.planetaryStages.find((p) => p.id === selection.id);
    if (!stage) return;
    const pr = kinematics.planetary.find((p) => p.stageId === stage.id);
    const sunElP = project.elements.find((e) => e.id === stage.sunElementId);
    const planElP = project.elements.find((e) => e.id === stage.planetElementId);
    const carShaftP = project.shafts.find((s) => s.id === stage.carrierShaftId);
    const pinShaftP = project.shafts.find((s) => s.id === stage.planetPinShaftId);
    const defaultOff = Math.round(((Number(sunElP?.faceWidth) || 32) / 2) + 10);
    const effAttachZ = (stage.carrierAttachZ !== null && stage.carrierAttachZ !== undefined && Number.isFinite(Number(stage.carrierAttachZ)))
      ? Number(stage.carrierAttachZ)
      : 0;
    const carSegP = carShaftP ? getShaftSegmentAt(carShaftP, effAttachZ) : null;
    const pinODP = pinShaftP ? getShaftSegmentAt(pinShaftP, Number(planElP?.z) || 0).od : 22;
    const orbitRP = (sunElP && planElP) ? (getPitchDiameter(sunElP) + getPitchDiameter(planElP)) / 2 : 60;
    const autoPlateOD = Math.round(Math.max(2 * (orbitRP + pinODP / 2 + 4), carSegP ? carSegP.od : 0));
    const autoPlateID = carSegP ? (Number(carSegP.seg?.idBore) || 0) : 0;
    titleEl.textContent = `Planetary: ${stage.name}`;

    containerEl.innerHTML = `
      <div class="insp-card">
        <div class="insp-card-title">Planetary Stage Configuration</div>
        <div class="field-grid">
          <div class="field-row full"><label>Name</label><input type="text" data-field="name" value="${stage.name}" /></div>
          <div class="field-row"><label>Planets N_p</label><input type="number" min="1" max="12" data-field="numPlanets" value="${stage.numPlanets}" /></div>
          <div class="field-row"><label>Load Sharing K_γ</label><input type="number" step="0.05" min="1" max="2" data-field="Kgamma" value="${stage.Kgamma}" /></div>
          <div class="field-row">
            <label>Fixed Member</label>
            <select data-field="fixedMember">
              <option value="ring" ${stage.fixedMember === 'ring' ? 'selected' : ''}>Ring (Standard)</option>
              <option value="sun" ${stage.fixedMember === 'sun' ? 'selected' : ''}>Sun</option>
              <option value="carrier" ${stage.fixedMember === 'carrier' ? 'selected' : ''}>Carrier (Star)</option>
              <option value="none" ${stage.fixedMember === 'none' ? 'selected' : ''}>None (Free / 2-DOF)</option>
            </select>
          </div>
          <div class="field-row"><label>Efficiency η</label><input type="number" step="0.005" min="0.8" max="1" data-field="efficiency" value="${stage.efficiency}" /></div>
          <div class="field-row"><label title="Signed axial distance (mm) from planetary midplane to carrier flange (+ right, − left)">Carrier Offset (mm)</label><input type="number" step="2" data-field="carrierAxialOffset" value="${Number.isFinite(Number(stage.carrierAxialOffset)) && stage.carrierAxialOffset !== null ? stage.carrierAxialOffset : defaultOff}" /></div>
          <div class="field-row"><label title="Axial station z (mm) along carrier shaft where carrier flange attaches">Carrier Attach z (mm)</label><input type="number" step="2" min="0" data-field="carrierAttachZ" value="${effAttachZ}" /></div>
          <div class="field-row"><label title="Carrier endplate outer diameter (mm); leave blank for Auto">Plate OD (mm)</label><input type="number" step="2" min="10" placeholder="Auto (${autoPlateOD})" data-field="carrierPlateOD" value="${stage.carrierPlateOD !== null && stage.carrierPlateOD !== undefined ? stage.carrierPlateOD : ''}" /></div>
          <div class="field-row"><label title="Carrier endplate center bore ID (mm); leave blank to inherit carrier shaft ID bore">Plate ID Bore (mm)</label><input type="number" step="2" min="0" placeholder="Auto (${autoPlateID})" data-field="carrierPlateID" value="${stage.carrierPlateID !== null && stage.carrierPlateID !== undefined ? stage.carrierPlateID : ''}" /></div>
          <div class="field-row"><label title="Carrier endplate axial thickness (mm)">Plate Thick (mm)</label><input type="number" step="1" min="2" placeholder="7" data-field="carrierPlateThickness" value="${stage.carrierPlateThickness !== null && stage.carrierPlateThickness !== undefined ? stage.carrierPlateThickness : ''}" /></div>
          <div class="field-row"><label>Label Size (×)</label><input type="number" step="0.1" min="0.6" max="2.2" data-field="labelScale" value="${(stage.labelScale || 1.0).toFixed(1)}" /></div>
          <div class="field-row full" style="justify-content:flex-end;"><button id="btn-reset-label" class="btn btn-sm">Reset Label Pos</button></div>
        </div>
      </div>

      ${pr ? `
        <div class="insp-card">
          <div class="insp-card-title">Willis Kinematics Summary</div>
          <div class="empty-state">
            Teeth (Sun/Planet/Ring): <strong>${pr.zs} / ${pr.zp} / ${pr.zr}</strong><br/>
            Speeds (S / C / R): <strong>${formatQty(pr.nSun, 'speed', unitSys)} / ${formatQty(pr.nCarrier, 'speed', unitSys)} / ${formatQty(pr.nRing, 'speed', unitSys)}</strong><br/>
            Torques (S / C / R): <strong>${formatQty(pr.tSun, 'torque', unitSys)} / ${formatQty(pr.tCarrier, 'torque', unitSys)} / ${formatQty(pr.tRing, 'torque', unitSys)}</strong><br/>
            Planet Rel. Spin ω_p/c: <strong>${formatQty(pr.nPlanetRelCarrier, 'speed', unitSys)}</strong><br/>
            Per-Planet F_t (×K_γ): <strong>${formatQty(pr.Ft, 'force', unitSys)}</strong><br/>
            Planet Pin Force (2·F_t): <strong>${formatQty(pr.Fpin, 'force', unitSys)}</strong>
          </div>
        </div>
      ` : ''}

      <button id="btn-open-detailed" class="btn btn-primary">Open Planetary Gear Calculator ↗</button>
    `;

    bindBasicFields(containerEl, (field, val) => {
      store.commit((proj) => {
        const st = proj.planetaryStages.find((x) => x.id === stage.id);
        if (!st) return;
        if (['carrierPlateOD', 'carrierPlateID', 'carrierPlateThickness'].includes(field)) {
          st[field] = (val === '' || val === null || val === undefined) ? null : Number(val);
        } else {
          st[field] = ['numPlanets', 'Kgamma', 'efficiency', 'labelScale', 'carrierAxialOffset', 'carrierAttachZ'].includes(field) ? Number(val) : val;
        }
      });
    });

    containerEl.querySelector('#btn-reset-label')?.addEventListener('click', () => {
      store.commit((proj) => {
        const st = proj.planetaryStages.find((x) => x.id === stage.id);
        if (st) { st.labelOffset = { dx: 0, dy: 0 }; st.labelScale = 1.0; }
      });
    });

    containerEl.querySelector('#btn-open-detailed')?.addEventListener('click', () => {
      if (onOpenDetailed) onOpenDetailed({ kind: 'planetary', item: stage });
    });
    return;
  }

  if (selection.kind === 'mesh') {
    const mesh = project.meshes.find((m) => m.id === selection.id);
    if (!mesh) return;
    const mr = kinematics.meshes.find((m) => m.meshId === mesh.id);
    const g1 = project.elements.find((e) => e.id === mesh.gear1Id);
    const g2 = project.elements.find((e) => e.id === mesh.gear2Id);

    const gearCodeById = new Map();
    let gNum = 0;
    for (const e of project.elements) {
      if (e.type === 'cylindrical_gear' || e.type === 'bevel_gear') {
        gNum += 1;
        gearCodeById.set(e.id, `G${gNum}`);
      }
    }
    const fmtMeshGear = (g) => (g ? `${gearCodeById.get(g.id) || 'G'} · ${g.name} (z=${g.teeth})` : '—');
    const autoDriverGear = mr ? project.elements.find((e) => e.id === mr.driverId) : g1;

    const cd = mesh.meshType === 'cylindrical' ? computeWorkingCenterDistance(g1, g2) : null;
    const activeAw = Number(mesh.workingCenterDistance) || (cd?.valid ? cd.aw : 0);
    const awDiffers = cd?.valid && Math.abs(activeAw - cd.aw) > 0.002;
    titleEl.textContent = `Mesh: ${mesh.name}`;

    containerEl.innerHTML = `
      <div class="insp-card">
        <div class="insp-card-title">Mesh Properties</div>
        <div class="field-grid">
          <div class="field-row full"><label>Name</label><input type="text" data-field="name" value="${mesh.name}" /></div>
          <div class="field-row full">
            <label title="Choose which gear is Gear 1 (Driver) in the Detailed Gear Calculator">Gear 1 (Driver) Assignment</label>
            <select data-field="driverGearId">
              <option value="" ${!mesh.driverGearId ? 'selected' : ''}>Auto (Power Flow: ${fmtMeshGear(autoDriverGear)})</option>
              ${g1 ? `<option value="${g1.id}" ${mesh.driverGearId === g1.id ? 'selected' : ''}>Manual: ${fmtMeshGear(g1)}</option>` : ''}
              ${g2 ? `<option value="${g2.id}" ${mesh.driverGearId === g2.id ? 'selected' : ''}>Manual: ${fmtMeshGear(g2)}</option>` : ''}
            </select>
          </div>
          <div class="field-row"><label>Efficiency η</label><input type="number" step="0.005" min="0.8" max="1" data-field="efficiency" value="${mesh.efficiency}" /></div>
          ${mesh.meshType === 'bevel' ? `<div class="field-row"><label>Shaft Angle Σ (°)</label><input type="number" step="1" data-field="shaftAngle" value="${mesh.shaftAngle || 90}" /></div>` : ''}
          ${mesh.meshType === 'cylindrical' && cd ? `
            <div class="field-row">
              <label>Center Distance a_w (mm)</label>
              <input type="number" step="0.1" min="5" data-field="workingCenterDistance" value="${activeAw.toFixed(3)}" />
            </div>
            <div class="field-row full">
              <label title="Axial face alignment between meshing gears in 3D assembly">Axial Face Alignment</label>
              <select data-field="axialAlignment">
                <option value="center" ${(mesh.axialAlignment || 'center') === 'center' ? 'selected' : ''}>Midplane (Centered)</option>
                <option value="left" ${mesh.axialAlignment === 'left' ? 'selected' : ''}>Left Face</option>
                <option value="right" ${mesh.axialAlignment === 'right' ? 'selected' : ''}>Right Face</option>
              </select>
            </div>
            <div class="field-row full">
              <button id="btn-update-aw" type="button" class="btn btn-sm ${awDiffers ? 'btn-primary' : ''}" style="width:100%;" title="Compute exact ISO 21771 working center distance from z₁, z₂, m_n, β, x₁, x₂">
                Update Center Distance → ${cd.valid ? `${cd.aw.toFixed(3)} mm` : 'Invalid x₁+x₂'}
              </button>
              <div style="font-size:10.5px;color:var(--text-muted);margin-top:3px;">
                Ref. a = ${cd.aStd.toFixed(3)} mm · x₁+x₂ = ${cd.xSum.toFixed(3)} · α<sub>wt</sub> = ${cd.alphaWTDeg.toFixed(2)}°
              </div>
            </div>
          ` : ''}
          <div class="field-row"><label>Label Size (×)</label><input type="number" step="0.1" min="0.6" max="2.2" data-field="labelScale" value="${(mesh.labelScale || 1.0).toFixed(1)}" /></div>
          <div class="field-row" style="justify-content:flex-end;"><button id="btn-reset-label" class="btn btn-sm" style="margin-top:14px;">Reset Label Pos</button></div>
        </div>
        ${mr ? `
          <div class="empty-state">
            Ratio u = z₂/z₁: <strong>${mr.ratio.toFixed(3)}</strong><br/>
            Tangential F_t: <strong>${formatQty(mr.Ft, 'force', unitSys)}</strong><br/>
            Radial F_r: <strong>${formatQty(mr.Fr, 'force', unitSys)}</strong><br/>
            Axial F_a: <strong>${formatQty(mr.Fa, 'force', unitSys)}</strong><br/>
            Pitch Velocity v_t: <strong>${formatQty(mr.vt, 'velocity', unitSys)}</strong>
          </div>
        ` : ''}
        <button id="btn-open-detailed" class="btn btn-primary">Open Detailed Gear Calculator ↗</button>
      </div>
    `;

    bindBasicFields(containerEl, (field, val) => {
      store.commit((proj) => {
        const m = proj.meshes.find((x) => x.id === mesh.id);
        if (!m) return;
        if (field === 'driverGearId') {
          m.driverGearId = val || null;
        } else {
          m[field] = ['efficiency', 'shaftAngle', 'workingCenterDistance', 'labelScale'].includes(field) ? Number(val) : val;
          if (field === 'shaftAngle' && m.meshType === 'bevel') {
            const newSig = Math.max(10, Math.min(170, Number(val) || 90));
            m.shaftAngle = newSig;
            const bg1 = proj.elements.find((x) => x.id === m.gear1Id);
            const bg2 = proj.elements.find((x) => x.id === m.gear2Id);
            const s1 = bg1 ? proj.shafts.find((s) => s.id === bg1.shaftId) : null;
            const s2 = bg2 ? proj.shafts.find((s) => s.id === bg2.shaftId) : null;
            if (bg1) bg1.shaftAngle = newSig;
            if (bg2) bg2.shaftAngle = newSig;
            if (s1 && s2 && s1.id !== s2.id) {
              const a1 = (getShaftAngle2D(s1) * Math.PI) / 180;
              const a2 = (getShaftAngle2D(s2) * Math.PI) / 180;
              const side1 = bg1.coneSide < 0 ? -1 : 1;
              const side2 = bg2.coneSide < 0 ? -1 : 1;
              const v1x = side1 * Math.cos(a1);
              const v1y = side1 * Math.sin(a1);
              const v2x = side2 * Math.cos(a2);
              const v2y = side2 * Math.sin(a2);
              const cross = v2x * v1y - v2y * v1x;
              const sideSign = cross >= 0 ? 1 : -1;
              const angV2 = Math.atan2(v2y, v2x) * (180 / Math.PI);
              const targetV1Ang = angV2 + sideSign * newSig;
              const nextAng = (((targetV1Ang + (side1 < 0 ? 180 : 0)) % 360) + 360) % 360;
              s1.angle2D = Number(nextAng.toFixed(2));
              s1.orientation = Math.abs(s1.angle2D - 90) < 1e-3 || Math.abs(s1.angle2D - 270) < 1e-3 ? 'vertical' : 'horizontal';
            }
          }
        }
      });
    });

    containerEl.querySelector('#btn-update-aw')?.addEventListener('click', () => {
      if (!cd?.valid) return;
      store.commit((proj) => {
        const m = proj.meshes.find((x) => x.id === mesh.id);
        if (m) m.workingCenterDistance = Number(cd.aw.toFixed(3));
      });
    });

    containerEl.querySelector('#btn-reset-label')?.addEventListener('click', () => {
      store.commit((proj) => {
        const m = proj.meshes.find((x) => x.id === mesh.id);
        if (m) { m.labelOffset = { dx: 0, dy: 0 }; m.labelScale = 1.0; }
      });
    });

    containerEl.querySelector('#btn-open-detailed')?.addEventListener('click', () => {
      if (onOpenDetailed) onOpenDetailed({ kind: 'mesh', item: mesh });
    });
  }
}

function bindBasicFields(containerEl, onChange) {
  containerEl.querySelectorAll('[data-field]').forEach((el) => {
    el.addEventListener('change', () => onChange(el.dataset.field, el.value));
  });
}

function detectMotorIncompatibility(motorEl, project, kinematics) {
  const myDir = motorEl.direction < 0 ? -1 : 1;
  const mySignedRPM = Math.abs(Number(motorEl.speedRPM) || 0) * myDir;

  // 1. Check same-shaft sibling motor
  const sameShaft = (project.elements || []).filter(
    (e) => e.type === 'power_input' && e.shaftId === motorEl.shaftId && e.id !== motorEl.id
  );
  if (sameShaft.length > 0) {
    const ref = sameShaft[0];
    const refDir = ref.direction < 0 ? -1 : 1;
    const refRPM = Math.abs(Number(ref.speedRPM) || 0);
    if (refDir !== myDir || Math.abs(refRPM - Math.abs(mySignedRPM)) > 0.5) {
      return {
        incompatible: true,
        reason: `Conflicts with "${ref.name}" on the same shaft.`,
        targetRPM: refRPM,
        targetDir: refDir
      };
    }
  }

  // 2. Check cross-mesh speed/direction compatibility against meshed partner shaft
  for (const mesh of project.meshes || []) {
    const g1 = project.elements.find((e) => e.id === mesh.gear1Id);
    const g2 = project.elements.find((e) => e.id === mesh.gear2Id);
    if (!g1 || !g2) continue;
    let myGear = null;
    let otherGear = null;
    if (g1.shaftId === motorEl.shaftId) { myGear = g1; otherGear = g2; }
    else if (g2.shaftId === motorEl.shaftId) { myGear = g2; otherGear = g1; }
    if (!myGear || !otherGear) continue;

    const otherSr = kinematics.shaftsById?.get(otherGear.shaftId);
    if (!otherSr?.solved || Math.abs(otherSr.speedRPM) < 1e-6) continue;

    const ratio = (Number(otherGear.teeth) || 20) / Math.max(1, Number(myGear.teeth) || 20);
    const isInternal = myGear.gearRole === 'internal' || otherGear.gearRole === 'internal';
    const signFlip = mesh.meshType === 'cylindrical' && !isInternal ? -1 : 1;
    const reqSignedRPM = otherSr.speedRPM * ratio * signFlip;

    if (Math.abs(reqSignedRPM - mySignedRPM) > 0.5) {
      return {
        incompatible: true,
        reason: `Conflicts across "${mesh.name}" with "${otherSr.name}".`,
        targetRPM: Math.abs(reqSignedRPM),
        targetDir: reqSignedRPM < 0 ? -1 : 1
      };
    }
  }

  return { incompatible: false };
}
