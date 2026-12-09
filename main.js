// Dance demo: loads a VRM avatar, retargets a dance clip onto it and plays it on a stage.
//
// Characters: characters.json. Dances: motion/manifest.json (.fbx / .glb / .bvh skeletal clips or
// MikuMikuDance .vmd). Anything dropped onto the page or picked with "Open…" joins in for the
// session: a .vrm becomes the dancer, a motion file a dance, an audio file the song.
//
// URL parameters (the page keeps them up to date, so the address can be shared):
//   ?character=<id>     which entry of characters.json to start with
//   ?hair=<id>          which hair style of that character (when it lists several)
//   ?dance=<id>         which entry of motion/manifest.json to start with
//   ?stage=<id>         background (see stages.js)
//   ?expression=<name>  facial expression to hold
//   ?vrm=<url>          load this avatar instead of the listed characters
//   ?motion=<url>       play this motion file instead of the manifest
//   ?apose=<degrees>    arm angle of the A-pose a .vmd was authored on (default 37)
//   ?audioOffset=<s>    seconds by which a dropped song leads the motion (default 0)

import * as THREE from 'three';
import { GLTFLoader } from './vendor/GLTFLoader.js';
import { OrbitControls } from './vendor/OrbitControls.js';
import { VRMLoaderPlugin, VRMUtils } from './vendor/three-vrm.module.js';
import { fetchBuffer, loadMotionClip, motionFormat } from './retarget.js';
import { STAGES, createStage } from './stages.js';
import { TRACKS, createMusic } from './music.js';

const params = new URLSearchParams(location.search);
const A_POSE = params.has('apose') ? Number(params.get('apose')) : undefined;
const DROPPED_AUDIO_OFFSET = Number(params.get('audioOffset')) || 0;
const DEFAULT_BPM = 120; // tempo of the stage lights for a dance that does not state one

const $ = (id) => document.getElementById(id);
const ui = {
  bar: $('bar'), play: $('play'), restart: $('restart'), seek: $('seek'), time: $('time'),
  loading: $('loading'), status: $('status'), fill: $('fill'), motionName: $('motion-name'), credit: $('motion-credit'),
  open: $('open'), file: $('file'), drop: $('drop'), toast: $('toast'),
  panel: $('panel'), panelToggle: $('panel-toggle'),
  character: $('character'), hair: $('hair'), motion: $('motion'), expression: $('expression'), strength: $('strength'),
  stage: $('stage-select'), music: $('music'), musicButton: $('music-button'), volume: $('volume'),
  spin: $('spin'), credits: $('credits'), creditsButton: $('credits-button'), creditsList: $('credits-list'), creditsClose: $('credits-close'),
};

