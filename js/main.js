// 앱 진입점: 화면 구성, 패널, 단축키, 저장, 분석
import { store, newId, emptyProject, wallLength, dist, allLevels, activeLevel } from './state.js';
import { Editor2D } from './editor2d.js';
import { Scene3D, roofShape } from './scene3d.js';
import { detectRooms, setRoomStyle, wallSideRoom } from './rooms.js';
import { detectWalls, closeGaps, removeDoorLeaves, lineOpenings, scanDoorArcs } from './autodetect.js';
import { CATALOG, CATEGORIES, catalogEntry, catalogThumb, itemDef, itemName, SHAPES } from './catalog.js';
import { addModel, exportModels, importModels } from './models.js';
import { geocode, fetchBuildings, M_PER_DEG_LAT, lonM } from './env3d.js';
import { magnet, magnetSnap } from './snap.js';
import { turnStairGeom } from './catalog.js';
import { FLOORS, WALLS, FILMS, thumb, filmThumb, filmName, registerCustom, findMaterial } from './materials.js';
import { samplePlan } from './sample.js';
import { initReal } from './real.js';

const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];

// ---------- 방 정보 캐시 ----------
let roomInfo = { rooms: [], labelAt: () => -1, roomByLabel: () => null };
let roomsDirty = true;
const getRooms = () => {
  if (roomsDirty) { roomInfo = detectRooms(store.project); roomsDirty = false; }
  return roomInfo;
};

// ---------- 화면 ----------
let view = '2d';
let real = null; // REAL 탭
const editor = new Editor2D($('#canvas2d'), {
  getRooms,
  onHint: t => { $('#hint').textContent = t; },
  onMeasure: d => toast(`거리: ${Math.round(d * 1000).toLocaleString()} mm`),
  onScaleMeasured: (d) => calibrate(d),
});
editor.onEscape = () => setTool('select');
editor.onLocked = it => toast(`🔒 ${itemName(it)}은(는) 고정되어 있어요. 오른쪽 칸에서 '고정 해제'를 누르면 옮길 수 있어요.`, 3000);

const scene = new Scene3D($('#view3d'), {
  getRooms,
  labelLayer: $('#labels3d'),
  joystick: $('#joystick'),
  onPick: d => { if (d.type === 'room' || d.type === 'wall') openTab('finish'); },
  onDoor: id => toggleDoor(id),
  onBuilding: b => pickBuilding(b),
});
window.addEventListener('model-loaded', () => schedule3d(true));

function setView(v) {
  const wasReal = view === 'real';
  view = v;
  $$('.viewtabs button').forEach(b => b.classList.toggle('on', b.dataset.view === v));
  $('#view2d').hidden = v === '3d' || v === 'real';
  $('#view3d').hidden = v === '2d';
  $('#stage').classList.toggle('split', v === 'split');
  $('#stage').classList.toggle('real', v === 'real');
  document.body.classList.toggle('real-on', v === 'real');
  scene.setActive(v !== '2d');
  if (wasReal && v !== 'real') real.leave();
  if (v === 'real') {
    if (!scene.real) { scene.setReal(true); $('#tgReal')?.classList.add('on'); }
    $$('[data-cam]').forEach(x => x.classList.toggle('on', x.dataset.cam === 'walk'));
    real.enter();
  }
  if (v !== '2d') { scene.rebuild(); scene.rebuildItems(); }
  requestAnimationFrame(() => { editor.resize(); scene.resize(); });
  $('#hint').hidden = v === '3d' || v === 'real';
}
$$('.viewtabs button').forEach(b => b.onclick = () => {
  const first = view === '2d' && b.dataset.view !== '2d' && !scene._fitted;
  setView(b.dataset.view);
  if (first) { scene.fitView(); scene._fitted = true; }
});

// ---------- 상태 변화 처리 ----------
let raf3d = 0;
function schedule3d(itemsOnly) {
  if (!scene.active) return;
  if (raf3d) { if (!itemsOnly) raf3d.full = true; return; }
  raf3d = { full: !itemsOnly };
  requestAnimationFrame(() => {
    const full = raf3d.full;
    raf3d = 0;
    if (full) scene.rebuild();
    scene.rebuildItems();
  });
}
let saveTimer = 0;
function autosave() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => { if (!store.save()) toast('저장 공간이 부족해 도면 이미지는 저장되지 않았어요'); }, 600);
}

store.on(reason => {
  if (reason === 'select') {
    editor.draw(); scene.highlight(); renderProps(); renderFinishTarget();
    return;
  }
  if (reason === 'drag-item') {
    editor.draw();
    const s = store.selection;
    if (s?.type === 'item') scene.updateItemTransform(s.id);
    else if (s?.type === 'multi') scene.updateItemTransform();
    else schedule3d(true);
    renderProps(true);
    return;
  }
  if (reason === 'items') {
    editor.draw(); schedule3d(true); renderProps(); renderAnalysis(); autosave(); renderLevelInfo();
    return;
  }
  if (reason === 'door') {
    editor.draw(); renderProps(); autosave(); syncDoorButton();
    return;
  }
  roomsDirty = true;
  if (reason === 'load') {
    syncBackground();
    $('#ceilH').value = Math.round(store.project.wallHeight * 1000);
    renderLevels();
    renderEnv();
    renderLayouts();
  }
  editor.draw();
  schedule3d(false);
  if (reason !== 'drag') { renderProps(); renderAnalysis(); renderFinishTarget(); autosave(); renderLevelInfo(); }
});

// ---------- 사이드 탭 ----------
function openTab(t) {
  $$('.side-tabs button').forEach(b => b.classList.toggle('on', b.dataset.tab === t));
  $$('.panel').forEach(p => p.classList.toggle('on', p.dataset.panel === t));
  $('#sidebar').classList.remove('collapsed');
  if (t === 'analysis') renderAnalysis();
  if (t === 'finish') renderFinishTarget();
}
$$('.side-tabs button').forEach(b => b.onclick = () => {
  const already = b.classList.contains('on');
  if (already && matchMedia('(max-width: 820px)').matches) { $('#sidebar').classList.toggle('collapsed'); return; }
  openTab(b.dataset.tab);
});

// ---------- 도구 ----------
function setTool(t) {
  $$('.tools button').forEach(b => b.classList.toggle('on', b.dataset.tool === t));
  editor.setTool(t);
  if (t !== 'select' && view === '3d') setView('2d');
}
$$('.tools button').forEach(b => b.onclick = () => setTool(b.dataset.tool));
$('#wallThick').onchange = e => { editor.wallThickness = +e.target.value; };
$('#ceilH').onchange = e => {
  const v = Math.min(5, Math.max(2, (+e.target.value || 2400) / 1000));
  store.checkpoint();
  store.project.wallHeight = v;
  activeLevel(store.project).height = v;
  for (const w of store.project.walls) w.height = v;
  store.emit('change');
};
$('#showDims').onchange = e => { editor.showDims = e.target.checked; editor.draw(); };

// ---------- 도면 업로드 ----------
async function readImage(file) {
  const url = await new Promise(res => { const r = new FileReader(); r.onload = () => res(r.result); r.readAsDataURL(file); });
  const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url; });
  // 저장 용량을 위해 큰 이미지는 줄여서 JPEG로
  const max = 2400;
  const s = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
  const c = document.createElement('canvas');
  c.width = Math.round(img.naturalWidth * s); c.height = Math.round(img.naturalHeight * s);
  const g = c.getContext('2d');
  g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
  g.drawImage(img, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', .88);
}

async function loadPlanImage(file) {
  if (!file || !file.type.startsWith('image/')) { toast('이미지 파일(PNG·JPG)만 올릴 수 있어요. PDF는 이미지로 저장해서 올려 주세요.'); return; }
  const src = await readImage(file);
  store.checkpoint();
  const p = store.project;
  const img = await editor.setBackground(src);
  p.background = { src, metersPerPx: 12 / img.naturalWidth, x: 0, y: 0, opacity: .6, calibrated: false };
  p.walls = []; p.openings = []; p.roomStyles = {}; p.items = [];
  store.selection = null;
  store.emit('change');
  syncBackground();
  setView(view === '3d' ? 'split' : view);
  requestAnimationFrame(() => runDetect(true));
}

$('#fileImg').onchange = e => { loadPlanImage(e.target.files[0]); e.target.value = ''; };
$('#fileCam').onchange = e => { loadPlanImage(e.target.files[0]); e.target.value = ''; };
const drop = $('#drop');
['dragover', 'dragenter'].forEach(t => drop.addEventListener(t, e => { e.preventDefault(); drop.classList.add('over'); }));
['dragleave', 'drop'].forEach(t => drop.addEventListener(t, () => drop.classList.remove('over')));
drop.addEventListener('drop', e => { e.preventDefault(); loadPlanImage(e.dataTransfer.files[0]); });
document.addEventListener('dragover', e => e.preventDefault());
document.addEventListener('drop', e => { e.preventDefault(); if (e.dataTransfer.files[0]) loadPlanImage(e.dataTransfer.files[0]); });

function syncBackground() {
  const b = store.project.background;
  $('#bgGroup').hidden = !b;
  if (!b) { editor.setBackground(null); return; }
  editor.setBackground(b.src).then(() => editor.draw());
  $('#bgOpacity').value = b.opacity ?? .6;
  $('#scaleInfo').textContent = b.calibrated ? `✓ 축척 맞춤 (1px = ${(b.metersPerPx * 1000).toFixed(1)}mm)` : '⚠ 축척 미설정 (대략값)';
}
$('#bgOpacity').oninput = e => { if (store.project.background) { store.project.background.opacity = +e.target.value; editor.draw(); autosave(); } };
$('#bgShow').onchange = e => { editor.showBg = e.target.checked; editor.draw(); };
$('#btnBgRemove').onclick = () => { store.checkpoint(); store.project.background = null; store.emit('change'); syncBackground(); };

function runDetect(fromUpload = false) {
  const p = store.project, b = p.background, img = editor.bgImage;
  if (!b || !img) return;
  const res = detectWalls(img, { sensitivity: +$('#detectSens').value });
  if (!res.walls.length) { toast('벽을 찾지 못했어요. 감도를 올리거나 직접 그려 주세요.'); return; }
  if (!fromUpload) store.checkpoint();
  // 축척을 아직 안 맞췄다면 가장 흔한 벽 두께를 150mm로 보고 대략 추정
  if (!b.calibrated) {
    b.metersPerPx = .15 / res.thicknessPx;
  }
  const mpp = b.metersPerPx;
  p.walls = res.walls.map(w => ({
    id: newId('w'),
    a: { x: b.x + w.a.x * mpp, y: b.y + w.a.y * mpp },
    b: { x: b.x + w.b.x * mpp, y: b.y + w.b.y * mpp },
    thickness: Math.min(.4, Math.max(.08, w.t * mpp)),
    height: p.wallHeight,
  }));
  p.openings = [];
  // 원본 도면을 미터 좌표로 조회해서 문 호·창문 선을 확인한다
  const dark = (x, y, r) => res.dark((x - b.x) / mpp, (y - b.y) / mpp, r);
  const solid = (x, y) => res.solid((x - b.x) / mpp, (y - b.y) / mpp);
  const probe = { dark, solid, step: res.pxStep * mpp };
  removeDoorLeaves(p.walls, dark);
  // 벽 틈을 이어 붙이고 그 자리에 문·창문을 넣는다
  const found = closeGaps(p.walls, probe);
  // 벽 두께 안에 선이 그려진 틈: 바깥벽이면 창문, 양쪽이 모두 방이면 미닫이 문
  const info = detectRooms(p);
  for (const d of found) {
    if (!d.lines) continue;
    const w = d.wall, L = wallLength(w) || 1, nx = -(w.b.y - w.a.y) / L, ny = (w.b.x - w.a.x) / L, off = w.thickness / 2 + .15;
    const both = info.labelAt(d.x + nx * off, d.y + ny * off) > 0 && info.labelAt(d.x - nx * off, d.y - ny * off) > 0;
    d.type = both ? 'door' : 'window';
    d.sliding = both;
  }
  for (const d of found) {
    const w = d.wall, L = wallLength(w);
    if (L < d.width + .05) continue;
    const t = ((d.x - w.a.x) * (w.b.x - w.a.x) + (d.y - w.a.y) * (w.b.y - w.a.y)) / (L * L);
    const isDoor = d.type === 'door';
    const tall = !isDoor && d.width >= 2.2; // 넓은 창은 거실 통창으로 본다
    p.openings.push({ id: newId('o'), wallId: w.id, t: Math.min(1 - d.width / 2 / L, Math.max(d.width / 2 / L, t)),
      width: d.width, type: d.type,
      height: isDoor ? 2.1 : tall ? 2.1 : 1.2, sill: isDoor ? 0 : tall ? .1 : .9,
      flip: d.flip, ...(isDoor ? { hinge: d.hinge } : {}) });
  }
  // 문 자리도 벽처럼 이어 그린 도면: 벽을 따라 문 호를 직접 찾는다
  for (const d of scanDoorArcs(p.walls, p.openings, probe)) {
    const w = d.wall, L = wallLength(w);
    const t = ((d.x - w.a.x) * (w.b.x - w.a.x) + (d.y - w.a.y) * (w.b.y - w.a.y)) / (L * L);
    p.openings.push({ id: newId('o'), wallId: w.id, t: Math.min(1 - d.width / 2 / L, Math.max(d.width / 2 / L, t)),
      width: d.width, type: 'door', height: 2.1, sill: 0, flip: d.flip, hinge: d.hinge });
  }
  // 가는 선으로만 그려진 벽 구간 → 문 호가 있으면 문, 바깥벽이면 창문
  for (const d of lineOpenings(p.walls, p.openings, probe, (x, y) => info.labelAt(x, y) > 0)) {
    const w = d.wall, L = wallLength(w);
    const t = ((d.x - w.a.x) * (w.b.x - w.a.x) + (d.y - w.a.y) * (w.b.y - w.a.y)) / (L * L);
    const isDoor = d.type === 'door', tall = !isDoor && d.width >= 2.2;
    p.openings.push({ id: newId('o'), wallId: w.id, t: Math.min(1 - d.width / 2 / L, Math.max(d.width / 2 / L, t)),
      width: d.width, type: d.type, height: isDoor || tall ? 2.1 : 1.2, sill: isDoor ? 0 : tall ? .1 : .9,
      flip: !!d.flip, ...(isDoor ? { hinge: d.hinge } : {}) });
  }
  store.emit('change');
  syncBackground();
  editor.fit();
  scene._fitted = false;
  if (scene.active) { scene.rebuild(); scene.fitView(); scene._fitted = true; }
  const nRooms = getRooms().rooms.length;
  const nWin = p.openings.filter(o => o.type === 'window').length;
  toast(`벽 ${p.walls.length}개 · 문 ${p.openings.length - nWin}개 · 창문 ${nWin}개 · 공간 ${nRooms}개를 찾았어요. 정확한 크기를 위해 '축척 맞추기'를 해 주세요.`, 5000);
}
$('#btnDetect').onclick = () => runDetect(false);

