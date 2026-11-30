/* ============================================================
   EIGHT MONTHS OF US — a small snowy village
   You walk a path with two sets of footprints. Each house along it
   is one month: its lights come on when you reach it and the photos
   float out of the window. House 8 is this month. At the very end
   of the path is a little house that has had its lights on all
   along — waiting, without hurrying anyone.

   Everything in the world is built from Three.js primitives
   (cones, boxes, spheres, a displaced plane) — no model files.
   All words and photo choices live in index.html (#chapters).

   Sections:
     1. setup: quality per device, colours, helpers
     2. renderer, sky, stars, light
     3. ground + far mountains
     4. pine trees
     5. houses: the seven months, house 8, the home at the end
     6. ornaments, mounds, glitter, footprints
     7. the hidden chibi cat
     8. falling snow
     9. camera, layout, render loop
    10. the walk: stations, photos, card, navigation
    11. page UI: loader, enter, sound, toast
   ============================================================ */
import * as THREE from 'three';

const gsap = window.gsap;
const $ = (s) => document.querySelector(s);

/* ==========================================================
   1. SETUP
   ========================================================== */
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
const small = Math.min(innerWidth, innerHeight) < 600 || matchMedia('(pointer: coarse)').matches;
const D = reduceMotion ? 0.01 : 1; // multiply every tween duration by this

// Phones get fewer flakes, fewer trees, a coarser ground and no MSAA.
const Q = small
  ? { dpr: 1.5, flakes: 1000, trees: 80,  seg: 120, aa: false, glitter: 450 }
  : { dpr: 2,   flakes: 2400, trees: 170, seg: 180, aa: true,  glitter: 900 };
if (reduceMotion) Q.flakes = Math.round(Q.flakes * 0.4);

const C = {
  skyTop: '#081330', skyMid: '#1f3b76', horizon: '#9fb4dc', haze: '#f2c7c4',
  fog: '#8ea5d3',
  snow: '#fdf3f6', snowShade: '#c3cfeb',
  pineA: '#21484a', pineB: '#2a5650', trunk: '#3a2a2c', snowCap: '#f7f3fa',
  wall: '#394466', wall2: '#4a4060', home: '#6b4a55', roof: '#222a47', door: '#5b3b35',
  window: '#ffcf7d', windowOff: '#2a3150', bulb: '#ffd59a',
  gold: '#e8b65c', blush: '#e9a2b5',
  flake: '#fff3f7',
};

// Seeded random, so the village is laid out the same way on every visit.
function mulberry32(a) {
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rnd = mulberry32(81226);
const rr = (a, b) => a + rnd() * (b - a);
const sstep = THREE.MathUtils.smoothstep;

/* Give a geometry one flat vertex colour so many parts can share one
   material (and one draw call) after merging. */
function paint(geo, hex) {
  const g = geo.index ? geo.toNonIndexed() : geo;
  const c = new THREE.Color(hex);
  const n = g.attributes.position.count;
  const col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b; }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.deleteAttribute('uv');
  return g;
}
function merge(list) {
  let n = 0;
  for (const g of list) n += g.attributes.position.count;
  const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), col = new Float32Array(n * 3);
  let o = 0;
  for (const g of list) {
    pos.set(g.attributes.position.array, o);
    nor.set(g.attributes.normal.array, o);
    col.set(g.attributes.color.array, o);
    o += g.attributes.position.count * 3;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  out.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return out;
}

function canvasTexture(w, h, draw) {
  const cv = document.createElement('canvas');
  cv.width = w; cv.height = h;
  draw(cv.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// A soft round glow, reused by window light, bulbs and the moon.
const GLOW = canvasTexture(128, 128, (g, s) => {
  const grd = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
  grd.addColorStop(0, 'rgba(255,255,255,1)');
  grd.addColorStop(0.25, 'rgba(255,255,255,.45)');
  grd.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grd; g.fillRect(0, 0, s, s);
});
function glow(color, size, opacity = 1) {
  const m = new THREE.SpriteMaterial({
    map: GLOW, color, transparent: true, opacity,
    blending: THREE.AdditiveBlending, depthWrite: false, fog: false,
  });
  const s = new THREE.Sprite(m);
  s.scale.setScalar(size);
  return s;
}

/* ==========================================================
   2. RENDERER, SKY, LIGHT
   ========================================================== */
const canvas = $('#world');
let renderer;
try {
  renderer = new THREE.WebGLRenderer({ canvas, antialias: Q.aa, powerPreference: 'high-performance' });
} catch (err) {
  // No WebGL: keep the page usable with the gradient background behind the text.
  document.body.classList.add('no-webgl');
  ready();
  throw err;
}
const dpr = Math.min(window.devicePixelRatio || 1, Q.dpr);
renderer.setPixelRatio(dpr);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.22;

const scene = new THREE.Scene();
scene.fog = new THREE.Fog(C.fog, 38, 175);

const camera = new THREE.PerspectiveCamera(40, innerWidth / innerHeight, 0.1, 600);

function makeSky() {
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: {
      uTop: { value: new THREE.Color(C.skyTop) },
      uMid: { value: new THREE.Color(C.skyMid) },
      uHorizon: { value: new THREE.Color(C.horizon) },
      uHaze: { value: new THREE.Color(C.haze) },
    },
    vertexShader: /* glsl */`
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */`
      uniform vec3 uTop, uMid, uHorizon, uHaze;
      varying vec3 vDir;
      void main() {
        float h = vDir.y;
        vec3 col = mix(uHorizon, uMid, smoothstep(-0.02, 0.22, h));
        col = mix(col, uTop, smoothstep(0.22, 0.75, h));
        col += uHaze * exp(-abs(h - 0.02) * 18.0) * 0.22;   // warm band low on the horizon
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const sky = new THREE.Mesh(new THREE.SphereGeometry(400, 32, 16), mat);
  sky.renderOrder = -1;
  return sky;
}
const sky = makeSky();
scene.add(sky);

// Stars: a sprinkle on the upper half of the sky dome.
{
  const n = small ? 220 : 420, p = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const th = rnd() * Math.PI * 2, y = rr(0.18, 0.95), r = Math.sqrt(1 - y * y);
    p.set([Math.cos(th) * r * 380, y * 380, Math.sin(th) * r * 380], i * 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(p, 3));
  scene.add(new THREE.Points(g, new THREE.PointsMaterial({
    color: '#e8eeff', size: 1.4 * dpr, sizeAttenuation: false,
    transparent: true, opacity: 0.75, fog: false, depthWrite: false,
  })));
}

// Moon glow, high on the left. The sky dome follows the camera, so do these.
const skyGroup = new THREE.Group();
{
  const moon = glow('#f4f1ff', 60, 0.55);
  moon.position.set(-120, 120, -260);
  const core = glow('#ffffff', 14, 0.9);
  core.position.copy(moon.position);
  skyGroup.add(moon, core);
  scene.add(skyGroup);
}

scene.add(new THREE.HemisphereLight('#c4d2ff', '#fbeef3', 1.9));
const moonLight = new THREE.DirectionalLight('#dde6ff', 1.5);
moonLight.position.set(-20, 30, 12);
scene.add(moonLight);

/* ==========================================================
   3. GROUND + MOUNTAINS
   ========================================================== */
const PATH_END = -104; // z of the little home at the end of the path

// One height function for the whole world, so everything can sit on it.
function groundH(x, z) {
  let h = Math.sin(x * 0.08 + 1.3) * Math.cos(z * 0.06) * 1.4
        + Math.sin(x * 0.21 + z * 0.13) * 0.45
        + Math.cos(z * 0.17 - x * 0.05) * 0.35;
  // hills rise on both sides of the path, but the path itself stays low
  const valley = Math.exp(-(x * x) / 90) * sstep(z, PATH_END - 22, PATH_END - 4);
  h += sstep(-z, 22, 85) * 7 * (0.65 + 0.35 * Math.sin(x * 0.05 + 0.7)) * (1 - 0.88 * valley);
  // a soft hollow right where the path runs
  h -= Math.exp(-(x * x) / 14) * sstep(z, PATH_END - 6, PATH_END + 4) * 0.6;
  // two soft dunes in the foreground
  h += Math.exp(-((x - 4.5) ** 2 + (z - 7) ** 2) / 7) * 1.1;
  h += Math.exp(-((x + 5) ** 2 + (z - 9) ** 2) / 9) * 0.9;
  return h;
}

{
  const g = new THREE.PlaneGeometry(320, 320, Q.seg, Q.seg);
  g.rotateX(-Math.PI / 2);
  g.translate(0, 0, -60);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) p.setY(i, groundH(p.getX(i), p.getZ(i)));
  g.computeVertexNormals();
  // tint slopes facing away from the moon a little blue, flats pink-white
  const n = g.attributes.normal, col = new Float32Array(p.count * 3);
  const a = new THREE.Color(C.snowShade), b = new THREE.Color(C.snow), c = new THREE.Color();
  for (let i = 0; i < p.count; i++) {
    const t = THREE.MathUtils.clamp(Math.pow(n.getY(i), 5) * 0.85 + n.getX(i) * -0.25 + 0.1, 0, 1);
    c.copy(a).lerp(b, t);
    col.set([c.r, c.g, c.b], i * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  scene.add(new THREE.Mesh(g, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1 })));
}

// Far mountains: low-poly cones with snowy tops, softened by the fog.
{
  const parts = [];
  for (let i = 0; i < 18; i++) {
    const x = -190 + i * 22 + rr(-8, 8), z = rr(-175, -145);
    const h = rr(30, 56), r = h * rr(0.9, 1.25);
    const rock = new THREE.ConeGeometry(r, h, 6, 1);
    rock.rotateY(rnd() * 3); rock.translate(x, h / 2 - 6, z);
    parts.push(paint(rock, i % 2 ? '#5b72a6' : '#566c9e'));
    const capH = h * 0.36;
    const cap = new THREE.ConeGeometry(r * 0.38, capH, 6, 1);
    cap.rotateY(rnd() * 3); cap.translate(x, h - capH / 2 - 6 + 0.2, z);
    parts.push(paint(cap, '#e9eefb'));
  }
  scene.add(new THREE.Mesh(merge(parts), new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true })));
}

