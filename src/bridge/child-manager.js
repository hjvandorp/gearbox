/**
 * child-manager.js — Manages Live-Synced Child Calculator Windows (Cylindrical, Bevel, Bearing).
 *
 * Uses BroadcastChannel + platform.openChildWindow() so the exact same sync protocol works
 * in both Browser/GitHub Pages (window.open) and Tauri Desktop (WebviewWindow in Phase 5).
 */

import { createSyncChannel, openChildWindow } from '../platform/platform.js';
import {
  getPitchDiameter,
  computeWorkingCenterDistance,
  getShaftDiameterAt,
  getShaftSegmentAt,
  getIntegralBlankGeometry,
  getBearingRelativeRPM,
  computeGearMountingGeometry,
  getGearMeshes,
  getConnectedCylindricalTrain
} from '../model/schema.js';

const CHANNEL_NAME = 'gearbox-studio-sync-v1';

export class ChildWindowManager {
  constructor(store, { onNotify } = {}) {
    this.store = store;
    this.onNotify = onNotify || (() => {});
    this.channel = createSyncChannel(CHANNEL_NAME);
    this.openWindows = new Map(); // targetId -> { win, targetKind, calcType }
    this._committingTargetId = null;
    this._batchResolver = null; // { targetId, resolve } when headless batch rating is awaiting a commit
    this._batchCancelled = false;
    this._batchRunning = false;

    this.channel.addEventListener('message', (e) => this._handleMessage(e.data));
  }

  /**
   * Open a calculator in pure Standalone Mode (no gearbox sync banner).
   */
  openStandalone(calcType) {
    const unitSystem = this.store.project?.meta?.unitSystem || 'metric';
    const url = `./calculators/${calcType}/index.html?gbxUnits=${encodeURIComponent(unitSystem)}`;
    const win = openChildWindow(url, `gbx_standalone_${calcType}_${Date.now()}`);
    if (!win) {
      this.onNotify('Popup was blocked by the browser. Please allow popups for localhost.');
    }
  }

  /**
   * Resolve a clicked element/mesh/planetary stage into its target calculator and open it.
   */
  openForTarget({ kind, item }) {
    const { project } = this.store;
    let targetId = item.id;
    let targetKind = kind;
    let calcType = null;

    if (kind === 'mesh') {
      calcType = item.meshType === 'bevel' ? 'bevel' : 'cylindrical';
    } else if (kind === 'planetary') {
      calcType = 'cylindrical';
    } else if (kind === 'shaft') {
      calcType = 'shaft';
    } else if (kind === 'element') {
      if (item.type === 'bearing') {
        calcType = 'bearing';
      } else if (item.type === 'cylindrical_gear') {
        // If gear belongs to one or more meshes or a planetary stage, open the mesh/stage so partners stay synced
        const linkedMesh = (item.meshId && project.meshes.find((m) => m.id === item.meshId))
          || getGearMeshes(project, item.id)[0]
          || null;
        if (linkedMesh) {
          targetId = linkedMesh.id;
          targetKind = 'mesh';
        } else {
          const plan = project.planetaryStages.find(
            (p) => p.sunElementId === item.id || p.planetElementId === item.id || p.ringElementId === item.id
          );
          if (plan) {
            targetId = plan.id;
            targetKind = 'planetary';
          }
        }
        calcType = 'cylindrical';
      } else if (item.type === 'bevel_gear') {
        const linkedMesh = (item.meshId && project.meshes.find((m) => m.id === item.meshId))
          || getGearMeshes(project, item.id)[0]
          || null;
        if (linkedMesh) {
          targetId = linkedMesh.id;
          targetKind = 'mesh';
        }
        calcType = 'bevel';
      } else if (item.type === 'coupling') {
        calcType = 'joint';
      }
    }

    if (!calcType) {
      this.onNotify(`No detailed calculator is associated with "${item.name || kind}".`);
      return;
    }

    // Reuse existing open window if still open
    const existing = this.openWindows.get(targetId);
    if (existing?.win && !existing.win.closed) {
      existing.win.focus();
      this._sendTargetData(targetId, targetKind, calcType, 'gbx:update-loads');
      return;
    }

    const qs = new URLSearchParams({
      gbxTarget: targetId,
      gbxKind: targetKind,
      gbxChannel: CHANNEL_NAME,
      gbxUnits: project.meta?.unitSystem || 'metric'
    });
    const url = `./calculators/${calcType}/index.html?${qs.toString()}`;
    const win = openChildWindow(url, `gbx_calc_${targetId}`);
    if (!win) {
      this.onNotify('Popup was blocked by the browser. Please allow popups for localhost.');
      return;
    }

    this.openWindows.set(targetId, { win, targetKind, calcType });
    this.onNotify(`Opened ${calcType} calculator for "${item.name}"`);
  }