$('#btnScale').onclick = () => {
  setTool('scale');
  $$('.tools button').forEach(b => b.classList.remove('on'));
  if (view === '3d') setView('2d');
  toast('도면에서 길이를 아는 두 점을 차례로 클릭하세요');
};

async function calibrate(d) {
  const val = await ask('실제 길이 입력', `<p>방금 잰 두 점 사이의 <b>실제 길이</b>를 mm 단위로 입력하세요.<br><span class="muted small">예: 치수선에 3,600 이라고 적혀 있으면 3600</span></p><input type="number" id="dlgInput" min="1" placeholder="예: 3600" autofocus>`);
  setTool('select');
  if (!val) return;
  const real = +val / 1000;
  if (!(real > 0) || d <= 0) return;
  const f = real / d;
  store.checkpoint();
  const p = store.project;
  const sc = q => { q.x *= f; q.y *= f; };
  if (p.background) { p.background.metersPerPx *= f; p.background.x *= f; p.background.y *= f; p.background.calibrated = true; }
  for (const w of p.walls) { sc(w.a); sc(w.b); w.thickness = Math.min(.4, Math.max(.06, w.thickness * f)); }
  for (const it of p.items) sc(it);
  const styles = {};
  for (const [k, v] of Object.entries(p.roomStyles || {})) { const [x, y] = k.split(',').map(Number); styles[`${(x * f).toFixed(2)},${(y * f).toFixed(2)}`] = v; }
  p.roomStyles = styles;
  store.emit('change');
  syncBackground();
  editor.fit();
  toast('축척을 맞췄어요. 이제 치수와 면적이 실제 크기로 표시됩니다.');
}

// ---------- 가구 카탈로그 ----------
// ---------- 내 가구 (직접 만든 가구를 저장해 두고 다시 쓰기, 이 브라우저에 보관) ----------
const MY_KEY = 'floorsim.myfurniture.v1';
let myFurniture = [];
try { myFurniture = JSON.parse(localStorage.getItem(MY_KEY) || '[]'); } catch (_) { myFurniture = []; }
const saveMy = () => { try { localStorage.setItem(MY_KEY, JSON.stringify(myFurniture)); } catch (_) { toast('저장 공간이 부족해요'); } };
const MY_CAT = '⭐ 내 가구';
function saveToMy(it) {
  const t = { id: newId('my'), name: it.name || itemName(it), brand: it.brand || '', b: itemDef(it).b, w: it.w, d: it.d, h: it.h,
    color: it.color, link: it.link || '', model: it.model || '' };
  myFurniture.unshift(t); saveMy();
  toast(`'${t.name}'을(를) 내 가구에 저장했어요`);
  if (curCat === MY_CAT) renderCatalog();
}

let curCat = CATEGORIES[0];
$('#catSearch').oninput = () => renderCatalog();
function renderCatalog() {
  const q = $('#catSearch').value.trim().toLowerCase();
  if (q) {
    const hit = c => [c.name, c.cat, c.brand, c.ikea].filter(Boolean).join(' ').toLowerCase().includes(q);
    const list = CATALOG.filter(hit), mine = myFurniture.filter(hit);
    $('#catChips').innerHTML = '';
    $('#catNote').textContent = list.length + mine.length ? `'${q}' 검색 결과 ${list.length + mine.length}개` : '찾는 가구가 없어요. "치수로 직접 만들기"로 만들 수 있어요.';
    $('#catalog').innerHTML = list.map(c => `<button data-k="${c.kind}" title="${c.name}"><img alt="" data-thumb="${c.kind}"><span>${c.name}</span><small>${c.cat}</small></button>`).join('')
      + mine.map(t => `<button data-my="${t.id}"><img alt="" data-mythumb="${t.id}"><span>${esc(t.brand ? t.brand + ' ' : '')}${esc(t.name)}</span><small>⭐ 내 가구</small></button>`).join('');
    $$('#catalog button[data-k]').forEach(b => b.onclick = () => addItem(b.dataset.k));
    $$('#catalog [data-my]').forEach(b => b.onclick = () => { const t = myFurniture.find(x => x.id === b.dataset.my); addItem('custom', { name: t.name, brand: t.brand, b: t.b, w: t.w, d: t.d, h: t.h, color: t.color, ...(t.link ? { link: t.link } : {}), ...(t.model ? { model: t.model } : {}) }); });
    $$('#catalog img[data-thumb]').forEach(im => { im.src = catalogThumb(catalogEntry(im.dataset.thumb)); });
    $$('#catalog img[data-mythumb]').forEach(im => { const t = myFurniture.find(x => x.id === im.dataset.mythumb); if (t && !t.model) im.src = catalogThumb({ ...t, kind: 'my-' + t.id }); });
    return;
  }
  const cats = [...CATEGORIES, MY_CAT];
  $('#catChips').innerHTML = cats.map(c => `<button class="${c === curCat ? 'on' : ''}" data-c="${c}">${c}</button>`).join('');
  $$('#catChips button').forEach(b => b.onclick = () => { curCat = b.dataset.c; renderCatalog(); });
  if (curCat === MY_CAT) {
    $('#catNote').innerHTML = myFurniture.length ? '누르면 놓이고, × 로 목록에서 지웁니다. 가구를 선택한 뒤 오른쪽 칸의 <b>⭐ 내 가구로 저장</b>으로 추가해요.'
      : '아직 저장한 가구가 없어요. 링크나 치수로 만든 가구를 선택하고 <b>⭐ 내 가구로 저장</b>을 누르세요.';
    $('#catalog').innerHTML = myFurniture.map(t => `<button data-my="${t.id}" title="${esc(t.name)}">
        <img alt="" data-mythumb="${t.id}"><span>${esc(t.brand ? t.brand + ' ' : '')}${esc(t.name)}</span><small>${Math.round(t.w * 100)}×${Math.round(t.d * 100)}×${Math.round(t.h * 100)}cm</small>
        <i class="del" data-del="${t.id}" title="목록에서 지우기">×</i></button>`).join('');
    $$('#catalog [data-my]').forEach(b => b.onclick = e => {
      const id = b.dataset.my;
      if (e.target.dataset.del) { myFurniture = myFurniture.filter(t => t.id !== id); saveMy(); renderCatalog(); return; }
      const t = myFurniture.find(x => x.id === id);
      addItem('custom', { name: t.name, brand: t.brand, b: t.b, w: t.w, d: t.d, h: t.h, color: t.color, ...(t.link ? { link: t.link } : {}), ...(t.model ? { model: t.model } : {}) });
    });
    $$('#catalog img[data-mythumb]').forEach(im => {
      const t = myFurniture.find(x => x.id === im.dataset.mythumb);
      if (t && !t.model) im.src = catalogThumb({ ...t, kind: 'my-' + t.id });
    });
    return;
  }
  const list = CATALOG.filter(c => c.cat === curCat);
  $('#catNote').innerHTML = curCat === '이케아'
    ? '이케아 인기 제품을 <b>대략적인 치수</b>로 만든 단순 모델이에요. 실제 모양·치수는 구매 전 이케아 공식 사이트에서 확인하세요.'
    : curCat === '계단'
      ? '계단 높이는 바로 위층 바닥에 맞춰 자동으로 정해져요. 화살표 방향으로 올라갑니다. 위층 바닥에는 계단 자리만큼 구멍이 뚫려요.'
      : '누르면 화면 가운데에 놓입니다. 2D·3D 어디서든 끌어서 옮기고, <b>R</b> 키로 90° 회전합니다.';
  $('#catalog').innerHTML = list.map(c => `<button data-k="${c.kind}" title="${c.name}">
      <img alt="" data-thumb="${c.kind}">
      <span>${c.name}</span><small>${Math.round(c.w * 100)}×${Math.round(c.d * 100)}cm</small></button>`).join('');
  $$('#catalog button').forEach(b => b.onclick = () => addItem(b.dataset.k));
  // 썸네일은 한 프레임씩 나눠서 생성
  const imgs = $$('#catalog img[data-thumb]');
  let i = 0;
  const step = () => {
    if (i >= imgs.length) return;
    const im = imgs[i++];
    im.src = catalogThumb(catalogEntry(im.dataset.thumb));
    requestAnimationFrame(step);
  };
  step();
}

// 새 가구를 놓을 위치: 걷는 중이면 눈앞, 3D면 화면 중심, 아니면 2D 화면 중심
function viewCenter() {
  if (view !== '2d' && scene.mode === 'walk') {
    const w = scene.walk;
    return { x: w.x - Math.sin(w.yaw) * 1.6, y: w.z - Math.cos(w.yaw) * 1.6 };
  }
  if (view === '3d') return { x: scene.orbit.target.x, y: scene.orbit.target.z };
  return { x: editor.view.cx, y: editor.view.cy };
}

// 계단 높이: 바로 위층 바닥까지 (위층이 없으면 천장 높이 + 바닥판)
function stairRise() {
  const p = store.project, cur = activeLevel(p);
  const above = allLevels(p).find(L => L.elevation > (cur.elevation || 0) + .5);
  return above ? above.elevation - (cur.elevation || 0) : p.wallHeight + .2;
}

function addItem(kind, extra = {}) {
  const def = catalogEntry(kind) || {};
  const c = viewCenter();
  store.checkpoint();
  const it = { id: newId('i'), kind, x: Math.round(c.x * 50) / 50, y: Math.round(c.y * 50) / 50, rot: 0,
    w: def.w, d: def.d, h: def.stairs ? stairRise() : def.h, color: def.color, elev: def.elev || 0,
    ...(def.turn90 ? { sw: def.sw, turn: def.turn } : {}), ...extra };
  store.project.items.push(it);
  store.selection = { type: 'item', id: it.id };
  store.emit('items');
  scene.highlight();
  toast(`${itemName(it)}을(를) 놓았어요. 끌어서 옮기세요.`);
  if (matchMedia('(max-width: 820px)').matches) $('#sidebar').classList.add('collapsed');
  return it;
}

// ---------- 마감재 ----------
function selectedRoom() {
  const s = store.selection;
  if (s?.type !== 'room') return null;
  return getRooms().roomByLabel(s.id);
}

function renderFinishTarget() {
  const s = store.selection;
  let html;
  const room = selectedRoom();
  if (room) html = `적용 대상: <b>${esc(room.name)}</b><br>바닥재는 이 방에, 벽지는 이 방을 둘러싼 벽면에 적용됩니다.`;
  else if (s?.type === 'wall') html = `적용 대상: <b>선택한 벽${s.side ? '의 한쪽 면' : ' (양면)'}</b><br>바닥재를 고르면 집 전체 기본 바닥이 바뀝니다.`;
  else html = `적용 대상: <b>집 전체 (기본값)</b><br>2D/3D에서 방 바닥이나 벽면을 클릭하면 그 공간만 바꿀 수 있어요.`;
  $('#finishTarget').innerHTML = html;

  const p = store.project;
  let curFloor = room?.style.floor || p.defaultFloor;
  let curWall = p.defaultWall;
  if (s?.type === 'wall') { const w = store.wall(s.id); if (w) curWall = w.mat?.[s.side || 'p'] || p.defaultWall; }
  // 종류별로 묶어서 보여 주기 (마루·타일 / 페인트·실크·패턴…)
  const grouped = (list, cur) => {
    const groups = [...new Set(list.map(m => m.group || '기타'))];
    return groups.map(gname => `<div class="sw-head">${esc(gname)}</div>` + list.filter(m => (m.group || '기타') === gname)
      .map(m => `<button data-id="${m.id}" class="${m.id === cur ? 'on' : ''}"><img alt="" src="${thumb(m)}">${esc(m.name)}</button>`).join('')).join('');
  };
  $('#floorSw').innerHTML = grouped(FLOORS, curFloor);
  $('#wallSw').innerHTML = grouped(WALLS, curWall);
  renderFilms();
  $$('#floorSw button').forEach(b => b.onclick = () => applyFloor(b.dataset.id));
  $$('#wallSw button').forEach(b => b.onclick = () => applyWall(b.dataset.id));
}

function applyFloor(id) {
  const p = store.project;
  const room = selectedRoom();
  store.checkpoint();
  if (room) setRoomStyle(p, room, { floor: id });
  else {
    p.defaultFloor = id;
    for (const k of Object.keys(p.roomStyles || {})) delete p.roomStyles[k].floor;
  }
  store.emit('change');
  toast(`바닥재: ${findMaterial('floor', id).name}${room ? ` → ${room.name}` : ' → 전체'}`);
}

function applyWall(id) {
  const p = store.project, s = store.selection;
  const room = selectedRoom();
  store.checkpoint();
  if (room) {
    const info = getRooms();
    let n = 0;
    for (const w of p.walls) for (const side of ['p', 'n']) {
      if (wallSideRoom(info, w, side) === room.index) { w.mat = { ...(w.mat || {}), [side]: id }; n++; }
    }
    toast(`${room.name}의 벽면 ${n}곳에 적용했어요`);
  } else if (s?.type === 'wall') {
    const w = store.wall(s.id);
    if (s.side) w.mat = { ...(w.mat || {}), [s.side]: id };
    else w.mat = { p: id, n: id };
    toast('선택한 벽에 적용했어요');
  } else {
    p.defaultWall = id;
    for (const w of p.walls) delete w.mat;
    toast(`벽지: ${findMaterial('wall', id).name} → 전체`);
  }
  store.emit('change');
}

