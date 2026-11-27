// 앱 전체 상태(도면 데이터)와 실행 취소, 저장/불러오기
// 단위: 모든 좌표와 길이는 미터(m). 2D 좌표 (x, y) → 3D 좌표 (x, z)

const STORAGE_KEY = 'floorsim.project.v1';

let uid = Date.now() % 100000;
export const newId = (p = 'id') => `${p}${(uid++).toString(36)}`;

export function emptyProject() {
  return {
    version: 1,
    name: '새 프로젝트',
    background: null, // { src, metersPerPx, x, y, opacity, visible }
    walls: [],        // { id, a:{x,y}, b:{x,y}, thickness, height, material }
    openings: [],     // { id, wallId, t, width, height, sill, type:'door'|'window' }
    items: [],        // { id, kind, x, y, rot, w, d, h, color, elev }
    roomStyles: {},   // 방 키 → { floor }
    defaultFloor: 'oak',
    defaultWall: 'white',
    wallHeight: 2.4,
    // 층: 지금 편집 중인 층의 벽·문·가구는 위의 walls/openings/items/roomStyles 에 있고,
    // 다른 층의 것은 levels[i].data 에 보관한다 (층을 바꿀 때 서로 맞바꾼다)
    levels: [{ id: 'L1', name: '1층', elevation: 0, height: 2.4, roof: null, data: null }],
    activeLevel: 'L1',
    env: null, // 창밖 풍경 설정
  };
}

// 예전 파일에도 층 정보를 채워 넣는다
export function ensureLevels(p) {
  if (!Array.isArray(p.levels) || !p.levels.length) {
    p.levels = [{ id: 'L1', name: '1층', elevation: 0, height: p.wallHeight || 2.4, roof: null, data: null }];
  }
  if (!p.levels.some(l => l.id === p.activeLevel)) p.activeLevel = p.levels[0].id;
  return p;
}

// 모든 층의 데이터 (지금 층은 project 에서, 나머지는 보관본에서)
export function allLevels(p) {
  ensureLevels(p);
  return p.levels.map(l => {
    const active = l.id === p.activeLevel;
    const d = active ? p : (l.data || { walls: [], openings: [], items: [], roomStyles: {} });
    return { level: l, active, walls: d.walls || [], openings: d.openings || [], items: d.items || [], roomStyles: d.roomStyles || {},
      height: active ? p.wallHeight : (l.height || 2.4), elevation: l.elevation || 0 };
  }).sort((a, b) => a.elevation - b.elevation);
}
export const activeLevel = p => ensureLevels(p).levels.find(l => l.id === p.activeLevel);

class Store {
  constructor() {
    this.project = emptyProject();
    this.listeners = new Set();
    this.undoStack = [];
    this.redoStack = [];
    this.selection = null; // { type:'wall'|'opening'|'item'|'room', id }
  }

  on(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }

  emit(reason = 'change') {
    for (const fn of this.listeners) fn(reason);
  }

  // 변경 전에 호출 → 실행 취소 지점 저장
  checkpoint() {
    this.undoStack.push(JSON.stringify(this.project));
    if (this.undoStack.length > 80) this.undoStack.shift();
    this.redoStack.length = 0;
  }

  undo() {
    if (!this.undoStack.length) return;
    this.redoStack.push(JSON.stringify(this.project));
    this.project = ensureLevels(JSON.parse(this.undoStack.pop()));
    this.validateSelection();
    this.emit('load');
  }

  redo() {
    if (!this.redoStack.length) return;
    this.undoStack.push(JSON.stringify(this.project));
    this.project = ensureLevels(JSON.parse(this.redoStack.pop()));
    this.validateSelection();
    this.emit('load');
  }