/* ==========================================================
   4. PINE TREES
   ========================================================== */
function pineGeometry({ tiers = 4 } = {}) {
  const parts = [];
  const trunk = new THREE.CylinderGeometry(0.12, 0.18, 0.9, 6);
  trunk.translate(0, 0.45, 0);
  parts.push(paint(trunk, C.trunk));
  let y = 0.55;
  for (let i = 0; i < tiers; i++) {
    const t = i / Math.max(1, tiers - 1);
    const r = 1.25 * (1 - t * 0.62), h = 1.5 * (1 - t * 0.22);
    const cone = new THREE.ConeGeometry(r, h, 10, 1);
    cone.rotateY(i * 0.7);
    cone.translate(0, y + h / 2, 0);
    parts.push(paint(cone, i % 2 ? C.pineB : C.pineA));
    // snow cap: a shorter, wider-than-the-tier cone over the top of it
    const sh = h * 0.6, sr = r * 0.74;
    const cap = new THREE.ConeGeometry(sr, sh, 10, 1);
    cap.rotateY(i * 0.7 + 0.3);
    cap.translate(0, y + h - sh / 2 + 0.03, 0);
    parts.push(paint(cap, C.snowCap));
    y += h * 0.55;
  }
  return merge(parts);
}
const pineMat = new THREE.MeshLambertMaterial({ vertexColors: true });

// Soft round shadow under each tree (one quad, instanced).
const shadowMat = new THREE.MeshBasicMaterial({
  map: GLOW, color: '#4c5f93', transparent: true, opacity: 0.35, depthWrite: false,
});
const shadowGeo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);

// Keep trees out of: the path, the houses, the ornaments.
const keepOut = [];
function freeSpot(x, z, r) {
  if (Math.abs(x) < 3.2 + r * 0.5 && z > PATH_END - 10) return false;
  return keepOut.every(([kx, kz, kr]) => (x - kx) ** 2 + (z - kz) ** 2 > (kr + r) ** 2);
}

/* ==========================================================
   5. HOUSES
   ========================================================== */
const flickers = []; // window glows that breathe a little

/* A cottage facing +z. Returns the group plus its windows, so the
   lights can be switched on later. */
function makeHouse({ w = 3, d = 2.6, h = 2, roofH = 1.4, wall = C.wall, lit = true, bigWindows = false } = {}) {
  const g = new THREE.Group();
  const parts = [];

  const body = new THREE.BoxGeometry(w, h, d);
  body.translate(0, h / 2, 0);
  parts.push(paint(body, wall));

  // roof: a triangular prism with the ridge running left-right
  const s = new THREE.Shape();
  s.moveTo(-d / 2 - 0.25, 0); s.lineTo(d / 2 + 0.25, 0); s.lineTo(0, roofH); s.closePath();
  const roof = new THREE.ExtrudeGeometry(s, { depth: w + 0.4, bevelEnabled: false });
  roof.translate(0, 0, -(w + 0.4) / 2);
  roof.rotateY(Math.PI / 2);
  roof.translate(0, h, 0);
  parts.push(paint(roof, C.roof));

  // snow lying on both roof slopes
  const slope = Math.atan2(roofH, d / 2 + 0.25);
  const len = Math.hypot(d / 2 + 0.25, roofH);
  for (const side of [-1, 1]) {
    const slab = new THREE.BoxGeometry(w + 0.25, 0.16, len * 0.92);
    slab.rotateX(side * slope);
    slab.translate(0, h + roofH / 2 + 0.08, side * (d / 2 + 0.25) / 2);
    parts.push(paint(slab, C.snowCap));
  }

  // chimney with a cap of snow
  const ch = new THREE.BoxGeometry(0.4, 1, 0.4);
  ch.translate(w * 0.25, h + roofH * 0.75, -d * 0.12);
  parts.push(paint(ch, '#5a4752'));
  const chs = new THREE.BoxGeometry(0.5, 0.14, 0.5);
  chs.translate(w * 0.25, h + roofH * 0.75 + 0.55, -d * 0.12);
  parts.push(paint(chs, C.snowCap));

  // door + step
  const door = new THREE.BoxGeometry(0.55, 1.05, 0.06);
  door.translate(-w * 0.22, 0.52, d / 2 + 0.02);
  parts.push(paint(door, C.door));

  g.add(new THREE.Mesh(merge(parts), new THREE.MeshLambertMaterial({ vertexColors: true })));

  // windows — one material per house so each house switches on by itself
  const winMat = new THREE.MeshBasicMaterial({ color: lit ? C.window : C.windowOff, toneMapped: false });
  const ww = bigWindows ? 0.62 : 0.42, wh = bigWindows ? 0.7 : 0.5;
  const spots = [[w * 0.12, h * 0.55], [w * 0.34, h * 0.55]];
  if (w > 3) spots.push([-w * 0.4, h * 0.55]);
  const glows = [];
  for (const [wx, wy] of spots) {
    const win = new THREE.Mesh(new THREE.PlaneGeometry(ww, wh), winMat);
    win.position.set(wx, wy, d / 2 + 0.01);
    g.add(win);
    const gl = glow(C.window, bigWindows ? 2.8 : 2.2, lit ? 0.55 : 0);
    gl.position.set(wx, wy, d / 2 + 0.3);
    g.add(gl);
    const f = { s: gl, base: lit ? 0.55 : 0, ph: rnd() * 6 };
    flickers.push(f);
    glows.push(f);
  }
  return { group: g, winMat, glows, windowAt: new THREE.Vector3(spots[0][0], spots[0][1], d / 2 + 0.2), d, w };
}

function place(house, x, z, rot) {
  house.group.position.set(x, groundH(x, z) - 0.15, z);
  house.group.rotation.y = rot;
  scene.add(house.group);
  keepOut.push([x, z, Math.max(house.w, house.d) * 0.75 + 1.4]);
}

// Lit cottages up on the hills, so the opening shot already feels warm.
for (const [x, z, w, rot] of [[-15, -30, 3.2, 0.4], [14, -26, 2.8, -0.45], [-21, -55, 3, 0.3], [20, -60, 3.2, -0.3], [-11, -84, 2.8, 0.2]]) {
  place(makeHouse({ w, wall: rnd() > 0.5 ? C.wall : C.wall2 }), x, z, rot);
}

// The seven months. Dark until you reach them; alternate sides of the path.
const MONTHS = [];
for (let i = 0; i < 7; i++) {
  const side = i % 2 ? 1 : -1;                  // -1 = left of the path
  const z = -8 - i * 11, x = side * 5.4;
  const house = makeHouse({ w: rr(2.6, 3.2), wall: i % 2 ? C.wall2 : C.wall, lit: false });
  place(house, x, z, -side * 0.55);
  MONTHS.push({ ...house, side, x, z, lit: false });
}

// House 8 — this month. Bigger, with lights along the roof.
const H8 = (() => {
  const x = 5.8, z = -88, side = 1;
  const house = makeHouse({ w: 4, d: 3, h: 2.4, roofH: 1.7, wall: C.wall2, lit: false, bigWindows: true });
  place(house, x, z, -0.6);
  // string of bulbs along the eaves
  const bulbMat = new THREE.MeshBasicMaterial({ color: C.bulb, toneMapped: false });
  const bulbGeo = new THREE.SphereGeometry(0.07, 8, 6);
  const bulbs = [];
  for (let i = 0; i < 13; i++) {
    const t = i / 12;
    const b = new THREE.Mesh(bulbGeo, bulbMat);
    b.position.set(-2.2 + t * 4.4, 2.38 - Math.sin(t * Math.PI * 6) ** 2 * 0.12, 1.78);
    const g = glow(C.bulb, 0.5, 0);
    g.position.copy(b.position);
    b.visible = false;
    house.group.add(b, g);
    bulbs.push({ b, g });
  }
  return { ...house, x, z, side, lit: false, bulbs };
})();

