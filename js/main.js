import * as THREE from 'three';
import { IAP } from './iap.js';

// ---------------------------------------------------------------------------
// Save data / meta progression
// ---------------------------------------------------------------------------
const SAVE_KEY = 'migration_save_v1';

const UPGRADES = [
  { id: 'metabolism', name: 'Efficient Metabolism', desc: 'Food & water drain 7% slower per level', max: 5, base: 40 },
  { id: 'crop',       name: 'Deep Crop',            desc: '+20 max food per level',                 max: 5, base: 30 },
  { id: 'dew',        name: 'Dew Keeper',           desc: '+20 max water per level',                max: 5, base: 30 },
  { id: 'wings',      name: 'Strong Wings',         desc: '+5% flight speed per level',             max: 5, base: 50 },
  { id: 'eyes',       name: 'Keen Eyes',            desc: '+35% sense range per level',             max: 4, base: 35 },
  { id: 'agile',      name: 'Swift Tail',           desc: '+12% turn speed per level',              max: 3, base: 45 },
  { id: 'lucky',      name: 'Lucky Plumage',        desc: 'Power-ups appear 30% more often',        max: 3, base: 60 },
  { id: 'guardian',   name: 'Guardian Spirit',      desc: 'Begin every flight with a shield',       max: 1, base: 300 },
];

function loadSave() {
  try {
    const s = JSON.parse(localStorage.getItem(SAVE_KEY));
    if (s && typeof s === 'object') return { feathers: 0, best: 0, golden: false, upg: {}, ...s };
  } catch (e) { /* corrupted save -> fresh start */ }
  return { feathers: 0, best: 0, golden: false, upg: {} };
}
const save = loadSave();
function persist() { localStorage.setItem(SAVE_KEY, JSON.stringify(save)); }
function upgLvl(id) { return save.upg[id] || 0; }
function upgCost(u) { return Math.round(u.base * Math.pow(1.7, upgLvl(u.id)) / 5) * 5; }

// Derived player stats from upgrades
function playerStats() {
  return {
    drainMult:  1 - 0.07 * upgLvl('metabolism'),
    foodMax:    100 + 20 * upgLvl('crop'),
    waterMax:   100 + 20 * upgLvl('dew'),
    speedMult:  1 + 0.05 * upgLvl('wings'),
    senseRange: 130 * (1 + 0.35 * upgLvl('eyes')),
    turnMult:   1 + 0.12 * upgLvl('agile'),
    luckMult:   1 + 0.30 * upgLvl('lucky'),
    startShield: upgLvl('guardian') > 0,
  };
}

// ---------------------------------------------------------------------------
// Deterministic noise (value noise, 2 octaves) for terrain
// ---------------------------------------------------------------------------
function hash2(ix, iz) {
  let n = (ix * 374761393 + iz * 668265263) | 0;
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  n = n ^ (n >>> 16);
  return ((n >>> 0) / 4294967295) * 2 - 1;
}
function vnoise(x, z) {
  const ix = Math.floor(x), iz = Math.floor(z);
  const fx = x - ix, fz = z - iz;
  const u = fx * fx * (3 - 2 * fx), v = fz * fz * (3 - 2 * fz);
  const a = hash2(ix, iz), b = hash2(ix + 1, iz);
  const c = hash2(ix, iz + 1), d = hash2(ix + 1, iz + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
function terrainH(x, z) {
  return vnoise(x * 0.011, z * 0.011) * 11 + vnoise(x * 0.045, z * 0.045) * 2.6 - 2.2;
}
function mulberry32(seed) {
  let a = seed | 0;
  return function () {
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------------------------------------------------------------------------
// Biomes — the world shifts as you fly farther north
// ---------------------------------------------------------------------------
const BIOMES = [
  { grass: 0x66bb55, grassHi: 0x4a8f3f, sand: 0xe8d28a, rock: 0x8a8f98, tree: 0x3f9142, skyTop: 0x5d4a9e, skyBot: 0xff9e6b, sun: 0xffd9a0 },
  { grass: 0xc9a04a, grassHi: 0xa87838, sand: 0xe0c088, rock: 0x8f8578, tree: 0xcc5b33, skyTop: 0x4a5d9e, skyBot: 0xff8a5e, sun: 0xffc890 },
  { grass: 0x7a9a6a, grassHi: 0x5d7a55, sand: 0xb8b8a8, rock: 0x6d7b6f, tree: 0x2e6b4f, skyTop: 0x3f6fa8, skyBot: 0xd8c8b8, sun: 0xfff0d0 },
  { grass: 0xe8f0f5, grassHi: 0xc8dae5, sand: 0xd8e0e8, rock: 0x9fb2c0, tree: 0x4a90a8, skyTop: 0x2e3f7a, skyBot: 0xa8c8e8, sun: 0xe8f0ff },
];
const BIOME_LEN = 2000;
const _cA = new THREE.Color(), _cB = new THREE.Color(), _cOut = new THREE.Color();
function smoothstep(a, b, x) { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); }
function biomeColor(z, key) {
  const d = Math.max(0, -z) / BIOME_LEN;
  const i = Math.floor(d) % BIOMES.length;
  const j = (i + 1) % BIOMES.length;
  const t = smoothstep(0.72, 1, d - Math.floor(d));
  _cA.setHex(BIOMES[i][key]); _cB.setHex(BIOMES[j][key]);
  return _cOut.lerpColors(_cA, _cB, t);
}

// ---------------------------------------------------------------------------
// Renderer / scene / lights
// ---------------------------------------------------------------------------
const canvas = document.getElementById('game');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.15;

const scene = new THREE.Scene();
scene.fog = new THREE.Fog(0xff9e6b, 80, 420);

const camera = new THREE.PerspectiveCamera(62, window.innerWidth / window.innerHeight, 0.1, 2500);
camera.position.set(0, 16, 14);

const hemi = new THREE.HemisphereLight(0xffd9c0, 0x5a7a4a, 1.15);
scene.add(hemi);
const sun = new THREE.DirectionalLight(0xffd9a0, 1.7);
scene.add(sun);
scene.add(sun.target);

// Gradient sky dome
const skyUniforms = {
  topColor: { value: new THREE.Color(0x5d4a9e) },
  botColor: { value: new THREE.Color(0xff9e6b) },
};
const skyMat = new THREE.ShaderMaterial({
  uniforms: skyUniforms,
  side: THREE.BackSide,
  depthWrite: false,
  fog: false,
  vertexShader: `
    varying vec3 vDir;
    void main() {
      vDir = normalize(position);
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }`,
  fragmentShader: `
    uniform vec3 topColor; uniform vec3 botColor;
    varying vec3 vDir;
    void main() {
      float t = clamp(vDir.y * 1.6 + 0.18, 0.0, 1.0);
      gl_FragColor = vec4(mix(botColor, topColor, pow(t, 0.75)), 1.0);
    }`,
});
const sky = new THREE.Mesh(new THREE.SphereGeometry(1200, 20, 12), skyMat);
scene.add(sky);

// Soft glow texture for sun disc + beacon star
function makeGlowTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.35, 'rgba(255,255,255,0.55)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(c);
}
const glowTex = makeGlowTexture();

const sunSprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: 0xffd9a0, fog: false, depthWrite: false, transparent: true, opacity: 0.95 }));
sunSprite.scale.set(340, 340, 1);
scene.add(sunSprite);

