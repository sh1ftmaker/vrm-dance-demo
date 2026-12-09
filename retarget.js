// Retargets a skeletal animation (FBX, GLB or BVH motion capture) onto a VRM's
// normalized humanoid rig and returns a THREE.AnimationClip that an AnimationMixer rooted at
// vrm.scene can play.
//
// Method (same idea as three-vrm's Mixamo example, generalised):
//   * source bones are matched to VRM humanoid bones by name;
//   * for each frame, every bone's world rotation is expressed as a delta from the source rest
//     pose, re-based into the VRM's axes (the source may face any horizontal direction), and
//     turned into a local rotation relative to its VRM humanoid parent;
//   * the hips translation is scaled by the ratio of hips heights;
//   * a small vertical correction keeps the lowest foot at the height it has in the source,
//     and the last moments of the clip are blended into the first frame so it loops cleanly.
//
// Nothing here depends on the VRM's node names, so the avatar file can be swapped freely.
//
// Motion-capture files (.bvh) rarely rest in the VRM's T-pose: legs are splayed, or the rest pose
// is not a pose at all (bones laid out along one axis). For those the "align" mode measures the
// bone directions of a reference pose (the rest pose when it is usable, otherwise the most neutral
// frame of the clip) and works out how far each avatar bone is from its T-pose there, so the
// result does not depend on the source skeleton's conventions.
//
// MikuMikuDance .vmd motions take a different route (vmd.js) and share only the last step,
// finishClip, which turns baked per-frame rotations into the looping clip.

import * as THREE from 'three';
import { FBXLoader } from './vendor/FBXLoader.js';
import { GLTFLoader } from './vendor/GLTFLoader.js';
import { BVHLoader } from './vendor/BVHLoader.js';
import { VRMHumanBoneParentMap } from './vendor/three-vrm.module.js';
import { bakeVmd, parseVmd } from './vmd.js';

const CENTER_PARTS = {
  hips: 'hips', pelvis: 'hips',
  spine: 'spine', chest: 'chest', upperchest: 'upperChest',
  spine1: 'chest', spine2: 'upperChest',
  neck: 'neck', head: 'head',
};

const SIDE_PARTS = {
  shoulder: 'Shoulder', clavicle: 'Shoulder',
  upperarm: 'UpperArm', arm: 'UpperArm',
  lowerarm: 'LowerArm', forearm: 'LowerArm',
  hand: 'Hand',
  upperleg: 'UpperLeg', upleg: 'UpperLeg', thigh: 'UpperLeg',
  lowerleg: 'LowerLeg', leg: 'LowerLeg', calf: 'LowerLeg',
  foot: 'Foot',
  toebase: 'Toes', toes: 'Toes', toe: 'Toes',
  thumb1: 'ThumbMetacarpal', thumb2: 'ThumbProximal', thumb3: 'ThumbDistal',
  thumbmetacarpal: 'ThumbMetacarpal', thumbproximal: 'ThumbProximal', thumbdistal: 'ThumbDistal',
};
for (const finger of ['Index', 'Middle', 'Ring', 'Little']) {
  const key = finger.toLowerCase();
  SIDE_PARTS[key + '1'] = finger + 'Proximal';
  SIDE_PARTS[key + '2'] = finger + 'Intermediate';
  SIDE_PARTS[key + '3'] = finger + 'Distal';
  SIDE_PARTS[key + 'proximal'] = finger + 'Proximal';
  SIDE_PARTS[key + 'intermediate'] = finger + 'Intermediate';
  SIDE_PARTS[key + 'distal'] = finger + 'Distal';
}
SIDE_PARTS.pinky1 = 'LittleProximal';
SIDE_PARTS.pinky2 = 'LittleIntermediate';
SIDE_PARTS.pinky3 = 'LittleDistal';

/** Maps a source bone name (VRoid "J_Bip_L_UpperArm", Mixamo "mixamorig:LeftArm", or a plain
 *  VRM humanoid name) to a VRM humanoid bone name, or null. */
