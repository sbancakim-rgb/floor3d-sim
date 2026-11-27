// 가구·가전·조명 카탈로그. 모든 모델은 기본 도형으로 만든 단순 모델이며,
// 원점은 바닥 중앙, 정면은 +Z 방향. 크기(w 가로, d 깊이, h 높이)는 미터.
import * as THREE from '../vendor/three.module.js';
import { getModelSync, loadModel } from './models.js';

const matCache = new Map();
export function mat(color, rough = .7, metal = 0, extra = {}) {
  const key = color + rough + metal + JSON.stringify(extra);
  if (!matCache.has(key)) matCache.set(key, new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal, ...extra }));
  return matCache.get(key);
}

function box(g, w, h, d, x, y, z, m) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(Math.max(w, .001), Math.max(h, .001), Math.max(d, .001)), m);
  mesh.position.set(x, y + h / 2, z);
  mesh.castShadow = mesh.receiveShadow = true;
  g.add(mesh);
  return mesh;
}

function cyl(g, rt, rb, h, x, y, z, m, seg = 24) {
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, seg), m);
  mesh.position.set(x, y + h / 2, z);
  mesh.castShadow = mesh.receiveShadow = true;
  g.add(mesh);
  return mesh;
}

function sphere(g, r, x, y, z, m) {
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(r, 20, 14), m);
  mesh.position.set(x, y, z);
  mesh.castShadow = true;
  g.add(mesh);
  return mesh;
}

function legs(g, w, d, h, inset, r, m) {
  for (const sx of [-1, 1]) for (const sz of [-1, 1])
    cyl(g, r, r, h, sx * (w / 2 - inset), 0, sz * (d / 2 - inset), m, 10);
}

const lighter = (hex, k) => '#' + new THREE.Color(hex).lerp(new THREE.Color('#ffffff'), k).getHexString();
const darker = (hex, k) => '#' + new THREE.Color(hex).lerp(new THREE.Color('#000000'), k).getHexString();

const WOOD_LEG = '#5a3d28';
const METAL = '#b8bcc2';
const BLACK = '#1d1f22';

