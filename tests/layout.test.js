import test from 'node:test';
import assert from 'node:assert/strict';
import { PRESET_LIST, buildPreset } from '../src/model/presets.js';
import { getPitchDiameter, getBearingRaceTargets, getBearingRelativeRPM, computeGearMountingGeometry, validateProject, createElement } from '../src/model/schema.js';
import { solveKinematics } from '../src/solver/kinematics.js';
import { GearboxStore } from '../src/model/store.js';
import {
  computeBevelMeshGeometry,
  detectCrossShaftOverlaps,
  snapMeshesAndAlignShafts,
  spaceOverlappingShafts,
  enforcePlanetaryCoaxialAlignment,
  computeShaft3DPoses
} from '../src/sketcher/layout.js';
import { getElementWorldPos } from '../src/sketcher/snapping.js';
import {
  buildCylindricalGearGeometry,
  buildInternalRingGearGeometry,
  buildBevelGearGeometry
} from '../src/view3d/gear-geometry3d.js';

function assertClose(actual, expected, tol = 1e-2, msg = '') {
  assert.ok(
    Math.abs(actual - expected) <= tol,
    `${msg}: expected ${expected}, got ${actual} (diff ${Math.abs(actual - expected)})`
  );
}

test('All starter presets load with zero cross-shaft component overlaps', () => {
  for (const preset of PRESET_LIST) {
    const proj = buildPreset(preset.id);
    const overlaps = detectCrossShaftOverlaps(proj);
    assert.equal(
      overlaps.length,
      0,
      `Preset "${preset.id}" should have 0 cross-shaft overlaps, found ${overlaps.length}: ${
        overlaps.map((o) => `${o.elA.name} vs ${o.elB.name} (ox=${o.overlapX.toFixed(1)}, oy=${o.overlapY.toFixed(1)})`).join('; ')
      }`
    );
  }
});

test('2-Stage Helical Reducer spaces G1/G2 and G3/G4 at exact pitch-circle center distances', () => {
  const proj = buildPreset('helical-2stage');
  const shaftsById = new Map(proj.shafts.map((s) => [s.id, s]));
  const elById = new Map(proj.elements.map((e) => [e.id, e]));

  const g1 = elById.get('g_1');
  const g2 = elById.get('g_2');
  const g3 = elById.get('g_3');
  const g4 = elById.get('g_4');

  const p1 = getElementWorldPos(g1, shaftsById);
  const p2 = getElementWorldPos(g2, shaftsById);
  const p3 = getElementWorldPos(g3, shaftsById);
  const p4 = getElementWorldPos(g4, shaftsById);

  const a12 = (getPitchDiameter(g1) + getPitchDiameter(g2)) / 2;
  const a34 = (getPitchDiameter(g3) + getPitchDiameter(g4)) / 2;

  assertClose(Math.abs(p2.y - p1.y), a12, 0.05, 'Stage 1 center distance');
  assertClose(Math.abs(p4.y - p3.y), a34, 0.05, 'Stage 2 center distance (G3/G4)');
  assertClose(p1.x, p2.x, 0.05, 'Stage 1 axial alignment');
  assertClose(p3.x, p4.x, 0.05, 'Stage 2 axial alignment');
});