  /**
   * Push updated operating speeds/torques/forces to all currently open child windows.
   */
  pushLoadsToOpenChildren() {
    for (const [targetId, meta] of this.openWindows.entries()) {
      if (targetId === this._committingTargetId) continue;
      if (meta.win && meta.win.closed) {
        this.openWindows.delete(targetId);
        continue;
      }
      this._sendTargetData(targetId, meta.targetKind, meta.calcType, 'gbx:update-loads');
    }
  }

  _handleMessage(msg) {
    if (!msg || typeof msg !== 'object') return;

    if (msg.type === 'child:ready') {
      this._sendTargetData(msg.targetId, msg.targetKind, msg.calcType, 'gbx:init');
      return;
    }

    if (msg.type === 'child:commit') {
      this._applyCommit(msg);
      if (this._batchResolver && msg.targetId === this._batchResolver.targetId) {
        const res = this._batchResolver.resolve;
        this._batchResolver = null;
        res(true);
      }
    }
  }

  /**
   * Cancel an in-progress headless batch rating run.
   */
  cancelBatchRating() {
    this._batchCancelled = true;
    if (this._batchResolver) {
      const res = this._batchResolver.resolve;
      this._batchResolver = null;
      res(false);
    }
  }

  /**
   * Sequentially run detailed calculations for all (or only unrated) meshes, planetary stages,
   * shafts, and bearings using a hidden off-screen iframe so results are 100% identical to
   * opening each calculator manually, with zero popups.
   */
  async runAllRatings({ onlyUnrated = false, onProgress = null } = {}) {
    if (this._batchRunning) return { completed: 0, total: 0, cancelled: false };
    this._batchRunning = true;
    this._batchCancelled = false;

    const proj = this.store.project;
    const queue = [];

    for (const m of proj.meshes || []) {
      if (onlyUnrated && m.ratings) continue;
      queue.push({
        targetId: m.id,
        targetKind: 'mesh',
        calcType: m.meshType === 'bevel' ? 'bevel' : 'cylindrical',
        name: m.name
      });
    }
    for (const p of proj.planetaryStages || []) {
      if (onlyUnrated && p.ratings) continue;
      queue.push({
        targetId: p.id,
        targetKind: 'planetary',
        calcType: 'cylindrical',
        name: p.name
      });
    }
    for (const s of proj.shafts || []) {
      if (onlyUnrated && s.ratings) continue;
      queue.push({
        targetId: s.id,
        targetKind: 'shaft',
        calcType: 'shaft',
        name: s.name
      });
    }
    for (const b of (proj.elements || []).filter((e) => e.type === 'bearing')) {
      if (onlyUnrated && b.ratings) continue;
      queue.push({
        targetId: b.id,
        targetKind: 'element',
        calcType: 'bearing',
        name: b.name
      });
    }

    const total = queue.length;
    if (total === 0) {
      this._batchRunning = false;
      this.onNotify('All components are already rated.');
      return { completed: 0, total: 0, cancelled: false };
    }

    let completed = 0;
    const unitSystem = proj.meta?.unitSystem || 'metric';

    for (let i = 0; i < queue.length; i += 1) {
      if (this._batchCancelled) break;
      const job = queue[i];
      onProgress?.({ running: true, done: completed, total, currentName: job.name });

      await new Promise((resolve) => {
        const iframe = document.createElement('iframe');
        iframe.style.cssText = 'position:fixed;left:-10000px;top:-10000px;width:1280px;height:900px;opacity:0;pointer-events:none;border:0;';
        let finished = false;
        const cleanup = (ok) => {
          if (finished) return;
          finished = true;
          clearTimeout(timer);
          if (this._batchResolver?.targetId === job.targetId) this._batchResolver = null;
          try { iframe.remove(); } catch (_) {}
          resolve(ok);
        };

        this._batchResolver = { targetId: job.targetId, resolve: cleanup };
        const timer = setTimeout(() => cleanup(false), 8000);

        const qs = new URLSearchParams({
          gbxTarget: job.targetId,
          gbxKind: job.targetKind,
          gbxChannel: CHANNEL_NAME,
          gbxUnits: unitSystem,
          gbxAutoRate: '1'
        });
        iframe.src = `./calculators/${job.calcType}/index.html?${qs.toString()}`;
        document.body.appendChild(iframe);
      });

      if (!this._batchCancelled) completed += 1;
      onProgress?.({ running: !this._batchCancelled && completed < total, done: completed, total, currentName: job.name });
    }

    const wasCancelled = this._batchCancelled;
    this._batchRunning = false;
    this._batchCancelled = false;
    onProgress?.({ running: false, done: completed, total, currentName: '' });
    this.onNotify(wasCancelled
      ? `Batch rating cancelled (${completed}/${total} completed).`
      : `Completed ratings for ${completed}/${total} components.`);
    return { completed, total, cancelled: wasCancelled };
  }

