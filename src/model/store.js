/**
 * store.js — Reactive Gearbox Project Store with Undo/Redo & Live Kinematics Re-Solve.
 */

import { solveKinematics } from '../solver/kinematics.js';
import { solveAllShaftsFEA } from '../solver/shaft-fea.js';
import { solveSystemLife } from '../solver/system-life.js';
import { validateProject, nextId, getShaftTotalLength, getShaftAngle2D, syncBevelMeshShaftAngles } from './schema.js';
import { buildPreset } from './presets.js';
import { snapMeshesAndAlignShafts } from '../sketcher/layout.js';

const MAX_HISTORY = 60;

function deepClone(obj) {
  return JSON.parse(JSON.stringify(obj));
}

const COSMETIC_KEYS = new Set([
  'name', 'labelOffset', 'labelScale', 'drawOrder', 'hidden3D', 'transparent3D', 'ratings', 'detailedPayload'
]);

function stripCosmetic(obj, extraSkip = null) {
  if (!obj || typeof obj !== 'object') return obj;
  const out = {};
  for (const k of Object.keys(obj)) {
    if (COSMETIC_KEYS.has(k) || (extraSkip && extraSkip.has(k))) continue;
    out[k] = obj[k];
  }
  return out;
}

const SHAFT_COSMETIC_EXTRA = new Set(['x', 'y']);
const GEAR_MAT_ONLY_SKIP = new Set(['materialQuality']);

/**
 * Snapshot both global (kinematic / load / ratio / topology) state and per-component local state
 * so edits invalidate ONLY the affected ratings (local shaft/bearing/mesh) unless a global
 * kinematic or load-spectrum parameter changed.
 */
function captureEngineeringSnapshot(project) {
  if (!project) return null;

  const globalObj = {
    useLoadSpectrum: Boolean(project.useLoadSpectrum),
    applicationFactor: project.applicationFactor ?? 1.0,
    loadSpectrum: project.loadSpectrum || [],
    shaftIds: (project.shafts || []).map((s) => s.id),
    elementIds: (project.elements || []).map((e) => e.id),
    meshKin: (project.meshes || []).map((m) => ({
      id: m.id, gear1Id: m.gear1Id, gear2Id: m.gear2Id, meshType: m.meshType,
      efficiency: m.efficiency, shaftAngle: m.shaftAngle, workingCenterDistance: m.workingCenterDistance
    })),
    planetaryKin: (project.planetaryStages || []).map((p) => ({
      id: p.id, sunShaftId: p.sunShaftId, carrierShaftId: p.carrierShaftId, ringShaftId: p.ringShaftId,
      sunElementId: p.sunElementId, planetElementId: p.planetElementId, ringElementId: p.ringElementId,
      numPlanets: p.numPlanets, fixedMember: p.fixedMember, Kgamma: p.Kgamma, efficiency: p.efficiency
    })),
    elementKin: (project.elements || []).map((e) => {
      if (e.type === 'power_input') {
        return { id: e.id, shaftId: e.shaftId, powerKW: e.powerKW, speedRPM: e.speedRPM, direction: e.direction, controlMode: e.controlMode, hubConnection: e.hubConnection };
      }
      if (e.type === 'power_output') {
        return { id: e.id, shaftId: e.shaftId, powerSplitPct: e.powerSplitPct, loadShare: e.loadShare, loadMode: e.loadMode, loadTorqueNm: e.loadTorqueNm, hubConnection: e.hubConnection };
      }
      if (e.type === 'coupling') {
        return { id: e.id, shaftId: e.shaftId, linkedShaftId: e.linkedShaftId, couplingType: e.couplingType, clutchState: e.clutchState, engagedGearId: e.engagedGearId, engagedElement1Id: e.engagedElement1Id, engagedElement2Id: e.engagedElement2Id, engagedElement3Id: e.engagedElement3Id };
      }
      if (e.type === 'ground_mount') {
        return { id: e.id, shaftId: e.shaftId };
      }
      if (e.type === 'cylindrical_gear' || e.type === 'bevel_gear') {
        return {
          id: e.id, shaftId: e.shaftId, teeth: e.teeth, module: e.module, pressureAngle: e.pressureAngle,
          helixAngle: e.helixAngle, spiralAngle: e.spiralAngle, hand: e.hand, toothType: e.toothType,
          shaftAngle: e.shaftAngle, gearRole: e.gearRole, hubConnection: e.hubConnection, profileShift: e.profileShift
        };
      }
      return { id: e.id, shaftId: e.shaftId, type: e.type };
    })
  };

  const shaftSig = new Map();
  for (const s of project.shafts || []) shaftSig.set(s.id, JSON.stringify(stripCosmetic(s, SHAFT_COSMETIC_EXTRA)));

  const elSig = new Map();
  const elSigNoMat = new Map();
  for (const e of project.elements || []) {
    elSig.set(e.id, JSON.stringify(stripCosmetic(e)));
    elSigNoMat.set(e.id, JSON.stringify(stripCosmetic(e, GEAR_MAT_ONLY_SKIP)));
  }

  const meshSig = new Map();
  for (const m of project.meshes || []) meshSig.set(m.id, JSON.stringify(stripCosmetic(m)));

  const planSig = new Map();
  for (const p of project.planetaryStages || []) planSig.set(p.id, JSON.stringify(stripCosmetic(p)));

  return { globalSig: JSON.stringify(globalObj), shaftSig, elSig, elSigNoMat, meshSig, planSig };
}

