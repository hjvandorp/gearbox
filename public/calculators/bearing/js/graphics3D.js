/**
 * graphics3D.js — Interactive Three.js 3D Bearing Model (Cutaway, Balls/Rollers, OrbitControls).
 */
(function (root) {
    'use strict';

    let renderer = null;
    let scene = null;
    let camera = null;
    let controls = null;
    let bearingGroup = null;
    let elementsGroup = null;
    let animId = null;
    let spinning = false;
    let currentContainer = null;

    function initScene(container) {
        if (!root.THREE || !container) return false;
        currentContainer = container;
        const w = Math.max(300, container.clientWidth || 500);
        const h = Math.max(300, container.clientHeight || 460);

        scene = new THREE.Scene();
        scene.background = new THREE.Color(0xd0d5dd);

        camera = new THREE.PerspectiveCamera(40, w / h, 0.1, 2000);
        camera.position.set(110, 75, 110);

        renderer = new THREE.WebGLRenderer({ antialias: true });
        renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
        renderer.setSize(w, h);
        container.innerHTML = '';
        container.appendChild(renderer.domElement);

        if (THREE.OrbitControls) {
            controls = new THREE.OrbitControls(camera, renderer.domElement);
            controls.enableDamping = true;
            controls.dampingFactor = 0.08;
        }

        // Studio lighting
        scene.add(new THREE.AmbientLight(0xffffff, 0.65));
        const d1 = new THREE.DirectionalLight(0xffffff, 0.85);
        d1.position.set(120, 180, 140);
        scene.add(d1);
        const d2 = new THREE.DirectionalLight(0xcbd5e1, 0.45);
        d2.position.set(-120, -80, -100);
        scene.add(d2);

        bearingGroup = new THREE.Group();
        scene.add(bearingGroup);

        animate();
        return true;
    }

    function animate() {
        animId = requestAnimationFrame(animate);
        if (spinning && elementsGroup) {
            elementsGroup.rotation.z += 0.015;
        }
        if (controls) controls.update();
        if (renderer && scene && camera) renderer.render(scene, camera);
    }

    function buildRingLathe(rIn, rOut, width, zCenter, sweepAngle) {
        const halfW = width / 2;
        const pts = [
            new THREE.Vector2(rIn, zCenter - halfW),
            new THREE.Vector2(rOut, zCenter - halfW),
            new THREE.Vector2(rOut, zCenter + halfW),
            new THREE.Vector2(rIn, zCenter + halfW),
            new THREE.Vector2(rIn, zCenter - halfW)
        ];
        // LatheGeometry revolves around Y axis -> rotate X by +PI/2 so bearing axis is Z
        const geom = new THREE.LatheGeometry(pts, 48, 0, sweepAngle);
        geom.rotateX(Math.PI / 2);
        return geom;
    }

    function render(container, p, opts = {}) {
        if (!root.THREE || !container || !p) return;
        if (!renderer) {
            if (!initScene(container)) return;
        } else {
            resize();
        }
        spinning = Boolean(opts.spin);
        const cutaway = opts.cutaway !== false;
        const sweep = cutaway ? Math.PI * 1.5 : Math.PI * 2;

        // Clear previous geometry
        while (bearingGroup.children.length > 0) {
            const obj = bearingGroup.children[0];
            bearingGroup.remove(obj);
            if (obj.geometry) obj.geometry.dispose();
        }

        const isBall = p.bearingClass === 'radial_ball' || p.bearingClass === 'thrust_ball';
        const isThrust = p.bearingClass === 'thrust_ball' || p.bearingClass === 'thrust_roller';
        const isDouble = p.arrangement === 'double' || p.arrangement === 'db_df' || p.i >= 2;

        const rInner = Math.max(1, p.d / 2);
        const rOuter = Math.max(rInner + 2, p.D / 2);
        const rPitch = Math.max(rInner + 0.5, Math.min(rOuter - 0.5, p.Dpw / 2));
        const B = Math.max(2, p.B);
        const Dw = isBall ? p.Dw : p.Dwe;
        const Lwe = isBall ? p.Dw : p.Lwe;
        const alphaRad = (p.alphaDeg || 0) * Math.PI / 180;

        const ringMat = new THREE.MeshStandardMaterial({
            color: 0x6b7788, metalness: 0.65, roughness: 0.32, side: THREE.DoubleSide
        });
        const outerMat = new THREE.MeshStandardMaterial({
            color: 0x8793a3, metalness: 0.6, roughness: 0.35, side: THREE.DoubleSide
        });
        const elemMat = new THREE.MeshStandardMaterial({
            color: 0xd8e0ea, metalness: 0.85, roughness: 0.16
        });

        if (!isThrust) {
            const innerTop = Math.max(rInner + 0.6, isBall ? rPitch - Dw * 0.35 : rPitch - Dw * 0.5);
            const outerBot = Math.min(rOuter - 0.6, isBall ? rPitch + Dw * 0.35 : rPitch + Dw * 0.5);
            if (!p.compInnerRace) {
                bearingGroup.add(new THREE.Mesh(buildRingLathe(rInner, innerTop, B, 0, Math.PI * 2), ringMat));
            }
            if (!p.compOuterRace) {
                bearingGroup.add(new THREE.Mesh(buildRingLathe(outerBot, rOuter, B, 0, sweep), outerMat));
            }
        } else {
            const washW = Math.max(1.2, (B - Dw * 0.72) / 2);
            bearingGroup.add(new THREE.Mesh(buildRingLathe(rInner, rOuter, washW, -B / 2 + washW / 2, Math.PI * 2), ringMat));
            bearingGroup.add(new THREE.Mesh(buildRingLathe(rInner, rOuter, washW, B / 2 - washW / 2, sweep), outerMat));
        }

        // Rolling elements
        elementsGroup = new THREE.Group();
        const Z = Math.min(60, Math.max(3, Math.round(p.Z)));
        const rowOffsets = isDouble ? [-B * 0.24, B * 0.24] : [0];

        let elemGeom;
        if (isBall) {
            elemGeom = new THREE.SphereGeometry(Dw / 2, 20, 16);
        } else if (p.subtype === 'tapered') {
            // +Y end is smaller (points toward apex on shaft axis)
            elemGeom = new THREE.CylinderGeometry(Dw * 0.44, Dw * 0.54, Lwe, 24);
        } else if (p.subtype === 'spherical') {
            // Crowned barrel roller profile along Y axis
            const pts = [];
            const segs = 12;
            const halfL = Lwe / 2;
            const rMid = Dw / 2;
            const crownDrop = Dw * 0.08;
            pts.push(new THREE.Vector2(0, -halfL));
            for (let s = 0; s <= segs; s++) {
                const t = -1 + (2 * s) / segs; // -1..1
                const y = t * halfL;
                const r = rMid - crownDrop * t * t;
                pts.push(new THREE.Vector2(Math.max(0.1, r), y));
            }
            pts.push(new THREE.Vector2(0, halfL));
            elemGeom = new THREE.LatheGeometry(pts, 24);
        } else {
            elemGeom = new THREE.CylinderGeometry(Dw / 2, Dw / 2, Lwe, 24);
        }

        const yAxis = new THREE.Vector3(0, 1, 0);
        const rollerAxis = new THREE.Vector3();

        rowOffsets.forEach((zOff, rowIdx) => {
            const rowSign = isDouble ? (rowIdx === 0 ? -1 : 1) : 1;
            for (let j = 0; j < Z; j++) {
                const phi = (j / Z) * Math.PI * 2;
                const cosP = Math.cos(phi);
                const sinP = Math.sin(phi);
                const mesh = new THREE.Mesh(elemGeom, elemMat);
                mesh.position.set(rPitch * cosP, rPitch * sinP, zOff);
                if (!isBall) {
                    // Meridional roller axis perpendicular to the contact-angle line of action:
                    // alpha = 0° (CRB/NRB) -> pure Z (parallel to rotation axis)
                    // 0° < alpha < 90° (TRB/SRB/Thrust SRB) -> tilted by alpha in (er, ez) plane
                    // alpha = 90° (Thrust CRB/NRB) -> pure radial (-er)
                    const radialComp = -Math.sin(alphaRad);
                    const axialComp = rowSign * Math.cos(alphaRad);
                    rollerAxis.set(radialComp * cosP, radialComp * sinP, axialComp).normalize();
                    mesh.quaternion.setFromUnitVectors(yAxis, rollerAxis);
                }
                elementsGroup.add(mesh);
            }
        });
        bearingGroup.add(elementsGroup);

        // Fit camera cleanly to bearing size
        const radius = Math.max(rOuter, B);
        const dist = radius * 2.7;
        camera.position.set(dist * 0.85, dist * 0.55, dist * 0.9);
        camera.lookAt(0, 0, 0);
        if (controls) {
            controls.target.set(0, 0, 0);
            controls.update();
        }
    }

    function setSpin(flag) {
        spinning = Boolean(flag);
    }

    function resetCamera() {
        if (!camera || !controls) return;
        camera.position.set(110, 75, 110);
        controls.target.set(0, 0, 0);
        controls.update();
    }

    function resize() {
        if (!renderer || !camera || !currentContainer) return;
        const w = Math.max(300, currentContainer.clientWidth || 500);
        const h = Math.max(300, currentContainer.clientHeight || 460);
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
        renderer.setSize(w, h);
    }

    root.BearingGraphics3D = {
        render,
        setSpin,
        resetCamera,
        resize
    };
})(typeof window !== 'undefined' ? window : globalThis);