// ---------------------------------------------------------------------------------------------
// renderer, camera, controls
// ---------------------------------------------------------------------------------------------
const renderer = new THREE.WebGLRenderer({ canvas: $('stage'), antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;

const scene = new THREE.Scene();

const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 100);
camera.position.set(0, 1.2, 5);
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.08;
controls.enablePan = false;
controls.minDistance = 1.2;
controls.maxDistance = 9;
controls.maxPolarAngle = Math.PI * 0.495; // stay above the floor
controls.autoRotateSpeed = 1.2;
controls.target.set(0, 0.8, 0);

// ---------------------------------------------------------------------------------------------
// lighting: one soft key light (casts the floor shadow) plus a generous ambient fill, which is
// what MToon's two-tone shading is designed around. Each stage sets their colours.
// ---------------------------------------------------------------------------------------------
const keyLight = new THREE.DirectionalLight(0xfff3ea, 2.4);
const KEY_OFFSET = new THREE.Vector3(1.6, 4.2, 3.2);
keyLight.castShadow = true;
keyLight.shadow.mapSize.set(2048, 2048);
keyLight.shadow.camera.near = 0.5;
keyLight.shadow.camera.far = 12;
keyLight.shadow.camera.left = keyLight.shadow.camera.bottom = -2.4;
keyLight.shadow.camera.right = keyLight.shadow.camera.top = 2.4;
keyLight.shadow.radius = 6;
keyLight.shadow.bias = -0.0004;
keyLight.shadow.normalBias = 0.02;
scene.add(keyLight, keyLight.target);
const ambientLight = new THREE.AmbientLight(0xe6dcff, 1.0);
scene.add(ambientLight);

// ---------------------------------------------------------------------------------------------
// stage (background)
// ---------------------------------------------------------------------------------------------
let stage = null;

function setStage(id) {
  const entry = STAGES.find((s) => s.id === id) ?? STAGES[0];
  if (stage) { scene.remove(stage.group); stage.dispose(); }
  stage = createStage(entry.id);
  scene.add(stage.group);
  scene.fog = stage.fog ?? null;
  keyLight.color.set(stage.lights.key);
  keyLight.intensity = stage.lights.keyIntensity;
  ambientLight.color.set(stage.lights.ambient);
  ambientLight.intensity = stage.lights.ambientIntensity;
  ui.stage.value = entry.id;
  remember('stage', entry.id === STAGES[0].id ? null : entry.id);
}

// ---------------------------------------------------------------------------------------------
// state
// ---------------------------------------------------------------------------------------------
let vrm = null;
let mixer = null;
let action = null;
let clip = null;
let entry = null;            // the dance that is playing
let paused = false;
let scrubbing = false;
let busy = false;            // a character or dance is being prepared
let clipDrivesBlink = false; // a .vmd with blink keys animates the eyelids itself
let hasBlink = false;
const characters = [];       // avatars offered in the menu
let character = null;
const entries = [];          // dances offered in the menu
let defaultDance = null;
const blink = { timer: -1, next: 1.5 };
const follow = new THREE.Vector3(); // smoothed horizontal position of the dancer
const hipsWorld = new THREE.Vector3();

// face
let expressionName = null;   // null: just blink
let expressionShown = null;  // the one currently fading in or held
let expressionWeight = 0;
let previousExpression = null;
let previousWeight = 0;

// sound: a generated backing track, or a song file (bundled with the dance, or dropped in)
const music = createMusic();
const audio = new Audio();
audio.preload = 'auto';
let musicOn = false;
let musicChoice = 'auto';    // 'auto' | 'song' | 'dropped' | a TRACKS id
let droppedSong = null;      // { name, url }
let songOffset = 0;          // seconds by which the playing song file leads the dance

function setStatus(text, fraction) {
  ui.status.textContent = text;
  if (fraction != null) ui.fill.style.width = `${Math.round(fraction * 100)}%`;
}

function fail(error) {
  console.error(error);
  ui.loading.classList.remove('done');
  ui.loading.classList.add('error');
  setStatus(`Could not start the demo.\n${error?.message ?? error}`, 1);
}

/** Keeps the address bar in step with the choices, so a copied link reopens the same scene. */
function remember(key, value) {
  const url = new URL(location.href);
  if (value == null) url.searchParams.delete(key); else url.searchParams.set(key, value);
  history.replaceState(null, '', url);
}

let toastTimer = 0;
function notify(message) {
  ui.toast.textContent = message;
  ui.toast.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { ui.toast.hidden = true; }, 7000);
}

// ---------------------------------------------------------------------------------------------
// avatar
// ---------------------------------------------------------------------------------------------
async function loadAvatar(source) {
  const loader = new GLTFLoader();
  loader.register((parser) => new VRMLoaderPlugin(parser));
  let buffer = source.data;
  let base = '';
  if (!buffer) {
    const absolute = new URL(source.url, location.href);
    buffer = await fetchBuffer(absolute.href, (fraction) => setStatus(`Loading ${source.title}…`, 0.85 * fraction));
    base = new URL('./', absolute).href;
  }
  const gltf = await loader.parseAsync(buffer, base);
  const loaded = gltf.userData.vrm;
  if (!loaded?.humanoid) throw new Error('The file is not a VRM with a humanoid rig.');
  VRMUtils.removeUnnecessaryVertices(gltf.scene);
  VRMUtils.combineSkeletons(gltf.scene);
  VRMUtils.rotateVRM0(loaded); // no-op for VRM 1.0, which already faces +Z
  loaded.scene.traverse((o) => {
    o.frustumCulled = false; // bounding boxes of skinned meshes do not follow the dance
    if (o.isMesh) o.castShadow = true;
  });
  return loaded;
}