// The home at the end of the path. Its lights have been on the whole time.
const HOME = (() => {
  const z = PATH_END, x = 0;
  const house = makeHouse({ w: 3.4, d: 2.8, h: 2.2, roofH: 1.6, wall: C.home, lit: true, bigWindows: true });
  // a lit doorway, a lantern on each side, two little chairs on the porch
  const doorGlow = new THREE.Mesh(new THREE.PlaneGeometry(0.5, 0.98),
    new THREE.MeshBasicMaterial({ color: '#ffc46b', toneMapped: false }));
  doorGlow.position.set(-3.4 * 0.22, 0.52, 1.45);
  house.group.add(doorGlow);
  const dg = glow('#ffc46b', 3, 0.6); dg.position.set(-0.75, 0.6, 1.8); house.group.add(dg);
  for (const lx of [-1.25, -0.25]) {
    const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.2, 0.14),
      new THREE.MeshBasicMaterial({ color: '#ffd59a', toneMapped: false }));
    lamp.position.set(lx, 1.25, 1.5);
    const lg = glow('#ffd59a', 1.2, 0.8); lg.position.copy(lamp.position);
    house.group.add(lamp, lg);
  }
  const chairParts = [];
  for (const cx of [0.55, 1.15]) {
    const seat = new THREE.BoxGeometry(0.42, 0.06, 0.4); seat.translate(cx, 0.4, 1.85);
    const back = new THREE.BoxGeometry(0.42, 0.45, 0.06); back.translate(cx, 0.62, 1.66);
    chairParts.push(paint(seat, '#8a5a3f'), paint(back, '#8a5a3f'));
    for (const [lx, lz] of [[-0.17, -0.15], [0.17, -0.15], [-0.17, 0.15], [0.17, 0.15]]) {
      const leg = new THREE.BoxGeometry(0.05, 0.4, 0.05); leg.translate(cx + lx, 0.2, 1.85 + lz);
      chairParts.push(paint(leg, '#6e4630'));
    }
  }
  const mat = new THREE.BoxGeometry(0.8, 0.03, 0.5); mat.translate(-0.75, 0.02, 1.75);
  chairParts.push(paint(mat, '#b4566a'));
  house.group.add(new THREE.Mesh(merge(chairParts), new THREE.MeshLambertMaterial({ vertexColors: true })));
  place(house, x, z, 0);
  const warm = new THREE.PointLight('#ffb36b', 10, 9, 2);
  warm.position.set(-0.6, groundH(0, z) + 1.4, z + 2.6);
  scene.add(warm);
  return { ...house, x, z };
})();

// One warm light that travels to whichever house you are standing at.
const visitLight = new THREE.PointLight('#ffb36b', 0, 10, 2);
scene.add(visitLight);

function lightHouse(h) {
  if (h.lit) return;
  h.lit = true;
  const on = new THREE.Color(C.window);
  gsap.to(h.winMat.color, { r: on.r, g: on.g, b: on.b, duration: 1.2 * D, ease: 'power1.in' });
  for (const f of h.glows) gsap.to(f, { base: 0.55, duration: 1.4 * D, delay: 0.2 * D });
  if (h.bulbs) h.bulbs.forEach(({ b, g }, i) => {
    gsap.delayedCall((0.3 + i * 0.07) * D, () => { b.visible = true; });
    gsap.to(g.material, { opacity: 0.8, duration: 0.3, delay: (0.3 + i * 0.07) * D });
  });
}

/* ==========================================================
   6. ORNAMENTS, MOUNDS, GLITTER, FOOTPRINTS, TREES
   ========================================================== */
let ENV = null; // the sky, pre-blurred, for anything glossy
// Big glossy ornaments resting in the snow (reflecting our own sky).
{
  const pm = new THREE.PMREMGenerator(renderer);
  const envScene = new THREE.Scene();
  envScene.add(makeSky());
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(200, 200).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#f6eef4' }));
  floor.position.y = -2; envScene.add(floor);
  const env = ENV = pm.fromScene(envScene, 0.03).texture;
  pm.dispose();

  const ORN = [
    { x: -3.4, z: 1,   r: 0.6,  c: C.gold },
    { x: 3.2,  z: -2,  r: 0.5,  c: C.blush },
    { x: -9,   z: -12, r: 0.55, c: C.blush },
    { x: 9.5,  z: -8,  r: 0.6,  c: C.gold },
    { x: -2.8, z: -96, r: 0.5,  c: C.gold },
    { x: 2.9,  z: -99, r: 0.42, c: C.blush },
  ];
  for (const o of ORN) {
    const mat = new THREE.MeshPhysicalMaterial({
      color: o.c, roughness: 0.22, metalness: 0.35, clearcoat: 1, clearcoatRoughness: 0.08,
      envMap: env, envMapIntensity: 1.1,
    });
    const ball = new THREE.Mesh(new THREE.SphereGeometry(o.r, 32, 20), mat);
    const y = groundH(o.x, o.z) + o.r * 0.78;
    ball.position.set(o.x, y, o.z);
    scene.add(ball);
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(o.r * 0.22, o.r * 0.22, o.r * 0.22, 12),
      new THREE.MeshStandardMaterial({ color: '#d9c08a', metalness: 0.8, roughness: 0.3, envMap: env }));
    cap.position.set(o.x, y + o.r * 1.02, o.z);
    scene.add(cap);
    keepOut.push([o.x, o.z, o.r + 0.8]);
  }
}

// Instanced trees across the hills.
{
  const geo = pineGeometry({ tiers: 4 });
  const mesh = new THREE.InstancedMesh(geo, pineMat, Q.trees);
  const shadows = new THREE.InstancedMesh(shadowGeo, shadowMat, Q.trees);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0);
  let placed = 0, tries = 0;
  while (placed < Q.trees && tries++ < 8000) {
    const x = rr(-60, 60), z = rr(-140, 2);
    const sc = rr(0.8, 2.3) * (Math.abs(x) > 20 ? 1.4 : 1);
    if (!freeSpot(x, z, sc * 1.2)) continue;
    // don't plant directly in front of the opening camera, it would cover the title
    if (z > -12 && Math.abs(x) < 10) continue;
    const y = groundH(x, z) - 0.15;
    p.set(x, y, z); q.setFromAxisAngle(up, rnd() * 6.28); s.set(sc, sc * rr(0.9, 1.2), sc);
    mesh.setMatrixAt(placed, m.compose(p, q, s));
    p.y += 0.17; s.set(sc * 3.2, 1, sc * 3.2); q.identity();
    shadows.setMatrixAt(placed, m.compose(p, q, s));
    placed++;
  }
  mesh.count = shadows.count = placed;
  scene.add(shadows, mesh);
}

// Two big trees that frame the opening shot (moved in layout() per screen).
const heroGeo = pineGeometry({ tiers: 6 });
const heroL = new THREE.Mesh(heroGeo, pineMat);
const heroR = new THREE.Mesh(heroGeo, pineMat);
heroL.rotation.y = 0.4; heroR.rotation.y = 2.1;
scene.add(heroL, heroR);

// String lights spiralling down the right hero tree.
const bulbs = [];
{
  const n = 26;
  const bulbMat = new THREE.MeshBasicMaterial({ color: C.bulb, toneMapped: false });
  const bulbGeo = new THREE.SphereGeometry(0.06, 8, 6);
  for (let i = 0; i < n; i++) {
    const t = i / (n - 1);
    const a = t * Math.PI * 5.2;
    const y = 0.9 + t * 3.6;
    const r = 1.18 * (1 - (y - 0.55) / 4.9) + 0.06;
    const b = new THREE.Mesh(bulbGeo, bulbMat);
    b.position.set(Math.cos(a) * r, y, Math.sin(a) * r);
    const g = glow(C.bulb, 0.32, 0.8);
    g.position.copy(b.position);
    heroR.add(b, g);
    bulbs.push({ g, ph: i * 0.9 });
  }
}

// Soft snow mounds in the foreground, so the near snow isn't a flat sheet.
{
  const geo = new THREE.SphereGeometry(1, 20, 12);
  const mat = new THREE.MeshStandardMaterial({ color: C.snow, roughness: 1 });
  for (const [x, z, sx, sy] of [[-3.6, 9, 1.4, 0.4], [3.4, 10.5, 1.1, 0.33], [6, 1, 1.4, 0.4], [-7, 2, 1.8, 0.5]]) {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, groundH(x, z) - sy * 0.35, z);
    m.scale.set(sx, sy, sx * 0.8);
    scene.add(m);
  }
}

// Glitter: tiny points lying on the snow along the path that twinkle.
const glitterMat = new THREE.ShaderMaterial({
  transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  uniforms: { uTime: { value: 0 }, uPR: { value: dpr } },
  vertexShader: /* glsl */`
    attribute float aPhase;
    uniform float uTime, uPR;
    varying float vA;
    void main() {
      vec4 mv = modelViewMatrix * vec4(position, 1.0);
      vA = pow(max(0.0, sin(uTime * 1.7 + aPhase)), 12.0) * (1.0 - smoothstep(25.0, 45.0, -mv.z));
      gl_PointSize = uPR * 2.6;
      gl_Position = projectionMatrix * mv;
    }`,
  fragmentShader: /* glsl */`
    varying float vA;
    void main() {
      float d = length(gl_PointCoord - 0.5);
      float a = smoothstep(0.5, 0.0, d) * vA;
      if (a < 0.01) discard;
      gl_FragColor = vec4(1.0, 0.97, 0.92, a);
    }`,
});
{
  const n = Q.glitter, pos = new Float32Array(n * 3), ph = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const x = rr(-12, 12), z = rr(PATH_END - 4, 12);
    pos.set([x, groundH(x, z) + 0.04, z], i * 3);
    ph[i] = rnd() * 60;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('aPhase', new THREE.BufferAttribute(ph, 1));
  const pts = new THREE.Points(g, glitterMat);
  pts.frustumCulled = false;
  scene.add(pts);
}

/* Footprints: two people walking side by side down the path. They are
   revealed up to wherever the camera has walked, so the trail grows. */