// Migration beacon: a pillar of light on the northern horizon, forever out of reach
const beacon = new THREE.Group();
const pillarMat = new THREE.MeshBasicMaterial({ color: 0xfff2c0, transparent: true, opacity: 0.35, fog: false, depthWrite: false });
const pillar = new THREE.Mesh(new THREE.CylinderGeometry(5, 8, 500, 8, 1, true), pillarMat);
pillar.position.y = 250;
beacon.add(pillar);
const beaconStar = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: 0xfff2c0, fog: false, depthWrite: false, transparent: true }));
beaconStar.scale.set(160, 160, 1);
beaconStar.position.y = 60;
beacon.add(beaconStar);
scene.add(beacon);

// Water plane follows the player
const waterMat = new THREE.MeshStandardMaterial({ color: 0x2f6fca, transparent: true, opacity: 0.82, roughness: 0.3, metalness: 0.15, flatShading: true });
const water = new THREE.Mesh(new THREE.PlaneGeometry(3000, 3000, 1, 1), waterMat);
water.rotation.x = -Math.PI / 2;
water.position.y = -0.35;
scene.add(water);

// ---------------------------------------------------------------------------
// Terrain chunks, trees, clouds
// ---------------------------------------------------------------------------
const CHUNK = 150, SEG = 16, VIEW_R = 2;
const chunks = new Map();
const terrainMat = new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.95 });
const trunkGeo = new THREE.CylinderGeometry(0.35, 0.5, 2.4, 5);
const canopyGeo = new THREE.ConeGeometry(2.4, 6, 6);
const trunkMat = new THREE.MeshStandardMaterial({ color: 0x6b4a30, flatShading: true, roughness: 1 });
const cloudGeo = new THREE.IcosahedronGeometry(6, 0);
const cloudMat = new THREE.MeshStandardMaterial({ color: 0xffffff, flatShading: true, roughness: 1, transparent: true, opacity: 0.9 });