let avatarHeight = 1.6;
let fittedDistance = 0;

/** Camera distance at which the whole body (and some arm room) fits the current viewport. */
function fitDistance() {
  const vFov = THREE.MathUtils.degToRad(camera.fov);
  const hFov = 2 * Math.atan(Math.tan(vFov / 2) * camera.aspect);
  return Math.max((avatarHeight * 1.45) / 2 / Math.tan(vFov / 2), (avatarHeight * 1.25) / 2 / Math.tan(hFov / 2));
}

function frameAvatar() {
  vrm.humanoid.resetNormalizedPose();
  vrm.humanoid.update();
  vrm.scene.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(vrm.scene);
  const height = avatarHeight = Math.max(0.5, box.max.y);
  const distance = fittedDistance = fitDistance();
  const hips = vrm.humanoid.getNormalizedBoneNode('hips').getWorldPosition(new THREE.Vector3());
  follow.set(hips.x, 0, hips.z);
  controls.target.set(follow.x, height * 0.5, follow.z);
  camera.position.set(follow.x + distance * 0.18, height * 0.62, follow.z + distance);
  controls.maxDistance = Math.max(9, distance * 1.8);
  controls.update();
}

/** Swaps the dancer, keeping the dance and its position. `firstTime` leaves the dance to start(). */
async function setCharacter(next, firstTime = false, hair = next.hairChoice ?? 0) {
  const style = next.hair?.[hair];
  const loaded = await loadAvatar(style ? { ...next, url: style.url } : next);
  const resumeAt = action ? action.time : 0;
  if (vrm) {
    if (action) { action.stop(); mixer.uncacheClip(clip); }
    mixer = null;
    action = null;
    clip = null;
    scene.remove(vrm.scene);
    VRMUtils.deepDispose(vrm.scene);
  }
  vrm = loaded;
  character = next;
  scene.add(vrm.scene);
  hasBlink = !!vrm.expressionManager?.getExpression('blink');
  if (vrm.lookAt) vrm.lookAt.target = camera; // eyes follow the viewer
  fillExpressions();
  frameAvatar();
  if (style) next.hairChoice = hair;
  showCharacter();
  if (next.id) remember('character', next === characters[0] ? null : next.id);
  remember('hair', style && hair > 0 ? style.id : null);
  if (!firstTime && entry) await setMotion(entry, resumeAt);
}

// ---------------------------------------------------------------------------------------------
// dance
// ---------------------------------------------------------------------------------------------
function poseNow() {
  // apply the clip at its current time and let the springs restart from that pose
  mixer?.update(0);
  vrm.humanoid.update();
  vrm.scene.updateMatrixWorld(true);
  vrm.springBoneManager?.reset();
}

async function setMotion(next, startAt = 0) {
  setStatus(`Preparing ${next.title}…`, 0.92);
  const built = await loadMotionClip(next.url ?? null, vrm, {
    name: next.id, format: next.format, data: next.data, aPoseDegrees: A_POSE,
    start: next.start, end: next.end, align: next.align, center: next.center, face: next.face,
  });
  if (action) { action.stop(); mixer.uncacheClip(clip); }
  clip = built;
  entry = next;
  if (!mixer) {
    mixer = new THREE.AnimationMixer(vrm.scene);
    mixer.addEventListener('loop', () => syncSound(0));
  }
  vrm.expressionManager?.resetValues(); // drop mouth shapes left over from the previous motion
  clipDrivesBlink = clip.userData.drivenExpressions.some((name) => name.startsWith('blink'));
  action = mixer.clipAction(clip);
  action.setLoop(THREE.LoopRepeat, Infinity);
  action.play();
  action.time = THREE.MathUtils.clamp(startAt, 0, clip.duration - 1e-4);
  poseNow();
  ui.motionName.textContent = next.title;
  ui.credit.textContent = next.credit ?? '';
  ui.motion.value = String(entries.indexOf(next));
  if (next.url && !params.get('motion')) remember('dance', next.id === defaultDance ? null : next.id);
  fillMusic();
  applySound();
  console.info('[dance-demo] retarget', next.id, clip.userData.retarget);
}