  /**
   * Resolve which gear in a mesh is Gear 1 (Driver) and Gear 2 (Driven),
   * respecting explicit manual `mesh.driverGearId` override or falling back to
   * the solved kinematic driver (`mr.driverId`) so teeth, facewidths, profile shifts,
   * speed, and torque always stay paired on the same gear.
   */
  _resolveMeshGears(mesh, elementsById, kinematics) {
    const mr = kinematics.meshes.find((m) => m.meshId === mesh.id);
    let g1Id = mesh.gear1Id;
    let g2Id = mesh.gear2Id;

    if (mesh.driverGearId && (mesh.driverGearId === mesh.gear1Id || mesh.driverGearId === mesh.gear2Id)) {
      g1Id = mesh.driverGearId;
      g2Id = mesh.driverGearId === mesh.gear1Id ? mesh.gear2Id : mesh.gear1Id;
    } else if (mr && (mr.driverId === mesh.gear1Id || mr.driverId === mesh.gear2Id)) {
      g1Id = mr.driverId;
      g2Id = mr.drivenId;
    }

    const g1 = elementsById.get(g1Id);
    const g2 = elementsById.get(g2Id);
    let loads = {};
    if (mr) {
      const g1IsKinDriver = g1Id === mr.driverId;
      loads = {
        speedRPM: g1IsKinDriver ? mr.inputRPM : mr.outputRPM,
        torqueNm: g1IsKinDriver ? mr.inputTorqueNm : mr.outputTorqueNm,
        powerKW: mr.powerKW
      };
    }
    return { g1, g2, mr, loads };
  }