test('Bevel-Helical preset aligns 90° bevel gears to exact common apex in both 2D and 3D', () => {
  const proj = buildPreset('bevel-helical');
  const shaftsById = new Map(proj.shafts.map((s) => [s.id, s]));
  const elById = new Map(proj.elements.map((e) => [e.id, e]));

  const bg1 = elById.get('bg_1');
  const bg2 = elById.get('bg_2');
  const geom = computeBevelMeshGeometry(bg1, bg2);

  // 2D check: both bevel gears project to the exact same common apex
  const p1_2d = getElementWorldPos(bg1, shaftsById);
  const p2_2d = getElementWorldPos(bg2, shaftsById);
  const apex1_2d = { x: p1_2d.x, y: p1_2d.y + (bg1.coneSide < 0 ? -1 : 1) * geom.gear1.apexToCenter };
  const apex2_2d = { x: p2_2d.x + (bg2.coneSide < 0 ? -1 : 1) * geom.gear2.apexToCenter, y: p2_2d.y };
  assertClose(apex1_2d.x, apex2_2d.x, 0.05, '2D bevel common apex X');
  assertClose(apex1_2d.y, apex2_2d.y, 0.05, '2D bevel common apex Y');

  // 3D check: vertical shaft (u=(0,-1,0)) and horizontal shaft (u=(1,0,0)) share exact 3D apex
  const poses = computeShaft3DPoses(proj);
  const s1Pose = poses.get('sh_bev_in');
  const s2Pose = poses.get('sh_bev_mid');
  const s3Pose = poses.get('sh_bev_out');

  const g1World3D = { x: s1Pose.x, y: s1Pose.y - bg1.z, z: s1Pose.z };
  const g2World3D = { x: s2Pose.x + bg2.z, y: s2Pose.y, z: s2Pose.z };

  const apex1_3d = {
    x: g1World3D.x,
    y: g1World3D.y - (bg1.coneSide < 0 ? -1 : 1) * geom.gear1.apexToCenter,
    z: g1World3D.z
  };
  const apex2_3d = {
    x: g2World3D.x + (bg2.coneSide < 0 ? -1 : 1) * geom.gear2.apexToCenter,
    y: g2World3D.y,
    z: g2World3D.z
  };

  assertClose(apex1_3d.x, apex2_3d.x, 1e-4, '3D bevel common apex X');
  assertClose(apex1_3d.y, apex2_3d.y, 1e-4, '3D bevel common apex Y');
  assertClose(apex1_3d.z, apex2_3d.z, 1e-4, '3D bevel common apex Z');

  // Downstream helical stage (bg_3 / bg_4) must also sit at exact center distance in 3D
  const bg3 = elById.get('bg_3');
  const bg4 = elById.get('bg_4');
  const a34 = (getPitchDiameter(bg3) + getPitchDiameter(bg4)) / 2;
  const dist34 = Math.hypot(s3Pose.y - s2Pose.y, s3Pose.z - s2Pose.z);
  assertClose(dist34, a34, 1e-4, '3D downstream helical center distance');
});

test('spaceOverlappingShafts resolves manually introduced overlaps', () => {
  const proj = buildPreset('helical-2stage');
  const s3 = proj.shafts.find((s) => s.id === 'sh_out');
  // Deliberately shove output shaft upward so G4 overlaps G3
  s3.y -= 80;
  assert.ok(detectCrossShaftOverlaps(proj).length > 0, 'Overlap should be detected after moving S3 up');

  const res = spaceOverlappingShafts(proj);
  assert.ok(res.movedCount >= 1, 'At least one shaft should be moved');
  assert.equal(detectCrossShaftOverlaps(proj).length, 0, 'All overlaps should be cleared');
});