function addEntry(next) {
  entries.push(next);
  ui.motion.add(new Option(next.title, String(entries.length - 1)));
  return next;
}

/** Puts the menus back on the dancer on screen: the character, and its hair styles if it has any. */
function showCharacter() {
  ui.character.value = String(characters.indexOf(character));
  const styles = character?.hair ?? [];
  ui.hair.replaceChildren(...styles.map((s, i) => new Option(s.title, String(i))));
  ui.hair.value = String(character?.hairChoice ?? 0);
  ui.hair.closest('label').hidden = styles.length < 2;
}

/** Runs a change of character or dance behind the loading veil; a failure leaves the old one. */
async function change(task, what) {
  if (busy) return;
  busy = true;
  ui.loading.classList.remove('done');
  try {
    await task();
  } catch (error) {
    console.error(error);
    if (!vrm || !clip) { fail(error); return; }
    notify(`Could not use ${what}: ${error?.message ?? error}`);
    ui.motion.value = String(entries.indexOf(entry));
    showCharacter();
  } finally {
    busy = false;
  }
  setStatus('Ready', 1);
  ui.loading.classList.add('done');
}

// ---------------------------------------------------------------------------------------------
// face
// ---------------------------------------------------------------------------------------------
const EMOTIONS = ['happy', 'angry', 'sad', 'relaxed', 'surprised', 'neutral'];
const EYES = ['blink', 'blinkLeft', 'blinkRight'];
const MOUTH = ['aa', 'ih', 'ou', 'ee', 'oh'];
const GAZE = ['lookUp', 'lookDown', 'lookLeft', 'lookRight']; // driven by look-at, not offered
const pretty = (name) => name.replace(/_/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/^./, (c) => c.toUpperCase());

function fillExpressions() {
  const names = Object.keys(vrm.expressionManager?.expressionMap ?? {});
  const groups = [
    ['Emotions', EMOTIONS.filter((n) => names.includes(n))],
    ['Eyes', EYES.filter((n) => names.includes(n))],
    ['Mouth', MOUTH.filter((n) => names.includes(n))],
    ['More', names.filter((n) => ![...EMOTIONS, ...EYES, ...MOUTH, ...GAZE].includes(n)).sort()],
  ];
  ui.expression.replaceChildren(new Option('Auto (blinking)', ''));
  for (const [label, list] of groups) {
    if (!list.length) continue;
    const group = document.createElement('optgroup');
    group.label = label;
    for (const name of list) group.append(new Option(pretty(name), name));
    ui.expression.append(group);
  }
  // keep the chosen expression across characters when the new one has it
  if (expressionName && !names.includes(expressionName)) expressionName = null;
  expressionShown = null;
  previousExpression = null;
  expressionWeight = previousWeight = 0;
  ui.expression.value = expressionName ?? '';
  ui.expression.disabled = names.length === 0;
}

function setExpression(name) {
  expressionName = name && vrm?.expressionManager?.getExpression(name) ? name : null;
  ui.expression.value = expressionName ?? '';
  remember('expression', expressionName);
}

/** May the automatic blink run on top of this expression? (Not when it shapes the eyes itself.) */
const leavesEyesAlone = (name) => !name || name === 'neutral' || MOUTH.includes(name) || /^brow_|_mouth(_closed)?$/.test(name);