async function uploadTexture(file, kind) {
  if (!file) return;
  const src = await readImage(file);
  const size = await ask('사진 한 장의 실제 크기', `<p>올린 사진 한 장이 실제로 몇 cm를 덮는지 입력하세요.<br><span class="muted small">예: 타일 한 장 60cm, 벽지 무늬 반복 50cm</span></p><input type="number" id="dlgInput" value="${kind === 'floor' ? 60 : 50}" min="5">`);
  if (!size) return;
  const id = newId('tex');
  registerCustom(kind, id, file.name.replace(/\.[^.]+$/, '').slice(0, 12) || '내 사진', src, (+size || 60) / 100);
  renderFinishTarget();
  if (kind === 'floor') applyFloor(id); else applyWall(id);
  toast('내 사진 재질은 이번 작업 중에만 유지됩니다');
}
$('#floorUp').onchange = e => { uploadTexture(e.target.files[0], 'floor'); e.target.value = ''; };
$('#wallUp').onchange = e => { uploadTexture(e.target.files[0], 'wall'); e.target.value = ''; };

// ---------- 문·창틀 인테리어 필름 ----------
let filmTarget = 'color'; // color(문짝) | frame-door(문틀) | frame-window(창틀)
function filmOptions(cur) {
  const custom = cur && !FILMS.some(f => f.id === cur);
  return `<option value="">기본</option>` + FILMS.map(f => `<option value="${f.id}" ${f.id === cur ? 'selected' : ''}>${esc(f.name)}</option>`).join('')
    + (custom ? `<option value="${esc(cur)}" selected>직접 색상 ${esc(cur)}</option>` : '');
}
function filmTargets() {
  const s = store.selection, p = store.project;
  const want = filmTarget === 'frame-window' ? 'window' : 'door';
  if (s?.type === 'opening') { const o = store.opening(s.id); if (o && o.type === want) return [o]; }
  return p.openings.filter(o => o.type === want);
}
function renderFilms() {
  const key = filmTarget === 'color' ? 'color' : 'frame';
  const targets = filmTargets();
  const cur = targets.length && targets.every(o => o[key] === targets[0][key]) ? targets[0][key] : null;
  $$('#filmTarget button').forEach(b => b.classList.toggle('on', b.dataset.ft === filmTarget));
  $('#filmSw').innerHTML = FILMS.map(f => `<button data-f="${f.id}" class="${f.id === cur ? 'on' : ''}">${f.wood ? `<img alt="" src="${filmThumb(f)}">` : `<i class="chip-color" style="background:${f.color}"></i>`}${esc(f.name)}</button>`).join('');
  $$('#filmSw button').forEach(b => b.onclick = () => applyFilm(b.dataset.f));
  const s = store.selection, one = s?.type === 'opening' && targets.length === 1 && targets[0].id === s.id;
  const what = filmTarget === 'color' ? '문짝' : filmTarget === 'frame-door' ? '문틀' : '창틀';
  $('#filmNote').textContent = one ? `선택한 ${filmTarget === 'frame-window' ? '창' : '문'}의 ${what}에 적용됩니다.` : `이 층의 모든 ${what}(${targets.length}개)에 적용됩니다. 문이나 창을 클릭해 두면 그것만 바꿀 수 있어요.`;
}
function applyFilm(id) {
  const key = filmTarget === 'color' ? 'color' : 'frame';
  const targets = filmTargets();
  if (!targets.length) { toast('적용할 문·창이 없어요'); return; }
  store.checkpoint();
  for (const o of targets) o[key] = id;
  store.emit('change');
  toast(`${filmName(id)} → ${targets.length}곳`);
}
$$('#filmTarget button').forEach(b => b.onclick = () => { filmTarget = b.dataset.ft; renderFilms(); });
$('#filmColor').onchange = e => applyFilm(e.target.value);

// ---------- 속성 패널 ----------
function renderProps(light = false) {
  const el = $('#props'), s = store.selection;
  if (!s) { el.hidden = true; return; }
  const p = store.project;
  if (light && s.type === 'item' && document.activeElement?.closest('#props')) return;
  let html = '';
  const mm = v => Math.round(v * 1000);
  if (s.type === 'multi') {
    const its = store.selectedItems();
    const nLock = its.filter(it => it.locked).length;
    const names = [...new Set(its.map(it => itemName(it)))].slice(0, 6).join(', ');
    html = `<h3>가구 ${its.length}개 선택<button data-x>×</button></h3>
      <p class="info small">${esc(names)}${its.length > 6 ? ' …' : ''}</p>
      <p class="info muted small">고른 가구 중 하나를 끌면 함께 움직여요. 방향키로 함께 미세 이동, Shift+클릭으로 더하거나 빼요.${nLock ? ` (고정된 ${nLock}개는 움직이지 않아요)` : ''}</p>
      <div class="btns">
        <button class="btn small" data-a="mrot">⟳ 함께 90° 돌리기</button>
        <button class="btn small" data-a="dup">함께 복제</button>
        <button class="btn small" data-a="mlock">🔒 모두 고정</button>
        <button class="btn small" data-a="munlock">🔓 고정 해제</button>
        <button class="btn small" data-a="copy">복사 (Ctrl+C)</button>
        <button class="btn small danger" data-a="del">삭제</button>
      </div>`;
  } else if (s.type === 'item') {
    const it = store.item(s.id); if (!it) { el.hidden = true; return; }
    const def = itemDef(it);
    const lk = it.locked ? 'disabled' : '';
    html = `<h3>${it.locked ? '🔒 ' : ''}${esc((it.brand ? it.brand + ' · ' : '') + itemName(it))}<button data-x>×</button></h3>
      <button class="btn small lock ${it.locked ? 'on' : ''}" data-a="lock">${it.locked ? '🔒 고정됨 — 눌러서 고정 해제' : '🔓 이 자리에 고정하기'}</button>
      <div class="fields">
        ${def.custom ? `<label class="full">이름<input type="text" data-n="name" value="${esc(it.name || '')}"></label>
        <label class="full">브랜드<input type="text" data-n="brand" value="${esc(it.brand || '')}" placeholder="예: 한샘, 일룸"></label>` : ''}
        <label>가로 (mm)<input type="number" data-f="w" value="${mm(it.w)}" step="10" ${lk}></label>
        <label>깊이 (mm)<input type="number" data-f="d" value="${mm(it.d)}" step="10" ${lk}></label>
        <label>높이 (mm)<input type="number" data-f="h" value="${mm(it.h)}" step="10" ${lk}></label>
        <label>${def?.ceiling ? '천장 부착' : '바닥에서 띄움 (mm)'}<input type="number" data-f="elev" value="${mm(it.elev || 0)}" step="10" ${def?.ceiling || it.locked ? 'disabled' : ''}></label>
        <label>회전 (°)<input type="number" data-f="rot" value="${Math.round(((it.rot * 180 / Math.PI) % 360 + 360) % 360)}" step="15" ${lk}></label>
        ${it.model ? '' : `<label>색상<input type="color" data-f="color" value="${it.color || '#cccccc'}"></label>`}
        ${def.turn90 ? `<label>계단 폭 (mm)<input type="number" data-f="sw" value="${mm(it.sw || def.sw || .9)}" step="10"></label>
        <label>꺾는 방향<select data-n="turn"><option value="right" ${(it.turn || def.turn) === 'right' ? 'selected' : ''}>오른쪽</option><option value="left" ${(it.turn || def.turn) === 'left' ? 'selected' : ''}>왼쪽</option></select></label>` : ''}
        ${def.stairs ? `<label class="full">난간<select data-n="rail"><option value="right" ${(it.rail || 'right') === 'right' ? 'selected' : ''}>오른쪽</option><option value="left" ${it.rail === 'left' ? 'selected' : ''}>왼쪽</option><option value="none" ${it.rail === 'none' ? 'selected' : ''}>없음</option></select></label>` : ''}
        ${def.custom && !it.model ? `<label class="full">모양<select data-n="b">${SHAPES.map(([k, n]) => `<option value="${k}" ${it.b === k ? 'selected' : ''}>${n}</option>`).join('')}</select></label>` : ''}
        ${def?.light ? `<label class="full">밝기<input type="range" data-f="power" min="0" max="3" step="0.1" value="${it.power ?? 1}"></label>
        <label class="full">빛 색<input type="color" data-f="lightColor" value="${it.lightColor || def.light.color}"></label>` : ''}
      </div>
      <div class="btns">
        <button class="btn small" data-a="rotl" ${lk}>⟲ 90°</button>
        <button class="btn small" data-a="rotr" ${lk}>⟳ 90°</button>
        <button class="btn small" data-a="dup">복제</button>
        ${def.custom || def.ikea ? '<button class="btn small" data-a="saveMy">⭐ 내 가구로 저장</button>' : ''}
        <button class="btn small danger" data-a="del" ${lk}>삭제</button>
      </div>
      ${def.stairs ? '<p class="info muted small">높이 = 오르는 높이. 위층 바닥과 같게 두면 3D 걷기에서 계단으로 올라갈 수 있어요.</p>' : ''}
      ${it.link ? `<p class="info small"><a href="${esc(it.link)}" target="_blank" rel="noopener">제품 페이지 열기 ↗</a></p>` : ''}`;
  } else if (s.type === 'wall') {
    const w = store.wall(s.id); if (!w) { el.hidden = true; return; }
    html = `<h3>벽<button data-x>×</button></h3>
      <div class="fields">
        <label>길이 (mm)<input type="number" data-w="len" value="${mm(wallLength(w))}" step="10"></label>
        <label>두께 (mm)<input type="number" data-w="thickness" value="${mm(w.thickness)}" step="10"></label>
        <label>높이 (mm)<input type="number" data-w="height" value="${mm(w.height || p.wallHeight)}" step="10"></label>
      </div>
      <p class="info muted small">2D에서 벽 끝 동그라미를 끌면 길이·방향을, 벽을 끌면 위치를 바꿀 수 있어요. 벽지는 '마감재' 탭에서.</p>
      <div class="btns">
        <button class="btn small" data-a="split">가운데서 나누기</button>
        <button class="btn small danger" data-a="del">삭제</button>
      </div>`;
  } else if (s.type === 'opening') {
    const o = store.opening(s.id); if (!o) { el.hidden = true; return; }
    html = `<h3>${o.type === 'door' ? '문' : '창문'}<button data-x>×</button></h3>
      <div class="fields">
        <label>폭 (mm)<input type="number" data-o="width" value="${mm(o.width)}" step="10"></label>
        <label>높이 (mm)<input type="number" data-o="height" value="${mm(o.height)}" step="10"></label>
        ${o.type === 'window' ? `<label>창턱 높이 (mm)<input type="number" data-o="sill" value="${mm(o.sill)}" step="10"></label>` : `<label>열린 각도 (°)<input type="number" data-o="open" value="${o.open ?? 80}" min="0" max="120" step="10"></label>`}
        ${o.type === 'door' ? `<label class="full">문짝 필름<select data-film="color">${filmOptions(o.color)}</select></label>` : ''}
        <label class="full">${o.type === 'door' ? '문틀' : '창틀(새시)'} 필름<select data-film="frame">${filmOptions(o.frame)}</select></label>
      </div>
      <div class="btns">
        ${o.type === 'door' ? `<button class="btn small" data-a="toggleDoor">${(o.open ?? 80) > 5 ? '문 닫기' : '문 열기'}</button><button class="btn small" data-a="flip">여는 방향 반전</button><button class="btn small" data-a="hinge">경첩 좌우 바꾸기</button>` : ''}
        <button class="btn small danger" data-a="del">삭제</button>
      </div>`;
  } else if (s.type === 'room') {
    const r = getRooms().roomByLabel(s.id); if (!r) { el.hidden = true; return; }
    const bw = r.bbox.x1 - r.bbox.x0, bh = r.bbox.y1 - r.bbox.y0;
    html = `<h3>공간<button data-x>×</button></h3>
      <div class="fields"><label class="full">이름<input type="text" data-r="name" value="${esc(r.name)}" placeholder="예: 거실"></label></div>
      <p class="info">면적 <b>${r.area.toFixed(2)}㎡</b> (${r.pyeong.toFixed(1)}평)<br>최대 폭 ${mm(bw).toLocaleString()} × ${mm(bh).toLocaleString()} mm</p>
      <div class="btns"><button class="btn small" data-a="finish">바닥재·벽지 바꾸기</button></div>`;
  }
  el.innerHTML = html;
  el.hidden = false;
  bindProps(el, s);
}

function bindProps(el, s) {
  el.querySelector('[data-x]').onclick = () => store.select(null);
  const p = store.project;
  el.querySelectorAll('[data-f]').forEach(inp => inp.onchange = inp.oninput = e => {
    if (e.type === 'input' && inp.type === 'number') return;
    const it = store.item(s.id), f = inp.dataset.f;
    if (e.type === 'change' || inp.type === 'range' || inp.type === 'color') {
      if (!inp._cp) { store.checkpoint(); inp._cp = true; }
      if (f === 'color' || f === 'lightColor') it[f] = inp.value;
      else if (f === 'rot') it.rot = (+inp.value || 0) * Math.PI / 180;
      else if (f === 'power') it.power = +inp.value;
      else it[f] = Math.max(f === 'elev' ? 0 : .02, (+inp.value || 0) / 1000);
      editor.draw(); schedule3d(true); autosave();
    }
  });
  el.querySelectorAll('[data-film]').forEach(sel => sel.onchange = () => {
    const o = store.opening(s.id);
    store.checkpoint();
    if (sel.value) o[sel.dataset.film] = sel.value; else delete o[sel.dataset.film];
    store.emit('change');
  });
  el.querySelectorAll('[data-n]').forEach(inp => inp.onchange = () => {
    const it = store.item(s.id);
    store.checkpoint();
    it[inp.dataset.n] = inp.value;
    store.emit('items');
  });
  el.querySelectorAll('[data-w]').forEach(inp => inp.onchange = () => {
    const w = store.wall(s.id), v = (+inp.value || 0) / 1000;
    if (v <= 0) return;
    store.checkpoint();
    if (inp.dataset.w === 'len') {
      const L = wallLength(w), k = v / L;
      const ends = p.walls.flatMap(o => [o.a, o.b]).filter(q => q !== w.b && dist(q, w.b) < .015);
      w.b.x = w.a.x + (w.b.x - w.a.x) * k; w.b.y = w.a.y + (w.b.y - w.a.y) * k;
      for (const q of ends) { q.x = w.b.x; q.y = w.b.y; }
    } else w[inp.dataset.w] = v;
    store.emit('change');
  });
  el.querySelectorAll('[data-o]').forEach(inp => inp.onchange = () => {
    const o = store.opening(s.id);
    store.checkpoint();
    if (inp.dataset.o === 'open') { o.open = Math.min(120, Math.max(0, +inp.value || 0)); if (o.open > 5) o.lastOpen = o.open; }
    else o[inp.dataset.o] = Math.max(0, (+inp.value || 0) / 1000);
    store.emit('change');
  });
  const rn = el.querySelector('[data-r="name"]');
  if (rn) rn.onchange = () => {
    const r = getRooms().roomByLabel(s.id);
    store.checkpoint(); setRoomStyle(p, r, { name: rn.value.trim() }); store.emit('change');
  };
  el.querySelectorAll('[data-a]').forEach(b => b.onclick = () => action(b.dataset.a, s));
}

