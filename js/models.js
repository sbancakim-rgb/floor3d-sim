// 불러온 3D 모델 파일(GLB/GLTF) 보관: 브라우저 IndexedDB 에 저장하고, 읽은 모델은 메모리에 캐시
import { GLTFLoader } from '../vendor/GLTFLoader.js';

const DB = 'floorsim-models', STORE = 'models';
const cache = new Map();      // id → THREE.Object3D (원본)
const pending = new Map();    // id → Promise

function db() {
  return new Promise((res, rej) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE);
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}

async function put(id, value) {
  const d = await db();
  await new Promise((res, rej) => {
    const tx = d.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).put(value, id);
    tx.oncomplete = res; tx.onerror = () => rej(tx.error);
  });
}

export async function getModelData(id) {
  const d = await db();
  return new Promise((res, rej) => {
    const tx = d.transaction(STORE, 'readonly');
    const r = tx.objectStore(STORE).get(id);
    r.onsuccess = () => res(r.result || null);
    r.onerror = () => rej(r.error);
  });
}

function parse(buffer) {
  return new Promise((res, rej) => new GLTFLoader().parse(buffer, '', g => res(g.scene), rej));
}

// 파일을 저장하고 모델 크기(m)를 돌려준다
export async function addModel(id, buffer) {
  const obj = await parse(buffer);
  await put(id, buffer);
  cache.set(id, obj);
  return obj;
}

export function getModelSync(id) {
  return cache.get(id) || null;
}

export function loadModel(id) {
  if (cache.has(id)) return Promise.resolve(true);
  if (pending.has(id)) return pending.get(id);
  const p = getModelData(id).then(async buf => {
    if (!buf) return false;
    cache.set(id, await parse(buf));
    return true;
  }).catch(() => false);
  pending.set(id, p);
  return p;
}

// 프로젝트 파일 내보내기/불러오기용 (base64)
export async function exportModels(ids) {
  const out = {};
  for (const id of ids) {
    const buf = await getModelData(id).catch(() => null);
    if (!buf) continue;
    let bin = '';
    const bytes = new Uint8Array(buf);
    for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    out[id] = btoa(bin);
  }
  return out;
}

export async function importModels(map) {
  for (const [id, b64] of Object.entries(map || {})) {
    const bin = atob(b64), bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    await put(id, bytes.buffer).catch(() => {});
    pending.delete(id);
  }
}