function buildChunk(cx, cz) {
  const group = new THREE.Group();
  const ox = cx * CHUNK, oz = cz * CHUNK;
  const rng = mulberry32(hash2(cx, cz) * 1e9);

  // Terrain: displaced plane, non-indexed for faceted per-face colors
  let geo = new THREE.PlaneGeometry(CHUNK, CHUNK, SEG, SEG);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const wx = pos.getX(i) + ox, wz = pos.getZ(i) + oz;
    pos.setY(i, terrainH(wx, wz));
  }
  geo = geo.toNonIndexed();
  geo.computeVertexNormals();
  const p = geo.attributes.position;
  const colors = new Float32Array(p.count * 3);
  const col = new THREE.Color();
  for (let f = 0; f < p.count; f += 3) {
    const h = (p.getY(f) + p.getY(f + 1) + p.getY(f + 2)) / 3;
    const zc = (p.getZ(f) + p.getZ(f + 1) + p.getZ(f + 2)) / 3 + oz;
    if (h < -0.4) col.copy(biomeColor(zc, 'sand')).multiplyScalar(0.55);
    else if (h < 0.7) col.copy(biomeColor(zc, 'sand'));
    else if (h < 6.5) col.copy(biomeColor(zc, 'grass')).lerp(biomeColor(zc, 'grassHi'), (h - 0.7) / 5.8);
    else col.copy(biomeColor(zc, 'rock'));
    col.multiplyScalar(0.93 + rng() * 0.14);
    for (let k = 0; k < 3; k++) colors.set([col.r, col.g, col.b], (f + k) * 3);
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  const terrain = new THREE.Mesh(geo, terrainMat);
  terrain.position.set(ox, 0, oz);
  group.add(terrain);

  // Trees (instanced)
  const spots = [];
  for (let i = 0; i < 14; i++) {
    const x = (rng() - 0.5) * CHUNK + ox, z = (rng() - 0.5) * CHUNK + oz;
    const h = terrainH(x, z);
    if (h > 1.2 && h < 8.5) spots.push({ x, z, h, s: 0.7 + rng() * 0.8 });
  }
  if (spots.length) {
    const canopyMat = new THREE.MeshStandardMaterial({ color: biomeColor(oz, 'tree').clone(), flatShading: true, roughness: 0.9 });
    const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, spots.length);
    const canopies = new THREE.InstancedMesh(canopyGeo, canopyMat, spots.length);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), tv = new THREE.Vector3();
    spots.forEach((t, i) => {
      sc.setScalar(t.s);
      m.compose(tv.set(t.x, t.h + 1.0 * t.s, t.z), q, sc);
      trunks.setMatrixAt(i, m);
      m.compose(tv.set(t.x, t.h + (2.4 + 3) * t.s * 0.85, t.z), q, sc);
      canopies.setMatrixAt(i, m);
    });
    group.add(trunks, canopies);
  }

  // Occasional cloud
  if (rng() < 0.45) {
    const cloud = new THREE.Group();
    const n = 2 + Math.floor(rng() * 3);
    for (let i = 0; i < n; i++) {
      const puff = new THREE.Mesh(cloudGeo, cloudMat);
      puff.position.set((rng() - 0.5) * 16, (rng() - 0.5) * 3, (rng() - 0.5) * 8);
      puff.scale.set(1 + rng(), 0.55, 0.8 + rng() * 0.5);
      cloud.add(puff);
    }
    cloud.position.set(ox + (rng() - 0.5) * CHUNK, 62 + rng() * 30, oz + (rng() - 0.5) * CHUNK);
    group.add(cloud);
  }

  scene.add(group);
  spawnPickups(cx, cz, rng);
  return group;
}

function updateChunks() {
  const cx = Math.round(bird.position.x / CHUNK), cz = Math.round(bird.position.z / CHUNK);
  for (let dx = -VIEW_R; dx <= VIEW_R; dx++) {
    for (let dz = -VIEW_R; dz <= VIEW_R; dz++) {
      const key = `${cx + dx},${cz + dz}`;
      if (!chunks.has(key)) chunks.set(key, buildChunk(cx + dx, cz + dz));
    }
  }
  for (const [key, group] of chunks) {
    const [kx, kz] = key.split(',').map(Number);
    if (Math.abs(kx - cx) > VIEW_R + 1 || Math.abs(kz - cz) > VIEW_R + 1) {
      scene.remove(group);
      group.traverse(o => { if (o.isMesh && o.geometry !== trunkGeo && o.geometry !== canopyGeo && o.geometry !== cloudGeo) o.geometry.dispose(); });
      chunks.delete(key);
      removePickups(key);
    }
  }
}

function clearWorld() {
  for (const [key, group] of chunks) {
    scene.remove(group);
    group.traverse(o => { if (o.isMesh && o.geometry !== trunkGeo && o.geometry !== canopyGeo && o.geometry !== cloudGeo) o.geometry.dispose(); });
    removePickups(key);
  }
  chunks.clear();
  hawks.forEach(h => scene.remove(h.mesh));
  hawks.length = 0;
}

// ---------------------------------------------------------------------------
// Pickups & power-ups
// ---------------------------------------------------------------------------
const pickupGeo = new THREE.IcosahedronGeometry(1.1, 0);
const PICKUP_DEFS = {
  food:   { color: 0xff7a3c, emissive: 0xcc4a10, label: null },
  water:  { color: 0x4fc3ff, emissive: 0x1a6acc, label: null },
  gust:   { color: 0xffd23f, emissive: 0xcc9a10, label: '🌀 Tailwind! +Speed' },
  shield: { color: 0xd8e8ff, emissive: 0x8aa8dd, label: '🛡 Shield up!' },
  magnet: { color: 0xc86aff, emissive: 0x8a2acc, label: '🧲 Magnet!' },
  gold:   { color: 0xfff2a0, emissive: 0xd4af37, label: '🪶 +25 feathers!' },
};
const pickupMats = {};
for (const [k, d] of Object.entries(PICKUP_DEFS)) {
  pickupMats[k] = new THREE.MeshStandardMaterial({ color: d.color, emissive: d.emissive, emissiveIntensity: 0.7, flatShading: true, roughness: 0.4 });
}
const pickups = [];