  _buildTargetPayload(targetId, targetKind) {
    const { project, kinematics } = this.store;
    const elementsById = new Map(project.elements.map((e) => [e.id, e]));

    if (targetKind === 'shaft') {
      const shaft = project.shafts.find((s) => s.id === targetId);
      if (!shaft) return null;
      const sr = kinematics.shaftsById.get(shaft.id);
      const sFea = this.store.fea?.shaftsById?.get(shaft.id);
      const counts = { B: 0, G: 0, C: 0, I: 0, O: 0, F: 0 };
      const codeById = new Map();
      for (const el of project.elements) {
        const pfx = el.type === 'bearing' ? 'B'
          : (el.type === 'cylindrical_gear' || el.type === 'bevel_gear') ? 'G'
          : el.type === 'coupling' ? 'C'
          : el.type === 'power_input' ? 'I'
          : el.type === 'power_output' ? 'O' : 'F';
        counts[pfx] += 1;
        codeById.set(el.id, `${pfx}${counts[pfx]}`);
      }
      const mountedMarkers = project.elements
        .filter((e) => e.shaftId === shaft.id)
        .map((e) => ({ code: codeById.get(e.id) || '', name: e.name, z: e.z, type: e.type }));

      const integralFeatures = [];
      for (const e of project.elements) {
        if (e.shaftId !== shaft.id || e.hubConnection !== 'integral') continue;
        const blank = getIntegralBlankGeometry(e);
        if (!blank) continue;
        const z = Number(e.z) || 0;
        const zStart = z - blank.width / 2;
        const zEnd = z + blank.width / 2;
        const segInfo = getShaftSegmentAt(shaft, z);
        const segs = shaft.segments || [];
        const prevSeg = segInfo.index > 0 ? segs[segInfo.index - 1] : null;
        const nextSeg = segInfo.index < segs.length - 1 ? segs[segInfo.index + 1] : null;
        const straddlesStep = Boolean(
          (prevSeg && Math.abs((Number(prevSeg.od) || 40) - segInfo.od) > 0.5 && zStart < segInfo.zStart - 0.5)
          || (nextSeg && Math.abs((Number(nextSeg.od) || 40) - segInfo.od) > 0.5 && zEnd > segInfo.zEnd + 0.5)
        );
        integralFeatures.push({
          elementId: e.id,
          code: codeById.get(e.id) || '',
          name: e.name,
          type: e.type,
          z,
          zStart: Number(zStart.toFixed(3)),
          zEnd: Number(zEnd.toFixed(3)),
          length: blank.width,
          od: blank.od,
          rootDia: blank.rootDia,
          segIndex: segInfo.index,
          straddlesStep
        });
      }

      return {
        label: shaft.name,
        payload: shaft.detailedPayload || null,
        geometry: {
          segments: shaft.segments,
          integralFeatures,
          bores: shaft.bores || [],
          centerDrills: shaft.centerDrills || null,
          material: shaft.material
        },
        loads: {
          speedRPM: sr?.solved ? sr.speedRPM : 0,
          torqueNm: sr?.solved ? sr.torqueNm : 0,
          powerKW: sr?.solved ? sr.powerKW : 0,
          feaStations: sFea?.stations || [],
          mountedMarkers
        }
      };
    }

    if (targetKind === 'mesh') {
      const mesh = project.meshes.find((m) => m.id === targetId);
      if (!mesh) return null;
      const { g1, g2, loads } = this._resolveMeshGears(mesh, elementsById, kinematics);

      if (mesh.meshType === 'bevel') {
        const de2 = g2 ? getPitchDiameter(g2) : 176;
        const s1 = g1 ? project.shafts.find((s) => s.id === g1.shaftId) : null;
        const s2 = g2 ? project.shafts.find((s) => s.id === g2.shaftId) : null;
        const bore1 = g1 ? (Number(g1.bore) > 0 ? Number(g1.bore) : (s1 ? getShaftDiameterAt(s1, g1.z) : 0)) : 0;
        const bore2 = g2 ? (Number(g2.bore) > 0 ? Number(g2.bore) : (s2 ? getShaftDiameterAt(s2, g2.z) : 0)) : 0;
        const m1 = g1 ? computeGearMountingGeometry(g1, project) : null;
        const m2 = g2 ? computeGearMountingGeometry(g2, project) : null;
        let bevelMountingType = null;
        if (m1?.hasSpan && m2?.hasSpan) {
          const c1 = m1.mountType === 'cantilever' ? 1 : 0;
          const c2 = m2.mountType === 'cantilever' ? 1 : 0;
          bevelMountingType = (c1 + c2 === 0) ? 'none' : (c1 + c2 === 2) ? 'both' : 'one';
        }
        return {
          label: mesh.name,
          payload: mesh.detailedPayload || null,
          geometry: {
            z1: g1?.teeth,
            z2: g2?.teeth,
            de2,
            faceWidth: g2?.faceWidth || g1?.faceWidth,
            spiralAngle: g1?.spiralAngle ?? g2?.spiralAngle ?? 35,
            shaftAngle: mesh.shaftAngle || 90,
            toothType: g1?.toothType || 'spiral',
            hand1: g1?.hand || 'LH',
            materialQuality1: g1?.materialQuality || 'MQ',
            materialQuality2: g2?.materialQuality || 'MQ',
            bore1,
            bore2,
            blankOpts: mesh.blankOpts || null,
            mounting: {
              g1: m1 ? { dsh: m1.dsh, hasSpan: m1.hasSpan, bearingSpan: m1.bearingSpan, spanOffset: m1.spanOffset, mountType: m1.mountType } : null,
              g2: m2 ? { dsh: m2.dsh, hasSpan: m2.hasSpan, bearingSpan: m2.bearingSpan, spanOffset: m2.spanOffset, mountType: m2.mountType } : null,
              bevelMountingType
            }
          },
          loads
        };
      }

      const m1 = g1 ? computeGearMountingGeometry(g1, project) : null;
      const m2 = g2 ? computeGearMountingGeometry(g2, project) : null;
      const s1 = g1 ? kinematics.gearMeshStatsById?.get(g1.id) : null;
      const s2 = g2 ? kinematics.gearMeshStatsById?.get(g2.id) : null;
      return {
        label: mesh.name,
        payload: mesh.detailedPayload || null,
        geometry: {
          isPlanetary: false,
          module: g1?.module || 3.5,
          pressureAngle: g1?.pressureAngle || 20,
          helixAngle: g1?.helixAngle || 0,
          hand1: g1?.hand || 'RH',
          z1: g1?.teeth || 20,
          z2: g2?.teeth || 40,
          b1: g1?.faceWidth || 36,
          b2: g2?.faceWidth || 36,
          x1: Number(g1?.profileShift) || 0,
          x2: Number(g2?.profileShift) || 0,
          materialQuality1: g1?.materialQuality || 'MQ',
          materialQuality2: g2?.materialQuality || 'MQ',
          workingCenterDistance: Number(mesh.workingCenterDistance) || (computeWorkingCenterDistance(g1, g2).valid ? Number(computeWorkingCenterDistance(g1, g2).aw.toFixed(3)) : null),
          trainContext: {
            g1IsIdler: Boolean(s1?.isIdler),
            g2IsIdler: Boolean(s2?.isIdler),
            g1ContactsPerRev: s1?.contactsPerRev || 1,
            g2ContactsPerRev: s2?.contactsPerRev || 1
          },
          mounting: {
            g1: m1 ? { dsh: m1.dsh, di: m1.di, hasSpan: m1.hasSpan, bearingSpan: m1.bearingSpan, spanOffset: m1.spanOffset, mountType: m1.mountType } : null,
            g2: m2 ? { dsh: m2.dsh, di: m2.di, hasSpan: m2.hasSpan, bearingSpan: m2.bearingSpan, spanOffset: m2.spanOffset, mountType: m2.mountType } : null
          }
        },
        loads
      };
    }

    if (targetKind === 'planetary') {
      const stage = project.planetaryStages.find((p) => p.id === targetId);
      if (!stage) return null;
      const sun = elementsById.get(stage.sunElementId);
      const planet = elementsById.get(stage.planetElementId);
      const ring = elementsById.get(stage.ringElementId);
      const pr = kinematics.planetary.find((p) => p.stageId === stage.id);

      const mS = sun ? computeGearMountingGeometry(sun, project) : null;
      const mP = planet ? computeGearMountingGeometry(planet, project) : null;
      const mR = ring ? computeGearMountingGeometry(ring, project) : null;
      return {
        label: stage.name,
        payload: stage.detailedPayload || null,
        geometry: {
          isPlanetary: true,
          module: sun?.module || 3.0,
          pressureAngle: sun?.pressureAngle || 20,
          helixAngle: sun?.helixAngle || 0,
          hand1: sun?.hand || 'RH',
          z1: sun?.teeth || 24,
          z2: planet?.teeth || 36,
          z3: -Math.abs(ring?.teeth || 96), // ISO 21771 internal ring gear is negative in cylindrical calculator
          numPlanets: stage.numPlanets || 3,
          b1: sun?.faceWidth || 40,
          b2: planet?.faceWidth || 40,
          b3: ring?.faceWidth || planet?.faceWidth || 40,
          materialQuality1: sun?.materialQuality || 'MQ',
          materialQuality2: planet?.materialQuality || 'MQ',
          materialQuality3: ring?.materialQuality || 'MQ',
          mounting: {
            g1: mS ? { dsh: mS.dsh, di: mS.di, hasSpan: mS.hasSpan, bearingSpan: mS.bearingSpan, spanOffset: mS.spanOffset, mountType: mS.mountType } : null,
            g2: mP ? { dsh: mP.dsh, di: mP.di, hasSpan: mP.hasSpan, bearingSpan: mP.bearingSpan, spanOffset: mP.spanOffset, mountType: mP.mountType } : null,
            g3: mR ? { dsh: mR.dsh, di: mR.di, hasSpan: mR.hasSpan, bearingSpan: mR.bearingSpan, spanOffset: mR.spanOffset, mountType: mR.mountType } : null
          }
        },
        loads: pr ? { speedRPM: pr.nSun, torqueNm: pr.tSun, powerKW: (pr.tSun * Math.abs(pr.nSun) * Math.PI) / 30000 } : {}
      };
    }

    // Single element (Bearing or unmeshed Gear)
    const el = elementsById.get(targetId);
    if (!el) return null;
    const sr = kinematics.shaftsById.get(el.shaftId);

    if (el.type === 'bearing') {
      // Use exact 3D Timoshenko Shaft FEA bearing reactions when solved!
      const feaBrg = this.store.fea?.bearingsById?.get(el.id);
      let Fr = 100;
      let Fa = 0;
      let tiltMrad = 0;

      if (feaBrg) {
        Fr = Math.max(10, feaBrg.Rr);
        Fa = el.arrangement === 'floating' ? 0 : feaBrg.Ra;
        tiltMrad = feaBrg.tiltMrad;
      } else {
        const shaftBearings = project.elements.filter((e) => e.type === 'bearing' && e.shaftId === el.shaftId);
        const nBrgs = Math.max(1, shaftBearings.length);
        for (const mr of kinematics.meshes) {
          const g1 = elementsById.get(mr.driverId);
          const g2 = elementsById.get(mr.drivenId);
          if (g1?.shaftId === el.shaftId || g2?.shaftId === el.shaftId) {
            Fr += Math.hypot(mr.Ft, mr.Fr) / nBrgs;
            Fa += Math.abs(mr.Fa) / (el.arrangement === 'locating' ? 1 : nBrgs);
          }
        }
      }

      return {
        label: el.name,
        payload: el.detailedPayload || null,
        geometry: {
          bearingType: el.bearingType,
          bore: el.bore,
          od: el.od,
          width: el.width
        },
        loads: {
          speedRPM: getBearingRelativeRPM(el, project, kinematics) || (sr?.solved ? Math.abs(sr.speedRPM) : 1000),
          Fr,
          Fa,
          tiltMrad
        }
      };
    }

    if (el.type === 'coupling') {
      const sh = project.shafts.find((s) => s.id === el.shaftId);
      const shaftDia = sh ? getShaftDiameterAt(sh, el.z) : 40;
      return {
        label: el.name,
        payload: el.detailedPayload || null,
        geometry: {
          shaftConnection: el.shaftConnection || 'keyway',
          hasSecondInterface: Boolean(el.hasSecondInterface),
          secondConnection: el.secondConnection || 'spline',
          hasThirdInterface: Boolean(el.hasThirdInterface),
          thirdConnection: el.thirdConnection || 'spline',
          shaftDia,
          width: Number(el.width) || 40,
          engagedWidth1: Number(el.engagedWidth1) || Math.round((Number(el.width) || 40) * 0.45),
          engagedWidth2: Number(el.engagedWidth2) || Math.round((Number(el.width) || 40) * 0.45),
          engagedWidth3: Number(el.engagedWidth3) || Number(el.engagedWidth2) || Math.round((Number(el.width) || 40) * 0.45)
        },
        loads: sr?.solved
          ? { speedRPM: Math.abs(sr.speedRPM), torqueNm: Math.abs(sr.torqueNm), powerKW: Math.abs(sr.powerKW) }
          : { speedRPM: 1500, torqueNm: 250, powerKW: 39.3 }
      };
    }

    return {
      label: el.name,
      payload: el.detailedPayload || null,
      geometry: {
        module: el.module,
        pressureAngle: el.pressureAngle,
        helixAngle: el.helixAngle,
        z1: el.teeth,
        b1: el.faceWidth
      },
      loads: sr?.solved ? { speedRPM: sr.speedRPM, torqueNm: sr.torqueNm, powerKW: sr.powerKW } : {}
    };
  }