// ---------------- 모델 생성 함수 ----------------
const B = {
  sofa(g, { w, d, h, color }) {
    const m = mat(color, .9), m2 = mat(lighter(color, .12), .95);
    const lh = .1, seat = .42;
    legs(g, w, d, lh, .08, .025, mat(WOOD_LEG));
    box(g, w, seat - lh - .12, d, 0, lh, 0, m);
    const arm = Math.min(.18, w * .12);
    const n = Math.max(1, Math.round((w - arm * 2) / .7));
    const cw = (w - arm * 2) / n;
    for (let i = 0; i < n; i++) box(g, cw - .02, .14, d - .22, -w / 2 + arm + cw * (i + .5), seat - .14, .1, m2);
    box(g, w, h - lh, .2, 0, lh, -d / 2 + .1, m);
    for (const s of [-1, 1]) box(g, arm, .62 - lh, d, s * (w / 2 - arm / 2), lh, 0, m);
  },
  sofaL(g, { w, d, h, color }) {
    const m = mat(color, .9), m2 = mat(lighter(color, .12), .95);
    const main = Math.min(.95, d * .45), lh = .1;
    legs(g, w, main, lh, .08, .025, mat(WOOD_LEG));
    box(g, w, .2, main, 0, lh, -d / 2 + main / 2, m);
    box(g, w - .4, .14, main - .22, -.2, .3, -d / 2 + main / 2 + .1, m2);
    box(g, w, h - lh, .2, 0, lh, -d / 2 + .1, m);
    box(g, .18, .62 - lh, main, -w / 2 + .09, lh, -d / 2 + main / 2, m);
    // 카우치(앞으로 튀어나온 부분)
    box(g, .9, .2, d - main, w / 2 - .45, lh, main / 2, m);
    box(g, .86, .14, d - main, w / 2 - .45, .3, main / 2, m2);
    box(g, .18, .62 - lh, d, w / 2 - .09, lh, 0, m);
    box(g, .9, lh, .05, w / 2 - .45, 0, d / 2 - .05, mat(WOOD_LEG));
  },
  coffeeTable(g, { w, d, h, color }) {
    box(g, w, .04, d, 0, h - .04, 0, mat(color, .5));
    box(g, w - .1, .02, d - .1, 0, .12, 0, mat(color, .5));
    legs(g, w, d, h - .04, .05, .02, mat(BLACK, .4, .6));
  },
  sideTable(g, { w, h, color }) {
    cyl(g, w / 2, w / 2, .03, 0, h - .03, 0, mat(color, .5));
    cyl(g, .02, .02, h - .03, 0, 0, 0, mat(BLACK, .4, .6));
    cyl(g, w * .3, w * .3, .02, 0, 0, 0, mat(BLACK, .4, .6));
  },
  tvStand(g, { w, d, h, color }) {
    const m = mat(color, .55);
    box(g, w, h - .08, d, 0, .08, 0, m);
    legs(g, w, d, .08, .06, .015, mat(BLACK, .4, .6));
    const n = Math.max(2, Math.round(w / .6));
    for (let i = 1; i < n; i++) box(g, .006, h - .14, .002, -w / 2 + w * i / n, .11, d / 2 + .001, mat(darker(color, .3)));
  },
  tv(g, { w, h }) {
    box(g, w, h, .04, 0, .06, 0, mat(BLACK, .3, .2));
    box(g, w - .03, h - .03, .002, 0, .075, .021, mat('#0a0c10', .1, .3, { emissive: '#101820' }));
    box(g, .3, .02, .18, 0, 0, 0, mat(BLACK, .4, .5));
    box(g, .06, .07, .03, 0, 0, -.01, mat(BLACK, .4, .5));
  },
  bookshelf(g, { w, d, h, color }) {
    const m = mat(color, .6), t = .025;
    box(g, t, h, d, -w / 2 + t / 2, 0, 0, m);
    box(g, t, h, d, w / 2 - t / 2, 0, 0, m);
    box(g, w, t, d, 0, h - t, 0, m);
    box(g, w, .002, d, 0, 0, -d / 2 + .001, m);
    box(g, w - t * 2, h, .01, 0, 0, -d / 2 + .005, mat(darker(color, .1), .7));
    const shelves = Math.max(2, Math.round(h / .38));
    const colors = ['#8b3a3a', '#2f4f6f', '#c9a35a', '#3f6b4b', '#ddd6c6', '#6b4a7a', '#333'];
    let seed = 7;
    const rnd = () => ((seed = (seed * 9301 + 49297) % 233280) / 233280);
    for (let i = 0; i < shelves; i++) {
      const y = i * (h - t) / shelves;
      box(g, w - t * 2, t, d, 0, y, 0, m);
      let x = -w / 2 + t + .02;
      while (x < w / 2 - .12 && rnd() < .93) {
        const bw = .02 + rnd() * .035, bh = Math.min(.32, (h / shelves) - .06) * (.7 + rnd() * .3);
        box(g, bw, bh, d * .8, x + bw / 2, y + t, 0, mat(colors[(rnd() * colors.length) | 0], .8));
        x += bw + .003;
        if (rnd() < .08) x += .12;
      }
    }
  },
  bed(g, { w, d, h, color }) {
    const frame = mat(color, .6);
    box(g, w, .3, d, 0, .05, 0, frame);
    legs(g, w, d, .05, .05, .025, mat(WOOD_LEG));
    box(g, w - .04, .22, d - .1, 0, .35, .03, mat('#f5f3ee', .95));
    box(g, w, Math.max(h, .9), .08, 0, 0, -d / 2 + .04, frame);
    box(g, w - .02, .05, d * .62, 0, .56, d * .17, mat('#d9dfe6', .95));
    const pw = w > 1.3 ? (w - .2) / 2 : w - .2;
    const np = w > 1.3 ? 2 : 1;
    for (let i = 0; i < np; i++) box(g, pw - .05, .12, .4, np === 1 ? 0 : (i ? 1 : -1) * (pw / 2 + .02), .57, -d / 2 + .32, mat('#ffffff', .95));
  },
  nightstand(g, { w, d, h, color }) {
    const m = mat(color, .55);
    box(g, w, h - .06, d, 0, .06, 0, m);
    legs(g, w, d, .06, .04, .012, mat(WOOD_LEG));
    box(g, w - .04, .004, .002, 0, h * .55, d / 2 + .001, mat(darker(color, .35)));
    box(g, .08, .015, .02, 0, h * .7, d / 2 + .01, mat(METAL, .3, .8));
  },
  wardrobe(g, { w, d, h, color }) {
    const m = mat(color, .6);
    box(g, w, h - .05, d, 0, .05, 0, m);
    box(g, w - .02, .05, d - .04, 0, 0, -.02, mat(darker(color, .4)));
    const n = Math.max(2, Math.round(w / .5));
    for (let i = 1; i < n; i++) box(g, .004, h - .1, .002, -w / 2 + w * i / n, .07, d / 2 + .001, mat(darker(color, .3)));
    for (let i = 0; i < n; i++) {
      const x = -w / 2 + w * (i + .5) / n + (i % 2 ? -1 : 1) * (w / n / 2 - .05);
      box(g, .015, .25, .02, x, h * .45, d / 2 + .01, mat(METAL, .3, .8));
    }
  },
  dresser(g, { w, d, h, color }) {
    const m = mat(color, .55);
    box(g, w, h - .08, d, 0, .08, 0, m);
    legs(g, w, d, .08, .05, .015, mat(WOOD_LEG));
    const rows = Math.max(2, Math.round(h / .25));
    for (let i = 1; i < rows; i++) box(g, w - .02, .004, .002, 0, .08 + (h - .08) * i / rows, d / 2 + .001, mat(darker(color, .3)));
    for (let i = 0; i < rows; i++) box(g, .12, .015, .02, 0, .08 + (h - .08) * (i + .5) / rows, d / 2 + .01, mat(METAL, .3, .8));
  },
  desk(g, { w, d, h, color }) {
    box(g, w, .03, d, 0, h - .03, 0, mat(color, .5));
    for (const s of [-1, 1]) box(g, .04, h - .03, d - .1, s * (w / 2 - .05), 0, 0, mat(BLACK, .4, .5));
    box(g, w - .1, .15, .015, 0, h - .2, -d / 2 + .1, mat(BLACK, .4, .5));
  },
  officeChair(g, { w, h, color }) {
    const m = mat(color, .8), k = mat(BLACK, .5, .4);
    for (let i = 0; i < 5; i++) {
      const a = i / 5 * Math.PI * 2;
      const leg = box(g, .03, .03, w / 2, Math.sin(a) * w / 4, .03, Math.cos(a) * w / 4, k);
      leg.rotation.y = a;
    }
    cyl(g, .025, .025, .38, 0, .05, 0, k, 10);
    box(g, w * .85, .08, w * .85, 0, .43, 0, m);
    box(g, w * .8, h - .55, .06, 0, .55, -w * .4, m);
  },
  diningTable(g, { w, d, h, color }) {
    box(g, w, .04, d, 0, h - .04, 0, mat(color, .45));
    legs(g, w, d, h - .04, .07, .03, mat(darker(color, .25), .5));
  },
  roundTable(g, { w, h, color }) {
    cyl(g, w / 2, w / 2, .04, 0, h - .04, 0, mat(color, .45), 40);
    cyl(g, .04, .05, h - .04, 0, 0, 0, mat(darker(color, .3)));
    cyl(g, w * .25, w * .25, .03, 0, 0, 0, mat(darker(color, .3)));
  },
  chair(g, { w, d, h, color }) {
    const m = mat(color, .6);
    legs(g, w, d, .45, .03, .015, mat(darker(color, .2)));
    box(g, w, .04, d, 0, .45, 0, m);
    for (const s of [-1, 1]) box(g, .03, h - .45, .03, s * (w / 2 - .03), .45, -d / 2 + .03, m);
    box(g, w, .14, .025, 0, h - .16, -d / 2 + .03, m);
  },
  armchair(g, o) { B.sofa(g, o); },
  kitchenBase(g, { w, d, h, color }) {
    box(g, w, .1, d - .05, 0, 0, -.025, mat(BLACK, .6));
    box(g, w, h - .14, d - .02, 0, .1, -.01, mat(color, .5));
    box(g, w + .01, .04, d + .02, 0, h - .04, 0, mat('#e7e4de', .25));
    const n = Math.max(1, Math.round(w / .6));
    for (let i = 1; i < n; i++) box(g, .004, h - .2, .002, -w / 2 + w * i / n, .12, d / 2, mat(darker(color, .25)));
    for (let i = 0; i < n; i++) box(g, w / n * .5, .015, .02, -w / 2 + w * (i + .5) / n, h - .12, d / 2 + .01, mat(METAL, .3, .8));
  },
  kitchenSink(g, o) {
    B.kitchenBase(g, o);
    const { w, d, h } = o;
    box(g, Math.min(.8, w * .6), .005, d * .55, 0, h, 0, mat('#9aa0a6', .2, .9));
    const f = cyl(g, .015, .015, .3, 0, h, -d * .35, mat(METAL, .2, .9), 10);
    f.castShadow = true;
    box(g, .03, .03, .2, 0, h + .27, -d * .27, mat(METAL, .2, .9));
  },
  cooktop(g, o) {
    B.kitchenBase(g, o);
    const { w, d, h } = o;
    box(g, Math.min(.6, w * .8), .006, d * .7, 0, h, 0, mat('#111', .15, .2));
    for (const [x, z] of [[-.14, -.12], [.14, -.12], [-.14, .14], [.14, .14]])
      cyl(g, .08, .08, .002, x, h + .006, z, mat('#333', .4), 24);
  },
  upperCabinet(g, { w, d, h, color }) {
    box(g, w, h, d, 0, 0, 0, mat(color, .5));
    const n = Math.max(1, Math.round(w / .6));
    for (let i = 1; i < n; i++) box(g, .004, h - .02, .002, -w / 2 + w * i / n, .01, d / 2 + .001, mat(darker(color, .25)));
  },
  island(g, o) { B.kitchenBase(g, o); },
  fridge(g, { w, d, h, color }) {
    const m = mat(color, .25, .4);
    box(g, w, h, d, 0, 0, 0, m);
    box(g, .004, h - .05, .002, 0, .02, d / 2 + .001, mat(darker(color, .4)));
    for (const s of [-1, 1]) box(g, .02, h * .35, .03, s * .03, h * .45, d / 2 + .015, mat(METAL, .2, .9));
  },
  washer(g, { w, d, h, color }) {
    box(g, w, h, d, 0, 0, 0, mat(color, .35, .1));
    const door = cyl(g, w * .32, w * .32, .03, 0, 0, 0, mat('#3a4048', .1, .5), 32);
    door.rotation.x = Math.PI / 2;
    door.position.set(0, h * .45, d / 2 + .01);
    box(g, w - .04, .1, .005, 0, h - .13, d / 2 + .002, mat('#cfd3d8', .4));
  },
  aircon(g, { w, d, h, color }) {
    box(g, w, h, d, 0, 0, 0, mat(color, .35));
    box(g, w * .8, h * .35, .005, 0, h * .55, d / 2 + .002, mat('#dfe3e7', .5));
    box(g, w * .4, .05, .005, 0, h * .82, d / 2 + .002, mat('#222', .3, 0, { emissive: '#113' }));
  },
  wallAircon(g, { w, d, h, color }) {
    box(g, w, h, d, 0, 0, 0, mat(color, .35));
    box(g, w - .04, .03, .005, 0, .03, d / 2 + .002, mat('#999', .5));
  },
  microwave(g, { w, d, h, color }) {
    box(g, w, h, d, 0, 0, 0, mat(color, .3, .3));
    box(g, w * .65, h * .7, .004, -w * .12, h * .15, d / 2 + .002, mat('#111', .1, .3));
  },
  bathtub(g, { w, d, h }) {
    const m = mat('#f6f6f4', .15);
    box(g, w, h, d, 0, 0, 0, m);
    box(g, w - .12, .02, d - .12, 0, h - .015, 0, mat('#cfe3ec', .05, 0, { transparent: true, opacity: .85 }));
  },
  toilet(g, { w, d, h }) {
    const m = mat('#fbfbf9', .15);
    cyl(g, w * .32, w * .26, .4, 0, 0, d * .05, m);
    const bowl = cyl(g, w * .45, w * .38, .08, 0, .36, d * .08, m, 30);
    bowl.scale.z = 1.3;
    box(g, w, h - .4, d * .28, 0, .4, -d / 2 + d * .14, m);
  },
  washbasin(g, { w, d, h, color }) {
    box(g, w, h - .2, d, 0, .2, 0, mat(color, .5));
    box(g, w, .06, d, 0, h - .06, 0, mat('#fbfbf9', .15));
    box(g, w * .6, .005, d * .55, 0, h, .03, mat('#d6dde2', .1));
    cyl(g, .015, .015, .2, 0, h, -d / 2 + .06, mat(METAL, .2, .9), 10);
  },
  shower(g, { w, d, h }) {
    box(g, w, .05, d, 0, 0, 0, mat('#f2f2f0', .2));
    const glass = mat('#cfe6f0', .05, 0, { transparent: true, opacity: .25 });
    box(g, w, h - .05, .01, 0, .05, d / 2, glass);
    box(g, .01, h - .05, d, w / 2, .05, 0, glass);
    cyl(g, .1, .1, .02, -w / 3, h - .2, -d / 3, mat(METAL, .2, .9));
  },
  rug(g, { w, d, color }) {
    box(g, w, .012, d, 0, 0, 0, mat(color, 1));
    box(g, w - .2, .013, d - .2, 0, 0, 0, mat(lighter(color, .25), 1));
  },
  roundRug(g, { w, color }) {
    cyl(g, w / 2, w / 2, .012, 0, 0, 0, mat(color, 1), 48);
  },
  plant(g, { w, h, color }) {
    cyl(g, w * .35, w * .28, h * .3, 0, 0, 0, mat(color, .6));
    const leaf = mat('#4c7a43', .8);
    sphere(g, w * .45, 0, h * .55, 0, leaf);
    sphere(g, w * .35, w * .15, h * .78, .05, mat('#5b8a4f', .8));
    sphere(g, w * .3, -w * .15, h * .7, -.05, leaf);
  },
  mirror(g, { w, h }) {
    box(g, w, h, .03, 0, 0, 0, mat('#c9a35a', .3, .7));
    box(g, w - .06, h - .06, .002, 0, .03, .016, mat('#dfe8ee', .02, 1));
  },
  piano(g, { w, d, h, color }) {
    box(g, w, h, d * .55, 0, 0, -d * .22, mat(color, .15));
    box(g, w, .08, d, 0, .7, 0, mat(color, .15));
    box(g, w - .1, .02, d * .35, 0, .78, d * .25, mat('#f8f8f6', .3));
  },
  // 계단: 앞(+z)에서 뒤(-z)로 오른다. h = 오르는 전체 높이
  stairs(g, { w, d, h, color, rail = 'right' }) {
    const n = Math.max(3, Math.round(h / .19));
    const rise = h / n, run = d / n;
    const m = mat(color, .6), side = mat(darker(color, .18), .7);
    for (let i = 0; i < n; i++) {
      const z = d / 2 - run * (i + .5);
      box(g, w, rise * (i + 1) - .03, run, 0, 0, z, side);                 // 계단 몸체
      box(g, w + .01, .03, run + .02, 0, rise * (i + 1) - .03, z + .01, m); // 디딤판
    }
    if (rail !== 'none') {
      const x = (rail === 'left' ? -1 : 1) * (w / 2 - .03);
      const metal = mat('#2b2d30', .4, .6);
      const posts = Math.max(2, Math.round(d / .9));
      for (let i = 0; i <= posts; i++) {
        const z = Math.max(-d / 2 + run / 2, Math.min(d / 2 - run / 2, d / 2 - d * i / posts));
        const step = Math.min(n, Math.floor((d / 2 - z) / run) + 1);
        cyl(g, .015, .015, .9, x, step * rise, z, metal, 8);
      }
      const len = Math.hypot(d - run, h - rise);
      const railMesh = box(g, .05, .04, len, x, 0, 0, mat('#8a6a4a', .5));
      railMesh.position.set(x, (h + rise) / 2 + .9, 0);
      railMesh.rotation.x = Math.atan2(h - rise, d - run);
    }
  },
  // 90° 꺾임 계단
  stairsTurn(g, it) {
    const G = turnStairGeom(it);
    const m = mat(it.color, .6), side = mat(darker(it.color, .18), .7);
    for (const st of G.steps) for (const poly of st.polys) {
      const shape = new THREE.Shape(poly.map(([x, z]) => new THREE.Vector2(x, -z)));
      const geo = new THREE.ExtrudeGeometry(shape, { depth: st.top, bevelEnabled: false });
      const mesh = new THREE.Mesh(geo, [m, side]);
      mesh.rotation.x = -Math.PI / 2;
      mesh.castShadow = mesh.receiveShadow = true;
      g.add(mesh);
    }
    if (it.rail === 'none') return;
    // 바깥쪽 손잡이: 경로를 따라 짧은 막대를 이어 붙임
    const metal = mat('#2b2d30', .4, .6), wood = mat('#8a6a4a', .5);
    const N = 28, pts = [];
    for (let i = 0; i <= N; i++) {
      const s = G.Lt * i / N, [x, z] = G.pointAt(s, G.sw / 2 - .05);
      pts.push(new THREE.Vector3(x, Math.min(it.h, s / G.Lt * it.h + G.rise * .5) + .9, z));
      if (i % 4 === 0) cyl(g, .015, .015, .9, x, pts[i].y - .9, z, metal, 8);
    }
    for (let i = 0; i < N; i++) {
      const a = pts[i], b = pts[i + 1];
      const mid = a.clone().add(b).multiplyScalar(.5);
      const len = a.distanceTo(b) + .02;
      const bar = new THREE.Mesh(new THREE.BoxGeometry(.05, .04, len), wood);
      bar.position.copy(mid);
      bar.lookAt(b); // 계단 경사를 따라 기울어진 손잡이
      bar.castShadow = true;
      g.add(bar);
    }
  },
  railing(g, { w, h, color }) {
    const metal = mat(color || '#2b2d30', .4, .6);
    const n = Math.max(2, Math.round(w / .12));
    for (let i = 0; i <= n; i++) cyl(g, .008, .008, h - .04, -w / 2 + w * i / n, 0, 0, metal, 6);
    box(g, w + .04, .04, .05, 0, h - .04, 0, mat('#8a6a4a', .5));
  },
  cubeShelf(g, { w, d, h, color }) {
    const m = mat(color, .55), t = .035;
    const cols = Math.max(1, Math.round(w / .37)), rows = Math.max(1, Math.round(h / .37));
    for (let i = 0; i <= cols; i++) box(g, t, h, d, -w / 2 + t / 2 + (w - t) * i / cols, 0, 0, m);
    for (let j = 0; j <= rows; j++) box(g, w, t, d, 0, (h - t) * j / rows, 0, m);
  },
  plainBox(g, { w, d, h, color }) {
    box(g, w, h, d, 0, 0, 0, mat(color || '#cccccc', .6));
  },
  // 불러온 3D 모델 (GLB/GLTF): 가로·깊이·높이 상자에 맞춰 늘이거나 줄인다
  model(g, it) {
    const tpl = getModelSync(it.model);
    if (!tpl) {
      const ph = box(g, it.w, it.h, it.d, 0, 0, 0, mat('#9fb4c8', .6, 0, { transparent: true, opacity: .45 }));
      ph.castShadow = false;
      loadModel(it.model).then(ok => { if (ok) window.dispatchEvent(new Event('model-loaded')); });
      return;
    }
    const obj = tpl.clone(true);
    const bb = new THREE.Box3().setFromObject(obj), size = bb.getSize(new THREE.Vector3()), c = bb.getCenter(new THREE.Vector3());
    const holder = new THREE.Group();
    obj.position.set(-c.x, -bb.min.y, -c.z);
    holder.add(obj);
    holder.scale.set(it.w / (size.x || 1), it.h / (size.y || 1), it.d / (size.z || 1));
    holder.traverse(o => { if (o.isMesh) { o.castShadow = o.receiveShadow = true; } });
    g.add(holder);
  },
  // 조명
  ceilingLight(g, { w }) {
    cyl(g, w / 2, w / 2 * .9, .06, 0, 0, 0, mat('#ffffff', .3, 0, { emissive: '#fff4dd', emissiveIntensity: .9 }), 32);
  },
  pendant(g, { w, h, color }) {
    cyl(g, .004, .004, h, 0, 0, 0, mat(BLACK), 6);
    const shade = cyl(g, w * .12, w / 2, w * .5, 0, -w * .5 + .02, 0, mat(color, .5, .3, { side: THREE.DoubleSide }), 28);
    shade.castShadow = false;
    sphere(g, .04, 0, -w * .45, 0, mat('#fff', .2, 0, { emissive: '#fff1cc', emissiveIntensity: 1.2 }));
  },
  floorLamp(g, { w, h, color }) {
    cyl(g, w * .4, w * .4, .03, 0, 0, 0, mat(BLACK, .4, .5));
    cyl(g, .012, .012, h - .3, 0, .03, 0, mat(BLACK, .4, .5), 8);
    const sh = cyl(g, w * .35, w * .5, .3, 0, h - .32, 0, mat(color, .9, 0, { emissive: color, emissiveIntensity: .35, side: THREE.DoubleSide }), 28);
    sh.castShadow = false;
  },
  tableLamp(g, { w, h, color }) {
    cyl(g, w * .25, w * .3, h * .5, 0, 0, 0, mat('#d8d2c6', .4));
    const sh = cyl(g, w * .35, w * .5, h * .45, 0, h * .55, 0, mat(color, .9, 0, { emissive: color, emissiveIntensity: .35, side: THREE.DoubleSide }), 24);
    sh.castShadow = false;
  },
  wallLight(g, { w, h }) {
    box(g, w, h, .08, 0, 0, 0, mat('#f3efe6', .5, 0, { emissive: '#fff1cc', emissiveIntensity: .6 }));
  },
};


