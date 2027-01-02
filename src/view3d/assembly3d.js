/**
 * assembly3d.js — Linked 3D Gearbox Assembly Viewer (Three.js + OrbitControls).
 *
 * Renders:
 *  - Stepped / hollow machined steel shafts at true 3D gear center distances & bevel shaft angles
 *  - Toothed 3D cylindrical gears (external & internal ring), conical bevel gears, rolling bearings,
 *    pulleys, sprockets, and motor/output couplings
 *  - Coaxial planetary stages with N_p equally spaced orbiting planets & rotating carrier
 *  - Live kinematic rotation animation (exact shaft RPM ratios & planet relative spin)
 *  - Exaggerated 3D FEA shaft deflection curves
 */

import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { getShaftTotalLength, getPitchDiameter, getShaftSegmentAt } from '../model/schema.js';
import { computeShaft3DPoses, getBevelGearGeometry, getPlanetaryReferenceParams } from '../sketcher/layout.js';
import {
  buildCylindricalGearGeometry,
  buildInternalRingGearGeometry,
  buildBevelGearGeometry
} from './gear-geometry3d.js';

export class GearboxAssembly3D {
  constructor(containerEl, store, { onOpenDetailed } = {}) {
    this.container = containerEl;
    this.store = store;
    this.onOpenDetailed = onOpenDetailed || null;

    this.animateRotation = false;
    this.showDeflection = false;
    this.animSpeedScale = 0.0025;

    // CAD-style solid-capped Section View state
    this.section = {
      enabled: false,
      anchor: 'center', // 'center' | <shaftId>
      plane: 'xy',      // 'xy' | 'xz' | 'yz'
      offset: 0,        // mm along base normal
      angleDeg: 0,      // deg (-90..+90) about in-plane axis
      flip: false
    };
    this.clipPlane = new THREE.Plane(new THREE.Vector3(0, 0, -1), 0);
    this._assemblyCenter = new THREE.Vector3(0, 0, 0);
    this._assemblySize = new THREE.Vector3(400, 400, 400);
    this._lastPoses = new Map();

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0xd0d5dd);

    const w = Math.max(200, containerEl.clientWidth || 640);
    const h = Math.max(200, containerEl.clientHeight || 420);
    this.camera = new THREE.PerspectiveCamera(42, w / h, 1, 8000);
    this.camera.position.set(280, 220, 420);

    this.renderer = new THREE.WebGLRenderer({ antialias: true, stencil: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(w, h);
    this.renderer.shadowMap.enabled = true;
    this.renderer.localClippingEnabled = true;
    this.container.appendChild(this.renderer.domElement);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;

    // Industrial studio lighting
    this.scene.add(new THREE.AmbientLight(0xffffff, 0.72));
    const dir1 = new THREE.DirectionalLight(0xffffff, 0.95);
    dir1.position.set(350, 500, 400);
    this.scene.add(dir1);
    const dir2 = new THREE.DirectionalLight(0xcbd5e1, 0.45);
    dir2.position.set(-300, -250, -350);
    this.scene.add(dir2);

    // Subtle reference floor grid
    this.grid = new THREE.GridHelper(1200, 24, 0x94a3b8, 0xb6bec9);
    this.grid.position.y = -180;
    this.scene.add(this.grid);

    this.rootGroup = new THREE.Group();
    this.scene.add(this.rootGroup);

    this.capGroup = new THREE.Group();
    this.capGroup.visible = false;
    this.scene.add(this.capGroup);

    this.rotatingShaftGroups = []; // { group, axis: 'x'|'y', rpm }
    this.planetaryOrbits = [];     // { carrierGroup, planetGroups, carrierRPM, planetRelRPM }

    // Materials
    this.matShaft = new THREE.MeshStandardMaterial({ color: 0x94a3b8, metalness: 0.72, roughness: 0.28 });
    this.matGear = new THREE.MeshStandardMaterial({ color: 0x64748b, metalness: 0.65, roughness: 0.34 });
    this.matGearAccent = new THREE.MeshStandardMaterial({ color: 0xd97706, metalness: 0.55, roughness: 0.38 });
    this.matRing = new THREE.MeshStandardMaterial({ color: 0x475569, metalness: 0.6, roughness: 0.35 });
    this.matBearingOuter = new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.75, roughness: 0.25 });
    this.matBrass = new THREE.MeshStandardMaterial({ color: 0xd4a017, metalness: 0.7, roughness: 0.3 });
    this.matInput = new THREE.MeshStandardMaterial({ color: 0xea580c, metalness: 0.35, roughness: 0.45 });
    this.matOutput = new THREE.MeshStandardMaterial({ color: 0x15803d, metalness: 0.35, roughness: 0.45 });
    this.matDefl = new THREE.MeshStandardMaterial({ color: 0x0284c7, emissive: 0x0369a1, emissiveIntensity: 0.5, roughness: 0.3 });
    this.matSelected = new THREE.MeshStandardMaterial({ color: 0xff800d, emissive: 0xb45309, emissiveIntensity: 0.42, metalness: 0.35, roughness: 0.32 });
    this._transparentMatCache = new WeakMap();

