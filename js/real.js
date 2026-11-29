// REAL 탭: 실제 집 사진을 촬영 위치에 배치하고, 사진에서 뽑은 마감재를 입힌 3D와 나란히·겹쳐 비교한다
// 사진은 이 기기 안에만 둔다 (PC: real/ 폴더, 휴대폰: 앱 저장소). 공개 저장소에는 올리지 않는다.

const POS_KEY = 'floorsim.realpos';
const DB_NAME = 'floorsim-real';

// ---------- 기기 저장소 (IndexedDB) ----------
function db() {
  return new Promise((ok, no) => {
    const r = indexedDB.open(DB_NAME, 1);
    r.onupgradeneeded = () => r.result.createObjectStore('photos', { keyPath: 'id' });
    r.onsuccess = () => ok(r.result);
    r.onerror = () => no(r.error);
  });
}
async function dbAll() {
  try {
    const d = await db();
    return await new Promise((ok, no) => {
      const q = d.transaction('photos').objectStore('photos').getAll();
      q.onsuccess = () => ok(q.result || []); q.onerror = () => no(q.error);
    });
  } catch (_) { return []; }
}
async function dbPut(items) {
  const d = await db();
  await new Promise((ok, no) => {
    const tx = d.transaction('photos', 'readwrite');
    for (const it of items) tx.objectStore('photos').put(it);
    tx.oncomplete = ok; tx.onerror = () => no(tx.error);
  });
}
async function dbDel(id) {
  const d = await db();
  await new Promise(ok => { const tx = d.transaction('photos', 'readwrite'); tx.objectStore('photos').delete(id); tx.oncomplete = ok; tx.onerror = ok; });
}

const blobToUrl = b => new Promise(ok => { const r = new FileReader(); r.onload = () => ok(r.result); r.readAsDataURL(b); });
async function srcToDataUrl(src) {
  if (src.startsWith('data:')) return src;
  return blobToUrl(await (await fetch(src)).blob());
}
// 사진을 긴 변 maxPx 로 줄여 JPEG 데이터로
function shrink(file, maxPx, q = .8) {
  return new Promise((ok, no) => {
    const img = new Image();
    img.onload = () => {
      const k = Math.min(1, maxPx / Math.max(img.width, img.height));
      const c = document.createElement('canvas');
      c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(img.src);
      ok({ url: c.toDataURL('image/jpeg', q), w: c.width, h: c.height });
    };
    img.onerror = no;
    img.src = typeof file === 'string' ? file : URL.createObjectURL(file);
  });
}