test('GearboxStore toggleSnapMeshes toggles between snapped meshes and saved manual layout', () => {
  const store = new GearboxStore('pump-drive-3pad');

  // User manually spreads the 3 pump pads out around the central input shaft
  store.commit((proj) => {
    const p1 = proj.shafts.find((s) => s.id === 'sh_pad_1');
    const p2 = proj.shafts.find((s) => s.id === 'sh_pad_2');
    const p3 = proj.shafts.find((s) => s.id === 'sh_pad_3');
    p1.x = 120; p1.y = 40;
    p2.x = -120; p2.y = 460;
    p3.x = 380; p3.y = 460;
  }, { manualShaftMove: true });

  // Toggle Snap Meshes ON -> saves manual layout & snaps meshes
  const onRes = store.toggleSnapMeshes();
  assert.equal(onRes.snapped, true);
  assert.equal(store.meshesSnapped, true);
  assert.equal(detectCrossShaftOverlaps(store.project).length, 0);

  // While snapped ON, growing a gear keeps meshes aligned automatically
  store.commit((proj) => {
    const gCenter = proj.elements.find((e) => e.id === 'g_center');
    gCenter.teeth = 50;
  });
  assert.equal(detectCrossShaftOverlaps(store.project).length, 0);

  // Toggle Snap Meshes OFF -> restores the user's manual spaced-out layout
  const offRes = store.toggleSnapMeshes();
  assert.equal(offRes.snapped, false);
  assert.equal(store.meshesSnapped, false);
  const p1Restored = store.project.shafts.find((s) => s.id === 'sh_pad_1');
  const p2Restored = store.project.shafts.find((s) => s.id === 'sh_pad_2');
  const p3Restored = store.project.shafts.find((s) => s.id === 'sh_pad_3');
  assertClose(p1Restored.y, 40, 1e-6, 'Restored Pad 1 Y');
  assertClose(p2Restored.x, -120, 1e-6, 'Restored Pad 2 X');
  assertClose(p3Restored.x, 380, 1e-6, 'Restored Pad 3 X');

  // Toggle ON again, then manually drag a shaft -> automatically exits snapped mode
  store.toggleSnapMeshes();
  assert.equal(store.meshesSnapped, true);
  store.commit((proj) => {
    proj.shafts.find((s) => s.id === 'sh_pad_1').y -= 50;
  }, { skipAutoAlign: true, manualShaftMove: true });
  assert.equal(store.meshesSnapped, false);
});

test('enforcePlanetaryCoaxialAlignment keeps sun, carrier, and ring concentric while allowing axial movement', () => {
  for (const preset of PRESET_LIST) {
    const proj = buildPreset(preset.id);
    for (const st of proj.planetaryStages || []) {
      const sSun = proj.shafts.find((s) => s.id === st.sunShaftId);
      const sCar = proj.shafts.find((s) => s.id === st.carrierShaftId);
      const sRing = proj.shafts.find((s) => s.id === st.ringShaftId);
      if (sSun && sCar) assertClose(sCar.y, sSun.y, 1e-4, `${preset.id}: Carrier concentric with Sun`);
      if (sSun && sRing) assertClose(sRing.y, sSun.y, 1e-4, `${preset.id}: Ring concentric with Sun`);
    }
  }

  const proj = buildPreset('planetary-1stage');
  const sSun = proj.shafts.find((s) => s.id === 'sh_sun');
  const sCar = proj.shafts.find((s) => s.id === 'sh_carrier');
  const sRing = proj.shafts.find((s) => s.id === 'sh_ring');
  const origCarX = sCar.x;
  const origRingX = sRing.x;

  // Move Sun shaft radially (Y) and axially (X): Carrier & Ring must follow Y but keep their own X
  sSun.y += 45;
  sSun.x -= 20;
  enforcePlanetaryCoaxialAlignment(proj, [sSun.id]);
  assertClose(sCar.y, sSun.y, 1e-6, 'Carrier Y stays concentric with Sun Y');
  assertClose(sRing.y, sSun.y, 1e-6, 'Ring Y stays concentric with Sun Y');
  assertClose(sCar.x, origCarX, 1e-6, 'Carrier X stays independent');
  assertClose(sRing.x, origRingX, 1e-6, 'Ring X stays independent');

  // Move Ring shaft radially (Y): Sun & Carrier must follow Ring Y
  const origSunX = sSun.x;
  sRing.y -= 70;
  enforcePlanetaryCoaxialAlignment(proj, [sRing.id]);
  assertClose(sSun.y, sRing.y, 1e-6, 'Sun Y follows Ring Y');
  assertClose(sCar.y, sRing.y, 1e-6, 'Carrier Y follows Ring Y');
  assertClose(sSun.x, origSunX, 1e-6, 'Sun X stays independent');
});