function clearAllRatings(project) {
  for (const m of project.meshes || []) if (m.ratings) m.ratings = null;
  for (const p of project.planetaryStages || []) if (p.ratings) p.ratings = null;
  for (const s of project.shafts || []) if (s.ratings) s.ratings = null;
  for (const e of project.elements || []) if (e.ratings) e.ratings = null;
}

function invalidateAffectedRatings(project, beforeSnap) {
  if (!beforeSnap) return;
  const afterSnap = captureEngineeringSnapshot(project);
  if (!afterSnap) return;

  // Any global kinematic, load-spectrum, ratio, or topology change invalidates all ratings
  if (afterSnap.globalSig !== beforeSnap.globalSig) {
    clearAllRatings(project);
    return;
  }

  const dirtyShafts = new Set();
  const dirtyElements = new Set();
  const dirtyMeshes = new Set();
  const dirtyPlanetary = new Set();

  const markShaftFamily = (shaftId) => {
    if (!shaftId) return;
    dirtyShafts.add(shaftId);
    for (const e of project.elements || []) {
      if (e.shaftId === shaftId && e.type === 'bearing') dirtyElements.add(e.id);
    }
    const shaftGearIds = new Set(
      (project.elements || []).filter((e) => e.shaftId === shaftId && (e.type === 'cylindrical_gear' || e.type === 'bevel_gear')).map((e) => e.id)
    );
    for (const m of project.meshes || []) {
      if (shaftGearIds.has(m.gear1Id) || shaftGearIds.has(m.gear2Id)) dirtyMeshes.add(m.id);
    }
    for (const p of project.planetaryStages || []) {
      if (p.sunShaftId === shaftId || p.carrierShaftId === shaftId || p.ringShaftId === shaftId || p.planetPinShaftId === shaftId) {
        dirtyPlanetary.add(p.id);
      }
    }
  };

  const markGearMeshesAndStages = (gearId) => {
    for (const m of project.meshes || []) {
      if (m.gear1Id === gearId || m.gear2Id === gearId) dirtyMeshes.add(m.id);
    }
    for (const p of project.planetaryStages || []) {
      if (p.sunElementId === gearId || p.planetElementId === gearId || p.ringElementId === gearId) {
        dirtyPlanetary.add(p.id);
      }
    }
  };

  // 1. Check local shaft edits (segments, bores, material, 3D angle, etc.)
  for (const s of project.shafts || []) {
    if (afterSnap.shaftSig.get(s.id) !== beforeSnap.shaftSig.get(s.id)) {
      markShaftFamily(s.id);
    }
  }

  // 2. Check local element edits (z position, faceWidth, bore, bearing geometry, materialQuality, mountingMode, etc.)
  for (const e of project.elements || []) {
    if (afterSnap.elSig.get(e.id) === beforeSnap.elSig.get(e.id)) continue;
    dirtyElements.add(e.id);
    const matOnly = (e.type === 'cylindrical_gear' || e.type === 'bevel_gear')
      && afterSnap.elSigNoMat.get(e.id) === beforeSnap.elSigNoMat.get(e.id);
    if (matOnly) {
      // Only material quality changed -> only meshes/planetary stages using this gear need re-rating
      markGearMeshesAndStages(e.id);
    } else {
      markShaftFamily(e.shaftId);
      if (e.type === 'cylindrical_gear' || e.type === 'bevel_gear') {
        markGearMeshesAndStages(e.id);
      }
    }
  }

  // 3. Check local mesh edits (blankOpts, axialAlignment, driverGearId)
  for (const m of project.meshes || []) {
    if (afterSnap.meshSig.get(m.id) !== beforeSnap.meshSig.get(m.id)) {
      dirtyMeshes.add(m.id);
    }
  }

  // 4. Check local planetary stage edits (carrier plate dims, axial offset)
  for (const p of project.planetaryStages || []) {
    if (afterSnap.planSig.get(p.id) !== beforeSnap.planSig.get(p.id)) {
      dirtyPlanetary.add(p.id);
    }
  }

  for (const s of project.shafts || []) if (dirtyShafts.has(s.id) && s.ratings) s.ratings = null;
  for (const e of project.elements || []) if (dirtyElements.has(e.id) && e.ratings) e.ratings = null;
  for (const m of project.meshes || []) if (dirtyMeshes.has(m.id) && m.ratings) m.ratings = null;
  for (const p of project.planetaryStages || []) if (dirtyPlanetary.has(p.id) && p.ratings) p.ratings = null;
}

