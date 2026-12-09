// MikuMikuDance .vmd support: a parser and a baker that turns the motion into per-frame local
// rotations for a VRM's normalized humanoid bones (consumed by finishClip in retarget.js).
//
// A VMD stores, per named bone, a translation and a rotation relative to the model's rest pose.
// MMD bones all rest with world-aligned axes, exactly like VRM's normalized bones, so rotations
// carry over once three differences are handled:
//   * coordinates: MMD is left-handed and the model faces -Z; flipping Z gives VRM 1.0's axes;
//   * rest pose: MMD models rest in an A-pose, VRM in a T-pose, so the arm chain gets a fixed
//     offset (the A-pose angle is not in the file; 37 degrees is assumed, see aPoseDegrees);
//   * structure: centre / groove / waist / lower body collapse into the VRM hips, the arm and
//     wrist twist bones fold into the upper and lower arm, and the legs are driven by IK.
//
// Legs: MMD dances almost always animate the feet through the leg IK bones and leave the leg FK
// keys empty, so the IK is solved here (analytic two-bone solve against the avatar's own leg
// lengths, knee pointing the way the leg's FK rotation faces; the foot takes the IK bone's
// rotation, with the toe IK bone's offset as tip-toe pitch). When a motion switches IK off (the
// VMD's IK on/off keys) or has no leg IK keys at all, the FK keys of leg / knee / ankle are used.
//
// A VMD does not contain the skeleton it was authored on, so translations are scaled as if it
// had been made on a standard-proportioned MMD model (see the constants below).

import * as THREE from 'three';
import { VRMHumanBoneParentMap } from './vendor/three-vrm.module.js';

const FPS = 30;                 // VMD frame numbers are 30 per second
const MMD_LEG_LENGTH = 10.0;    // hip joint to ankle of a standard MMD model, in MMD units
const MMD_CENTER_HEIGHT = 8.0;  // rest height of the centre bone
const MMD_TOE_LENGTH = 1.9;     // ankle to toe tip
const DEFAULT_A_POSE_DEGREES = 37;

// ---------------------------------------------------------------------------------------------
// parsing
// ---------------------------------------------------------------------------------------------

/**
 * @param {ArrayBuffer} buffer
 * @returns {{modelName: string, bones: Map<string, object[]>, morphs: Map<string, object[]>,
 *            ikStates: {frame: number, ik: Record<string, boolean>}[], boneKeyCount: number, lastFrame: number}}
 * Bone keys are already converted to right-handed, +Z-forward coordinates.
 */