const prints = (() => {
  const tex = canvasTexture(64, 128, (g) => {
    g.fillStyle = 'rgba(255,255,255,1)';
    g.beginPath(); g.ellipse(32, 44, 20, 34, 0, 0, Math.PI * 2); g.fill();   // sole
    g.beginPath(); g.ellipse(32, 104, 15, 18, 0, 0, Math.PI * 2); g.fill();  // heel
  });
  const mat = new THREE.MeshBasicMaterial({
    map: tex, color: '#8fa3d1', transparent: true, opacity: 0.55, depthWrite: false,
    polygonOffset: true, polygonOffsetFactor: -2,
  });
  const geo = new THREE.PlaneGeometry(0.2, 0.36).rotateX(-Math.PI / 2);
  const list = [];
  const step = 0.62;
  for (let z = 9; z > PATH_END + 3.2; z -= step) {
    const k = Math.round((9 - z) / step);
    for (const [wx, phase] of [[-0.42, 0], [0.42, 0.5]]) {
      const zz = z - phase * step;
      const foot = (k % 2 ? 1 : -1) * 0.12;
      const sway = Math.sin(zz * 0.08) * 0.5;   // the path wanders a little
      list.push([wx + foot + sway, zz]);
    }
  }
  list.sort((a, b) => b[1] - a[1]);
  const mesh = new THREE.InstancedMesh(geo, mat, list.length);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(1, 1, 1), p = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0);
  list.forEach(([x, z], i) => {
    p.set(x, groundH(x, z) + 0.05, z);
    q.setFromAxisAngle(up, rr(-0.12, 0.12));
    mesh.setMatrixAt(i, m.compose(p, q, s));
  });
  mesh.count = 0;
  mesh.frustumCulled = false;
  scene.add(mesh);
  return { mesh, zs: list.map((l) => l[1]) };
})();
let printsShown = 0;
function revealPrints(toZ) {
  let n = printsShown;
  while (n < prints.zs.length && prints.zs[n] > toZ) n++;
  if (n !== printsShown) { printsShown = n; prints.mesh.count = n; }
}

/* ==========================================================
   7. THE HIDDEN CAT — a little grey tabby (แมวลายสลิด)
   ========================================================== */
function makeCat() {
  const cat = new THREE.Group();
  const furTex = canvasTexture(256, 128, (g) => {
    g.fillStyle = '#a2a4ad'; g.fillRect(0, 0, 256, 128);
    g.strokeStyle = '#60636e'; g.lineCap = 'round';
    for (let i = 0; i < 14; i++) {
      const x = i * 18 + 6;
      g.lineWidth = 5 + (i % 3) * 2;
      g.beginPath(); g.moveTo(x, 10); g.bezierCurveTo(x + 8, 40, x - 6, 70, x + 4, 112); g.stroke();
    }
  });
  const fur = new THREE.MeshStandardMaterial({ map: furTex, roughness: 0.95 });
  const pale = new THREE.MeshStandardMaterial({ color: '#d9d9de', roughness: 0.95 });
  const dark = new THREE.MeshBasicMaterial({ color: '#1a1a22' });
  const pink = new THREE.MeshBasicMaterial({ color: '#f2a6b6' });
  const white = new THREE.MeshBasicMaterial({ color: '#ffffff' });

  const body = new THREE.Mesh(new THREE.SphereGeometry(0.32, 20, 14), fur);
  body.scale.set(1, 0.92, 0.85); body.position.y = 0.3;
  const chest = new THREE.Mesh(new THREE.SphereGeometry(0.18, 14, 10), pale);
  chest.position.set(0, 0.3, 0.2); chest.scale.set(1, 1.1, 0.6);

  const head = new THREE.Group(); head.position.y = 0.72;
  const skull = new THREE.Mesh(new THREE.SphereGeometry(0.3, 22, 16), fur);
  skull.scale.set(1.12, 0.95, 1);
  const muzzle = new THREE.Mesh(new THREE.SphereGeometry(0.12, 14, 10), pale);
  muzzle.position.set(0, -0.08, 0.24); muzzle.scale.set(1.3, 0.8, 0.7);
  head.add(skull, muzzle);
  for (const sx of [-1, 1]) {
    const ear = new THREE.Mesh(new THREE.ConeGeometry(0.1, 0.18, 4), fur);
    ear.position.set(sx * 0.19, 0.27, 0); ear.rotation.z = -sx * 0.35;
    const inner = new THREE.Mesh(new THREE.ConeGeometry(0.055, 0.1, 4), pink);
    inner.position.set(sx * 0.185, 0.25, 0.04); inner.rotation.z = -sx * 0.35;
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.045, 12, 10), dark);
    eye.position.set(sx * 0.11, 0.02, 0.27);
    const shine = new THREE.Mesh(new THREE.SphereGeometry(0.014, 8, 6), white);
    shine.position.set(sx * 0.11 + 0.015, 0.04, 0.31);
    const blush = new THREE.Mesh(new THREE.SphereGeometry(0.05, 10, 8), pink);
    blush.position.set(sx * 0.2, -0.06, 0.22); blush.scale.set(1, 0.55, 0.3);
    head.add(ear, inner, eye, shine, blush);
  }
  const nose = new THREE.Mesh(new THREE.SphereGeometry(0.022, 8, 6), pink);
  nose.position.set(0, -0.04, 0.32);
  head.add(nose);

  const paws = [-1, 1].map((sx) => {
    const p = new THREE.Mesh(new THREE.SphereGeometry(0.07, 10, 8), pale);
    p.position.set(sx * 0.11, 0.05, 0.22); p.scale.set(1, 0.7, 1.2);
    return p;
  });

  const tailPivot = new THREE.Group();
  tailPivot.position.set(0.05, 0.12, -0.24);
  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0, 0), new THREE.Vector3(0.22, 0.05, -0.1),
    new THREE.Vector3(0.32, 0.3, -0.06), new THREE.Vector3(0.26, 0.52, 0.04),
  ]);
  tailPivot.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 20, 0.05, 8), fur));

  // an invisible, generous hit area so a fingertip can find it
  const hit = new THREE.Mesh(new THREE.SphereGeometry(0.75, 8, 6),
    new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false }));
  hit.position.y = 0.5;

  cat.add(body, chest, head, ...paws, tailPivot, hit);
  cat.userData = { head, tailPivot, hit };
  return cat;
}
const cat = makeCat();
scene.add(cat);
// a little snow mound for the cat to peek over at the start
const mound = new THREE.Mesh(new THREE.SphereGeometry(1, 20, 12),
  new THREE.MeshStandardMaterial({ color: C.snow, roughness: 1 }));
scene.add(mound);
const catSpots = { hero: { pos: new THREE.Vector3(), rot: -0.45, scale: 0.36 }, home: null };
{
  // on the doormat of the home at the end of the path
  const lx = -0.75, lz = PATH_END + 1.85;
  catSpots.home = { pos: new THREE.Vector3(lx, groundH(HOME.x, HOME.z) - 0.12, lz), rot: 0.15, scale: 0.42 };
}
function seatCat(where) {
  const s = catSpots[where];
  cat.position.copy(s.pos); cat.rotation.y = s.rot; cat.scale.setScalar(s.scale);
  cat.userData.where = where;
}

/* ==========================================================
   8. FALLING SNOW (the box of flakes travels with the camera)
   ========================================================== */
const snowMat = new THREE.ShaderMaterial({
  transparent: true, depthWrite: false,
  uniforms: {
    uTime: { value: 0 }, uPR: { value: dpr },
    uSpeed: { value: reduceMotion ? 0.25 : 1 },
    uFall: { value: 0 },      // accumulated on the CPU so the speed can change smoothly
    uHeart: { value: 0 },     // 0 = snowflakes, 1 = little hearts (the hug)
    uColor: { value: new THREE.Color(C.flake) },
    uHeartColor: { value: new THREE.Color('#ffa9c0') },
    uCam: { value: new THREE.Vector3() },
  },
  vertexShader: /* glsl */`
    attribute float aSize;
    attribute float aPhase;
    uniform float uTime, uPR, uSpeed, uFall, uHeart;
    uniform vec3 uCam;
    varying float vA;
    void main() {
      vec3 p = position;
      float fall = uFall * (0.45 + aSize * 0.22);
      p.y = uCam.y - 6.0 + mod(p.y - fall - uCam.y, 24.0);
      p.x = uCam.x + mod(p.x - uCam.x + 38.0, 76.0) - 38.0;
      p.z = uCam.z + mod(p.z - uCam.z + 58.0, 62.0) - 58.0;
      p.x += sin(uTime * 0.5 * uSpeed + aPhase) * 0.6 + sin(uTime * 0.21 + aPhase * 2.0) * 0.35;
      p.z += cos(uTime * 0.4 * uSpeed + aPhase) * 0.4;
      vec4 mv = modelViewMatrix * vec4(p, 1.0);
      float d = -mv.z;
      gl_PointSize = min(aSize * uPR * (55.0 / d), 34.0 * uPR) * (1.0 + uHeart * 0.9);
      vA = smoothstep(0.6, 3.5, d) * (1.0 - smoothstep(45.0, 70.0, d));
      gl_Position = projectionMatrix * mv;
    }`,
  fragmentShader: /* glsl */`
    uniform vec3 uColor, uHeartColor;
    uniform float uHeart;
    varying float vA;
    void main() {
      float d = length(gl_PointCoord - 0.5);
      float flake = smoothstep(0.5, 0.12, d);
      // the classic heart curve: (x² + y² − 1)³ − x²y³ ≤ 0
      vec2 q = vec2(gl_PointCoord.x - 0.5, 0.5 - gl_PointCoord.y) * 2.7;
      q.y += 0.12;
      float f = pow(q.x * q.x + q.y * q.y - 1.0, 3.0) - q.x * q.x * q.y * q.y * q.y;
      float heart = 1.0 - smoothstep(-0.03, 0.08, f);
      float a = mix(flake, heart, uHeart) * vA * 0.92;
      if (a < 0.01) discard;
      gl_FragColor = vec4(mix(uColor, uHeartColor, uHeart), a);
      #include <colorspace_fragment>
    }`,
});
{
  const n = Q.flakes;
  const pos = new Float32Array(n * 3), size = new Float32Array(n), ph = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    pos.set([rr(-38, 38), rr(0, 24), rr(-60, 4)], i * 3);
    size[i] = Math.pow(rnd(), 2.2) * 3.2 + 0.8;
    ph[i] = rnd() * 6.28;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('aSize', new THREE.BufferAttribute(size, 1));
  g.setAttribute('aPhase', new THREE.BufferAttribute(ph, 1));
  const snow = new THREE.Points(g, snowMat);
  snow.frustumCulled = false;
  scene.add(snow);
}