function action(a, s) {
  const p = store.project;
  if (s?.type === 'multi') {
    const its = store.selectedItems();
    if (a === 'del') {
      const free = its.filter(it => !it.locked);
      if (!free.length) { toast('🔒 고정된 가구만 골라져 있어요'); return; }
      store.checkpoint();
      p.items = p.items.filter(it => !free.includes(it));
      store.selection = null; store.emit('items');
      toast(`가구 ${free.length}개를 지웠어요${free.length < its.length ? ' (고정된 것은 남겨 둠)' : ''}`);
      return;
    }
    if (a === 'mlock' || a === 'munlock' || a === 'lock') {
      const lockIt = a === 'mlock' || (a === 'lock' && its.some(it => !it.locked));
      store.checkpoint();
      for (const it of its) { if (lockIt) it.locked = true; else delete it.locked; }
      store.emit('items'); toast(lockIt ? `🔒 ${its.length}개를 고정했어요` : `🔓 ${its.length}개 고정을 풀었어요`);
      return;
    }
    if (a === 'mrot') {
      const free = its.filter(it => !it.locked);
      if (!free.length) return;
      store.checkpoint();
      const cx = free.reduce((s2, it) => s2 + it.x, 0) / free.length, cy = free.reduce((s2, it) => s2 + it.y, 0) / free.length;
      for (const it of free) { const rx = it.x - cx, ry = it.y - cy; it.x = cx - ry; it.y = cy + rx; it.rot += Math.PI / 2; }
      store.emit('items');
      return;
    }
    if (a === 'dup') {
      store.checkpoint();
      const copies = its.map(it => { const c = JSON.parse(JSON.stringify(it)); c.id = newId('i'); c.x += .3; c.y += .3; delete c.locked; return c; });
      p.items.push(...copies);
      store.selection = { type: 'multi', ids: copies.map(c => c.id) }; store.emit('items');
      return;
    }
    if (a === 'copy') { copyItems(); return; }
    return;
  }
  if (a === 'copy') { copyItems(); return; }
  if (a === 'lock') {
    const it = store.item(s.id);
    store.checkpoint();
    it.locked = !it.locked;
    if (!it.locked) delete it.locked;
    store.emit('items');
    toast(it.locked ? `🔒 ${itemName(it)}을(를) 고정했어요. 클릭·끌기로 움직이지 않아요.` : `🔓 ${itemName(it)} 고정을 풀었어요`);
    return;
  }
  if (a === 'lockAll' || a === 'unlockAll') {
    const items = store.project.items;
    if (!items.length) { toast('이 층에 가구가 없어요'); return; }
    store.checkpoint();
    for (const it of items) { if (a === 'lockAll') it.locked = true; else delete it.locked; }
    store.emit('items');
    toast(a === 'lockAll' ? `🔒 이 층 가구 ${items.length}개를 모두 고정했어요` : `🔓 이 층 가구 ${items.length}개의 고정을 모두 풀었어요`);
    return;
  }
  if (a === 'del') {
    if (s.type === 'item' && store.item(s.id)?.locked) { toast('🔒 고정된 가구는 지울 수 없어요. 먼저 고정을 풀어 주세요.'); return; }
    store.removeSelected(); return;
  }
  if (a === 'toggleDoor') { toggleDoor(s.id); return; }
  if (a === 'saveMy') { const it = store.item(s.id); saveToMy({ ...it, name: it.name || itemName(it), brand: it.brand || (itemDef(it).ikea ? '이케아' : '') }); return; }
  if (a === 'finish') { openTab('finish'); return; }
  store.checkpoint();
  if ((a === 'rotl' || a === 'rotr') && store.item(s.id)?.locked) return;
  if (a === 'rotl' || a === 'rotr') {
    const it = store.item(s.id), step = a === 'rotr' ? 1 : 3, prev = it.magOff || 0;
    it.magOff = (prev + step) % 4;
    if (!magnet.on || !magnetSnap(it, store.project.walls)) { it.magOff = prev; it.rot += (a === 'rotr' ? 1 : -1) * Math.PI / 2; }
    magnet.last = null;
    store.emit('items');
  }
  if (a === 'dup') {
    const it = store.item(s.id);
    const c = { ...it, id: newId('i'), x: it.x + .3, y: it.y + .3 };
    delete c.locked; // 복제본은 옮길 수 있게
    p.items.push(c); store.selection = { type: 'item', id: c.id }; store.emit('items');
  }
  if (a === 'flip') { const o = store.opening(s.id); o.flip = !o.flip; store.emit('change'); }
  if (a === 'hinge') { const o = store.opening(s.id); o.hinge = o.hinge === 'b' ? 'a' : 'b'; store.emit('change'); }
  if (a === 'split') {
    const w = store.wall(s.id);
    const m = { x: (w.a.x + w.b.x) / 2, y: (w.a.y + w.b.y) / 2 };
    const w2 = { ...w, id: newId('w'), a: { ...m }, b: { ...w.b }, mat: w.mat ? { ...w.mat } : undefined };
    w.b = { ...m };
    for (const o of p.openings.filter(o => o.wallId === w.id)) {
      if (o.t > .5) { o.wallId = w2.id; o.t = o.t * 2 - 1; } else o.t = o.t * 2;
    }
    p.walls.push(w2);
    store.emit('change');
  }
}

// ---------- 분석 ----------
function renderAnalysis() {
  if (!$('[data-panel="analysis"]').classList.contains('on')) return;
  const p = store.project, info = getRooms();
  const rooms = info.rooms;
  const total = rooms.reduce((s, r) => s + r.area, 0);
  const wallLen = p.walls.reduce((s, w) => s + wallLength(w), 0);
  const doors = p.openings.filter(o => o.type === 'door').length;
  const wins = p.openings.filter(o => o.type === 'window');

  // 방별 창 면적·가구 점유
  const winArea = new Map(), occ = new Map();
  for (const o of wins) {
    const w = store.wall(o.wallId); if (!w) continue;
    // 창 위치에서 벽 양쪽으로 조금 떨어진 지점이 어느 방인지 확인
    const L = wallLength(w), nx = -(w.b.y - w.a.y) / L, ny = (w.b.x - w.a.x) / L;
    const cx = w.a.x + (w.b.x - w.a.x) * o.t, cy = w.a.y + (w.b.y - w.a.y) * o.t, off = w.thickness / 2 + .12;
    for (const sgn of [1, -1]) {
      const l = info.labelAt(cx + nx * off * sgn, cy + ny * off * sgn);
      if (l > 0) winArea.set(l, (winArea.get(l) || 0) + o.width * o.height);
    }
  }
  for (const it of p.items) {
    const def = itemDef(it);
    if (def?.ceiling || it.kind.includes('ug') || (it.elev || 0) > .5) continue;
    const l = info.labelAt(it.x, it.y);
    if (l > 0) occ.set(l, (occ.get(l) || 0) + it.w * it.d);
  }

  const notes = [];
  for (const r of rooms) {
    const wr = (winArea.get(r.index) || 0) / r.area;
    const oc = (occ.get(r.index) || 0) / r.area;
    r._wr = wr; r._oc = oc;
    if (r.area >= 4 && wr < .1) notes.push(['warn', `${r.name}: 창 면적이 바닥의 ${(wr * 100).toFixed(0)}% — 채광이 부족할 수 있어요 (권장 10% 이상)`]);
    if (oc > .45) notes.push(['warn', `${r.name}: 가구가 바닥의 ${(oc * 100).toFixed(0)}%를 차지 — 동선이 좁을 수 있어요`]);
  }
  // 가구 겹침·벽 침범 검사
  const polys = p.items.filter(it => { const d = itemDef(it); return !d?.ceiling && !d?.stairs && it.kind !== 'railing' && !it.kind.includes('ug'); }).map(it => ({ it, pts: rectPts(it) }));
  let overlaps = 0;
  for (let i = 0; i < polys.length; i++) for (let j = i + 1; j < polys.length; j++) {
    const A = polys[i], Bp = polys[j];
    const ea = A.it.elev || 0, eb = Bp.it.elev || 0;
    if (ea >= eb + Bp.it.h - .01 || eb >= ea + A.it.h - .01) continue;
    // 의자는 책상·식탁 아래로 넣는 것이 자연스러우므로 제외
    if (/chair/i.test(A.it.kind) || /chair/i.test(Bp.it.kind)) continue;
    if (satOverlap(A.pts, Bp.pts, .01)) { overlaps++; if (overlaps <= 4) notes.push(['warn', `${itemName(A.it)} 와(과) ${itemName(Bp.it)} 이(가) 겹쳐 있어요`]); }
  }
  let inWall = 0;
  for (const { it, pts } of polys) {
    for (const w of p.walls) {
      const wp = wallPts(w);
      if (satOverlap(pts, wp, .015)) { inWall++; if (inWall <= 3) notes.push(['warn', `${itemName(it)} 이(가) 벽을 뚫고 있어요`]); break; }
    }
  }
  // 문이 열리며 쓸고 지나가는 부채꼴 안에 가구가 있으면 경고
  let doorHits = 0;
  for (const o of p.openings) {
    if (o.type !== 'door') continue;
    const w = store.wall(o.wallId); if (!w) continue;
    const L = wallLength(w), half = o.width / 2 / L;
    const dx = (w.b.x - w.a.x) / L, dy = (w.b.y - w.a.y) / L, sd = o.flip ? -1 : 1;
    const nx = -dy * sd, ny = dx * sd, dir = o.hinge === 'b' ? -1 : 1;
    const ht = o.hinge === 'b' ? o.t + half : o.t - half;
    const hx = w.a.x + (w.b.x - w.a.x) * ht + nx * w.thickness / 2, hy = w.a.y + (w.b.y - w.a.y) * ht + ny * w.thickness / 2;
    const blockers = new Set();
    for (const it of p.items) {
      const def = itemDef(it);
      if (def.ceiling || def.b === 'rug' || def.b === 'roundRug' || (it.elev || 0) > 1.9) continue;
      const c = Math.cos(-it.rot), s2 = Math.sin(-it.rot);
      for (const r of [.3, .55, .8, .95]) for (let a = 8; a <= 85; a += 11) {
        const A = a * Math.PI / 180, px = hx + (dx * dir * Math.cos(A) + nx * Math.sin(A)) * o.width * r, py = hy + (dy * dir * Math.cos(A) + ny * Math.sin(A)) * o.width * r;
        const lx = (px - it.x) * c - (py - it.y) * s2, ly = (px - it.x) * s2 + (py - it.y) * c;
        if (Math.abs(lx) < it.w / 2 && Math.abs(ly) < it.d / 2) { blockers.add(itemName(it)); break; }
      }
    }
    if (blockers.size) {
      doorHits++;
      const room = rooms.find(r => r.index === info.labelAt(hx + nx * .4, hy + ny * .4));
      if (doorHits <= 4) notes.push(['warn', `${room ? room.name + ' ' : ''}문이 열릴 때 ${[...blockers].join(', ')}에 걸려요`]);
    }
  }
  if (!notes.length && rooms.length) notes.push(['ok', '눈에 띄는 문제가 없어요.']);

  $('#analysis').innerHTML = `
    <div class="stats">
      <div class="stat"><b>${total.toFixed(1)}㎡</b><span>실내 면적 (${(total / 3.3058).toFixed(1)}평)</span></div>
      <div class="stat"><b>${rooms.length}</b><span>인식된 공간</span></div>
      <div class="stat"><b>${wallLen.toFixed(1)}m</b><span>벽 총 길이</span></div>
      <div class="stat"><b>${doors} / ${wins.length}</b><span>문 / 창문</span></div>
    </div>
    <h4>공간별 면적</h4>
    ${rooms.length ? `<table class="rooms"><tr><th>공간</th><th>면적</th><th>채광</th><th>가구</th></tr>
      ${rooms.map(r => `<tr class="click" data-l="${r.index}"><td>${esc(r.name)}</td><td>${r.area.toFixed(1)}㎡<br><span class="muted">${r.pyeong.toFixed(1)}평</span></td>
        <td>${(r._wr * 100).toFixed(0)}%<div class="bar"><i style="width:${Math.min(100, r._wr * 500)}%"></i></div></td>
        <td>${(r._oc * 100).toFixed(0)}%<div class="bar"><i style="width:${Math.min(100, r._oc * 100)}%"></i></div></td></tr>`).join('')}</table>
      <p class="muted small">채광 = 창 면적 ÷ 바닥 면적, 가구 = 가구가 덮는 바닥 비율. 면적은 벽 안쪽 기준이라 분양 면적과 다를 수 있어요. 공간을 누르면 이름을 바꿀 수 있어요.</p>`
      : '<p class="muted">벽으로 닫힌 공간이 아직 없어요. 벽을 그리거나 도면을 올려 주세요.</p>'}
    <h4>점검 결과</h4>
    <ul class="notes">${notes.map(([c, t]) => `<li class="${c}">${esc(t)}</li>`).join('')}</ul>
    <h4>가구 목록 (${p.items.length})</h4>
    <ul class="notes">${summarizeItems(p.items)}</ul>`;
  $$('#analysis tr[data-l]').forEach(tr => tr.onclick = () => store.select({ type: 'room', id: +tr.dataset.l }));
}

function summarizeItems(items) {
  const m = new Map();
  for (const it of items) { const n = itemName(it) || it.kind; m.set(n, (m.get(n) || 0) + 1); }
  return [...m].map(([n, c]) => `<li>${esc(n)} × ${c}</li>`).join('') || '<li class="muted">아직 없음</li>';
}