function updateFace(dt) {
  const expressions = vrm.expressionManager;
  if (!expressions) return;
  const ease = 1 - Math.exp(-dt * 9);

  // cross-fade: the previous expression fades out while the chosen one fades in
  if (expressionShown !== expressionName) {
    if (previousExpression && previousExpression !== expressionName) expressions.setValue(previousExpression, 0);
    previousExpression = expressionShown;
    previousWeight = expressionWeight;
    expressionShown = expressionName;
    expressionWeight = 0;
  }
  if (previousExpression) {
    previousWeight += (0 - previousWeight) * ease;
    if (previousWeight < 0.004) { previousWeight = 0; }
    expressions.setValue(previousExpression, previousWeight);
    if (!previousWeight) previousExpression = null;
  }
  if (expressionShown) {
    expressionWeight += (ui.strength.valueAsNumber - expressionWeight) * ease;
    expressions.setValue(expressionShown, expressionWeight);
  }

  if (!hasBlink || clipDrivesBlink || EYES.includes(expressionShown)) return;
  let value = 0;
  if (!leavesEyesAlone(expressionShown) && expressionWeight > 0.15) { // the expression owns the eyes
    blink.timer = -1;
    blink.next = 0.8;
  } else if (blink.timer >= 0) {
    blink.timer += dt;
    const phase = blink.timer / 0.16;
    if (phase < 1) value = Math.sin(Math.PI * phase);
    else { blink.timer = -1; blink.next = Math.random() < 0.15 ? 0.14 : 1.6 + Math.random() * 3.4; }
  } else {
    blink.next -= dt;
    if (blink.next <= 0) blink.timer = 0;
  }
  expressions.setValue('blink', value);
}

// ---------------------------------------------------------------------------------------------
// sound
// ---------------------------------------------------------------------------------------------
const tempo = () => entry?.bpm ?? DEFAULT_BPM;
const beatAt = (seconds) => (seconds - (entry?.beatOffset ?? 0)) * tempo() / 60;
/** What the "Automatic" choice means for this dance: its own song when it has one. */
const resolvedMusic = () => (musicChoice === 'auto' ? (entry?.song ? 'song' : entry?.track ?? TRACKS[0].id) : musicChoice);
const songPlaying = () => musicOn && ['song', 'dropped'].includes(resolvedMusic()) && audio.readyState >= 1;

function fillMusic() {
  ui.music.replaceChildren(new Option('Automatic', 'auto'));
  if (entry?.song) ui.music.add(new Option(entry.song.title ?? 'Original song', 'song'));
  if (droppedSong) ui.music.add(new Option(`♪ ${droppedSong.name}`, 'dropped'));
  const group = document.createElement('optgroup');
  group.label = 'Generated in your browser';
  for (const track of TRACKS) group.append(new Option(track.title, track.id));
  ui.music.append(group);
  if (musicChoice === 'song' && !entry?.song) musicChoice = 'auto';
  ui.music.value = musicChoice;
}

/**
 * Hands the song to the audio element as a blob, fetched whole first: a blob can always be
 * seeked, while a streamed file can only be seeked when the server answers range requests.
 */
const songBlobs = new Map();
async function loadSong(file) {
  let source = file;
  if (!file.startsWith('blob:')) {
    if (!songBlobs.has(file)) songBlobs.set(file, URL.createObjectURL(new Blob([await fetchBuffer(file)], { type: 'audio/mpeg' })));
    source = songBlobs.get(file);
  }
  if (audio.dataset.source !== file) return; // another choice was made meanwhile
  audio.src = source;
  audio.addEventListener('loadedmetadata', () => syncSound(action ? action.time : 0), { once: true });
}

/** Points the players at the current choice and starts or stops them. */
function applySound() {
  const choice = resolvedMusic();
  const file = choice === 'song' ? new URL(entry.song.file, entry.url).href : choice === 'dropped' ? droppedSong?.url : null;
  if (file) {
    songOffset = choice === 'song' ? entry.song.offset ?? 0 : DROPPED_AUDIO_OFFSET;
    if (audio.dataset.source !== file) {
      audio.dataset.source = file;
      audio.pause();
      loadSong(file).catch((error) => notify(`Could not load the song: ${error?.message ?? error}`));
    }
    music.pause();
  } else {
    audio.pause();
    music.setSong({ track: choice, bpm: tempo(), offset: entry?.beatOffset ?? 0, duration: clip?.duration ?? 60 });
  }
  audio.volume = ui.volume.valueAsNumber;
  music.setVolume(ui.volume.valueAsNumber);
  ui.musicButton.setAttribute('aria-pressed', String(musicOn));
  ui.musicButton.textContent = musicOn ? '♪ Music on' : '♪ Music off';
  syncSound(action ? action.time : 0);
}