/* ==========================================================
   8b. THE SNOW GLOBE — on a little table on the home's porch.
   Shake it (tap it, or the button) and the snow inside swirls up.
   ========================================================== */
const globe = (() => {
  const root = new THREE.Group();
  const parts = [];
  const top = new THREE.CylinderGeometry(0.36, 0.36, 0.05, 20); top.translate(0, 0.5, 0);
  const leg = new THREE.CylinderGeometry(0.04, 0.06, 0.5, 8); leg.translate(0, 0.25, 0);
  const foot = new THREE.CylinderGeometry(0.18, 0.2, 0.03, 16); foot.translate(0, 0.015, 0);
  parts.push(paint(top, '#9a6a4a'), paint(leg, '#6e4630'), paint(foot, '#6e4630'));
  root.add(new THREE.Mesh(merge(parts), new THREE.MeshLambertMaterial({ vertexColors: true })));

  const g = new THREE.Group();              // the globe itself — this is what wobbles
  g.position.y = 0.525;
  root.add(g);
  const R = 0.22, cy = 0.12 + R * 0.78;     // glass centre, in g's space
  const base = new THREE.Mesh(new THREE.CylinderGeometry(0.19, 0.24, 0.13, 28),
    new THREE.MeshStandardMaterial({ color: '#6e3f34', roughness: 0.45, envMap: ENV }));
  base.position.y = 0.065;
  const band = new THREE.Mesh(new THREE.TorusGeometry(0.195, 0.012, 8, 40),
    new THREE.MeshStandardMaterial({ color: '#e8c27a', metalness: 0.8, roughness: 0.3, envMap: ENV }));
  band.rotation.x = Math.PI / 2; band.position.y = 0.125;
  const floor = new THREE.Mesh(new THREE.CylinderGeometry(R * 0.9, R * 0.9, 0.03, 28),
    new THREE.MeshStandardMaterial({ color: C.snow, roughness: 1 }));
  floor.position.y = 0.14;
  g.add(base, band, floor);

  // a tiny copy of the home and a tiny pine inside
  const mini = makeHouse({ w: 3.4, d: 2.8, h: 2.2, roofH: 1.6, wall: C.home, lit: true, bigWindows: true });
  mini.group.scale.setScalar(0.045);
  mini.group.position.set(-0.035, 0.155, -0.02);
  mini.group.rotation.y = 0.35;
  const pine = new THREE.Mesh(pineGeometry({ tiers: 4 }), pineMat);
  pine.scale.setScalar(0.045);
  pine.position.set(0.095, 0.155, -0.04);
  g.add(mini.group, pine);

  const glass = new THREE.Mesh(new THREE.SphereGeometry(R, 40, 28), new THREE.MeshPhysicalMaterial({
    color: '#ffffff', roughness: 0.04, metalness: 0, transparent: true, opacity: 0.2,
    envMap: ENV, envMapIntensity: 2.2, clearcoat: 1, clearcoatRoughness: 0.03, depthWrite: false,
  }));
  glass.position.y = cy;
  glass.renderOrder = 2;
  g.add(glass);

  // snow inside: a tiny CPU simulation (a few hundred points at most)
  const N = small ? 110 : 180;
  const pos = new Float32Array(N * 3), vel = new Float32Array(N * 3);
  const floorY = 0.16 - cy;                 // relative to the glass centre
  for (let i = 0; i < N; i++) {
    const v = new THREE.Vector3().randomDirection().multiplyScalar(Math.cbrt(rnd()) * R * 0.85);
    pos.set([v.x, Math.max(floorY, v.y), v.z], i * 3);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const flakes = new THREE.Points(geo, new THREE.PointsMaterial({
    map: GLOW, color: '#ffffff', size: 0.022, transparent: true, depthWrite: false,
  }));
  flakes.position.y = cy;
  flakes.renderOrder = 1;
  g.add(flakes);

  // generous invisible hit area for a fingertip
  const hit = new THREE.Mesh(new THREE.SphereGeometry(0.42, 8, 6),
    new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false }));
  hit.position.y = cy;
  g.add(hit);

  root.position.set(0.85, 0, 2.55);
  HOME.group.add(root);
  return { root, g, hit, pos, vel, N, R: R * 0.88, floorY, geo, cy };
})();

function globeCentre() {
  return globe.g.localToWorld(new THREE.Vector3(0, globe.cy, 0));
}

function updateGlobe(dt) {
  if (mode !== 'walk' || current < stations.length - 2) return; // only near the end
  const { pos, vel, N, R, floorY } = globe;
  let moving = false;
  for (let i = 0; i < N; i++) {
    const k = i * 3;
    let x = pos[k], y = pos[k + 1], z = pos[k + 2];
    if (y <= floorY + 1e-4 && vel[k + 1] === 0) continue; // resting on the floor
    moving = true;
    vel[k] *= 1 - 1.6 * dt; vel[k + 2] *= 1 - 1.6 * dt;
    vel[k + 1] = vel[k + 1] * (1 - 1.6 * dt) - 0.05 * dt;   // slow, floaty gravity
    // a little swirl around the vertical axis
    vel[k] += -z * 0.9 * dt; vel[k + 2] += x * 0.9 * dt;
    x += vel[k] * dt; y += vel[k + 1] * dt; z += vel[k + 2] * dt;
    const r = Math.hypot(x, y, z);
    if (r > R) { x *= R / r; y *= R / r; z *= R / r; vel[k] *= -0.3; vel[k + 1] *= -0.3; vel[k + 2] *= -0.3; }
    if (y < floorY) { y = floorY; vel[k] = vel[k + 1] = vel[k + 2] = 0; }
    pos[k] = x; pos[k + 1] = y; pos[k + 2] = z;
  }
  if (moving) globe.geo.attributes.position.needsUpdate = true;
}

let shaking = false;
function shakeGlobe() {
  if (shaking) return;
  shaking = true;
  Sfx.chime();
  const { vel, N } = globe;
  for (let i = 0; i < N; i++) {
    vel[i * 3] = (Math.random() - 0.5) * 0.5;
    vel[i * 3 + 1] = 0.15 + Math.random() * 0.45;
    vel[i * 3 + 2] = (Math.random() - 0.5) * 0.5;
  }
  const r = globe.g.rotation;
  const tl = gsap.timeline({ onComplete: () => { shaking = false; } });
  if (!reduceMotion) {
    tl.to(r, { z: 0.22, duration: 0.08 })
      .to(r, { z: -0.2, duration: 0.12 })
      .to(r, { z: 0.14, duration: 0.11 })
      .to(r, { z: -0.08, duration: 0.1 })
      .to(r, { z: 0, duration: 0.6, ease: 'elastic.out(1, 0.4)' });
  }
  if (navigator.vibrate) navigator.vibrate([18, 40, 18]);
  onShaken();
}

/* ==========================================================
   9. CAMERA, LAYOUT, LOOP
   ========================================================== */
const view = { pos: new THREE.Vector3(), look: new THREE.Vector3(0, 2.4, -12), lookY: 2.4 };
const parallax = { x: 0, y: 0, tx: 0, ty: 0 };
let portrait = false;
let mode = 'hero'; // 'hero' | 'walk'

function halfWidthAt(dist) {
  return Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * dist * camera.aspect;
}

