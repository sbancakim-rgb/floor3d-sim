// 3D 공간: 층별 벽·바닥·천장·지붕·문·창 생성, 가구 배치, 둘러보기/1인칭 걷기(계단 오르내리기)
import * as THREE from '../vendor/three.module.js';
import { store, wallLength, allLevels } from './state.js';
import { material, filmMaterial, findMaterial } from './materials.js';
import { buildItem, catalogEntry, itemDef, mat, turnStairGeom } from './catalog.js';
import { detectRooms } from './rooms.js';
import { Environment } from './env3d.js';
import { magnetSnap } from './snap.js';
import { EffectComposer, RenderPass, GTAOPass, UnrealBloomPass, OutputPass, RoomEnvironment } from '../vendor/post.js';

const EYE = 1.6;
const PLAYER_R = .22;
const STEP_UP = .45;   // 걸어서 올라설 수 있는 높이
const SLAB = .2;       // 위층 바닥 두께

// 사각형 목록에서 구멍(축 정렬 사각형)을 뺀다
function subtractRects(rects, holes) {
  let out = rects;
  for (const h of holes) {
    const next = [];
    for (const r of out) {
      if (h.x0 >= r.x1 || h.x1 <= r.x0 || h.y0 >= r.y1 || h.y1 <= r.y0) { next.push(r); continue; }
      if (h.y0 > r.y0) next.push({ x0: r.x0, x1: r.x1, y0: r.y0, y1: h.y0 });
      if (h.y1 < r.y1) next.push({ x0: r.x0, x1: r.x1, y0: h.y1, y1: r.y1 });
      const y0 = Math.max(r.y0, h.y0), y1 = Math.min(r.y1, h.y1);
      if (h.x0 > r.x0) next.push({ x0: r.x0, x1: h.x0, y0, y1 });
      if (h.x1 < r.x1) next.push({ x0: h.x1, x1: r.x1, y0, y1 });
    }
    out = next;
  }
  return out;
}
const inRects = (rects, x, y) => rects.some(r => x >= r.x0 && x <= r.x1 && y >= r.y0 && y <= r.y1);

// 가구가 바닥에서 차지하는 축 정렬 사각형
function itemAABB(it, pad = 0) {
  const c = Math.abs(Math.cos(it.rot)), s = Math.abs(Math.sin(it.rot));
  const hx = (it.w * c + it.d * s) / 2 + pad, hy = (it.w * s + it.d * c) / 2 + pad;
  return { x0: it.x - hx, x1: it.x + hx, y0: it.y - hy, y1: it.y + hy };
}

// 계단 위 한 점의 높이(계단 바닥 기준). 계단 밖이면 null
export function stairHeightAt(it, x, y) {
  const c = Math.cos(it.rot), s = Math.sin(it.rot);
  const dx = x - it.x, dy = y - it.y;
  let lx = dx * c + dy * s, lz = -dx * s + dy * c;
  // 가장자리에서 발이 살짝 벗어나도 떨어지지 않게 여유를 둔다
  const PAD = .18;
  if (Math.abs(lx) > it.w / 2 + PAD || Math.abs(lz) > it.d / 2 + PAD) return null;
  lx = Math.max(-it.w / 2, Math.min(it.w / 2, lx));
  lz = Math.max(-it.d / 2, Math.min(it.d / 2, lz));
  if (catalogEntry(it.kind)?.turn90) {
    const G = turnStairGeom({ ...catalogEntry(it.kind), ...it });
    const s = G.pathAt(lx, lz);
    return s === null ? null : Math.min(1, s / G.Lt) * it.h;
  }
  const t = Math.min(1, Math.max(0, (it.d / 2 - lz) / it.d)); // 앞(+z)에서 뒤(-z)로 오른다
  return t * it.h;
}

// 계단이 위층 바닥에 뚫는 구멍 (꺾임 계단은 두 사각형)
function stairHoles(it) {
  const def = catalogEntry(it.kind);
  if (!def?.turn90) return [itemAABB(it, .03)];
  const G = turnStairGeom({ ...def, ...it });
  const c = Math.cos(it.rot), s = Math.sin(it.rot);
  return G.rects.map(r => {
    const pts = [[r.x0, r.z0], [r.x1, r.z0], [r.x1, r.z1], [r.x0, r.z1]].map(([x, z]) => [it.x + x * c - z * s, it.y + x * s + z * c]);
    const xs = pts.map(q => q[0]), ys = pts.map(q => q[1]);
    return { x0: Math.min(...xs) - .03, x1: Math.max(...xs) + .03, y0: Math.min(...ys) - .03, y1: Math.max(...ys) + .03 };
  });
}

// 층의 지붕 모양: 경사 방향, 처마 높이, 높이 함수 height(x, y)
export function roofShape(L) {
  const r = L.level.roof || {};
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const w of L.walls) for (const q of [w.a, w.b]) {
    const h = w.thickness / 2;
    minX = Math.min(minX, q.x - h); minY = Math.min(minY, q.y - h); maxX = Math.max(maxX, q.x + h); maxY = Math.max(maxY, q.y + h);
  }
  const pitch = THREE.MathUtils.degToRad(Math.min(60, Math.max(5, r.pitch ?? 35)));
  const alongX = (r.axis || 'x') === 'x'; // 용마루(또는 처마선)가 x 방향 → 경사는 y 방향
  const minC = alongX ? minY : minX, maxC = alongX ? maxY : maxX;
  const half = (maxC - minC) / 2, tan = Math.tan(pitch);
  const eave = L.height, type = r.type === 'shed' ? 'shed' : 'gable', low = r.low || 'min';
  const height = (x, y) => {
    const c = alongX ? y : x;
    if (type === 'gable') return eave + Math.max(0, half - Math.abs(c - (minC + maxC) / 2)) * tan;
    return eave + Math.max(0, low === 'min' ? c - minC : maxC - c) * tan;
  };
  return {
    type, low, pitch, ov: r.overhang ?? .3, eave, alongX, half, minC, maxC,
    cxm: (minX + maxX) / 2, cym: (minY + maxY) / 2,
    len: (alongX ? maxX - minX : maxY - minY) + (r.overhang ?? .3) * 2,
    ridge: type === 'gable' ? eave + half * tan : eave + half * 2 * tan,
    height,
  };
}