function spawnPickups(cx, cz, rng) {
  const key = `${cx},${cz}`;
  const stats = playerStats();
  const add = (type) => {
    const x = (rng() - 0.5) * CHUNK + cx * CHUNK;
    const z = (rng() - 0.5) * CHUNK + cz * CHUNK;
    const baseY = Math.max(terrainH(x, z), 0) + 3.5 + rng() * 9;
    const mesh = new THREE.Mesh(pickupGeo, pickupMats[type]);
    if (type === 'gust' || type === 'shield' || type === 'magnet' || type === 'gold') mesh.scale.setScalar(1.35);
    mesh.position.set(x, baseY, z);
    scene.add(mesh);
    pickups.push({ mesh, type, key, baseY, phase: rng() * Math.PI * 2 });
  };
  for (let i = 0; i < 3; i++) if (rng() < 0.8) add('food');
  for (let i = 0; i < 2; i++) if (rng() < 0.8) add('water');
  if (rng() < 0.16 * stats.luckMult) {
    const r = rng();
    add(r < 0.34 ? 'gust' : r < 0.62 ? 'shield' : r < 0.92 ? 'magnet' : 'gold');
  }
}
function removePickups(key) {
  for (let i = pickups.length - 1; i >= 0; i--) {
    if (pickups[i].key === key) { scene.remove(pickups[i].mesh); pickups.splice(i, 1); }
  }
}

// ---------------------------------------------------------------------------
// Bird model (shared by player and hawks)
// ---------------------------------------------------------------------------
function makeBird(bodyColor, wingColor, bellyColor) {
  const g = new THREE.Group();
  const mat = (c) => new THREE.MeshStandardMaterial({ color: c, flatShading: true, roughness: 0.85 });

  const body = new THREE.Mesh(new THREE.ConeGeometry(0.55, 2.3, 6), mat(bodyColor));
  body.rotation.x = -Math.PI / 2;   // nose points -Z
  g.add(body);

  const belly = new THREE.Mesh(new THREE.SphereGeometry(0.42, 6, 5), mat(bellyColor));
  belly.position.set(0, -0.12, 0.35);
  belly.scale.set(1, 0.8, 1.4);
  g.add(belly);

  const head = new THREE.Mesh(new THREE.IcosahedronGeometry(0.34, 0), mat(bodyColor));
  head.position.set(0, 0.18, -1.15);
  g.add(head);

  const beak = new THREE.Mesh(new THREE.ConeGeometry(0.12, 0.42, 4), mat(0xffa030));
  beak.rotation.x = -Math.PI / 2;
  beak.position.set(0, 0.14, -1.5);
  g.add(beak);

  const wingGeoL = new THREE.BoxGeometry(2.1, 0.07, 0.85);
  wingGeoL.translate(-1.05, 0, 0.1);
  const wingL = new THREE.Mesh(wingGeoL, mat(wingColor));
  g.add(wingL);

  const wingGeoR = new THREE.BoxGeometry(2.1, 0.07, 0.85);
  wingGeoR.translate(1.05, 0, 0.1);
  const wingR = new THREE.Mesh(wingGeoR, mat(wingColor));
  g.add(wingR);

  const tail = new THREE.Mesh(new THREE.ConeGeometry(0.35, 0.9, 3), mat(wingColor));
  tail.rotation.x = Math.PI / 2 + 0.25;
  tail.position.set(0, 0.05, 1.25);
  tail.scale.set(1.6, 1, 0.25);
  g.add(tail);

  g.userData.wings = [wingL, wingR];
  return g;
}

const bird = makeBird(0x8fc4f0, 0x6699d8, 0xfff4e0);
scene.add(bird);

const shieldMesh = new THREE.Mesh(
  new THREE.IcosahedronGeometry(2.2, 1),
  new THREE.MeshBasicMaterial({ color: 0xaaddff, transparent: true, opacity: 0.22, depthWrite: false })
);
shieldMesh.visible = false;
scene.add(shieldMesh);

// ---------------------------------------------------------------------------
// Hawks
// ---------------------------------------------------------------------------
const hawks = [];
function spawnHawk() {
  const mesh = makeBird(0x6b3226, 0x4a2018, 0xa8917a);
  mesh.scale.setScalar(1.35);
  const ang = state.yaw + (Math.random() - 0.5) * 2.4;
  mesh.position.set(
    bird.position.x - Math.sin(ang) * 130,
    Math.min(bird.position.y + 12 + Math.random() * 10, 70),
    bird.position.z - Math.cos(ang) * 130
  );
  scene.add(mesh);
  hawks.push({ mesh, mode: 'chase', timer: 14, flap: Math.random() * 6 });
}

// ---------------------------------------------------------------------------
// Game state
// ---------------------------------------------------------------------------
const BASE_SPEED = 22;
const state = {
  phase: 'menu',            // menu | playing | dying | dead
  yaw: 0, yawVel: 0, pitch: 0,
  speed: BASE_SPEED,
  food: 100, water: 100,
  dist: 0, runFeathers: 0, lastFeatherDist: 0,
  shield: false,
  gustT: 0, magnetT: 0,
  hawkTimer: 8, hitFlashT: 0,
  deathCause: '', dieT: 0,
  time: 0, hintT: 6,
  stats: playerStats(),
};