test('3D poses for e-CVT align Sun/Carrier/Ring coaxially and mesh G6/G3, G1/G2, G4/G5 at exact center distances', () => {
  const proj = buildPreset('hybrid-power-split');
  const poses = computeShaft3DPoses(proj);
  const elById = new Map(proj.elements.map((e) => [e.id, e]));

  const pSun = poses.get('sh_hyb_sun');
  const pCar = poses.get('sh_hyb_car');
  const pRing = poses.get('sh_hyb_ring');
  const pCnt = poses.get('sh_hyb_cnt');
  const pMG2 = poses.get('sh_hyb_mg2');
  const pDiff = poses.get('sh_hyb_diff');

  // Coaxial planetary stack
  assertClose(pRing.y, pSun.y, 1e-4, '3D Ring Y == Sun Y');
  assertClose(pRing.z, pSun.z, 1e-4, '3D Ring Z == Sun Z');
  assertClose(pCar.y, pSun.y, 1e-4, '3D Carrier Y == Sun Y');
  assertClose(pCar.z, pSun.z, 1e-4, '3D Carrier Z == Sun Z');

  // Exact working center distances in 3D
  const aw63 = (getPitchDiameter(elById.get('g_hyb_6')) + getPitchDiameter(elById.get('g_hyb_3'))) / 2;
  const aw12 = (getPitchDiameter(elById.get('g_hyb_1')) + getPitchDiameter(elById.get('g_hyb_2'))) / 2;
  const aw45 = (getPitchDiameter(elById.get('g_hyb_4')) + getPitchDiameter(elById.get('g_hyb_5'))) / 2;

  assertClose(Math.hypot(pCnt.y - pRing.y, pCnt.z - pRing.z), aw63, 1e-3, '3D G6/G3 center distance');
  assertClose(Math.hypot(pMG2.y - pCnt.y, pMG2.z - pCnt.z), aw12, 1e-3, '3D G1/G2 center distance');
  assertClose(Math.hypot(pDiff.y - pCnt.y, pDiff.z - pCnt.z), aw45, 1e-3, '3D G4/G5 center distance');

  // Verify ICE Carrier shaft fits cleanly inside the hollow Ring/G4 Drum bore
  const sCar = proj.shafts.find((s) => s.id === 'sh_hyb_car');
  const sRing = proj.shafts.find((s) => s.id === 'sh_hyb_ring');
  assert.ok(sCar.segments[0].od < sRing.segments[0].idBore, `Carrier OD (${sCar.segments[0].od}) must fit inside Ring Drum bore (${sRing.segments[0].idBore})`);

  // In default 2D schematic, coaxial planetary shafts (Sun -> Ring -> Pin -> Carrier) are axially separated
  const sSun = proj.shafts.find((s) => s.id === 'sh_hyb_sun');
  const sPin = proj.shafts.find((s) => s.id === 'sh_hyb_pin');
  assert.ok(sRing.x > sSun.x + 195, '2D default separates Ring axially to the right of Sun');
  assert.ok(sPin.x > sRing.x + 180, '2D default separates Planet Pin axially to the right of Ring');
  assert.ok(sCar.x > sPin.x + 80, '2D default separates Carrier axially to the right of Planet Pin');

  // Verify 3D Planetary Reference Plane X_stage invariance:
  // Even when Ring and Carrier are axially separated in 2D, 3D resolves them to exact X_stage!
  const stageX = poses.get('sh_hyb_sun').x + elById.get('g_hyb_s').z;
  const ringStageX = poses.get('sh_hyb_ring').x + elById.get('g_hyb_r').z;
  const carFlangeX = poses.get('sh_hyb_car').x + 0; // carrierAttachZ = 0
  assertClose(ringStageX, stageX, 1e-4, '3D Ring gear stays locked to planetary reference plane X_stage');
  assertClose(carFlangeX, stageX + 25, 1e-4, '3D Carrier shaft stays locked to X_stage + carrierAxialOffset');
  assert.ok(poses.get('sh_hyb_car').x < poses.get('sh_hyb_ring').x + sRing.segments[0].length, 'In 3D, Carrier shaft passes through hollow Ring Drum to planetary carrier');
});

