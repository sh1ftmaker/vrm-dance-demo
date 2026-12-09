// Stages for the dance demo: interchangeable, fully procedural backgrounds (sky, floor, props).
//
// createStage(id) returns { id, group, fog, lights, update({ time, beat, dt, focus }), dispose() }.
// The floor is the plane y = 0 and the dancer stands near the origin facing +Z, so the "front" of
// each stage (sun, moon, skyline) sits towards -Z where the default camera looks.
//
// Every stage has to look finished from any orbit angle and from overhead: the sky is a full
// sphere, the floor runs out to FLOOR_RADIUS where the fog has long since swallowed it, and props
// stay outside the camera's orbit (9 m) unless they are low or thin. Skies are drawn first
// (renderOrder -1) without writing depth, so the floor and far props may reach past the sphere.

import * as THREE from 'three';

/** Menu entries, in display order. The first is the default. */
export const STAGES = [
  { id: 'neon', title: 'Neon stage' },
  { id: 'studio', title: 'Studio' },
  { id: 'sakura', title: 'Sakura garden' },
  { id: 'beach', title: 'Sunset beach' },
  { id: 'synthwave', title: 'Synthwave' },
  { id: 'city', title: 'City rooftop' },
  { id: 'aurora', title: 'Aurora snowfield' },
];

const SKY_RADIUS = 40;
const FLOOR_RADIUS = 80; // camera far is 100 m; every stage's fog ends well before this edge
const KEY_DIRECTION = new THREE.Vector3(1.6, 4.2, 3.2).normalize(); // where main.js puts the key light

// ---------------------------------------------------------------------------------------------
// shared helpers
// ---------------------------------------------------------------------------------------------

/** Small seeded PRNG (mulberry32) so every stage is laid out the same on every load. */
function seeded(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Sharp attack on every beat, quick decay (same curve the original stage used). */
function beatPulse(beat) {
  return Math.pow(1 - (beat - Math.floor(beat)), 3);
}

function canvasTexture(size, draw, srgb = true) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  draw(canvas.getContext('2d'), size);
  const texture = new THREE.CanvasTexture(canvas);
  if (srgb) texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

/** Soft round dot, used for particles and floor glows instead of the default square point. */
function dotTexture() {
  return canvasTexture(64, (ctx) => {
    const gradient = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
    gradient.addColorStop(0, 'rgba(255,255,255,1)');
    gradient.addColorStop(0.35, 'rgba(255,255,255,0.55)');
    gradient.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, 64, 64);
  }, false);
}

/** Lambert rather than Standard: no grey specular sheen when the camera looks along the floor. */
function floorMesh(material) {
  const floor = new THREE.Mesh(new THREE.CircleGeometry(FLOOR_RADIUS, 96), material);
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  return floor;
}

/** Additive glow that follows the dancer around the floor. */
function floorGlow(radius, color, opacity) {
  const glow = new THREE.Mesh(
    new THREE.CircleGeometry(radius, 48),
    new THREE.MeshBasicMaterial({ color, map: dotTexture(), transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }),
  );
  glow.rotation.x = -Math.PI / 2;
  glow.position.y = 0.012;
  return glow;
}

/** Concatenates non-indexed copies of several geometries, painting each part one vertex colour. */
function mergeParts(parts) {
  const flat = parts.map(({ geometry }) => (geometry.index ? geometry.toNonIndexed() : geometry));
  const count = flat.reduce((n, g) => n + g.attributes.position.count, 0);
  const position = new Float32Array(count * 3);
  const normal = new Float32Array(count * 3);
  const color = new Float32Array(count * 3);
  const c = new THREE.Color();
  let offset = 0;
  flat.forEach((g, i) => {
    const n = g.attributes.position.count;
    position.set(g.attributes.position.array, offset * 3);
    normal.set(g.attributes.normal.array, offset * 3);
    c.set(parts[i].color);
    for (let v = 0; v < n; v++) c.toArray(color, (offset + v) * 3);
    offset += n;
  });
  parts.forEach(({ geometry }, i) => { geometry.dispose(); flat[i].dispose(); });
  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(position, 3));
  merged.setAttribute('normal', new THREE.BufferAttribute(normal, 3));
  merged.setAttribute('color', new THREE.BufferAttribute(color, 3));
  return merged;
}

// GLSL shared by the sky domes: hashes, value noise and a procedural star field
const GLSL_NOISE = `
  float hash12(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
  float hash13(vec3 p) { p = fract(p * 0.1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
  float noise(vec2 p) {
    vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash12(i), hash12(i + vec2(1.0, 0.0)), f.x), mix(hash12(i + vec2(0.0, 1.0)), hash12(i + vec2(1.0, 1.0)), f.x), f.y);
  }
  float fbm(vec2 p) { float s = 0.0; float a = 0.5; for (int i = 0; i < 4; i++) { s += a * noise(p); p = p * 2.03 + 17.0; a *= 0.5; } return s; }
  // one candidate star per cell of a 3D grid laid over the direction sphere
  float stars(vec3 d, float scale, float density, float t) {
    vec3 p = d * scale; vec3 cell = floor(p);
    float r = hash13(cell);
    if (r > density) return 0.0;
    vec3 o = 0.25 + 0.5 * vec3(hash13(cell + 11.3), hash13(cell + 27.1), hash13(cell + 41.7));
    float twinkle = 0.7 + 0.3 * sin(t * (1.0 + 3.0 * hash13(cell + 3.1)) + r * 80.0);
    return smoothstep(0.2, 0.03, length(p - cell - o)) * twinkle * (0.3 + 0.7 * hash13(cell + 7.7));
  }
`;

const SKY_VERTEX = `
  varying vec3 vRay;
  void main() {
    vec4 world = modelMatrix * vec4(position, 1.0);
    vRay = world.xyz - cameraPosition; // view ray: the sky stays at infinity wherever the camera orbits
    gl_Position = projectionMatrix * viewMatrix * world;
  }`;

function uniformDeclarations(uniforms) {
  return Object.entries(uniforms).map(([name, { value }]) => {
    const type = typeof value === 'number' ? 'float' : value.isVector2 ? 'vec2' : 'vec3';
    return `uniform ${type} ${name};`;
  }).join('\n');
}

/**
 * Full-sphere sky. `body` is GLSL that sets `c` from the normalised view ray `d` (h = d.y);
 * every uniform passed in is declared automatically.
 */
function skyDome(uniforms, body) {
  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(SKY_RADIUS, 48, 24),
    new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, fog: false,
      uniforms,
      vertexShader: SKY_VERTEX,
      fragmentShader: `
        ${uniformDeclarations(uniforms)}
        varying vec3 vRay;
        ${GLSL_NOISE}
        void main() {
          vec3 d = normalize(vRay);
          float h = d.y;
          vec3 c = vec3(0.0);
          ${body}
          gl_FragColor = vec4(c, 1.0);
          #include <colorspace_fragment>
        }`,
    }),
  );
  sky.renderOrder = -1;
  return sky;
}