function resetRun() {
  clearWorld();
  state.stats = playerStats();
  state.phase = 'playing';
  state.yaw = 0; state.yawVel = 0; state.pitch = 0;
  state.speed = BASE_SPEED * state.stats.speedMult;
  state.food = state.stats.foodMax;
  state.water = state.stats.waterMax;
  state.dist = 0; state.runFeathers = 0; state.lastFeatherDist = 0;
  state.shield = state.stats.startShield;
  state.gustT = 0; state.magnetT = 0;
  state.hawkTimer = 12; state.hintT = 6;
  bird.position.set(0, 14, 0);
  bird.rotation.set(0, 0, 0);
  updateChunks();
  hintEl.style.opacity = '0.9';
  show(hud); hide(menuEl); hide(deathEl); hide(shopEl);
}

function die(cause) {
  state.phase = 'dying';
  state.deathCause = cause;
  state.dieT = 0;
}

function finishDeath() {
  state.phase = 'dead';
  const mult = save.golden ? 2 : 1;
  const earned = state.runFeathers * mult;
  save.feathers += earned;
  const isBest = state.dist > save.best;
  if (isBest) save.best = state.dist;
  persist();
  deathCauseEl.textContent = state.deathCause;
  deathDistEl.textContent = fmtDist(state.dist);
  deathFeathersEl.textContent = earned;
  newBestEl.style.display = isBest ? 'block' : 'none';
  hide(hud); show(deathEl);
}

// ---------------------------------------------------------------------------
// Input — drag anywhere to steer (no virtual joystick)
// ---------------------------------------------------------------------------
const input = { active: false, id: null, sx: 0, sy: 0, dx: 0, dy: 0 };
const keys = {};

canvas.addEventListener('pointerdown', (e) => {
  if (input.active) return;
  input.active = true; input.id = e.pointerId;
  input.sx = e.clientX; input.sy = e.clientY;
  input.dx = 0; input.dy = 0;
});
window.addEventListener('pointermove', (e) => {
  if (!input.active || e.pointerId !== input.id) return;
  const s = Math.min(window.innerWidth, window.innerHeight);
  input.dx = (e.clientX - input.sx) / s;
  input.dy = (e.clientY - input.sy) / s;
  // Re-anchor so steering stays responsive on long drags
  const cap = 0.28;
  if (Math.abs(input.dx) > cap) { input.sx = e.clientX - Math.sign(input.dx) * cap * s; input.dx = Math.sign(input.dx) * cap; }
  if (Math.abs(input.dy) > cap) { input.sy = e.clientY - Math.sign(input.dy) * cap * s; input.dy = Math.sign(input.dy) * cap; }
});
const endPointer = (e) => {
  if (e.pointerId === input.id) { input.active = false; input.dx = 0; input.dy = 0; }
};
window.addEventListener('pointerup', endPointer);
window.addEventListener('pointercancel', endPointer);
window.addEventListener('keydown', (e) => { keys[e.key.toLowerCase()] = true; });
window.addEventListener('keyup', (e) => { keys[e.key.toLowerCase()] = false; });
window.addEventListener('contextmenu', (e) => e.preventDefault());

function steeringInput() {
  let turn = 0, climb = 0;
  if (input.active) { turn = input.dx / 0.28; climb = -input.dy / 0.28; }
  if (keys['arrowleft'] || keys['a']) turn -= 1;
  if (keys['arrowright'] || keys['d']) turn += 1;
  if (keys['arrowup'] || keys['w']) climb += 1;
  if (keys['arrowdown'] || keys['s']) climb -= 1;
  return { turn: THREE.MathUtils.clamp(turn, -1, 1), climb: THREE.MathUtils.clamp(climb, -1, 1) };
}

// ---------------------------------------------------------------------------
// HUD / DOM
// ---------------------------------------------------------------------------
const $ = (id) => document.getElementById(id);
const hud = $('hud'), menuEl = $('menu'), shopEl = $('shop'), deathEl = $('death');
const foodBar = $('food-bar'), waterBar = $('water-bar');
const distEl = $('distance'), compassArrow = $('compass-arrow');
const runFeathersEl = $('run-feathers-count');
const hintEl = $('hint'), toastEl = $('toast'), powerToastEl = $('powerup-toast');
const deathCauseEl = $('death-cause'), deathDistEl = $('death-distance'), deathFeathersEl = $('death-feathers'), newBestEl = $('new-best');
const indicatorsEl = $('indicators');

function show(el) { el.classList.remove('hidden'); }
function hide(el) { el.classList.add('hidden'); }
function fmtDist(m) { return m < 1000 ? `${Math.floor(m)} m` : `${(m / 1000).toFixed(2)} km`; }

let toastT = null;
function toast(msg, ms = 2200) {
  toastEl.textContent = msg;
  show(toastEl);
  clearTimeout(toastT);
  toastT = setTimeout(() => hide(toastEl), ms);
}
let powerToastT = null;
function powerToast(msg) {
  powerToastEl.textContent = msg;
  show(powerToastEl);
  clearTimeout(powerToastT);
  powerToastT = setTimeout(() => hide(powerToastEl), 1800);
}