function rectPts(it) {
  const c = Math.cos(it.rot), s = Math.sin(it.rot);
  return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([u, v]) => {
    const lx = u * it.w / 2, ly = v * it.d / 2;
    return { x: it.x + lx * c - ly * s, y: it.y + lx * s + ly * c };
  });
}
function wallPts(w) {
  const dx = w.b.x - w.a.x, dy = w.b.y - w.a.y, L = Math.hypot(dx, dy) || 1;
  const nx = -dy / L * w.thickness / 2, ny = dx / L * w.thickness / 2;
  return [{ x: w.a.x + nx, y: w.a.y + ny }, { x: w.b.x + nx, y: w.b.y + ny }, { x: w.b.x - nx, y: w.b.y - ny }, { x: w.a.x - nx, y: w.a.y - ny }];
}
function satOverlap(A, B, tol) {
  for (const P of [A, B]) for (let i = 0; i < 4; i++) {
    const p1 = P[i], p2 = P[(i + 1) % 4];
    const ax = -(p2.y - p1.y), ay = p2.x - p1.x, l = Math.hypot(ax, ay) || 1;
    let a0 = Infinity, a1 = -Infinity, b0 = Infinity, b1 = -Infinity;
    for (const q of A) { const d = (q.x * ax + q.y * ay) / l; a0 = Math.min(a0, d); a1 = Math.max(a1, d); }
    for (const q of B) { const d = (q.x * ax + q.y * ay) / l; b0 = Math.min(b0, d); b1 = Math.max(b1, d); }
    if (a1 - tol <= b0 || b1 - tol <= a0) return false;
  }
  return true;
}

// ---------- 3D 도구 모음 ----------
$$('[data-cam]').forEach(b => b.onclick = () => {
  const m = b.dataset.cam;
  $$('[data-cam]').forEach(x => x.classList.toggle('on', x === b));
  if (m === 'top') { scene.setMode('orbit'); scene.fitView(true); }
  else {
    const wasWalk = scene.mode === 'walk';
    scene.setMode(m);
    if (m === 'orbit' && (wasWalk || scene.orbit.phi < .01)) scene.fitView();
  }
  const walk = m === 'walk';
  $('#walkHelp').hidden = !walk;
  // 터치 화면(휴대폰·태블릿)이면 이동용 조이스틱을 보여 준다
  const touch = matchMedia('(pointer: coarse)').matches || navigator.maxTouchPoints > 0;
  $('#joystick').hidden = !(walk && touch);
  $('#tgCut').disabled = walk;
});
const toggle = (id, fn) => { const b = $(id); b.onclick = () => { b.classList.toggle('on'); fn(b.classList.contains('on')); }; };
toggle('#tgNight', on => scene.setNight(on));
toggle('#tgLights', on => scene.setLights(on));
toggle('#tgCut', on => scene.setCutaway(on));
toggle('#tgLabels', on => { scene.showLabels = on; });
toggle('#tgRoof', on => scene.setShowRoof(on));
$('#tgReal').classList.toggle('on', scene.real);
toggle('#tgReal', on => { scene.setReal(on); toast(on ? '리얼 화질을 켰어요 (반사·부드러운 그림자·구석 그늘)' : '기본 화질로 바꿨어요 (더 가벼워요)'); });

// ---------- 고화질 사진 ----------
$('#btnPhoto').onclick = () => {
  toast('고화질 사진을 만드는 중…');
  setTimeout(() => {
    try {
      const url = scene.hiResShot();
      download(url, `리얼사진_${new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-')}.jpg`);
      toast('고화질 사진을 저장했어요');
    } catch (e) {
      console.error(e);
      toast('사진을 만들지 못했어요. 창을 조금 작게 해서 다시 해 보세요', 4000);
    }
  }, 60);
};
$('#tgDoors').onclick = () => {
  const doors = store.project.openings.filter(o => o.type === 'door');
  if (!doors.length) { toast('이 층에 문이 없어요'); return; }
  const anyOpen = doors.some(o => (o.open ?? 80) > 5);
  store.checkpoint();
  for (const o of doors) setDoor(o, !anyOpen);
  store.emit('door');
  toast(anyOpen ? '이 층의 문을 모두 닫았어요' : '이 층의 문을 모두 열었어요');
};
$('#levelSel3d').onchange = e => switchLevel(e.target.value);

// ---------- 파일 메뉴 ----------
$('#btnMenu').onclick = e => { e.stopPropagation(); $('#menuList').classList.toggle('open'); };
document.addEventListener('click', () => $('#menuList').classList.remove('open'));
$$('#menuList button').forEach(b => b.onclick = () => menu(b.dataset.act));

async function menu(act) {
  $('#menuList').classList.remove('open');
  if (act === 'new') {
    if (store.project.walls.length && !(await ask('새로 만들기', '<p>지금 작업을 지우고 새로 시작할까요? (실행 취소로 되돌릴 수 있어요)</p>'))) return;
    store.load(emptyProject()); editor.fit(); scene._fitted = false;
  }
  if (act === 'sample') { store.load(samplePlan()); editor.fit(); scene.rebuild(); scene.fitView(); toast('예시 도면(약 25평 아파트)을 불러왔어요'); }
  if (act === 'export') {
    const data = JSON.parse(JSON.stringify(store.project));
    const ids = [...new Set(allLevels(store.project).flatMap(L => L.items).map(it => it.model).filter(Boolean))];
    if (ids.length) data.models = await exportModels(ids);
    const blob = new Blob([JSON.stringify(data)], { type: 'application/json' });
    download(URL.createObjectURL(blob), `도면시뮬_${new Date().toISOString().slice(0, 10)}.json`);
  }
  if (act === 'import') $('#fileJson').click();
  if (act === 'send') sendToDevice();
  if (act === 'shot') {
    if (view === '2d') setView('split');
    requestAnimationFrame(() => download(scene.screenshot(), '3D화면.png'));
  }
  if (act === 'plan') download($('#canvas2d').toDataURL('image/png'), '2D도면.png');
  if (act === 'help') showHelp();
}
$('#fileJson').onchange = async e => {
  const f = e.target.files[0]; e.target.value = '';
  if (!f) return;
  try {
    const data = JSON.parse(await f.text());
    if (!Array.isArray(data.walls)) throw new Error('형식 오류');
    if (data.models) { await importModels(data.models); delete data.models; }
    store.load(data); editor.fit(); scene.rebuild(); scene.fitView();
    toast('프로젝트를 열었어요');
  } catch (err) { toast('프로젝트 파일을 읽지 못했어요'); }
};

function download(url, name) {
  const a = document.createElement('a');
  a.href = url; a.download = name; a.click();
}

function showHelp() {
  ask('사용법', `<ol class="help-list">
    <li><b>도면 올리기</b> — 도면 탭에서 이미지(PNG·JPG)를 올리면 벽을 자동으로 찾습니다.</li>
    <li><b>축척 맞추기</b> — 치수선처럼 길이를 아는 두 점을 클릭하고 실제 mm를 입력하세요.</li>
    <li><b>고치기</b> — 벽·문·창문 도구로 빠진 부분을 그리고, 선택 도구로 끌어서 조정합니다.</li>
    <li><b>3D 보기</b> — '둘러보기'는 드래그 회전·휠 확대, '걸어보기'는 WASD로 집 안을 걷습니다.</li>
    <li><b>꾸미기</b> — 가구·가전 탭에서 배치하고, 방이나 벽을 클릭한 뒤 마감재 탭에서 바닥·벽지를 고르세요.</li>
    <li><b>분석</b> — 방별 면적(㎡·평), 채광 비율, 가구 점유율, 가구 겹침을 확인합니다.</li>
    <li><b>문</b> — 3D에서 문을 클릭하면 열리고 닫혀요. 도구 모음의 '문 닫기'로 한꺼번에 닫을 수 있어요.</li>
    <li><b>층·다락</b> — 도면 탭의 '층 추가'로 위층을 만들고 벽을 그리세요. 아래층 벽이 점선으로 보여요. '계단' 가구를 놓으면 3D 걷기에서 올라갈 수 있어요.</li>
    <li><b>풍경</b> — 풍경 탭에서 층수와 창밖(도시·실제 지도·내 사진)을 고릅니다.</li>
  </ol><p class="muted small">단축키: Delete 삭제 · R 회전(Shift+R 15°) · Ctrl+D 복제 · L 고정/해제 · Ctrl+Z/Y 실행 취소/다시 · Esc 그리기 끝내기 · Space+드래그 화면 이동</p>`, { okOnly: true });
}

// ---------- 다른 기기로 보내기 (프로젝트를 압축해 링크 하나에 담기) ----------
// 인터넷에 올린 주소. 이 PC(localhost)에서 만든 링크도 휴대폰에서 열리도록 이 주소를 쓴다
const PUBLIC_URL = 'https://sbancakim-rgb.github.io/floor3d-sim/';
const b64url = buf => { let s = ''; const b = new Uint8Array(buf); for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000)); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); };
const unb64url = str => { const s = atob(str.replace(/-/g, '+').replace(/_/g, '/')); const b = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i); return b; };
async function packProject(withImages) {
  const data = JSON.parse(JSON.stringify(store.project));
  if (!withImages) {
    data.background = null;
    for (const l of data.levels || []) if (l.data) l.data.background = null;
  }
  if (data.env?.photo) { delete data.env.photo; if (data.env.kind === 'photo') data.env.kind = 'basic'; } // 풍경 사진은 너무 커서 뺀다
  const gz = await new Response(new Blob([JSON.stringify(data)]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer();
  return b64url(gz);
}
async function unpackProject(str) {
  const json = await new Response(new Blob([unb64url(str)]).stream().pipeThrough(new DecompressionStream('gzip'))).text();
  return JSON.parse(json);
}
async function sendToDevice() {
  const base = /^(localhost|127\.|\[::1\]|192\.168\.)/.test(location.hostname) ? PUBLIC_URL : location.origin + location.pathname;
  let withImages = false, url = '';
  const make = async () => { url = `${base}#p=${await packProject(withImages)}`; return url; };
  await make();
  const hasBg = !!store.project.background || (store.project.levels || []).some(l => l.data?.background);
  const kb = () => Math.round(url.length / 1024);
  const body = () => `<p>아래 링크를 휴대폰이나 다른 PC로 보내 열면, 지금 작업(모든 층의 벽·문·가구·마감재·풍경 설정)이 그대로 열려요.</p>
    ${hasBg ? `<label class="check"><input type="checkbox" id="shareBg" ${withImages ? 'checked' : ''}> 도면 이미지도 함께 보내기 <span class="muted small">(링크가 길어져 일부 메신저에서 잘릴 수 있어요)</span></label>` : ''}
    <p class="muted small" id="shareInfo">링크 길이 약 ${kb()}KB${kb() > 60 ? ' — 길어서 메신저에 따라 잘릴 수 있어요. 이럴 땐 파일 메뉴의 "프로젝트 파일로 저장"으로 보내세요.' : ''}. 3D 모델 파일(GLB)과 풍경 사진은 빠져요.</p>
    <div class="row wrap-btns">
      <button type="button" class="btn small primary" id="shareCopy">링크 복사</button>
      ${navigator.share ? '<button type="button" class="btn small" id="shareNative">공유하기 (카톡·메일 등)</button>' : ''}
    </div>`;
  const dlgP = ask('다른 기기로 보내기', body(), { okOnly: true });
  const bind = () => {
    $('#shareBg')?.addEventListener('change', async e => { withImages = e.target.checked; await make(); $('#dlgBody').innerHTML = body(); bind(); });
    $('#shareCopy').onclick = async () => {
      try { await navigator.clipboard.writeText(url); toast('링크를 복사했어요. 카톡·메일 등에 붙여 넣어 보내세요'); }
      catch (_) { prompt('아래 링크를 복사하세요', url); }
    };
    const n = $('#shareNative');
    if (n) n.onclick = () => navigator.share({ title: '도면 3D 시뮬레이터 프로젝트', url }).catch(() => {});
  };
  bind();
  await dlgP;
}
// 보내온 링크로 열었을 때
async function openSharedLink() {
  const m = location.hash.match(/^#p=([A-Za-z0-9_-]+)/);
  if (!m) return;
  history.replaceState(null, '', location.pathname + location.search);
  let data;
  try { data = await unpackProject(m[1]); } catch (_) { toast('링크가 잘려서 프로젝트를 열지 못했어요. 파일로 보내 주세요.', 5000); return; }
  if (!Array.isArray(data.walls)) { toast('프로젝트 링크가 올바르지 않아요'); return; }
  const ok = await ask('보내온 프로젝트 열기', `<p>다른 기기에서 보낸 프로젝트를 열까요?</p><p class="muted small">이 기기에 있던 작업은 바뀌어요. 필요하면 취소하고 먼저 '프로젝트 파일로 저장'을 하세요. 열고 나서도 실행 취소(↶)로 되돌릴 수 있어요.</p>`);
  if (!ok) return;
  store.load(data); editor.fit(); scene.rebuild(); scene.rebuildItems(); scene.fitView();
  toast('보내온 프로젝트를 열었어요');
}

// ---------- 대화상자 / 알림 ----------
function ask(title, body, { okOnly = false } = {}) {
  const dlg = $('#dlg');
  $('#dlgTitle').textContent = title;
  $('#dlgBody').innerHTML = body;
  $('#dlgCancel').hidden = okOnly;
  dlg.showModal();
  const inp = $('#dlgInput');
  if (inp) setTimeout(() => inp.focus(), 50);
  return new Promise(res => {
    dlg.onclose = () => {
      if (dlg.returnValue !== 'ok') return res(null);
      const fields = [...$('#dlgBody').querySelectorAll('[data-k]')];
      if (fields.length) return res(Object.fromEntries(fields.map(f => [f.dataset.k, f.type === 'checkbox' || f.type === 'radio' ? f.checked : f.value])));
      res(inp ? inp.value : true);
    };
  });
}

let toastTimer = 0;
function toast(msg, ms = 2600) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), ms);
}

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// ---------- 단축키 ----------
window.addEventListener('keydown', e => {
  if (e.target.matches?.('input, textarea, select') || $('#dlg').open) return;
  const ctrl = e.ctrlKey || e.metaKey;
  if (ctrl && e.key.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? store.redo() : store.undo(); }
  else if (ctrl && e.key.toLowerCase() === 'y') { e.preventDefault(); store.redo(); }
  else if (ctrl && e.key.toLowerCase() === 'd') { e.preventDefault(); if (store.selection?.type === 'item' || store.selection?.type === 'multi') action('dup', store.selection); }
  else if (ctrl && e.key.toLowerCase() === 'c') { if (store.selectedItems().length) { e.preventDefault(); copyItems(); } }
  else if (ctrl && e.key.toLowerCase() === 'v') { if (clip) { e.preventDefault(); pasteItems(); } }
  else if (ctrl && e.key.toLowerCase() === 'a' && view !== '3d') { e.preventDefault(); const ids = store.project.items.map(it => it.id); if (ids.length) store.select(ids.length > 1 ? { type: 'multi', ids } : { type: 'item', id: ids[0] }); }
  else if (/^Arrow/.test(e.key) && store.selectedItems().length && !(scene.mode === 'walk' && view !== '2d')) { e.preventDefault(); nudge(e.key, e.shiftKey ? .1 : .01); }
  else if (e.key.toLowerCase() === 'r' && store.selection?.type === 'multi' && !ctrl) { action('mrot', store.selection); }
  else if (e.key.toLowerCase() === 'l' && store.selection?.type === 'multi' && !ctrl) { action('lock', store.selection); }
  else if (e.key === 'Escape' && store.selection) { store.select(null); }
  else if ((e.key === 'PageUp' || e.key === 'PageDown') && scene.mode === 'walk' && view !== '2d') { e.preventDefault(); walkToLevel(e.key === 'PageUp' ? 1 : -1); }
  else if (e.key === 'Delete' || e.key === 'Backspace') { if (store.selection && store.selection.type !== 'room') { e.preventDefault(); action('del', store.selection); } }
  else if (e.key.toLowerCase() === 'l' && store.selection?.type === 'item' && !ctrl) { action('lock', store.selection); }
  else if (e.key.toLowerCase() === 'r' && store.selection?.type === 'item' && store.item(store.selection.id)?.locked) { toast('🔒 고정된 가구는 돌릴 수 없어요'); }
  else if (e.key.toLowerCase() === 'r' && store.selection?.type === 'item' && scene.mode !== 'walk') {
    const it = store.item(store.selection.id);
    store.checkpoint();
    // 벽에 붙어 있으면 '어느 면을 벽에 댈지'를 바꾸고 다시 붙인다
    const prev = it.magOff || 0;
    if (!e.shiftKey && magnet.on) {
      it.magOff = (prev + 1) % 4;
      if (!magnetSnap(it, store.project.walls)) { it.magOff = prev; it.rot += Math.PI / 2; }
      magnet.last = null;
    } else it.rot += (e.shiftKey ? 15 : 90) * Math.PI / 180;
    store.emit('items');
  }
});
$('#btnUndo').onclick = () => store.undo();
$('#btnRedo').onclick = () => store.redo();