function layout() {
  const w = innerWidth, h = innerHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  portrait = camera.aspect < 0.85;
  camera.fov = portrait ? 58 : 40;
  camera.updateProjectionMatrix();
  view.pos.set(0, portrait ? 3.2 : 3.3, portrait ? 15 : 14);
  // on a tall phone screen, tilt up so the village sits mid-screen, not a sheet of snow
  view.lookY = portrait ? 5.2 : 2.4;
  if (mode === 'hero') { camera.position.copy(view.pos); view.look.set(0, view.lookY, -12); }

  // hero trees hug the left and right edges of whatever screen this is
  const zL = 6.5, zR = 4;
  const hw = halfWidthAt(view.pos.z - zL);
  const sc = THREE.MathUtils.clamp(hw * 0.4, 1.0, 2.4);
  heroL.scale.setScalar(sc * 1.08);
  heroL.position.set(-hw * 1.02, groundH(-hw * 1.02, zL) - 0.3, zL);
  const hwR = halfWidthAt(view.pos.z - zR);
  heroR.scale.setScalar(sc * 0.9);
  heroR.position.set(hwR * 1.0, groundH(hwR * 1.0, zR) - 0.3, zR);

  // the cat starts in front of the right tree, half behind a snow mound
  const cx = hwR * 1.0 - sc * 0.95, cz = zR + 1.4;
  const cy = groundH(cx, cz) - 0.05;
  catSpots.hero.pos.set(cx, cy, cz);
  mound.position.set(cx + 0.05, cy - 0.12, cz + 0.42);
  mound.scale.set(0.42, 0.3, 0.3);
  if (cat.userData.where !== 'home') seatCat('hero');

  if (mode === 'walk' && current > 0) {
    // re-aim for the new screen shape without animating
    const st = stationCam(stations[current]);
    camera.position.copy(st.pos); view.look.copy(st.look);
  }
}

const clock = new THREE.Clock();
function frame() {
  const dt = Math.min(clock.getDelta(), 0.05);
  const t = clock.elapsedTime;
  snowMat.uniforms.uTime.value = t;
  snowMat.uniforms.uFall.value += dt * snowMat.uniforms.uSpeed.value * (1 - 0.55 * snowMat.uniforms.uHeart.value);
  updateGlobe(dt);
  updateHug(dt);
  snowMat.uniforms.uCam.value.copy(camera.position);
  glitterMat.uniforms.uTime.value = reduceMotion ? 1.0 : t;

  // ease the camera toward the pointer (or a slow drift on touch screens)
  if (!reduceMotion) {
    if (small) { parallax.tx = Math.sin(t * 0.13) * 0.5; parallax.ty = Math.sin(t * 0.09) * 0.2; }
    parallax.x += (parallax.tx - parallax.x) * Math.min(1, dt * 2.2);
    parallax.y += (parallax.ty - parallax.y) * Math.min(1, dt * 2.2);
  }
  if (mode === 'hero' && !gsap.isTweening(camera.position)) {
    camera.position.set(view.pos.x + parallax.x * 0.9, view.pos.y + parallax.y * 0.4, view.pos.z);
  }
  camera.lookAt(view.look);
  sky.position.copy(camera.position);
  skyGroup.position.copy(camera.position);
  if (mode === 'walk') revealPrints(camera.position.z - 2.5);

  for (const b of bulbs) b.g.material.opacity = 0.55 + 0.4 * Math.sin(t * 2.2 + b.ph) ** 2;
  for (const f of flickers) f.s.material.opacity = f.base * (0.88 + 0.12 * Math.sin(t * 3.1 + f.ph));

  // the cat: a lazy tail, now and then a head tilt
  const { head, tailPivot } = cat.userData;
  tailPivot.rotation.y = Math.sin(t * 1.6) * 0.35;
  head.rotation.z = Math.sin(t * 0.7) > 0.93 ? Math.sin(t * 6) * 0.12 : head.rotation.z * 0.9;

  renderer.render(scene, camera);
}

addEventListener('resize', layout);
addEventListener('pointermove', (e) => {
  if (e.pointerType !== 'mouse') return;
  parallax.tx = (e.clientX / innerWidth - 0.5) * 2;
  parallax.ty = -(e.clientY / innerHeight - 0.5) * 2;
});
document.addEventListener('visibilitychange', () => {
  renderer.setAnimationLoop(document.hidden ? null : frame);
  if (!document.hidden) clock.getDelta();
});

/* ---------- taps on the canvas: the cat, or a swipe to walk ---------- */
const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
let downAt = null;
canvas.addEventListener('pointerdown', (e) => { downAt = [e.clientX, e.clientY]; });
canvas.addEventListener('pointerup', (e) => {
  if (!downAt) return;
  const dx = e.clientX - downAt[0], dy = e.clientY - downAt[1];
  downAt = null;
  if (mode === 'walk' && Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.5) {
    go(current + (dx < 0 ? 1 : -1));
    return;
  }
  if (Math.hypot(dx, dy) > 12) return;
  ndc.set((e.clientX / innerWidth) * 2 - 1, -(e.clientY / innerHeight) * 2 + 1);
  ray.setFromCamera(ndc, camera);
  if (ray.intersectObject(cat.userData.hit).length) petCat();
  else if (stations[current]?.at === 'globe' && ray.intersectObject(globe.hit).length) shakeGlobe();
});

let catFound = false;
function petCat() {
  Sfx.meow();
  if (!reduceMotion) {
    gsap.timeline()
      .to(cat.position, { y: '+=0.35', duration: 0.18, ease: 'power2.out' })
      .to(cat.position, { y: '-=0.35', duration: 0.32, ease: 'bounce.out' });
  }
  const p = cat.position.clone(); p.y += 0.8 * cat.scale.y / 0.4;
  const [x, y] = toScreen(p);
  hearts(x, y);
  const lines = cat.userData.where === 'home'
    ? ['เมี้ยว~ มารอที่บ้านด้วยกันน้า ♡', 'เมี้ยว ♡']
    : [catFound ? 'เมี้ยว~ ♡' : 'เจอเราแล้วว~ เมี้ยว ♡'];
  toast(lines[Math.floor(Math.random() * lines.length)]);
  catFound = true;
}

function toScreen(v) {
  const p = v.clone().project(camera);
  return [(p.x + 1) / 2 * innerWidth, (1 - p.y) / 2 * innerHeight];
}

/* ==========================================================
   10. THE WALK
   Stations come from the <article>s in #chapters (index.html):
     data-at="house-1".."house-7"  stand at that month's house
     data-at="house-8"             stand at this month's house
     data-at="house-8-tv"          a step closer, the funny TV
     data-at="path"                the quiet bit of path before home
     data-at="home"                the little lit house at the end
   ========================================================== */
const stations = [{ at: 'hero' }, ...[...document.querySelectorAll('#chapters > article')].map((el) => ({
  at: el.dataset.at,
  eyebrow: el.dataset.eyebrow || '',
  title: el.querySelector('h2')?.innerHTML || '',
  text: [...el.querySelectorAll('p')].map((p) => p.outerHTML).join(''),
  media: [...el.querySelectorAll('img[data-src], video[data-src]')],
}))];
let current = 0, busy = false;

function houseFor(at) {
  const m = /^house-(\d)/.exec(at);
  if (!m) return at === 'home' ? HOME : null;
  const i = +m[1];
  return i === 8 ? H8 : MONTHS[i - 1];
}

/* Where the camera stands for a station. Phones stand a bit further
   back and look higher, so the house sits above the photos/card. */
function stationCam(st) {
  const pos = new THREE.Vector3(), look = new THREE.Vector3();
  if (st.at === 'globe') {
    const c = globeCentre();
    const back = portrait ? 1.75 : 1.35;
    pos.set(c.x + (portrait ? 0 : 0.15), c.y + 0.32, c.z + back);
    look.set(c.x + (portrait ? 0 : halfWidthAt(back) * 0.5), c.y + (portrait ? -0.42 : 0.02), c.z);
    return { pos, look };
  }
  if (st.at === 'path') {
    const z = PATH_END + 13;
    pos.set(0, groundH(0, z) + 1.9, z);
    look.set(0, groundH(0, PATH_END) + (portrait ? -0.6 : 2.6), PATH_END - 6);
    return { pos, look };
  }
  /* Landscape: the house sits in the left half, photos + card on the right.
     Portrait: the house sits in the top third, photos + card below it. */
  const h = houseFor(st.at);
  const backFor = (extra) => (portrait ? 10 : THREE.MathUtils.clamp(13 - camera.aspect * 3.2, 7.4, 10.5)) + extra;
  if (st.at === 'home') {
    const back = backFor(1.6);
    const z = h.z + back;
    pos.set(0, groundH(0, z) + 1.9, z);
    look.set(portrait ? -0.2 : halfWidthAt(back) * 0.45, groundH(0, h.z) + (portrait ? -2.2 : 1.6), h.z);
    return { pos, look };
  }
  const close = st.at === 'house-8-tv' ? 1.6 : 0;
  // narrower landscape screens stand further back so the house still fits its half
  const back = backFor((h === H8 ? 2.4 : 0) - close);
  const z = h.z + back;
  pos.set(h.x * 0.3, groundH(0, z) + 2.1, z);
  if (portrait) look.set(h.x * 0.85, groundH(h.x, h.z) - 1.3, h.z);
  else look.set(h.x + halfWidthAt(back) * 0.5, groundH(h.x, h.z) + 1.6, h.z);
  return { pos, look };
}

const storyEl = $('#story'), photosEl = $('#photos');
const cardEl = $('#card'), eyebrowEl = $('#cardEyebrow'), titleEl = $('#cardTitle'), textEl = $('#cardText');
const prevBtn = $('#prev'), nextBtn = $('#nextBtn'), dotsEl = $('#dots');
for (let i = 1; i < stations.length; i++) dotsEl.appendChild(document.createElement('i'));

function setDots() {
  [...dotsEl.children].forEach((d, i) => d.classList.toggle('is-on', i + 1 <= current));
  const last = current === stations.length - 1;
  nextBtn.disabled = last;
  nextBtn.hidden = last;
}

/* Build the photo pile for a station. Images only get a real src here,
   so nothing past the opening scene downloads until it is needed. */