function makeIndicator(emoji) {
  const el = document.createElement('div');
  el.className = 'indicator';
  el.innerHTML = `<span class="ind-arrow">▲</span><br>${emoji}`;
  el.style.opacity = '0';
  indicatorsEl.appendChild(el);
  return el;
}
const indFood = makeIndicator('🍒');
const indWater = makeIndicator('💧');
const indHawk = makeIndicator('⚠️');
indHawk.style.filter = 'drop-shadow(0 0 6px rgba(255,40,40,.9))';

const _proj = new THREE.Vector3();
function placeIndicator(el, worldPos) {
  if (!worldPos) { el.style.opacity = '0'; return; }
  _proj.copy(worldPos).project(camera);
  const behind = _proj.z > 1;
  const w = window.innerWidth, h = window.innerHeight;
  let x = (_proj.x * 0.5 + 0.5) * w;
  let y = (-_proj.y * 0.5 + 0.5) * h;
  if (behind) { x = w - x; y = h; }
  const m = 34;
  const cx = w / 2, cy = h / 2;
  const off = x < m || x > w - m || y < m || y > h - m || behind;
  x = THREE.MathUtils.clamp(x, m, w - m);
  y = THREE.MathUtils.clamp(y, m + 50, h - m);
  el.style.left = `${x}px`;
  el.style.top = `${y}px`;
  el.style.opacity = '0.95';
  const arrow = el.firstElementChild;
  arrow.style.visibility = off ? 'visible' : 'hidden';
  if (off) arrow.style.transform = `rotate(${Math.atan2(y - cy, x - cx) * 180 / Math.PI + 90}deg)`;
}

function nearestPickup(type, maxDist) {
  let best = null, bd = maxDist;
  for (const p of pickups) {
    if (p.type !== type) continue;
    const d = p.mesh.position.distanceTo(bird.position);
    if (d < bd) { bd = d; best = p.mesh.position; }
  }
  return best;
}

function updateHUD() {
  const fPct = Math.max(0, state.food / state.stats.foodMax) * 100;
  const wPct = Math.max(0, state.water / state.stats.waterMax) * 100;
  foodBar.style.width = `${fPct}%`;
  waterBar.style.width = `${wPct}%`;
  foodBar.classList.toggle('low', fPct < 30);
  waterBar.classList.toggle('low', wPct < 30);
  distEl.textContent = fmtDist(state.dist);
  runFeathersEl.textContent = state.runFeathers;
  compassArrow.style.transform = `rotate(${-90 - state.yaw * 180 / Math.PI}deg)`;

  placeIndicator(indFood, nearestPickup('food', state.stats.senseRange));
  placeIndicator(indWater, nearestPickup('water', state.stats.senseRange));
  let hawkPos = null;
  for (const hk of hawks) {
    if (hk.mode === 'chase' && hk.mesh.position.distanceTo(bird.position) < 120) { hawkPos = hk.mesh.position; break; }
  }
  placeIndicator(indHawk, hawkPos);
}

// ---------------------------------------------------------------------------
// Menus
// ---------------------------------------------------------------------------
function refreshMenu() {
  $('best-distance').textContent = fmtDist(save.best);
  $('menu-feathers').textContent = save.feathers;
}
function renderShop() {
  $('shop-feathers').textContent = save.feathers;
  const list = $('upgrade-list');
  list.innerHTML = '';
  for (const u of UPGRADES) {
    const lvl = upgLvl(u.id);
    const maxed = lvl >= u.max;
    const cost = upgCost(u);
    const row = document.createElement('div');
    row.className = 'upg';
    row.innerHTML = `
      <div class="upg-info">
        <div class="upg-name">${u.name}</div>
        <div class="upg-desc">${u.desc}</div>
        <div class="upg-pips">${'●'.repeat(lvl)}${'○'.repeat(u.max - lvl)}</div>
      </div>
      <button class="upg-buy${maxed ? ' maxed' : ''}" ${maxed || save.feathers < cost ? 'disabled' : ''}>
        ${maxed ? 'MAX' : `🪶 ${cost}`}
      </button>`;
    if (!maxed) {
      row.querySelector('.upg-buy').addEventListener('click', () => {
        if (save.feathers < cost) return;
        save.feathers -= cost;
        save.upg[u.id] = lvl + 1;
        persist();
        renderShop();
      });
    }
    list.appendChild(row);
  }
}

$('btn-fly').addEventListener('click', resetRun);
$('btn-again').addEventListener('click', resetRun);
$('btn-shop').addEventListener('click', () => { renderShop(); hide(menuEl); show(shopEl); shopReturn = menuEl; });
$('btn-death-shop').addEventListener('click', () => { renderShop(); hide(deathEl); show(shopEl); shopReturn = deathEl; });
let shopReturn = menuEl;
$('btn-shop-back').addEventListener('click', () => {
  hide(shopEl);
  if (shopReturn === menuEl) refreshMenu();
  show(shopReturn);
});
$('btn-death-menu').addEventListener('click', () => { hide(deathEl); refreshMenu(); show(menuEl); state.phase = 'menu'; });
$('btn-iap').addEventListener('click', async () => {
  if (!IAP.available) { toast('Feather Packs arrive in the mobile app version 🕊'); return; }
  // Native billing flow is wired through js/iap.js when running inside Capacitor.
});