  _sendTargetData(targetId, targetKind, calcType, msgType) {
    const data = this._buildTargetPayload(targetId, targetKind);
    if (!data) return;
    const proj = this.store.project;
    const operating = {
      useLoadSpectrum: Boolean(proj.useLoadSpectrum),
      applicationFactor: Math.max(1.0, Number(proj.applicationFactor ?? 1.0) || 1.0),
      loadSpectrum: Array.isArray(proj.loadSpectrum) ? proj.loadSpectrum : []
    };
    this.channel.postMessage({
      type: msgType,
      targetId,
      targetKind,
      calcType,
      unitSystem: proj.meta?.unitSystem || 'metric',
      operating,
      ...data
    });
  }

  _applyCommit(msg) {
    const { targetId, targetKind, geometry, payload, ratings } = msg;
    this._committingTargetId = targetId;
    try {
      this.store.commit((proj) => {
      if (targetKind === 'shaft') {
        const shaft = proj.shafts.find((s) => s.id === targetId);
        if (!shaft) return;
        shaft.detailedPayload = payload;
        shaft.ratings = ratings;
        if (geometry?.segments?.length) {
          shaft.segments = geometry.segments.map((seg, idx) => ({
            id: seg.id || `seg_${idx}_${Date.now().toString(36)}`,
            length: Number(seg.length) || 50,
            od: Number(seg.od) || 40,
            idBore: Number(seg.idBore) || 0,
            leftEdge: seg.leftEdge || 'none',
            leftVal: Number(seg.leftVal) || 0,
            leftAngle: Number(seg.leftAngle ?? 45),
            leftUndercut: seg.leftUndercut || null,
            rightEdge: seg.rightEdge || 'none',
            rightVal: Number(seg.rightVal) || 0,
            rightAngle: Number(seg.rightAngle ?? 45),
            rightUndercut: seg.rightUndercut || null
          }));
        }
        if (geometry?.bores) shaft.bores = geometry.bores;
        if (geometry?.centerDrills) shaft.centerDrills = geometry.centerDrills;
        if (geometry?.material) shaft.material = geometry.material;
      } else if (targetKind === 'mesh') {
        const mesh = proj.meshes.find((m) => m.id === targetId);
        if (!mesh) return;
        mesh.detailedPayload = payload;
        mesh.ratings = ratings;

        const elementsById = new Map(proj.elements.map((e) => [e.id, e]));
        const { g1, g2 } = this._resolveMeshGears(mesh, elementsById, this.store.kinematics);

        if (geometry) {
          if (g1 && Number.isFinite(geometry.z1) && geometry.z1 >= 5) g1.teeth = geometry.z1;
          if (g2 && Number.isFinite(geometry.z2) && geometry.z2 >= 5) g2.teeth = geometry.z2;
          if (Number.isFinite(geometry.module) && geometry.module > 0) {
            if (g1) g1.module = Number(geometry.module.toFixed(3));
            if (g2) g2.module = Number(geometry.module.toFixed(3));
          }
          if (mesh.meshType === 'cylindrical') {
            if (Number.isFinite(geometry.helixAngle)) {
              if (g1) g1.helixAngle = geometry.helixAngle;
              if (g2) g2.helixAngle = geometry.helixAngle;
            }
            if (Number.isFinite(geometry.b1) && g1) g1.faceWidth = geometry.b1;
            if (Number.isFinite(geometry.b2) && g2) g2.faceWidth = geometry.b2;
            if (Number.isFinite(geometry.x1) && g1) g1.profileShift = Number(geometry.x1.toFixed(4));
            if (Number.isFinite(geometry.x2) && g2) g2.profileShift = Number(geometry.x2.toFixed(4));
            if (geometry.materialQuality1 && g1) g1.materialQuality = geometry.materialQuality1;
            if (geometry.materialQuality2 && g2) g2.materialQuality = geometry.materialQuality2;
            if (Number.isFinite(geometry.workingCenterDistance) && geometry.workingCenterDistance > 0) {
              mesh.workingCenterDistance = geometry.workingCenterDistance;
            }

            // Propagate shared module / pressureAngle / helixAngle (with alternating hand)
            // across all gears in a connected multi-gear cylindrical train (e.g. idler / bogie chains).
            if (g1) {
              const train = getConnectedCylindricalTrain(proj, g1.id);
              if (train.gearIds.size > 2) {
                const seedHand = g1.hand === 'LH' ? 'LH' : 'RH';
                const oppHand = seedHand === 'RH' ? 'LH' : 'RH';
                for (const gid of train.gearIds) {
                  if (gid === g1.id || gid === g2?.id) continue;
                  const tg = elementsById.get(gid);
                  if (!tg) continue;
                  if (Number.isFinite(geometry.module) && geometry.module > 0) {
                    tg.module = Number(geometry.module.toFixed(3));
                  }
                  if (Number.isFinite(geometry.pressureAngle) && geometry.pressureAngle > 0) {
                    tg.pressureAngle = geometry.pressureAngle;
                  }
                  if (Number.isFinite(geometry.helixAngle)) {
                    const absBeta = Math.abs(geometry.helixAngle);
                    tg.helixAngle = absBeta;
                    if (absBeta > 0.5 && tg.toothType === 'helical') {
                      const parity = train.parityByGearId.get(gid) ?? 0;
                      tg.hand = parity === 0 ? seedHand : oppHand;
                    }
                  }
                }
              }
            }
          } else if (mesh.meshType === 'bevel') {
            if (Number.isFinite(geometry.spiralAngle)) {
              if (g1) g1.spiralAngle = geometry.spiralAngle;
              if (g2) g2.spiralAngle = geometry.spiralAngle;
            }
            if (Number.isFinite(geometry.faceWidth)) {
              if (g1) g1.faceWidth = geometry.faceWidth;
              if (g2) g2.faceWidth = geometry.faceWidth;
            }
            if (Number.isFinite(geometry.shaftAngle)) mesh.shaftAngle = geometry.shaftAngle;
            if (geometry.blankOpts && typeof geometry.blankOpts === 'object') {
              mesh.blankOpts = { ...geometry.blankOpts };
            }
          }
        }
      } else if (targetKind === 'planetary') {
        const stage = proj.planetaryStages.find((p) => p.id === targetId);
        if (!stage) return;
        stage.detailedPayload = payload;
        stage.ratings = ratings;
        const sun = proj.elements.find((e) => e.id === stage.sunElementId);
        const planet = proj.elements.find((e) => e.id === stage.planetElementId);
        const ring = proj.elements.find((e) => e.id === stage.ringElementId);
        if (geometry) {
          if (sun && Number.isFinite(geometry.z1) && geometry.z1 > 0) sun.teeth = Math.abs(geometry.z1);
          if (planet && Number.isFinite(geometry.z2) && geometry.z2 > 0) planet.teeth = Math.abs(geometry.z2);
          if (ring && Number.isFinite(geometry.z3) && Math.abs(geometry.z3) > 0) ring.teeth = Math.abs(geometry.z3);
          if (Number.isFinite(geometry.numPlanets) && geometry.numPlanets >= 1) stage.numPlanets = Math.round(geometry.numPlanets);
          if (Number.isFinite(geometry.module) && geometry.module > 0) {
            if (sun) sun.module = geometry.module;
            if (planet) planet.module = geometry.module;
            if (ring) ring.module = geometry.module;
          }
          if (Number.isFinite(geometry.b1) && sun) sun.faceWidth = geometry.b1;
          if (Number.isFinite(geometry.b2) && planet) planet.faceWidth = geometry.b2;
          if (Number.isFinite(geometry.b3) && ring) ring.faceWidth = geometry.b3;
        }
      } else {
        const el = proj.elements.find((e) => e.id === targetId);
        if (!el) return;
        el.detailedPayload = payload;
        el.ratings = ratings;
        if (el.type === 'bearing' && geometry) {
          if (geometry.bearingType) el.bearingType = geometry.bearingType;
          if (Number.isFinite(geometry.bore)) el.bore = geometry.bore;
          if (Number.isFinite(geometry.od)) el.od = geometry.od;
          if (Number.isFinite(geometry.width)) el.width = geometry.width;
        } else if (el.type === 'coupling' && geometry) {
          if (geometry.shaftConnection) el.shaftConnection = geometry.shaftConnection;
          if (typeof geometry.hasSecondInterface === 'boolean') el.hasSecondInterface = geometry.hasSecondInterface;
          if (geometry.secondConnection) el.secondConnection = geometry.secondConnection;
          if (typeof geometry.hasThirdInterface === 'boolean') el.hasThirdInterface = geometry.hasThirdInterface;
          if (geometry.thirdConnection) el.thirdConnection = geometry.thirdConnection;
          if (Number.isFinite(geometry.engagedWidth1) && geometry.engagedWidth1 > 0) el.engagedWidth1 = geometry.engagedWidth1;
          if (Number.isFinite(geometry.engagedWidth2) && geometry.engagedWidth2 > 0) el.engagedWidth2 = geometry.engagedWidth2;
          if (Number.isFinite(geometry.engagedWidth3) && geometry.engagedWidth3 > 0) el.engagedWidth3 = geometry.engagedWidth3;
        }
      }
    }, { preserveRatings: true });
    } finally {
      this._committingTargetId = null;
    }

    this.onNotify('Synced detailed design & ISO ratings back into Gearbox Studio.');
  }
}