export function initReal({ scene, getRooms, toast, download, ask, $ }) {
  let photos = [];      // {id, src, thumb, room, caption, x, y, yaw, pitch, level, up, w, h, local}
  let cur = -1;
  let filter = '전체';
  let loaded = false;
  let on = false;
  const pos = JSON.parse(localStorage.getItem(POS_KEY) || '{}');

  const bar = $('#realBar'), card = $('#realCard'), overlay = $('#realOverlay');

  async function load() {
    let base = [];
    try {
      const r = await fetch('real/photos.json', { cache: 'no-cache' });
      if (r.ok) base = (await r.json()).photos || [];
    } catch (_) { /* 온라인 주소에는 사진 폴더가 없다 */ }
    const local = await dbAll();
    const byId = new Map(base.map(p => [p.id, p]));
    for (const p of local) byId.set(p.id, { ...p, local: true });
    photos = [...byId.values()].map(p => ({ ...p, ...(pos[p.id] || {}) }));
    loaded = true;
    render();
  }

  const rooms = () => ['전체', ...new Set(photos.map(p => p.room))];
  const shown = () => photos.filter(p => filter === '전체' || p.room === filter);

  function render() {
    if (!photos.length) {
      bar.innerHTML = `<div class="real-empty">
        <b>아직 이 기기에 실제 사진이 없어요.</b>
        <span>걸어보기로 사진 찍은 자리에 서서 <b>📷 사진 넣기</b>를 누르면 그 자리에 사진이 놓여요. PC에서 만든 <b>사진 묶음 파일</b>을 열어도 돼요.</span>
        <div class="row"><button class="btn small primary" data-real="add">📷 사진 넣기</button><button class="btn small" data-real="import">📥 묶음 열기</button></div>
      </div>`;
      card.hidden = true;
      return;
    }
    const list = shown();
    bar.innerHTML = `<div class="real-chips">${rooms().map(r => `<button class="${r === filter ? 'on' : ''}" data-room="${r}">${r}${r === '전체' ? ` ${photos.length}` : ''}</button>`).join('')}
        <span class="sp"></span>
        <button data-real="furn" class="${scene.hideLoose ? 'on' : ''}" title="실제 사진처럼 빈집으로 보기 (붙박이장·주방·계단은 남겨요)">🪑 가구 숨기기</button>
        <button data-real="add" title="지금 서 있는 자리·방향에 사진을 놓습니다">📷 사진 넣기</button>
        <button data-real="export" title="사진과 위치를 파일 하나로 저장해 휴대폰 등으로 옮깁니다">💾 묶음 저장</button>
        <button data-real="import">📥 묶음 열기</button></div>
      <div class="real-strip">${list.map(p => `<button class="real-th ${photos[cur] === p ? 'on' : ''}" data-id="${p.id}" title="${p.caption || ''}">
          <img src="${p.thumb || p.src}" alt="" loading="lazy"><span>${p.room}</span></button>`).join('')}</div>`;
    const sel = bar.querySelector('.real-th.on');
    if (sel) sel.scrollIntoView({ block: 'nearest', inline: 'center' });
  }

  function showCard() {
    const p = photos[cur];
    if (!p) { card.hidden = true; overlay.hidden = true; return; }
    card.hidden = false;
    card.innerHTML = `<div class="rc-head"><b>${p.room}</b><span>${p.caption || ''}</span><button data-real="close" title="닫기">×</button></div>
      <img class="rc-img" src="${p.src}" alt="" data-real="zoom">
      <label class="rc-op">사진 겹쳐보기 <input type="range" id="realOp" min="0" max="1" step=".05" value="${overlay.dataset.op || 0}"></label>
      <div class="rc-btns">
        <button data-real="prev">◀</button>
        <button data-real="go" title="사진 찍은 자리로 다시 가기">📍 이 자리로</button>
        <button data-real="fix" title="지금 서 있는 자리·방향을 이 사진의 촬영 위치로 저장">✎ 위치 고치기</button>
        ${p.local ? '<button data-real="del" title="이 기기에서 사진 지우기">🗑</button>' : ''}
        <button data-real="next">▶</button>
      </div>
      <p class="rc-tip">처음 위치는 사진을 보고 대략 맞춘 거예요. 어긋나면 걸어서 맞춘 뒤 <b>위치 고치기</b>를 누르세요.</p>`;
    overlay.src = p.src;
    applyOverlay();
    card.querySelector('#realOp').oninput = e => { overlay.dataset.op = e.target.value; applyOverlay(); };
  }
  function applyOverlay() {
    const op = +(overlay.dataset.op || 0);
    overlay.hidden = !(on && op > 0 && photos[cur]);
    overlay.style.opacity = op;
  }

  function select(i, go = true) {
    cur = i;
    const p = photos[i];
    if (p && go) {
      scene.goShot(p);
      // 사진 화각에 맞춘다 (가로 사진 약 55°, 세로 사진 약 70°)
      scene.camera.fov = (p.h || 3) > (p.w || 4) ? 70 : 55;
      scene.camera.updateProjectionMatrix();
    }
    render(); showCard();
  }

  async function addPhotos(files) {
    if (!files.length) return;
    const shot = scene.getShot();
    const info = getRooms();
    const room = info.roomByLabel?.(info.labelAt(shot.x, shot.y))?.name || (shot.level === 'L1' ? '1층' : '다락');
    toast('사진을 넣는 중…');
    const items = [];
    for (const f of files) {
      const big = await shrink(f, 1600), th = await shrink(big.url, 240, .72);
      items.push({ id: 'u' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), src: big.url, thumb: th.url, w: big.w, h: big.h, room, caption: f.name.replace(/\.[^.]+$/, ''), ...shot });
    }
    await dbPut(items);
    await load();
    select(photos.findIndex(p => p.id === items[0].id), false);
    toast(`${items.length}장을 지금 서 있는 자리에 놓았어요`);
  }

  async function exportPack() {
    if (!photos.length) return;
    toast('사진 묶음을 만드는 중…');
    const out = [];
    for (const p of photos) {
      const { local, ...rest } = p;
      out.push({ ...rest, src: await srcToDataUrl(p.src), thumb: p.thumb ? await srcToDataUrl(p.thumb) : undefined });
    }
    const blob = new Blob([JSON.stringify({ version: 1, kind: 'floorsim-real', photos: out })], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    download(url, `우리집_REAL_사진묶음_${new Date().toISOString().slice(0, 10)}.json`);
    setTimeout(() => URL.revokeObjectURL(url), 5000);
    toast(`사진 ${out.length}장을 묶음 파일로 저장했어요 (${Math.round(blob.size / 1048576)}MB). 휴대폰으로 보내 '묶음 열기'로 여세요`, 5000);
  }
  async function importPack(file) {
    try {
      const data = JSON.parse(await file.text());
      if (data.kind !== 'floorsim-real' || !Array.isArray(data.photos)) throw new Error('형식');
      await dbPut(data.photos.map(p => ({ ...p, local: true })));
      for (const p of data.photos) delete pos[p.id];
      localStorage.setItem(POS_KEY, JSON.stringify(pos));
      await load();
      if (photos.length) select(0);
      toast(`사진 ${data.photos.length}장을 열었어요`);
    } catch (e) {
      console.error(e);
      toast('사진 묶음 파일이 아니에요', 3000);
    }
  }

  // ---------- 이벤트 ----------
  const fileAdd = $('#realFile'), fileCam = $('#realCam'), filePack = $('#realPack');
  fileAdd.onchange = e => { addPhotos([...e.target.files]); e.target.value = ''; };
  fileCam.onchange = e => { addPhotos([...e.target.files]); e.target.value = ''; };
  filePack.onchange = e => { if (e.target.files[0]) importPack(e.target.files[0]); e.target.value = ''; };

  async function act(a) {
    const p = photos[cur];
    if (a === 'add') {
      const mobile = /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent);
      if (!mobile) return fileAdd.click();
      const pick = await ask('사진 넣기', `<p>지금 서 있는 자리·보는 방향에 사진을 놓아요.</p>
        <div class="row wrap-btns"><button type="button" class="btn small primary" id="rqCam">카메라로 찍기</button><button type="button" class="btn small" id="rqLib">앨범에서 고르기</button></div>`, { okOnly: true }).catch(() => null);
      return pick;
    }
    if (a === 'furn') { scene.setHideLoose(!scene.hideLoose); render(); return; }
    if (a === 'export') return exportPack();
    if (a === 'import') return filePack.click();
    if (a === 'close') { cur = -1; card.hidden = true; applyOverlay(); render(); return; }
    if (a === 'zoom' && p) return window.open(p.src, '_blank');
    const list = shown();
    if ((a === 'prev' || a === 'next') && list.length) {
      const k = list.indexOf(p);
      const n = list[(k + (a === 'next' ? 1 : -1) + list.length) % list.length];
      return select(photos.indexOf(n));
    }
    if (a === 'go' && p) return select(cur);
    if (a === 'fix' && p) {
      const sh = scene.getShot();
      Object.assign(p, sh);
      if (p.local) await dbPut([(({ local, ...r }) => r)(p)]);
      else { pos[p.id] = sh; localStorage.setItem(POS_KEY, JSON.stringify(pos)); }
      toast('이 사진의 촬영 위치를 지금 자리로 고쳤어요');
      return;
    }
    if (a === 'del' && p?.local) {
      const ok = await ask('사진 지우기', '<p>이 기기에서 이 사진을 지울까요? 되돌릴 수 없어요.</p>');
      if (!ok) return;
      await dbDel(p.id);
      cur = -1; await load(); showCard();
    }
  }
  const onClick = e => {
    const r = e.target.closest('[data-room]');
    if (r) { filter = r.dataset.room; render(); return; }
    const t = e.target.closest('.real-th');
    if (t) { select(photos.findIndex(p => p.id === t.dataset.id)); return; }
    const b = e.target.closest('[data-real]');
    if (b) act(b.dataset.real);
  };
  bar.addEventListener('click', onClick);
  card.addEventListener('click', onClick);
  // 휴대폰 '사진 넣기' 대화상자 안의 버튼
  document.addEventListener('click', e => {
    if (e.target.id === 'rqCam') { $('#dlg').close(); fileCam.click(); }
    if (e.target.id === 'rqLib') { $('#dlg').close(); fileAdd.click(); }
  });

  return {
    async enter() {
      on = true;
      scene.setRealHome(true);
      if (!loaded) await load();
      if (cur < 0 && photos.length) select(photos.findIndex(p => p.room === '거실') >= 0 ? photos.findIndex(p => p.room === '거실') : 0);
      else { showCard(); if (scene.mode !== 'walk') scene.setMode('walk'); }
    },
    leave() {
      on = false;
      overlay.hidden = true;
      scene.setRealHome(false);
      scene.camera.fov = scene.mode === 'walk' ? 70 : 50;
      scene.camera.updateProjectionMatrix();
    },
  };
}