export function humanBoneFromName(rawName) {
  if (!rawName) return null;
  let name = rawName.replace(/^.*[:|]/, '');
  name = name.replace(/^mixamorig\d*_?/i, '').replace(/^J_(Bip|Adj|Sec)_/i, '');

  let side = null;
  let part = name;
  let m;
  if ((m = /^([LRC])_(.+)$/.exec(name))) {
    side = m[1] === 'C' ? null : m[1];
    part = m[2];
  } else if ((m = /^(left|right)[_ ]?(.+)$/i.exec(name))) {
    side = m[1][0].toUpperCase();
    part = m[2];
  } else if ((m = /^(.+)[._]([LR])$/.exec(name))) {
    side = m[2];
    part = m[1];
  }
  part = part.toLowerCase().replace(/[^a-z0-9]/g, '');
  if (part.startsWith('hand') && part.length > 4) part = part.slice(4); // Mixamo "HandThumb1"

  if (side) {
    const suffix = SIDE_PARTS[part];
    return suffix ? (side === 'L' ? 'left' : 'right') + suffix : null;
  }
  return CENTER_PARTS[part] ?? null;
}

/** Fetches a file, revalidating with the server so a replaced file is never served stale. */
export async function fetchBuffer(url, onProgress) {
  const response = await fetch(url, { cache: 'no-cache' });
  if (!response.ok) throw new Error(`${response.status} ${response.statusText}: ${url}`);
  const total = Number(response.headers.get('content-length')) || 0;
  if (!response.body || !total || !onProgress) return response.arrayBuffer();
  const reader = response.body.getReader();
  const chunks = [];
  let loaded = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    loaded += value.length;
    onProgress(Math.min(1, loaded / total));
  }
  const bytes = new Uint8Array(loaded);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length; }
  return bytes.buffer;
}

