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
import { getShaftTotalLength, getPitchDiameter } from '../model/schema.js';

export class GearboxAssembly3D {
  constructor(containerEl, store, { onOpenDetailed } = {}) {
    this.container = containerEl;
    this.store = store;
    this.onOpenDetailed = onOpenDetailed || null;

    this.animateRotation = false;
    this.showDeflection = false;
    this.animSpeedScale = 0.0025;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0xd0d5dd);

    const w = Math.max(200, containerEl.clientWidth || 640);
    const h = Math.max(200, containerEl.clientHeight || 420);
    this.camera = new THREE.PerspectiveCamera(42, w / h, 1, 8000);
    this.camera.position.set(280, 220, 420);

    this.renderer = new THREE.WebGLRenderer({ antialias: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(w, h);
    this.renderer.shadowMap.enabled = true;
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

    this.rotatingShaftGroups = []; // { group, axis: 'x'|'y', rpm }
    this.planetaryOrbits = [];     // { carrierGroup, planetGroups, carrierRPM, planetRelRPM }

    // Materials
    this.matShaft = new THREE.MeshStandardMaterial({ color: 0x94a3b8, metalness: 0.72, roughness: 0.28 });
    this.matGear = new THREE.MeshStandardMaterial({ color: 0x64748b, metalness: 0.65, roughness: 0.34 });
    this.matGearAccent = new THREE.MeshStandardMaterial({ color: 0xd97706, metalness: 0.55, roughness: 0.38 });
    this.matRing = new THREE.MeshStandardMaterial({ color: 0x475569, metalness: 0.6, roughness: 0.35, transparent: true, opacity: 0.55 });
    this.matBearingOuter = new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.75, roughness: 0.25 });
    this.matBrass = new THREE.MeshStandardMaterial({ color: 0xd4a017, metalness: 0.7, roughness: 0.3 });
    this.matInput = new THREE.MeshStandardMaterial({ color: 0xea580c, metalness: 0.35, roughness: 0.45 });
    this.matOutput = new THREE.MeshStandardMaterial({ color: 0x15803d, metalness: 0.35, roughness: 0.45 });
    this.matDefl = new THREE.MeshStandardMaterial({ color: 0x0284c7, emissive: 0x0369a1, emissiveIntensity: 0.5, roughness: 0.3 });
    this.matSelected = new THREE.MeshStandardMaterial({ color: 0xff800d, emissive: 0xb45309, emissiveIntensity: 0.42, metalness: 0.35, roughness: 0.32 });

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
      let cur = h.object;
      while (cur) {
        if (cur.userData?.selectKind && cur.userData?.selectId) {
          return { kind: cur.userData.selectKind, id: cur.userData.selectId };
        }
        cur = cur.parent;
      }
    }
    return null;
  }

  _tagSelectable(obj, kind, id) {
    const isSel = this.store.isSelected(kind, id);
    obj.userData = { ...(obj.userData || {}), selectKind: kind, selectId: id };
    obj.traverse((child) => {
      if (child.isMesh) {
        child.userData = { ...(child.userData || {}), selectKind: kind, selectId: id };
        if (isSel) child.material = this.matSelected;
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

  _clearRoot() {
    while (this.rootGroup.children.length > 0) {
      const child = this.rootGroup.children[0];
      child.traverse((obj) => {
        if (obj.geometry) obj.geometry.dispose();
      });
      this.rootGroup.remove(child);
    }
    this.rotatingShaftGroups = [];
    this.planetaryOrbits = [];
  }

  /**
   * Build a 3D extruded gear wheel with realistic tooth silhouette along local X-axis.
   */
  _createCylindricalGearMesh(el, isAccent = false) {
    const z = Math.max(8, Math.min(96, Math.round(Number(el.teeth) || 24)));
    const dp = getPitchDiameter(el);
    const rPitch = dp / 2;
    const m = Math.max(1, Number(el.module) || 3);
    const rTip = rPitch + m * 0.9;
    const rRoot = Math.max(4, rPitch - m * 1.15);
    const fw = Math.max(8, Number(el.faceWidth) || 36);

    const shape = new THREE.Shape();
    const step = (Math.PI * 2) / z;
    for (let i = 0; i < z; i += 1) {
      const a0 = i * step;
      const a1 = a0 + step * 0.22;
      const a2 = a0 + step * 0.32;
      const a3 = a0 + step * 0.62;
      const a4 = a0 + step * 0.72;
      const pts = [
        [rRoot * Math.cos(a0), rRoot * Math.sin(a0)],
        [rRoot * Math.cos(a1), rRoot * Math.sin(a1)],
        [rTip * Math.cos(a2), rTip * Math.sin(a2)],
        [rTip * Math.cos(a3), rTip * Math.sin(a3)],
        [rRoot * Math.cos(a4), rRoot * Math.sin(a4)]
      ];
      if (i === 0) shape.moveTo(pts[0][0], pts[0][1]);
      for (const p of pts) shape.lineTo(p[0], p[1]);
    }
    shape.closePath();

    const geom = new THREE.ExtrudeGeometry(shape, { depth: fw, bevelEnabled: true, bevelThickness: 0.8, bevelSize: 0.6, bevelSegments: 1 });
    geom.translate(0, 0, -fw / 2);
    geom.rotateY(Math.PI / 2); // align gear axis with local X
    return new THREE.Mesh(geom, isAccent ? this.matGearAccent : this.matGear);
  }

  /**
   * Build a hollow internal ring gear along local X-axis for planetary stages.
   */
  _createInternalRingMesh(ringEl) {
    const dp = getPitchDiameter(ringEl);
    const rInner = Math.max(20, dp / 2 - (Number(ringEl.module) || 3));
    const rOuter = rInner + Math.max(14, dp * 0.12);
    const fw = Math.max(12, Number(ringEl.faceWidth) || 44);

    const shape = new THREE.Shape();
    shape.absarc(0, 0, rOuter, 0, Math.PI * 2, false);
    const hole = new THREE.Path();
    hole.absarc(0, 0, rInner, 0, Math.PI * 2, true);
    shape.holes.push(hole);

    const geom = new THREE.ExtrudeGeometry(shape, { depth: fw, bevelEnabled: false, curveSegments: 48 });
    geom.translate(0, 0, -fw / 2);
    geom.rotateY(Math.PI / 2);
    return new THREE.Mesh(geom, this.matRing);
  }

  /**
   * Build a conical bevel gear frustum along local X-axis.
   */
  _createBevelGearMesh(el) {
    const dp = getPitchDiameter(el);
    const rOuter = Math.max(14, dp / 2);
    const rInner = rOuter * 0.62;
    const fw = Math.max(12, (Number(el.faceWidth) || 36) * 0.72);
    const geom = new THREE.CylinderGeometry(rInner, rOuter, fw, Math.max(16, Math.min(48, el.teeth || 24)));
    // CylinderGeometry axis is Y; rotate so cone faces +X or -X
    geom.rotateZ(el.coneSide < 0 ? Math.PI / 2 : -Math.PI / 2);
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

  /**
   * Compute true 3D positions for shafts (respecting exact gear center distances where meshed!).
   */
  _getMeshWorkingCenterDistance(mesh, g1, g2) {
    const awExplicit = Number(mesh?.workingCenterDistance) || Number(mesh?.detailedPayload?.fields?.aw1);
    if (Number.isFinite(awExplicit) && awExplicit > 0) return awExplicit;
    return (getPitchDiameter(g1) + getPitchDiameter(g2)) / 2;
  }

  _computeShaft3DPoses(project) {
    const poses = new Map();
    const elementsById = new Map((project.elements || []).map((e) => [e.id, e]));
    const shaftsById = new Map((project.shafts || []).map((s) => [s.id, s]));

    // Start from 2D schematic coordinates (X = axial, Y = -schematicY so Y is up in 3D)
    for (const s of project.shafts || []) {
      poses.set(s.id, {
        x: s.x,
        y: -s.y,
        z: 0,
        vertical: s.orientation === 'vertical',
        locked: false
      });
    }

    // Build adjacency list of parallel cylindrical meshes (undirected so BFS works regardless of gear1/gear2 link order)
    const adj = new Map();
    for (const mesh of project.meshes || []) {
      if (mesh.meshType !== 'cylindrical') continue;
      const g1 = elementsById.get(mesh.gear1Id);
      const g2 = elementsById.get(mesh.gear2Id);
      if (!g1 || !g2 || !g1.shaftId || !g2.shaftId) continue;
      const aw = this._getMeshWorkingCenterDistance(mesh, g1, g2);
      if (!adj.has(g1.shaftId)) adj.set(g1.shaftId, []);
      if (!adj.has(g2.shaftId)) adj.set(g2.shaftId, []);
      adj.get(g1.shaftId).push({ peerShaftId: g2.shaftId, myGear: g1, peerGear: g2, aw, axialAlignment: mesh.axialAlignment || 'center' });
      adj.get(g2.shaftId).push({ peerShaftId: g1.shaftId, myGear: g2, peerGear: g1, aw, axialAlignment: mesh.axialAlignment || 'center' });
    }

    // Seed BFS from power_input shafts first (so central input shafts stay anchored and output pads orbit them!)
    const seedIds = [];
    for (const el of project.elements || []) {
      if (el.type === 'power_input' && el.shaftId && !seedIds.includes(el.shaftId)) {
        seedIds.push(el.shaftId);
      }
    }
    for (const s of project.shafts || []) {
      if (!seedIds.includes(s.id)) seedIds.push(s.id);
    }

    // BFS placement at exact working center distance aw & child shaft's 3D Position Angle θ (angleDeg)
    for (const rootId of seedIds) {
      const rootPose = poses.get(rootId);
      if (!rootPose || rootPose.locked || rootPose.vertical) continue;
      rootPose.locked = true;
      const queue = [rootId];

      while (queue.length > 0) {
        const curId = queue.shift();
        const pCur = poses.get(curId);
        const edges = adj.get(curId) || [];
        for (const edge of edges) {
          const pNext = poses.get(edge.peerShaftId);
          const sNext = shaftsById.get(edge.peerShaftId);
          if (!pNext || pNext.locked || pNext.vertical) continue;

          const thetaRad = ((Number(sNext?.angleDeg ?? 270)) * Math.PI) / 180;
          pNext.z = pCur.z + edge.aw * Math.cos(thetaRad);
          pNext.y = pCur.y + edge.aw * Math.sin(thetaRad);
          // Align meshing gears axially in 3D (Midplane, Left Face, or Right Face)
          const align = edge.axialAlignment || 'center';
          const bMy = Number(edge.myGear.faceWidth) || 36;
          const bPeer = Number(edge.peerGear.faceWidth) || 36;
          const offMy = align === 'left' ? -bMy / 2 : align === 'right' ? bMy / 2 : 0;
          const offPeer = align === 'left' ? -bPeer / 2 : align === 'right' ? bPeer / 2 : 0;
          pNext.x = pCur.x + ((Number(edge.myGear.z) || 0) + offMy) - ((Number(edge.peerGear.z) || 0) + offPeer);
          pNext.locked = true;
          queue.push(edge.peerShaftId);
        }
      }
    }

    // Align planetary stages coaxially on the sun shaft's Y/Z axis
    for (const st of project.planetaryStages || []) {
      const pSun = poses.get(st.sunShaftId);
      const pCar = poses.get(st.carrierShaftId);
      const pRing = poses.get(st.ringShaftId);
      const sSun = shaftsById.get(st.sunShaftId);
      if (!pSun || !sSun) continue;
      if (pCar) {
        pCar.y = pSun.y;
        pCar.z = pSun.z;
      }
      if (pRing) {
        pRing.y = pSun.y;
        pRing.z = pSun.z;
      }
    }

    return poses;
  }

  rebuild() {
    this._clearRoot();
    const { project, kinematics, fea } = this.store;
    const poses = this._computeShaft3DPoses(project);
    const elementsById = new Map((project.elements || []).map((e) => [e.id, e]));

    // Track planet-pin & ring shafts handled specially by planetary builder
    const planetarySpecialShafts = new Set();
    for (const st of project.planetaryStages || []) {
      if (st.planetPinShaftId) planetarySpecialShafts.add(st.planetPinShaftId);
      if (st.ringShaftId) planetarySpecialShafts.add(st.ringShaftId);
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
        shaftContainer.rotation.z = -Math.PI / 2; // +X local becomes -Y world (downward)
      }

      const rotGroup = new THREE.Group();
      shaftContainer.add(rotGroup);

      // Stepped shaft cylinders along local +X
      let zAcc = 0;
      for (const seg of shaft.segments || []) {
        const len = Math.max(2, Number(seg.length) || 40);
        const r = Math.max(3, (Number(seg.od) || 40) / 2);
        const cyl = new THREE.Mesh(new THREE.CylinderGeometry(r, r, len, 28), this.matShaft);
        cyl.rotation.z = Math.PI / 2;
        cyl.position.x = zAcc + len / 2;
        this._tagSelectable(cyl, 'shaft', shaft.id);
        rotGroup.add(cyl);
        zAcc += len;
      }

      // Mounted elements on this shaft
      const mounted = (project.elements || []).filter((e) => e.shaftId === shaft.id);
      for (const el of mounted) {
        const zPos = Number(el.z) || 0;
        if (el.type === 'cylindrical_gear') {
          const gMesh = this._createCylindricalGearMesh(el, el.gearRole === 'sun');
          gMesh.position.x = zPos;
          this._tagSelectable(gMesh, 'element', el.id);
          rotGroup.add(gMesh);
        } else if (el.type === 'bevel_gear') {
          const bMesh = this._createBevelGearMesh(el);
          bMesh.position.x = zPos;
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
          const disc = new THREE.Mesh(
            new THREE.CylinderGeometry(r, r, w, 28),
            el.type === 'power_input' ? this.matInput : this.matOutput
          );
          disc.rotation.z = Math.PI / 2;
          disc.position.x = zPos;
          this._tagSelectable(disc, 'element', el.id);
          rotGroup.add(disc);
        } else if (el.type === 'coupling') {
          const cw = Math.max(6, Number(el.width) || 24);
          const c = new THREE.Mesh(new THREE.CylinderGeometry(32, 32, cw, 20), this.matBearingOuter);
          c.rotation.z = Math.PI / 2;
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

    // 2. Build Coaxial 3D Planetary Stages (N_p orbiting planets + translucent internal ring!)
    for (const st of project.planetaryStages || []) {
      const pSun = poses.get(st.sunShaftId);
      const sunEl = elementsById.get(st.sunElementId);
      const planetEl = elementsById.get(st.planetElementId);
      const ringEl = elementsById.get(st.ringElementId);
      const pr = kinematics.planetary.find((p) => p.stageId === st.id);
      if (!pSun || !sunEl || !planetEl || !ringEl) continue;

      const stageX = pSun.x + (Number(sunEl.z) || 0);
      const stageGroup = new THREE.Group();
      stageGroup.position.set(stageX, pSun.y, pSun.z);

      // Stationary / rotating internal ring gear
      const ringMesh = this._createInternalRingMesh(ringEl);
      this._tagSelectable(ringMesh, 'element', ringEl.id);
      stageGroup.add(ringMesh);

      // Orbiting carrier group with N_p equally spaced planets
      const carrierGroup = new THREE.Group();
      const Np = Math.max(1, Number(st.numPlanets) || 3);
      const orbitR = (getPitchDiameter(sunEl) + getPitchDiameter(planetEl)) / 2;
      const planetGroups = [];

      for (let k = 0; k < Np; k += 1) {
        const ang = (k * Math.PI * 2) / Np;
        const pPivot = new THREE.Group();
        pPivot.position.set(0, orbitR * Math.cos(ang), orbitR * Math.sin(ang));

        const pMesh = this._createCylindricalGearMesh(planetEl, false);
        this._tagSelectable(pMesh, 'element', planetEl.id);
        pPivot.add(pMesh);

        // Planet pin
        const pin = new THREE.Mesh(
          new THREE.CylinderGeometry(12, 12, (Number(planetEl.faceWidth) || 40) + 26, 20),
          this.matShaft
        );
        pin.rotation.z = Math.PI / 2;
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
  }

  fitCamera() {
    const box = new THREE.Box3().setFromObject(this.rootGroup);
    if (box.isEmpty()) return;
    const center = box.getCenter(new THREE.Vector3());
    const size = box.getSize(new THREE.Vector3());
    const maxDim = Math.max(120, size.x, size.y, size.z);

    this.controls.target.copy(center);
    this.camera.position.set(center.x + maxDim * 0.85, center.y + maxDim * 0.65, center.z + maxDim * 1.15);
    this.grid.position.y = box.min.y - 30;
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