/** Puts the sound at the position that belongs to dance time `seconds` and (un)pauses it. */
function syncSound(seconds) {
  const audible = musicOn && !paused && !scrubbing;
  if (['song', 'dropped'].includes(resolvedMusic())) {
    if (audio.readyState < 1) return;
    const position = seconds + songOffset;
    if (!audible || position < 0 || position >= audio.duration) { audio.pause(); return; }
    audio.currentTime = position;
    audio.play().catch(() => {}); // autoplay may be refused until a click
  } else if (audible) {
    music.play(seconds);
  } else {
    music.pause();
  }
}

function setMusicOn(value) {
  musicOn = value;
  applySound();
}

// ---------------------------------------------------------------------------------------------
// files from a drop or the file picker
// ---------------------------------------------------------------------------------------------
async function loadFiles(files) {
  let motion = null;
  let avatar = null;
  for (const file of files) {
    const format = motionFormat(file.name);
    if (format) {
      motion = addEntry({ id: `file-${entries.length}`, title: file.name, format, data: await file.arrayBuffer() });
    } else if (/\.vrm$/i.test(file.name)) {
      avatar = { title: file.name, data: await file.arrayBuffer() };
      characters.push(avatar);
      ui.character.add(new Option(file.name, String(characters.length - 1)));
    } else if (file.type.startsWith('audio/') || /\.(mp3|wav|ogg|m4a|aac|flac)$/i.test(file.name)) {
      if (droppedSong) URL.revokeObjectURL(droppedSong.url);
      droppedSong = { name: file.name, url: URL.createObjectURL(file) };
      musicChoice = 'dropped';
      musicOn = true;
      fillMusic();
      applySound();
    } else {
      notify(`${file.name} is not an avatar (.vrm), a motion (.vmd, .fbx, .glb, .bvh) or an audio file.`);
    }
  }
  if (avatar) await change(() => setCharacter(avatar), avatar.title);
  if (motion && vrm) await change(() => setMotion(motion), motion.title);
}

async function loadLists() {
  // characters
  const custom = params.get('vrm');
  if (custom) {
    characters.push({ title: decodeURIComponent(new URL(custom, location.href).pathname.split('/').pop()), url: custom });
  } else {
    const list = await (await fetch(new URL('./characters.json', location.href), { cache: 'no-cache' })).json();
    for (const c of list.characters) {
      const hair = (c.hair ?? []).map((h) => ({ ...h, url: new URL(h.file, location.href).href }));
      characters.push({ ...c, hair, url: new URL(c.file ?? c.hair[0].file, location.href).href });
    }
  }
  characters.forEach((c, i) => ui.character.add(new Option(c.title, String(i))));
  ui.character.closest('label').hidden = characters.length < 2;

  // dances
  const motion = params.get('motion');
  let startDance = 0;
  if (motion) {
    addEntry({ id: 'custom', title: decodeURIComponent(new URL(motion, location.href).pathname.split('/').pop()), url: motion });
  } else {
    const base = new URL('./motion/', location.href);
    const manifest = await (await fetch(new URL('manifest.json', base), { cache: 'no-cache' })).json();
    for (const m of manifest.motions) addEntry({ ...m, url: new URL(m.file, base).href });
    if (!entries.length) throw new Error('motion/manifest.json lists no motions.');
    defaultDance = manifest.default ?? entries[0].id;
    startDance = Math.max(0, entries.findIndex((m) => m.id === (params.get('dance') || defaultDance)));
  }
  fillCredits();
  const character = characters.find((c) => c.id === params.get('character')) ?? characters[0];
  const hair = character.hair?.findIndex((h) => h.id === params.get('hair')) ?? -1;
  if (hair > 0) character.hairChoice = hair;
  return { character, dance: entries[startDance] };
}

function fillCredits() {
  const items = entries.filter((m) => m.credit).map((m) => {
    const item = document.createElement('li');
    const title = document.createElement('b');
    title.textContent = m.title;
    item.append(title, ` — ${m.credit}`);
    if (m.link) {
      const a = document.createElement('a');
      a.href = m.link;
      a.textContent = 'source';
      a.target = '_blank';
      a.rel = 'noopener';
      item.append(' (', a, ')');
    }
    return item;
  });
  ui.creditsList.replaceChildren(...items);
}