export function parseVmd(buffer) {
  const view = new DataView(buffer);
  const bytes = new Uint8Array(buffer);
  const sjis = new TextDecoder('shift_jis');
  const text = (offset, length) => {
    let end = offset;
    while (end < offset + length && bytes[end] !== 0) end++;
    return sjis.decode(bytes.subarray(offset, end));
  };

  const magic = String.fromCharCode(...bytes.subarray(0, 25));
  if (!magic.startsWith('Vocaloid Motion Data')) throw new Error('Not a VMD file (bad header).');
  const nameLength = magic.startsWith('Vocaloid Motion Data 0002') ? 20 : 10;
  let o = 30;
  const modelName = text(o, nameLength);
  o += nameLength;

  const bones = new Map();
  const boneKeyCount = view.getUint32(o, true);
  o += 4;
  if (o + boneKeyCount * 111 > buffer.byteLength) throw new Error('VMD file is truncated.');
  let lastFrame = 0;
  for (let i = 0; i < boneKeyCount; i++, o += 111) {
    const name = text(o, 15);
    const frame = view.getUint32(o + 15, true);
    const key = {
      frame,
      // left-handed -> right-handed: negate z of positions, x and y of quaternions
      x: view.getFloat32(o + 19, true), y: view.getFloat32(o + 23, true), z: -view.getFloat32(o + 27, true),
      qx: -view.getFloat32(o + 31, true), qy: -view.getFloat32(o + 35, true), qz: view.getFloat32(o + 39, true), qw: view.getFloat32(o + 43, true),
      // bezier handles for x, y, z, rotation: bytes [i], [4+i], [8+i], [12+i] = x1, y1, x2, y2
      curve: bytes.subarray(o + 47, o + 63),
    };
    let list = bones.get(name);
    if (!list) bones.set(name, (list = []));
    list.push(key);
    if (frame > lastFrame) lastFrame = frame;
  }
  for (const list of bones.values()) list.sort((a, b) => a.frame - b.frame);

  const morphs = new Map();
  const ikStates = [];
  if (o + 4 <= buffer.byteLength) {
    const morphCount = view.getUint32(o, true);
    o += 4;
    for (let i = 0; i < morphCount && o + 23 <= buffer.byteLength; i++, o += 23) {
      const name = text(o, 15);
      const key = { frame: view.getUint32(o + 15, true), weight: view.getFloat32(o + 19, true) };
      let list = morphs.get(name);
      if (!list) morphs.set(name, (list = []));
      list.push(key);
    }
    for (const list of morphs.values()) list.sort((a, b) => a.frame - b.frame);

    // camera (61 bytes each), light (28), self shadow (9), then the model show / IK on-off keys
    for (const size of [61, 28, 9]) {
      if (o + 4 > buffer.byteLength) { o = buffer.byteLength; break; }
      o += 4 + view.getUint32(o, true) * size;
    }
    if (o + 4 <= buffer.byteLength) {
      const count = view.getUint32(o, true);
      o += 4;
      for (let i = 0; i < count && o + 9 <= buffer.byteLength; i++) {
        const state = { frame: view.getUint32(o, true), ik: {} };
        const n = view.getUint32(o + 5, true);
        o += 9;
        for (let k = 0; k < n && o + 21 <= buffer.byteLength; k++, o += 21) state.ik[text(o, 20)] = bytes[o + 20] !== 0;
        ikStates.push(state);
      }
      ikStates.sort((a, b) => a.frame - b.frame);
    }
  }

  return { modelName, bones, morphs, ikStates, boneKeyCount, lastFrame };
}

// ---------------------------------------------------------------------------------------------
// sampling
// ---------------------------------------------------------------------------------------------

/** y of the cubic bezier (0,0) (x1,y1) (x2,y2) (1,1) at horizontal position t. */
function bezier(x1, y1, x2, y2, t) {
  if (x1 === y1 && x2 === y2) return t; // linear
  let lo = 0;
  let hi = 1;
  let u = t;
  for (let i = 0; i < 16; i++) {
    u = (lo + hi) / 2;
    const x = 3 * (1 - u) * (1 - u) * u * x1 + 3 * (1 - u) * u * u * x2 + u * u * u;
    if (x < t) lo = u; else hi = u;
  }
  return 3 * (1 - u) * (1 - u) * u * y1 + 3 * (1 - u) * u * u * y2 + u * u * u;
}

const qa = new THREE.Quaternion();
const qb = new THREE.Quaternion();

/** Keyframe list with a moving cursor; frames must be requested in increasing order. */
class BoneTrack {
  constructor(keys) { this.keys = keys; this.i = 0; }

  sample(frame, pos, quat) {
    const keys = this.keys;
    while (this.i < keys.length - 1 && keys[this.i + 1].frame <= frame) this.i++;
    const a = keys[this.i];
    const b = keys[this.i + 1];
    if (!b || frame <= a.frame) {
      pos.set(a.x, a.y, a.z);
      quat.set(a.qx, a.qy, a.qz, a.qw);
      return;
    }
    const t = (frame - a.frame) / (b.frame - a.frame);
    const c = b.curve; // the curve stored on a key shapes the segment that ends at it
    const w = (axis) => bezier(c[axis] / 127, c[4 + axis] / 127, c[8 + axis] / 127, c[12 + axis] / 127, t);
    pos.set(a.x + (b.x - a.x) * w(0), a.y + (b.y - a.y) * w(1), a.z + (b.z - a.z) * w(2));
    quat.copy(qa.set(a.qx, a.qy, a.qz, a.qw)).slerp(qb.set(b.qx, b.qy, b.qz, b.qw), w(3));
  }
}