function buildMedia(st) {
  photosEl.replaceChildren();
  const n = st.media.length;
  const layouts = {
    1: [[0, 0, -2]],
    2: [[-24, 2, -6], [24, -2, 5]],
    3: [[-30, 4, -8], [30, 2, 7], [0, -4, -1]],
  }[Math.min(n, 3)] || [];
  return st.media.map((src, i) => {
    const [x, y, r] = layouts[i] || [0, 0, 0];
    let el;
    if (src.tagName === 'VIDEO') {
      el = document.createElement('figure');
      el.className = 'tv';
      el.innerHTML = '<div class="tv__screen"><video muted playsinline loop preload="auto"></video></div><div class="tv__knobs"><i></i><i></i></div>';
      const v = el.querySelector('video');
      v.poster = src.dataset.poster || '';
      v.src = src.dataset.src;
      v.setAttribute('aria-label', src.getAttribute('aria-label') || '');
    } else {
      el = document.createElement('figure');
      el.className = 'pola' + (src.dataset.kind === 'sticker' ? ' pola--sticker' : '');
      const img = new Image();
      img.decoding = 'async';
      img.alt = src.alt || '';
      img.src = src.dataset.src;
      el.appendChild(img);
      if (src.dataset.caption) {
        const cap = document.createElement('figcaption');
        cap.textContent = src.dataset.caption;
        el.appendChild(cap);
      }
    }
    el.style.setProperty('--x', `${x}%`);
    el.style.setProperty('--y', `${y}%`);
    el.style.setProperty('--r', `${r}deg`);
    el.style.zIndex = src.tagName === 'VIDEO' ? 5 : i + 1;
    el.classList.toggle('is-many', n > 1);
    photosEl.appendChild(el);
    gsap.set(el, { xPercent: -50, yPercent: -50 });
    return el;
  });
}

// Warm the browser cache for the next station's photos.
function preload(i) {
  const st = stations[i];
  if (!st || !st.media) return;
  for (const m of st.media) if (m.tagName === 'IMG') { const im = new Image(); im.src = m.dataset.src; }
}

function hideStory(d = 1) {
  const els = [...photosEl.children];
  photosEl.querySelectorAll('video').forEach((v) => v.pause());
  return gsap.timeline()
    .to(els, { y: '-=40', autoAlpha: 0, scale: 0.9, duration: 0.45 * D * d, stagger: 0.05, ease: 'power2.in' }, 0)
    .to(cardEl, { autoAlpha: 0, y: 14, duration: 0.4 * D * d, ease: 'power2.in' }, 0);
}

function showStory(st) {
  eyebrowEl.textContent = st.eyebrow;
  titleEl.innerHTML = st.title;
  textEl.innerHTML = st.text;
  fillCountdowns(textEl);
  const els = buildMedia(st);
  // photos rise out of the house's window
  const h = houseFor(st.at);
  let ox = innerWidth / 2, oy = innerHeight * 0.4;
  if (h) {
    const wp = h.windowAt.clone();
    h.group.localToWorld(wp);
    [ox, oy] = toScreen(wp);
  }
  const box = photosEl.getBoundingClientRect();
  const tl = gsap.timeline();
  els.forEach((el, i) => {
    const r = el.getBoundingClientRect();
    const fx = ox - (r.left + r.width / 2), fy = oy - (r.top + r.height / 2);
    tl.fromTo(el,
      { x: reduceMotion ? 0 : fx, y: reduceMotion ? 0 : fy, scale: reduceMotion ? 1 : 0.15, autoAlpha: 0, rotation: 0 },
      { x: 0, y: 0, scale: 1, autoAlpha: 1, rotation: parseFloat(el.style.getPropertyValue('--r')) || 0,
        duration: 1.1 * D, ease: 'back.out(1.25)' }, 0.15 + i * 0.18);
  });
  void box;
  tl.fromTo(cardEl, { autoAlpha: 0, y: 16 }, { autoAlpha: 1, y: 0, duration: 0.8 * D, ease: 'power2.out' }, 0.35);
  photosEl.querySelectorAll('video').forEach((v) => {
    v.play().catch(() => {});
    v.closest('.tv').addEventListener('click', () => (v.paused ? v.play() : v.pause()));
  });
  return tl;
}

function fillCountdowns(root) {
  root.querySelectorAll('[data-countdown]').forEach((el) => {
    const target = new Date(`${el.dataset.countdown}T00:00:00`);
    const days = Math.max(0, Math.ceil((target - new Date()) / 864e5));
    el.innerHTML = el.innerHTML.replace('{days}', `<b>${days}</b>`);
  });
}

function go(i) {
  if (busy || i < 0 || i >= stations.length || i === current) return;
  busy = true;
  const from = current;
  current = i;
  const st = stations[i];

  if (i === 0) { // back to the opening scene
    hideStory().then(() => {
      gsap.to(storyEl, { autoAlpha: 0, duration: 0.3 });
      mode = 'hero';
      seatCat('hero');
      gsap.to(view.look, { x: 0, y: view.lookY, z: -12, duration: 2.4 * D, ease: 'power2.inOut' });
      gsap.to(camera.position, { x: view.pos.x, y: view.pos.y, z: view.pos.z, duration: 2.4 * D, ease: 'power2.inOut',
        onComplete: () => { busy = false; } });
      gsap.to('#hero, .corner', { autoAlpha: 1, y: 0, duration: 0.8 * D, delay: 1.6 * D });
    });
    return;
  }

  const target = stationCam(st);
  const sameSpot = from > 0 && stationCam(stations[from]).pos.distanceTo(target.pos) < 0.5;
  const dist = camera.position.distanceTo(target.pos);
  const dur = sameSpot ? 0.8 : THREE.MathUtils.clamp(1.4 + dist * 0.09, 1.8, 4.2);

  (from === 0 ? Promise.resolve() : hideStory()).then(() => {
    if (from === 0) {
      mode = 'walk';
      gsap.to('#hero, .corner', { autoAlpha: 0, y: -16, duration: 0.8 * D, ease: 'power2.in' });
      gsap.set(storyEl, { autoAlpha: 1 });
      storyEl.hidden = false;
    }
    if (st.at === 'home' || st.at === 'path' || st.at === 'globe') seatCat('home');
    hideEnding();
    // walking: a gentle bob while moving, then settle
    const walk = gsap.timeline({ onComplete: () => arrive(st) });
    walk.to(camera.position, { x: target.pos.x, y: target.pos.y, z: target.pos.z, duration: dur * D, ease: 'power2.inOut' }, 0);
    walk.to(view.look, { x: target.look.x, y: target.look.y, z: target.look.z, duration: dur * D, ease: 'power2.inOut' }, 0);
    const h = houseFor(st.at);
    if (h && h !== HOME) {
      const lp = h.group.position;
      walk.set(visitLight.position, { x: lp.x - h.side * 1.5, y: lp.y + 2, z: lp.z + 2.5 }, 0);
      walk.to(visitLight, { intensity: 12, duration: 1 * D }, dur * D * 0.7);
    } else {
      walk.to(visitLight, { intensity: 0, duration: 0.6 * D }, 0);
    }
    setDots();
  });
}

function arrive(st) {
  const h = houseFor(st.at);
  if (h && h !== HOME) lightHouse(h);
  showStory(st);
  // let the next tap through once the card is up; photos can finish settling meanwhile
  gsap.delayedCall(0.7 * D, () => { busy = false; });
  preload(current + 1);
  if (st.at === 'globe') showShake();
}

nextBtn.addEventListener('click', () => go(current + 1));
prevBtn.addEventListener('click', () => go(current - 1));
addEventListener('keydown', (e) => {
  if (mode !== 'walk') return;
  if (e.key === 'ArrowRight') go(current + 1);
  if (e.key === 'ArrowLeft') go(current - 1);
});

/* ==========================================================
   10b. THE ENDING
   Shake the globe → the hug button appears → hold it and the
   falling snow slowly turns into hearts → the letter.
   ========================================================== */
const shakeBtn = $('#shakeBtn'), hugEl = $('#hug'), hugBtn = $('#hugBtn'), hugFill = $('#hugFill');
const warmth = $('#warmth'), letterEl = $('#letter');
const HOLD = reduceMotion ? 1.2 : 2.8;            // seconds of holding for a full hug
const RING = 2 * Math.PI * 54;
hugFill.style.strokeDasharray = RING;
const hug = { active: false, holding: false, p: 0, done: false, nextHeart: 0 };

function showShake() {
  shakeBtn.hidden = false;
  gsap.fromTo(shakeBtn, { autoAlpha: 0, y: 8 }, { autoAlpha: 1, y: 0, duration: 0.5 * D });
}
function hideEnding() {
  shakeBtn.hidden = true;
  if (!hug.done) { hugEl.hidden = true; hug.active = false; hug.holding = false; }
}

function onShaken() {
  if (hug.active || hug.done) return;
  gsap.delayedCall(1.1 * D, () => {
    if (stations[current]?.at !== 'globe') return;
    shakeBtn.hidden = true;
    gsap.to(cardEl, { autoAlpha: 0, y: 10, duration: 0.4 * D, onComplete: () => {
      hugEl.hidden = false;
      hug.active = true;
      gsap.fromTo(hugEl, { autoAlpha: 0, scale: 0.9 }, { autoAlpha: 1, scale: 1, duration: 0.7 * D, ease: 'back.out(1.6)' });
    } });
  });
}
shakeBtn.addEventListener('click', shakeGlobe);