/** 'fbx' | 'glb' | 'bvh' | 'vmd' | null, from a file name or URL. */
export function motionFormat(nameOrUrl) {
  const path = String(nameOrUrl).split(/[?#]/)[0].toLowerCase();
  if (path.endsWith('.fbx')) return 'fbx';
  if (path.endsWith('.glb') || path.endsWith('.gltf')) return 'glb';
  if (path.endsWith('.vmd')) return 'vmd';
  if (path.endsWith('.bvh')) return 'bvh';
  return null;
}

async function loadSkeletalSource(format, data, base) {
  if (format === 'fbx') {
    const root = new FBXLoader().parse(data, base);
    return { root, clips: root.animations ?? [] };
  }
  if (format === 'bvh') {
    const { skeleton, clip } = new BVHLoader().parse(new TextDecoder().decode(data));
    // The loader adds a joint's position channels to its OFFSET. Files written by MotionBuilder
    // and the like store the whole local translation in those channels, which doubles every
    // bone. Tell the two apart by whether the first key repeats the offset, and undo it.
    const byName = new Map(skeleton.bones.map((bone) => [bone.name, bone]));
    const positions = clip.tracks.filter((track) => track.name.endsWith('.position'));
    const offsetOf = (track) => byName.get(track.name.slice(0, -'.position'.length)).position;
    let whole = 0;
    let delta = 0;
    for (const track of positions) {
      const offset = offsetOf(track);
      const length = offset.length();
      if (length < 1e-6) continue;
      const [x, y, z] = track.values;
      if (Math.hypot(x - 2 * offset.x, y - 2 * offset.y, z - 2 * offset.z) < 0.2 * length) whole++;
      else if (Math.hypot(x - offset.x, y - offset.y, z - offset.z) < 0.2 * length) delta++;
    }
    if (whole > delta) {
      for (const track of positions) {
        const offset = offsetOf(track);
        for (let i = 0; i < track.values.length; i += 3) {
          track.values[i] -= offset.x; track.values[i + 1] -= offset.y; track.values[i + 2] -= offset.z;
        }
      }
    }
    return { root: skeleton.bones[0], clips: [clip] };
  }
  const gltf = await new GLTFLoader().parseAsync(data, base);
  return { root: gltf.scene, clips: gltf.animations ?? [] };
}

// Limb bones whose direction (towards the named child) is matched in the reference pose.
const LIMB_NEXT = {};
for (const side of ['left', 'right']) {
  LIMB_NEXT[side + 'UpperArm'] = side + 'LowerArm';
  LIMB_NEXT[side + 'LowerArm'] = side + 'Hand';
  LIMB_NEXT[side + 'UpperLeg'] = side + 'LowerLeg';
  LIMB_NEXT[side + 'LowerLeg'] = side + 'Foot';
  LIMB_NEXT[side + 'Foot'] = side + 'Toes';
}

// [from, to, +1 up / -1 down, weight]: what "standing calmly, arms at the sides" looks like.
const NEUTRAL_SEGMENTS = [['hips', 'neck', 1, 3], ['hips', 'head', 1, 3]];
for (const side of ['left', 'right']) {
  NEUTRAL_SEGMENTS.push(
    [side + 'UpperLeg', side + 'LowerLeg', -1, 2], [side + 'LowerLeg', side + 'Foot', -1, 2],
    [side + 'UpperArm', side + 'LowerArm', -1, 1], [side + 'LowerArm', side + 'Hand', -1, 1],
  );
}

/** Is this a standing pose at all (spine one way, legs the other)? */
function looksUpright(pos) {
  const top = pos.head ?? pos.neck ?? pos.upperChest ?? pos.chest ?? pos.spine;
  const thigh = pos.leftUpperLeg ?? pos.rightUpperLeg;
  const foot = pos.leftFoot ?? pos.rightFoot ?? pos.leftLowerLeg ?? pos.rightLowerLeg;
  if (!top || !thigh || !foot) return true;
  const spine = top.clone().sub(pos.hips).normalize();
  return spine.dot(foot.clone().sub(thigh).normalize()) < -0.7;
}

const smoothstep = (x) => { const t = Math.min(1, Math.max(0, x)); return t * t * (3 - 2 * t); };

/**
 * Loads a motion and retargets it onto `vrm`.
 * @param {string|null} url motion file (.fbx / .glb / .vmd); ignored when `options.data` is given
 * @param {import('./vendor/three-vrm.module.js').VRM} vrm
 * @param {{fps?: number, loopBlend?: number, name?: string, format?: string, data?: ArrayBuffer, aPoseDegrees?: number,
 *          start?: number, end?: number, align?: boolean, center?: boolean, face?: boolean}} [options]
 *        `start` / `end` cut a span (seconds) out of the source clip; `align` turns the reference-pose
 *        alignment on or off (default: on for .bvh); `center` puts the middle of the path the dancer
 *        travels over the avatar's rest position, and `face` turns the dance so the dancer faces the
 *        viewer on average (both default to on for .bvh).
 * @returns {Promise<THREE.AnimationClip>} clip with `userData.retarget` diagnostics
 */
export async function loadMotionClip(url, vrm, options = {}) {
  const { fps = 30, loopBlend = 0.6, name = 'dance' } = options;
  const absolute = url ? new URL(url, location.href) : null;
  const format = options.format ?? (absolute ? motionFormat(absolute.pathname) : null);
  if (!format) throw new Error('Unsupported motion file type (use .fbx, .glb, .bvh or .vmd).');
  const data = options.data ?? await fetchBuffer(absolute.href);

  if (format === 'vmd') {
    const baked = bakeVmd(parseVmd(data), vrm, { aPoseDegrees: options.aPoseDegrees });
    return finishClip({ name, vrm, fps: 30, loopBlend, ...baked });
  }

  const { root: src, clips } = await loadSkeletalSource(format, data, absolute ? new URL('./', absolute).href : '');
  if (!clips.length) throw new Error('The motion file contains no animation.');
  const srcClip = clips.reduce((a, b) => (b.duration > a.duration ? b : a));

  // ---- match bones --------------------------------------------------------------------------
  const srcBones = {};
  src.traverse((o) => {
    const hb = humanBoneFromName(o.name);
    if (hb && !srcBones[hb]) srcBones[hb] = o;
  });
  const humanoid = vrm.humanoid;
  let bones = Object.keys(srcBones).filter((hb) => humanoid.getNormalizedBoneNode(hb));
  if (!bones.includes('hips')) throw new Error('Could not match a hips bone between motion and avatar.');
  // A body-only capture (no fingers, or one stub joint per hand) gets a relaxed hand instead.
  const isFinger = (hb) => /(Thumb|Index|Middle|Ring|Little)/.test(hb);
  const relaxHands = bones.filter(isFinger).length < 12;
  if (relaxHands) bones = bones.filter((hb) => !isFinger(hb));
  const used = new Set(bones);
  const parentOf = {};
  for (const hb of bones) {
    let p = VRMHumanBoneParentMap[hb];
    while (p && !used.has(p)) p = VRMHumanBoneParentMap[p];
    parentOf[hb] = p ?? null;
  }
  // parents before children
  const depth = (hb) => (parentOf[hb] ? depth(parentOf[hb]) + 1 : 0);
  bones.sort((a, b) => depth(a) - depth(b));

  // ---- evaluating the source clip -----------------------------------------------------------
  const bindings = [];
  for (const track of srcClip.tracks) {
    const parsed = THREE.PropertyBinding.parseTrackName(track.name);
    const target = THREE.PropertyBinding.findNode(src, parsed.nodeName);
    if (!target || !['quaternion', 'position', 'scale'].includes(parsed.propertyName)) continue;
    bindings.push({ target, prop: parsed.propertyName, interpolant: track.createInterpolant() });
  }
  const evaluate = (t) => {
    for (const b of bindings) b.target[b.prop].fromArray(b.interpolant.evaluate(t));
    src.updateMatrixWorld(true);
  };
  const clipStart = THREE.MathUtils.clamp(options.start ?? 0, 0, srcClip.duration);
  const clipEnd = THREE.MathUtils.clamp(options.end ?? srcClip.duration, clipStart, srcClip.duration);
  if (clipEnd - clipStart < 2 / fps) throw new Error('The chosen span of the motion is empty.');

  // ---- reference pose -----------------------------------------------------------------------
  const align = options.align ?? format === 'bvh';
  const center = options.center ?? format === 'bvh';
  const face = options.face ?? format === 'bvh';
  const restQInv = {};
  const restPos = {};
  const measure = () => {
    for (const hb of bones) {
      restQInv[hb] = srcBones[hb].getWorldQuaternion(new THREE.Quaternion()).invert();
      restPos[hb] = srcBones[hb].getWorldPosition(new THREE.Vector3());
    }
  };
  const q = new THREE.Quaternion();
  const v = new THREE.Vector3();
  const v2 = new THREE.Vector3();
  src.updateMatrixWorld(true);
  measure();
  let referenceTime = null; // null: the file's own rest pose
  if (align && !looksUpright(restPos)) {
    // the rest pose is not a pose: take the calmest standing moment of the clip instead
    let bestScore = Infinity;
    const step = Math.max(1 / fps, (clipEnd - clipStart) / 900);
    for (let t = clipStart; t <= clipEnd; t += step) {
      evaluate(t);
      let score = 0;
      for (const [a, b, sign, weight] of NEUTRAL_SEGMENTS) {
        if (!used.has(a) || !used.has(b)) continue;
        srcBones[b].getWorldPosition(v).sub(srcBones[a].getWorldPosition(v2)).normalize();
        score += weight * (1 - sign * v.y);
      }
      if (score < bestScore) { bestScore = score; referenceTime = t; }
    }
    evaluate(referenceTime);
    measure();
  }

  // Source axes: which way is the character's left / up / forward in the file's world space?
  const pair = ['UpperLeg', 'UpperArm', 'Shoulder'].find((s) => restPos['left' + s] && restPos['right' + s]);
  const topBone = ['head', 'neck', 'upperChest', 'chest', 'spine'].find((b) => restPos[b]);
  const left = new THREE.Vector3(1, 0, 0);
  const up = new THREE.Vector3(0, 1, 0);
  if (pair) left.subVectors(restPos['left' + pair], restPos['right' + pair]);
  if (topBone && referenceTime === null) {
    const guess = new THREE.Vector3().subVectors(restPos[topBone], restPos.hips).normalize();
    if (guess.y < 0.9) up.copy(guess); // not a Y-up file: trust the spine direction
  }
  left.addScaledVector(up, -left.dot(up)).normalize();
  const forward = new THREE.Vector3().crossVectors(left, up).normalize();
  // toVrm maps source-world directions onto the VRM's (+X left, +Y up, +Z forward).
  const toVrm = new THREE.Quaternion()
    .setFromRotationMatrix(new THREE.Matrix4().makeBasis(left, up, forward))
    .invert();
  const toVrmInv = toVrm.clone().invert();

  // ---- avatar rest measurements -------------------------------------------------------------
  humanoid.resetNormalizedPose();
  vrm.scene.updateMatrixWorld(true);
  const node = Object.fromEntries(bones.map((hb) => [hb, humanoid.getNormalizedBoneNode(hb)]));
  const floorY = vrm.scene.getWorldPosition(new THREE.Vector3()).y;
  const worldY = (n) => n.getWorldPosition(new THREE.Vector3()).y;
  const vrmHipsRestLocal = node.hips.position.clone();
  const vrmHipsHeight = worldY(node.hips) - floorY;
  const srcOrigin = src.getWorldPosition(new THREE.Vector3());
  const srcHipsHeight = restPos.hips.clone().sub(srcOrigin).dot(up);
  // avatar rest positions in the space the normalized hips live in (the VRM's own axes)
  const vrmPos = Object.fromEntries(bones.map((hb) => [hb, node.hips.parent.worldToLocal(node[hb].getWorldPosition(new THREE.Vector3()))]));

  // Hips-height ratio. Measured above the ankles when both rigs have them, so the result does
  // not depend on where the source file puts its origin.
  let scale = vrmHipsHeight / srcHipsHeight;
  const ankle = ['leftFoot', 'rightFoot'].filter((b) => used.has(b));
  if (align) {
    // leg bone lengths: they do not depend on the pose the reference happens to be in
    let vrmLeg = 0;
    let srcLeg = 0;
    for (const side of ['left', 'right']) {
      const chain = [side + 'UpperLeg', side + 'LowerLeg', side + 'Foot'];
      if (!chain.every((b) => used.has(b))) continue;
      for (let k = 0; k < 2; k++) {
        vrmLeg += vrmPos[chain[k]].distanceTo(vrmPos[chain[k + 1]]);
        srcLeg += restPos[chain[k]].distanceTo(restPos[chain[k + 1]]);
      }
    }
    if (vrmLeg > 1e-4 && srcLeg > 1e-4) scale = vrmLeg / srcLeg;
  } else if (ankle.length) {
    const vrmLeg = vrmHipsHeight - ankle.reduce((s, b) => s + worldY(node[b]) - floorY, 0) / ankle.length;
    const srcLeg = ankle.reduce((s, b) => s + restPos.hips.clone().sub(restPos[b]).dot(up), 0) / ankle.length;
    if (vrmLeg > 1e-4 && srcLeg > 1e-4) scale = vrmLeg / srcLeg;
  }
  if (!Number.isFinite(scale) || scale <= 0) scale = 1;

  const contactBones = ['leftFoot', 'rightFoot', 'leftToes', 'rightToes'].filter((b) => used.has(b));
  const vrmContactRestY = Object.fromEntries(contactBones.map((b) => [b, worldY(node[b])]));

  // ---- how far is the avatar from its T-pose in the reference pose? -------------------------
  // (identity everywhere unless aligning; then: the pelvis from the hips-neck line and the hip
  // joints, each limb bone swung onto the source bone's direction, everything else following
  // its parent)
  const refDelta = Object.fromEntries(bones.map((hb) => [hb, new THREE.Quaternion()]));
  if (align) {
    const srcDir = (a, b) => new THREE.Vector3().subVectors(restPos[b], restPos[a]).applyQuaternion(toVrm);
    const vrmDir = (a, b) => new THREE.Vector3().subVectors(vrmPos[b], vrmPos[a]);
    const frame = (upward, leftward) => {
      const y = upward.normalize();
      const x = leftward.addScaledVector(y, -leftward.dot(y)).normalize();
      return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, new THREE.Vector3().crossVectors(x, y)));
    };
    const top = ['neck', 'upperChest', 'chest', 'head', 'spine'].find((b) => used.has(b));
    if (top && used.has('leftUpperLeg') && used.has('rightUpperLeg')) {
      refDelta.hips.copy(frame(srcDir('hips', top), srcDir('rightUpperLeg', 'leftUpperLeg')))
        .multiply(frame(vrmDir('hips', top), vrmDir('rightUpperLeg', 'leftUpperLeg')).invert());
    }
    for (const hb of bones) {
      if (hb === 'hips') continue;
      const base = parentOf[hb] ? refDelta[parentOf[hb]] : refDelta.hips;
      refDelta[hb].copy(base);
      const next = LIMB_NEXT[hb];
      if (!next || !used.has(next)) continue;
      const from = vrmDir(hb, next).applyQuaternion(base);
      const to = srcDir(hb, next);
      if (from.length() < 1e-5 || to.length() < 1e-5 * Math.max(1, srcHipsHeight)) continue;
      refDelta[hb].premultiply(q.setFromUnitVectors(from.normalize(), to.normalize()));
    }
  }

  // ---- evaluate the source clip frame by frame ----------------------------------------------
  const frameCount = Math.max(2, Math.round((clipEnd - clipStart) * fps) + 1);
  const times = new Float32Array(frameCount);
  const rot = Object.fromEntries(bones.map((hb) => [hb, new Float32Array(frameCount * 4)]));
  const hipsPos = new Float32Array(frameCount * 3);
  const srcHeight = Object.fromEntries(contactBones.map((b) => [b, new Float32Array(frameCount)])); // source units, along up
  const srcLow = new Float32Array(frameCount); // lowest foot point above its standing height (source units)
  const vrmLow = new Float32Array(frameCount);

  const worldDelta = Object.fromEntries(bones.map((hb) => [hb, new THREE.Quaternion()]));

  for (let i = 0; i < frameCount; i++) {
    times[i] = i / fps;
    evaluate(Math.min(clipStart + i / fps, clipEnd));

    for (const hb of bones) {
      // world-space rotation away from the reference pose, re-based into VRM axes
      srcBones[hb].getWorldQuaternion(q).multiply(restQInv[hb]);
      worldDelta[hb].copy(toVrm).multiply(q).multiply(toVrmInv).multiply(refDelta[hb]);
      const local = parentOf[hb]
        ? q.copy(worldDelta[parentOf[hb]]).invert().multiply(worldDelta[hb])
        : q.copy(worldDelta[hb]);
      local.normalize().toArray(rot[hb], i * 4);
      node[hb].quaternion.copy(local);
    }

    srcBones.hips.getWorldPosition(v).sub(restPos.hips).applyQuaternion(toVrm).multiplyScalar(scale).add(vrmHipsRestLocal);
    v.toArray(hipsPos, i * 3);
    node.hips.position.copy(v);

    if (contactBones.length) {
      let vLow = Infinity;
      node.hips.updateWorldMatrix(true, true);
      for (const b of contactBones) {
        srcHeight[b][i] = srcBones[b].getWorldPosition(v).dot(up);
        vLow = Math.min(vLow, worldY(node[b]) - vrmContactRestY[b]);
      }
      vrmLow[i] = vLow;
    }
  }
  humanoid.resetNormalizedPose();

  // Standing height of each contact bone in the source: its height in the rest pose, or, when
  // aligning (the reference pose need not stand on the floor), the height it keeps returning to.
  for (const kind of ['Foot', 'Toes']) {
    const sides = ['left' + kind, 'right' + kind].filter((b) => used.has(b));
    let standing = Infinity;
    for (const b of sides) standing = Math.min(standing, Float32Array.from(srcHeight[b]).sort()[Math.floor(frameCount * 0.02)]);
    for (const b of sides) srcHeight[b].base = align ? standing : restPos[b].dot(up);
  }
  for (let i = 0; i < frameCount; i++) {
    let low = Infinity;
    for (const b of contactBones) low = Math.min(low, srcHeight[b][i] - srcHeight[b].base);
    srcLow[i] = contactBones.length ? low : 0;
  }

  // ---- keep the feet where the source has them ----------------------------------------------
  // (differences in leg proportions would otherwise sink or float the avatar)
  const limit = align ? Infinity : vrmHipsHeight * 0.2;
  const correction = new Float32Array(frameCount);
  for (let i = 0; i < frameCount; i++) {
    correction[i] = Math.min(limit, Math.max(-limit, srcLow[i] * scale - vrmLow[i]));
  }
  let maxCorrection = 0;
  let minFoot = Infinity;
  let maxFoot = -Infinity;
  const halfWindow = 3;
  for (let i = 0; i < frameCount; i++) {
    let sum = 0;
    let n = 0;
    for (let k = Math.max(0, i - halfWindow); k <= Math.min(frameCount - 1, i + halfWindow); k++) { sum += correction[k]; n++; }
    const c = contactBones.length ? sum / n : 0;
    hipsPos[i * 3 + 1] += c;
    maxCorrection = Math.max(maxCorrection, Math.abs(c));
    minFoot = Math.min(minFoot, vrmLow[i] + c);
    maxFoot = Math.max(maxFoot, vrmLow[i] + c);
  }

  let turned = 0;
  if (face) { // turn the whole dance so that, on average, the dancer faces the viewer (+Z)
    let x = 0;
    let z = 0;
    for (let i = 0; i < frameCount; i++) {
      v.set(0, 0, 1).applyQuaternion(q.fromArray(rot.hips, i * 4));
      x += v.x;
      z += v.z;
    }
    if (Math.hypot(x, z) / frameCount > 0.2) { // a dance that spins evenly has no front
      turned = -Math.atan2(x, z);
      const turn = new THREE.Quaternion().setFromAxisAngle(v2.set(0, 1, 0), turned);
      for (let i = 0; i < frameCount; i++) {
        q.fromArray(rot.hips, i * 4).premultiply(turn).toArray(rot.hips, i * 4);
        v.fromArray(hipsPos, i * 3).sub(vrmHipsRestLocal).applyQuaternion(turn).add(vrmHipsRestLocal).toArray(hipsPos, i * 3);
      }
    }
  }

  if (center) { // the middle of the travelled path goes over the avatar's rest position
    const lo = [Infinity, Infinity];
    const hi = [-Infinity, -Infinity];
    for (let i = 0; i < frameCount; i++) {
      for (let a = 0; a < 2; a++) {
        lo[a] = Math.min(lo[a], hipsPos[i * 3 + a * 2]);
        hi[a] = Math.max(hi[a], hipsPos[i * 3 + a * 2]);
      }
    }
    const shift = [vrmHipsRestLocal.x - (lo[0] + hi[0]) / 2, vrmHipsRestLocal.z - (lo[1] + hi[1]) / 2];
    for (let i = 0; i < frameCount; i++) { hipsPos[i * 3] += shift[0]; hipsPos[i * 3 + 2] += shift[1]; }
  }

  if (relaxHands) { // constant, slightly curled fingers
    for (const side of ['left', 'right']) {
      const sign = side === 'left' ? -1 : 1; // curl towards the palm, which faces down in the T-pose
      for (const finger of ['Index', 'Middle', 'Ring', 'Little']) {
        for (const [segment, degrees] of [['Proximal', 20], ['Intermediate', 24], ['Distal', 14]]) {
          const hb = side + finger + segment;
          if (!humanoid.getNormalizedBoneNode(hb)) continue;
          q.setFromAxisAngle(v.set(0, 0, 1), sign * THREE.MathUtils.degToRad(degrees + (finger === 'Little' ? 6 : finger === 'Index' ? -6 : 0)));
          const values = new Float32Array(frameCount * 4);
          for (let i = 0; i < frameCount; i++) q.toArray(values, i * 4);
          rot[hb] = values;
          bones.push(hb);
        }
      }
    }
  }

  return finishClip({
    name, vrm, fps, loopBlend, bones, times, rot, hipsPos,
    info: {
      format,
      sourceClip: srcClip.name,
      sourceDuration: srcClip.duration,
      span: [+clipStart.toFixed(3), +clipEnd.toFixed(3)],
      align,
      referenceTime: referenceTime === null ? 'rest pose' : +referenceTime.toFixed(3),
      relaxedHands: relaxHands,
      turnedDegrees: +THREE.MathUtils.radToDeg(turned).toFixed(1),
      unmatchedAvatarBones: Object.keys(humanoid.humanBones).filter((hb) => !used.has(hb)),
      sourceForward: forward.toArray().map((x) => +x.toFixed(3)),
      sourceUp: up.toArray().map((x) => +x.toFixed(3)),
      hipsScale: +scale.toFixed(4),
      sourceHipsHeight: +srcHipsHeight.toFixed(4),
      avatarHipsHeight: +vrmHipsHeight.toFixed(4),
      maxFloorCorrection: +maxCorrection.toFixed(4),
      lowestFootOffset: +minFoot.toFixed(4),
      highestLowFootOffset: +maxFoot.toFixed(4),
    },
  });
}