    // Per-material stencil buckets for CAD-style solid-capped section views (Option A)
    this._sectionBaseMaterials = [
      this.matShaft,
      this.matGear,
      this.matGearAccent,
      this.matRing,
      this.matBearingOuter,
      this.matBrass,
      this.matInput,
      this.matOutput,
      this.matSelected
    ];
    this._stencilBuckets = new Map();
    this._sectionBaseMaterials.forEach((baseMat, idx) => {
      const capColor = baseMat.color.clone().lerp(new THREE.Color(0xffffff), 0.22);
      const backMat = new THREE.MeshBasicMaterial({
        depthWrite: false,
        depthTest: false,
        colorWrite: false,
        stencilWrite: true,
        stencilFunc: THREE.AlwaysStencilFunc,
        side: THREE.BackSide,
        stencilFail: THREE.IncrementWrapStencilOp,
        stencilZFail: THREE.IncrementWrapStencilOp,
        stencilZPass: THREE.IncrementWrapStencilOp,
        clippingPlanes: [this.clipPlane]
      });
      const frontMat = new THREE.MeshBasicMaterial({
        depthWrite: false,
        depthTest: false,
        colorWrite: false,
        stencilWrite: true,
        stencilFunc: THREE.AlwaysStencilFunc,
        side: THREE.FrontSide,
        stencilFail: THREE.DecrementWrapStencilOp,
        stencilZFail: THREE.DecrementWrapStencilOp,
        stencilZPass: THREE.DecrementWrapStencilOp,
        clippingPlanes: [this.clipPlane]
      });
      const capMat = new THREE.MeshStandardMaterial({
        color: capColor,
        metalness: Math.max(0.12, baseMat.metalness * 0.45),
        roughness: Math.min(0.88, baseMat.roughness + 0.28),
        side: THREE.DoubleSide,
        stencilWrite: true,
        stencilRef: 0,
        stencilFunc: THREE.NotEqualStencilFunc,
        stencilFail: THREE.ZeroStencilOp,
        stencilZFail: THREE.ZeroStencilOp,
        stencilZPass: THREE.ZeroStencilOp
      });
      this._stencilBuckets.set(baseMat, { idx, backMat, frontMat, capMat });
    });

    this._raycaster = new THREE.Raycaster();
    this._pointerDown = null;

    this._resizeObs = new ResizeObserver(() => this.resize());
    this._resizeObs.observe(this.container);

    const dom = this.renderer.domElement;
    dom.addEventListener('pointerdown', (e) => {
      if (e.button === 0) this._pointerDown = { x: e.clientX, y: e.clientY };
    });
    dom.addEventListener('pointerup', (e) => {
      if (e.button !== 0 || !this._pointerDown) return;
      const dist = Math.hypot(e.clientX - this._pointerDown.x, e.clientY - this._pointerDown.y);
      this._pointerDown = null;
      if (dist > 5) return; // orbit drag, not click
      const hit = this._pickAtClientPos(e.clientX, e.clientY);
      if (hit) {
        const sel = { kind: hit.kind, id: hit.id };
        if (e.ctrlKey || e.metaKey) this.store.toggleSelection(sel);
        else this.store.setSelection(sel);
      } else if (!(e.ctrlKey || e.metaKey)) {
        this.store.setSelection(null);
      }
    });

    // Double-click on a 3D component opens its detailed calculator; double-click background fits camera
    dom.addEventListener('dblclick', (e) => {
      const hit = this._pickAtClientPos(e.clientX, e.clientY);
      if (hit && this.onOpenDetailed) {
        const proj = this.store.project;
        const item = hit.kind === 'shaft' ? proj.shafts.find((s) => s.id === hit.id)
          : hit.kind === 'planetary' ? proj.planetaryStages.find((p) => p.id === hit.id)
          : proj.elements.find((x) => x.id === hit.id);
        if (item) {
          this.onOpenDetailed({ kind: hit.kind, item });
          return;
        }
      }
      this.fitCamera();
    });