test('Bevel mesh shaftAngle syncs to true included cone angle Σ and non-bevel angled shafts emit warnings', () => {
  // 1. Bevel shaft angle syncs using coneSide vectors:
  //    In bevel-helical, S2 is at 0° with bg_2.coneSide = -1 (facing left, 180°),
  //    and S1 has bg_1.coneSide = +1 (facing down along S1).
  //    So S1 at 110° creates an ACUTE 70° included angle between the two cones!
  const bevStore = new GearboxStore('bevel-helical');
  bevStore.commit((proj) => {
    const s1 = proj.shafts.find((s) => s.id === 'sh_bev_in');
    s1.angle2D = 110;
  });
  const bevMesh = bevStore.project.meshes.find((m) => m.id === 'mesh_bev1');
  const bg1 = bevStore.project.elements.find((e) => e.id === 'bg_1');
  const bg2 = bevStore.project.elements.find((e) => e.id === 'bg_2');
  assertClose(bevMesh.shaftAngle, 70, 1e-4, 'Bevel mesh shaftAngle synced to acute 70°');
  assertClose(bg1.shaftAngle, 70, 1e-4, 'Bevel pinion shaftAngle synced to acute 70°');
  assertClose(bg2.shaftAngle, 70, 1e-4, 'Bevel wheel shaftAngle synced to acute 70°');

  // 2. Rotating a shaft in a cylindrical-only gearbox triggers validation warning
  const cylStore = new GearboxStore('helical-2stage');
  assert.equal(cylStore.validation.valid, true);
  cylStore.commit((proj) => {
    proj.shafts.find((s) => s.id === 'sh_mid').angle2D = 45;
  });
  assert.equal(cylStore.validation.valid, false);
  assert.ok(
    cylStore.validation.warnings.some((w) => w.includes('parallel shafts')),
    `Expected parallel-shaft warning, got: ${cylStore.validation.warnings.join('; ')}`
  );
});

test('Bearing inner/outer race mating validates wheel-drive hub bearings and computes relative RPM', () => {
  const proj = buildPreset('wheel-drive-2stage');
  const kin = solveKinematics(proj);
  const brgA = proj.elements.find((e) => e.id === 'brg_wr1');
  const { inner, outer } = getBearingRaceTargets(brgA, proj);

  assert.equal(inner.kind, 'shaft', 'Wheel-drive hub bearing inner race mounts on grounded Fixed Hub / Stage 2 Carrier');
  assert.equal(inner.shaftId, 'sh_wd_c2');
  assertClose(inner.diameter, 200, 1e-6, 'Inner race mates to Ø200 mm Fixed Hub OD');
  assert.equal(outer.kind, 'shaft', 'Wheel-drive hub bearing outer race seats inside Common Output Ring Hub bore');
  assert.equal(outer.shaftId, 'sh_wd_ring');
  assertClose(outer.diameter, 262, 1e-6, 'Outer race mates to Ø262 mm hub ID bore');

  // Verify compact left-to-right ordering: Motor & Fixed Hub (TRB pair) -> Stage 2 -> Spline (60% of b2) -> Stage 1 (integral Sun 1 through hollow Sun 2)
  const sSun1 = proj.shafts.find((s) => s.id === 'sh_wd_s1');
  const sSun2 = proj.shafts.find((s) => s.id === 'sh_wd_s2');
  const gS1 = proj.elements.find((e) => e.id === 'g_wd_s1');
  const gP2 = proj.elements.find((e) => e.id === 'g_wd_p2');
  const coup = proj.elements.find((e) => e.id === 'coup_wd_12');
  assert.equal(gS1.hubConnection, 'integral', 'Stage 1 Sun gear is integral to its shaft');
  assert.ok(sSun1.segments[0].od < sSun2.segments[0].idBore, 'Stage 1 Sun shaft passes through hollow Stage 2 Sun bore');
  assertClose(coup.width, gP2.faceWidth * 0.6, 1e-3, 'C1->S2 spline width is 60% of Stage 2 planet face width');

  // Ring hub turns at -1500 / 22 = -68.18 rpm against stationary housing (0 rpm) -> Δn = 68.18 rpm
  const relRPM = getBearingRelativeRPM(brgA, proj, kin);
  assertClose(relRPM, 1500 / 22, 0.1, 'Wheel-drive hub bearing relative speed Δn');
  assert.equal(validateProject(proj).warnings.length, 0, 'Wheel-drive preset validates with 0 warnings');

  // Mismatched outer OD vs hub bore triggers a clear validation warning
  brgA.od = 240;
  const vBad = validateProject(proj);
  assert.ok(vBad.warnings.some((w) => w.includes('internal bore')), 'Should warn when outer race OD != hollow shaft ID bore');

  // Non-coaxial inter-shaft bearing mating or bearing detached from Mounted Shaft triggers validation warnings
  const bev = buildPreset('bevel-helical');
  const bb2 = bev.elements.find((e) => e.id === 'bb_2a');
  bb2.innerRaceType = 'housing';
  bb2.outerRaceType = 'shaft';
  bb2.outerRaceShaftId = 'sh_bev_in'; // perpendicular vertical shaft!
  const vNonCoax = validateProject(bev);
  assert.ok(vNonCoax.warnings.some((w) => w.includes('neither race mates')), 'Should warn when neither race mates to Mounted Shaft');
  assert.ok(vNonCoax.warnings.some((w) => w.includes('not coaxial')), 'Should warn when race shaft is not coaxial with Mounted Shaft');
});