// ---- 90° 꺾임 계단(부채꼴 디딤판) 모양 계산 ----
// 가구 기준 좌표(가로 x, 깊이 z, 정면 +z)에서: 앞(+z)으로 들어와 한쪽 기둥을 따라 -z 로 오르다가
// 모서리에서 부채꼴 디딤판으로 90° 돌아 반대쪽(x 방향)으로 계속 오른다.
// turn: 'right'(오른쪽으로 꺾임, 첫 구간이 왼쪽) | 'left'
export function turnStairGeom(it) {
  const W = it.w, D = it.d, H = it.h;
  const sw = Math.max(.5, Math.min(it.sw || .9, W * .95, D * .95));
  const m = it.turn === 'left' ? -1 : 1;
  const L1 = Math.max(0, D - sw), Lc = Math.PI / 4 * sw, L2 = Math.max(0, W - sw), Lt = L1 + Lc + L2;
  const n = Math.max(4, Math.round(H / .19)), rise = H / n;
  const Px = -W / 2 + sw, Pz = -D / 2 + sw; // 안쪽 모서리 (돌아가는 중심)
  const hit = f => f <= Math.PI / 4 ? [Px - sw, Pz - sw * Math.tan(f)] : [Px - sw / Math.tan(f), Pz - sw];
  const wedge = (fa, fb) => {
    const pts = [[Px, Pz], hit(fa)];
    if (fa < Math.PI / 4 && fb > Math.PI / 4) pts.push([-W / 2, -D / 2]);
    pts.push(hit(fb));
    return pts;
  };
  // 경로 거리 a~b 구간이 차지하는 바닥 다각형들
  const piece = (a, b) => {
    const out = [];
    const s1a = Math.max(a, 0), s1b = Math.min(b, L1);
    if (s1b > s1a + 1e-6) out.push([[-W / 2, D / 2 - s1a], [Px, D / 2 - s1a], [Px, D / 2 - s1b], [-W / 2, D / 2 - s1b]]);
    const ca = Math.max(a, L1), cb = Math.min(b, L1 + Lc);
    if (cb > ca + 1e-6) out.push(wedge((ca - L1) / Lc * Math.PI / 2, (cb - L1) / Lc * Math.PI / 2));
    const sa = Math.max(a, L1 + Lc) - L1 - Lc, sb = Math.min(b, Lt) - L1 - Lc;
    if (sb > sa + 1e-6) out.push([[Px + sa, Pz], [Px + sb, Pz], [Px + sb, -D / 2], [Px + sa, -D / 2]]);
    return out;
  };
  const mir = poly => poly.map(([x, z]) => [x * m, z]);
  const steps = [];
  for (let i = 0; i < n; i++) steps.push({ top: (i + 1) * rise, polys: piece(i * Lt / n, (i + 1) * Lt / n).map(mir) });
  // 경로 위의 한 점 (가운데선에서 off 만큼 바깥쪽)
  const pointAt = (s, off = 0) => {
    if (s <= L1) return [(-W / 2 + sw / 2 - off) * m, D / 2 - s];
    if (s <= L1 + Lc) {
      const f = (s - L1) / Lc * Math.PI / 2, r = sw / 2 + off;
      return [(Px - Math.cos(f) * r) * m, Pz - Math.sin(f) * r];
    }
    return [(Px + s - L1 - Lc) * m, -D / 2 + sw / 2 - off];
  };
  // 가구 좌표의 점 → 경로 거리 (계단 밖이면 null)
  const pathAt = (lx, lz) => {
    const x = lx * m;
    if (x < -W / 2 - .01 || x > W / 2 + .01 || lz < -D / 2 - .01 || lz > D / 2 + .01) return null;
    // 비어 있는 모서리 칸(꺾인 바깥) 가장자리에서는 가까운 계단 쪽으로 붙인다
    if (x > Px && lz > Pz) {
      if (x - Px < .18) return Math.min(L1, D / 2 - lz);
      if (lz - Pz < .18) return L1 + Lc + Math.min(L2, x - Px);
      return null;
    }
    if (x <= Px && lz > Pz) return Math.min(L1, D / 2 - lz);
    if (x <= Px && lz <= Pz) return L1 + Math.atan2(Pz - lz, Px - x) / (Math.PI / 2) * Lc;
    if (x > Px && lz <= Pz) return L1 + Lc + Math.min(L2, x - Px);
    return null;
  };
  const rects = [
    { x0: Math.min(-W / 2 * m, Px * m), x1: Math.max(-W / 2 * m, Px * m), z0: -D / 2, z1: D / 2 },
    { x0: Math.min(Px * m, W / 2 * m), x1: Math.max(Px * m, W / 2 * m), z0: -D / 2, z1: Pz },
  ];
  return { steps, rise, n, Lt, sw, pointAt, pathAt, rects };
}

