// 창밖 풍경: 하늘, 땅, 층수에 따른 높이, 주변 건물(자동 생성 도시 / 실제 지도), 내 사진·파노라마
import * as THREE from '../vendor/three.module.js';

const FLOOR_H = 2.9; // 아파트 한 층 높이(층고)

// 결정적 난수 (같은 도면이면 같은 도시)
function rng(seed) {
  let s = seed >>> 0 || 1;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}

// 건물 외벽 텍스처 (창문 격자). night=true 면 불 켜진 창
function facadeTexture(night, tint = '#c9cdd2') {
  const c = document.createElement('canvas');
  c.width = 128; c.height = 128;
  const g = c.getContext('2d');
  g.fillStyle = tint; g.fillRect(0, 0, 128, 128);
  const r = rng(night ? 7 : 3);
  for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) {
    const lit = night && r() < .45;
    g.fillStyle = lit ? (r() < .5 ? '#ffd98a' : '#fff1c9') : night ? '#1b2230' : '#5d7286';
    g.fillRect(x * 32 + 5, y * 32 + 7, 22, 17);
    if (!night) { g.fillStyle = 'rgba(255,255,255,.25)'; g.fillRect(x * 32 + 5, y * 32 + 7, 22, 4); }
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
  return t;
}

// 도시 바닥 (잔디 + 도로 격자)
function cityGroundTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 512;
  const g = c.getContext('2d');
  g.fillStyle = '#7d9466'; g.fillRect(0, 0, 512, 512);
  const r = rng(11);
  for (let i = 0; i < 400; i++) { g.fillStyle = `rgba(${60 + r() * 40},${90 + r() * 40},${50 + r() * 30},.35)`; g.fillRect(r() * 512, r() * 512, 6 + r() * 20, 6 + r() * 20); }
  g.fillStyle = '#5b5e63';
  g.fillRect(0, 236, 512, 40); g.fillRect(236, 0, 40, 512);
  g.fillStyle = '#c9c9c3';
  g.fillRect(0, 230, 512, 6); g.fillRect(0, 276, 512, 6); g.fillRect(230, 0, 6, 512); g.fillRect(276, 0, 6, 512);
  g.strokeStyle = '#e9e3b0'; g.setLineDash([14, 12]); g.lineWidth = 2;
  g.beginPath(); g.moveTo(0, 256); g.lineTo(512, 256); g.moveTo(256, 0); g.lineTo(256, 512); g.stroke();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

// 박스 지오메트리의 UV를 실제 크기에 맞춰 창문 크기가 일정하게
function scaledBox(w, h, d, unit = 12) {
  const geo = new THREE.BoxGeometry(w, h, d);
  const uv = geo.attributes.uv, nor = geo.attributes.normal;
  for (let i = 0; i < uv.count; i++) {
    const nx = Math.abs(nor.getX(i)), ny = Math.abs(nor.getY(i));
    const sx = ny > .5 ? 0 : (nx > .5 ? d : w) / unit, sy = ny > .5 ? 0 : h / unit;
    uv.setXY(i, uv.getX(i) * sx, uv.getY(i) * sy);
  }
  return geo;
}

// ---- 지도 좌표 ----
export const M_PER_DEG_LAT = 110540;
export const lonM = lat => 111320 * Math.cos(lat * Math.PI / 180);