// ---------------------------------------------------------------------------------------------
// controls
// ---------------------------------------------------------------------------------------------
function setPaused(value) {
  paused = value;
  ui.play.textContent = paused ? 'Play' : 'Pause';
  if (action) syncSound(action.time);
}
function restart() {
  if (!action) return;
  action.time = 0;
  poseNow();
  setPaused(false);
}
function seek(seconds) {
  if (!action) return;
  action.time = THREE.MathUtils.clamp(seconds, 0, clip.duration - 1e-4);
  poseNow();
  syncSound(action.time);
}
const formatTime = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

for (const s of STAGES) ui.stage.add(new Option(s.title, s.id));

ui.play.addEventListener('click', () => setPaused(!paused));
ui.restart.addEventListener('click', restart);
// While the slider is held the dance clock stands still; sound stays off until it is let go,
// or the generated track would replay the same fragment over and over.
ui.seek.addEventListener('pointerdown', () => { scrubbing = true; if (action) syncSound(action.time); });
window.addEventListener('pointerup', () => {
  if (!scrubbing) return;
  scrubbing = false;
  if (action) syncSound(action.time);
});
ui.seek.addEventListener('input', () => { if (clip) seek(ui.seek.valueAsNumber * clip.duration); });
ui.character.addEventListener('change', () => { const c = characters[Number(ui.character.value)]; change(() => setCharacter(c), c.title); });
ui.hair.addEventListener('change', () => {
  const style = character.hair[Number(ui.hair.value)];
  change(() => setCharacter(character, false, character.hair.indexOf(style)), `${character.title} (${style.title})`);
});
ui.motion.addEventListener('change', () => { const m = entries[Number(ui.motion.value)]; change(() => setMotion(m), m.title); });
ui.expression.addEventListener('change', () => setExpression(ui.expression.value || null));
ui.stage.addEventListener('change', () => setStage(ui.stage.value));
ui.music.addEventListener('change', () => { musicChoice = ui.music.value; musicOn = true; applySound(); });
ui.musicButton.addEventListener('click', () => setMusicOn(!musicOn));
ui.volume.addEventListener('input', () => { audio.volume = ui.volume.valueAsNumber; music.setVolume(ui.volume.valueAsNumber); });
ui.spin.addEventListener('change', () => { controls.autoRotate = ui.spin.checked; });
ui.open.addEventListener('click', () => ui.file.click());
ui.file.addEventListener('change', () => { loadFiles([...ui.file.files]).catch(fail); ui.file.value = ''; });
ui.panelToggle.addEventListener('click', () => {
  const open = ui.panel.classList.toggle('open');
  ui.panelToggle.setAttribute('aria-expanded', String(open));
});
ui.creditsButton.addEventListener('click', () => ui.credits.showModal());
ui.creditsClose.addEventListener('click', () => ui.credits.close());

// drag and drop anywhere on the page
let dragDepth = 0;
const hasFiles = (e) => [...(e.dataTransfer?.types ?? [])].includes('Files');
window.addEventListener('dragenter', (e) => { if (hasFiles(e)) { dragDepth++; ui.drop.hidden = false; } });
window.addEventListener('dragleave', (e) => { if (hasFiles(e) && --dragDepth <= 0) { dragDepth = 0; ui.drop.hidden = true; } });
window.addEventListener('dragover', (e) => { if (hasFiles(e)) e.preventDefault(); });
window.addEventListener('drop', (e) => {
  if (!hasFiles(e)) return;
  e.preventDefault();
  dragDepth = 0;
  ui.drop.hidden = true;
  loadFiles([...e.dataTransfer.files]).catch(fail);
});
window.addEventListener('keydown', (e) => {
  if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement || e.metaKey || e.ctrlKey || ui.credits.open) return;
  if (e.code === 'Space') { e.preventDefault(); setPaused(!paused); }
  else if (e.code === 'KeyR') restart();
  else if (e.code === 'KeyM') setMusicOn(!musicOn);
  else if (e.code === 'KeyH') setExpression(expressionName === 'happy' ? null : 'happy');
  else if (e.code === 'KeyE') { // next expression
    const options = [...ui.expression.options];
    setExpression(options[(ui.expression.selectedIndex + 1) % options.length].value || null);
  }
});