// 카탈로그 정의 (elev: 바닥에서 띄운 높이, ceiling: 천장 기준 배치, light: 조명 세기)
export const CATALOG = [
  { cat: '거실', kind: 'sofa3', name: '3인 소파', b: 'sofa', w: 2.1, d: .92, h: .82, color: '#8c8f94' },
  { cat: '거실', kind: 'sofa2', name: '2인 소파', b: 'sofa', w: 1.6, d: .9, h: .82, color: '#b9a58a' },
  { cat: '거실', kind: 'sofaL', name: 'L자 소파', b: 'sofaL', w: 2.7, d: 1.7, h: .82, color: '#7b8087' },
  { cat: '거실', kind: 'armchair', name: '1인 암체어', b: 'armchair', w: .85, d: .85, h: .8, color: '#c27a4e' },
  { cat: '거실', kind: 'coffeeTable', name: '거실 테이블', b: 'coffeeTable', w: 1.2, d: .6, h: .4, color: '#c9a77c' },
  { cat: '거실', kind: 'sideTable', name: '사이드 테이블', b: 'sideTable', w: .45, d: .45, h: .55, color: '#e8e2d6' },
  { cat: '거실', kind: 'tvStand', name: 'TV 거실장', b: 'tvStand', w: 1.8, d: .42, h: .45, color: '#ece8e0' },
  { cat: '거실', kind: 'bookshelf', name: '책장', b: 'bookshelf', w: 1.0, d: .32, h: 1.9, color: '#d6b88e' },
  { cat: '거실', kind: 'rug', name: '러그(사각)', b: 'rug', w: 2.0, d: 1.4, h: .01, color: '#a99b86' },
  { cat: '거실', kind: 'roundRug', name: '러그(원형)', b: 'roundRug', w: 1.6, d: 1.6, h: .01, color: '#9aa8a0' },
  { cat: '거실', kind: 'piano', name: '업라이트 피아노', b: 'piano', w: 1.5, d: .6, h: 1.25, color: '#15161a' },

  { cat: '침실', kind: 'bedQ', name: '퀸 침대', b: 'bed', w: 1.6, d: 2.1, h: 1.0, color: '#b89270' },
  { cat: '침실', kind: 'bedS', name: '싱글 침대', b: 'bed', w: 1.0, d: 2.05, h: .9, color: '#e0d6c6' },
  { cat: '침실', kind: 'bedK', name: '킹 침대', b: 'bed', w: 1.85, d: 2.15, h: 1.05, color: '#6e5442' },
  { cat: '침실', kind: 'nightstand', name: '협탁', b: 'nightstand', w: .45, d: .4, h: .5, color: '#d1b38c' },
  { cat: '침실', kind: 'wardrobe', name: '붙박이장/옷장', b: 'wardrobe', w: 2.0, d: .6, h: 2.3, color: '#efebe4' },
  { cat: '침실', kind: 'dresser', name: '서랍장', b: 'dresser', w: 1.0, d: .45, h: .9, color: '#d1b38c' },
  { cat: '침실', kind: 'desk', name: '책상', b: 'desk', w: 1.4, d: .7, h: .74, color: '#e9e3d8' },
  { cat: '침실', kind: 'officeChair', name: '사무용 의자', b: 'officeChair', w: .62, d: .62, h: 1.1, color: '#3b3f46' },
  { cat: '침실', kind: 'mirror', name: '전신 거울', b: 'mirror', w: .5, d: .04, h: 1.6, color: '#c9a35a', elev: .1 },

  { cat: '주방', kind: 'kitchenBase', name: '하부장', b: 'kitchenBase', w: 1.8, d: .6, h: .86, color: '#f2f0ec' },
  { cat: '주방', kind: 'kitchenSink', name: '싱크대', b: 'kitchenSink', w: 1.2, d: .6, h: .86, color: '#f2f0ec' },
  { cat: '주방', kind: 'cooktop', name: '쿡탑(인덕션)', b: 'cooktop', w: .9, d: .6, h: .86, color: '#f2f0ec' },
  { cat: '주방', kind: 'upperCabinet', name: '상부장', b: 'upperCabinet', w: 1.8, d: .35, h: .7, color: '#f2f0ec', elev: 1.5 },
  { cat: '주방', kind: 'island', name: '아일랜드 식탁', b: 'island', w: 1.8, d: .9, h: .9, color: '#5c6b73' },
  { cat: '주방', kind: 'diningTable', name: '식탁(4인)', b: 'diningTable', w: 1.4, d: .8, h: .74, color: '#b8875a' },
  { cat: '주방', kind: 'diningTable6', name: '식탁(6인)', b: 'diningTable', w: 1.8, d: .9, h: .74, color: '#7a5a40' },
  { cat: '주방', kind: 'roundTable', name: '원형 식탁', b: 'roundTable', w: 1.0, d: 1.0, h: .74, color: '#efe9df' },
  { cat: '주방', kind: 'chair', name: '식탁 의자', b: 'chair', w: .45, d: .5, h: .85, color: '#a5774f' },

  { cat: '욕실', kind: 'bathtub', name: '욕조', b: 'bathtub', w: 1.6, d: .75, h: .55, color: '#ffffff' },
  { cat: '욕실', kind: 'shower', name: '샤워부스', b: 'shower', w: .9, d: .9, h: 2.0, color: '#ffffff' },
  { cat: '욕실', kind: 'toilet', name: '양변기', b: 'toilet', w: .4, d: .7, h: .78, color: '#ffffff' },
  { cat: '욕실', kind: 'washbasin', name: '세면대', b: 'washbasin', w: .8, d: .48, h: .85, color: '#d7cfc4' },

  { cat: '가전', kind: 'fridge', name: '양문형 냉장고', b: 'fridge', w: .91, d: .92, h: 1.79, color: '#c7cbd0' },
  { cat: '가전', kind: 'kimchi', name: '김치냉장고', b: 'fridge', w: .7, d: .75, h: 1.4, color: '#e9e4dc' },
  { cat: '가전', kind: 'washer', name: '세탁기', b: 'washer', w: .69, d: .76, h: .99, color: '#eef0f2' },
  { cat: '가전', kind: 'dryer', name: '건조기', b: 'washer', w: .69, d: .76, h: .99, color: '#4a4f57' },
  { cat: '가전', kind: 'tv65', name: 'TV 65인치', b: 'tv', w: 1.45, d: .25, h: .85, color: '#111', elev: .45 },
  { cat: '가전', kind: 'tv55', name: 'TV 55인치', b: 'tv', w: 1.23, d: .25, h: .72, color: '#111', elev: .45 },
  { cat: '가전', kind: 'aircon', name: '스탠드 에어컨', b: 'aircon', w: .38, d: .3, h: 1.85, color: '#f5f5f5' },
  { cat: '가전', kind: 'wallAircon', name: '벽걸이 에어컨', b: 'wallAircon', w: .9, d: .22, h: .3, color: '#f5f5f5', elev: 2.0 },
  { cat: '가전', kind: 'microwave', name: '전자레인지', b: 'microwave', w: .48, d: .36, h: .28, color: '#2a2d31', elev: .86 },

  { cat: '조명', kind: 'ceilingLight', name: '천장등(LED)', b: 'ceilingLight', w: .55, d: .55, h: .06, color: '#ffffff', ceiling: true, light: { intensity: 1, color: '#fff6e8', range: 9, y: -0.12 } },
  { cat: '조명', kind: 'downlight', name: '매입 다운라이트', b: 'ceilingLight', w: .12, d: .12, h: .02, color: '#ffffff', ceiling: true, light: { intensity: .45, color: '#ffe9c7', range: 5, y: -0.08 } },
  { cat: '조명', kind: 'pendant', name: '펜던트 조명', b: 'pendant', w: .4, d: .4, h: .7, color: '#2b2d30', ceiling: true, light: { intensity: .6, color: '#ffdca8', range: 6, y: -0.18 } },
  { cat: '조명', kind: 'floorLamp', name: '플로어 스탠드', b: 'floorLamp', w: .4, d: .4, h: 1.6, color: '#efe6d4', light: { intensity: .45, color: '#ffd9a0', range: 5, y: 1.4 } },
  { cat: '조명', kind: 'tableLamp', name: '테이블 스탠드', b: 'tableLamp', w: .3, d: .3, h: .45, color: '#efe6d4', elev: .5, light: { intensity: .3, color: '#ffd9a0', range: 3.5, y: .35 } },
  { cat: '조명', kind: 'wallLight', name: '벽등', b: 'wallLight', w: .25, d: .08, h: .15, color: '#ffffff', elev: 1.8, light: { intensity: .3, color: '#ffe0b0', range: 3.5, y: .07 } },

  { cat: '장식', kind: 'plant', name: '대형 화분', b: 'plant', w: .5, d: .5, h: 1.3, color: '#d8cfc0' },
  { cat: '장식', kind: 'plantS', name: '소형 화분', b: 'plant', w: .3, d: .3, h: .6, color: '#b5643f' },

  // 계단: h 는 놓을 때 위층 바닥 높이에 맞춰 자동으로 정해진다
  { cat: '계단', kind: 'stairs', name: '직선 계단', b: 'stairs', w: .9, d: 3.4, h: 2.6, color: '#c9a77c', stairs: true },
  { cat: '계단', kind: 'stairsNarrow', name: '다락 계단(좁고 가파름)', b: 'stairs', w: .7, d: 2.2, h: 2.6, color: '#d6b88e', stairs: true },
  { cat: '계단', kind: 'stairsWide', name: '넓은 계단', b: 'stairs', w: 1.2, d: 3.8, h: 2.6, color: '#e2ddd4', stairs: true },
  { cat: '계단', kind: 'stairsTurnR', name: '90° 꺾임 계단(오른쪽)', b: 'stairsTurn', w: 2.1, d: 2.9, h: 2.6, sw: .9, turn: 'right', color: '#c9a77c', stairs: true, turn90: true },
  { cat: '계단', kind: 'stairsTurnL', name: '90° 꺾임 계단(왼쪽)', b: 'stairsTurn', w: 2.1, d: 2.9, h: 2.6, sw: .9, turn: 'left', color: '#c9a77c', stairs: true, turn90: true },
  { cat: '계단', kind: 'railing', name: '난간', b: 'railing', w: 1.2, d: .05, h: .95, color: '#2b2d30' },

  // 이케아 인기 제품의 대략적인 치수로 만든 단순 모델 (구매 전 공식 사이트에서 치수 확인)
  { cat: '이케아', kind: 'ikea-billy80', name: 'BILLY 책장 80', b: 'bookshelf', w: .8, d: .28, h: 2.02, color: '#f3f1ec', ikea: 'billy' },
  { cat: '이케아', kind: 'ikea-billy40', name: 'BILLY 책장 40', b: 'bookshelf', w: .4, d: .28, h: 2.02, color: '#f3f1ec', ikea: 'billy' },
  { cat: '이케아', kind: 'ikea-kallax24', name: 'KALLAX 선반 2x4', b: 'cubeShelf', w: .77, d: .39, h: 1.47, color: '#f3f1ec', ikea: 'kallax' },
  { cat: '이케아', kind: 'ikea-kallax44', name: 'KALLAX 선반 4x4', b: 'cubeShelf', w: 1.47, d: .39, h: 1.47, color: '#f3f1ec', ikea: 'kallax' },
  { cat: '이케아', kind: 'ikea-malm6', name: 'MALM 6칸 서랍장', b: 'dresser', w: 1.6, d: .48, h: .78, color: '#f3f1ec', ikea: 'malm' },
  { cat: '이케아', kind: 'ikea-malm3', name: 'MALM 3칸 서랍장', b: 'dresser', w: .8, d: .48, h: .78, color: '#f3f1ec', ikea: 'malm' },
  { cat: '이케아', kind: 'ikea-malmbed', name: 'MALM 침대 퀸', b: 'bed', w: 1.77, d: 2.09, h: 1.0, color: '#f3f1ec', ikea: 'malm' },
  { cat: '이케아', kind: 'ikea-hemnesbed', name: 'HEMNES 침대 퀸', b: 'bed', w: 1.74, d: 2.11, h: 1.12, color: '#e9e4da', ikea: 'hemnes' },
  { cat: '이케아', kind: 'ikea-hemnesnight', name: 'HEMNES 협탁', b: 'nightstand', w: .46, d: .35, h: .7, color: '#e9e4da', ikea: 'hemnes' },
  { cat: '이케아', kind: 'ikea-pax100', name: 'PAX 옷장 100', b: 'wardrobe', w: 1.0, d: .58, h: 2.36, color: '#f3f1ec', ikea: 'pax' },
  { cat: '이케아', kind: 'ikea-pax150', name: 'PAX 옷장 150', b: 'wardrobe', w: 1.5, d: .58, h: 2.36, color: '#f3f1ec', ikea: 'pax' },
  { cat: '이케아', kind: 'ikea-klippan', name: 'KLIPPAN 2인 소파', b: 'sofa', w: 1.8, d: .88, h: .66, color: '#5d6168', ikea: 'klippan' },
  { cat: '이케아', kind: 'ikea-ektorp3', name: 'EKTORP 3인 소파', b: 'sofa', w: 2.18, d: .88, h: .88, color: '#d9d4c8', ikea: 'ektorp' },
  { cat: '이케아', kind: 'ikea-friheten', name: 'FRIHETEN 코너 소파베드', b: 'sofaL', w: 2.3, d: 1.51, h: .66, color: '#4b4f56', ikea: 'friheten' },
  { cat: '이케아', kind: 'ikea-poang', name: 'POÄNG 암체어', b: 'armchair', w: .68, d: .82, h: 1.0, color: '#c9b28f', ikea: 'poang' },
  { cat: '이케아', kind: 'ikea-lack118', name: 'LACK 커피 테이블', b: 'coffeeTable', w: 1.18, d: .78, h: .45, color: '#1f1f1f', ikea: 'lack' },
  { cat: '이케아', kind: 'ikea-lack55', name: 'LACK 사이드 테이블', b: 'coffeeTable', w: .55, d: .55, h: .45, color: '#f3f1ec', ikea: 'lack' },
  { cat: '이케아', kind: 'ikea-besta', name: 'BESTÅ TV 장', b: 'tvStand', w: 1.8, d: .42, h: .38, color: '#f3f1ec', ikea: 'besta' },
  { cat: '이케아', kind: 'ikea-micke', name: 'MICKE 책상', b: 'desk', w: 1.05, d: .5, h: .75, color: '#f3f1ec', ikea: 'micke' },
  { cat: '이케아', kind: 'ikea-alex', name: 'ALEX 책상', b: 'desk', w: 1.32, d: .58, h: .76, color: '#f3f1ec', ikea: 'alex' },
  { cat: '이케아', kind: 'ikea-markus', name: 'MARKUS 사무용 의자', b: 'officeChair', w: .62, d: .6, h: 1.29, color: '#2b2d30', ikea: 'markus' },
  { cat: '이케아', kind: 'ikea-ekedalen', name: 'EKEDALEN 식탁', b: 'diningTable', w: 1.2, d: .8, h: .75, color: '#5a3d28', ikea: 'ekedalen' },
  { cat: '이케아', kind: 'ikea-ingolf', name: 'INGOLF 의자', b: 'chair', w: .43, d: .52, h: .91, color: '#f3f1ec', ikea: 'ingolf' },
  { cat: '이케아', kind: 'ikea-hektar', name: 'HEKTAR 플로어 스탠드', b: 'floorLamp', w: .4, d: .4, h: 1.81, color: '#3a3c40', ikea: 'hektar', light: { intensity: .45, color: '#ffd9a0', range: 5, y: 1.6 } },
];