test('3D toothed gear builders produce closed, positive-volume watertight meshes for cylindrical, ring, and bevel gears', () => {
  const signedVolume = (geom) => {
    const pos = geom.getAttribute('position');
    const idx = geom.getIndex();
    let vol6 = 0;
    for (let i = 0; i < idx.count; i += 3) {
      const i0 = idx.getX(i), i1 = idx.getX(i + 1), i2 = idx.getX(i + 2);
      const ax = pos.getX(i0), ay = pos.getY(i0), az = pos.getZ(i0);
      const bx = pos.getX(i1), by = pos.getY(i1), bz = pos.getZ(i1);
      const cx = pos.getX(i2), cy = pos.getY(i2), cz = pos.getZ(i2);
      vol6 += ax * (by * cz - bz * cy) + ay * (bz * cx - bx * cz) + az * (bx * cy - by * cx);
    }
    return vol6 / 6;
  };

  const helGeom = buildCylindricalGearGeometry({ teeth: 24, module: 3, helixAngle: 15, hand: 'RH', toothType: 'helical', faceWidth: 36 }, 35);
  const dblGeom = buildCylindricalGearGeometry({ teeth: 24, module: 3, helixAngle: 20, hand: 'LH', toothType: 'double_helical', faceWidth: 40 }, 0);
  const ringGeom = buildInternalRingGearGeometry({ teeth: 72, module: 3, helixAngle: 12, hand: 'LH', toothType: 'helical', faceWidth: 34 });
  const bevProj = buildPreset('bevel-helical');
  const bg1 = bevProj.elements.find((e) => e.id === 'bg_1');
  const bg2 = bevProj.elements.find((e) => e.id === 'bg_2');
  const pairGeom = computeBevelMeshGeometry(bg1, bg2);
  const bevPinGeom = buildBevelGearGeometry(bg1, pairGeom.gear1, 35);
  const bevWhlGeom = buildBevelGearGeometry(bg2, pairGeom.gear2, 50);

  for (const [label, g] of [
    ['Helical external', helGeom],
    ['Double-helical solid', dblGeom],
    ['Helical internal ring', ringGeom],
    ['Spiral bevel pinion', bevPinGeom],
    ['Spiral bevel wheel', bevWhlGeom]
  ]) {
    const vol = signedVolume(g);
    assert.ok(Number.isFinite(vol) && vol > 1000, `${label} must have positive outward-wound volume (got ${vol.toFixed(1)} mm³)`);
    g.dispose();
  }
});