// ---------------------------------------------------------------------------------------------
// MMD bone names
// ---------------------------------------------------------------------------------------------

const SIDES = [['左', 'left'], ['右', 'right']];
const FINGERS = [
  // [MMD joint names without the side prefix], [VRM suffixes]
  [['親指０', '親指１', '親指２'], ['ThumbMetacarpal', 'ThumbProximal', 'ThumbDistal']],
  [['人指１', '人指２', '人指３'], ['IndexProximal', 'IndexIntermediate', 'IndexDistal']],
  [['中指１', '中指２', '中指３'], ['MiddleProximal', 'MiddleIntermediate', 'MiddleDistal']],
  [['薬指１', '薬指２', '薬指３'], ['RingProximal', 'RingIntermediate', 'RingDistal']],
  [['小指１', '小指２', '小指３'], ['LittleProximal', 'LittleIntermediate', 'LittleDistal']],
];
const MORPH_TO_EXPRESSION = {
  あ: 'aa', い: 'ih', う: 'ou', え: 'ee', お: 'oh',
  まばたき: 'blink', ウィンク: 'blinkLeft', ウィンク右: 'blinkRight',
};

// ---------------------------------------------------------------------------------------------
// baking
// ---------------------------------------------------------------------------------------------

const X_AXIS = new THREE.Vector3(1, 0, 0);
const Y_AXIS = new THREE.Vector3(0, 1, 0);
const Z_AXIS = new THREE.Vector3(0, 0, 1);
const basisMatrix = new THREE.Matrix4();
const fx = new THREE.Vector3();
const fy = new THREE.Vector3();
const fz = new THREE.Vector3();

/** Orientation of a leg bone that points along `dir` with its knee axis along `axis`. */
function legFrame(dir, axis, out) {
  fy.copy(dir).negate().normalize();
  fx.copy(axis).addScaledVector(fy, -axis.dot(fy)).normalize();
  fz.crossVectors(fx, fy);
  return out.setFromRotationMatrix(basisMatrix.makeBasis(fx, fy, fz));
}

/**
 * @param {ReturnType<typeof parseVmd>} vmd
 * @param {import('./vendor/three-vrm.module.js').VRM} vrm
 * @param {{aPoseDegrees?: number}} [options]
 */