// 도형 종류 선택지 (링크·치수로 직접 만드는 가구용)
export const SHAPES = [
  ['plainBox', '상자(기본)'], ['bookshelf', '책장'], ['cubeShelf', '칸 선반'], ['dresser', '서랍장'], ['wardrobe', '옷장'],
  ['sofa', '소파'], ['sofaL', 'L자 소파'], ['bed', '침대'], ['desk', '책상'], ['diningTable', '식탁'], ['coffeeTable', '테이블'],
  ['chair', '의자'], ['officeChair', '사무용 의자'], ['tvStand', 'TV장'], ['nightstand', '협탁'], ['kitchenBase', '주방 하부장'],
];

export const CATEGORIES = [...new Set(CATALOG.map(c => c.cat))];
export const catalogEntry = kind => CATALOG.find(c => c.kind === kind);

// 가구의 정의: 카탈로그 항목, 또는 직접 만든 가구(이름·도형을 가구 자체에 저장)
export function itemDef(it) {
  return catalogEntry(it.kind) || { name: it.name || '가구', b: it.model ? 'model' : (it.b || 'plainBox'), custom: true };
}
export const itemName = it => it.name || itemDef(it).name;

// item → THREE.Group (발 아래가 y=0, elev 만큼 띄움은 호출하는 쪽에서 처리)
export function buildItem(item) {
  const def = itemDef(item);
  const g = new THREE.Group();
  (B[def.b] || B.plainBox)(g, item);
  return g;
}