export async function geocode(query) {
  const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&accept-language=ko&q=${encodeURIComponent(query)}`;
  const res = await fetch(url, { headers: { Accept: 'application/json' } });
  if (!res.ok) throw new Error('주소 검색 실패');
  const j = await res.json();
  if (!j.length) return null;
  return { lat: +j[0].lat, lon: +j[0].lon, label: j[0].display_name };
}

// 주변 건물 윤곽과 높이 (OpenStreetMap Overpass)
export async function fetchBuildings(lat, lon, radius = 280) {
  const q = `[out:json][timeout:25];(way["building"](around:${radius},${lat},${lon}););out geom;`;
  // 공개 서버가 가끔 막히거나 느리므로 여러 곳을 차례로 시도한다
  const servers = ['https://overpass-api.de/api/interpreter', 'https://maps.mail.ru/osm/tools/overpass/api/interpreter', 'https://overpass.kumi.systems/api/interpreter'];
  let j = null;
  for (const url of servers) {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 50000);
    try {
      const res = await fetch(`${url}?data=${encodeURIComponent(q)}`, { signal: ctl.signal });
      if (res.ok) { j = await res.json(); break; }
    } catch (e) { /* 다음 서버 */ } finally { clearTimeout(timer); }
  }
  if (!j) throw new Error('건물 정보를 받지 못했어요');
  const kx = lonM(lat);
  const out = [];
  for (const el of j.elements || []) {
    if (!el.geometry || el.geometry.length < 4) continue;
    const t = el.tags || {};
    let h = parseFloat(t.height);
    if (!(h > 0) && t['building:levels']) h = parseFloat(t['building:levels']) * 3;
    if (!(h > 0)) h = t.building === 'apartments' ? 45 : t.building === 'house' || t.building === 'detached' ? 7 : 10;
    const pts = [];
    for (const g of el.geometry) pts.push(Math.round((g.lon - lon) * kx * 10) / 10, Math.round(-(g.lat - lat) * M_PER_DEG_LAT * 10) / 10);
    out.push([Math.round(h * 10) / 10, ...pts]);
  }
  return out;
}

// 지도 타일을 모아 바닥 텍스처로 (OpenStreetMap 표준 타일)
async function mapGroundTexture(lat, lon, zoom = 17, n = 5) {
  const xt = (lon + 180) / 360 * 2 ** zoom;
  const latR = lat * Math.PI / 180;
  const yt = (1 - Math.log(Math.tan(latR) + 1 / Math.cos(latR)) / Math.PI) / 2 * 2 ** zoom;
  const cx = Math.floor(xt), cy = Math.floor(yt), half = Math.floor(n / 2);
  const c = document.createElement('canvas');
  c.width = c.height = 256 * n;
  const g = c.getContext('2d');
  g.fillStyle = '#e8e4da'; g.fillRect(0, 0, c.width, c.height);
  const jobs = [];
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const x = cx - half + i, y = cy - half + j;
    jobs.push(new Promise(res => {
      const im = new Image();
      im.crossOrigin = 'anonymous';
      im.onload = () => { g.drawImage(im, i * 256, j * 256); res(); };
      im.onerror = () => res();
      im.src = `https://tile.openstreetmap.org/${zoom}/${x}/${y}.png`;
    }));
  }
  await Promise.all(jobs);
  // 한 타일의 실제 크기(m)와, 기준점이 텍스처 안에서 어디인지
  const tileM = 40075016.686 * Math.cos(latR) / 2 ** zoom;
  const size = tileM * n;
  const offX = ((xt - (cx - half)) / n - .5) * size, offZ = ((yt - (cy - half)) / n - .5) * size;
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return { tex, size, offX, offZ };
}