// ---------- PWA ----------
let deferredPrompt = null;
const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
addEventListener('beforeinstallprompt', e => { e.preventDefault(); deferredPrompt = e; if (!standalone) $('#btnInstall').hidden = false; });
$('#btnInstall').onclick = async () => {
  if (deferredPrompt) { deferredPrompt.prompt(); deferredPrompt = null; $('#btnInstall').hidden = true; }
};
const iOS = /iPad|iPhone|iPod/.test(navigator.userAgent);
if (iOS && !standalone) {
  $('#btnInstall').hidden = false;
  $('#btnInstall').onclick = () => ask('홈 화면에 추가', '<p>Safari 아래쪽의 <b>공유 버튼</b> → <b>홈 화면에 추가</b>를 누르면 앱처럼 설치됩니다.</p>', { okOnly: true });
}

// ---------- 층 ----------
function renderLevels() {
  const p = store.project;
  const levels = allLevels(p);
  $('#levelChips').innerHTML = levels.map(L => `<button data-l="${L.level.id}" class="${L.active ? 'on' : ''}">${esc(L.level.name)}</button>`).join('');
  $$('#levelChips button').forEach(b => b.onclick = () => switchLevel(b.dataset.l));
  $('#levelSel3d').innerHTML = levels.map(L => `<option value="${L.level.id}" ${L.active ? 'selected' : ''}>${esc(L.level.name)}</option>`).join('');
  $('#levelSel3d').hidden = levels.length < 2;
  // 바로 아래층을 흐리게 보여 주기
  const i = levels.findIndex(L => L.active);
  editor.ghost = i > 0 ? [{ walls: levels[i - 1].walls, items: levels[i - 1].items }] : [];
  $('#levelMoveRow').hidden = levels.length < 2;
  renderLevelInfo();
  const roofLv = levels.some(L => L.level.roof && L.level.roof.type !== 'none');
  $('#tgRoof').hidden = !roofLv;
  renderRoof();
  syncDoorButton();
}
function syncDoorButton() {
  const doors = store.project.openings.filter(o => o.type === 'door');
  $('#tgDoors').textContent = doors.some(o => (o.open ?? 80) > 5) || !doors.length ? '🚪 문 닫기' : '🚪 문 열기';
}

function switchLevel(id) {
  if (id === store.project.activeLevel) return;
  store.switchLevel(id);
  const lv = activeLevel(store.project);
  scene.orbit.target.y = lv.elevation || 0;
  if (scene.mode === 'walk') scene.setMode('walk');
  toast(`${lv.name}을(를) 편집합니다`);
}

$('#btnAddLevel').onclick = async () => {
  const p = store.project, levels = allLevels(p);
  const top = levels[levels.length - 1];
  const elev = Math.round((top.elevation + top.height + .2) * 1000);
  const isAttic = levels.length >= 1;
  const v = await ask('층 추가', `<div class="dlg-grid">
    <label class="full">이름<input data-k="name" value="${levels.length === 1 ? '다락' : (levels.length + 1) + '층'}"></label>
    <label>바닥 높이 (mm, 1층 바닥 기준)<input type="number" data-k="elev" value="${elev}" step="10"></label>
    <label>벽 높이 (mm)<input type="number" data-k="height" value="${isAttic ? 1500 : 2400}" step="10"></label>
    <label>지붕<select data-k="roof"><option value="gable" ${isAttic ? 'selected' : ''}>박공(양쪽 경사)</option><option value="shed">외쪽(한쪽 경사)</option><option value="none" ${isAttic ? '' : 'selected'}>없음(평평한 천장)</option></select></label>
    <label>지붕 경사 (°)<input type="number" data-k="pitch" value="35" min="10" max="60"></label>
    <label>용마루 방향<select data-k="axis"><option value="x">가로(좌우)</option><option value="y">세로(위아래)</option></select></label>
    <label class="check full"><input type="checkbox" data-k="copy" checked> 아래층 벽을 그대로 복사해서 시작</label>
  </div><p class="muted small">다락은 벽을 낮게(예: 1.2~1.5m) 두고 박공지붕을 얹으면 경사 천장이 됩니다. 벽은 2D에서 자유롭게 고치세요.</p>`);
  if (!v) return;
  store.checkpoint();
  const id = newId('L');
  const h = Math.min(6, Math.max(.6, (+v.height || 2400) / 1000));
  const data = { walls: [], openings: [], items: [], roomStyles: {} };
  if (v.copy) data.walls = top.walls.map(w => ({ ...w, id: newId('w'), a: { ...w.a }, b: { ...w.b }, height: h, mat: w.mat ? { ...w.mat } : undefined }));
  p.levels.push({ id, name: (v.name || '새 층').trim(), elevation: (+v.elev || elev) / 1000, height: h,
    roof: v.roof !== 'none' ? { type: v.roof, pitch: +v.pitch || 35, axis: v.axis || 'x', low: 'min' } : null, data });
  switchLevel(id);
  toast('새 층을 만들었어요. 아래층 벽이 점선으로 보여요. 계단은 아래층에 놓으세요.', 4000);
};

$('#btnLevelSet').onclick = async () => {
  const p = store.project, lv = activeLevel(p);
  const r = lv.roof || {};
  const v = await ask(`${lv.name} 설정`, `<div class="dlg-grid">
    <label class="full">이름<input data-k="name" value="${esc(lv.name)}"></label>
    <label>바닥 높이 (mm)<input type="number" data-k="elev" value="${Math.round((lv.elevation || 0) * 1000)}" step="10"></label>
    <label>벽 높이 (mm)<input type="number" data-k="height" value="${Math.round(p.wallHeight * 1000)}" step="10"></label>
    <label>지붕<select data-k="roof"><option value="none">없음(평평한 천장)</option><option value="gable" ${r.type === 'gable' ? 'selected' : ''}>박공(양쪽 경사)</option><option value="shed" ${r.type === 'shed' ? 'selected' : ''}>외쪽(한쪽 경사)</option></select></label>
    <label>지붕 경사 (°)<input type="number" data-k="pitch" value="${r.pitch || 35}" min="10" max="60"></label>
    <label>용마루 방향<select data-k="axis"><option value="x">가로(좌우)</option><option value="y" ${r.axis === 'y' ? 'selected' : ''}>세로(위아래)</option></select></label>
    <label>가로로 옮기기 (mm, +오른쪽)<input type="number" data-k="mx" value="0" step="10"></label>
    <label>세로로 옮기기 (mm, +아래쪽)<input type="number" data-k="my" value="0" step="10"></label>
    ${p.levels.length > 1 ? '<label class="check full"><input type="checkbox" data-k="del"> 이 층 삭제 (벽·가구 포함)</label>' : ''}
  </div>`);
  if (!v) return;
  store.checkpoint();
  if (v.del) {
    const rest = p.levels.filter(l => l.id !== lv.id);
    const next = rest[0];
    store.switchLevel(next.id);
    p.levels = p.levels.filter(l => l.id !== lv.id);
    store.emit('load');
    toast(`${lv.name}을(를) 삭제했어요`);
    return;
  }
  lv.name = (v.name || lv.name).trim();
  const oldElev = lv.elevation || 0, newElev = (+v.elev || 0) / 1000;
  // 바닥 높이를 바꾸면 이 층으로 올라오던 계단 높이도 같이 맞춘다
  if (Math.abs(newElev - oldElev) > .001) {
    for (const L of allLevels(p)) for (const it of L.items) {
      if (!itemDef(it).stairs || L.level.id === lv.id) continue;
      if (Math.abs(L.elevation + (it.elev || 0) + it.h - oldElev) < .4) it.h = Math.max(.3, newElev - L.elevation - (it.elev || 0));
    }
  }
  lv.elevation = newElev;
  // 숫자로 옮기기
  const mx = (+v.mx || 0) / 1000, my = (+v.my || 0) / 1000;
  if (mx || my) {
    for (const w of p.walls) for (const q of [w.a, w.b]) { q.x += mx; q.y += my; }
    for (const it of p.items) { it.x += mx; it.y += my; }
    if (p.background) { p.background.x += mx; p.background.y += my; }
    const st = {};
    for (const [k, val] of Object.entries(p.roomStyles || {})) { const [x, y] = k.split(',').map(Number); st[`${(x + mx).toFixed(2)},${(y + my).toFixed(2)}`] = val; }
    p.roomStyles = st;
  }
  const h = Math.min(6, Math.max(.6, (+v.height || 2400) / 1000));
  if (Math.abs(h - p.wallHeight) > .001) { p.wallHeight = h; for (const w of p.walls) w.height = h; }
  lv.height = h;
  lv.roof = v.roof !== 'none' ? { ...r, type: v.roof, pitch: +v.pitch || 35, axis: v.axis || 'x' } : null;
  store.emit('load');
};

// ---------- 계단 연결 확인 ----------
// 각 계단의 꼭대기 출구(끝에서 35cm 더 나간 곳)가 위층의 방 안에 있는지 본다
function stairLinks() {
  const p = store.project, levels = allLevels(p), out = [];
  for (const L of levels) for (const it of L.items) {
    const def = itemDef(it);
    if (!def.stairs) continue;
    const top = L.elevation + (it.elev || 0) + it.h;
    const U = levels.find(u => u.elevation > L.elevation + .5 && Math.abs(u.elevation - top) < .4);
    const name = `${L.level.name} ${itemName(it)}`;
    if (!U) { out.push({ ok: false, text: `${name}: 꼭대기(${Math.round(top * 1000).toLocaleString()}mm)에 맞는 위층 바닥이 없어요. 계단 높이나 위층 바닥 높이를 맞추세요.` }); continue; }
    let ex = 0, ez = -it.d / 2 - .35;
    if (def.turn90) {
      const G = turnStairGeom({ ...def, ...it });
      const [x1, z1] = G.pointAt(G.Lt), [x0, z0] = G.pointAt(G.Lt - .1);
      const l = Math.hypot(x1 - x0, z1 - z0) || 1;
      ex = x1 + (x1 - x0) / l * .35; ez = z1 + (z1 - z0) / l * .35;
    }
    const c = Math.cos(it.rot), s = Math.sin(it.rot);
    const wx = it.x + ex * c - ez * s, wy = it.y + ex * s + ez * c;
    const info = U.active ? getRooms() : detectRooms({ walls: U.walls, roomStyles: U.roomStyles });
    const ok = info.labelAt(wx, wy) > 0;
    out.push({ ok, text: ok ? `${name} → ${U.level.name} 방으로 이어져요` : `${name}의 출구가 ${U.level.name}의 방 밖이에요. 위층을 골라 '이 층 옮기기'로 맞추세요.` });
  }
  return out;
}
function renderLevelInfo() {
  const levels = store.project.levels || [];
  if (levels.length < 2) { $('#levelInfo').innerHTML = ''; return; }
  const links = stairLinks();
  $('#levelInfo').innerHTML = links.length
    ? links.map(l => `<li class="${l.ok ? 'ok' : 'warn'}">${l.ok ? '✓' : '⚠'} ${esc(l.text)}</li>`).join('')
    : '<li class="warn">⚠ 아직 층을 잇는 계단이 없어요. 아래층에서 가구 → 계단을 놓으세요.</li>';
}

// ---------- 방향키 미세 이동 · 복사 · 붙여넣기 ----------
let lastNudge = 0;
function nudge(key, step) {
  const its = store.selectedItems().filter(it => !it.locked);
  if (!its.length) { toast('🔒 고정된 가구는 움직이지 않아요'); return; }
  if (Date.now() - lastNudge > 900) store.checkpoint(); // 연달아 누르면 한 번에 되돌리기
  lastNudge = Date.now();
  const dx = key === 'ArrowLeft' ? -step : key === 'ArrowRight' ? step : 0;
  const dy = key === 'ArrowUp' ? -step : key === 'ArrowDown' ? step : 0;
  for (const it of its) { it.x += dx; it.y += dy; }
  store.emit('items');
}
let clip = null; // { level, items }
function copyItems() {
  const its = store.selectedItems();
  if (!its.length) return;
  clip = { level: store.project.activeLevel, items: JSON.parse(JSON.stringify(its)) };
  toast(`가구 ${its.length}개를 복사했어요. Ctrl+V로 붙여 넣어요 (다른 층에서도 돼요)`);
}
function pasteItems() {
  const p = store.project, same = clip.level === p.activeLevel;
  store.checkpoint();
  const copies = clip.items.map(it => { const c = JSON.parse(JSON.stringify(it)); c.id = newId('i'); if (same) { c.x += .3; c.y += .3; } delete c.locked; return c; });
  p.items.push(...copies);
  store.selection = copies.length > 1 ? { type: 'multi', ids: copies.map(c => c.id) } : { type: 'item', id: copies[0].id };
  store.emit('items');
  toast(same ? `가구 ${copies.length}개를 붙여 넣었어요` : `가구 ${copies.length}개를 같은 위치에 붙여 넣었어요 (${activeLevel(p).name})`);
}