/**
 * Turns baked per-frame data into a looping AnimationClip on the VRM's normalized bones.
 * `rot[bone]` holds local quaternions (4 floats per frame), `hipsPos` the hips' local position
 * (3 floats per frame); `expressions` is an optional list of { name, times, values } weight
 * tracks for VRM expressions.
 */
export function finishClip({ name, vrm, fps, loopBlend, bones, times, rot, hipsPos, expressions = [], info = {} }) {
  const humanoid = vrm.humanoid;
  const frameCount = times.length;
  const node = Object.fromEntries(bones.map((hb) => [hb, humanoid.getNormalizedBoneNode(hb)]));
  const q = new THREE.Quaternion();

  // ---- make it loop: ease the tail of the clip into the first frame --------------------------
  const blendFrames = Math.min(Math.round(loopBlend * fps), Math.floor(frameCount / 4));
  const q0 = new THREE.Quaternion();
  for (let k = 0; k < blendFrames; k++) {
    const i = frameCount - blendFrames + k;
    const w = smoothstep((k + 1) / blendFrames);
    for (const hb of bones) {
      q0.fromArray(rot[hb], 0);
      q.fromArray(rot[hb], i * 4).slerp(q0, w).toArray(rot[hb], i * 4);
    }
    for (let a = 0; a < 3; a++) hipsPos[i * 3 + a] += (hipsPos[a] - hipsPos[i * 3 + a]) * w;
  }

  // ---- build the clip (tracks address the normalized bones by uuid) --------------------------
  const tracks = [];
  for (const hb of bones) {
    const values = rot[hb];
    for (let i = 1; i < frameCount; i++) { // keep neighbouring keys in the same hemisphere
      const a = (i - 1) * 4;
      const b = i * 4;
      if (values[a] * values[b] + values[a + 1] * values[b + 1] + values[a + 2] * values[b + 2] + values[a + 3] * values[b + 3] < 0) {
        values[b] *= -1; values[b + 1] *= -1; values[b + 2] *= -1; values[b + 3] *= -1;
      }
    }
    tracks.push(new THREE.QuaternionKeyframeTrack(`${node[hb].uuid}.quaternion`, times, values));
  }
  tracks.push(new THREE.VectorKeyframeTrack(`${node.hips.uuid}.position`, times, hipsPos));

  const drivenExpressions = [];
  for (const expression of expressions) {
    const trackName = vrm.expressionManager?.getExpressionTrackName(expression.name);
    if (!trackName) continue;
    tracks.push(new THREE.NumberKeyframeTrack(trackName, expression.times, expression.values));
    drivenExpressions.push(expression.name);
  }

  const restX = node.hips.position.x;
  const restZ = node.hips.position.z;
  let travel = 0;
  for (let i = 0; i < frameCount; i++) {
    travel = Math.max(travel, Math.hypot(hipsPos[i * 3] - restX, hipsPos[i * 3 + 2] - restZ));
  }

  const clip = new THREE.AnimationClip(name, (frameCount - 1) / fps, tracks);
  clip.userData = {
    drivenExpressions,
    retarget: { ...info, frames: frameCount, mappedBones: bones.length, maxHorizontalTravel: +travel.toFixed(3) },
  };
  return clip;
}