    this._rafId = null;
    this._lastTime = performance.now();
    this.rebuild();
    this.fitCamera();
    this._loop();
  }

  _pickAtClientPos(clientX, clientY) {
    const rect = this.renderer.domElement.getBoundingClientRect();
    if (rect.width < 1 || rect.height < 1) return null;
    const ndc = new THREE.Vector2(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      -((clientY - rect.top) / rect.height) * 2 + 1
    );
    this._raycaster.setFromCamera(ndc, this.camera);
    const hits = this._raycaster.intersectObjects(this.rootGroup.children, true);
    for (const h of hits) {
      if (h.object?.userData?.isStencilHelper || h.object?.userData?.isCapPlane) continue;
      if (this.section.enabled && this.clipPlane.distanceToPoint(h.point) < -0.25) continue;
      let cur = h.object;
      let isVisible = true;
      let found = null;
      while (cur) {
        if (cur.visible === false) { isVisible = false; break; }
        if (!found && cur.userData?.selectKind && cur.userData?.selectId) {
          found = { kind: cur.userData.selectKind, id: cur.userData.selectId };
        }
        cur = cur.parent;
      }
      if (isVisible && found) return found;
    }
    return null;
  }

  _getTransparentMaterial(baseMat) {
    if (!baseMat) return baseMat;
    let cached = this._transparentMatCache.get(baseMat);
    if (!cached) {
      cached = baseMat.clone();
      cached.transparent = true;
      cached.opacity = 0.36;
      cached.depthWrite = false;
      this._transparentMatCache.set(baseMat, cached);
    }
    cached.clippingPlanes = this.section.enabled ? [this.clipPlane] : [];
    return cached;
  }

  _tagSelectable(obj, kind, id) {
    const proj = this.store.project;
    const item = kind === 'shaft'
      ? (proj.shafts || []).find((s) => s.id === id)
      : kind === 'element'
        ? (proj.elements || []).find((e) => e.id === id)
        : null;
    const isSel = this.store.isSelected(kind, id);
    const isHidden = Boolean(item?.hidden3D);
    const isTransparent = Boolean(item?.transparent3D);

    obj.visible = !isHidden;
    obj.userData = { ...(obj.userData || {}), selectKind: kind, selectId: id };
    obj.traverse((child) => {
      if (child.isMesh) {
        child.userData = { ...(child.userData || {}), selectKind: kind, selectId: id };
        if (isSel) child.material = this.matSelected;
        if (isTransparent) child.material = this._getTransparentMaterial(child.material);
      }
    });
    return obj;
  }

  resize() {
    const w = this.container.clientWidth;
    const h = this.container.clientHeight;
    if (w < 10 || h < 10) return;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
  }

  dispose() {
    if (this._rafId) cancelAnimationFrame(this._rafId);
    this._resizeObs.disconnect();
    this.renderer.dispose();
  }

  _clearStencilCaps() {
    // Remove stencil child helpers (do not dispose shared parent geometry)
    const toRemove = [];
    this.rootGroup.traverse((obj) => {
      if (obj.userData?.isStencilHelper) toRemove.push(obj);
    });
    for (const h of toRemove) {
      if (h.parent) h.parent.remove(h);
    }
    while (this.capGroup.children.length > 0) {
      const c = this.capGroup.children[0];
      if (c.geometry) c.geometry.dispose();
      this.capGroup.remove(c);
    }
    this.capGroup.visible = false;
  }

  _clearRoot() {
    this._clearStencilCaps();
    while (this.rootGroup.children.length > 0) {
      const child = this.rootGroup.children[0];
      child.traverse((obj) => {
        if (obj.geometry && !obj.userData?.isStencilHelper) obj.geometry.dispose();
      });
      this.rootGroup.remove(child);
    }
    this.rotatingShaftGroups = [];
    this.planetaryOrbits = [];
  }

  _applyClipPlanesToMaterials() {
    const planes = this.section.enabled ? [this.clipPlane] : [];
    for (const mat of this._sectionBaseMaterials) {
      mat.clippingPlanes = planes;
      mat.needsUpdate = true;
    }
    this.matDefl.clippingPlanes = planes;
    this.rootGroup.traverse((obj) => {
      if (obj.isMesh && obj.material && !obj.userData?.isStencilHelper) {
        if (obj.material.transparent) {
          obj.material.clippingPlanes = planes;
        }
      }
    });
  }

  _updateSectionPlane() {
    const { anchor, plane, offset, angleDeg, flip } = this.section;
    const anchorPt = this._assemblyCenter.clone();
    let isAnchorVertical = false;

    if (anchor && anchor !== 'center' && this._lastPoses?.has(anchor)) {
      const pose = this._lastPoses.get(anchor);
      const shaft = (this.store.project?.shafts || []).find((s) => s.id === anchor);
      const len = shaft ? getShaftTotalLength(shaft) : 0;
      isAnchorVertical = Boolean(pose.vertical);
      if (isAnchorVertical) {
        anchorPt.set(pose.x, pose.y - len / 2, pose.z);
      } else {
        anchorPt.set(pose.x + len / 2, pose.y, pose.z);
      }
    }

    // Default normals face into the kept half-space so the default camera (+X,+Y,+Z) views the open cut face
    const normal = new THREE.Vector3(0, 0, -1);
    const rotAxis = new THREE.Vector3(1, 0, 0);
    if (plane === 'xy') {
      normal.set(0, 0, -1);
      rotAxis.set(isAnchorVertical ? 0 : 1, isAnchorVertical ? 1 : 0, 0);
    } else if (plane === 'xz') {
      normal.set(0, -1, 0);
      rotAxis.set(1, 0, 0);
    } else if (plane === 'yz') {
      normal.set(-1, 0, 0);
      rotAxis.set(0, 1, 0);
    }

    const rad = THREE.MathUtils.degToRad(Number(angleDeg) || 0);
    if (Math.abs(rad) > 1e-6) {
      normal.applyAxisAngle(rotAxis, rad).normalize();
    }

    // Positive offset moves along the intuitive +Z / +Y / +X direction before flip
    const shiftDir = normal.clone().negate();
    const planePt = anchorPt.clone().addScaledVector(shiftDir, Number(offset) || 0);

    if (flip) normal.negate();
    this.clipPlane.setFromNormalAndCoplanarPoint(normal, planePt);

    // Align the cap plane group to the exact world-space clipping plane
    this.capGroup.position.copy(planePt);
    this.capGroup.lookAt(planePt.clone().add(normal));
  }

  _buildStencilCaps() {
    this._clearStencilCaps();
    if (!this.section.enabled) return;

    const usedBuckets = new Set();
    const targets = [];

    this.rootGroup.traverse((obj) => {
      if (!obj.isMesh || obj.userData?.isStencilHelper) return;
      // Check visibility up ancestor chain
      let cur = obj;
      while (cur) {
        if (cur.visible === false) return;
        cur = cur.parent;
      }
      if (!obj.material || obj.material.transparent) return;
      const bucket = this._stencilBuckets.get(obj.material);
      if (!bucket) return;
      targets.push({ mesh: obj, bucket });
      usedBuckets.add(bucket);
    });

    for (const { mesh, bucket } of targets) {
      const order = 10 + bucket.idx * 2;
      const backMesh = new THREE.Mesh(mesh.geometry, bucket.backMat);
      backMesh.renderOrder = order;
      backMesh.userData = { isStencilHelper: true };
      const frontMesh = new THREE.Mesh(mesh.geometry, bucket.frontMat);
      frontMesh.renderOrder = order;
      frontMesh.userData = { isStencilHelper: true };
      mesh.add(backMesh);
      mesh.add(frontMesh);
    }

    const capSpan = Math.max(1200, this._assemblySize.length() * 2.4);
    for (const bucket of usedBuckets) {
      const capMesh = new THREE.Mesh(new THREE.PlaneGeometry(capSpan, capSpan), bucket.capMat);
      capMesh.renderOrder = 10 + bucket.idx * 2 + 1;
      capMesh.userData = { isCapPlane: true };
      this.capGroup.add(capMesh);
    }
    this.capGroup.visible = usedBuckets.size > 0;
  }

  setSectionOptions(partial = {}) {
    const prevEnabled = this.section.enabled;
    Object.assign(this.section, partial);
    // Validate anchor shaft still exists
    if (this.section.anchor !== 'center') {
      const exists = (this.store.project?.shafts || []).some((s) => s.id === this.section.anchor);
      if (!exists) this.section.anchor = 'center';
    }
    this._updateSectionPlane();
    this._applyClipPlanesToMaterials();
    if (this.section.enabled !== prevEnabled) {
      if (this.section.enabled) this._buildStencilCaps();
      else this._clearStencilCaps();
    }
  }

  getSectionOffsetRange() {
    const maxDim = Math.max(160, Math.ceil(Math.max(this._assemblySize.x, this._assemblySize.y, this._assemblySize.z) * 0.65));
    return { min: -maxDim, max: maxDim };
  }

  /**
   * Build a watertight 3D toothed cylindrical gear (spur, helical, or double-helical) along local X-axis.
   */
  _createCylindricalGearMesh(el, isAccent = false, boreDia = 0) {
    const geom = buildCylindricalGearGeometry(el, boreDia);
    return new THREE.Mesh(geom, isAccent ? this.matGearAccent : this.matGear);
  }

  /**
   * Build a watertight 3D toothed internal ring gear (spur or helical) along local X-axis.
   */
  _createInternalRingMesh(ringEl) {
    const geom = buildInternalRingGearGeometry(ringEl);
    return new THREE.Mesh(geom, this.matRing);
  }

  /**
   * Build a watertight 3D toothed bevel gear (straight or spiral) with blank backing, bore, counterbore & bolt holes.
   */
  _createBevelGearMesh(el, bevelGeom = null, boreDia = 0, blankOpts = null) {
    const geom = buildBevelGearGeometry(el, bevelGeom, boreDia, blankOpts);
    return new THREE.Mesh(geom, this.matGearAccent);
  }

  /**
   * Build a 3D rolling bearing (outer race + inner race + brass rolling cage) along local X-axis.
   */
  _createBearingGroup(brg) {
    const g = new THREE.Group();
    const rBore = Math.max(6, (Number(brg.bore) || 40) / 2);
    const rOD = Math.max(rBore + 10, (Number(brg.od) || 90) / 2);
    const w = Math.max(10, Number(brg.width) || 24);
    const rMid = (rBore + rOD) / 2;

    const ringGeom = (rIn, rOut, width) => {
      const sh = new THREE.Shape();
      sh.absarc(0, 0, rOut, 0, Math.PI * 2, false);
      const h = new THREE.Path();
      h.absarc(0, 0, rIn, 0, Math.PI * 2, true);
      sh.holes.push(h);
      const ex = new THREE.ExtrudeGeometry(sh, { depth: width, bevelEnabled: false, curveSegments: 32 });
      ex.translate(0, 0, -width / 2);
      ex.rotateY(Math.PI / 2);
      return ex;
    };

    const thick = (rOD - rBore) * 0.28;
    g.add(new THREE.Mesh(ringGeom(rOD - thick, rOD, w), this.matBearingOuter));
    g.add(new THREE.Mesh(ringGeom(rBore, rBore + thick, w), this.matBearingOuter));
    g.add(new THREE.Mesh(ringGeom(rMid - thick * 0.6, rMid + thick * 0.6, w * 0.72), this.matBrass));
    return g;
  }

  _computeShaft3DPoses(project) {
    return computeShaft3DPoses(project);
  }

  rebuild() {
    this._clearRoot();
    const { project, kinematics, fea } = this.store;
    const poses = this._computeShaft3DPoses(project);
    this._lastPoses = poses;
    const elementsById = new Map((project.elements || []).map((e) => [e.id, e]));

    // Track planet-pin shafts handled specially by planetary builder (instanced N_p times around orbit).
    // Ring shafts are built normally below so external gears (e.g. e-CVT G6), bearings, and outputs render in 3D!
    const planetarySpecialShafts = new Set();
    for (const st of project.planetaryStages || []) {
      if (st.planetPinShaftId) planetarySpecialShafts.add(st.planetPinShaftId);
    }

    // Compute exact tooth-in-space initial rotation.x phases for all meshed gears (cylindrical & bevel)
    const gearPhaseById = new Map();
    const shaftPhaseById = new Map();
    {
      const adj = new Map();
      const addM = (a, b, mesh) => {
        if (!adj.has(a)) adj.set(a, []);
        adj.get(a).push({ peerShaftId: b, mesh });
      };
      for (const m of project.meshes || []) {
        const g1 = elementsById.get(m.gear1Id);
        const g2 = elementsById.get(m.gear2Id);
        if (!g1 || !g2 || !g1.shaftId || !g2.shaftId || g1.shaftId === g2.shaftId) continue;
        addM(g1.shaftId, g2.shaftId, m);
        addM(g2.shaftId, g1.shaftId, m);
      }

      for (const s of project.shafts || []) {
        if (shaftPhaseById.has(s.id) || planetarySpecialShafts.has(s.id)) continue;
        shaftPhaseById.set(s.id, 0);
        const q = [s.id];
        while (q.length > 0) {
          const curId = q.shift();
          const pCur = poses.get(curId);
          if (!pCur) continue;
          for (const { peerShaftId, mesh } of adj.get(curId) || []) {
            const g1 = elementsById.get(mesh.gear1Id);
            const g2 = elementsById.get(mesh.gear2Id);
            const myG = g1?.shaftId === curId ? g1 : g2;
            const peerG = g1?.shaftId === curId ? g2 : g1;
            const pPeer = poses.get(peerShaftId);
            if (!myG || !peerG || !pPeer) continue;

            const z1 = Math.max(8, Math.round(Number(myG.teeth) || 24));
            const z2 = Math.max(8, Math.round(Number(peerG.teeth) || 24));
            const myPhase = gearPhaseById.has(myG.id) ? gearPhaseById.get(myG.id) : (shaftPhaseById.get(curId) || 0);
            if (!gearPhaseById.has(myG.id)) gearPhaseById.set(myG.id, myPhase);

            let peerPhase = 0;
            if (mesh.meshType === 'cylindrical') {
              // Contact azimuth from cur shaft to peer shaft in 3D YZ plane
              const phi = Math.atan2(pPeer.z - pCur.z, pPeer.y - pCur.y);
              peerPhase = (phi + Math.PI) - (Math.PI - z1 * (phi - myPhase)) / z2;
            } else if (mesh.meshType === 'bevel') {
              // Half-tooth offset at common bevel pitch-cone contact line, accounting for 3D clocking rx of vertical bevel shaft
              const vertPose = pCur.vertical ? pCur : (pPeer.vertical ? pPeer : null);
              const rx = vertPose ? ((90 - (Number.isFinite(vertPose.angleDeg) ? vertPose.angleDeg : 90)) * Math.PI) / 180 : 0;
              if (pCur.vertical && !pPeer.vertical) {
                peerPhase = rx + (Math.PI - z1 * myPhase) / z2;
              } else if (!pCur.vertical && pPeer.vertical) {
                peerPhase = (Math.PI - z1 * (myPhase - rx)) / z2;
              } else {
                peerPhase = (Math.PI - z1 * myPhase) / z2;
              }
            }

            if (!gearPhaseById.has(peerG.id)) {
              gearPhaseById.set(peerG.id, peerPhase);
            }
            if (!shaftPhaseById.has(peerShaftId)) {
              shaftPhaseById.set(peerShaftId, peerPhase);
              q.push(peerShaftId);
            }
          }
        }
      }
    }

    // 1. Build each fixed-axis / bevel / sun / carrier shaft
    for (const shaft of project.shafts || []) {
      if (planetarySpecialShafts.has(shaft.id)) continue;
      const pose = poses.get(shaft.id);
      if (!pose) continue;

      const sr = kinematics.shaftsById.get(shaft.id);
      const shaftContainer = new THREE.Group();
      shaftContainer.position.set(pose.x, pose.y, pose.z);
      if (pose.vertical) {
        const rx = ((90 - (Number.isFinite(pose.angleDeg) ? pose.angleDeg : 90)) * Math.PI) / 180;
        shaftContainer.rotation.set(rx, 0, -Math.PI / 2);
      }

      const rotGroup = new THREE.Group();
      shaftContainer.add(rotGroup);

      // Stepped solid or hollow shaft cylinders along local +X
      let zAcc = 0;
      for (const seg of shaft.segments || []) {
        const len = Math.max(2, Number(seg.length) || 40);
        const r = Math.max(3, (Number(seg.od) || 40) / 2);
        const rBore = Math.max(0, Math.min(r - 1.5, (Number(seg.idBore) || 0) / 2));
        let segMesh;
        if (rBore >= 1.5) {
          const sh = new THREE.Shape();
          sh.absarc(0, 0, r, 0, Math.PI * 2, false);
          const hole = new THREE.Path();
          hole.absarc(0, 0, rBore, 0, Math.PI * 2, true);
          sh.holes.push(hole);
          const geom = new THREE.ExtrudeGeometry(sh, { depth: len, bevelEnabled: false, curveSegments: 32 });
          geom.rotateY(Math.PI / 2); // extrude along +X from 0 to len
          segMesh = new THREE.Mesh(geom, this.matShaft);
          segMesh.position.x = zAcc;
        } else {
          segMesh = new THREE.Mesh(new THREE.CylinderGeometry(r, r, len, 28), this.matShaft);
          segMesh.rotation.z = Math.PI / 2;
          segMesh.position.x = zAcc + len / 2;
        }
        this._tagSelectable(segMesh, 'shaft', shaft.id);
        rotGroup.add(segMesh);
        zAcc += len;
      }

      // Mounted elements on this shaft
      const mounted = (project.elements || []).filter((e) => e.shaftId === shaft.id);
      for (const el of mounted) {
        const zPos = Number(el.z) || 0;
        if (el.type === 'cylindrical_gear') {
          // Internal ring gears are rendered by the planetary stage builder below
          if (el.gearRole === 'ring' || el.gearRole === 'internal') continue;
          const segAtZ = getShaftSegmentAt(shaft, zPos);
          const boreDia = el.hubConnection === 'integral'
            ? (Number(segAtZ?.seg?.idBore) || 0)
            : (Number(el.bore) > 0 ? Number(el.bore) : (Number(segAtZ?.od) || 0));
          const gMesh = this._createCylindricalGearMesh(el, el.gearRole === 'sun', boreDia);
          gMesh.position.x = zPos;
          if (gearPhaseById.has(el.id)) gMesh.rotation.x = gearPhaseById.get(el.id);
          this._tagSelectable(gMesh, 'element', el.id);
          rotGroup.add(gMesh);
        } else if (el.type === 'bevel_gear') {
          const segAtZ = getShaftSegmentAt(shaft, zPos);
          const boreDia = el.hubConnection === 'integral'
            ? (Number(segAtZ?.seg?.idBore) || 0)
            : (Number(el.bore) > 0 ? Number(el.bore) : (Number(segAtZ?.od) || 0));
          const ownerMesh = (project.meshes || []).find((m) => m.meshType === 'bevel' && (m.gear1Id === el.id || m.gear2Id === el.id));
          const bMesh = this._createBevelGearMesh(el, getBevelGearGeometry(el, project), boreDia, ownerMesh?.blankOpts || null);
          bMesh.position.x = zPos;
          if (gearPhaseById.has(el.id)) bMesh.rotation.x = gearPhaseById.get(el.id);
          this._tagSelectable(bMesh, 'element', el.id);
          rotGroup.add(bMesh);
        } else if (el.type === 'bearing') {
          // Bearings stay stationary on shaftContainer (don't spin with shaft!)
          const brgG = this._createBearingGroup(el);
          brgG.position.x = zPos;
          this._tagSelectable(brgG, 'element', el.id);
          shaftContainer.add(brgG);
        } else if (el.type === 'power_input' || el.type === 'power_output') {
          const isDriveWheel = el.driveType === 'belt_pulley' || el.driveType === 'chain_sprocket';
          const r = isDriveWheel ? Math.max(20, (Number(el.pitchDiameter) || 160) / 2) : 26;
          const w = Math.max(6, Number(el.width) || (isDriveWheel ? 20 : 14));
          const mat = el.type === 'power_input' ? this.matInput : this.matOutput;
          const segAtZ = getShaftSegmentAt(shaft, zPos);
          const rSegOD = Math.max(0, (Number(segAtZ?.od) || 0) / 2);
          const rSegBore = Math.max(0, (Number(segAtZ?.idBore) || 0) / 2);
          let disc;
          if (!isDriveWheel && rSegBore >= 20 && rSegOD > r) {
            // Outer hub flange ring for large hollow drum shafts (e.g. wheel-drive output hub)
            const sh = new THREE.Shape();
            sh.absarc(0, 0, rSegOD + 14, 0, Math.PI * 2, false);
            const hole = new THREE.Path();
            hole.absarc(0, 0, rSegBore, 0, Math.PI * 2, true);
            sh.holes.push(hole);
            const geom = new THREE.ExtrudeGeometry(sh, { depth: w, bevelEnabled: false, curveSegments: 36 });
            geom.translate(0, 0, -w / 2);
            geom.rotateY(Math.PI / 2);
            disc = new THREE.Mesh(geom, mat);
          } else {
            disc = new THREE.Mesh(new THREE.CylinderGeometry(r, r, w, 28), mat);
            disc.rotation.z = Math.PI / 2;
          }
          disc.position.x = zPos;
          this._tagSelectable(disc, 'element', el.id);
          rotGroup.add(disc);
        } else if (el.type === 'coupling') {
          const cw = Math.max(6, Number(el.width) || 24);
          const segAtZ = getShaftSegmentAt(shaft, zPos);
          const rSegOD = Math.max(6, (Number(segAtZ?.od) || 40) / 2);
          const rSegBore = Math.max(0, (Number(segAtZ?.seg?.idBore) || 0) / 2);
          const rOut = Math.max(rSegOD + 6, 18);
          const rIn = rSegBore >= 1.5 ? rSegBore : (rSegOD >= 3 ? rSegOD : 0);
          let c;
          if (rIn >= 1.5 && rIn < rOut - 1.5) {
            const sh = new THREE.Shape();
            sh.absarc(0, 0, rOut, 0, Math.PI * 2, false);
            const hole = new THREE.Path();
            hole.absarc(0, 0, rIn, 0, Math.PI * 2, true);
            sh.holes.push(hole);
            const geom = new THREE.ExtrudeGeometry(sh, { depth: cw, bevelEnabled: false, curveSegments: 32 });
            geom.translate(0, 0, -cw / 2);
            geom.rotateY(Math.PI / 2);
            c = new THREE.Mesh(geom, this.matBearingOuter);
          } else {
            c = new THREE.Mesh(new THREE.CylinderGeometry(rOut, rOut, cw, 24), this.matBearingOuter);
            c.rotation.z = Math.PI / 2;
          }
          c.position.x = zPos;
          this._tagSelectable(c, 'element', el.id);
          rotGroup.add(c);
        }
      }

      // Optional 3D Exaggerated FEA Deflection Curve (scaled 500x)
      if (this.showDeflection) {
        const sFea = fea?.shaftsById?.get(shaft.id);
        if (sFea?.stations?.length >= 2) {
          const SCALE = 500;
          const pts = sFea.stations.map((st) => new THREE.Vector3(st.z, st.uy * SCALE, st.ux * SCALE));
          const curve = new THREE.CatmullRomCurve3(pts);
          const tube = new THREE.Mesh(new THREE.TubeGeometry(curve, 32, 3.2, 10, false), this.matDefl);
          shaftContainer.add(tube);
        }
      }

      this.rootGroup.add(shaftContainer);
      this.rotatingShaftGroups.push({
        group: rotGroup,
        rpm: sr?.solved ? sr.speedRPM : 0
      });
    }

    // 2. Build Coaxial 3D Planetary Stages (N_p orbiting planets + translucent internal ring + carrier web!)
    const shaftsById = new Map((project.shafts || []).map((s) => [s.id, s]));
    for (const st of project.planetaryStages || []) {
      const pSun = poses.get(st.sunShaftId);
      const sunEl = elementsById.get(st.sunElementId);
      const planetEl = elementsById.get(st.planetElementId);
      const ringEl = elementsById.get(st.ringElementId);
      const pr = kinematics.planetary.find((p) => p.stageId === st.id);
      if (!pSun || !sunEl || !planetEl || !ringEl) continue;

      const stageX = pSun.x + (Number(sunEl.z) || 0);
      const { carrierAxialOffset, carrierAttachZ } = getPlanetaryReferenceParams(st, elementsById, shaftsById);
      const stageGroup = new THREE.Group();
      stageGroup.position.set(stageX, pSun.y, pSun.z);

      // Exact tooth-in-space planetary phasing across Sun, all N_p Planets, and Internal Ring
      const zS = Math.max(8, Math.round(Number(sunEl.teeth) || 24));
      const zP = Math.max(8, Math.round(Number(planetEl.teeth) || 24));
      const zR = Math.max(16, Math.round(Number(ringEl.teeth) || 72));
      const phaseSun = gearPhaseById.get(sunEl.id) || 0;

      // Stationary / rotating internal ring gear (phased so inward teeth align with planet spaces)
      const ringMesh = this._createInternalRingMesh(ringEl);
      ringMesh.rotation.x = (Math.PI * (zP % 2) - zS * phaseSun) / zR;
      this._tagSelectable(ringMesh, 'element', ringEl.id);
      stageGroup.add(ringMesh);

      // Orbiting carrier group with N_p equally spaced planets + rotating carrier web flange
      const carrierGroup = new THREE.Group();
      const Np = Math.max(1, Number(st.numPlanets) || 3);
      const orbitR = (getPitchDiameter(sunEl) + getPitchDiameter(planetEl)) / 2;
      const fwPlan = Math.max(12, Number(planetEl.faceWidth) || 40);
      const planetGroups = [];

      const carShaft = shaftsById.get(st.carrierShaftId);
      const pinShaft = shaftsById.get(st.planetPinShaftId);
      const pinOD = pinShaft ? getShaftSegmentAt(pinShaft, Number(planetEl.z) || 0).od : 22;
      const pinR = Math.max(4, pinOD / 2);
      const carSeg = carShaft ? getShaftSegmentAt(carShaft, carrierAttachZ) : null;

      // Carrier web plate linking planet pins to the carrier shaft at carrierAxialOffset
      const webThick = (st.carrierPlateThickness !== null && st.carrierPlateThickness !== undefined && Number(st.carrierPlateThickness) > 0)
        ? Number(st.carrierPlateThickness)
        : 7;
      const defaultWebOD = Math.max(2 * (orbitR + pinR + 4), carSeg ? carSeg.od : 0);
      const webR = (st.carrierPlateOD !== null && st.carrierPlateOD !== undefined && Number(st.carrierPlateOD) > 0)
        ? Number(st.carrierPlateOD) / 2
        : defaultWebOD / 2;
      const rawWebBore = (st.carrierPlateID !== null && st.carrierPlateID !== undefined && Number.isFinite(Number(st.carrierPlateID)))
        ? Math.max(0, Number(st.carrierPlateID) / 2)
        : (carSeg ? Math.max(0, (Number(carSeg.seg?.idBore) || 0) / 2) : 0);
      const webBoreR = Math.min(webR - 2, rawWebBore);

      let webMesh;
      if (webBoreR >= 1.5) {
        const sh = new THREE.Shape();
        sh.absarc(0, 0, webR, 0, Math.PI * 2, false);
        const hole = new THREE.Path();
        hole.absarc(0, 0, webBoreR, 0, Math.PI * 2, true);
        sh.holes.push(hole);
        const geom = new THREE.ExtrudeGeometry(sh, { depth: webThick, bevelEnabled: false, curveSegments: 36 });
        geom.translate(0, 0, -webThick / 2);
        geom.rotateY(Math.PI / 2);
        webMesh = new THREE.Mesh(geom, this.matShaft);
      } else {
        webMesh = new THREE.Mesh(new THREE.CylinderGeometry(webR, webR, webThick, 32), this.matShaft);
        webMesh.rotation.z = Math.PI / 2;
      }
      webMesh.position.x = carrierAxialOffset;
      if (st.carrierShaftId) this._tagSelectable(webMesh, 'shaft', st.carrierShaftId);
      carrierGroup.add(webMesh);

      // Share one planet BufferGeometry across all N_p planets in this stage;
      // also instance any bearings mounted on the planet pin shaft inside each planet!
      const pinBearings = st.planetPinShaftId
        ? (project.elements || []).filter((e) => e.type === 'bearing' && e.shaftId === st.planetPinShaftId)
        : [];
      const maxPinBrgOD = pinBearings.reduce((mx, b) => Math.max(mx, Number(b.od) || 0), 0);
      const planetBoreDia = Number(planetEl.bore) > 0
        ? Number(planetEl.bore)
        : Math.max(pinOD, maxPinBrgOD);
      const sharedPlanetGeom = buildCylindricalGearGeometry(planetEl, planetBoreDia);
      for (let k = 0; k < Np; k += 1) {
        const ang = (k * Math.PI * 2) / Np;
        const pPivot = new THREE.Group();
        pPivot.position.set(0, orbitR * Math.cos(ang), orbitR * Math.sin(ang));

        const pMesh = new THREE.Mesh(sharedPlanetGeom, this.matGear);
        // Phase planet k at orbit angle `ang` to mesh tooth-in-space with both Sun and Ring
        pMesh.rotation.x = (ang + Math.PI) - (Math.PI - zS * (ang - phaseSun)) / zP;
        this._tagSelectable(pMesh, 'element', planetEl.id);
        pPivot.add(pMesh);

        // Instance planet-pin bearings inside each planet
        for (const pBrg of pinBearings) {
          const brgG = this._createBearingGroup(pBrg);
          brgG.position.x = (Number(pBrg.z) || 0) - (Number(planetEl.z) || 0);
          this._tagSelectable(brgG, 'element', pBrg.id);
          pPivot.add(brgG);
        }

        // Planet pin spans planet face width and extends into the carrier web flange
        const pinStart = Math.min(-fwPlan / 2 - 8, carrierAxialOffset - webThick / 2);
        const pinEnd = Math.max(fwPlan / 2 + 8, carrierAxialOffset + webThick / 2);
        const pinLen = pinEnd - pinStart;
        const pin = new THREE.Mesh(
          new THREE.CylinderGeometry(pinR, pinR, pinLen, 20),
          this.matShaft
        );
        pin.rotation.z = Math.PI / 2;
        pin.position.x = (pinStart + pinEnd) / 2;
        if (st.planetPinShaftId) this._tagSelectable(pin, 'shaft', st.planetPinShaftId);
        pPivot.add(pin);

        carrierGroup.add(pPivot);
        planetGroups.push(pMesh);
      }

      stageGroup.add(carrierGroup);
      this.rootGroup.add(stageGroup);
      this.planetaryOrbits.push({
        carrierGroup,
        planetGroups,
        ringMesh,
        carrierRPM: pr ? pr.nCarrier : 0,
        planetRelRPM: pr ? pr.nPlanetRelCarrier : 0,
        ringRPM: pr ? pr.nRing : 0
      });
    }

    // Update cached assembly bounds & re-apply active CAD section view
    const box = new THREE.Box3().setFromObject(this.rootGroup);
    if (!box.isEmpty()) {
      box.getCenter(this._assemblyCenter);
      box.getSize(this._assemblySize);
      this._updateFloorGrid(box, this._assemblyCenter, this._assemblySize);
    }
    if (this.section.anchor !== 'center' && !poses.has(this.section.anchor)) {
      this.section.anchor = 'center';
    }
    this._updateSectionPlane();
    this._applyClipPlanesToMaterials();
    if (this.section.enabled) {
      this._buildStencilCaps();
    }
  }

  _updateFloorGrid(box, center, size) {
    if (!this.grid || !box || box.isEmpty()) return;
    const span = Math.max(size.x, size.z);
    const scale = Math.max(1, (span * 1.45) / 1200);
    this.grid.scale.set(scale, 1, scale);
    this.grid.position.set(center.x, box.min.y - 30, center.z);
  }

  fitCamera() {
    const box = new THREE.Box3().setFromObject(this.rootGroup);
    if (box.isEmpty()) return;
    const center = box.getCenter(new THREE.Vector3());
    const size = box.getSize(new THREE.Vector3());
    const maxDim = Math.max(120, size.x, size.y, size.z);

    this.controls.target.copy(center);
    this.camera.position.set(center.x + maxDim * 0.85, center.y + maxDim * 0.65, center.z + maxDim * 1.15);
    this._updateFloorGrid(box, center, size);
    this.controls.update();
  }

  _loop() {
    this._rafId = requestAnimationFrame(() => this._loop());
    const now = performance.now();
    const dt = Math.min(0.05, (now - this._lastTime) / 1000);
    this._lastTime = now;

    if (this.animateRotation) {
      for (const item of this.rotatingShaftGroups) {
        item.group.rotation.x += item.rpm * dt * this.animSpeedScale;
      }
      for (const po of this.planetaryOrbits) {
        po.carrierGroup.rotation.x += po.carrierRPM * dt * this.animSpeedScale;
        po.ringMesh.rotation.x += po.ringRPM * dt * this.animSpeedScale;
        for (const pm of po.planetGroups) {
          pm.rotation.x += po.planetRelRPM * dt * this.animSpeedScale;
        }
      }
    }

    this.controls.update();
    this.renderer.render(this.scene, this.camera);
  }
}