// 카탈로그 미리보기 아이콘(오프스크린 렌더링)
let thumbRenderer = null, thumbScene, thumbCam;
const thumbCache = new Map();
export function catalogThumb(def) {
  if (thumbCache.has(def.kind)) return thumbCache.get(def.kind);
  if (!thumbRenderer) {
    thumbRenderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
    thumbRenderer.setSize(96, 96);
    thumbRenderer.outputColorSpace = THREE.SRGBColorSpace;
    thumbScene = new THREE.Scene();
    thumbScene.add(new THREE.HemisphereLight('#ffffff', '#8a8580', 2.2));
    const dl = new THREE.DirectionalLight('#ffffff', 1.6);
    dl.position.set(2, 4, 3);
    thumbScene.add(dl);
    thumbCam = new THREE.PerspectiveCamera(30, 1, .01, 50);
  }
  const g = buildItem({ ...def, h: def.stairs ? 1.4 : def.h });
  thumbScene.add(g);
  const bb = new THREE.Box3().setFromObject(g);
  const c = bb.getCenter(new THREE.Vector3());
  const r = bb.getSize(new THREE.Vector3()).length() / 2 || .5;
  const dir = new THREE.Vector3(1, .8, 1.4).normalize();
  thumbCam.position.copy(c).addScaledVector(dir, r / Math.sin(THREE.MathUtils.degToRad(15)) * 1.05);
  thumbCam.lookAt(c);
  thumbRenderer.render(thumbScene, thumbCam);
  const url = thumbRenderer.domElement.toDataURL();
  thumbScene.remove(g);
  thumbCache.set(def.kind, url);
  return url;
}