// ---------------------------------------------------------------------------------------------
// neon: the demo's original stage (purple dusk, rings, an arc of light bars, rising sparkles)
// ---------------------------------------------------------------------------------------------
function neon(group) {
  const HORIZON = new THREE.Color(0x6a3a9c);

  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(SKY_RADIUS, 48, 24),
    new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, fog: false,
      uniforms: {
        top: { value: new THREE.Color(0x150a30) },
        mid: { value: new THREE.Color(0x3a1c6e) },
        horizon: { value: HORIZON },
        glow: { value: new THREE.Color(0xff8fb8) },
      },
      vertexShader: 'varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `
        uniform vec3 top; uniform vec3 mid; uniform vec3 horizon; uniform vec3 glow; varying vec3 vDir;
        void main(){
          float h = normalize(vDir).y;
          vec3 c = mix(horizon, mid, smoothstep(0.0, 0.22, h));
          c = mix(c, top, smoothstep(0.18, 0.75, h));
          c += glow * 0.35 * exp(-abs(h) * 14.0);          // thin band of light on the horizon
          gl_FragColor = vec4(c, 1.0);
          #include <colorspace_fragment>
        }`,
    }),
  );
  sky.renderOrder = -1;
  group.add(sky);

  group.add(floorMesh(new THREE.MeshStandardMaterial({ color: 0x3b2470, roughness: 0.9, metalness: 0 })));

  const disc = new THREE.Mesh(
    new THREE.CircleGeometry(2.7, 96),
    new THREE.MeshStandardMaterial({ color: 0x5a3a9e, roughness: 0.75, metalness: 0, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 }),
  );
  disc.rotation.x = -Math.PI / 2;
  disc.position.y = 0.002;
  disc.receiveShadow = true;
  group.add(disc);

  const rings = [[2.7, 2.76, 0xff8fc0], [3.35, 3.38, 0xb99cff], [4.1, 4.12, 0x8fd8ff]].map(([inner, outer, color], i) => {
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(inner, outer, 128),
      new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }),
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.004 + i * 0.001;
    group.add(ring);
    return ring;
  });

  // the 28 bars are one instanced draw instead of 28 meshes; colours and motion are unchanged
  const BAR_COUNT = 28;
  const bars = new THREE.InstancedMesh(
    new THREE.BoxGeometry(0.2, 1, 0.2).translate(0, 0.5, 0),
    new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.75, fog: false }),
    BAR_COUNT,
  );
  bars.frustumCulled = false; // the bounding sphere would not follow the bars growing
  const barAngle = new Float32Array(BAR_COUNT);
  const barSeed = new Float32Array(BAR_COUNT);
  const barScale = new Float32Array(BAR_COUNT).fill(1);
  const dummy = new THREE.Object3D();
  {
    const color = new THREE.Color();
    for (let i = 0; i < BAR_COUNT; i++) {
      const u = i / (BAR_COUNT - 1);
      barAngle[i] = THREE.MathUtils.lerp(-1.25, 1.25, u); // arc behind the dancer (around -Z)
      barSeed[i] = (Math.sin(i * 12.9898) * 43758.5453) % 1;
      color.setHSL(THREE.MathUtils.lerp(0.92, 0.58, Math.abs(u - 0.5) * 2), 0.85, 0.66);
      bars.setColorAt(i, color);
    }
  }
  const placeBar = (i) => {
    const angle = barAngle[i];
    dummy.position.set(Math.sin(angle) * 6.2, 0, -Math.cos(angle) * 6.2);
    dummy.rotation.y = -angle;
    dummy.scale.set(1, barScale[i], 1);
    dummy.updateMatrix();
    bars.setMatrixAt(i, dummy.matrix);
  };
  for (let i = 0; i < BAR_COUNT; i++) placeBar(i);
  group.add(bars);

  const SPARKLES = 180;
  const sparkles = new THREE.Points(
    new THREE.BufferGeometry(),
    new THREE.PointsMaterial({ color: 0xffd9ec, size: 0.07, map: dotTexture(), transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }),
  );
  {
    const random = seeded(1);
    const position = new Float32Array(SPARKLES * 3);
    for (let i = 0; i < SPARKLES; i++) {
      const r = 1.4 + random() * 5.2;
      const a = random() * Math.PI * 2;
      position.set([Math.cos(a) * r, random() * 4.2, Math.sin(a) * r], i * 3);
    }
    sparkles.geometry.setAttribute('position', new THREE.BufferAttribute(position, 3));
    sparkles.frustumCulled = false;
    group.add(sparkles);
  }

  return {
    fog: new THREE.Fog(HORIZON, 9, 17),
    lights: { key: 0xfff3ea, keyIntensity: 2.4, ambient: 0xe6dcff, ambientIntensity: 1.0 },
    update({ beat, dt }) {
      const pulse = beatPulse(beat);
      for (let i = 0; i < rings.length; i++) {
        const f = beat + i * 0.5;
        rings[i].material.opacity = 0.35 + 0.55 * Math.pow(1 - (f - Math.floor(f)), 2);
      }
      for (let i = 0; i < BAR_COUNT; i++) {
        const wave = 0.5 + 0.5 * Math.sin(beat * Math.PI + i * 0.55);
        const target = 0.35 + 2.4 * wave * (0.55 + 0.45 * Math.abs(barSeed[i])) + 0.5 * pulse;
        barScale[i] += (target - barScale[i]) * Math.min(1, dt * 12);
        placeBar(i);
      }
      bars.instanceMatrix.needsUpdate = true;
      const p = sparkles.geometry.attributes.position;
      for (let i = 0; i < SPARKLES; i++) {
        let y = p.getY(i) + dt * (0.08 + 0.1 * ((i % 7) / 7));
        if (y > 4.2) y = 0;
        p.setY(i, y);
      }
      p.needsUpdate = true;
      sparkles.rotation.y += dt * 0.03;
    },
  };
}

// ---------------------------------------------------------------------------------------------
// studio: neutral seamless cyclorama for looking at the model; no animation
// ---------------------------------------------------------------------------------------------
function studio(group) {
  const BACK = new THREE.Color(0xe4e5e7);
  group.add(skyDome({
    top: { value: new THREE.Color(0xb4b8bf) },
    horizon: { value: BACK },
  }, `
    c = mix(horizon, top, smoothstep(0.0, 0.85, h));
  `));
  group.add(floorMesh(new THREE.MeshLambertMaterial({ color: 0xeeeef0 }))); // lit, it matches the backdrop
  return {
    fog: new THREE.Fog(BACK, 12, 45),
    lights: { key: 0xffffff, keyIntensity: 2.4, ambient: 0xffffff, ambientIntensity: 1.0 },
    update() {},
  };
}

// ---------------------------------------------------------------------------------------------
// sakura: spring daylight, a ring of cherry trees, distant hills and falling petals
// ---------------------------------------------------------------------------------------------
function sakura(group) {
  const HAZE = new THREE.Color(0xeaf1f5);
  const MIST = new THREE.Color(0xc8dcc6); // fog over the lawn and the foot of the hills
  const random = seeded(7);
  const sky = skyDome({
    time: { value: 0 },
    top: { value: new THREE.Color(0x4f8fdb) },
    mid: { value: new THREE.Color(0x96c4ef) },
    horizon: { value: HAZE },
    sunDir: { value: KEY_DIRECTION.clone() }, // the sun is where the key light comes from
    hillFar: { value: new THREE.Color(0x9fbccb) },
    hillNear: { value: new THREE.Color(0x86ab8f) },
    mist: { value: MIST },
  }, `
    c = mix(horizon, mid, smoothstep(0.0, 0.25, h));
    c = mix(c, top, smoothstep(0.2, 0.9, h));
    float s = max(dot(d, sunDir), 0.0);
    c += vec3(1.0, 0.95, 0.85) * (smoothstep(0.9994, 0.9996, s) * 1.5 + pow(s, 12.0) * 0.25);
    if (h > 0.0) { // fair-weather clouds on a plane overhead
      vec2 q = d.xz / (h + 0.12) * 0.9 + vec2(time * 0.004, 0.0);
      float cloud = smoothstep(0.52, 0.8, fbm(q));
      c = mix(c, vec3(1.0), cloud * 0.75 * smoothstep(0.02, 0.2, h));
    }
    vec2 ring = normalize(d.xz + 1e-6);
    float far = 0.035 + 0.06 * fbm(ring * 2.2 + 5.0);
    float near = 0.01 + 0.045 * fbm(ring * 3.7 + 1.0);
    c = mix(c, mix(mist, hillFar, smoothstep(-0.02, 0.04, h)), smoothstep(far + 0.002, far - 0.002, h));
    c = mix(c, mix(mist, hillNear, smoothstep(-0.02, 0.03, h)), smoothstep(near + 0.002, near - 0.002, h));
  `);
  group.add(sky);

  const grass = canvasTexture(128, (ctx, size) => {
    ctx.fillStyle = '#9cc77a';
    ctx.fillRect(0, 0, size, size);
    const shades = ['#8dbb6c', '#a9d186', '#93c071', '#b3d78f'];
    for (let i = 0; i < 900; i++) {
      ctx.fillStyle = shades[i % shades.length];
      ctx.fillRect(Math.floor(random() * size), Math.floor(random() * size), 2, 2 + Math.floor(random() * 3));
    }
  });
  grass.wrapS = grass.wrapT = THREE.RepeatWrapping;
  grass.repeat.set(FLOOR_RADIUS, FLOOR_RADIUS); // 2 m tiles
  grass.anisotropy = 8;
  group.add(floorMesh(new THREE.MeshLambertMaterial({ map: grass })));

  // trees: tapered trunks plus clusters of low-poly blossom blobs, all beyond the camera's orbit
  const TREES = 12;
  const BLOBS = 6;
  const trunks = new THREE.InstancedMesh(
    new THREE.CylinderGeometry(0.13, 0.26, 2.6, 7).translate(0, 1.3, 0),
    new THREE.MeshStandardMaterial({ color: 0x6b4a3a, roughness: 1, flatShading: true }),
    TREES,
  );
  const blossoms = new THREE.InstancedMesh(
    new THREE.IcosahedronGeometry(1, 1),
    new THREE.MeshStandardMaterial({ roughness: 0.9, flatShading: true }),
    TREES * BLOBS,
  );
  const dummy = new THREE.Object3D();
  const color = new THREE.Color();
  const pinks = [0xffd3e1, 0xffbcd2, 0xf7a6c4, 0xffe6ee];
  for (let t = 0; t < TREES; t++) {
    const angle = (t / TREES) * Math.PI * 2 + (random() - 0.5) * 0.35;
    const radius = 10.5 + random() * 5;
    const x = Math.sin(angle) * radius;
    const z = -Math.cos(angle) * radius;
    const size = 0.85 + random() * 0.4;
    dummy.position.set(x, 0, z);
    dummy.rotation.set((random() - 0.5) * 0.2, random() * 6.28, (random() - 0.5) * 0.2);
    dummy.scale.setScalar(size);
    dummy.updateMatrix();
    trunks.setMatrixAt(t, dummy.matrix);
    for (let b = 0; b < BLOBS; b++) {
      const a = (b / BLOBS) * Math.PI * 2 + random();
      const spread = b === 0 ? 0 : 0.7 + random() * 0.6;
      dummy.position.set(x + Math.cos(a) * spread * size, (2.7 + random() * 0.9 - (b === 0 ? -0.3 : 0)) * size, z + Math.sin(a) * spread * size);
      dummy.rotation.set(random() * 3, random() * 3, random() * 3);
      dummy.scale.set(1, 0.8, 1).multiplyScalar((0.8 + random() * 0.45) * size);
      dummy.updateMatrix();
      blossoms.setMatrixAt(t * BLOBS + b, dummy.matrix);
      blossoms.setColorAt(t * BLOBS + b, color.setHex(pinks[(t + b) % pinks.length]));
    }
  }
  group.add(trunks, blossoms);

  // petals: one flat oval shape, used both lying on the lawn and drifting down
  const petalGeometry = new THREE.CircleGeometry(0.035, 6).scale(1, 0.6, 1);
  const petalMaterial = new THREE.MeshLambertMaterial({ color: 0xffc4d8, side: THREE.DoubleSide });
  petalMaterial.onBeforeCompile = (shader) => { // drop petals that drift right up to the lens
    shader.vertexShader = shader.vertexShader.replace('#include <project_vertex>',
      '#include <project_vertex>\n  if (-mvPosition.z < 1.0) gl_Position = vec4(0.0, 0.0, -2.0, 1.0);');
  };
  const GROUND_PETALS = 320;
  const lying = new THREE.InstancedMesh(petalGeometry, petalMaterial, GROUND_PETALS);
  for (let i = 0; i < GROUND_PETALS; i++) {
    const a = random() * Math.PI * 2;
    const r = 3.5 + Math.pow(random(), 0.7) * 11;
    dummy.position.set(Math.cos(a) * r, 0.004, Math.sin(a) * r);
    dummy.rotation.set(-Math.PI / 2, 0, random() * 6.28);
    dummy.scale.setScalar(0.8 + random() * 0.6);
    dummy.updateMatrix();
    lying.setMatrixAt(i, dummy.matrix);
  }
  lying.receiveShadow = true;
  group.add(lying);

  const FALLING = 240;
  const HEIGHT = 5.5;
  const falling = new THREE.InstancedMesh(petalGeometry, petalMaterial, FALLING);
  falling.frustumCulled = false;
  const petal = new Float32Array(FALLING * 6); // x, z, phase, fall speed, spin, sway
  for (let i = 0; i < FALLING; i++) {
    const a = random() * Math.PI * 2;
    const r = 1.2 + random() * 9;
    petal.set([Math.cos(a) * r, Math.sin(a) * r, random(), 0.25 + random() * 0.25, 0.6 + random() * 1.6, random() * 6.28], i * 6);
  }
  group.add(falling);

  return {
    fog: new THREE.Fog(MIST, 14, 60),
    lights: { key: 0xfff6ec, keyIntensity: 2.6, ambient: 0xeef3ff, ambientIntensity: 1.15 },
    update({ time }) {
      sky.material.uniforms.time.value = time;
      // positions are a pure function of time, so pausing or seeking never bunches them up
      for (let i = 0; i < FALLING; i++) {
        const o = i * 6;
        const fall = time * petal[o + 3] + petal[o + 2] * HEIGHT;
        const y = HEIGHT - (fall % HEIGHT);
        const sway = petal[o + 5] + time * 0.8;
        dummy.position.set(petal[o] + Math.sin(sway) * 0.35 + (fall % HEIGHT) * 0.25, y, petal[o + 1] + Math.cos(sway * 0.7) * 0.25);
        dummy.rotation.set(time * petal[o + 4], sway, time * petal[o + 4] * 0.6);
        dummy.scale.setScalar(1);
        dummy.updateMatrix();
        falling.setMatrixAt(i, dummy.matrix);
      }
      falling.instanceMatrix.needsUpdate = true;
    },
  };
}

// ---------------------------------------------------------------------------------------------
// beach: a sandbar at sunset; the sea is drawn by the sky shader (a ray-plane hit below the
// horizon), so it reaches the horizon with no geometry edge and costs no extra draw call
// ---------------------------------------------------------------------------------------------
const shoreRadius = (a) => 9 + 0.45 * Math.sin(3 * a + 1.3) + 0.25 * Math.sin(7 * a + 0.4) + 0.15 * Math.sin(13 * a + 2.1);

function beach(group) {
  const HORIZON = new THREE.Color(0xffa070);
  const sky = skyDome({
    time: { value: 0 },
    top: { value: new THREE.Color(0x26296a) },
    mid: { value: new THREE.Color(0x8e4f90) },
    horizon: { value: HORIZON },
    sunCol: { value: new THREE.Color(0xffd890) },
    sunDir: { value: new THREE.Vector3(0.2, 0.05, -1).normalize() },
    deep: { value: new THREE.Color(0x1b2152) },
    shallow: { value: new THREE.Color(0x2c7488) },
  }, `
    float s = max(dot(d, sunDir), 0.0);
    if (h >= 0.0) {
      c = mix(horizon, mid, smoothstep(0.0, 0.2, h));
      c = mix(c, top, smoothstep(0.15, 0.7, h));
      c += sunCol * (pow(s, 6.0) * 0.35 + pow(s, 80.0) * 0.5);
      // long streaky clouds, lit pink-orange, brighter towards the sun
      vec2 q = d.xz / (h + 0.04) * vec2(0.35, 1.2) + vec2(time * 0.006, 0.0);
      float cloud = smoothstep(0.5, 0.78, fbm(q)) * smoothstep(0.03, 0.09, h) * smoothstep(0.45, 0.2, h);
      c = mix(c, mix(vec3(0.75, 0.38, 0.52), vec3(1.0, 0.72, 0.5), pow(s, 4.0)), cloud * 0.85);
      c = mix(c, vec3(1.0, 0.95, 0.8) * 1.3, smoothstep(0.99895, 0.9991, s)); // the sun disc
    } else {
      float t = (cameraPosition.y + 0.05) / -d.y;
      vec3 p = cameraPosition + d * t;
      // slope of a few directional swells plus ripples; ripples fade with distance to avoid shimmer
      vec2 g = vec2(0.0);
      g += vec2(0.8, 0.6) * 0.045 * cos(dot(p.xz, vec2(0.8, 0.6)) * 0.9 + time * 1.1);
      g += vec2(-0.5, 0.86) * 0.042 * cos(dot(p.xz, vec2(-0.5, 0.86)) * 1.7 + time * 1.6);
      float fine = 1.0 / (1.0 + t * 0.06);
      g += vec2(0.2, -0.98) * 0.04 * fine * cos(dot(p.xz, vec2(0.2, -0.98)) * 3.1 + time * 2.3);
      g += vec2(-0.9, -0.3) * 0.035 * fine * cos(dot(p.xz, vec2(-0.9, -0.3)) * 6.3 + time * 3.1);
      g += vec2(0.6, -0.8) * 0.03 * fine * cos(dot(p.xz, vec2(0.6, -0.8)) * 11.0 + time * 4.0);
      vec3 n = normalize(vec3(-g.x, 1.0, -g.y));
      vec3 r = reflect(d, n);
      r.y = abs(r.y);
      vec3 sky = mix(horizon, mid, smoothstep(0.0, 0.2, r.y));
      sky = mix(sky, top, smoothstep(0.15, 0.7, r.y));
      float fres = 0.03 + 0.97 * pow(1.0 - max(dot(n, -d), 0.0), 5.0);
      float radial = length(p.xz);
      float a = atan(p.z, p.x);
      float shore = 9.0 + 0.45 * sin(3.0 * a + 1.3) + 0.25 * sin(7.0 * a + 0.4) + 0.15 * sin(13.0 * a + 2.1);
      vec3 water = mix(shallow, deep, smoothstep(shore, shore + 9.0, radial));
      c = mix(water, sky, fres);
      float rs = max(dot(r, sunDir), 0.0);
      c += sunCol * (pow(rs, 400.0) * 3.0 + pow(rs, 40.0) * 0.3);
      // foam: a wet line hugging the sand and a breaking wave washing in and out
      float wash = shore + 0.45 + 0.35 * sin(time * 0.9 + a * 2.0);
      float foam = smoothstep(0.4, 0.0, abs(radial - wash)) * (0.45 + 0.55 * noise(p.xz * 4.0 + time * 0.4));
      foam += smoothstep(0.3, 0.0, radial - shore) * 0.7;
      c = mix(c, vec3(1.0, 0.93, 0.88), clamp(foam, 0.0, 1.0) * 0.75);
      c = mix(c, horizon, smoothstep(-0.05, 0.0, h) * 0.6); // haze on the far water
    }
  `);
  group.add(sky);

  // sand: a fan out to the wiggly shoreline, darker (wet) on the outer ring
  {
    const SEG = 160;
    const position = [0, 0, 0];
    const colors = [];
    const dry = new THREE.Color(0xe9c9a2);
    const wet = new THREE.Color(0xa88466);
    dry.toArray(colors, 0);
    for (let i = 0; i < SEG; i++) {
      const a = (i / SEG) * Math.PI * 2;
      const r = shoreRadius(a);
      for (const [k, tint] of [[0.86, dry], [1, wet]]) {
        position.push(Math.cos(a) * r * k, 0, Math.sin(a) * r * k);
        colors.push(tint.r, tint.g, tint.b);
      }
    }
    const index = [];
    for (let i = 0; i < SEG; i++) {
      const j = (i + 1) % SEG;
      const ai = 1 + i * 2; const aj = 1 + j * 2; // inner ring; +1 is the outer ring
      index.push(0, aj, ai, ai, aj, aj + 1, ai, aj + 1, ai + 1);
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
    geometry.setAttribute('normal', new THREE.Float32BufferAttribute(position.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    geometry.setIndex(index);
    const sand = new THREE.Mesh(geometry, new THREE.MeshLambertMaterial({ vertexColors: true }));
    sand.receiveShadow = true;
    group.add(sand);
  }

  // palms near the shore, leaning out to sea; trunk and fronds are one vertex-coloured mesh
  {
    const fronds = [];
    const LEAVES = 9;
    const SEG = 6;
    const indices = [];
    for (let k = 0; k < LEAVES; k++) {
      const yaw = (k / LEAVES) * Math.PI * 2 + 0.3 * Math.sin(k * 7.1);
      const length = 1.8 + 0.35 * Math.sin(k * 3.3);
      const lift = 0.55 + 0.25 * Math.cos(k * 5.7);
      const base = fronds.length / 3;
      for (let s = 0; s <= SEG; s++) {
        const u = s / SEG;
        const along = u * length;
        const y = u * lift - u * u * (lift + 1.0);
        const half = 0.3 * Math.sin(Math.PI * Math.min(1, u * 1.1)) + 0.015;
        for (const side of [-1, 0, 1]) {
          const lz = side * half; // the leaf is folded: edges hang below the midrib
          fronds.push(along * Math.cos(yaw) - lz * Math.sin(yaw), y - Math.abs(side) * half * 0.4, along * Math.sin(yaw) + lz * Math.cos(yaw));
        }
      }
      for (let s = 0; s < SEG; s++) {
        for (let col = 0; col < 2; col++) {
          const a = base + s * 3 + col;
          indices.push(a, a + 3, a + 1, a + 1, a + 3, a + 4);
        }
      }
    }
    const frondGeometry = new THREE.BufferGeometry();
    frondGeometry.setAttribute('position', new THREE.Float32BufferAttribute(fronds, 3));
    frondGeometry.setIndex(indices);
    frondGeometry.computeVertexNormals();
    const TOP = new THREE.Vector3(1.0, 4.1, 0);
    frondGeometry.translate(TOP.x, TOP.y, TOP.z);
    const trunk = new THREE.TubeGeometry(new THREE.QuadraticBezierCurve3(new THREE.Vector3(0, 0, 0), new THREE.Vector3(0.1, 2.3, 0), TOP), 16, 0.13, 6);
    const crown = new THREE.SphereGeometry(0.2, 8, 6).translate(TOP.x, TOP.y - 0.05, TOP.z);
    const palmGeometry = mergeParts([
      { geometry: trunk, color: 0x8c6a4c },
      { geometry: frondGeometry, color: 0x3e7d3c },
      { geometry: crown, color: 0x5a4a2e },
    ]);
    const spots = [[2.1, 7.2, 1.0], [2.45, 7.4, 0.85], [3.85, 6.9, 1.1], [0.9, 7.6, 0.9], [5.2, 7.3, 0.95]]; // angle from +Z, radius, size
    const palms = new THREE.InstancedMesh(palmGeometry, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, side: THREE.DoubleSide }), spots.length);
    const dummy = new THREE.Object3D();
    spots.forEach(([angle, radius, size], i) => {
      dummy.position.set(Math.sin(angle) * radius, 0, Math.cos(angle) * radius);
      dummy.rotation.set(0, angle - Math.PI / 2, 0); // local +X (the lean) points away from the centre
      dummy.scale.setScalar(size);
      dummy.updateMatrix();
      palms.setMatrixAt(i, dummy.matrix);
    });
    group.add(palms);
  }

  return {
    fog: new THREE.Fog(HORIZON, 12, 40),
    lights: { key: 0xffe4cc, keyIntensity: 2.5, ambient: 0xe8dcff, ambientIntensity: 1.0 },
    update({ time }) {
      sky.material.uniforms.time.value = time;
    },
  };
}

// ---------------------------------------------------------------------------------------------
// synthwave: striped retro sun, wireframe mountains and a scrolling neon grid that pulses on the beat
// ---------------------------------------------------------------------------------------------
function synthwave(group) {
  const FOG = new THREE.Color(0x24093f);
  const random = seeded(3);
  const sky = skyDome({
    time: { value: 0 },
    pulse: { value: 0 },
    top: { value: new THREE.Color(0x080320) },
    mid: { value: new THREE.Color(0x3b0f5e) },
    horizon: { value: FOG },
    glow: { value: new THREE.Color(0xff3e9e) },
    sunDir: { value: new THREE.Vector3(0, 0.085, -1).normalize() },
    sunTop: { value: new THREE.Color(0xffe36b) },
    sunBottom: { value: new THREE.Color(0xff2b8c) },
  }, `
    c = mix(horizon, mid, smoothstep(0.0, 0.12, h));
    c = mix(c, top, smoothstep(0.12, 0.75, h));
    c += vec3(0.8, 0.85, 1.0) * stars(d, 150.0, 0.07, time) * smoothstep(0.08, 0.35, h);
    c += glow * 0.55 * exp(-max(h, 0.0) * 22.0) * smoothstep(-0.012, 0.004, h); // horizon glow, above the floor only
    vec3 right = normalize(cross(sunDir, vec3(0.0, 1.0, 0.0)));
    vec3 up = cross(right, sunDir);
    vec2 uv = vec2(dot(d, right), dot(d, up)) / 0.15;
    float front = step(0.0, dot(d, sunDir));
    float r = length(uv);
    float disc = smoothstep(1.0, 0.985, r) * front;
    // horizontal slots through the lower half, wider towards the bottom, drifting down
    float band = fract(uv.y * 6.0 + time * 0.25);
    float gap = smoothstep(0.3, -0.9, uv.y) * 0.7;
    disc *= 1.0 - step(band, gap) * step(0.07, gap); // no hairline slots where the gap is tiny
    c += glow * (0.3 + 0.25 * pulse) * exp(-max(r - 1.0, 0.0) * 3.0) * front;
    c = mix(c, mix(sunBottom, sunTop, smoothstep(-0.9, 0.8, uv.y)), disc);
  `);
  group.add(sky);

  const grid = canvasTexture(128, (ctx, size) => {
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, size, size);
    ctx.strokeStyle = 'rgba(255, 60, 190, 0.35)'; // soft halo under the line
    ctx.lineWidth = 12;
    ctx.strokeRect(0, 0, size, size);
    ctx.strokeStyle = '#ff5ad2';
    ctx.lineWidth = 4;
    ctx.strokeRect(0, 0, size, size);
  });
  grid.wrapS = grid.wrapT = THREE.RepeatWrapping;
  grid.repeat.set(FLOOR_RADIUS, FLOOR_RADIUS); // 2 m squares
  grid.anisotropy = 8;
  const floorMaterial = new THREE.MeshLambertMaterial({ color: 0x2a1250, emissive: 0xffffff, emissiveMap: grid, emissiveIntensity: 1 });
  group.add(floorMesh(floorMaterial));

  // a ring of jagged mountains, low in front of the sun; drawn unfogged as silhouettes
  {
    const SEG = 120;
    const RADIUS = 31;
    const peaks = [];
    for (let i = 0; i <= SEG; i++) {
      const a = (i / SEG) * Math.PI * 2;
      const fromSun = Math.abs(Math.atan2(Math.sin(a), -Math.cos(a))); // 0 towards -Z
      const valley = THREE.MathUtils.smoothstep(fromSun, 0.18, 0.75);
      const jag = i % SEG === 0 ? 0.5 : random();
      peaks.push(0.4 + valley * (0.8 + 2.0 * (0.5 + 0.5 * Math.sin(a * 5 + 1)) * (0.4 + 0.6 * jag)));
    }
    peaks[SEG] = peaks[0];
    const position = [];
    const lines = [];
    for (let i = 0; i <= SEG; i++) {
      const a = (i / SEG) * Math.PI * 2;
      const x = Math.sin(a) * RADIUS;
      const z = -Math.cos(a) * RADIUS;
      position.push(x, -0.5, z, x, peaks[i], z);
      if (i < SEG) {
        const a2 = ((i + 1) / SEG) * Math.PI * 2;
        lines.push(x, peaks[i], z, Math.sin(a2) * RADIUS, peaks[i + 1], -Math.cos(a2) * RADIUS);
        if (i % 2 === 0) lines.push(x, peaks[i], z, x * 1.002, 0, z * 1.002);
      }
    }
    const index = [];
    for (let i = 0; i < SEG; i++) {
      const b = i * 2;
      index.push(b, b + 1, b + 2, b + 1, b + 3, b + 2);
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
    geometry.setIndex(index);
    group.add(new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ color: 0x14052a, side: THREE.DoubleSide, fog: false })));
    const edges = new THREE.BufferGeometry();
    edges.setAttribute('position', new THREE.Float32BufferAttribute(lines, 3));
    group.add(new THREE.LineSegments(edges, new THREE.LineBasicMaterial({ color: 0x3ee8ff, transparent: true, opacity: 0.7, blending: THREE.AdditiveBlending, depthWrite: false, fog: false })));
  }

  const glow = floorGlow(1.7, 0x4fe3ff, 0.35);
  group.add(glow);

  return {
    fog: new THREE.Fog(FOG, 12, 40),
    lights: { key: 0xfff0f8, keyIntensity: 2.3, ambient: 0xebe0ff, ambientIntensity: 1.05 },
    update({ time, beat, focus }) {
      const pulse = beatPulse(beat);
      sky.material.uniforms.time.value = time;
      sky.material.uniforms.pulse.value = pulse;
      grid.offset.y = (time * 0.5) % 1; // the grid rolls towards the viewer
      floorMaterial.emissiveIntensity = 0.75 + 0.9 * pulse;
      glow.material.opacity = 0.25 + 0.35 * pulse;
      if (focus) glow.position.set(focus.x, 0.012, focus.z);
    },
  };
}

// ---------------------------------------------------------------------------------------------
// city: a moonlit rooftop high above the streets. The city below is drawn by the sky shader (a
// ray hitting the street plane), towers around are one instanced box with a window shader.
// ---------------------------------------------------------------------------------------------
const STREET = -45; // street level, metres below the roof
const ROOF = 8;     // half size of the roof the dancer is on

function city(group) {
  const FOG = new THREE.Color(0x1d2142);
  const random = seeded(11);
  const sky = skyDome({
    time: { value: 0 },
    top: { value: new THREE.Color(0x03061a) },
    mid: { value: new THREE.Color(0x0f1a3c) },
    horizon: { value: FOG },
    cityGlow: { value: new THREE.Color(0x8a5a78) },
    warm: { value: new THREE.Color(0xffb35c) },
    cool: { value: new THREE.Color(0x9cc8ff) },
    moonDir: { value: new THREE.Vector3(-0.42, 0.42, -1).normalize() },
  }, `
    if (h >= 0.0) {
      c = mix(horizon, mid, smoothstep(0.0, 0.25, h));
      c = mix(c, top, smoothstep(0.2, 0.85, h));
      c += cityGlow * 0.5 * exp(-h * 9.0); // light pollution
      c += vec3(0.85, 0.9, 1.0) * stars(d, 130.0, 0.06, time) * smoothstep(0.1, 0.45, h);
      vec3 right = normalize(cross(moonDir, vec3(0.0, 1.0, 0.0)));
      vec3 up = cross(right, moonDir);
      vec2 uv = vec2(dot(d, right), dot(d, up)) / 0.045;
      float front = step(0.0, dot(d, moonDir));
      float r = length(uv);
      float disc = smoothstep(1.0, 0.94, r) * front;
      vec3 moon = vec3(1.0, 0.97, 0.9) * (0.78 + 0.4 * (fbm(uv * 2.2 + 3.0) - 0.5));
      c += vec3(0.55, 0.62, 0.85) * 0.22 * exp(-max(r - 1.0, 0.0) * 0.45) * front;
      c = mix(c, moon, disc);
    } else {
      // streets: 36 m blocks, glowing avenues and scattered lit windows seen from above
      float t = (cameraPosition.y - ${STREET.toFixed(1)}) / -d.y;
      vec2 p = (cameraPosition + d * t).xz;
      vec2 f = abs(fract(p / 36.0) - 0.5) * 36.0;
      float street = smoothstep(13.0, 14.0, max(f.x, f.y));
      vec2 cell = floor(p / 2.5);
      float r = hash12(cell);
      float lit = step(0.82, r) * (1.0 - street);
      float lamps = street * (0.5 + 0.5 * step(0.5, fract((p.x + p.y) / 9.0)));
      vec3 lights = warm * lamps * 0.55 + mix(warm, cool, step(0.6, hash12(cell + 7.0))) * lit * (0.4 + 0.6 * r);
      // far away the pattern is finer than a pixel: fade it to its average brightness
      lights = mix(lights, warm * 0.16, smoothstep(120.0, 500.0, t));
      c = horizon * 0.35 + lights;
      c = mix(c, horizon + cityGlow * 0.5, smoothstep(-0.18, 0.0, h)); // haze towards the horizon
    }
  `);
  group.add(sky);

  // roof: paved, with a low parapet; the dancer has 8 m in every direction
  const tiles = canvasTexture(128, (ctx, size) => {
    ctx.fillStyle = '#7c8296';
    ctx.fillRect(0, 0, size, size);
    for (let i = 0; i < 400; i++) { // speckle so the stone is not flat
      ctx.fillStyle = random() < 0.5 ? '#737a8e' : '#858b9e';
      ctx.fillRect(Math.floor(random() * size), Math.floor(random() * size), 2, 2);
    }
    ctx.strokeStyle = '#5c6276';
    ctx.lineWidth = 3;
    ctx.strokeRect(0, 0, size, size);
  });
  tiles.wrapS = tiles.wrapT = THREE.RepeatWrapping;
  tiles.repeat.set((ROOF * 2) / 1.6, (ROOF * 2) / 1.6); // 1.6 m paving slabs
  tiles.anisotropy = 8;
  const roof = new THREE.Mesh(new THREE.PlaneGeometry(ROOF * 2, ROOF * 2), new THREE.MeshLambertMaterial({ color: 0x8a90a8, map: tiles }));
  roof.rotation.x = -Math.PI / 2;
  roof.receiveShadow = true;
  group.add(roof);

  const parapet = mergeParts([0, 1, 2, 3].map((side) => {
    const wall = new THREE.BoxGeometry(ROOF * 2 + 0.3, 0.55, 0.3).translate(0, 0.275, ROOF);
    return { geometry: wall.rotateY((side * Math.PI) / 2), color: 0x4a5068 };
  }));
  group.add(new THREE.Mesh(parapet, new THREE.MeshLambertMaterial({ vertexColors: true })));

  // towers: our own building under the roof plus a ring of others; windows from a small shader
  let towerUniforms;
  {
    const lots = [[0, 0, ROOF * 2, -STREET - 0.02, ROOF * 2]]; // x, z, width, height, depth
    // neighbours lower than our roof (seen when looking over the parapet), then a far ring of
    // towers that rise above it and make the skyline
    for (let i = 0; i < 56; i++) {
      const a = (i / 56) * Math.PI * 2 + random() * 0.1;
      const r = 22 + random() * 40;
      const width = 7 + random() * 8;
      lots.push([Math.sin(a) * r, -Math.cos(a) * r, width, -5 - random() * 25 - STREET, width * (0.7 + random() * 0.6)]);
    }
    for (let i = 0; i < 26; i++) {
      const a = (i / 26) * Math.PI * 2 + random() * 0.15;
      const r = 48 + random() * 26;
      const width = 6 + random() * 6;
      lots.push([Math.sin(a) * r, -Math.cos(a) * r, width, 2 + random() * random() * 22 - STREET, width * (0.7 + random() * 0.6)]);
    }
    const towers = new THREE.InstancedMesh(
      new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0),
      new THREE.ShaderMaterial({
        fog: false,
        uniforms: {
          time: { value: 0 },
          haze: { value: FOG },
          wall: { value: new THREE.Color(0x161a2e) },
          warm: { value: new THREE.Color(0xffcf86) },
          cool: { value: new THREE.Color(0xa9d4ff) },
        },
        vertexShader: `
          varying vec3 vWorld; varying vec3 vNormal; varying float vSeed;
          void main() {
            mat4 m = modelMatrix * instanceMatrix;
            vec4 world = m * vec4(position, 1.0);
            vWorld = world.xyz;
            vNormal = mat3(m) * normal;
            vSeed = fract(sin(dot(instanceMatrix[3].xz, vec2(12.9898, 78.233))) * 43758.5453);
            gl_Position = projectionMatrix * viewMatrix * world;
          }`,
        fragmentShader: `
          uniform float time; uniform vec3 haze; uniform vec3 wall; uniform vec3 warm; uniform vec3 cool;
          varying vec3 vWorld; varying vec3 vNormal; varying float vSeed;
          float hash12(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
          void main() {
            vec3 n = normalize(vNormal);
            vec3 c = wall * 0.6;
            if (n.y < 0.5) {
              vec2 t = normalize(vec2(-n.z, n.x));
              vec2 g = vec2(dot(vWorld.xz, t) / 1.3, vWorld.y / 1.0);
              vec2 cell = floor(g); vec2 f = fract(g);
              float win = step(0.2, f.x) * step(f.x, 0.8) * step(0.3, f.y) * step(f.y, 0.78);
              float r = hash12(cell + vSeed * 97.0);
              float on = step(0.62, fract(r + floor(time * 0.04 + r * 13.0) * 0.618)); // windows switch now and then
              vec3 light = mix(warm, cool, step(0.72, hash12(cell + vSeed * 13.0))) * (0.5 + 0.6 * r);
              c = wall * (0.85 + 0.35 * abs(n.x));
              c = mix(c, light, win * on);
            }
            float dist = length(vWorld - cameraPosition);
            c = mix(c, haze, smoothstep(15.0, 110.0, dist) * 0.7);
            gl_FragColor = vec4(c, 1.0);
            #include <colorspace_fragment>
          }`,
      }),
      lots.length,
    );
    const dummy = new THREE.Object3D();
    lots.forEach(([x, z, width, height, depth], i) => {
      dummy.position.set(x, STREET, z);
      dummy.rotation.set(0, i === 0 ? 0 : Math.atan2(x, z) + (random() - 0.5) * 0.3, 0);
      dummy.scale.set(width, height, depth);
      dummy.updateMatrix();
      towers.setMatrixAt(i, dummy.matrix);
    });
    towers.frustumCulled = false; // our own building wraps the camera
    group.add(towers);
    towerUniforms = towers.material.uniforms;
  }

  const glow = floorGlow(1.9, 0xbcd0ff, 0.22); // pool of lamp light around the dancer
  group.add(glow);

  return {
    fog: new THREE.Fog(FOG, 14, 60),
    lights: { key: 0xdfe6ff, keyIntensity: 2.1, ambient: 0xdcdcff, ambientIntensity: 1.0 },
    update({ time, focus }) {
      sky.material.uniforms.time.value = time;
      towerUniforms.time.value = time;
      if (focus) glow.position.set(focus.x, 0.012, focus.z);
    },
  };
}

// ---------------------------------------------------------------------------------------------
// aurora: a snowfield under northern lights, pines on the horizon, gentle snowfall
// ---------------------------------------------------------------------------------------------
function aurora(group) {
  const HORIZON = new THREE.Color(0x46658a);
  const random = seeded(5);
  const sky = skyDome({
    time: { value: 0 },
    pulse: { value: 0 },
    top: { value: new THREE.Color(0x020610) },
    mid: { value: new THREE.Color(0x0b223f) },
    horizon: { value: HORIZON },
    green: { value: new THREE.Color(0x3dffa8) },
    violet: { value: new THREE.Color(0x9a62ff) },
  }, `
    c = mix(horizon, mid, smoothstep(0.0, 0.22, h));
    c = mix(c, top, smoothstep(0.2, 0.8, h));
    c += vec3(0.85, 0.9, 1.0) * stars(d, 160.0, 0.1, time) * smoothstep(0.04, 0.3, h);
    if (h > 0.0) {
      vec2 ring = normalize(d.xz + 1e-6);
      float north = 0.25 + 0.75 * smoothstep(-0.4, 0.7, -ring.y); // strongest towards -Z
      for (int k = 0; k < 2; k++) {
        float fk = float(k);
        // lower edge of the curtain wanders with azimuth and time; streaks run straight up
        float edge = 0.07 + 0.07 * fk + 0.04 * sin(dot(ring, vec2(2.3, 1.7)) * (2.0 + fk) + time * 0.08 + fk * 2.0) + 0.06 * fbm(ring * 3.0 + time * 0.03 + fk * 5.0);
        float above = h - edge;
        float curtain = smoothstep(-0.015, 0.02, above) * exp(-max(above, 0.0) * (5.0 + fk * 2.0));
        float rays = 0.35 + 0.65 * noise(ring * (34.0 + fk * 9.0) + vec2(time * 0.15, fk * 3.0));
        vec3 col = mix(green, violet, smoothstep(0.0, 0.3, above));
        c += col * curtain * rays * north * (0.55 - 0.15 * fk) * (0.85 + 0.25 * pulse);
      }
    }
  `);
  group.add(sky);

  const snow = new THREE.MeshLambertMaterial({ color: 0xc4d3e8 });
  group.add(floorMesh(snow));

  // drifts: flattened half-spheres sharing the floor material, so they read as the same snow
  const DRIFTS = 26;
  const drifts = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 20, 8, 0, Math.PI * 2, 0, Math.PI / 2), snow, DRIFTS);
  const dummy = new THREE.Object3D();
  for (let i = 0; i < DRIFTS; i++) {
    const a = random() * Math.PI * 2;
    const r = 6 + random() * 22;
    dummy.position.set(Math.cos(a) * r, -0.02, Math.sin(a) * r);
    dummy.rotation.set(0, random() * 6.28, 0);
    dummy.scale.set(2 + random() * 3, 0.12 + random() * 0.22, 1.5 + random() * 2); // low enough to see over
    dummy.updateMatrix();
    drifts.setMatrixAt(i, dummy.matrix);
  }
  drifts.receiveShadow = true;
  group.add(drifts);

  // pines: three stacked cones on a stub of trunk, instanced around the clearing
  const pineGeometry = mergeParts([
    { geometry: new THREE.CylinderGeometry(0.1, 0.12, 0.6, 5).translate(0, 0.3, 0), color: 0x4a3426 },
    { geometry: new THREE.ConeGeometry(1.0, 1.6, 8).translate(0, 1.3, 0), color: 0x24453c },
    { geometry: new THREE.ConeGeometry(0.78, 1.4, 8).translate(0, 2.05, 0), color: 0x24453c },
    { geometry: new THREE.ConeGeometry(0.52, 1.1, 8).translate(0, 2.75, 0), color: 0x2b5046 },
  ]);
  const PINES = 46;
  const pines = new THREE.InstancedMesh(pineGeometry, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, flatShading: true }), PINES);
  const color = new THREE.Color();
  for (let i = 0; i < PINES; i++) {
    const a = (i / PINES) * Math.PI * 2 + random() * 0.12;
    const r = 16 + random() * 18;
    dummy.position.set(Math.sin(a) * r, 0, Math.cos(a) * r);
    dummy.rotation.set(0, random() * 6.28, 0);
    dummy.scale.setScalar(0.9 + random() * 0.7);
    dummy.updateMatrix();
    pines.setMatrixAt(i, dummy.matrix);
    pines.setColorAt(i, color.setScalar(0.8 + random() * 0.4));
  }
  group.add(pines);

  // snowfall: positions are a pure function of time (stays put while paused, never bunches up)
  const FLAKES = 500;
  const HEIGHT = 7;
  const flake = new Float32Array(FLAKES * 4); // x, z, phase, speed
  for (let i = 0; i < FLAKES; i++) {
    const a = random() * Math.PI * 2;
    const r = Math.sqrt(random()) * 11;
    flake.set([Math.cos(a) * r, Math.sin(a) * r, random(), 0.35 + random() * 0.35], i * 4);
  }
  const flakes = new THREE.Points(
    new THREE.BufferGeometry(),
    new THREE.PointsMaterial({ color: 0xffffff, size: 0.06, map: dotTexture(), transparent: true, opacity: 0.9, depthWrite: false }),
  );
  flakes.material.onBeforeCompile = (shader) => { // flakes right at the lens would be big blurry blobs
    shader.vertexShader = shader.vertexShader.replace('#include <fog_vertex>',
      '#include <fog_vertex>\n  gl_PointSize *= smoothstep(0.8, 2.0, -mvPosition.z);');
  };
  flakes.geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(FLAKES * 3), 3));
  flakes.frustumCulled = false;
  group.add(flakes);

  return {
    fog: new THREE.Fog(HORIZON, 12, 45),
    lights: { key: 0xe6eeff, keyIntensity: 2.1, ambient: 0xd8e4ff, ambientIntensity: 1.1 },
    update({ time, beat }) {
      sky.material.uniforms.time.value = time;
      sky.material.uniforms.pulse.value = beatPulse(beat);
      const p = flakes.geometry.attributes.position.array;
      for (let i = 0; i < FLAKES; i++) {
        const o = i * 4;
        const fall = time * flake[o + 3] + flake[o + 2] * HEIGHT;
        const drift = flake[o + 2] * 40 + time * 0.5;
        p[i * 3] = flake[o] + Math.sin(drift) * 0.3;
        p[i * 3 + 1] = HEIGHT - (fall % HEIGHT);
        p[i * 3 + 2] = flake[o + 1] + Math.cos(drift * 0.8) * 0.3;
      }
      flakes.geometry.attributes.position.needsUpdate = true;
    },
  };
}

// ---------------------------------------------------------------------------------------------
// public entry point
// ---------------------------------------------------------------------------------------------
const BUILDERS = { neon, studio, sakura, beach, synthwave, city, aurora };

function disposeGroup(group) {
  const resources = new Set();
  group.traverse((object) => {
    if (object.geometry) resources.add(object.geometry);
    const materials = Array.isArray(object.material) ? object.material : object.material ? [object.material] : [];
    for (const material of materials) {
      resources.add(material);
      for (const value of Object.values(material)) if (value?.isTexture) resources.add(value);
      if (material.uniforms) for (const { value } of Object.values(material.uniforms)) if (value?.isTexture) resources.add(value);
    }
    if (object.isInstancedMesh) object.dispose(); // frees the instance attribute buffers
  });
  for (const resource of resources) resource.dispose();
}

/** Builds one stage. Nothing is added to a scene here. */
export function createStage(id) {
  const build = BUILDERS[id];
  if (!build) throw new Error(`Unknown stage "${id}"`);
  const group = new THREE.Group();
  group.name = `stage:${id}`;
  const { fog, lights, update } = build(group);
  group.traverse((object) => { object.castShadow = false; }); // only the dancer casts shadows
  return {
    id,
    group,
    fog,
    lights,
    update,
    dispose() {
      group.removeFromParent();
      disposeGroup(group);
    },
  };
}