export class GearboxStore {
  constructor(initialPreset = 'helical-2stage') {
    this.project = buildPreset(initialPreset);
    this.selection = null; // primary selection: { kind: 'shaft' | 'element' | 'mesh' | 'planetary' | 'group', id: string }
    this.multiSelection = []; // full selection set for Ctrl+Click & Shift+Drag marquee
    this.editingGroupId = null; // non-null when editing a locked group in-place without ungrouping
    this.meshesSnapped = false; // toggle state between snapped meshes and saved manual shaft layout
    this._savedManualShaftLayout = null; // Map<shaftId, { x, y }> saved when toggling Snap Meshes ON
    this.kinematics = solveKinematics(this.project);
    this.fea = solveAllShaftsFEA(this.project, this.kinematics);
    this.systemLife = solveSystemLife(this.project, this.kinematics, this.fea);
    this.validation = validateProject(this.project);
    this.history = [deepClone(this.project)];
    this.historyIndex = 0;
    this.listeners = new Set();
  }

  subscribe(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  notify() {
    this.kinematics = solveKinematics(this.project);
    this.fea = solveAllShaftsFEA(this.project, this.kinematics);
    this.systemLife = solveSystemLife(this.project, this.kinematics, this.fea);
    this.validation = validateProject(this.project);
    for (const fn of this.listeners) fn(this);
  }

  commit(mutator, { recordHistory = true, skipGroupModified = false, skipAutoAlign = false, manualShaftMove = false, preserveRatings = false } = {}) {
    const beforeSnap = preserveRatings ? null : captureEngineeringSnapshot(this.project);
    mutator(this.project);
    syncBevelMeshShaftAngles(this.project);
    if (!preserveRatings) {
      invalidateAffectedRatings(this.project, beforeSnap);
    }
    if (manualShaftMove && this.meshesSnapped) {
      this.meshesSnapped = false;
      this._savedManualShaftLayout = null;
    } else if (this.meshesSnapped && !skipAutoAlign) {
      snapMeshesAndAlignShafts(this.project);
    }
    if (!skipGroupModified && this.editingGroupId) {
      const grp = (this.project.groups || []).find((g) => g.id === this.editingGroupId);
      if (grp) grp.modified = true;
    }
    if (recordHistory) {
      this.history = this.history.slice(0, this.historyIndex + 1);
      this.history.push(deepClone(this.project));
      if (this.history.length > MAX_HISTORY) {
        this.history.shift();
      } else {
        this.historyIndex += 1;
      }
    }
    this.notify();
  }

  setEditingGroup(groupId) {
    this.editingGroupId = groupId || null;
    if (groupId) {
      this.selection = { kind: 'group', id: groupId };
      this.multiSelection = [{ kind: 'group', id: groupId }];
    }
    this.notify();
  }

  markGroupSaved(groupId) {
    this.commit((proj) => {
      const grp = (proj.groups || []).find((g) => g.id === groupId);
      if (grp) grp.modified = false;
    }, { recordHistory: false, skipGroupModified: true });
  }

  loadProject(projectObj) {
    this.project = deepClone(projectObj);
    this.selection = null;
    this.multiSelection = [];
    this.editingGroupId = null;
    this.meshesSnapped = false;
    this._savedManualShaftLayout = null;
    this.history = [deepClone(this.project)];
    this.historyIndex = 0;
    this.notify();
  }

  /**
   * Toggle between snapped mesh alignment and the user's saved manual spaced-out shaft layout.
   * Returns { snapped: boolean, movedCount: number }.
   */
  toggleSnapMeshes() {
    let movedCount = 0;
    if (!this.meshesSnapped) {
      this._savedManualShaftLayout = new Map(
        (this.project.shafts || []).map((s) => [s.id, { x: s.x, y: s.y }])
      );
      this.meshesSnapped = true;
      this.commit((proj) => {
        const res = snapMeshesAndAlignShafts(proj);
        movedCount = res.movedCount;
      }, { skipAutoAlign: true });
      return { snapped: true, movedCount };
    }

    const saved = this._savedManualShaftLayout;
    this.meshesSnapped = false;
    this.commit((proj) => {
      if (!saved) return;
      for (const s of proj.shafts || []) {
        const pos = saved.get(s.id);
        if (pos && (Math.abs(s.x - pos.x) > 0.1 || Math.abs(s.y - pos.y) > 0.1)) {
          s.x = pos.x;
          s.y = pos.y;
          movedCount += 1;
        }
      }
    }, { skipAutoAlign: true });
    return { snapped: false, movedCount };
  }

  loadPreset(presetId) {
    this.loadProject(buildPreset(presetId));
  }

  setSelection(sel) {
    this.selection = sel;
    this.multiSelection = sel ? [sel] : [];
    for (const fn of this.listeners) fn(this);
  }

  setMultiSelection(items) {
    const seen = new Set();
    const list = [];
    for (const it of items || []) {
      if (!it?.kind || !it?.id) continue;
      const key = `${it.kind}:${it.id}`;
      if (seen.has(key)) continue;
      seen.add(key);
      list.push({ kind: it.kind, id: it.id });
    }
    this.multiSelection = list;
    this.selection = list.length > 0 ? list[list.length - 1] : null;
    for (const fn of this.listeners) fn(this);
  }

  toggleSelection(sel) {
    if (!sel?.kind || !sel?.id) return;
    const idx = this.multiSelection.findIndex((s) => s.kind === sel.kind && s.id === sel.id);
    if (idx >= 0) {
      const next = this.multiSelection.filter((_, i) => i !== idx);
      this.setMultiSelection(next);
    } else {
      this.setMultiSelection([...this.multiSelection, sel]);
    }
  }

  isSelected(kind, id) {
    return this.multiSelection.some((s) => s.kind === kind && s.id === id);
  }

  /**
   * Duplicate all currently selected shafts & elements cleanly (fresh IDs, remapped shaftIds,
   * internal meshes & clutch links preserved, dangling mesh links cleared).
   */
  duplicateSelection({ dx = 0, dy = 0, recordHistory = true } = {}) {
    const selList = this.multiSelection.length > 0
      ? this.multiSelection
      : (this.selection ? [this.selection] : []);
    if (selList.length === 0) return [];

    const createdSelection = [];

    this.commit((proj) => {
      const selectedShaftIds = new Set(selList.filter((s) => s.kind === 'shaft').map((s) => s.id));
      const selectedElIds = new Set(selList.filter((s) => s.kind === 'element').map((s) => s.id));

      const shaftIdMap = new Map(); // oldShaftId -> newShaftId
      const elIdMap = new Map();    // oldElId -> newElId
      const newElements = [];

      // 1. Clone selected shafts
      for (const s of [...proj.shafts]) {
        if (!selectedShaftIds.has(s.id)) continue;
        const clone = deepClone(s);
        clone.id = nextId('shaft');
        clone.name = `${s.name} (Copy)`;
        clone.x = (Number(s.x) || 0) + dx;
        clone.y = (Number(s.y) || 0) + dy;
        clone.segments = (clone.segments || []).map((seg) => ({ ...seg, id: nextId('seg') }));
        proj.shafts.push(clone);
        shaftIdMap.set(s.id, clone.id);
        createdSelection.push({ kind: 'shaft', id: clone.id });
      }

      // 2. Clone elements mounted on cloned shafts + independently selected elements
      for (const el of [...proj.elements]) {
        const onClonedShaft = shaftIdMap.has(el.shaftId);
        const isDirectEl = selectedElIds.has(el.id);
        if (!onClonedShaft && !isDirectEl) continue;

        const clone = deepClone(el);
        clone.id = nextId(el.type || 'el');
        clone.name = onClonedShaft ? el.name : `${el.name} (Copy)`;
        clone.meshId = null;

        if (onClonedShaft) {
          clone.shaftId = shaftIdMap.get(el.shaftId);
        } else {
          // Shift standalone duplicated element slightly along its shaft so it doesn't sit on top of original
          const sh = proj.shafts.find((x) => x.id === el.shaftId);
          const maxL = sh ? getShaftTotalLength(sh) : 200;
          const delta = sh?.orientation === 'vertical' ? dy : dx;
          clone.z = Math.max(8, Math.min(maxL - 8, (Number(el.z) || 0) + (Math.abs(delta) > 1 ? delta : 20)));
        }

        proj.elements.push(clone);
        elIdMap.set(el.id, clone.id);
        newElements.push(clone);
        if (!onClonedShaft) {
          createdSelection.push({ kind: 'element', id: clone.id });
        }
      }

      // 3. Remap clutch engagedGearId if both clutch and gear were cloned
      for (const el of newElements) {
        if (el.type === 'coupling' && el.engagedGearId) {
          el.engagedGearId = elIdMap.get(el.engagedGearId) || null;
        }
      }

      // 4. Clone meshes whose BOTH gears are inside the cloned set
      for (const m of [...proj.meshes]) {
        const ng1 = elIdMap.get(m.gear1Id);
        const ng2 = elIdMap.get(m.gear2Id);
        if (!ng1 || !ng2) continue;
        const mClone = deepClone(m);
        mClone.id = nextId('mesh');
        mClone.name = `${m.name} (Copy)`;
        mClone.gear1Id = ng1;
        mClone.gear2Id = ng2;
        if (mClone.driverGearId) mClone.driverGearId = elIdMap.get(mClone.driverGearId) || null;
        proj.meshes.push(mClone);
        const g1Obj = proj.elements.find((x) => x.id === ng1);
        const g2Obj = proj.elements.find((x) => x.id === ng2);
        if (g1Obj && !g1Obj.meshId) g1Obj.meshId = mClone.id;
        if (g2Obj && !g2Obj.meshId) g2Obj.meshId = mClone.id;
      }
    }, { recordHistory });

    this.setMultiSelection(createdSelection);
    return createdSelection;
  }

  deleteSelection() {
    const selList = this.multiSelection.length > 0
      ? this.multiSelection
      : (this.selection ? [this.selection] : []);
    if (selList.length === 0) return;

    this.commit((proj) => {
      const delShafts = new Set(selList.filter((s) => s.kind === 'shaft').map((s) => s.id));
      const delEls = new Set(selList.filter((s) => s.kind === 'element').map((s) => s.id));
      const delMeshes = new Set(selList.filter((s) => s.kind === 'mesh').map((s) => s.id));
      const delPlans = new Set(selList.filter((s) => s.kind === 'planetary').map((s) => s.id));

      for (const el of proj.elements) {
        if (delShafts.has(el.shaftId)) delEls.add(el.id);
      }

      proj.shafts = proj.shafts.filter((s) => !delShafts.has(s.id));
      proj.elements = proj.elements.filter((e) => !delEls.has(e.id));
      proj.meshes = proj.meshes.filter((m) => !delMeshes.has(m.id) && !delEls.has(m.gear1Id) && !delEls.has(m.gear2Id));
      proj.planetaryStages = proj.planetaryStages.filter(
        (p) => !delPlans.has(p.id) && !delShafts.has(p.sunShaftId) && !delShafts.has(p.carrierShaftId) && !delShafts.has(p.ringShaftId)
      );
      if (Array.isArray(proj.groups)) {
        const delGroups = new Set(selList.filter((s) => s.kind === 'group').map((s) => s.id));
        proj.groups = proj.groups.filter((g) => !delGroups.has(g.id));
      }
    });
    this.setSelection(null);
  }

  // ===== Reusable Sub-Assembly Groups (.gbxgroup) =====

  getGroupFor(kind, id) {
    const groups = this.project.groups || [];
    for (const g of groups) {
      if (kind === 'group' && g.id === id) return g;
      if (kind === 'shaft' && (g.shaftIds || []).includes(id)) return g;
      if (kind === 'element' && (g.elementIds || []).includes(id)) return g;
      if (kind === 'mesh' && (g.meshIds || []).includes(id)) return g;
      if (kind === 'planetary' && (g.planetaryStageIds || []).includes(id)) return g;
    }
    return null;
  }

  groupSelection(groupName = 'Sub-Assembly Group') {
    const selList = this.multiSelection.length > 0
      ? this.multiSelection
      : (this.selection ? [this.selection] : []);
    if (selList.length === 0) return null;

    let createdGroup = null;
    this.commit((proj) => {
      if (!Array.isArray(proj.groups)) proj.groups = [];

      const shaftSet = new Set(selList.filter((s) => s.kind === 'shaft').map((s) => s.id));
      const elSet = new Set(selList.filter((s) => s.kind === 'element').map((s) => s.id));
      const planSet = new Set(selList.filter((s) => s.kind === 'planetary').map((s) => s.id));

      // Include parent shafts of any selected planetary stages
      for (const st of proj.planetaryStages || []) {
        if (planSet.has(st.id) || shaftSet.has(st.sunShaftId) || shaftSet.has(st.carrierShaftId)) {
          planSet.add(st.id);
          [st.sunShaftId, st.carrierShaftId, st.ringShaftId, st.planetPinShaftId].forEach((sid) => {
            if (sid) shaftSet.add(sid);
          });
        }
      }

      // Include parent shafts of selected elements if any shaft is selected, or all elements on selected shafts
      for (const el of proj.elements || []) {
        if (shaftSet.has(el.shaftId)) elSet.add(el.id);
      }

      // Include internal meshes where BOTH gears are in elSet
      const meshSet = new Set();
      for (const m of proj.meshes || []) {
        if (elSet.has(m.gear1Id) && elSet.has(m.gear2Id)) meshSet.add(m.id);
      }

      if (shaftSet.size === 0 && elSet.size === 0) return;

      // Remove any existing group membership for these items
      for (const g of proj.groups) {
        g.shaftIds = (g.shaftIds || []).filter((id) => !shaftSet.has(id));
        g.elementIds = (g.elementIds || []).filter((id) => !elSet.has(id));
        g.meshIds = (g.meshIds || []).filter((id) => !meshSet.has(id));
        g.planetaryStageIds = (g.planetaryStageIds || []).filter((id) => !planSet.has(id));
      }
      proj.groups = proj.groups.filter((g) => (g.shaftIds?.length || 0) + (g.elementIds?.length || 0) > 0);

      createdGroup = {
        id: nextId('grp'),
        name: String(groupName || 'Sub-Assembly Group').trim() || 'Sub-Assembly Group',
        locked: true,
        modified: false,
        angleDeg: 0,
        shaftIds: Array.from(shaftSet),
        elementIds: Array.from(elSet),
        meshIds: Array.from(meshSet),
        planetaryStageIds: Array.from(planSet)
      };
      proj.groups.push(createdGroup);
      this._applyGroupPrefix(proj, createdGroup, null, createdGroup.name);
    });

    if (createdGroup) this.setSelection({ kind: 'group', id: createdGroup.id });
    return createdGroup;
  }

  _stripPrefix(name, prefixName) {
    if (!prefixName) return String(name || '');
    const pfx = `${prefixName} · `;
    return String(name || '').startsWith(pfx) ? String(name).slice(pfx.length) : String(name || '');
  }

  _applyGroupPrefix(proj, grp, oldGroupName, newGroupName) {
    if (!grp || !newGroupName) return;
    const newPfx = `${newGroupName} · `;
    const updateName = (obj) => {
      if (!obj) return;
      const base = this._stripPrefix(obj.name, oldGroupName);
      obj.name = base.startsWith(newPfx) ? base : `${newPfx}${base}`;
    };
    const shaftSet = new Set(grp.shaftIds || []);
    const elSet = new Set(grp.elementIds || []);
    const meshSet = new Set(grp.meshIds || []);
    const planSet = new Set(grp.planetaryStageIds || []);
    for (const s of proj.shafts || []) if (shaftSet.has(s.id)) updateName(s);
    for (const e of proj.elements || []) if (elSet.has(e.id) || shaftSet.has(e.shaftId)) updateName(e);
    for (const m of proj.meshes || []) if (meshSet.has(m.id)) updateName(m);
    for (const p of proj.planetaryStages || []) if (planSet.has(p.id)) updateName(p);
  }

  renameGroup(groupId, newName) {
    const clean = String(newName || '').trim() || 'Sub-Assembly Group';
    this.commit((proj) => {
      const grp = (proj.groups || []).find((g) => g.id === groupId);
      if (!grp) return;
      const oldName = grp.name;
      grp.name = clean;
      grp.modified = true;
      this._applyGroupPrefix(proj, grp, oldName, clean);
    });
  }

  _getGroupCentroid(proj, grp) {
    const shafts = (proj.shafts || []).filter((s) => (grp.shaftIds || []).includes(s.id));
    if (shafts.length === 0) return { cx: 0, cy: 0 };
    let sumX = 0;
    let sumY = 0;
    let count = 0;
    for (const s of shafts) {
      const len = getShaftTotalLength(s);
      const rad = (getShaftAngle2D(s) * Math.PI) / 180;
      const sx = Number(s.x) || 0;
      const sy = Number(s.y) || 0;
      sumX += sx + (sx + len * Math.cos(rad));
      sumY += sy + (sy + len * Math.sin(rad));
      count += 2;
    }
    return { cx: sumX / count, cy: sumY / count };
  }

  mirrorGroup(groupId, axis = 'x') {
    this.commit((proj) => {
      const grp = (proj.groups || []).find((g) => g.id === groupId);
      if (!grp) return;
      const { cx, cy } = this._getGroupCentroid(proj, grp);
      const shaftSet = new Set(grp.shaftIds || []);
      for (const s of proj.shafts || []) {
        if (!shaftSet.has(s.id)) continue;
        const ang = getShaftAngle2D(s);
        if (axis === 'x') {
          s.x = Number((2 * cx - (Number(s.x) || 0)).toFixed(2));
          const newAng = (((180 - ang) % 360) + 360) % 360;
          s.angle2D = Number(newAng.toFixed(2));
        } else {
          s.y = Number((2 * cy - (Number(s.y) || 0)).toFixed(2));
          const newAng = (((-ang) % 360) + 360) % 360;
          s.angle2D = Number(newAng.toFixed(2));
        }
        s.orientation = Math.abs(s.angle2D - 90) < 1e-3 || Math.abs(s.angle2D - 270) < 1e-3 ? 'vertical' : 'horizontal';
      }
      grp.modified = true;
    });
  }

  rotateGroup(groupId, targetAngleDeg) {
    const target = Number(targetAngleDeg);
    if (!Number.isFinite(target)) return;
    this.commit((proj) => {
      const grp = (proj.groups || []).find((g) => g.id === groupId);
      if (!grp) return;
      const prevAngle = Number(grp.angleDeg) || 0;
      const deltaDeg = target - prevAngle;
      if (Math.abs(deltaDeg) < 1e-6) return;

      const { cx, cy } = this._getGroupCentroid(proj, grp);
      const rad = (deltaDeg * Math.PI) / 180;
      const cos = Math.cos(rad);
      const sin = Math.sin(rad);
      const shaftSet = new Set(grp.shaftIds || []);

      for (const s of proj.shafts || []) {
        if (!shaftSet.has(s.id)) continue;
        const rx = (Number(s.x) || 0) - cx;
        const ry = (Number(s.y) || 0) - cy;
        s.x = Number((cx + rx * cos - ry * sin).toFixed(2));
        s.y = Number((cy + rx * sin + ry * cos).toFixed(2));
        const newAng = (((getShaftAngle2D(s) + deltaDeg) % 360) + 360) % 360;
        s.angle2D = Number(newAng.toFixed(2));
        s.orientation = Math.abs(s.angle2D - 90) < 1e-3 || Math.abs(s.angle2D - 270) < 1e-3 ? 'vertical' : 'horizontal';
      }
      grp.angleDeg = Number((((target % 360) + 360) % 360).toFixed(2));
      grp.modified = true;
    });
  }

  ungroup(groupId) {
    const grp = (this.project.groups || []).find((g) => g.id === groupId);
    if (!grp) return;
    if (this.editingGroupId === groupId) this.editingGroupId = null;
    const restoredSel = [
      ...(grp.shaftIds || []).map((id) => ({ kind: 'shaft', id })),
      ...(grp.elementIds || []).filter((eid) => {
        const el = this.project.elements.find((e) => e.id === eid);
        return el && !(grp.shaftIds || []).includes(el.shaftId);
      }).map((id) => ({ kind: 'element', id }))
    ];
    this.commit((proj) => {
      proj.groups = (proj.groups || []).filter((g) => g.id !== groupId);
    });
    this.setMultiSelection(restoredSel);
  }

  deleteGroup(groupId) {
    const grp = (this.project.groups || []).find((g) => g.id === groupId);
    if (!grp) return;
    this.commit((proj) => {
      const delShafts = new Set(grp.shaftIds || []);
      const delEls = new Set(grp.elementIds || []);
      for (const el of proj.elements) {
        if (delShafts.has(el.shaftId)) delEls.add(el.id);
      }
      proj.shafts = proj.shafts.filter((s) => !delShafts.has(s.id));
      proj.elements = proj.elements.filter((e) => !delEls.has(e.id));
      proj.meshes = proj.meshes.filter((m) => !delEls.has(m.gear1Id) && !delEls.has(m.gear2Id));
      proj.planetaryStages = proj.planetaryStages.filter(
        (p) => !(grp.planetaryStageIds || []).includes(p.id) && !delShafts.has(p.sunShaftId) && !delShafts.has(p.carrierShaftId)
      );
      proj.groups = (proj.groups || []).filter((g) => g.id !== groupId);
    });
    this.setSelection(null);
  }

  /**
   * Export a group as a self-contained .gbxgroup JSON string (coordinates normalized to (0,0),
   * full detailedPayloads preserved, zero dangling external links).
   */
  exportGroupJSON(groupId) {
    const grp = (this.project.groups || []).find((g) => g.id === groupId);
    if (!grp) throw new Error('Group not found.');

    const shaftSet = new Set(grp.shaftIds || []);
    const elSet = new Set(grp.elementIds || []);
    const shafts = deepClone((this.project.shafts || []).filter((s) => shaftSet.has(s.id)));
    const elements = deepClone((this.project.elements || []).filter((e) => elSet.has(e.id) || shaftSet.has(e.shaftId)));
    const fullElSet = new Set(elements.map((e) => e.id));

    const meshes = deepClone((this.project.meshes || []).filter((m) => fullElSet.has(m.gear1Id) && fullElSet.has(m.gear2Id)));
    const meshSet = new Set(meshes.map((m) => m.id));
    const planetaryStages = deepClone((this.project.planetaryStages || []).filter(
      (p) => (grp.planetaryStageIds || []).includes(p.id) || (shaftSet.has(p.sunShaftId) && shaftSet.has(p.carrierShaftId))
    ));

    // Normalize coordinates relative to top-left of group's shafts & strip group prefix so re-import stays clean
    const minX = shafts.length ? Math.min(...shafts.map((s) => Number(s.x) || 0)) : 0;
    const minY = shafts.length ? Math.min(...shafts.map((s) => Number(s.y) || 0)) : 0;
    for (const s of shafts) {
      s.x = (Number(s.x) || 0) - minX;
      s.y = (Number(s.y) || 0) - minY;
      s.name = this._stripPrefix(s.name, grp.name);
    }
    for (const e of elements) e.name = this._stripPrefix(e.name, grp.name);
    for (const m of meshes) m.name = this._stripPrefix(m.name, grp.name);
    for (const p of planetaryStages) p.name = this._stripPrefix(p.name, grp.name);

    // Strip any dangling external references
    for (const e of elements) {
      if (e.meshId && !meshSet.has(e.meshId)) e.meshId = null;
      if (e.engagedGearId && !fullElSet.has(e.engagedGearId)) e.engagedGearId = null;
      if (e.engagedElement1Id && !fullElSet.has(e.engagedElement1Id)) e.engagedElement1Id = null;
      if (e.engagedElement2Id && !fullElSet.has(e.engagedElement2Id)) e.engagedElement2Id = null;
      if (e.linkedShaftId && !shaftSet.has(e.linkedShaftId)) e.linkedShaftId = null;
    }

    return JSON.stringify({
      format: 'gbx-group-v1',
      meta: {
        name: grp.name,
        exportedAt: new Date().toISOString()
      },
      shafts,
      elements,
      meshes,
      planetaryStages
    }, null, 2);
  }

  /**
   * Insert a .gbxgroup JSON into the current project with fresh IDs, remapped internal links,
   * and wrapped in a locked Group so it moves as one unit until Ungrouped.
   */
  insertGroupJSON(jsonText, { offsetX = null, offsetY = null, recordHistory = true } = {}) {
    const parsed = typeof jsonText === 'string' ? JSON.parse(jsonText) : jsonText;
    if (!parsed || !Array.isArray(parsed.shafts)) {
      throw new Error('Invalid .gbxgroup file (missing shafts array).');
    }

    // Auto-place cleanly below existing shafts if no explicit offset provided
    const ox = offsetX !== null ? offsetX : 120;
    const oy = offsetY !== null
      ? offsetY
      : (this.project.shafts.length > 0
        ? Math.max(...this.project.shafts.map((s) => Number(s.y) || 0)) + 170
        : 120);

    let insertedGroup = null;

    this.commit((proj) => {
      if (!Array.isArray(proj.groups)) proj.groups = [];
      const shaftMap = new Map();
      const elMap = new Map();
      const meshMap = new Map();
      const newShaftIds = [];
      const newElIds = [];
      const newMeshIds = [];
      const newPlanIds = [];

      // 1. Shafts
      for (const s of parsed.shafts || []) {
        const clone = deepClone(s);
        const newId = nextId('shaft');
        shaftMap.set(s.id, newId);
        clone.id = newId;
        clone.x = (Number(s.x) || 0) + ox;
        clone.y = (Number(s.y) || 0) + oy;
        clone.segments = (clone.segments || []).map((seg) => ({ ...seg, id: nextId('seg') }));
        proj.shafts.push(clone);
        newShaftIds.push(newId);
      }

      // 2. Elements
      const createdEls = [];
      for (const el of parsed.elements || []) {
        const clone = deepClone(el);
        const newId = nextId(el.type || 'el');
        elMap.set(el.id, newId);
        clone.id = newId;
        clone.shaftId = shaftMap.get(el.shaftId) || clone.shaftId;
        clone.meshId = null;
        proj.elements.push(clone);
        createdEls.push(clone);
        newElIds.push(newId);
      }

      // 3. Meshes
      for (const m of parsed.meshes || []) {
        const ng1 = elMap.get(m.gear1Id);
        const ng2 = elMap.get(m.gear2Id);
        if (!ng1 || !ng2) continue;
        const clone = deepClone(m);
        const newId = nextId('mesh');
        meshMap.set(m.id, newId);
        clone.id = newId;
        clone.gear1Id = ng1;
        clone.gear2Id = ng2;
        if (clone.driverGearId) clone.driverGearId = elMap.get(clone.driverGearId) || null;
        proj.meshes.push(clone);
        newMeshIds.push(newId);
        const g1Obj = createdEls.find((x) => x.id === ng1);
        const g2Obj = createdEls.find((x) => x.id === ng2);
        if (g1Obj && !g1Obj.meshId) g1Obj.meshId = newId;
        if (g2Obj && !g2Obj.meshId) g2Obj.meshId = newId;
      }

      // 4. Remap clutch engaged references & coupling linkedShaftId
      for (const el of createdEls) {
        if (el.engagedGearId) el.engagedGearId = elMap.get(el.engagedGearId) || null;
        if (el.engagedElement1Id) el.engagedElement1Id = elMap.get(el.engagedElement1Id) || null;
        if (el.engagedElement2Id) el.engagedElement2Id = elMap.get(el.engagedElement2Id) || null;
        if (el.linkedShaftId) el.linkedShaftId = shaftMap.get(el.linkedShaftId) || null;
      }

      // 5. Planetary stages
      for (const st of parsed.planetaryStages || []) {
        const clone = deepClone(st);
        const newId = nextId('plan');
        clone.id = newId;
        clone.sunElementId = elMap.get(st.sunElementId) || st.sunElementId;
        clone.planetElementId = elMap.get(st.planetElementId) || st.planetElementId;
        clone.ringElementId = elMap.get(st.ringElementId) || st.ringElementId;
        clone.sunShaftId = shaftMap.get(st.sunShaftId) || st.sunShaftId;
        clone.carrierShaftId = shaftMap.get(st.carrierShaftId) || st.carrierShaftId;
        clone.ringShaftId = shaftMap.get(st.ringShaftId) || st.ringShaftId;
        clone.planetPinShaftId = st.planetPinShaftId ? (shaftMap.get(st.planetPinShaftId) || st.planetPinShaftId) : null;
        proj.planetaryStages.push(clone);
        newPlanIds.push(newId);
      }

      insertedGroup = {
        id: nextId('grp'),
        name: parsed.meta?.name || 'Imported Group',
        locked: true,
        modified: false,
        angleDeg: 0,
        shaftIds: newShaftIds,
        elementIds: newElIds,
        meshIds: newMeshIds,
        planetaryStageIds: newPlanIds
      };
      proj.groups.push(insertedGroup);
      this._applyGroupPrefix(proj, insertedGroup, null, insertedGroup.name);
    }, { recordHistory, skipAutoAlign: true });

    if (insertedGroup) this.setSelection({ kind: 'group', id: insertedGroup.id });
    return insertedGroup;
  }

  duplicateGroup(groupId, { dx = 40, dy = 80, recordHistory = true } = {}) {
    const grp = (this.project.groups || []).find((g) => g.id === groupId);
    if (!grp) return null;
    const shafts = (this.project.shafts || []).filter((s) => (grp.shaftIds || []).includes(s.id));
    const minX = shafts.length ? Math.min(...shafts.map((s) => Number(s.x) || 0)) : 0;
    const minY = shafts.length ? Math.min(...shafts.map((s) => Number(s.y) || 0)) : 0;
    const json = this.exportGroupJSON(groupId);
    const parsed = JSON.parse(json);
    parsed.meta.name = `${grp.name} (Copy)`;
    return this.insertGroupJSON(parsed, { offsetX: minX + dx, offsetY: minY + dy, recordHistory });
  }

  canUndo() {
    return this.historyIndex > 0;
  }

  canRedo() {
    return this.historyIndex < this.history.length - 1;
  }

  undo() {
    if (!this.canUndo()) return;
    this.historyIndex -= 1;
    this.project = deepClone(this.history[this.historyIndex]);
    this.notify();
  }

  redo() {
    if (!this.canRedo()) return;
    this.historyIndex += 1;
    this.project = deepClone(this.history[this.historyIndex]);
    this.notify();
  }

  toJSON() {
    return JSON.stringify(this.project, null, 2);
  }
}