export class Environment {
  constructor(scene, renderer) {
    this.scene = scene;
    this.renderer = renderer;
    this.night = false;
    this.cfg = {};
    this.key = '';

    // 하늘 (카메라를 따라다니는 큰 구)
    this.skyGroup = new THREE.Group();
    this.skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false,
      uniforms: { top: { value: new THREE.Color('#6fa3d8') }, mid: { value: new THREE.Color('#cfe3f2') }, bot: { value: new THREE.Color('#e9eef0') } },
      vertexShader: 'varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
      fragmentShader: 'uniform vec3 top; uniform vec3 mid; uniform vec3 bot; varying vec3 vP; void main(){ float h = vP.y; vec3 c = h > 0.0 ? mix(mid, top, pow(clamp(h,0.0,1.0), .6)) : mix(mid, bot, clamp(-h*4.0,0.0,1.0)); gl_FragColor = vec4(c,1.0); }',
    });
    this.sky = new THREE.Mesh(new THREE.SphereGeometry(3000, 32, 16), this.skyMat);
    this.sky.renderOrder = -10;
    this.skyGroup.add(this.sky);
    this.photoGroup = new THREE.Group();
    this.skyGroup.add(this.photoGroup);
    scene.add(this.skyGroup);

    // 주변 (층수만큼 아래로 내려감)
    this.world = new THREE.Group();
    scene.add(this.world);
    this.ground = new THREE.Mesh(new THREE.PlaneGeometry(6000, 6000), new THREE.MeshStandardMaterial({ color: '#b9c2a8', roughness: 1 }));
    this.ground.rotation.x = -Math.PI / 2;
    this.ground.receiveShadow = true;
    this.world.add(this.ground);
    this.surround = new THREE.Group();
    this.world.add(this.surround);
    this.podium = new THREE.Group(); // 내 집 아래층 건물
    scene.add(this.podium);
    scene.fog = new THREE.Fog('#dfe8ee', 400, 2600);
  }

  get baseY() {
    const f = Math.max(1, Math.round(this.cfg.floor || 1));
    return -(f - 1) * FLOOR_H - .02;
  }

  // 도면이나 설정이 바뀌면 호출
  update({ bounds, env }) {
    this.cfg = env || {};
    this.bounds = bounds;
    const cx = (bounds.minX + bounds.maxX) / 2, cz = (bounds.minY + bounds.maxY) / 2;
    this.center = { x: cx, z: cz };
    this.world.position.set(cx, this.baseY, cz);
    this.world.rotation.y = -(this.cfg.north || 0) * Math.PI / 180;
    this._podium();
    const key = JSON.stringify([this.cfg.kind, this.cfg.map?.lat, this.cfg.map?.lon, this.cfg.map?.buildings?.length, this.cfg.photo?.length, this.cfg.photoMode, this.night,
      Math.round(bounds.maxX - bounds.minX), Math.round(bounds.maxY - bounds.minY)]);
    if (key !== this.key) { this.key = key; this._surroundings(); }
    this.photoGroup.rotation.y = -(this.cfg.photoDir || 0) * Math.PI / 180;
  }

  // 클릭한 건물을 잠깐 빛나게
  flash(mesh) {
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    const orig = mats.map(m => m.clone());
    mesh.material = mats.map(m => { const c = m.clone(); c.emissive = new THREE.Color('#ff8a3d'); c.emissiveIntensity = .55; return c; });
    setTimeout(() => { mesh.material = Array.isArray(mesh.material) ? orig : orig[0]; }, 1600);
  }

  // 월드 좌표 → 지도 기준(내 집 위치가 0) 좌표
  toMapLocal(p) {
    const v = p.clone().sub(this.world.position);
    v.applyAxisAngle(new THREE.Vector3(0, 1, 0), -this.world.rotation.y);
    return { x: v.x, z: v.z };
  }

  setNight(n) {
    this.night = n;
    const u = this.skyMat.uniforms;
    if (n) { u.top.value.set('#05070d'); u.mid.value.set('#121a2a'); u.bot.value.set('#0b0e14'); this.scene.fog.color.set('#0e131c'); this.ground.material.color.set('#2b3029'); }
    else { u.top.value.set('#6fa3d8'); u.mid.value.set('#cfe3f2'); u.bot.value.set('#e9eef0'); this.scene.fog.color.set('#dfe8ee'); this.ground.material.color.set(this._groundColor()); }
    this.key = '';
    if (this.bounds) this.update({ bounds: this.bounds, env: this.cfg });
  }

  _groundColor() { return this.cfg.kind === 'city' ? '#ffffff' : '#b9c2a8'; }

  follow(camera) {
    this.skyGroup.position.copy(camera.position);
  }

  // 1층이 아니면 내 집 아래로 건물 몸체를 세운다
  _podium() {
    this.podium.clear();
    const f = Math.max(1, Math.round(this.cfg.floor || 1));
    if (f <= 1 || !this.bounds) return;
    const b = this.bounds, pad = .35;
    const w = b.maxX - b.minX + pad * 2, d = b.maxY - b.minY + pad * 2, h = (f - 1) * FLOOR_H - .2;
    const tex = facadeTexture(this.night, '#e6e2da');
    const geo = scaledBox(w, h, d, 3);
    const m = new THREE.Mesh(geo, [0, 1, 2, 3, 4, 5].map(i => i === 2 || i === 3 ? new THREE.MeshStandardMaterial({ color: '#d8d4cc' }) :
      new THREE.MeshStandardMaterial({ map: tex, roughness: .8, emissive: this.night ? '#ffffff' : '#000000', emissiveMap: this.night ? tex : null, emissiveIntensity: this.night ? .6 : 0 })));
    m.position.set((b.minX + b.maxX) / 2, -.2 - h / 2, (b.minY + b.maxY) / 2);
    m.receiveShadow = true;
    this.podium.add(m);
  }

  _clearSurround() {
    this.surround.traverse(o => { if (o.geometry) o.geometry.dispose(); });
    this.surround.clear();
    this.photoGroup.traverse(o => { if (o.geometry) o.geometry.dispose(); });
    this.photoGroup.clear();
    this.ground.material.map = null;
    this.ground.material.color.set(this.night ? '#2b3029' : '#b9c2a8');
    this.ground.material.needsUpdate = true;
    this.sky.visible = true;
    this.ground.visible = true;
  }

  async _surroundings() {
    this._clearSurround();
    const k = this.cfg.kind || 'basic';
    if (k === 'city') this._city();
    if (k === 'map' && this.cfg.map) await this._map();
    if (k === 'photo' && this.cfg.photo) await this._photo();
  }

  // 자동 생성 도시: 내 집 주변에 아파트·건물을 배치
  _city() {
    const b = this.bounds;
    const half = Math.max(b.maxX - b.minX, b.maxY - b.minY) / 2 + 18;
    const r = rng(Math.round((b.maxX - b.minX) * 100 + (b.maxY - b.minY) * 7));
    const tex = facadeTexture(this.night), tex2 = facadeTexture(this.night, '#e1d9cc');
    const mats = [tex, tex2].map(t => new THREE.MeshStandardMaterial({ map: t, roughness: .85, emissive: this.night ? '#ffffff' : '#000000', emissiveMap: this.night ? t : null, emissiveIntensity: this.night ? .7 : 0 }));
    const roof = new THREE.MeshStandardMaterial({ color: this.night ? '#20242b' : '#9da1a6', roughness: .9 });
    const gt = cityGroundTexture();
    gt.repeat.set(6000 / 120, 6000 / 120);
    this.ground.material.map = gt;
    this.ground.material.color.set(this.night ? '#555a55' : '#ffffff');
    this.ground.material.needsUpdate = true;
    const cell = 30;
    for (let gx = -14; gx <= 14; gx++) for (let gz = -14; gz <= 14; gz++) {
      const x = gx * cell + (r() - .5) * 8, z = gz * cell + (r() - .5) * 8;
      const dist = Math.hypot(x, z);
      if (Math.abs(x) < half + 10 && Math.abs(z) < half + 10) continue; // 바로 앞은 조금 비워 둔다
      if (r() < .35) continue;
      // 가까울수록 낮은 건물이 섞이고, 멀리는 아파트 단지
      const tower = r() < (dist > 120 ? .7 : .45);
      const h = tower ? (12 + r() * 18) * FLOOR_H : 6 + r() * 14;
      const w = tower ? 12 + r() * 10 : 10 + r() * 14, d = tower ? 10 + r() * 6 : 10 + r() * 14;
      const m = mats[r() < .6 ? 0 : 1];
      const mesh = new THREE.Mesh(scaledBox(w, h, d, tower ? 12 : 9), [m, m, roof, roof, m, m]);
      mesh.userData.bldg = -1; // 자동 생성 건물 (옮겨 갈 수 없음)
      mesh.position.set(x, h / 2, z);
      mesh.rotation.y = r() < .2 ? (r() - .5) * .6 : 0;
      this.surround.add(mesh);
    }
    // 나무
    const leaf = new THREE.MeshStandardMaterial({ color: this.night ? '#1d2a1c' : '#4f7442', roughness: .9 });
    const trunk = new THREE.MeshStandardMaterial({ color: '#5a4636' });
    const cone = new THREE.ConeGeometry(2.2, 6, 8), stem = new THREE.CylinderGeometry(.25, .3, 2, 6);
    for (let i = 0; i < 160; i++) {
      const a = r() * Math.PI * 2, d = half + 3 + r() * 120;
      const x = Math.cos(a) * d, z = Math.sin(a) * d;
      const t = new THREE.Mesh(cone, leaf); t.position.set(x, 5, z);
      const s = new THREE.Mesh(stem, trunk); s.position.set(x, 1, z);
      this.surround.add(t, s);
    }
  }

  // 실제 지도: OpenStreetMap 바닥 지도 + 건물 윤곽을 높이만큼 세움
  async _map() {
    const m = this.cfg.map;
    const key = this.key;
    const mats = [facadeTexture(this.night), facadeTexture(this.night, '#e1d9cc')].map(t => new THREE.MeshStandardMaterial({ map: t, roughness: .85, emissive: this.night ? '#ffffff' : '#000000', emissiveMap: this.night ? t : null, emissiveIntensity: this.night ? .7 : 0 }));
    const roof = new THREE.MeshStandardMaterial({ color: this.night ? '#20242b' : '#a3a6aa', roughness: .9 });
    const b = this.bounds;
    const half = Math.max(b.maxX - b.minX, b.maxY - b.minY) / 2 + 3;
    for (const [bi, rec] of (m.buildings || []).entries()) {
      const h = rec[0], pts = [];
      for (let i = 1; i < rec.length; i += 2) pts.push(new THREE.Vector2(rec[i], rec[i + 1]));
      // 내 집이 들어 있는 건물(기준점 근처)은 빼고, 내 집 몸체로 대신한다
      let inside = false;
      for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
        const a = pts[i], c = pts[j];
        if ((a.y > 0) !== (c.y > 0) && 0 < (c.x - a.x) * (0 - a.y) / (c.y - a.y) + a.x) inside = !inside;
      }
      if (inside || pts.every(q => Math.abs(q.x) < half && Math.abs(q.y) < half)) continue;
      // Shape 는 xy 평면 → 위로 세우기 위해 x축으로 -90° 회전 (shape y → 월드 -z 이므로 부호를 뒤집어 둔다)
      const shape = new THREE.Shape(pts.map(q => new THREE.Vector2(q.x, -q.y)));
      const geo = new THREE.ExtrudeGeometry(shape, { depth: h, bevelEnabled: false });
      // 옆면 UV를 실제 크기 비율로 (창문 크기 일정)
      const uv = geo.attributes.uv;
      for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) / 12, uv.getY(i) / 12);
      const mat = mats[(rec.length + Math.round(h)) % 2];
      const mesh = new THREE.Mesh(geo, [roof, mat]);
      mesh.userData.bldg = bi; // 클릭하면 이 동으로 옮겨 갈 수 있다
      mesh.rotation.x = -Math.PI / 2;
      this.surround.add(mesh);
    }
    try {
      const { tex, size, offX, offZ } = await mapGroundTexture(m.lat, m.lon);
      if (key !== this.key) return; // 그사이 설정이 바뀜
      const plane = new THREE.Mesh(new THREE.PlaneGeometry(size, size), new THREE.MeshStandardMaterial({ map: tex, roughness: 1, color: this.night ? '#555' : '#fff' }));
      plane.rotation.x = -Math.PI / 2;
      plane.position.set(-offX, .03, -offZ);
      plane.receiveShadow = true;
      this.surround.add(plane);
    } catch (e) { /* 지도 타일을 못 받으면 기본 바닥 */ }
  }

  // 내 사진: 2:1 파노라마는 구 전체에, 일반 사진은 둘레(원통)에 붙인다. 카메라를 따라다녀 아주 먼 경치처럼 보인다
  async _photo() {
    const key = this.key;
    const tex = await new THREE.TextureLoader().loadAsync(this.cfg.photo).catch(() => null);
    if (!tex || key !== this.key) return;
    tex.colorSpace = THREE.SRGBColorSpace;
    const img = tex.image, aspect = img.width / img.height;
    const tint = this.night ? '#3a3f4a' : '#ffffff';
    if (aspect > 1.8 && aspect < 2.2) {
      const geo = new THREE.SphereGeometry(2500, 48, 24);
      geo.scale(-1, 1, 1); // 안쪽에서 볼 수 있게 뒤집기 (좌우도 바르게 보임)
      const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ map: tex, color: tint, depthWrite: false, fog: false }));
      m.renderOrder = -9;
      this.photoGroup.add(m);
      this.sky.visible = false;
      this.ground.visible = false;
      this.podium.visible = true;
      return;
    }
    // 일반 사진: 수평선이 눈높이에 오도록 원통 띠로
    const R = 2000;
    const arc = this.cfg.photoMode === 'one' ? Math.min(Math.PI * .9, 2 * Math.atan(aspect * .5) * 1.2) : Math.PI / 2;
    const h = R * arc / aspect;
    const copies = this.cfg.photoMode === 'one' ? 1 : 4;
    for (let i = 0; i < copies; i++) {
      const geo = new THREE.CylinderGeometry(R, R, h, 48, 1, true, -arc / 2 + Math.PI + i * arc, arc);
      const t = tex.clone();
      t.needsUpdate = true;
      // 원통 안쪽에서 보면 좌우가 뒤집히므로 되돌리고, 이웃한 사진은 거울처럼 이어 붙여 이음새를 감춘다
      t.wrapS = THREE.RepeatWrapping;
      t.repeat.x = i % 2 ? 1 : -1;
      const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ map: t, side: THREE.BackSide, color: tint, depthWrite: false, fog: false }));
      m.renderOrder = -9;
      m.position.y = h * .12; // 사진 아래쪽(땅)이 조금 더 보이게
      this.photoGroup.add(m);
    }
  }
}