// ---------------------------------------------------------------------------------------------
// frame loop
// ---------------------------------------------------------------------------------------------
function resize() {
  const width = window.innerWidth;
  const height = window.innerHeight;
  renderer.setSize(width, height, false);
  camera.aspect = width / Math.max(1, height);
  camera.updateProjectionMatrix();
  if (fittedDistance) { // keep the body in frame when the window changes shape
    const next = fitDistance();
    camera.position.sub(controls.target).multiplyScalar(next / fittedDistance).add(controls.target);
    controls.maxDistance = Math.max(9, next * 1.8);
    fittedDistance = next;
  }
}
window.addEventListener('resize', resize);
resize();

const clock = new THREE.Clock();
const previousFollow = new THREE.Vector3();
const stageState = { time: 0, beat: 0, dt: 0, focus: follow };

function frame() {
  const dt = Math.min(clock.getDelta(), 1 / 20); // a hidden tab must not hand the springs a huge step
  let danceTime = 0;

  if (vrm && !busy) {
    if (mixer && !paused && !scrubbing) {
      const songTime = audio.currentTime - songOffset;
      if (songPlaying() && !audio.paused && songTime >= 0 && songTime < clip.duration) {
        action.time = songTime; // while the song plays it is the clock, so the two cannot drift
        mixer.update(0);
      } else {
        mixer.update(dt);
        if (songPlaying() && audio.paused && !audio.ended) syncSound(action.time); // the song comes in late
      }
    }
    danceTime = action ? action.time : 0;
    if (music.playing && !scrubbing) music.sync(danceTime);
    updateFace(dt);
    vrm.update(dt); // humanoid -> look-at -> expressions -> constraints -> spring bones

    // keep the dancer framed and inside the shadow volume as the dance travels
    vrm.humanoid.getRawBoneNode('hips').getWorldPosition(hipsWorld);
    previousFollow.copy(follow);
    const k = 1 - Math.exp(-dt * 3);
    follow.x += (hipsWorld.x - follow.x) * k;
    follow.z += (hipsWorld.z - follow.z) * k;
    const dx = follow.x - previousFollow.x;
    const dz = follow.z - previousFollow.z;
    controls.target.x += dx; controls.target.z += dz;
    camera.position.x += dx; camera.position.z += dz;
    keyLight.target.position.set(follow.x, 0.8, follow.z);
    keyLight.position.copy(keyLight.target.position).add(KEY_OFFSET);

    if (clip && !scrubbing) {
      ui.seek.value = String(danceTime / clip.duration);
      ui.time.textContent = `${formatTime(danceTime)} / ${formatTime(clip.duration)}`;
    }
  }

  stageState.time = clock.elapsedTime;
  stageState.beat = beatAt(danceTime);
  stageState.dt = paused ? 0 : dt;
  stage?.update(stageState);
  controls.update();
  renderer.render(scene, camera);
}

async function start() {
  setStage(params.get('stage'));
  busy = true;
  const first = await loadLists();
  await setCharacter(first.character, true);
  await setMotion(first.dance);
  busy = false;
  if (params.get('expression')) setExpression(params.get('expression'));
  setStatus('Ready', 1);
  ui.loading.classList.add('done');
  ui.bar.hidden = false;
  ui.panel.hidden = false;
  ui.panelToggle.hidden = false;

  // handle for debugging from the console
  window.__dance = {
    get vrm() { return vrm; }, get clip() { return clip; }, get action() { return action; }, get stage() { return stage; },
    get entry() { return entry; }, entries, characters, music, audio,
    scene, camera, controls, renderer, seek, restart, setPaused, setExpression, setStage, setMusicOn, frame, loadFiles,
  };
}

renderer.setAnimationLoop(frame);
start().catch(fail);