// ---------- 배치안 (가구 배치를 저장해 두고 바꿔 보기) ----------
function renderLayouts() {
  const L = store.project.layouts || [];
  $('#layoutSel').innerHTML = L.length ? L.map(l => `<option value="${l.id}">${esc(l.name)} · 가구 ${l.count}개</option>`).join('') : '<option value="">저장한 배치안이 없어요</option>';
  $('#btnLayoutLoad').disabled = $('#btnLayoutDel').disabled = !L.length;
}
$('#btnLayoutSave').onclick = async () => {
  const p = store.project;
  const name = await ask('배치안 저장', `<p>지금 모든 층의 가구 배치를 저장해요. 나중에 불러와 바꿔 볼 수 있어요.</p><input id="dlgInput" value="배치안 ${(p.layouts?.length || 0) + 1}">`);
  if (!name) return;
  const levels = {};
  let count = 0;
  for (const Lv of allLevels(p)) { levels[Lv.level.id] = JSON.parse(JSON.stringify(Lv.items)); count += Lv.items.length; }
  store.checkpoint();
  p.layouts = [...(p.layouts || []), { id: newId('lay'), name: name.trim() || '배치안', at: Date.now(), count, levels }];
  store.emit('change'); renderLayouts();
  $('#layoutSel').value = p.layouts.at(-1).id;
  toast(`'${name}'으로 저장했어요`);
};
$('#btnLayoutLoad').onclick = async () => {
  const p = store.project, lay = (p.layouts || []).find(l => l.id === $('#layoutSel').value);
  if (!lay) return;
  if (!(await ask('배치안 불러오기', `<p>'${esc(lay.name)}'으로 가구 배치를 바꿀까요? 지금 배치는 실행 취소(Ctrl+Z)로 되돌릴 수 있어요. 지금 배치를 남기려면 먼저 '지금 배치 저장'을 누르세요.</p>`))) return;
  store.checkpoint();
  for (const lv of p.levels) {
    const items = JSON.parse(JSON.stringify(lay.levels[lv.id] || []));
    if (lv.id === p.activeLevel) p.items = items;
    else { lv.data = lv.data || { walls: [], openings: [], items: [], roomStyles: {} }; lv.data.items = items; }
  }
  store.selection = null;
  store.emit('load');
  toast(`'${lay.name}' 배치를 불러왔어요`);
};
$('#btnLayoutDel').onclick = async () => {
  const p = store.project, lay = (p.layouts || []).find(l => l.id === $('#layoutSel').value);
  if (!lay || !(await ask('배치안 삭제', `<p>'${esc(lay.name)}' 배치안을 지울까요?</p>`))) return;
  store.checkpoint();
  p.layouts = p.layouts.filter(l => l !== lay);
  store.emit('change'); renderLayouts();
};

// ---------- 다른 동으로 옮기기 (실제 지도) ----------
function insidePoly(pts, x, z) {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const a = pts[i], c = pts[j];
    if ((a[1] > z) !== (c[1] > z) && x < (c[0] - a[0]) * (z - a[1]) / (c[1] - a[1]) + a[0]) inside = !inside;
  }
  return inside;
}
async function pickBuilding(b) {
  const e = store.project.env;
  if (!e || e.kind !== 'map' || !e.map || b.index < 0) {
    toast("다른 동으로 옮기려면 '풍경' 탭에서 '실제 지도'로 주소를 불러와 주세요", 4000);
    return;
  }
  const rec = e.map.buildings[b.index];
  if (!rec) return;
  scene.env.flash(b.mesh);
  const h = rec[0], maxF = Math.max(1, Math.floor(h / 2.9));
  const v = await ask('이 동으로 옮기기', `<p>클릭한 건물(높이 약 ${Math.round(h)}m, 약 ${maxF}층)로 우리 집을 옮길까요?<br><span class="muted small">창밖 풍경이 그 동의 위치·층에서 보는 모습으로 바뀌어요. 높이 정보가 없는 건물은 추정값이에요.</span></p>
    <div class="dlg-grid"><label>몇 층에서 볼까요?<input type="number" data-k="floor" min="1" max="${Math.max(maxF, 99)}" value="${Math.min(e.floor || 1, maxF)}"></label>
    <label class="check"><input type="checkbox" data-k="align" checked> 집 방향을 그 동의 긴 변에 맞추기</label></div>`);
  if (!v) return;
  const pts = [];
  for (let i = 1; i < rec.length; i += 2) pts.push([rec[i], rec[i + 1]]);
  // 지도 윤곽은 끝점이 시작점과 같으므로 한 번만 센다
  if (pts.length > 3 && pts[0][0] === pts.at(-1)[0] && pts[0][1] === pts.at(-1)[1]) pts.pop();
  // 새 기준점: 건물 꼭짓점 평균(안에 있으면), 아니면 클릭한 벽에서 건물 안쪽으로 2m
  let ox = pts.reduce((s2, q) => s2 + q[0], 0) / pts.length, oz = pts.reduce((s2, q) => s2 + q[1], 0) / pts.length;
  if (!insidePoly(pts, ox, oz)) {
    const hp = scene.env.toMapLocal(b.point);
    const dx = ox - hp.x, dz = oz - hp.z, l = Math.hypot(dx, dz) || 1;
    ox = hp.x + dx / l * 2; oz = hp.z + dz / l * 2;
  }
  store.checkpoint();
  const m = e.map;
  const lat = m.lat - oz / M_PER_DEG_LAT, lon = m.lon + ox / lonM(m.lat);
  const moved = m.buildings.map(r => { const o = [r[0]]; for (let i = 1; i < r.length; i += 2) o.push(Math.round((r[i] - ox) * 10) / 10, Math.round((r[i + 1] - oz) * 10) / 10); return o; });
  e.map = { ...m, lat, lon, buildings: moved, label: `${(m.label || '').split(' (')[0]} (옮긴 동)` };
  e.floor = Math.max(1, Math.round(+v.floor || 1));
  if (v.align) {
    // 가장 긴 변의 방향을 도면의 긴 쪽에 맞춘다
    let best = null;
    for (let i = 0; i < pts.length; i++) { const a = pts[i], c = pts[(i + 1) % pts.length]; const L = Math.hypot(c[0] - a[0], c[1] - a[1]); if (!best || L > best.L) best = { L, ang: Math.atan2(c[1] - a[1], c[0] - a[0]) }; }
    const bd = scene.bounds, planWide = (bd.maxX - bd.minX) >= (bd.maxY - bd.minY);
    let deg = -best.ang * 180 / Math.PI + (planWide ? 0 : 90);
    deg = ((deg + 540) % 360) - 180;
    if (deg > 90) deg -= 180; if (deg < -90) deg += 180; // 가까운 쪽으로
    e.north = Math.round(deg);
  }
  renderEnv(); envChanged(); schedule3d(false);
  toast(`이 동 ${e.floor}층으로 옮겼어요. 방향이 반대면 풍경 탭의 '반대로(180°)'를 누르세요.`, 5000);
  // 옮긴 곳 둘레 건물을 새로 받아 빈 곳을 채운다 (실패해도 그대로 사용)
  try {
    const fresh = await fetchBuildings(lat, lon);
    if (fresh.length && store.project.env?.map?.lat === lat) { store.project.env.map.buildings = fresh; envChanged(); }
  } catch (_) { /* 기존 건물 유지 */ }
}
$('#btnNorth90').onclick = () => { const e = envCfg(); e.north = (((e.north || 0) + 90 + 540) % 360) - 180; renderEnv(); envChanged(); };
$('#btnNorth180').onclick = () => { const e = envCfg(); e.north = (((e.north || 0) + 180 + 540) % 360) - 180; renderEnv(); envChanged(); };

// ---------- 층 옮기기 ----------
$('#btnLevelMove').onclick = () => {
  if (view === '3d') setView('2d');
  $$('.tools button').forEach(b => b.classList.remove('on'));
  editor.setTool('moveLevel');
  toast('끌어서 이 층을 옮기세요. 점선(아래층) 벽 모서리에 맞춰집니다. 다 되면 Esc', 4500);
};

// ---------- 벽 자석 ----------
function syncMagnet() {
  $('#btnMagnet').classList.toggle('on', magnet.on);
  $('#btnMagnet').textContent = magnet.on ? '🧲 벽 자석 켜짐' : '🧲 벽 자석 꺼짐';
  $('#tgMagnet').classList.toggle('on', magnet.on);
}
const toggleMagnet = () => {
  magnet.set(!magnet.on); syncMagnet();
  toast(magnet.on ? '벽 자석을 켰어요. 가구를 벽 가까이 끌면 벽면에 붙어요 (Shift: 잠시 끄기, R: 붙는 면 바꾸기)' : '벽 자석을 껐어요', 3500);
};
$('#btnMagnet').onclick = toggleMagnet;
$('#btnLockAll').onclick = () => action('lockAll', null);
$('#btnUnlockAll').onclick = () => action('unlockAll', null);
$('#tgMagnet').onclick = toggleMagnet;
syncMagnet();

// ---------- 걸어보기 층 이동 ----------
function walkToLevel(dir) {
  const infos = scene.levelsInfo;
  if (infos.length < 2) return;
  const cur = infos.findIndex(li => li.L.level.id === scene.walkLevelId());
  const next = infos[cur + dir];
  if (!next) { toast(dir > 0 ? '가장 위층이에요' : '가장 아래층이에요'); return; }
  const w = scene.walk;
  if (!(next.info.labelAt?.(w.x, w.z) > 0)) {
    const big = next.info.rooms[0];
    if (big) { w.x = big.center.x; w.z = big.center.y; }
  }
  w.y = next.L.elevation;
  toast(`${next.L.level.name}(으)로 이동했어요`);
}
setInterval(() => {
  if (scene.mode !== 'walk' || !scene.active) return;
  const id = scene.walkLevelId();
  const lv = (store.project.levels || []).find(l => l.id === id);
  const el = $('#walkLevel');
  if (el) el.textContent = lv && store.project.levels.length > 1 ? `· 지금 ${lv.name}` : '';
}, 400);

// ---------- 지붕·천장 각도 (지금 층) ----------
function renderRoof() {
  const p = store.project, lv = activeLevel(p), r = lv.roof;
  const type = r?.type || 'none';
  $('#roofType').value = type;
  $('#roofCtl').hidden = type === 'none';
  if (type === 'none') return;
  $('#roofPitch').value = r.pitch ?? 35;
  $('#roofPitchVal').textContent = `${r.pitch ?? 35}°`;
  $('#roofAxis').value = r.axis || 'x';
  $('#roofLow').value = r.low || 'min';
  $('#roofLowWrap').hidden = type !== 'shed';
  const ax = r.axis || 'x';
  $('#roofLow').options[0].text = ax === 'x' ? '위쪽' : '왼쪽';
  $('#roofLow').options[1].text = ax === 'x' ? '아래쪽' : '오른쪽';
  const L = allLevels(p).find(x => x.active);
  if (L.walls.length) {
    const rf = roofShape(L);
    $('#roofInfo').textContent = `벽(처마) 높이 ${(rf.eave * 1000).toFixed(0)}mm → 천장 가장 높은 곳 약 ${(rf.ridge * 1000).toFixed(0)}mm. 벽 높이는 위 '천장 높이' 칸에서 바꿔요.`;
  } else $('#roofInfo').textContent = '벽을 그리면 그 둘레에 맞춰 지붕이 얹혀요.';
}
function roofEdit(fn, checkpoint = true) {
  const lv = activeLevel(store.project);
  if (checkpoint) store.checkpoint();
  lv.roof = lv.roof || { type: 'gable', pitch: 35, axis: 'x', low: 'min' };
  fn(lv.roof);
  if (lv.roof.type === 'none') lv.roof = null;
  renderLevels();
  schedule3d(false);
  autosave();
}
$('#roofType').onchange = e => {
  roofEdit(r => { r.type = e.target.value; });
  if (e.target.value !== 'none') { if (view === '2d') setView('split'); toast('천장 각도 슬라이더로 기울기를 조절하세요'); }
};
$('#roofPitch').onpointerdown = () => store.checkpoint();
$('#roofPitch').oninput = e => roofEdit(r => { r.pitch = +e.target.value; }, false);
$('#roofAxis').onchange = e => roofEdit(r => { r.axis = e.target.value; });
$('#roofLow').onchange = e => roofEdit(r => { r.low = e.target.value; });

// ---------- 문 열고 닫기 ----------
function setDoor(o, open) {
  if (open) o.open = o.lastOpen || 80;
  else { if ((o.open ?? 80) > 5) o.lastOpen = o.open ?? 80; o.open = 0; }
  scene.setDoorAngle(o.id, o.open);
}
function toggleDoor(id) {
  const o = store.opening(id);
  if (!o) return;
  store.checkpoint();
  setDoor(o, (o.open ?? 80) <= 5);
  if (scene.mode !== 'walk') store.selection = { type: 'opening', id };
  store.emit('door');
}