test('computeGearMountingGeometry auto-computes 2-bearing spans and warns on <2 or 3+ bearings until resolved', () => {
  // 1. 2-Stage Helical Reducer: G1 on S1 has B1A @ z=52 and B1B @ z=225 -> l=173, center=138.5, s=|145-138.5|=6.5, symmetric
  const hel = buildPreset('helical-2stage');
  const g1 = hel.elements.find((e) => e.id === 'g_1');
  const m1 = computeGearMountingGeometry(g1, hel);
  assert.equal(m1.hasSpan, true);
  assertClose(m1.dsh, 45, 1e-6, 'G1 shaft diameter dsh');
  assertClose(m1.bearingSpan, 173, 1e-3, 'G1 bearing span l');
  assertClose(m1.spanOffset, 6.5, 1e-3, 'G1 span offset s');
  assert.equal(m1.mountType, 'symmetric');
  assert.equal(m1.warning, null);

  // 2. Bevel-Helical: Pinion bg_1 @ z=190 (overhung past bb_1a @ 58 & bb_1b @ 142) -> cantilever; Wheel bg_2 -> symmetric
  const bev = buildPreset('bevel-helical');
  const bg1 = bev.elements.find((e) => e.id === 'bg_1');
  const bg2 = bev.elements.find((e) => e.id === 'bg_2');
  const mb1 = computeGearMountingGeometry(bg1, bev);
  const mb2 = computeGearMountingGeometry(bg2, bev);
  assert.equal(mb1.mountType, 'cantilever', 'Overhung bevel pinion should detect cantilever mounting');
  assertClose(mb1.bearingSpan, 84, 1e-3, 'Pinion bearing span (142 - 58)');
  assertClose(mb1.spanOffset, 90, 1e-3, 'Pinion offset from span center (190 - 100)');
  assert.equal(mb2.mountType, 'symmetric', 'Straddle bevel wheel should detect symmetric mounting');

  // 3. Removing 1 bearing from S1 triggers warning until resolved with mountingMode = 'default' or 'manual'
  hel.elements = hel.elements.filter((e) => e.id !== 'brg_1b');
  const m1OneBrg = computeGearMountingGeometry(g1, hel);
  assert.equal(m1OneBrg.hasSpan, false);
  assert.ok(m1OneBrg.warning && m1OneBrg.warning.includes('1 supporting bearing'), 'Should warn on 1-bearing fixed-axis shaft');
  g1.mountingMode = 'default';
  assert.equal(computeGearMountingGeometry(g1, hel).warning, null, 'Use ISO Defaults dismisses warning');

  // 4. Adding 2 more bearings (3 total) on S1 in auto mode triggers ambiguous warning until 2 bearings are selected
  g1.mountingMode = 'auto';
  const bExtra1 = createElement('bearing', { id: 'brg_extra_1', name: 'B1C', shaftId: 'sh_in', z: 185, bore: 45, od: 90, width: 20 });
  const bExtra2 = createElement('bearing', { id: 'brg_extra_2', name: 'B1D', shaftId: 'sh_in', z: 225, bore: 35, od: 80, width: 21 });
  hel.elements.push(bExtra1, bExtra2);
  const m1Three = computeGearMountingGeometry(g1, hel);
  assert.ok(m1Three.warning && m1Three.warning.includes('3 bearings'), 'Should warn on 3+ bearings');
  g1.supportBearingIds = ['brg_1a', 'brg_extra_1'];
  const m1Picked = computeGearMountingGeometry(g1, hel);
  assert.equal(m1Picked.warning, null, 'Selecting 2 governing bearings resolves warning');
  assertClose(m1Picked.bearingSpan, 133, 1e-3, 'Span computed from selected 2 bearings (185 - 52)');
});