export class Scene3D {
  constructor(container, { getRooms, onPick, onDoor, onBuilding, labelLayer, joystick }) {
    this.container = container;
    this.getRooms = getRooms;
    this.onPick = onPick;
    this.onDoor = onDoor;
    this.onBuilding = onBuilding;
    this.labelLayer = labelLayer;
    this.active = false;
    this.mode = 'orbit';
    this.cutaway = false;
    this.night = false;
    this.lightsOn = true;
    this.showLabels = true;
    this.showRoof = false;

    const r = this.renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: false });
    r.setPixelRatio(Math.min(2, window.devicePixelRatio));
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFShadowMap;
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.toneMappingExposure = 1.0;
    r.outputColorSpace = THREE.SRGBColorSpace;
    container.appendChild(r.domElement);
    r.domElement.style.touchAction = 'none';

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(50, 1, .05, 6000);

    this.hemi = new THREE.HemisphereLight('#ffffff', '#b9b2a6', 1.6);
    this.scene.add(this.hemi);
    this.sun = new THREE.DirectionalLight('#fff3e0', 2.2);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    this.sun.shadow.bias = -.0004;
    this.sun.shadow.normalBias = .02;
    this.scene.add(this.sun, this.sun.target);

    this.env = new Environment(this.scene, this.renderer);

    // 리얼 화질: 반사용 환경광 + 후처리(구석 그늘·빛 번짐)
    this.mobile = /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent) || (matchMedia('(pointer: coarse)').matches && !matchMedia('(any-pointer: fine)').matches);
    this.real = localStorage.getItem('floorsim.real') !== '0';
    const pm = new THREE.PMREMGenerator(r);
    this.roomEnv = pm.fromScene(new RoomEnvironment(), .04).texture;
    pm.dispose();
    this._initComposer();
    if (!this.mobile) this.sun.shadow.mapSize.set(4096, 4096);
    this.sun.shadow.radius = 3; // 그림자 가장자리를 부드럽게

    this.structure = new THREE.Group();
    this.ceilings = new THREE.Group();
    this.roofs = new THREE.Group();
    this.items = new THREE.Group();
    this.scene.add(this.structure, this.ceilings, this.roofs, this.items);

    this.helper = null;
    this.levelColliders = new Map();
    this.levelsInfo = [];
    this.doors = new Map();
    this.activeElev = 0;
    this.bounds = { minX: 0, minY: 0, maxX: 10, maxY: 8 };

    this.orbit = { target: new THREE.Vector3(5, 0, 4), radius: 16, theta: .6, phi: .9 };
    this.walk = { x: 5, z: 4, y: 0, yaw: 0, pitch: 0, keys: new Set(), joy: { x: 0, y: 0 } };

    this._bind(joystick);
    this._applyEnvironment();
    new ResizeObserver(() => this.resize()).observe(container);
    this.resize();
    let last = performance.now();
    const loop = () => {
      requestAnimationFrame(loop);
      const now = performance.now();
      const dt = Math.min(.05, (now - last) / 1000);
      last = now;
      if (!this.active) return;
      this._update(dt);
      this._render();
      this._labels();
    };
    loop();
  }

  resize() {
    const w = this.container.clientWidth, h = this.container.clientHeight;
    if (!w || !h) return;
    this.renderer.setSize(w, h);
    this.composer.setPixelRatio(this.renderer.getPixelRatio());
    this.composer.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  setActive(a) {
    this.active = a;
    if (a) this.resize();
    this.labelLayer.style.display = a ? '' : 'none';
  }

  // ---------------- 생성 ----------------
  rebuild() {
    const p = store.project;
    const levels = allLevels(p);
    this._dispose(this.structure);
    this._dispose(this.ceilings);
    this._dispose(this.roofs);
    this.doors.clear();
    this.levelColliders.clear();
    this.levelsInfo = [];

    const act = levels.find(l => l.active) || levels[0];
    this.activeElev = act.elevation;
    this.activeLevelId = act.level.id;

    // 범위 (모든 층)
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const L of levels) for (const w of L.walls) for (const q of [w.a, w.b]) {
      minX = Math.min(minX, q.x); minY = Math.min(minY, q.y); maxX = Math.max(maxX, q.x); maxY = Math.max(maxY, q.y);
    }
    if (!isFinite(minX)) { minX = 0; minY = 0; maxX = 10; maxY = 8; }
    this.bounds = { minX, minY, maxX, maxY };
    const cx = (minX + maxX) / 2, cz = (minY + maxY) / 2, span = Math.max(maxX - minX, maxY - minY, 4);
    const topY = Math.max(...levels.map(L => L.elevation + L.height));
    const sc = this.sun.shadow.camera;
    sc.left = sc.bottom = -span * .9; sc.right = sc.top = span * .9; sc.near = .5; sc.far = span * 5 + topY * 2;
    sc.updateProjectionMatrix();
    this.sun.position.set(cx + span * .6, span * 1.4 + topY, cz + span * .9);
    this.sun.target.position.set(cx, this.activeElev, cz);
    this.env.update({ bounds: this.bounds, env: p.env, topY });

    // 계단 구멍: 계단 꼭대기가 닿는 위층 바닥과 그 계단이 있는 층의 천장을 뚫는다
    const floorHoles = new Map(), ceilHoles = new Map();
    for (const L of levels) for (const it of L.items) {
      if (!catalogEntry(it.kind)?.stairs) continue;
      const top = L.elevation + (it.elev || 0) + it.h;
      for (const U of levels) {
        if (U.elevation <= L.elevation + .5 || Math.abs(U.elevation - top) > .4) continue;
        for (const r of stairHoles(it)) {
          (floorHoles.get(U.level.id) || floorHoles.set(U.level.id, []).get(U.level.id)).push(r);
          (ceilHoles.get(L.level.id) || ceilHoles.set(L.level.id, []).get(L.level.id)).push(r);
        }
      }
    }

    for (const L of levels) {
      const info = L.active ? this.getRooms() : detectRooms({ walls: L.walls, roomStyles: L.roomStyles });
      const holes = floorHoles.get(L.level.id) || [];
      this.levelsInfo.push({ L, info, holes });
      const colliders = [];
      this.levelColliders.set(L.level.id, colliders);
      const visible = this.mode === 'walk' || L.elevation <= this.activeElev + .01;
      const grp = new THREE.Group();
      grp.position.y = L.elevation;
      grp.visible = visible;
      const pick = L.active;

      for (const room of info.rooms) {
        const floorId = this.realHome ? this._realFloor(room) : (room.style.floor || p.defaultFloor);
        const rects = subtractRects(room.rects, holes);
        const fm = new THREE.Mesh(this._rectsGeometry(rects, .002, true), material('floor', floorId));
        fm.receiveShadow = true;
        fm.userData = { type: pick ? 'room' : 'static', id: room.index };
        grp.add(fm);
        if (L.elevation > .05) {
          // 위층 바닥판 아랫면
          const under = new THREE.Mesh(this._rectsGeometry(rects, -SLAB, false), mat('#f2f1ed', .95));
          under.userData = { type: 'static' };
          grp.add(under);
        }
        if (!L.level.roof) {
          // 천장은 벽 속까지 조금 넓혀 벽과 천장 사이 틈을 막는다
          const grown = room.rects.map(q => ({ x0: q.x0 - .06, x1: q.x1 + .06, y0: q.y0 - .06, y1: q.y1 + .06 }));
          const cm = new THREE.Mesh(this._rectsGeometry(subtractRects(grown, ceilHoles.get(L.level.id) || []), L.height - .002, false), this.realHome ? this._realCeil() : mat('#f7f6f2', .95));
          cm.userData = { type: pick ? 'room' : 'static', id: room.index };
          cm.position.y = L.elevation;
          cm.visible = visible;
          this.ceilings.add(cm);
        }
      }

      const showH = L.active ? this._wallShowHeight() : null;
      const ctx = { walls: L.walls, openings: L.openings, H: L.height, colliders, pick, levelId: L.level.id };
      this._realInfo = info;
      for (const w of L.walls) this._buildWall(w, showH, ctx, grp);
      const roof = L.level.roof;
      if (roof && roof.type !== 'none' && L.walls.length) {
        const rf = roofShape(L);
        this._buildRoof(L, rf);
        // 벽 윗부분을 경사 천장 밑면까지 채운다 (벽 낮추기 중에는 생략)
        if (!showH) for (const w of L.walls) this._wallToRoof(w, rf, grp);
      }
      this.structure.add(grp);
    }
    this._applyMode();
    this.highlight();
  }

  _wallShowHeight() {
    return this.cutaway && this.mode === 'orbit' ? 1.05 : null;
  }

  _rectsGeometry(rects, y, up) {
    const pos = [], nor = [], uv = [], idx = [];
    for (const r of rects) {
      const i = pos.length / 3;
      pos.push(r.x0, y, r.y0, r.x1, y, r.y0, r.x1, y, r.y1, r.x0, y, r.y1);
      const ny = up ? 1 : -1;
      for (let k = 0; k < 4; k++) nor.push(0, ny, 0);
      uv.push(r.x0, -r.y0, r.x1, -r.y0, r.x1, -r.y1, r.x0, -r.y1);
      if (up) idx.push(i, i + 2, i + 1, i, i + 3, i + 2);
      else idx.push(i, i + 1, i + 2, i, i + 2, i + 3);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    return g;
  }

  // 벽 끝이 다른 벽에 닿아 있으면 두께 절반만큼 늘려 모서리 틈을 메운다
  _extension(w, end, walls) {
    const q = w[end];
    for (const o of walls) {
      if (o === w) continue;
      const dx = o.b.x - o.a.x, dy = o.b.y - o.a.y, L2 = dx * dx + dy * dy || 1;
      let t = ((q.x - o.a.x) * dx + (q.y - o.a.y) * dy) / L2;
      t = Math.max(0, Math.min(1, t));
      const d = Math.hypot(o.a.x + dx * t - q.x, o.a.y + dy * t - q.y);
      if (d < .02) return o.thickness / 2;
    }
    return 0;
  }

  _buildWall(w, showH, ctx, parent) {
    const L = wallLength(w);
    if (L < .01) return;
    const H = w.height || ctx.H;
    const Hs = showH ? Math.min(showH, H) : H;
    const ang = Math.atan2(w.b.y - w.a.y, w.b.x - w.a.x);
    const grp = new THREE.Group();
    grp.position.set((w.a.x + w.b.x) / 2, 0, (w.a.y + w.b.y) / 2);
    grp.rotation.y = -ang;
    const type = ctx.pick ? 'wall' : 'static';
    grp.userData = { type, id: w.id };

    const mats = this._wallMaterials(w);
    const ea = this._extension(w, 'a', ctx.walls), eb = this._extension(w, 'b', ctx.walls);
    const ops = ctx.openings.filter(o => o.wallId === w.id)
      .map(o => ({ o, s0: o.t * L - o.width / 2, s1: o.t * L + o.width / 2 }))
      .sort((x, y) => x.s0 - y.s0);

    const piece = (s0, s1, y0, y1) => {
      if (s1 - s0 < .005 || y1 - y0 < .005) return;
      const len = s1 - s0, hh = y1 - y0;
      const geo = new THREE.BoxGeometry(len, hh, w.thickness);
      const pos = geo.attributes.position, nor = geo.attributes.normal, uv = geo.attributes.uv;
      const mid = (s0 + s1) / 2;
      for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i) + mid, y = pos.getY(i) + y0 + hh / 2, z = pos.getZ(i);
        const nz = nor.getZ(i), nx = nor.getX(i);
        if (Math.abs(nz) > .5) uv.setXY(i, nz > 0 ? x : -x, y);
        else if (Math.abs(nx) > .5) uv.setXY(i, z, y);
        else uv.setXY(i, x, z);
      }
      const m = new THREE.Mesh(geo, mats);
      m.position.set(mid - L / 2, y0 + hh / 2, 0);
      m.castShadow = m.receiveShadow = true;
      m.userData = { type, id: w.id };
      grp.add(m);
    };

    // 충돌용 구간: 문 자리는 비우고, 문은 따로 (닫혀 있을 때만 막힘)
    const dirx = (w.b.x - w.a.x) / L, diry = (w.b.y - w.a.y) / L;
    const at = s => ({ x: w.a.x + dirx * s, y: w.a.y + diry * s });
    let cs = -ea;
    for (const { o, s0, s1 } of ops) {
      if (o.type === 'door') {
        if (s0 > cs) ctx.colliders.push({ a: at(cs), b: at(s0), r: w.thickness / 2 });
        ctx.colliders.push({ a: at(s0), b: at(s1), r: w.thickness / 2, door: o.id });
        cs = s1;
      }
    }
    if (L + eb > cs) ctx.colliders.push({ a: at(cs), b: at(L + eb), r: w.thickness / 2 });

    let s = -ea;
    for (const { o, s0, s1 } of ops) {
      piece(s, s0, 0, Hs);
      const top = Math.min(H, o.sill + o.height);
      piece(s0, s1, 0, Math.min(Hs, o.sill));
      if (top < Hs) piece(s0, s1, top, Hs);
      this._openingMesh(grp, w, o, s0, s1, L, Hs, ctx);
      s = Math.max(s, s1);
    }
    piece(s, L + eb, 0, Hs);
    parent.add(grp);
  }

  _wallMaterials(w) {
    const p = store.project;
    const cap = mat('#e9e7e2', .9);
    const top = mat('#6d6f74', .8);
    if (this.realHome) return [cap, cap, top, cap, material('wall', this._realWall(w, 'p')), material('wall', this._realWall(w, 'n'))];
    return [cap, cap, top, cap,
      material('wall', w.mat?.p || p.defaultWall),
      material('wall', w.mat?.n || p.defaultWall)];
  }

  // ---------- REAL 탭: 실제 집 사진에서 뽑은 마감재로 바꿔 보여주기 (프로젝트 데이터는 그대로) ----------
  setRealHome(on) {
    if (this.realHome === on) return;
    this.realHome = on;
    if (this.active) { this.rebuild(); this.rebuildItems(); }
  }
  // 옮길 수 있는 가구인가 (붙박이장·주방·계단·욕실·냉장고는 집에 딸린 것으로 본다)
  static isLoose(def, it) {
    if (def.stairs || ['계단', '욕실', '조명'].includes(def.cat)) return false;
    if (/^(kitchen|island|fridge|wardrobe|sink|range|hood|oven)/i.test(it.kind)) return false;
    return true;
  }
  // 실제 천장은 매입등·창빛으로 환하다: 아래에서 오는 빛이 약한 걸 살짝 스스로 밝혀 보정
  _realCeil() {
    if (!this._ceilM) this._ceilM = new THREE.MeshStandardMaterial({ color: '#f6f5f1', roughness: .95, emissive: '#f6f5f1', emissiveIntensity: .32 });
    return this._ceilM;
  }
  setHideLoose(on) { this.hideLoose = on; if (this.active) this.rebuildItems(); }
  _realFloor(room) {
    const own = room.style.floor || store.project.defaultFloor;
    // 욕실·현관처럼 타일을 골라 둔 곳은 그대로 두고 나머지는 실제 마루
    if (findMaterial('floor', own).group === '타일·석재') return own;
    return 'real-floor';
  }
  _realWall(w, side) {
    const info = this._realInfo;
    const L = Math.hypot(w.b.x - w.a.x, w.b.y - w.a.y) || 1;
    const s = side === 'p' ? 1 : -1, d = w.thickness / 2 + .2;
    const x = (w.a.x + w.b.x) / 2 - (w.b.y - w.a.y) / L * d * s, y = (w.a.y + w.b.y) / 2 + (w.b.x - w.a.x) / L * d * s;
    const room = info?.roomByLabel?.(info.labelAt(x, y));
    if (room) {
      const own = room.style.wall || w.mat?.[side];
      if (own && findMaterial('wall', own).group === '타일·석재') return own;
      if (room.area < 4 && own) return own; // 욕실·드레스룸 등 작은 공간은 원래 마감 유지
      // 거실·주방(가장 큰 공간)과 안방은 그레이지, 나머지 방은 화이트 벽지
      const rank = info.rooms.indexOf(room);
      if (rank === 0 || (rank === 1 && room.area > 15)) return 'real-wall-living';
    }
    return 'real-wall-room';
  }

  // 문짝 회전값 (열린 각도 A, 0이면 닫힘)
  static doorRot(side, dirSign, deg) {
    const A = THREE.MathUtils.degToRad(deg);
    return Math.atan2(-side * Math.sin(A), dirSign * Math.cos(A));
  }

  _openingMesh(grp, w, o, s0, s1, L, Hs, ctx) {
    const t = w.thickness;
    // 문틀·창틀·문짝은 인테리어 필름(o.frame, o.color) 또는 색상값
    const frameM = this.realHome ? filmMaterial(o.type === 'door' ? 'f-realdoor' : 'f-realframe', '#4b3a2f', .5)
      : filmMaterial(o.frame, o.type === 'door' ? '#efe9df' : '#f4f4f2', .5);
    const add = (geo, m, x, y, z) => {
      const mesh = new THREE.Mesh(geo, m);
      mesh.position.set(x - L / 2, y, z);
      mesh.castShadow = mesh.receiveShadow = true;
      grp.add(mesh);
      return mesh;
    };
    const top = o.sill + o.height;
    if (top > Hs + .001 && o.sill >= Hs) return; // 잘린 높이 위의 창은 생략
    const visTop = Math.min(top, Hs);
    const fw = .04;
    // 문틀/창틀
    add(new THREE.BoxGeometry(fw, visTop - o.sill, t + .02), frameM, s0 + fw / 2, o.sill + (visTop - o.sill) / 2, 0);
    add(new THREE.BoxGeometry(fw, visTop - o.sill, t + .02), frameM, s1 - fw / 2, o.sill + (visTop - o.sill) / 2, 0);
    if (top <= Hs) add(new THREE.BoxGeometry(s1 - s0, fw, t + .02), frameM, (s0 + s1) / 2, top - fw / 2, 0);

    if (o.type === 'window') {
      add(new THREE.BoxGeometry(s1 - s0 + .06, .03, t + .08), mat('#f1efea', .4), (s0 + s1) / 2, o.sill, 0);
      const gh = visTop - o.sill - fw;
      if (gh > .02) {
        const glass = new THREE.Mesh(new THREE.BoxGeometry(s1 - s0 - fw * 2, gh, .012),
          new THREE.MeshPhysicalMaterial({ color: '#dfeef5', roughness: .05, metalness: 0, transparent: true, opacity: .12 }));
        glass.position.set((s0 + s1) / 2 - L / 2, o.sill + gh / 2 + .01, 0);
        glass.userData.glass = true;
        grp.add(glass);
        if (s1 - s0 > 1) add(new THREE.BoxGeometry(fw, gh, .05), frameM, (s0 + s1) / 2, o.sill + gh / 2, 0);
      }
    } else {
      // 문짝 (경첩 축으로 회전, 열린 각도는 o.open, 0이면 닫힘)
      const side = o.flip ? -1 : 1;
      const hingeAtB = o.hinge === 'b';
      const sh = hingeAtB ? s1 - fw : s0 + fw;
      const dirSign = hingeAtB ? -1 : 1;
      const deg = o.open ?? 80;
      const leafW = s1 - s0 - fw * 2;
      const leafH = Math.min(o.height - .02, Hs - .01);
      const hinge = new THREE.Group();
      // 닫히면 벽 두께 가운데에, 열리면 벽면 쪽 경첩에 오도록
      hinge.position.set(sh - L / 2, 0, side * (t / 2 - .02));
      hinge.rotation.y = Scene3D.doorRot(side, dirSign, deg);
      hinge.userData = { type: ctx.pick ? 'door' : 'static', id: o.id };
      const leaf = new THREE.Mesh(new THREE.BoxGeometry(leafW, leafH, .04), filmMaterial(this.realHome ? 'f-realdoor' : o.color, '#d8c3a5', .55));
      leaf.position.set(leafW / 2, leafH / 2 + .005, side * -.02);
      leaf.castShadow = true;
      hinge.add(leaf);
      for (const zz of [.04, -.04]) {
        const knob = new THREE.Mesh(new THREE.SphereGeometry(.03, 12, 8), mat('#b8bcc2', .3, .8));
        knob.position.set(leafW - .08, 1.0, zz + side * -.02);
        hinge.add(knob);
      }
      grp.add(hinge);
      this.doors.set(o.id, { hinge, side, dirSign, cur: deg, target: deg });
    }
  }

  // 지붕: 박공(양쪽 경사) 또는 외쪽(한쪽 경사). rf = roofShape(L)
  _buildRoof(L, rf) {
    const r = L.level.roof;
    const { pitch, ov, eave, alongX, half, minC, maxC, cxm, cym, len } = rf;
    const th = .14;
    const roofM = mat(r.color || '#5d5550', .85), inner = this.realHome ? this._realCeil() : mat('#efe9df', .9), edge = mat('#4a4440', .8);
    const grp = new THREE.Group();
    grp.position.y = L.elevation;
    grp.userData = { type: 'static' };
    const tan = Math.tan(pitch), cos = Math.cos(pitch);
    // 판 하나: 수평 폭 run(처마 쪽 내밈 포함), 가운데 위치 c, 가운데 높이 y, 기울기 방향(+1: c가 커질수록 낮아짐)
    const slab = (run, c, y, lowerTowardPlus) => {
      const slope = run / cos;
      // 박스 면 순서: +x, -x, +y(지붕 겉), -y(안쪽 천장), +z, -z
      const geo = new THREE.BoxGeometry(alongX ? len : slope, th, alongX ? slope : len);
      const m = new THREE.Mesh(geo, [edge, edge, roofM, inner, edge, edge]);
      const yy = y + th / 2 / cos;
      if (alongX) { m.position.set(cxm, yy, c); m.rotation.x = (lowerTowardPlus ? 1 : -1) * pitch; }
      else { m.position.set(c, yy, cym); m.rotation.z = (lowerTowardPlus ? -1 : 1) * pitch; }
      m.castShadow = m.receiveShadow = true;
      grp.add(m);
    };
    const mid = (minC + maxC) / 2;
    if (rf.type === 'gable') {
      for (const sgn of [-1, 1]) {
        const run = half + ov;
        const c = mid + sgn * run / 2;
        slab(run, c, eave + (half - ov) * tan / 2, sgn > 0);
      }
    } else {
      // 외쪽: 낮은 쪽(low)에서 높은 쪽으로 한 장
      const run = half * 2 + ov * 2;
      const lowMin = rf.low !== 'max';
      slab(run, mid, eave + half * tan, !lowMin);
    }
    grp.visible = this.mode === 'walk' || (this.showRoof && L.elevation <= this.activeElev + .01);
    this.roofs.add(grp);
  }

  // 벽 꼭대기(벽 높이)와 경사 천장 사이를 같은 벽지로 채운 판
  _wallToRoof(w, rf, parent) {
    const L = wallLength(w);
    if (L < .05) return;
    const H = rf.eave;
    const ux = (w.b.x - w.a.x) / L, uy = (w.b.y - w.a.y) / L;
    const at = t => ({ x: w.a.x + ux * t, y: w.a.y + uy * t });
    // 지붕 높이가 꺾이는 곳(용마루)을 지나면 그 점도 넣는다
    const ts = [0, L];
    if (rf.type === 'gable') {
      const mid = (rf.minC + rf.maxC) / 2;
      const ca = rf.alongX ? w.a.y : w.a.x, cb = rf.alongX ? w.b.y : w.b.x;
      if ((ca - mid) * (cb - mid) < 0) ts.splice(1, 0, L * (mid - ca) / (cb - ca));
    }
    const pts = ts.map(t => ({ u: t - L / 2, h: rf.height(at(t).x, at(t).y) }));
    if (pts.every(q => q.h <= H + .01)) return;
    const shape = new THREE.Shape();
    shape.moveTo(-L / 2, H);
    shape.lineTo(L / 2, H);
    for (let i = pts.length - 1; i >= 0; i--) shape.lineTo(pts[i].u, Math.max(H, pts[i].h));
    shape.closePath();
    const geo = new THREE.ExtrudeGeometry(shape, { depth: w.thickness, bevelEnabled: false });
    geo.translate(0, 0, -w.thickness / 2);
    const mats = this._wallMaterials(w);
    const m = new THREE.Mesh(geo, [mats[4], mats[0]]);
    const grp = new THREE.Group();
    grp.position.set((w.a.x + w.b.x) / 2, 0, (w.a.y + w.b.y) / 2);
    grp.rotation.y = -Math.atan2(w.b.y - w.a.y, w.b.x - w.a.x);
    m.castShadow = m.receiveShadow = true;
    m.userData = { type: 'static' };
    grp.add(m);
    parent.add(grp);
  }

  rebuildItems() {
    this._dispose(this.items);
    const p = store.project;
    for (const L of allLevels(p)) {
      const visible = this.mode === 'walk' || L.elevation <= this.activeElev + .01;
      if (!visible) continue;
      for (const it of L.items) {
        const def = itemDef(it);
        if (this.realHome && this.hideLoose && Scene3D.isLoose(def, it)) continue;
        const wrap = new THREE.Group();
        const built = buildItem(it);
        // REAL 탭: 계단은 실제처럼 진한 원목색
        if (this.realHome && def.stairs) {
          this._stairM ||= new THREE.MeshStandardMaterial({ color: '#6e4126', roughness: .38 });
          built.traverse(o => { if (o.isMesh && !o.material.transparent) o.material = this._stairM; });
        }
        wrap.add(built);
        const ceilingY = L.height - it.h;
        const y = def?.ceiling ? (L.active && this._wallShowHeight() ? Math.min(ceilingY, 2.2) : ceilingY) : (it.elev || 0);
        wrap.position.set(it.x, L.elevation + y, it.y);
        wrap.rotation.y = -it.rot;
        wrap.userData = { type: L.active ? 'item' : 'static', id: it.id };
        if (def?.light && this.lightsOn) {
          const Lt = def.light;
          const pl = new THREE.PointLight(it.lightColor || Lt.color, (it.power ?? 1) * Lt.intensity * (this.night ? 9 : 5), Lt.range, 1.6);
          pl.position.set(0, (def.ceiling ? it.h : 0) + Lt.y, 0);
          wrap.add(pl);
        }
        this.items.add(wrap);
      }
    }
    this.highlight();
  }

  // 드래그 중에는 위치만 갱신
  updateItemTransform(id) {
    if (id === undefined) { for (const it of store.selectedItems()) this.updateItemTransform(it.id); return; }
    const it = store.item(id);
    const obj = this.items.children.find(o => o.userData.id === id && o.userData.type === 'item');
    if (!it || !obj) return;
    obj.position.x = it.x; obj.position.z = it.y;
    obj.rotation.y = -it.rot;
    this.highlight();
  }

  // 문 열고 닫기 (부드럽게 움직임)
  setDoorAngle(id, deg) {
    const d = this.doors.get(id);
    if (d) d.target = deg;
  }

  _dispose(group) {
    group.traverse(o => { if (o.geometry) o.geometry.dispose(); });
    group.clear();
  }

  highlight() {
    if (this.helper) { this.scene.remove(this.helper); this.helper.dispose?.(); this.helper = null; }
    for (const h of this.helpers || []) { this.scene.remove(h); h.dispose?.(); }
    this.helpers = [];
    const s = store.selection;
    if (s?.type === 'multi') {
      for (const id of s.ids) {
        const obj = this.items.children.find(o => o.userData.id === id && o.userData.type === 'item');
        if (!obj) continue;
        const h = new THREE.BoxHelper(obj, '#ff7a2e');
        this.helpers.push(h); this.scene.add(h);
      }
      return;
    }
    if (!s || (s.type !== 'item' && s.type !== 'wall')) return;
    let obj = null;
    if (s.type === 'item') obj = this.items.children.find(o => o.userData.id === s.id && o.userData.type === 'item');
    else this.structure.traverse(o => { if (!obj && o.userData.type === 'wall' && o.userData.id === s.id && o.isGroup) obj = o; });
    if (!obj) return;
    this.helper = new THREE.BoxHelper(obj, '#ff7a2e');
    this.scene.add(this.helper);
  }

  // ---------------- 환경 ----------------
  setNight(n) { this.night = n; this._applyEnvironment(); this.rebuildItems(); }
  setLights(on) { this.lightsOn = on; this.rebuildItems(); }
  setCutaway(c) { this.cutaway = c; this.rebuild(); this.rebuildItems(); }
  setShowRoof(on) { this.showRoof = on; this.rebuild(); }

  _applyEnvironment() {
    const real = this.real;
    if (this.night) {
      this.hemi.intensity = real ? .1 : .18;
      this.hemi.color.set('#8fa3c7');
      this.sun.intensity = .08;
      this.renderer.toneMappingExposure = real ? 1.05 : 1.15;
    } else {
      this.hemi.intensity = real ? .7 : 1.6;
      this.hemi.color.set('#ffffff');
      this.sun.intensity = real ? 3.2 : 2.2;
      this.renderer.toneMappingExposure = 1.0;
    }
    // 리얼: 색이 덜 바래는 톤 매핑 + 은은한 반사광
    this.renderer.toneMapping = real ? THREE.NeutralToneMapping : THREE.ACESFilmicToneMapping;
    this.scene.environment = real ? this.roomEnv : null;
    this.scene.environmentIntensity = this.night ? .05 : .32;
    // 리얼: 바닥에서 튀어 오른 빛이 천장을 밝히는 느낌
    this.hemi.groundColor.set(real && !this.night ? '#f2e9dc' : '#b9b2a6');
    if (this.bloom) { this.bloom.enabled = this.night; this.bloom.strength = .5; }
    this.env.setNight(this.night);
  }

  // ---------------- 리얼 화질 ----------------
  _initComposer() {
    const rt = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: this.mobile ? 0 : 4 });
    const c = this.composer = new EffectComposer(this.renderer, rt);
    c.addPass(new RenderPass(this.scene, this.camera));
    if (!this.mobile) {
      // 벽과 바닥이 만나는 구석, 가구 밑의 은은한 그늘
      this.ao = new GTAOPass(this.scene, this.camera, 1, 1);
      this.ao.updateGtaoMaterial({ radius: .25, distanceExponent: 2, thickness: .6, scale: 1, samples: 16, distanceFallOff: 1 });
      this.ao.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 8, rings: 2, samples: 16 });
      this.ao.blendIntensity = .85;
      c.addPass(this.ao);
    }
    this.bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), .5, .4, 1.2);
    c.addPass(this.bloom);
    c.addPass(new OutputPass());
  }

  setReal(on) {
    this.real = on;
    localStorage.setItem('floorsim.real', on ? '1' : '0');
    this._applyEnvironment();
  }

  _render() {
    if (this.real) this.composer.render();
    else this.renderer.render(this.scene, this.camera);
  }

  // ---------------- 고화질 사진: 화면보다 훨씬 크게 그린 뒤 줄여서 계단 현상 없이 매끈하게 ----------------
  hiResShot() {
    const r = this.renderer, gl = r.getContext();
    const w = this.container.clientWidth, h = this.container.clientHeight;
    const outW = Math.min(this.mobile ? 2400 : 3840, w * 2), k = outW / w, outH = Math.round(h * k);
    const maxPx = Math.min(gl.getParameter(gl.MAX_RENDERBUFFER_SIZE), gl.getParameter(gl.MAX_TEXTURE_SIZE), this.mobile ? 4096 : 8192);
    const big = Math.max(1, Math.min(k * (this.mobile ? 1.5 : 2), maxPx / Math.max(w, h)));
    const pr = r.getPixelRatio();
    const helpers = [this.helper, ...(this.helpers || [])].filter(Boolean);
    helpers.forEach(x => x.visible = false);
    if (this.ao) this.ao.updateGtaoMaterial({ samples: 32 });
    let url = null;
    try {
      r.setPixelRatio(big);
      r.setSize(w, h, false);
      this.composer.setPixelRatio(big);
      this.composer.setSize(w, h);
      this._update(0);
      if (this.real) this.composer.render(); else r.render(this.scene, this.camera);
      const c = document.createElement('canvas');
      c.width = outW; c.height = outH;
      const ctx = c.getContext('2d');
      ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
      const f = getComputedStyle(r.domElement).filter; // REAL 탭 색 보정도 사진에 함께
      if (f && f !== 'none') ctx.filter = f;
      ctx.drawImage(r.domElement, 0, 0, outW, outH);
      url = c.toDataURL('image/jpeg', .93);
    } finally {
      if (this.ao) this.ao.updateGtaoMaterial({ samples: 16 });
      helpers.forEach(x => x.visible = true);
      r.setPixelRatio(pr);
      this.resize();
    }
    return url;
  }

  setMode(m) {
    this.mode = m;
    if (m === 'walk') {
      const info = this.getRooms();
      const inside = info.labelAt?.(this.walk.x, this.walk.z) > 0 && Math.abs(this.walk.y - this.activeElev) < .5;
      if (!inside) {
        const big = info.rooms[0];
        if (big) { this.walk.x = big.center.x; this.walk.z = big.center.y; }
        else { this.walk.x = (this.bounds.minX + this.bounds.maxX) / 2; this.walk.z = (this.bounds.minY + this.bounds.maxY) / 2; }
      }
      this.walk.y = this.activeElev;
      this.camera.fov = 70;
    } else {
      this.camera.fov = 50;
    }
    this.camera.updateProjectionMatrix();
    this.rebuild();
    this.rebuildItems();
  }

  _applyMode() {
    this.ceilings.visible = this.mode === 'walk';
  }

  fitView(top = false) {
    const b = this.bounds;
    this.orbit.target.set((b.minX + b.maxX) / 2, this.activeElev, (b.minY + b.maxY) / 2);
    const span = Math.max(b.maxX - b.minX, b.maxY - b.minY, 4);
    this.orbit.radius = span * (top ? 1.45 : 1.55);
    this.orbit.phi = top ? .001 : .85;
    this.orbit.theta = top ? 0 : .5;
  }

  // ---------------- 입력 ----------------
  _bind(joystick) {
    const el = this.renderer.domElement;
    const ray = new THREE.Raycaster();
    const ndc = new THREE.Vector2();
    const floorPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    const pointers = new Map();
    let drag = null;

    const cast = (e) => {
      const r = el.getBoundingClientRect();
      ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
      ray.setFromCamera(ndc, this.camera);
      const objs = [this.items, this.structure];
      if (this.ceilings.visible) objs.push(this.ceilings);
      const hits = ray.intersectObjects(objs, true);
      for (const h of hits) {
        if (!h.object.visible || h.object.userData.glass) continue;
        let o = h.object;
        let hidden = false;
        while (o && !o.userData.type) { if (o.visible === false) hidden = true; o = o.parent; }
        if (hidden) continue;
        // 문짝은 벽 묶음 안에 있으므로 위로 올라가며 문을 먼저 찾는다
        let q = h.object, door = null;
        while (q) { if (q.userData.type === 'door') { door = q; break; } q = q.parent; }
        if (door) return { hit: h, data: door.userData, obj: door };
        if (o) return o.userData.type === 'static' ? null : { hit: h, data: o.userData, obj: o };
      }
      return null;
    };

    // 창밖 주변 건물(지도·도시 풍경) 클릭
    const pickBuilding = (e) => {
      const r = el.getBoundingClientRect();
      ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
      ray.setFromCamera(ndc, this.camera);
      const hit = ray.intersectObjects(this.env.surround.children, false).find(h => h.object.userData.bldg !== undefined);
      if (!hit) return null;
      return { index: hit.object.userData.bldg, point: hit.point.clone(), mesh: hit.object };
    };

    el.addEventListener('contextmenu', e => e.preventDefault());

    el.addEventListener('pointerdown', e => {
      el.setPointerCapture(e.pointerId);
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pointers.size === 2) {
        const [a, b] = [...pointers.values()];
        drag = { type: 'pinch', d0: Math.hypot(a.x - b.x, a.y - b.y), r0: this.orbit.radius, mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } };
        return;
      }
      const start = { x: e.clientX, y: e.clientY };
      const c = e.button === 0 ? cast(e) : null;
      floorPlane.constant = -this.activeElev;
      if (c?.data.type === 'item' && !store.item(c.data.id)?.locked) {
        const it = store.item(c.data.id);
        const pt = new THREE.Vector3();
        if (it && ray.ray.intersectPlane(floorPlane, pt)) {
          const sel = store.selection;
          const group = sel?.type === 'multi' && sel.ids.includes(it.id)
            ? store.selectedItems().filter(o => !o.locked).map(o => ({ it: o, x: o.x, y: o.y })) : null;
          drag = { type: 'item', it, off: { x: it.x - pt.x, y: it.y - pt.z }, start, moved: false, group, p0: { x: pt.x, y: pt.z }, rot0: it.rot };
          return;
        }
      }
      const panning = e.button === 2 || e.button === 1 || e.shiftKey;
      drag = { type: panning && this.mode === 'orbit' ? 'pan' : 'look', start, last: start, pick: c, moved: false };
    });

    el.addEventListener('pointermove', e => {
      if (pointers.has(e.pointerId)) pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (!drag) return;
      if (drag.type === 'pinch' && pointers.size >= 2) {
        const [a, b] = [...pointers.values()];
        const d = Math.hypot(a.x - b.x, a.y - b.y);
        if (this.mode === 'orbit') this.orbit.radius = Math.min(120, Math.max(1.5, drag.r0 * drag.d0 / d));
        else {
          const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
          this._walkStep(-(mid.y - drag.mid.y) * .01, 0);
          drag.mid = mid;
        }
        return;
      }
      const dx = e.clientX - drag.last?.x, dy = e.clientY - drag.last?.y;
      if (Math.hypot(e.clientX - drag.start.x, e.clientY - drag.start.y) > 4) drag.moved = true;
      if (drag.type === 'item') {
        if (!drag.moved) return;
        if (!drag.cp) { store.checkpoint(); drag.cp = true; }
        cast(e);
        const pt = new THREE.Vector3();
        if (!ray.ray.intersectPlane(floorPlane, pt)) return;
        if (drag.group) {
          let dx = pt.x - drag.p0.x, dy = pt.z - drag.p0.y;
          if (!e.shiftKey) { dx = Math.round(dx * 50) / 50; dy = Math.round(dy * 50) / 50; }
          for (const o of drag.group) { o.it.x = o.x + dx; o.it.y = o.y + dy; }
          store.emit('drag-item');
          return;
        }
        let x = pt.x + drag.off.x, y = pt.z + drag.off.y;
        if (!e.shiftKey) { x = Math.round(x * 50) / 50; y = Math.round(y * 50) / 50; }
        drag.it.x = x; drag.it.y = y;
        drag.it.rot = drag.rot0;
        if (!e.shiftKey) magnetSnap(drag.it, store.project.walls, store.project.items);
        store.emit('drag-item');
        return;
      }
      drag.last = { x: e.clientX, y: e.clientY };
      if (drag.type === 'pan') {
        const k = this.orbit.radius * .0016;
        const th = this.orbit.theta;
        const right = new THREE.Vector3(Math.cos(th), 0, -Math.sin(th));
        const fwd = new THREE.Vector3(-Math.sin(th), 0, -Math.cos(th));
        this.orbit.target.addScaledVector(right, -dx * k).addScaledVector(fwd, dy * k);
      } else if (this.mode === 'orbit') {
        this.orbit.theta -= dx * .006;
        this.orbit.phi = Math.min(1.5, Math.max(.001, this.orbit.phi - dy * .006));
      } else {
        this.walk.yaw -= dx * .004;
        this.walk.pitch = Math.min(1.3, Math.max(-1.3, this.walk.pitch - dy * .004));
      }
    });

    const up = e => {
      pointers.delete(e.pointerId);
      if (!drag) return;
      if (drag.type === 'pinch') { if (pointers.size < 2) drag = null; return; }
      const d = drag;
      drag = null;
      if (d.type === 'item') {
        if (d.cp) store.emit('items');
        else if (e.shiftKey || e.ctrlKey) {
          // Shift/Ctrl+클릭: 여러 개 고르기
          const cur = store.selectedItems().map(o => o.id), id = d.it.id;
          const ids = cur.includes(id) ? cur.filter(x => x !== id) : [...cur, id];
          store.select(ids.length > 1 ? { type: 'multi', ids } : ids.length ? { type: 'item', id: ids[0] } : null);
        }
        else { store.select({ type: 'item', id: d.it.id }); this.onPick?.({ type: 'item', id: d.it.id }); }
        return;
      }
      if (!d.moved) {
        const c = d.pick;
        if (!c) {
          const b = pickBuilding(e);
          if (b) { this.onBuilding?.(b); return; }
          store.select(null); return;
        }
        if (c.data.type === 'door') { this.onDoor?.(c.data.id); return; }
        if (c.data.type === 'wall') {
          const n = c.hit.face.normal;
          const side = n.z > .5 ? 'p' : n.z < -.5 ? 'n' : null;
          store.select({ type: 'wall', id: c.data.id, side });
        } else store.select({ type: c.data.type, id: c.data.id });
        this.onPick?.(c.data);
      }
    };
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);

    el.addEventListener('wheel', e => {
      e.preventDefault();
      if (this.mode === 'orbit') this.orbit.radius = Math.min(120, Math.max(1.5, this.orbit.radius * Math.exp(e.deltaY * .0012)));
      else this._walkStep(-e.deltaY * .003, 0);
    }, { passive: false });

    window.addEventListener('keydown', e => {
      if (!this.active || e.target.matches?.('input, textarea, select')) return;
      if (/^Arrow/.test(e.code) && this.mode === 'orbit' && store.selectedItems().length) return;
      this.walk.keys.add(e.code);
    });
    window.addEventListener('keyup', e => this.walk.keys.delete(e.code));
    window.addEventListener('blur', () => this.walk.keys.clear());

    // 터치용 조이스틱
    if (joystick) {
      const knob = joystick.querySelector('.knob');
      let jid = null, center = null;
      joystick.addEventListener('pointerdown', e => {
        jid = e.pointerId; joystick.setPointerCapture(jid);
        const r = joystick.getBoundingClientRect();
        center = { x: r.left + r.width / 2, y: r.top + r.height / 2, R: r.width / 2 };
        e.stopPropagation();
      });
      joystick.addEventListener('pointermove', e => {
        if (e.pointerId !== jid) return;
        let x = (e.clientX - center.x) / center.R, y = (e.clientY - center.y) / center.R;
        const l = Math.hypot(x, y); if (l > 1) { x /= l; y /= l; }
        this.walk.joy = { x, y };
        knob.style.transform = `translate(${x * center.R * .6}px, ${y * center.R * .6}px)`;
      });
      const end = () => { jid = null; this.walk.joy = { x: 0, y: 0 }; knob.style.transform = ''; };
      joystick.addEventListener('pointerup', end);
      joystick.addEventListener('pointercancel', end);
    }
  }

  _walkStep(fwd, strafe) {
    const w = this.walk;
    const sx = Math.sin(w.yaw), cz = Math.cos(w.yaw);
    w.x += -sx * fwd + cz * strafe;
    w.z += -cz * fwd - sx * strafe;
    this._collide();
  }

  // 발 높이 y 기준으로 지금 서 있는 층
  _levelAt(y) {
    let cur = this.levelsInfo[0];
    for (const li of this.levelsInfo) if (li.L.elevation <= y + .3) cur = li;
    return cur;
  }

  // (x, z) 에서 올라설 수 있는 가장 높은 바닥 높이
  _surfaceAt(x, z, y) {
    let best = -Infinity;
    const take = h => { if (h <= y + STEP_UP && h > best) best = h; };
    this.levelsInfo.forEach((li, i) => {
      const e = li.L.elevation;
      if (i === 0) take(e); // 맨 아래층은 바깥 땅도 같은 높이
      else if (li.info.labelAt?.(x, z) > 0 && !inRects(li.holes, x, z)) take(e);
      for (const it of li.L.items) {
        if (!catalogEntry(it.kind)?.stairs) continue;
        const h = stairHeightAt(it, x, z);
        if (h !== null) take(e + (it.elev || 0) + h);
      }
    });
    return isFinite(best) ? best : 0;
  }

  _collide() {
    const w = this.walk;
    const li = this._levelAt(w.y);
    if (!li) return;
    const cols = this.levelColliders.get(li.L.level.id) || [];
    for (let iter = 0; iter < 3; iter++) {
      for (const c of cols) {
        if (c.door) { const d = this.doors.get(c.door); if (!d || d.cur > 25) continue; }
        const dx = c.b.x - c.a.x, dy = c.b.y - c.a.y, L2 = dx * dx + dy * dy || 1e-9;
        let t = ((w.x - c.a.x) * dx + (w.z - c.a.y) * dy) / L2;
        t = Math.max(0, Math.min(1, t));
        const qx = c.a.x + dx * t, qy = c.a.y + dy * t;
        let ox = w.x - qx, oy = w.z - qy;
        const d = Math.hypot(ox, oy), r = c.r + PLAYER_R;
        if (d < r) {
          if (d < 1e-6) { ox = -dy; oy = dx; }
          const l = Math.hypot(ox, oy);
          w.x = qx + ox / l * r; w.z = qy + oy / l * r;
        }
      }
    }
  }

  _update(dt) {
    // 문 움직임
    for (const d of this.doors.values()) {
      if (Math.abs(d.cur - d.target) < .1) continue;
      const step = 240 * dt;
      d.cur += Math.max(-step, Math.min(step, d.target - d.cur));
      d.hinge.rotation.y = Scene3D.doorRot(d.side, d.dirSign, d.cur);
    }
    if (this.mode === 'orbit') {
      const o = this.orbit;
      const k = this.walk.keys;
      const sp = o.radius * .8 * dt;
      const th = o.theta;
      if (k.has('KeyW') || k.has('ArrowUp')) o.target.add(new THREE.Vector3(-Math.sin(th) * sp, 0, -Math.cos(th) * sp));
      if (k.has('KeyS') || k.has('ArrowDown')) o.target.add(new THREE.Vector3(Math.sin(th) * sp, 0, Math.cos(th) * sp));
      if (k.has('KeyA') || k.has('ArrowLeft')) o.target.add(new THREE.Vector3(-Math.cos(th) * sp, 0, Math.sin(th) * sp));
      if (k.has('KeyD') || k.has('ArrowRight')) o.target.add(new THREE.Vector3(Math.cos(th) * sp, 0, -Math.sin(th) * sp));
      const sinP = Math.sin(o.phi);
      this.camera.position.set(
        o.target.x + o.radius * sinP * Math.sin(o.theta),
        o.target.y + o.radius * Math.cos(o.phi),
        o.target.z + o.radius * sinP * Math.cos(o.theta));
      this.camera.up.set(0, 1, 0);
      if (o.phi < .01) this.camera.up.set(-Math.sin(o.theta), 0, -Math.cos(o.theta));
      this.camera.lookAt(o.target);
    } else {
      const w = this.walk, k = w.keys;
      const run = k.has('ShiftLeft') || k.has('ShiftRight') ? 2.2 : 1;
      const speed = 1.6 * run * dt;
      let f = 0, s = 0;
      if (k.has('KeyW') || k.has('ArrowUp')) f += 1;
      if (k.has('KeyS') || k.has('ArrowDown')) f -= 1;
      if (k.has('KeyA')) s -= 1;
      if (k.has('KeyD')) s += 1;
      if (k.has('ArrowLeft') || k.has('KeyQ')) w.yaw += 1.8 * dt;
      if (k.has('ArrowRight') || k.has('KeyE')) w.yaw -= 1.8 * dt;
      f -= w.joy.y; s += w.joy.x;
      if (f || s) this._walkStep(f * speed, s * speed);
      // 바닥·계단 높이 따라가기 (오를 때는 빠르게, 내려갈 때는 떨어지듯)
      const target = this._surfaceAt(w.x, w.z, w.y);
      if (target > w.y) w.y = Math.min(target, w.y + 4 * dt + (target - w.y) * .5);
      else w.y = Math.max(target, w.y - 7 * dt);
      this.camera.position.set(w.x, w.y + EYE, w.z);
      const dir = new THREE.Vector3(-Math.sin(w.yaw) * Math.cos(w.pitch), Math.sin(w.pitch), -Math.cos(w.yaw) * Math.cos(w.pitch));
      this.camera.up.set(0, 1, 0);
      this.camera.lookAt(this.camera.position.clone().add(dir));
    }
    this.env.follow(this.camera);
    if (this.helper) this.helper.update();
    for (const h of this.helpers || []) h.update();
  }

  // REAL 탭: 사진 찍은 자리·방향으로 시점 옮기기 / 지금 시점을 사진 자리로 기록하기
  goShot(sh) {
    if (this.mode !== 'walk') this.setMode('walk');
    const lv = allLevels(store.project).find(l => l.level.id === sh.level);
    const w = this.walk;
    w.x = sh.x; w.z = sh.y; w.yaw = sh.yaw; w.pitch = sh.pitch || 0;
    w.y = (lv ? lv.elevation : 0) + (sh.up || 0);
    w.y = this._surfaceAt(w.x, w.z, w.y + .3);
  }
  getShot() {
    const w = this.walk, L = this._levelAt(w.y)?.L;
    return { x: +w.x.toFixed(3), y: +w.z.toFixed(3), yaw: +w.yaw.toFixed(3), pitch: +w.pitch.toFixed(3), level: L?.level.id || 'L1', up: +(w.y - (L?.elevation || 0)).toFixed(2) };
  }

  // 지금 걷고 있는 층 (층 표시용)
  walkLevelId() {
    return this._levelAt(this.walk.y)?.L.level.id;
  }

  // 방 이름·면적 라벨
  _labels() {
    const layer = this.labelLayer;
    const info = this.getRooms();
    if (!this.showLabels || this.mode !== 'orbit') { layer.innerHTML = ''; this._labelKey = ''; return; }
    const key = info.rooms.map(r => r.index + r.name + r.area.toFixed(1)).join('|');
    if (key !== this._labelKey) {
      layer.innerHTML = info.rooms.map(r => `<div class="room-label"><b>${escapeHtml(r.name)}</b><span>${r.area.toFixed(1)}㎡ · ${r.pyeong.toFixed(1)}평</span></div>`).join('');
      this._labelKey = key;
    }
    const w = this.container.clientWidth, h = this.container.clientHeight;
    const v = new THREE.Vector3();
    info.rooms.forEach((r, i) => {
      const el = layer.children[i];
      if (!el) return;
      v.set(r.center.x, this.activeElev + (this.cutaway ? 1.2 : .05), r.center.y).project(this.camera);
      const vis = v.z < 1 && Math.abs(v.x) < 1.1 && Math.abs(v.y) < 1.1;
      el.style.display = vis ? '' : 'none';
      el.style.transform = `translate(${(v.x + 1) / 2 * w}px, ${(1 - v.y) / 2 * h}px) translate(-50%, -50%)`;
    });
  }

  screenshot() {
    this._update(0);
    this._render();
    return this.renderer.domElement.toDataURL('image/png');
  }
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