// ---------- 창밖 풍경 ----------
function envCfg() {
  const p = store.project;
  if (!p.env) p.env = { floor: 1, kind: 'basic', north: 0 };
  return p.env;
}
function renderEnv() {
  const e = store.project.env || {};
  const kind = e.kind || 'basic';
  $('#envFloor').value = e.floor || 1;
  $$('#envKinds button').forEach(b => b.classList.toggle('on', b.dataset.env === kind));
  $('#envMapBox').hidden = kind !== 'map';
  $('#envPhotoBox').hidden = kind !== 'photo';
  $('#envNorth').value = e.north || 0;
  $('#envPhotoDir').value = e.photoDir || 0;
  $('#envPhotoMode').value = e.photoMode || 'all';
  if (e.map?.label) $('#envMapInfo').textContent = `📍 ${e.map.label} — 주변 건물 ${e.map.buildings?.length || 0}채`;
  $('#envAttrib').innerHTML = kind === 'map' ? '지도·건물 데이터 © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> 기여자' : '';
}
function envChanged(save = true) {
  scene.env.update({ bounds: scene.bounds, env: store.project.env });
  if (save) autosave();
}
$('#envFloor').onchange = e => { envCfg().floor = Math.max(1, Math.min(99, +e.target.value || 1)); envChanged(); schedule3d(false); };
$$('#envKinds button').forEach(b => b.onclick = () => {
  envCfg().kind = b.dataset.env;
  renderEnv(); envChanged();
  if (b.dataset.env === 'map' && !store.project.env.map) toast('주소를 입력하고 주변 건물을 불러오세요');
  if (b.dataset.env === 'photo' && !store.project.env.photo) toast('창밖 사진이나 360° 파노라마를 올려 주세요');
  if (view === '2d') setView('split');
});
$('#envNorth').oninput = e => { envCfg().north = +e.target.value; envChanged(false); };
$('#envNorth').onchange = () => autosave();
$('#envPhotoDir').oninput = e => { envCfg().photoDir = +e.target.value; envChanged(false); };
$('#envPhotoDir').onchange = () => autosave();
$('#envPhotoMode').onchange = e => { envCfg().photoMode = e.target.value; envChanged(); };
$('#btnEnvSearch').onclick = async () => {
  const q = $('#envAddr').value.trim();
  if (!q) { toast('주소나 단지 이름을 입력하세요'); return; }
  const btn = $('#btnEnvSearch');
  btn.disabled = true; btn.textContent = '찾는 중…';
  try {
    const loc = await geocode(q);
    if (!loc) { toast('위치를 찾지 못했어요. 도로명 주소나 단지 이름으로 다시 해 보세요.'); return; }
    btn.textContent = '주변 건물 불러오는 중… (최대 1분)';
    const buildings = await fetchBuildings(loc.lat, loc.lon);
    const e = envCfg();
    e.kind = 'map';
    e.map = { lat: loc.lat, lon: loc.lon, label: loc.label, buildings };
    renderEnv(); envChanged();
    toast(`주변 건물 ${buildings.length}채를 불러왔어요. '북쪽 방향'으로 도면 방향을 맞추세요.`, 4500);
  } catch (err) {
    toast('지도 서비스에 연결하지 못했어요. 인터넷 연결을 확인하거나 잠시 뒤 다시 해 보세요.');
  } finally {
    btn.disabled = false; btn.textContent = '찾아서 주변 건물 불러오기';
  }
};
// 풍경 사진은 저장 용량을 위해 줄여서 보관
function shrinkImage(img, max = 3072) {
  const s = Math.min(1, max / Math.max(img.naturalWidth || img.width, img.naturalHeight || img.height));
  const c = document.createElement('canvas');
  c.width = Math.round((img.naturalWidth || img.width) * s); c.height = Math.round((img.naturalHeight || img.height) * s);
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', .85);
}
function setEnvPhoto(src) {
  const e = envCfg();
  e.kind = 'photo'; e.photo = src;
  renderEnv(); envChanged();
  if (view === '2d') setView('split');
}
$('#envPhotoFile').onchange = async e => {
  const f = e.target.files[0]; e.target.value = '';
  if (!f) return;
  const url = URL.createObjectURL(f);
  const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url; }).catch(() => null);
  if (!img) { toast('사진을 읽지 못했어요'); return; }
  setEnvPhoto(shrinkImage(img));
  const pano = Math.abs(img.naturalWidth / img.naturalHeight - 2) < .2;
  toast(pano ? '360° 파노라마로 하늘 전체에 입혔어요' : '사진을 창밖 둘레에 붙였어요. 방향 슬라이더로 맞춰 보세요.', 4000);
};
$('#btnEnvUrl').onclick = async () => {
  const u = $('#envUrl').value.trim();
  if (!/^https?:\/\//.test(u)) { toast('https:// 로 시작하는 사진 주소를 넣어 주세요'); return; }
  const img = await new Promise(res => { const i = new Image(); i.crossOrigin = 'anonymous'; i.onload = () => res(i); i.onerror = () => res(null); i.src = u; });
  let src = null;
  try { if (img) src = shrinkImage(img); } catch (_) { src = null; }
  if (!src) { toast('그 사이트가 다른 곳에서 사진을 쓰지 못하게 막아 두었어요. 사진을 내려받아 "사진 올리기"로 올려 주세요.', 5000); return; }
  setEnvPhoto(src);
  toast('웹 사진을 창밖 풍경으로 붙였어요');
};

// ---------- 이케아·직접 만든 가구·3D 모델 ----------
const IKEA_WORDS = [[/bookcase|shelving-unit|shelf/, 'bookshelf'], [/kallax|cube/, 'cubeShelf'], [/chest|drawer|dresser/, 'dresser'], [/wardrobe|pax/, 'wardrobe'],
  [/corner-sofa|chaise/, 'sofaL'], [/sofa|armchair|couch/, 'sofa'], [/bed-frame|bed/, 'bed'], [/desk/, 'desk'], [/dining|table/, 'diningTable'],
  [/coffee|side-table/, 'coffeeTable'], [/office-chair|swivel/, 'officeChair'], [/chair|stool/, 'chair'], [/tv-bench|tv-unit|bench/, 'tvStand'], [/nightstand|bedside/, 'nightstand']];

async function customDialog(pre = {}) {
  const v = await ask(pre.title || '치수로 가구 만들기', `<div class="dlg-grid">
    <label>브랜드<input data-k="brand" value="${esc(pre.brand || '')}" placeholder="예: 한샘"></label>
    <label>제품 이름<input data-k="name" value="${esc(pre.name || '')}" placeholder="예: 샘 책장 4단"></label>
    <label>가로 (cm)<input type="number" data-k="w" value="${pre.w || 80}" min="1"></label>
    <label>깊이 (cm)<input type="number" data-k="d" value="${pre.d || 40}" min="1"></label>
    <label>높이 (cm)<input type="number" data-k="h" value="${pre.h || 80}" min="1"></label>
    <label>색상<input type="color" data-k="color" value="${pre.color || '#e8e4dc'}"></label>
    <label class="full">모양<select data-k="b">${SHAPES.map(([k, n]) => `<option value="${k}" ${pre.b === k ? 'selected' : ''}>${n}</option>`).join('')}</select></label>
    <label class="check full"><input type="checkbox" data-k="save" checked> ⭐ 내 가구 목록에도 저장 (다음에 바로 꺼내 쓰기)</label>
  </div>${pre.note || ''}`);
  if (!v) return;
  const it = addItem('custom', { name: (v.name || '가구').trim(), brand: (v.brand || '').trim(), b: v.b, w: Math.max(.02, (+v.w || 80) / 100), d: Math.max(.02, (+v.d || 40) / 100),
    h: Math.max(.02, (+v.h || 80) / 100), color: v.color, ...(pre.link ? { link: pre.link } : {}) });
  if (v.save) saveToMy(it);
  return it;
}
$('#btnCustom').onclick = () => customDialog();

// 주소로 브랜드 알아보기
const BRANDS = [[/ikea\./, '이케아'], [/hanssem/, '한샘'], [/livart|hyundailivart/, '현대리바트'], [/iloom/, '일룸'], [/casamia/, '까사미아'],
  [/acebed/, '에이스침대'], [/simmons/, '시몬스'], [/sidiz/, '시디즈'], [/desker/, '데스커'], [/muji/, '무인양품'], [/jaju|sivillage/, '자주'],
  [/ohou\.se|ohouse/, '오늘의집'], [/samsung/, '삼성전자'], [/lge\.|lg\.com/, 'LG전자'], [/coupang/, '쿠팡'], [/11st/, '11번가'], [/ssg\./, 'SSG'],
  [/smartstore\.naver|shopping\.naver/, '네이버 쇼핑'], [/gmarket/, 'G마켓'], [/hay\.|hay\.dk/, 'HAY'], [/usm\./, 'USM'], [/vitra/, 'Vitra'], [/zarahome/, 'Zara Home'], [/hm\.com/, 'H&M Home']];
function guessFromUrl(url) {
  let u; try { u = new URL(url); } catch (_) { return null; }
  const host = u.hostname.toLowerCase();
  const brand = (BRANDS.find(([re]) => re.test(host)) || [null, host.replace(/^www\./, '').split('.')[0]])[1];
  // 주소 끝의 영문 단어(제품 이름처럼 보이는 부분)
  let path = u.pathname; try { path = decodeURIComponent(path); } catch (_) { /* 그대로 */ }
  // 주소 끝의 영문·한글 단어 (상품 번호, 'detail'·'selling' 같은 일반 단어, 확장자는 뺀다)
  const seg = path.split('/').filter(Boolean).map(x => x.replace(/\.[a-z]{2,4}$/i, '')).reverse()
    .find(x => /[a-z가-힣]{3,}/i.test(x) && !/^(product|products|productions|goods|item|items|detail|view|selling|shop|store|p|kr|ko|ko-kr|en|catalog|index)$/i.test(x)) || '';
  const name = seg.replace(/[-_]+/g, ' ').replace(/\b\d{5,}\b/g, '').replace(/\s+/g, ' ').trim().slice(0, 40);
  const shape = (IKEA_WORDS.find(([re]) => re.test(seg.toLowerCase())) || [null, 'plainBox'])[1];
  return { brand, name, shape };
}

$('#btnIkeaLink').onclick = async () => {
  const url = await ask('제품 링크로 추가', `<p>가구·가전 쇼핑몰의 제품 페이지 주소를 붙여 넣으세요.<br><span class="muted small">이케아, 한샘, 현대리바트, 일룸, 까사미아, 오늘의집, 쿠팡 등 어느 사이트든 됩니다.</span></p><input type="url" id="dlgInput" placeholder="https://…">`);
  if (!url) return;
  const g = guessFromUrl(url.trim());
  if (!g) { toast('주소 형식이 올바르지 않아요 (https:// 로 시작하는 전체 주소)'); return; }
  const m = url.match(/\/p\/([a-z0-9-]+?)-(s?\d{8})\/?/i);
  if (!/ikea\./i.test(url) || !m) {
    await customDialog({ title: `${g.brand} 제품 추가`, brand: g.brand, name: g.name, b: g.shape, link: url.trim(),
      note: '<p class="muted small">쇼핑몰 사이트 대부분은 다른 프로그램이 제품 정보를 읽어 가지 못하게 막아 두어서, 제품 페이지의 <b>치수(가로·깊이·높이)</b>를 보고 입력해 주세요. 실제 모양이 필요하면 브랜드가 제공하는 3D 모델(GLB)을 불러오세요.</p>' });
    return;
  }
  const slug = m[1].toLowerCase(), family = slug.split('-')[0];
  const presets = CATALOG.filter(c => c.ikea === family);
  const nice = slug.split('-').map((w, i) => i === 0 ? w.toUpperCase() : w).join(' ');
  const shape = (IKEA_WORDS.find(([re]) => re.test(slug)) || [null, 'plainBox'])[1];
  const note = '<p class="muted small">이케아 사이트는 다른 프로그램이 제품 정보를 직접 읽어 가지 못하게 되어 있어서, 제품 페이지의 <b>치수(가로·깊이·높이)</b>를 보고 입력해 주세요. 정확한 3D 모양이 필요하면 GLB 모델 파일을 불러오세요.</p>';
  if (presets.length) {
    const pick = await ask(`${nice}`, `<p>비슷한 제품이 목록에 있어요. 고르거나 치수를 직접 입력하세요.</p><div class="pick-list">
      ${presets.map((c, i) => `<label><input type="radio" name="pk" data-k="p${i}" ${i === 0 ? 'checked' : ''}> ${esc(c.name)} <span class="muted small">${Math.round(c.w * 100)}×${Math.round(c.d * 100)}×${Math.round(c.h * 100)}cm</span></label>`).join('')}
      <label><input type="radio" name="pk" data-k="custom"> 치수 직접 입력</label></div>`);
    if (!pick) return;
    const idx = presets.findIndex((c, i) => pick['p' + i]);
    if (idx >= 0 && !pick.custom) { addItem(presets[idx].kind, { link: url }); return; }
  }
  await customDialog({ title: `${nice} 추가`, brand: '이케아', name: nice, b: shape, link: url, note });
};

$('#modelFile').onchange = async e => {
  const f = e.target.files[0]; e.target.value = '';
  if (!f) return;
  try {
    const buf = await f.arrayBuffer();
    const id = newId('m');
    const obj = await addModel(id, buf);
    const THREE = await import('../vendor/three.module.js');
    const size = new THREE.Box3().setFromObject(obj).getSize(new THREE.Vector3());
    let k = 1, mx = Math.max(size.x, size.y, size.z);
    if (mx > 200) k = .001; else if (mx > 20) k = .01; // mm·cm 단위 파일 보정
    addItem('custom', { name: f.name.replace(/\.[^.]+$/, '').slice(0, 30), model: id,
      w: Math.max(.02, size.x * k), d: Math.max(.02, size.z * k), h: Math.max(.02, size.y * k), color: '#ffffff' });
    toast('3D 모델을 놓았어요. 크기가 다르면 오른쪽 칸에서 가로·깊이·높이를 고치세요.', 4500);
  } catch (err) {
    toast('3D 모델을 읽지 못했어요. GLB(하나로 묶인 glTF) 파일인지 확인해 주세요.');
  }
};

// ---------- 시작 ----------
renderCatalog();
renderFinishTarget();
$('#ceilH').value = Math.round(store.project.wallHeight * 1000);
if (!store.restore()) {
  store.load(samplePlan());
  store.undoStack.length = 0;
  setTimeout(() => toast('예시 도면으로 시작합니다. 내 도면은 왼쪽 "도면 이미지 올리기"로 올려 보세요.', 4500), 400);
}
syncBackground();
renderLevels();
renderEnv();
renderLayouts();
setTimeout(openSharedLink, 600);
addEventListener('hashchange', openSharedLink);
editor.setTool('select');
requestAnimationFrame(() => { editor.fit(); scene.rebuild(); scene.rebuildItems(); scene.fitView(); scene._fitted = true; });

// 개발·점검용 (브라우저 콘솔에서 상태 확인)
window.floorsim = { store, scene, editor };

// ---------- REAL 탭 (실제 집 사진) ----------
real = initReal({ scene, getRooms: () => scene.getRooms(), toast, download, ask, $ });