// ---------------------------------------------------------------------------
// Main loop
// ---------------------------------------------------------------------------
const clock = new THREE.Clock();
const _fwd = new THREE.Vector3(), _camTarget = new THREE.Vector3(), _look = new THREE.Vector3(), _tmp = new THREE.Vector3();

function flyPhysics(dt, turn, climb) {
  const turnRate = 1.7 * state.stats.turnMult;
  state.yawVel += ((-turn * turnRate) - state.yawVel) * Math.min(1, dt * 8);
  state.yaw += state.yawVel * dt;
  state.pitch += ((climb * 0.62) - state.pitch) * Math.min(1, dt * 5);

  const boost = state.gustT > 0 ? 2.1 : 1;
  const targetSpeed = BASE_SPEED * state.stats.speedMult * boost;
  state.speed += (targetSpeed - state.speed) * Math.min(1, dt * 3);

  _fwd.set(-Math.sin(state.yaw), 0, -Math.cos(state.yaw));
  bird.position.addScaledVector(_fwd, state.speed * dt);
  bird.position.y += state.speed * Math.sin(state.pitch) * 0.85 * dt;

  // Altitude limits: terrain below, thin air above
  const ground = terrainH(bird.position.x, bird.position.z);
  const floor = Math.max(ground, -0.35) + 1.2;
  if (bird.position.y < floor) bird.position.y = floor;
  if (bird.position.y > 75) bird.position.y = 75;

  bird.rotation.y = state.yaw;
  bird.rotation.x = state.pitch * 0.7;
  bird.rotation.z = THREE.MathUtils.clamp(state.yawVel * 0.55, -0.85, 0.85);

  // Wing flap
  state.time += dt;
  const flap = Math.sin(state.time * (9 + (boost - 1) * 5)) * 0.55;
  bird.userData.wings[0].rotation.z = flap;
  bird.userData.wings[1].rotation.z = -flap;

  return ground;
}

function updateCamera(dt) {
  _fwd.set(-Math.sin(state.yaw), 0, -Math.cos(state.yaw));
  _camTarget.copy(bird.position).addScaledVector(_fwd, -11).add(_tmp.set(0, 4.5, 0));
  const k = 1 - Math.exp(-dt * 4.5);
  camera.position.lerp(_camTarget, k);
  _look.copy(bird.position).addScaledVector(_fwd, 8);
  _look.y += state.pitch * 6;
  camera.lookAt(_look);
  const fovTarget = state.gustT > 0 ? 74 : 62;
  camera.fov += (fovTarget - camera.fov) * Math.min(1, dt * 4);
  camera.updateProjectionMatrix();
}

function updateEnvironment() {
  const z = bird.position.z;
  skyUniforms.topColor.value.copy(biomeColor(z, 'skyTop'));
  skyUniforms.botColor.value.copy(biomeColor(z, 'skyBot'));
  scene.fog.color.copy(biomeColor(z, 'skyBot'));
  sun.color.copy(biomeColor(z, 'sun'));
  sunSprite.material.color.copy(biomeColor(z, 'sun'));
  hemi.color.copy(biomeColor(z, 'skyBot')).lerp(new THREE.Color(0xffffff), 0.3);
  hemi.groundColor.copy(biomeColor(z, 'grass'));

  sky.position.copy(camera.position);
  water.position.x = bird.position.x;
  water.position.z = bird.position.z;
  sun.position.copy(bird.position).add(_tmp.set(70, 120, 90));
  sun.target.position.copy(bird.position);
  sunSprite.position.copy(camera.position).add(_tmp.set(600, 190, 160));
  beacon.position.set(bird.position.x, 0, bird.position.z - 1100);
}

function updatePickups(dt) {
  for (let i = pickups.length - 1; i >= 0; i--) {
    const p = pickups[i];
    p.mesh.rotation.y += dt * 1.5;
    p.mesh.position.y = p.baseY + Math.sin(state.time * 2 + p.phase) * 0.7;

    if (state.phase !== 'playing') continue;
    const d = p.mesh.position.distanceTo(bird.position);
    if (state.magnetT > 0 && d < 48 && d > 3) {
      p.mesh.position.lerp(bird.position, Math.min(1, dt * 4));
      p.baseY = p.mesh.position.y;
    }
    if (d < 3.6) {
      collect(p);
      scene.remove(p.mesh);
      pickups.splice(i, 1);
    }
  }
}

function collect(p) {
  state.runFeathers += 2;
  switch (p.type) {
    case 'food':  state.food = Math.min(state.stats.foodMax, state.food + 32); break;
    case 'water': state.water = Math.min(state.stats.waterMax, state.water + 36); break;
    case 'gust':  state.gustT = 4.5; powerToast(PICKUP_DEFS.gust.label); break;
    case 'shield': state.shield = true; powerToast(PICKUP_DEFS.shield.label); break;
    case 'magnet': state.magnetT = 12; powerToast(PICKUP_DEFS.magnet.label); break;
    case 'gold':  state.runFeathers += 25; powerToast(PICKUP_DEFS.gold.label); break;
  }
}