export function bakeVmd(vmd, vrm, options = {}) {
  if (!vmd.boneKeyCount) throw new Error('This VMD has no bone keys (it is probably a camera or light motion).');
  const aPoseDegrees = options.aPoseDegrees ?? DEFAULT_A_POSE_DEGREES;
  const humanoid = vrm.humanoid;
  const has = (hb) => !!humanoid.getNormalizedBoneNode(hb);

  // ---- avatar rest pose (relative to the avatar's origin) -------------------------------------
  humanoid.resetNormalizedPose();
  vrm.scene.updateMatrixWorld(true);
  const origin = vrm.scene.getWorldPosition(new THREE.Vector3());
  const rest = (hb) => humanoid.getNormalizedBoneNode(hb).getWorldPosition(new THREE.Vector3()).sub(origin);
  const hipsNode = humanoid.getNormalizedBoneNode('hips');
  const hipsRestLocal = hipsNode.position.clone();
  const w0 = rest('hips');

  const legs = SIDES.map(([jp, side]) => {
    const pLeg = rest(side + 'UpperLeg');
    const pKnee = rest(side + 'LowerLeg');
    const pFoot = rest(side + 'Foot');
    const upper = pKnee.clone().sub(pLeg);
    const lower = pFoot.clone().sub(pKnee);
    const toeDir = has(side + 'Toes') ? rest(side + 'Toes').sub(pFoot).normalize() : new THREE.Vector3(0, -0.5, 0.866);
    return {
      jp, side, pLeg, pFoot, toeDir,
      L1: upper.length(), L2: lower.length(),
      restUpperInv: legFrame(upper, X_AXIS, new THREE.Quaternion()).invert(),
      restLowerInv: legFrame(lower, X_AXIS, new THREE.Quaternion()).invert(),
      ikParentRest: new THREE.Vector3(pFoot.x, 0, pFoot.z),
    };
  });
  // metres per MMD unit, from the avatar's leg length (equivalent to a hips-height ratio)
  const unit = (legs[0].L1 + legs[0].L2 + legs[1].L1 + legs[1].L2) / 2 / MMD_LEG_LENGTH;
  const c0 = new THREE.Vector3(w0.x, Math.min(MMD_CENTER_HEIGHT * unit, w0.y), w0.z);
  const waistFromCenter = w0.clone().sub(c0);

  // T-pose -> A-pose offset of each arm, measured against the avatar's real rest arm direction
  const armOffset = {};
  for (const [, side] of SIDES) {
    armOffset[side] = new THREE.Quaternion();
    if (!has(side + 'UpperArm') || !has(side + 'LowerArm')) continue;
    const restDir = rest(side + 'LowerArm').sub(rest(side + 'UpperArm')).normalize();
    const angle = THREE.MathUtils.degToRad(aPoseDegrees);
    const aDir = new THREE.Vector3((side === 'left' ? 1 : -1) * Math.cos(angle), -Math.sin(angle), 0);
    armOffset[side].setFromUnitVectors(restDir, aDir);
  }

  // ---- tracks ---------------------------------------------------------------------------------
  const usedNames = new Set();
  const track = (...names) => {
    for (const name of names) {
      const keys = vmd.bones.get(name);
      if (keys) { usedNames.add(name); return new BoneTrack(keys); }
    }
    return null;
  };
  const T = {
    root: track('全ての親'), center: track('センター'), groove: track('グルーブ'), waist: track('腰'),
    lower: track('下半身'), upper: track('上半身'), upper2: track('上半身2', '上半身２'), upper3: track('上半身3', '上半身３'),
    neck: track('首'), head: track('頭'),
  };
  const anyFingerKeys = [...vmd.bones.keys()].some((name) => /指[０-３0-3]$/.test(name));
  const sides = SIDES.map(([jp, side], index) => ({
    jp, side, leg: legs[index], armOffset: armOffset[side],
    shoulderP: track(jp + '肩P', jp + '肩Ｐ'), shoulder: track(jp + '肩'),
    arm: track(jp + '腕'), armTwist: track(jp + '腕捩'), elbow: track(jp + 'ひじ'),
    wristTwist: track(jp + '手捩'), wrist: track(jp + '手首'),
    fingers: anyFingerKeys
      ? FINGERS.map(([joints, suffixes]) => joints.map((joint, k) => ({ track: track(jp + joint), bone: side + suffixes[k] })))
      : [],
    legFk: track(jp + '足'), kneeFk: track(jp + 'ひざ'), ankleFk: track(jp + '足首'),
    legIk: track(jp + '足ＩＫ', jp + '足IK'), toeIk: track(jp + 'つま先ＩＫ', jp + 'つま先IK'),
    ikParent: track(jp + '足IK親', jp + '足ＩＫ親'),
    ikName: vmd.bones.has(jp + '足ＩＫ') ? jp + '足ＩＫ' : jp + '足IK',
    ikFrames: 0,
  }));

  // IK on/off keys are a step function over time
  let ikCursor = 0;
  const ikEnabled = (name, frame) => {
    while (ikCursor < vmd.ikStates.length - 1 && vmd.ikStates[ikCursor + 1].frame <= frame) ikCursor++;
    const state = vmd.ikStates[ikCursor];
    return !state || state.frame > frame || state.ik[name] !== false;
  };

  // ---- which VRM bones get tracks ---------------------------------------------------------------
  const bones = ['hips', 'spine', 'chest', 'neck', 'head'];
  if (T.upper3) bones.push('upperChest');
  for (const s of sides) {
    bones.push(s.side + 'Shoulder', s.side + 'UpperArm', s.side + 'LowerArm', s.side + 'Hand',
      s.side + 'UpperLeg', s.side + 'LowerLeg', s.side + 'Foot');
    for (const chain of s.fingers) for (const joint of chain) bones.push(joint.bone);
  }
  const animated = bones.filter(has);
  const animatedSet = new Set(animated);
  const parentOf = {};
  for (const hb of animated) {
    let p = VRMHumanBoneParentMap[hb];
    while (p && !animatedSet.has(p)) p = VRMHumanBoneParentMap[p];
    parentOf[hb] = p ?? null;
  }
  const depth = (hb) => (parentOf[hb] ? depth(parentOf[hb]) + 1 : 0);
  animated.sort((a, b) => depth(a) - depth(b));

  // ---- bake -------------------------------------------------------------------------------------
  const frameCount = Math.max(2, vmd.lastFrame + 1);
  const times = new Float32Array(frameCount);
  const rot = Object.fromEntries(animated.map((hb) => [hb, new Float32Array(frameCount * 4)]));
  const hipsPos = new Float32Array(frameCount * 3);
  const world = Object.fromEntries(bones.map((hb) => [hb, new THREE.Quaternion()])); // VRM bone world rotations

  const Q = () => new THREE.Quaternion();
  const V = () => new THREE.Vector3();
  const q = { root: Q(), center: Q(), groove: Q(), waist: Q(), lower: Q(), upper: Q(), upper2: Q(), upper3: Q(), neck: Q(), head: Q() };
  const t = { root: V(), center: V(), groove: V(), unused: V() };
  const W = { root: Q(), center: Q(), groove: Q(), waist: Q(), chestTop: Q(), chain: Q(), ikParent: Q(), ik: Q(), legFk: Q() };
  const p = { root: V(), center: V(), groove: V(), waist: V(), hip: V(), ikParent: V(), ik: V() };
  const k = { a: Q(), b: Q(), c: Q(), v: V(), tv: V(), n: V(), m: V(), hint: V(), up: V(), thigh: V(), shin: V(), axis: V(), toe: V() };
  const sample = (tr, frame, pos, quat) => { if (tr) tr.sample(frame, pos, quat); else { pos.set(0, 0, 0); quat.identity(); } };
  let lowestAnkle = Infinity;
  let stretched = 0;

  for (let f = 0; f < frameCount; f++) {
    times[f] = f / FPS;

    // body: root -> centre -> groove -> waist -> { lower body, upper body ... }
    sample(T.root, f, t.root, q.root);
    sample(T.center, f, t.center, q.center);
    sample(T.groove, f, t.groove, q.groove);
    sample(T.waist, f, t.unused, q.waist);
    sample(T.lower, f, t.unused, q.lower);
    sample(T.upper, f, t.unused, q.upper);
    sample(T.upper2, f, t.unused, q.upper2);
    sample(T.upper3, f, t.unused, q.upper3);
    sample(T.neck, f, t.unused, q.neck);
    sample(T.head, f, t.unused, q.head);

    W.root.copy(q.root);
    p.root.copy(t.root).multiplyScalar(unit);
    W.center.copy(W.root).multiply(q.center);
    p.center.copy(t.center).multiplyScalar(unit).add(c0).applyQuaternion(W.root).add(p.root);
    W.groove.copy(W.center).multiply(q.groove);
    p.groove.copy(t.groove).multiplyScalar(unit).applyQuaternion(W.center).add(p.center);
    W.waist.copy(W.groove).multiply(q.waist);
    p.waist.copy(waistFromCenter).applyQuaternion(W.groove).add(p.groove); // = hips position

    world.hips.copy(W.waist).multiply(q.lower);
    world.spine.copy(W.waist).multiply(q.upper);
    world.chest.copy(world.spine).multiply(q.upper2);
    W.chestTop.copy(world.chest).multiply(q.upper3);
    if (world.upperChest) world.upperChest.copy(W.chestTop);
    world.neck.copy(W.chestTop).multiply(q.neck);
    world.head.copy(world.neck).multiply(q.head);

    for (const s of sides) {
      // ---- arm chain; twist bones fold into the bone they twist ----
      const offset = s.armOffset;
      sample(s.shoulderP, f, t.unused, k.a);
      sample(s.shoulder, f, t.unused, k.b);
      W.chain.copy(W.chestTop).multiply(k.a).multiply(k.b);
      world[s.side + 'Shoulder'].copy(W.chain);
      W.chain.multiply(k.a.invert()); // the shoulder-P rotation is cancelled again below the shoulder
      sample(s.arm, f, t.unused, k.a);
      sample(s.armTwist, f, t.unused, k.b);
      W.chain.multiply(k.a).multiply(k.b);
      world[s.side + 'UpperArm'].copy(W.chain).multiply(offset);
      sample(s.elbow, f, t.unused, k.a);
      sample(s.wristTwist, f, t.unused, k.b);
      W.chain.multiply(k.a).multiply(k.b);
      world[s.side + 'LowerArm'].copy(W.chain).multiply(offset);
      sample(s.wrist, f, t.unused, k.a);
      W.chain.multiply(k.a);
      world[s.side + 'Hand'].copy(W.chain).multiply(offset);
      for (const chain of s.fingers) {
        k.c.copy(W.chain);
        for (const joint of chain) {
          sample(joint.track, f, t.unused, k.a);
          k.c.multiply(k.a);
          world[joint.bone].copy(k.c).multiply(offset);
        }
      }

      // ---- leg ----
      const leg = s.leg;
      sample(s.legFk, f, t.unused, k.a);
      W.legFk.copy(world.hips).multiply(k.a);
      const upperLeg = world[s.side + 'UpperLeg'];
      const lowerLeg = world[s.side + 'LowerLeg'];
      const foot = world[s.side + 'Foot'];

      if (s.legIk && ikEnabled(s.ikName, f)) {
        s.ikFrames++;
        // IK target: root -> (IK parent) -> leg IK bone, which rests on the ankle
        sample(s.ikParent, f, k.tv, k.a);
        W.ikParent.copy(W.root).multiply(k.a);
        p.ikParent.copy(k.tv).multiplyScalar(unit).add(leg.ikParentRest).applyQuaternion(W.root).add(p.root);
        sample(s.legIk, f, k.tv, k.a);
        W.ik.copy(W.ikParent).multiply(k.a);
        p.ik.copy(k.tv).multiplyScalar(unit).add(leg.pFoot).sub(leg.ikParentRest).applyQuaternion(W.ikParent).add(p.ikParent);
        lowestAnkle = Math.min(lowestAnkle, p.ik.y - leg.pFoot.y);

        // two-bone solve from the hip joint to the target
        p.hip.copy(leg.pLeg).sub(w0).applyQuaternion(world.hips).add(p.waist);
        k.n.copy(p.ik).sub(p.hip);
        const reach = k.n.length();
        const d = THREE.MathUtils.clamp(reach, Math.abs(leg.L1 - leg.L2) + 1e-4, (leg.L1 + leg.L2) * 0.9999);
        if (reach > leg.L1 + leg.L2) stretched++;
        if (reach > 1e-6) k.n.multiplyScalar(1 / reach); else k.n.set(0, -1, 0);
        const cosA = THREE.MathUtils.clamp((leg.L1 * leg.L1 + d * d - leg.L2 * leg.L2) / (2 * leg.L1 * d), -1, 1);
        const sinA = Math.sqrt(1 - cosA * cosA);
        // the knee leans the way the leg's FK rotation faces (forward at rest, up for a high kick)
        k.up.copy(Y_AXIS).applyQuaternion(W.legFk);
        k.hint.copy(Z_AXIS).applyQuaternion(W.legFk).addScaledVector(k.up, 0.25);
        k.m.copy(k.hint).addScaledVector(k.n, -k.hint.dot(k.n));
        if (k.m.lengthSq() < 1e-8) k.m.copy(k.up).addScaledVector(k.n, -k.up.dot(k.n));
        k.m.normalize();
        k.thigh.copy(k.n).multiplyScalar(cosA).addScaledVector(k.m, sinA);
        k.shin.copy(k.n).multiplyScalar(d).addScaledVector(k.thigh, -leg.L1).normalize();
        k.axis.crossVectors(k.m, k.n).normalize();
        legFrame(k.thigh, k.axis, upperLeg).multiply(leg.restUpperInv);
        legFrame(k.shin, k.axis, lowerLeg).multiply(leg.restLowerInv);

        // foot: orientation of the IK bone, pitched by the toe IK bone's offset
        sample(s.toeIk, f, k.tv, k.a);
        k.toe.copy(leg.toeDir).multiplyScalar(MMD_TOE_LENGTH * unit).addScaledVector(k.tv, unit).normalize();
        foot.copy(W.ik).multiply(k.b.setFromUnitVectors(leg.toeDir, k.toe));
      } else {
        upperLeg.copy(W.legFk);
        sample(s.kneeFk, f, t.unused, k.a);
        lowerLeg.copy(upperLeg).multiply(k.a);
        sample(s.ankleFk, f, t.unused, k.a);
        foot.copy(lowerLeg).multiply(k.a);
      }
    }

    // world rotations -> rotations local to the VRM humanoid parent
    for (const hb of animated) {
      const local = parentOf[hb] ? k.a.copy(world[parentOf[hb]]).invert().multiply(world[hb]) : k.a.copy(world[hb]);
      local.normalize().toArray(rot[hb], f * 4);
    }
    k.v.copy(p.waist).sub(w0).add(hipsRestLocal).toArray(hipsPos, f * 3);
  }

  // ---- mouth and blink morphs -> VRM expressions ------------------------------------------------
  const expressions = [];
  const usedMorphs = [];
  for (const [morph, name] of Object.entries(MORPH_TO_EXPRESSION)) {
    const keys = vmd.morphs.get(morph);
    if (!keys || !keys.some((key) => key.weight > 0.01)) continue;
    usedMorphs.push(morph);
    expressions.push({
      name,
      times: Float32Array.from(keys, (key) => key.frame / FPS),
      values: Float32Array.from(keys, (key) => THREE.MathUtils.clamp(key.weight, 0, 1)),
    });
  }

  const ikFrames = sides.reduce((sum, s) => sum + s.ikFrames, 0);
  return {
    bones: animated, times, rot, hipsPos, expressions,
    info: {
      format: 'vmd',
      modelName: vmd.modelName,
      boneKeys: vmd.boneKeyCount,
      lastFrame: vmd.lastFrame,
      usedMmdBones: [...usedNames],
      ignoredMmdBones: [...vmd.bones.keys()].filter((name) => !usedNames.has(name)),
      usedMorphs,
      legs: ikFrames === 0 ? 'fk' : ikFrames === frameCount * 2 ? 'ik' : 'ik+fk',
      ikOverstretchedFrames: stretched,
      lowestAnkleOffset: Number.isFinite(lowestAnkle) ? +lowestAnkle.toFixed(4) : null,
      metresPerMmdUnit: +unit.toFixed(5),
      aPoseDegrees,
    },
  };
}