  validateSelection() {
    const s = this.selection;
    if (!s) return;
    const p = this.project;
    if (s.type === 'multi') {
      s.ids = s.ids.filter(id => p.items.some(it => it.id === id));
      if (!s.ids.length) this.selection = null;
      else if (s.ids.length === 1) this.selection = { type: 'item', id: s.ids[0] };
      return;
    }
    const exists =
      (s.type === 'wall' && p.walls.some(w => w.id === s.id)) ||
      (s.type === 'opening' && p.openings.some(o => o.id === s.id)) ||
      (s.type === 'item' && p.items.some(o => o.id === s.id)) ||
      s.type === 'room';
    if (!exists) this.selection = null;
  }

  select(sel) {
    this.selection = sel;
    this.emit('select');
  }

  // 편집할 층 바꾸기
  switchLevel(id) {
    const p = this.project;
    ensureLevels(p);
    if (id === p.activeLevel) return;
    const cur = p.levels.find(l => l.id === p.activeLevel), next = p.levels.find(l => l.id === id);
    if (!next) return;
    cur.height = p.wallHeight;
    cur.data = { walls: p.walls, openings: p.openings, items: p.items, roomStyles: p.roomStyles, background: p.background || null };
    const d = next.data || { walls: [], openings: [], items: [], roomStyles: {} };
    p.walls = d.walls; p.openings = d.openings; p.items = d.items; p.roomStyles = d.roomStyles || {};
    p.background = d.background || null; // 도면 이미지도 층마다 따로
    p.wallHeight = next.height || 2.4;
    next.data = null;
    p.activeLevel = id;
    this.selection = null;
    this.emit('load');
  }

  load(project) {
    this.checkpoint();
    this.project = ensureLevels(Object.assign(emptyProject(), project));
    this.selection = null;
    this.emit('load');
  }

  save() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.project));
      return true;
    } catch (e) {
      // 배경 이미지가 너무 크면 이미지 없이 저장
      try {
        const copy = { ...this.project, background: null };
        localStorage.setItem(STORAGE_KEY, JSON.stringify(copy));
      } catch (_) { /* 무시 */ }
      return false;
    }
  }

  restore() {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return false;
    try {
      this.project = ensureLevels(Object.assign(emptyProject(), JSON.parse(raw)));
      this.emit('load');
      return true;
    } catch (e) { return false; }
  }

  // 선택된 가구들 (하나 또는 여러 개)
  selectedItems() {
    const s = this.selection;
    if (s?.type === 'item') return [this.item(s.id)].filter(Boolean);
    if (s?.type === 'multi') return s.ids.map(id => this.item(id)).filter(Boolean);
    return [];
  }
  isSelected(id) {
    const s = this.selection;
    return (s?.type === 'item' && s.id === id) || (s?.type === 'multi' && s.ids.includes(id));
  }

  wall(id) { return this.project.walls.find(w => w.id === id); }
  item(id) { return this.project.items.find(w => w.id === id); }
  opening(id) { return this.project.openings.find(w => w.id === id); }

  removeSelected() {
    const s = this.selection;
    if (!s) return;
    const p = this.project;
    this.checkpoint();
    if (s.type === 'wall') {
      p.walls = p.walls.filter(w => w.id !== s.id);
      p.openings = p.openings.filter(o => o.wallId !== s.id);
    } else if (s.type === 'opening') {
      p.openings = p.openings.filter(o => o.id !== s.id);
    } else if (s.type === 'item') {
      p.items = p.items.filter(o => o.id !== s.id);
    } else if (s.type === 'multi') {
      p.items = p.items.filter(o => !s.ids.includes(o.id));
    }
    this.selection = null;
    this.emit('change');
  }
}

export const store = new Store();

// ---- 기하 도우미 ----
export const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

export function projectOnSegment(p, a, b) {
  const dx = b.x - a.x, dy = b.y - a.y;
  const len2 = dx * dx + dy * dy || 1e-9;
  let t = ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2;
  t = Math.max(0, Math.min(1, t));
  const q = { x: a.x + dx * t, y: a.y + dy * t };
  return { t, point: q, d: dist(p, q) };
}

export const wallLength = w => dist(w.a, w.b);

export const PYEONG = 3.3058; // 1평 = 3.3058㎡