function updateHawks(dt) {
  if (state.phase === 'playing' && state.dist > 250 && hawks.length < 2) {
    state.hawkTimer -= dt;
    if (state.hawkTimer <= 0) {
      spawnHawk();
      const km = state.dist / 1000;
      state.hawkTimer = Math.max(6, 16 - km * 1.2) * (0.7 + Math.random() * 0.6);
    }
  }
  for (let i = hawks.length - 1; i >= 0; i--) {
    const hk = hawks[i];
    hk.timer -= dt;
    hk.flap += dt;
    const wings = hk.mesh.userData.wings;
    const fl = Math.sin(hk.flap * 8) * 0.5;
    wings[0].rotation.z = fl; wings[1].rotation.z = -fl;

    if (hk.mode === 'chase') {
      // Hawks give up if you outrun them with a tailwind, or when they tire
      const hawkSpeed = state.gustT > 0 ? state.speed * 0.8 : BASE_SPEED * state.stats.speedMult * 1.18;
      _tmp.copy(bird.position).sub(hk.mesh.position);
      const d = _tmp.length();
      _tmp.normalize();
      hk.mesh.position.addScaledVector(_tmp, hawkSpeed * dt);
      hk.mesh.lookAt(bird.position);
      hk.mesh.rotateY(Math.PI); // model faces -Z

      if (d < 3 && state.phase === 'playing') {
        if (state.shield) {
          state.shield = false;
          powerToast('🛡 Shield broke!');
        } else {
          state.food = Math.max(0, state.food - 35);
          state.water = Math.max(0, state.water - 35);
          state.hitFlashT = 0.4;
          powerToast('🦅 Hawk strike!');
          if (state.food <= 0 || state.water <= 0) die('Caught by a hawk.');
        }
        hk.mode = 'flee';
        hk.timer = 5;
      } else if (hk.timer <= 0 || d > 220) {
        hk.mode = 'flee';
        hk.timer = 5;
      }
    } else {
      hk.mesh.position.y += 10 * dt;
      hk.mesh.position.x += Math.sin(hk.flap) * 14 * dt;
      hk.mesh.position.z += 8 * dt;
      if (hk.timer <= 0) { scene.remove(hk.mesh); hawks.splice(i, 1); }
    }
  }
}

renderer.setAnimationLoop(() => {
  const dt = Math.min(clock.getDelta(), 0.05);

  if (state.phase === 'playing') {
    const { turn, climb } = steeringInput();
    const ground = flyPhysics(dt, turn, climb);

    // Meters drain; a tailwind burns energy faster
    const drain = state.stats.drainMult * (state.gustT > 0 ? 1.3 : 1);
    state.food -= 1.5 * drain * dt;
    state.water -= 2.0 * drain * dt;

    // Skim low over a lake to drink
    if (ground < -0.4 && bird.position.y < 4.5) {
      state.water = Math.min(state.stats.waterMax, state.water + 12 * dt);
    }

    if (state.food <= 0) die('Starved mid-flight.');
    else if (state.water <= 0) die('Died of thirst.');

    // Score = progress toward the beacon (due north)
    state.dist = Math.max(state.dist, -bird.position.z);
    while (state.dist - state.lastFeatherDist >= 100) {
      state.lastFeatherDist += 100;
      state.runFeathers += 1;
    }

    state.gustT = Math.max(0, state.gustT - dt);
    state.magnetT = Math.max(0, state.magnetT - dt);
    state.hitFlashT = Math.max(0, state.hitFlashT - dt);

    if (state.hintT > 0) {
      state.hintT -= dt;
      if (state.hintT <= 0) hintEl.style.opacity = '0';
    }

    shieldMesh.visible = state.shield;
    shieldMesh.position.copy(bird.position);
    shieldMesh.rotation.y += dt;
    updateHUD();
  } else if (state.phase === 'menu' || state.phase === 'dead') {
    // Idle autopilot behind the menus
    flyPhysics(dt, Math.sin(state.time * 0.3) * 0.25, Math.sin(state.time * 0.5) * 0.1);
    if (bird.position.y < 10) bird.position.y = 10;
    shieldMesh.visible = false;
  } else if (state.phase === 'dying') {
    state.dieT += dt;
    state.time += dt;
    bird.position.y -= 26 * state.dieT * dt;
    _fwd.set(-Math.sin(state.yaw), 0, -Math.cos(state.yaw));
    bird.position.addScaledVector(_fwd, state.speed * 0.5 * dt);
    bird.rotation.z += 4 * dt;
    bird.rotation.x = -0.6;
    shieldMesh.visible = false;
    const ground = Math.max(terrainH(bird.position.x, bird.position.z), -0.35);
    if (bird.position.y <= ground + 0.4 || state.dieT > 2.2) finishDeath();
  }

  updateChunks();
  updatePickups(dt);
  updateHawks(dt);
  updateEnvironment();
  updateCamera(dt);
  renderer.render(scene, camera);
});

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

// Boot
window.__mig = { state, save }; // debug/QA handle
IAP.init().catch(() => {});
refreshMenu();
updateChunks();