// hold to hug — pointer, or keep Space/Enter pressed
hugBtn.addEventListener('pointerdown', (e) => {
  if (!hug.active) return;
  hug.holding = true;
  try { hugBtn.setPointerCapture(e.pointerId); } catch (_) { /* fine: we still get pointerup */ }
  if (navigator.vibrate) navigator.vibrate(12);
});
for (const ev of ['pointerup', 'pointercancel', 'lostpointercapture']) hugBtn.addEventListener(ev, () => { hug.holding = false; });
hugBtn.addEventListener('keydown', (e) => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); hug.holding = true; } });
hugBtn.addEventListener('keyup', () => { hug.holding = false; });
hugBtn.addEventListener('contextmenu', (e) => e.preventDefault());

function updateHug(dt) {
  if (!hug.active || hug.done) return;
  hug.p = THREE.MathUtils.clamp(hug.p + (hug.holding ? dt / HOLD : -dt / 0.9), 0, 1);
  const e = hug.p * hug.p * (3 - 2 * hug.p);
  snowMat.uniforms.uHeart.value = e;
  hugFill.style.strokeDashoffset = RING * (1 - hug.p);
  hugBtn.style.transform = `scale(${1 + e * 0.08})`;
  warmth.style.opacity = e * 0.55;
  if (hug.holding && hug.p > 0.15 && performance.now() > hug.nextHeart) {
    const r = hugBtn.getBoundingClientRect();
    hearts(r.left + r.width / 2, r.top + 10, 2);
    hug.nextHeart = performance.now() + 260;
  }
  if (hug.p >= 1) finishHug();
}

function finishHug() {
  hug.done = true; hug.holding = false;
  if (navigator.vibrate) navigator.vibrate([30, 50, 30, 50, 60]);
  Sfx.chime();
  snowMat.uniforms.uHeart.value = 1;
  const r = hugBtn.getBoundingClientRect();
  hearts(r.left + r.width / 2, r.top + r.height / 2, 16);
  gsap.to(warmth, { opacity: 0.75, duration: 1.2 * D });
  // step back and look up a little, so the falling hearts show against the sky
  gsap.to(camera.position, { z: '+=2.6', y: '+=1.1', duration: 3 * D, ease: 'power2.inOut' });
  gsap.to(view.look, { y: '+=2.2', duration: 3 * D, ease: 'power2.inOut' });
  gsap.to([hugEl, '.walk', photosEl], { autoAlpha: 0, duration: 0.6 * D, delay: 0.3 * D });
  gsap.delayedCall(1.4 * D, () => {
    letterEl.hidden = false;
    letterEl.querySelector('.letter__paper').scrollTop = 0;
    gsap.fromTo(letterEl, { autoAlpha: 0 }, { autoAlpha: 1, duration: 0.8 * D });
    gsap.fromTo('.letter__paper', { y: 40, rotation: -2 }, { y: 0, rotation: -0.6, duration: 1.2 * D, ease: 'power3.out' });
  });
}

/* ---------- replay: put the whole village back the way it started ---------- */
$('#replay').addEventListener('click', () => {
  gsap.to(letterEl, { autoAlpha: 0, duration: 0.5 * D, onComplete: () => { letterEl.hidden = true; } });
  gsap.to(warmth, { opacity: 0, duration: 1.5 * D });
  gsap.to(snowMat.uniforms.uHeart, { value: 0, duration: 2 * D });
  Object.assign(hug, { active: false, holding: false, p: 0, done: false });
  hugFill.style.strokeDashoffset = RING;
  hugBtn.style.transform = '';
  hugEl.hidden = true; shakeBtn.hidden = true;
  gsap.set(['.walk', photosEl], { autoAlpha: 1 });
  photosEl.replaceChildren();
  gsap.set(cardEl, { autoAlpha: 0 });

  const off = new THREE.Color(C.windowOff);
  for (const h of [...MONTHS, H8]) {
    h.lit = false;
    h.winMat.color.copy(off);
    for (const f of h.glows) f.base = 0;
    if (h.bulbs) for (const { b, g } of h.bulbs) { b.visible = false; g.material.opacity = 0; }
  }
  printsShown = 0; prints.mesh.count = 0;
  gsap.to(visitLight, { intensity: 0, duration: 0.5 });

  busy = true;
  current = 0;
  mode = 'hero';
  setDots();
  gsap.to(storyEl, { autoAlpha: 0, duration: 0.4 });
  seatCat('hero');
  gsap.to(view.look, { x: 0, y: view.lookY, z: -12, duration: 3.5 * D, ease: 'power2.inOut' });
  gsap.to(camera.position, { x: view.pos.x, y: view.pos.y, z: view.pos.z, duration: 3.5 * D, ease: 'power2.inOut',
    onComplete: () => { busy = false; } });
  gsap.to('#hero, .corner', { autoAlpha: 1, y: 0, duration: 0.9 * D, delay: 2.6 * D });
});

/* ==========================================================
   11. PAGE UI
   ========================================================== */
function hearts(x, y, n = 6) {
  const fx = $('#fx');
  for (let i = 0; i < n; i++) {
    const s = document.createElement('span');
    s.className = 'fx__heart';
    s.textContent = '♥';
    s.style.left = `${x + (Math.random() - 0.5) * 30}px`;
    s.style.top = `${y}px`;
    s.style.setProperty('--dx', `${(Math.random() - 0.5) * 70}px`);
    s.style.animationDelay = `${i * 0.07}s`;
    s.style.fontSize = `${12 + Math.random() * 12}px`;
    fx.appendChild(s);
    setTimeout(() => s.remove(), 2000);
  }
}

let toastTimer;
function toast(msg) {
  const el = $('#toast');
  el.textContent = msg;
  el.classList.add('is-on');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('is-on'), 2200);
}

/* Small synthesized sounds (no files), same idea as the 6-month book. */
const Sfx = (() => {
  let ac = null;
  const ctx = () => {
    if (!ac) { const AC = window.AudioContext || window.webkitAudioContext; if (AC) ac = new AC(); }
    if (ac && ac.state === 'suspended') ac.resume();
    return ac;
  };
  return {
    unlock: ctx,
    chime() {
      const a = ctx(); if (!a) return;
      const t = a.currentTime;
      [1568, 1976, 2349, 3136].forEach((f, i) => {
        const o = a.createOscillator(), g = a.createGain();
        o.type = 'sine'; o.frequency.value = f;
        const s0 = t + i * 0.07;
        g.gain.setValueAtTime(0, s0);
        g.gain.linearRampToValueAtTime(0.06, s0 + 0.01);
        g.gain.exponentialRampToValueAtTime(0.0008, s0 + 1.2);
        o.connect(g).connect(a.destination);
        o.start(s0); o.stop(s0 + 1.25);
      });
    },
    meow() {
      const a = ctx(); if (!a) return;
      const t = a.currentTime;
      const o = a.createOscillator(), f = a.createBiquadFilter(), g = a.createGain();
      o.type = 'sawtooth';
      o.frequency.setValueAtTime(620, t);
      o.frequency.linearRampToValueAtTime(980, t + 0.12);
      o.frequency.linearRampToValueAtTime(560, t + 0.5);
      f.type = 'bandpass'; f.Q.value = 3;
      f.frequency.setValueAtTime(1200, t);
      f.frequency.linearRampToValueAtTime(2200, t + 0.15);
      f.frequency.linearRampToValueAtTime(900, t + 0.5);
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(0.22, t + 0.05);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.55);
      o.connect(f).connect(g).connect(a.destination);
      o.start(t); o.stop(t + 0.6);
    },
  };
})();

/* ---------- music: always on ----------
   There is deliberately no off switch. Browsers refuse sound before the
   first touch, so: try straight away (the autoplay attribute already
   asked), and otherwise start on the very first tap/click/key anywhere.
   The listeners stay on, so if the phone pauses it (call, lock screen)
   the next tap brings it back. A hidden tab pauses it and showing the
   tab resumes it. */
const bgm = $('#bgm');
const MUSIC_VOL = 0.75;
let musicStarted = false;
function playMusic() {
  if (!bgm.paused || document.hidden) return;
  if (!musicStarted) bgm.volume = 0;
  bgm.play().then(() => {
    if (!musicStarted) {
      musicStarted = true;
      gsap.to(bgm, { volume: MUSIC_VOL, duration: 2.5, ease: 'power1.out' });   // fade in once
    }
  }).catch(() => {});
}
for (const ev of ['pointerup', 'touchend', 'click', 'keydown']) {
  addEventListener(ev, playMusic, { passive: true, capture: true });
}
document.addEventListener('visibilitychange', () => {
  if (document.hidden) bgm.pause(); else playMusic();
});
playMusic();

$('#enter').addEventListener('click', () => {
  Sfx.unlock();
  playMusic();
  go(1);
});

/* ---------- start ---------- */
function ready() {
  const go = () => {
    $('#loader').classList.add('is-done');
    document.body.classList.add('is-ready');
  };
  const fonts = document.fonts ? document.fonts.ready : Promise.resolve();
  Promise.race([fonts, new Promise((r) => setTimeout(r, 1500))]).then(() => setTimeout(go, 150));
}

seatCat('hero');
layout();
setDots();
renderer.compile(scene, camera);
renderer.setAnimationLoop(frame);
ready();
