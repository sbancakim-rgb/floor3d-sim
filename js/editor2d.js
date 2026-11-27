// 2D 도면 편집기: 배경 도면, 벽·문·창 그리기, 가구 배치, 치수·면적 표시
import { store, newId, dist, projectOnSegment, wallLength } from './state.js';
import { itemDef, itemName, turnStairGeom } from './catalog.js';
import { magnet, magnetSnap } from './snap.js';

const SNAP_PX = 12;
const ROOM_COLORS = ['#e9dcc6', '#d8e4d3', '#d6e0ea', '#ecd9d9', '#e6e0f0', '#efe7cf', '#d9ebe8', '#f0dfcf'];

export class Editor2D {
  constructor(canvas, { getRooms, onMeasure, onScaleMeasured, onHint }) {
    this.canvas = canvas;
    this.g = canvas.getContext('2d');
    this.getRooms = getRooms;
    this.onMeasure = onMeasure;
    this.onScaleMeasured = onScaleMeasured;
    this.onHint = onHint;
    this.view = { cx: 5, cy: 4, scale: 60 }; // scale: 1m 당 화면 px
    this.tool = 'select';
    this.wallThickness = .15;
    this.showDims = true;
    this.showBg = true;
    this.bgImage = null;
    this.bgSrc = null;
    this.hover = null;
    this.mouse = { x: 0, y: 0 };
    this.chain = null;     // 벽 그리기 시작점
    this.measure = null;   // {a, b}
    this.drag = null;
    this.pointers = new Map();
    this.spaceDown = false;
    this.ghost = []; // 다른 층(주로 아래층) 벽·계단을 흐리게 보여 주기 [{walls, items, name}]
    this._bind();
    new ResizeObserver(() => this.resize()).observe(canvas.parentElement);
    this.resize();
  }

  // ---------- 좌표 변환 ----------
  toWorld(sx, sy) {
    const { cx, cy, scale } = this.view;
    return { x: (sx - this.W / 2) / scale + cx, y: (sy - this.H / 2) / scale + cy };
  }
  toScreen(p) {
    const { cx, cy, scale } = this.view;
    return { x: (p.x - cx) * scale + this.W / 2, y: (p.y - cy) * scale + this.H / 2 };
  }

  resize() {
    const r = this.canvas.parentElement.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    this.W = r.width; this.H = r.height;
    this.canvas.width = Math.max(1, r.width * dpr);
    this.canvas.height = Math.max(1, r.height * dpr);
    this.canvas.style.width = r.width + 'px';
    this.canvas.style.height = r.height + 'px';
    this.g.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.draw();
  }

  setTool(t) {
    this.tool = t;
    this.chain = null;
    if (t !== 'measure' && t !== 'scale') this.measure = null;
    const hints = {
      select: '클릭 선택 · 끌어 이동 · Shift+클릭/Shift+끌기 여러 개 선택 · 방향키 미세 이동 · 휠 확대',
      wall: '클릭해서 벽을 이어 그리기 · 더블클릭/Esc: 끝내기 · Shift: 각도 자유',
      door: '벽 위를 클릭하면 문이 들어갑니다',
      window: '벽 위를 클릭하면 창문이 들어갑니다',
      measure: '두 점을 클릭해 거리를 잽니다',
      scale: '도면에서 길이를 아는 두 점(예: 치수선 양 끝)을 클릭하세요',
      moveLevel: '끌어서 층 전체 옮기기 · 아래층 모서리에 맞춰짐 · Shift 자유 · Esc 끝',
    };
    this.onHint?.(hints[t] || '');
    this.canvas.style.cursor = t === 'select' ? 'default' : t === 'moveLevel' ? 'grab' : 'crosshair';
    this.draw();
  }

  setBackground(src) {
    if (!src) { this.bgImage = null; this.bgSrc = null; this.draw(); return Promise.resolve(); }
    if (src === this.bgSrc && this.bgImage) return Promise.resolve(this.bgImage);
    this.bgSrc = src;
    return new Promise(res => {
      const img = new Image();
      img.onload = () => { this.bgImage = img; this.draw(); res(img); };
      img.onerror = () => res(null);
      img.src = src;
    });
  }

  fit() {
    const p = store.project;
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    const add = (x, y) => { minX = Math.min(minX, x); minY = Math.min(minY, y); maxX = Math.max(maxX, x); maxY = Math.max(maxY, y); };
    for (const w of p.walls) { add(w.a.x, w.a.y); add(w.b.x, w.b.y); }
    if (p.background && this.bgImage && (!p.walls.length || this.showBg)) {
      const b = p.background;
      add(b.x, b.y);
      add(b.x + this.bgImage.naturalWidth * b.metersPerPx, b.y + this.bgImage.naturalHeight * b.metersPerPx);
    }
    if (!isFinite(minX)) { minX = 0; minY = 0; maxX = 10; maxY = 8; }
    this.view.cx = (minX + maxX) / 2;
    this.view.cy = (minY + maxY) / 2;
    if (this.W > 0 && this.H > 0) {
      this.view.scale = Math.min(800, Math.max(4, Math.min(this.W / (maxX - minX + 1.5), this.H / (maxY - minY + 1.5))));
    }
    this.draw();
  }

  // ---------- 스냅 ----------
  snap(p, { free = false, from = null, exclude = null } = {}) {
    const p0 = store.project;
    const tol = SNAP_PX / this.view.scale;
    let best = null, bd = tol;
    for (const w of p0.walls) {
      for (const q of [w.a, w.b]) {
        if (exclude && exclude.includes(q)) continue;
        const d = dist(p, q);
        if (d < bd) { bd = d; best = { x: q.x, y: q.y, kind: 'end' }; }
      }
    }
    if (best) return best;
    if (from && !free) {
      const dx = p.x - from.x, dy = p.y - from.y, L = Math.hypot(dx, dy);
      const ang = Math.atan2(dy, dx), step = Math.PI / 4;
      const snapped = Math.round(ang / step) * step;
      if (Math.abs(snapped - ang) < .12) {
        p = { x: from.x + Math.cos(snapped) * L, y: from.y + Math.sin(snapped) * L };
      }
    }
    for (const w of p0.walls) {
      if (exclude && (exclude.includes(w.a) || exclude.includes(w.b))) continue;
      const pr = projectOnSegment(p, w.a, w.b);
      if (pr.d < tol * .7) return { ...pr.point, kind: 'wall' };
    }
    if (!free) {
      const gsz = .05;
      return { x: Math.round(p.x / gsz) * gsz, y: Math.round(p.y / gsz) * gsz, kind: 'grid' };
    }
    return p;
  }

  // ---------- 선택 판정 ----------
  hitTest(p) {
    const pr = store.project;
    // 가구 (나중에 놓인 것 우선)
    for (let i = pr.items.length - 1; i >= 0; i--) {
      const it = pr.items[i];
      const dx = p.x - it.x, dy = p.y - it.y;
      const c = Math.cos(-it.rot), s = Math.sin(-it.rot);
      const lx = dx * c - dy * s, ly = dx * s + dy * c;
      if (Math.abs(lx) <= it.w / 2 && Math.abs(ly) <= it.d / 2) return { type: 'item', id: it.id };
    }
    for (const o of pr.openings) {
      const w = store.wall(o.wallId); if (!w) continue;
      const L = wallLength(w);
      const pj = projectOnSegment(p, w.a, w.b);
      if (pj.d < w.thickness / 2 + 4 / this.view.scale && Math.abs(pj.t - o.t) * L < o.width / 2) return { type: 'opening', id: o.id };
    }
    for (const w of pr.walls) {
      const pj = projectOnSegment(p, w.a, w.b);
      if (pj.d < w.thickness / 2 + 4 / this.view.scale) return { type: 'wall', id: w.id, t: pj.t };
    }
    const info = this.getRooms();
    if (info?.labelAt) {
      const l = info.labelAt(p.x, p.y);
      if (l > 0) return { type: 'room', id: l };
    }
    return null;
  }

  wallAt(p) {
    let best = null, bd = Infinity;
    for (const w of store.project.walls) {
      const pj = projectOnSegment(p, w.a, w.b);
      const lim = w.thickness / 2 + 10 / this.view.scale;
      if (pj.d < lim && pj.d < bd) { bd = pj.d; best = { wall: w, t: pj.t }; }
    }
    return best;
  }

  connectedEnds(pt) {
    const out = [];
    for (const w of store.project.walls) for (const q of [w.a, w.b]) if (dist(q, pt) < .015) out.push(q);
    return out;
  }

  // ---------- 입력 ----------
  _bind() {
    const c = this.canvas;
    const pos = e => { const r = c.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };

    c.addEventListener('contextmenu', e => e.preventDefault());
    c.addEventListener('wheel', e => {
      e.preventDefault();
      const s = pos(e);
      const before = this.toWorld(s.x, s.y);
      const k = Math.exp(-e.deltaY * .0015);
      this.view.scale = Math.min(800, Math.max(4, this.view.scale * k));
      const after = this.toWorld(s.x, s.y);
      this.view.cx += before.x - after.x; this.view.cy += before.y - after.y;
      this.draw();
    }, { passive: false });

    c.addEventListener('pointerdown', e => {
      c.setPointerCapture(e.pointerId);
      const s = pos(e);
      this.pointers.set(e.pointerId, s);
      if (this.pointers.size === 2) {
        const [a, b] = [...this.pointers.values()];
        this.drag = { type: 'pinch', d0: Math.hypot(a.x - b.x, a.y - b.y), scale0: this.view.scale, mid: this.toWorld((a.x + b.x) / 2, (a.y + b.y) / 2) };
        return;
      }
      const w = this.toWorld(s.x, s.y);
      if (e.button === 1 || e.button === 2 && this.tool === 'select' || this.spaceDown) {
        this.drag = { type: 'pan', s, cx: this.view.cx, cy: this.view.cy };
        return;
      }
      if (e.button === 2) { this.chain = null; this.draw(); return; }
      this._down(w, s, e);
    });

    c.addEventListener('pointermove', e => {
      const s = pos(e);
      if (this.pointers.has(e.pointerId)) this.pointers.set(e.pointerId, s);
      this.mouse = s;
      const w = this.toWorld(s.x, s.y);
      const d = this.drag;
      if (d?.type === 'pinch' && this.pointers.size >= 2) {
        const [a, b] = [...this.pointers.values()];
        const dd = Math.hypot(a.x - b.x, a.y - b.y);
        this.view.scale = Math.min(800, Math.max(4, d.scale0 * dd / d.d0));
        const m = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
        const now = this.toWorld(m.x, m.y);
        this.view.cx += d.mid.x - now.x; this.view.cy += d.mid.y - now.y;
        this.draw();
        return;
      }
      if (d?.type === 'pan') {
        this.view.cx = d.cx - (s.x - d.s.x) / this.view.scale;
        this.view.cy = d.cy - (s.y - d.s.y) / this.view.scale;
        this.draw();
        return;
      }
      if (d) { this._dragMove(w, s, e); return; }
      this.hoverWorld = w;
      if (this.tool === 'select') {
        const h = this.hitTest(w);
        this.canvas.style.cursor = h && h.type !== 'room' ? 'move' : 'default';
      }
      this.draw();
    });

    const up = e => {
      this.pointers.delete(e.pointerId);
      const d = this.drag;
      if (!d) return;
      if (d.type === 'pinch') { if (this.pointers.size < 2) this.drag = null; return; }
      this.drag = null;
      if (d.type === 'box') {
        const x0 = Math.min(d.a.x, d.b.x), x1 = Math.max(d.a.x, d.b.x), y0 = Math.min(d.a.y, d.b.y), y1 = Math.max(d.a.y, d.b.y);
        const add = store.project.items.filter(it => it.x >= x0 && it.x <= x1 && it.y >= y0 && it.y <= y1).map(it => it.id);
        const ids = [...new Set([...store.selectedItems().map(it => it.id), ...add])];
        store.select(ids.length > 1 ? { type: 'multi', ids } : ids.length ? { type: 'item', id: ids[0] } : null);
        return;
      }
      if (d.type === 'item') magnet.last = null;
      if (d.type === 'level') this.canvas.style.cursor = 'grab';
      if (d.moved) store.emit(d.type === 'item' || d.type === 'group' ? 'items' : 'change');
    };
    c.addEventListener('pointerup', up);
    c.addEventListener('pointercancel', up);

    c.addEventListener('dblclick', () => { if (this.tool === 'wall') { this.chain = null; this.draw(); } });

    window.addEventListener('keydown', e => {
      if (e.target.matches?.('input, textarea, select')) return;
      if (e.code === 'Space') this.spaceDown = true;
      if (e.key === 'Escape') { this.chain = null; this.measure = null; if (this.tool !== 'select') this.onEscape?.(); this.draw(); }
    });
    window.addEventListener('keyup', e => { if (e.code === 'Space') this.spaceDown = false; });
  }

  _down(w, s, e) {
    const p = store.project;
    switch (this.tool) {
      case 'select': {
        // 선택된 벽의 끝점 손잡이
        const sel = store.selection;
        if (sel?.type === 'wall') {
          const wall = store.wall(sel.id);
          for (const end of ['a', 'b']) {
            if (wall && dist(this.toScreen(wall[end]), s) < 10) {
              this.drag = { type: 'end', pts: this.connectedEnds(wall[end]), start: { ...wall[end] } };
              return;
            }
          }
        }
        const h = this.hitTest(w);
        const multiKey = e.shiftKey || e.ctrlKey || e.metaKey;
        // Shift(또는 Ctrl)+클릭: 가구를 여러 개 고르기
        if (multiKey && h?.type === 'item') {
          const cur = store.selectedItems().map(it => it.id);
          const ids = cur.includes(h.id) ? cur.filter(id => id !== h.id) : [...cur, h.id];
          store.select(ids.length > 1 ? { type: 'multi', ids } : ids.length ? { type: 'item', id: ids[0] } : null);
          return;
        }
        // Shift(또는 Ctrl)+빈 곳 끌기: 사각형 안의 가구 고르기
        if (multiKey && (!h || h.type === 'room')) { this.drag = { type: 'box', a: w, b: w }; return; }
        // 이미 여러 개 골라 둔 가구 중 하나를 잡으면 모두 함께 옮긴다
        if (h?.type === 'item' && store.selection?.type === 'multi' && store.selection.ids.includes(h.id)) {
          const its = store.selectedItems();
          this.drag = { type: 'group', start: w, items: its.filter(it => !it.locked).map(it => ({ it, x: it.x, y: it.y })), locked: its.some(it => it.locked) };
          if (this.drag.locked) this.onLocked?.(its.find(it => it.locked));
          return;
        }
        store.select(h);
        if (!h || h.type === 'room') { this.drag = { type: 'pan', s, cx: this.view.cx, cy: this.view.cy }; return; }
        if (h.type === 'item') {
          const it = store.item(h.id);
          // 고정된 가구는 선택만 되고 움직이지 않는다 (끌면 화면 이동)
          if (it.locked) { this.drag = { type: 'pan', s, cx: this.view.cx, cy: this.view.cy }; this.onLocked?.(it); }
          else this.drag = { type: 'item', it, off: { x: it.x - w.x, y: it.y - w.y }, rot0: it.rot };
        }
        else if (h.type === 'opening') this.drag = { type: 'opening', o: store.opening(h.id) };
        else if (h.type === 'wall') {
          const wall = store.wall(h.id);
          this.drag = { type: 'wall', start: w, pa: this.connectedEnds(wall.a), pb: this.connectedEnds(wall.b), a0: { ...wall.a }, b0: { ...wall.b } };
        }
        break;
      }
      case 'wall': {
        const q = this.snap(w, { free: e.shiftKey, from: this.chain });
        if (!this.chain) { this.chain = { x: q.x, y: q.y }; this.draw(); return; }
        if (dist(q, this.chain) < .05) return;
        store.checkpoint();
        const wall = { id: newId('w'), a: { ...this.chain }, b: { x: q.x, y: q.y }, thickness: this.wallThickness, height: p.wallHeight };
        p.walls.push(wall);
        this.chain = q.kind === 'end' && p.walls.length > 1 && this.connectedEnds(q).length > 1 ? null : { x: q.x, y: q.y };
        store.emit('change');
        break;
      }
      case 'door':
      case 'window': {
        const hit = this.wallAt(w);
        if (!hit) { this.onHint?.('벽 위를 클릭해야 합니다'); return; }
        const L = wallLength(hit.wall);
        const isDoor = this.tool === 'door';
        const width = Math.min(isDoor ? .9 : 1.2, L - .1);
        const t = Math.min(1 - width / 2 / L, Math.max(width / 2 / L, hit.t));
        store.checkpoint();
        const o = { id: newId('o'), wallId: hit.wall.id, t, width, type: this.tool,
          height: isDoor ? 2.1 : 1.2, sill: isDoor ? 0 : .9, flip: false };
        p.openings.push(o);
        store.selection = { type: 'opening', id: o.id };
        store.emit('change');
        break;
      }
      case 'moveLevel': {
        // 이 층의 모든 좌표를 기억해 두고 끄는 만큼 함께 옮긴다
        const pts = [];
        for (const wl of p.walls) pts.push(wl.a, wl.b);
        this.drag = {
          type: 'level', start: w,
          pts: pts.map(q => ({ q, x: q.x, y: q.y })),
          items: p.items.map(it => ({ it, x: it.x, y: it.y })),
          bg: p.background ? { x: p.background.x, y: p.background.y } : null,
          styles: { ...(p.roomStyles || {}) },
        };
        this.canvas.style.cursor = 'grabbing';
        break;
      }
      case 'measure':
      case 'scale': {
        const q = this.snap(w, { free: e.shiftKey });
        if (!this.measure || this.measure.b) this.measure = { a: q, b: null };
        else {
          this.measure.b = q;
          const d = dist(this.measure.a, q);
          if (this.tool === 'scale') this.onScaleMeasured?.(d, this.measure);
          else this.onMeasure?.(d);
        }
        this.draw();
        break;
      }
    }
  }

  _dragMove(w, s, e) {
    const d = this.drag;
    if (!d.moved) { store.checkpoint(); d.moved = true; }
    if (d.type === 'item') {
      let x = w.x + d.off.x, y = w.y + d.off.y;
      if (!e.shiftKey) { x = Math.round(x * 50) / 50; y = Math.round(y * 50) / 50; }
      d.it.x = x; d.it.y = y;
      // 벽·가구 자석 (Shift 를 누르면 끔)
      d.it.rot = d.rot0; // 끄는 동안 잠깐 붙었던 방향은 버리고 처음 방향에서 다시 계산
      if (!e.shiftKey) magnetSnap(d.it, store.project.walls, store.project.items); else magnet.last = null;
      store.emit('drag-item');
    } else if (d.type === 'group') {
      let dx = w.x - d.start.x, dy = w.y - d.start.y;
      if (!e.shiftKey) { dx = Math.round(dx * 50) / 50; dy = Math.round(dy * 50) / 50; }
      for (const o of d.items) { o.it.x = o.x + dx; o.it.y = o.y + dy; }
      store.emit('drag-item');
    } else if (d.type === 'box') {
      d.b = w;
      this.draw();
    } else if (d.type === 'level') {
      let dx = w.x - d.start.x, dy = w.y - d.start.y;
      // 아래층 벽 끝점에 맞추기
      if (!e.shiftKey) {
        const tol = 14 / this.view.scale;
        let best = null;
        const ghostPts = this.ghost.flatMap(gh => gh.walls.flatMap(gw => [gw.a, gw.b]));
        for (const o of d.pts) for (const gq of ghostPts) {
          const ex = gq.x - (o.x + dx), ey = gq.y - (o.y + dy), dd = Math.hypot(ex, ey);
          if (dd < tol && (!best || dd < best.dd)) best = { dd, ex, ey };
        }
        if (best) { dx += best.ex; dy += best.ey; }
        else { dx = Math.round(dx * 100) / 100; dy = Math.round(dy * 100) / 100; }
      }
      for (const o of d.pts) { o.q.x = o.x + dx; o.q.y = o.y + dy; }
      for (const o of d.items) { o.it.x = o.x + dx; o.it.y = o.y + dy; }
      const p = store.project;
      if (d.bg && p.background) { p.background.x = d.bg.x + dx; p.background.y = d.bg.y + dy; }
      const st = {};
      for (const [k, v] of Object.entries(d.styles)) { const [x, y] = k.split(',').map(Number); st[`${(x + dx).toFixed(2)},${(y + dy).toFixed(2)}`] = v; }
      p.roomStyles = st;
      d.delta = { dx, dy };
      this.onHint?.(`옮긴 거리: 가로 ${Math.round(dx * 1000).toLocaleString()} mm, 세로 ${Math.round(dy * 1000).toLocaleString()} mm`);
      store.emit('drag');
    } else if (d.type === 'opening') {
      const wall = store.wall(d.o.wallId);
      const L = wallLength(wall);
      const pj = projectOnSegment(w, wall.a, wall.b);
      d.o.t = Math.min(1 - d.o.width / 2 / L, Math.max(d.o.width / 2 / L, pj.t));
      store.emit('drag');
    } else if (d.type === 'end') {
      const q = this.snap(w, { free: e.shiftKey, exclude: d.pts });
      for (const pt of d.pts) { pt.x = q.x; pt.y = q.y; }
      store.emit('drag');
    } else if (d.type === 'wall') {
      let dx = w.x - d.start.x, dy = w.y - d.start.y;
      if (!e.shiftKey) { dx = Math.round(dx * 20) / 20; dy = Math.round(dy * 20) / 20; }
      for (const pt of d.pa) { pt.x = d.a0.x + dx; pt.y = d.a0.y + dy; }
      for (const pt of d.pb) { pt.x = d.b0.x + dx; pt.y = d.b0.y + dy; }
      store.emit('drag');
    }
  }

  // ---------- 그리기 ----------
  draw() {
    if (!this.W || !this.H || !(this.view.scale > 0)) return;
    const g = this.g, p = store.project, { scale } = this.view;
    g.clearRect(0, 0, this.W, this.H);
    g.fillStyle = '#f7f6f3';
    g.fillRect(0, 0, this.W, this.H);

    // 배경 도면
    if (p.background && this.bgImage && this.showBg) {
      const b = p.background;
      const tl = this.toScreen({ x: b.x, y: b.y });
      g.globalAlpha = b.opacity ?? .55;
      g.drawImage(this.bgImage, tl.x, tl.y, this.bgImage.naturalWidth * b.metersPerPx * scale, this.bgImage.naturalHeight * b.metersPerPx * scale);
      g.globalAlpha = 1;
    }

    this._grid();

    // 방
    const info = this.getRooms();
    const rooms = info?.rooms || [];
    rooms.forEach((r, i) => {
      const sel = store.selection?.type === 'room' && store.selection.id === r.index;
      g.fillStyle = sel ? 'rgba(232,120,60,.28)' : ROOM_COLORS[i % ROOM_COLORS.length] + 'aa';
      for (const q of r.rects) {
        const a = this.toScreen({ x: q.x0, y: q.y0 }), b = this.toScreen({ x: q.x1, y: q.y1 });
        g.fillRect(a.x, a.y, b.x - a.x + .5, b.y - a.y + .5);
      }
    });

    // 다른 층(아래층) 벽과 계단을 흐리게: 위층 벽을 맞춰 그릴 때 참고용
    for (const gh of this.ghost) {
      g.strokeStyle = 'rgba(70,110,170,.35)';
      g.setLineDash([6, 4]);
      for (const w of gh.walls) {
        const a = this.toScreen(w.a), b = this.toScreen(w.b);
        g.lineWidth = Math.max(1.5, w.thickness * scale * .6);
        g.beginPath(); g.moveTo(a.x, a.y); g.lineTo(b.x, b.y); g.stroke();
      }
      g.setLineDash([]);
      for (const it of gh.items) if (itemDef(it).stairs) this._item(it, true);
    }

    // 벽
    for (const w of p.walls) this._wall(w);
    if (this.drag?.type === 'item' && magnet.last) {
      g.strokeStyle = 'rgba(40,150,90,.85)'; g.lineCap = 'square';
      for (const id of magnet.last.walls) {
        const w = store.wall(id); if (!w) continue;
        const a = this.toScreen(w.a), b = this.toScreen(w.b);
        g.lineWidth = Math.max(3, w.thickness * scale * .5);
        g.beginPath(); g.moveTo(a.x, a.y); g.lineTo(b.x, b.y); g.stroke();
      }
      g.lineCap = 'butt';
    }
    for (const o of p.openings) this._opening(o);

    // 방 이름·면적
    g.textAlign = 'center';
    for (const r of rooms) {
      const c = this.toScreen(r.center);
      if (scale * Math.sqrt(r.area) < 50) continue;
      g.font = '600 13px Pretendard, "Malgun Gothic", sans-serif';
      g.fillStyle = '#333';
      g.fillText(r.name, c.x, c.y - 4);
      g.font = '12px Pretendard, "Malgun Gothic", sans-serif';
      g.fillStyle = '#666';
      g.fillText(`${r.area.toFixed(1)}㎡ · ${r.pyeong.toFixed(1)}평`, c.x, c.y + 12);
    }

    // 가구
    for (const it of p.items) { this._item(it); if (it.locked) this._lockIcon(it); }
    // 가구끼리 붙은 짝 표시
    if (this.drag?.type === 'item' && magnet.last?.items?.length) {
      for (const id of magnet.last.items) {
        const o = store.item(id); if (!o) continue;
        const sp = this.toScreen(o);
        g.strokeStyle = 'rgba(40,150,90,.9)'; g.lineWidth = 2; g.setLineDash([4, 3]);
        g.save(); g.translate(sp.x, sp.y); g.rotate(o.rot); g.strokeRect(-o.w * scale / 2, -o.d * scale / 2, o.w * scale, o.d * scale); g.restore();
        g.setLineDash([]);
      }
    }
    // 고른 가구 하나: 사방 벽까지 거리
    const one = store.selection?.type === 'item' ? store.item(store.selection.id) : null;
    if (one && this.tool === 'select' && !itemDef(one).ceiling && scale > 15) this._guides(one);
    if (this.drag?.type === 'box') {
      const a = this.toScreen(this.drag.a), b = this.toScreen(this.drag.b);
      g.fillStyle = 'rgba(217,98,43,.08)'; g.strokeStyle = 'rgba(217,98,43,.8)'; g.lineWidth = 1; g.setLineDash([5, 4]);
      g.fillRect(Math.min(a.x, b.x), Math.min(a.y, b.y), Math.abs(b.x - a.x), Math.abs(b.y - a.y));
      g.strokeRect(Math.min(a.x, b.x), Math.min(a.y, b.y), Math.abs(b.x - a.x), Math.abs(b.y - a.y));
      g.setLineDash([]);
    }

    // 치수
    if (this.showDims && scale > 25) {
      for (const w of p.walls) this._dim(w.a, w.b, w.thickness / 2 + 14 / scale, '#7a7f87');
    }
    const sel = store.selection;
    if (sel?.type === 'wall') {
      const w = store.wall(sel.id);
      if (w) {
        this._dim(w.a, w.b, w.thickness / 2 + 16 / scale, '#d9622b', true);
        for (const q of [w.a, w.b]) {
          const s = this.toScreen(q);
          g.fillStyle = '#fff'; g.strokeStyle = '#d9622b'; g.lineWidth = 2;
          g.beginPath(); g.arc(s.x, s.y, 6, 0, 7); g.fill(); g.stroke();
        }
      }
    }

    // 도구 미리보기
    const hw = this.hoverWorld;
    if (this.tool === 'wall' && hw) {
      const q = this.snap(hw, { from: this.chain });
      const s = this.toScreen(q);
      g.fillStyle = '#d9622b';
      g.beginPath(); g.arc(s.x, s.y, 4, 0, 7); g.fill();
      if (this.chain) {
        const a = this.toScreen(this.chain);
        g.strokeStyle = 'rgba(217,98,43,.7)';
        g.lineWidth = Math.max(2, this.wallThickness * scale);
        g.lineCap = 'butt';
        g.beginPath(); g.moveTo(a.x, a.y); g.lineTo(s.x, s.y); g.stroke();
        this._dim(this.chain, q, this.wallThickness / 2 + 16 / scale, '#d9622b', true);
      }
    }
    if ((this.tool === 'door' || this.tool === 'window') && hw) {
      const hit = this.wallAt(hw);
      if (hit) {
        const w = hit.wall, L = wallLength(w), width = this.tool === 'door' ? .9 : 1.2;
        const t1 = hit.t - width / 2 / L, t2 = hit.t + width / 2 / L;
        const a = this.toScreen({ x: w.a.x + (w.b.x - w.a.x) * t1, y: w.a.y + (w.b.y - w.a.y) * t1 });
        const b = this.toScreen({ x: w.a.x + (w.b.x - w.a.x) * t2, y: w.a.y + (w.b.y - w.a.y) * t2 });
        g.strokeStyle = 'rgba(217,98,43,.8)'; g.lineWidth = w.thickness * scale + 4;
        g.beginPath(); g.moveTo(a.x, a.y); g.lineTo(b.x, b.y); g.stroke();
      }
    }
    if (this.measure) {
      const m = this.measure;
      const b = m.b || (hw ? this.snap(hw) : m.a);
      const color = this.tool === 'scale' ? '#2b7bd9' : '#d9622b';
      const A = this.toScreen(m.a), Bp = this.toScreen(b);
      g.strokeStyle = color; g.lineWidth = 2; g.setLineDash([6, 4]);
      g.beginPath(); g.moveTo(A.x, A.y); g.lineTo(Bp.x, Bp.y); g.stroke();
      g.setLineDash([]);
      for (const q of [A, Bp]) { g.fillStyle = color; g.beginPath(); g.arc(q.x, q.y, 4, 0, 7); g.fill(); }
      if (this.tool !== 'scale') this._label(`${Math.round(dist(m.a, b) * 1000).toLocaleString()} mm`, (A.x + Bp.x) / 2, (A.y + Bp.y) / 2 - 12, color);
    }

    this._scaleBar();
  }

  _grid() {
    const g = this.g, { scale } = this.view;
    const tl = this.toWorld(0, 0), br = this.toWorld(this.W, this.H);
    if (!isFinite(tl.x) || !isFinite(br.x) || !isFinite(tl.y) || !isFinite(br.y)) return;
    const step = scale > 40 ? .5 : scale > 15 ? 1 : 5;
    g.lineWidth = 1;
    for (let x = Math.floor(tl.x / step) * step; x < br.x; x += step) {
      const sx = Math.round(this.toScreen({ x, y: 0 }).x) + .5;
      g.strokeStyle = Math.abs(x % (step * 2)) < 1e-6 ? 'rgba(0,0,0,.07)' : 'rgba(0,0,0,.035)';
      g.beginPath(); g.moveTo(sx, 0); g.lineTo(sx, this.H); g.stroke();
    }
    for (let y = Math.floor(tl.y / step) * step; y < br.y; y += step) {
      const sy = Math.round(this.toScreen({ x: 0, y }).y) + .5;
      g.strokeStyle = Math.abs(y % (step * 2)) < 1e-6 ? 'rgba(0,0,0,.07)' : 'rgba(0,0,0,.035)';
      g.beginPath(); g.moveTo(0, sy); g.lineTo(this.W, sy); g.stroke();
    }
  }

  _wallPoly(w, t1 = 0, t2 = 1, extra = 0) {
    const dx = w.b.x - w.a.x, dy = w.b.y - w.a.y, L = Math.hypot(dx, dy) || 1;
    const nx = -dy / L * (w.thickness / 2 + extra), ny = dx / L * (w.thickness / 2 + extra);
    const p1 = { x: w.a.x + dx * t1, y: w.a.y + dy * t1 }, p2 = { x: w.a.x + dx * t2, y: w.a.y + dy * t2 };
    return [{ x: p1.x + nx, y: p1.y + ny }, { x: p2.x + nx, y: p2.y + ny }, { x: p2.x - nx, y: p2.y - ny }, { x: p1.x - nx, y: p1.y - ny }].map(q => this.toScreen(q));
  }

  _poly(pts) {
    const g = this.g;
    g.beginPath(); g.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length; i++) g.lineTo(pts[i].x, pts[i].y);
    g.closePath();
  }

  _wall(w) {
    const g = this.g;
    const sel = store.selection?.type === 'wall' && store.selection.id === w.id;
    // 모서리 이음새가 비지 않도록 둥근 끝 선으로 그림
    const a = this.toScreen(w.a), b = this.toScreen(w.b);
    g.lineCap = 'square';
    g.strokeStyle = sel ? '#d9622b' : '#3b3d42';
    g.lineWidth = Math.max(2, w.thickness * this.view.scale);
    g.beginPath(); g.moveTo(a.x, a.y); g.lineTo(b.x, b.y); g.stroke();
    g.lineCap = 'butt';
  }

  _opening(o) {
    const g = this.g, w = store.wall(o.wallId);
    if (!w) return;
    const L = wallLength(w), half = o.width / 2 / L;
    const sel = store.selection?.type === 'opening' && store.selection.id === o.id;
    const poly = this._wallPoly(w, o.t - half, o.t + half, 1 / this.view.scale);
    g.fillStyle = '#f7f6f3'; this._poly(poly); g.fill();
    const color = sel ? '#d9622b' : o.type === 'door' ? '#7a5a40' : '#3f8fd0';
    g.strokeStyle = color; g.lineWidth = sel ? 2.5 : 1.5;
    if (o.type === 'window') {
      this._poly(this._wallPoly(w, o.t - half, o.t + half, -w.thickness * .25)); g.stroke();
      const m1 = this.toScreen({ x: w.a.x + (w.b.x - w.a.x) * (o.t - half), y: w.a.y + (w.b.y - w.a.y) * (o.t - half) });
      const m2 = this.toScreen({ x: w.a.x + (w.b.x - w.a.x) * (o.t + half), y: w.a.y + (w.b.y - w.a.y) * (o.t + half) });
      g.beginPath(); g.moveTo(m1.x, m1.y); g.lineTo(m2.x, m2.y); g.stroke();
    } else {
      const dx = (w.b.x - w.a.x) / L, dy = (w.b.y - w.a.y) / L;
      const side = o.flip ? -1 : 1;
      const nx = -dy * side, ny = dx * side;
      const hingeT = o.hinge === 'b' ? o.t + half : o.t - half;
      const hinge = { x: w.a.x + (w.b.x - w.a.x) * hingeT, y: w.a.y + (w.b.y - w.a.y) * hingeT };
      const dir = o.hinge === 'b' ? -1 : 1;
      // 열린 각도(o.open, 0이면 닫힘)대로 문짝을 그린다
      const A = (o.open ?? 80) * Math.PI / 180;
      const cdx = dx * dir, cdy = dy * dir;
      const tip = { x: hinge.x + (cdx * Math.cos(A) + nx * Math.sin(A)) * o.width, y: hinge.y + (cdy * Math.cos(A) + ny * Math.sin(A)) * o.width };
      const closed = { x: hinge.x + cdx * o.width, y: hinge.y + cdy * o.width };
      const H = this.toScreen(hinge), T = this.toScreen(tip), C = this.toScreen(closed);
      g.lineWidth = (sel ? 2.5 : 1.5) + ((o.open ?? 80) < 5 ? 1.5 : 0);
      g.beginPath(); g.moveTo(H.x, H.y); g.lineTo(T.x, T.y); g.stroke();
      if ((o.open ?? 80) < 5) return; // 닫힌 문은 호를 그리지 않는다
      g.lineWidth = sel ? 2.5 : 1.5;
      g.setLineDash([3, 3]);
      const r = o.width * this.view.scale;
      const a1 = Math.atan2(T.y - H.y, T.x - H.x), a2 = Math.atan2(C.y - H.y, C.x - H.x);
      let da = a2 - a1; while (da > Math.PI) da -= 2 * Math.PI; while (da < -Math.PI) da += 2 * Math.PI;
      g.beginPath(); g.arc(H.x, H.y, r, a1, a2, da < 0); g.stroke();
      g.setLineDash([]);
    }
  }

  _item(it, ghost = false) {
    const g = this.g, def = itemDef(it);
    const s = this.toScreen(it), sc = this.view.scale;
    const sel = !ghost && store.isSelected(it.id);
    g.save();
    g.translate(s.x, s.y);
    g.rotate(it.rot);
    const w = it.w * sc, d = it.d * sc;
    const ceiling = def?.ceiling;
    if (def?.turn90) {
      // 꺾임 계단: 디딤판 다각형과 오르는 경로 화살표
      const G = turnStairGeom({ ...def, ...it });
      g.globalAlpha = ghost ? .45 : 1;
      g.fillStyle = ghost ? 'rgba(120,150,200,.15)' : (it.color || '#c9a77c') + '99';
      g.strokeStyle = sel ? '#d9622b' : ghost ? 'rgba(70,110,170,.7)' : 'rgba(0,0,0,.55)';
      g.lineWidth = sel ? 2 : 1;
      for (const st of G.steps) for (const poly of st.polys) {
        g.beginPath(); poly.forEach(([x, z], k) => k ? g.lineTo(x * sc, z * sc) : g.moveTo(x * sc, z * sc)); g.closePath(); g.fill(); g.stroke();
      }
      g.strokeStyle = ghost ? 'rgba(70,110,170,.9)' : '#c0392b'; g.lineWidth = 1.5;
      g.beginPath();
      for (let i = 0; i <= 30; i++) { const [x, z] = G.pointAt(G.Lt * (.04 + .9 * i / 30)); i ? g.lineTo(x * sc, z * sc) : g.moveTo(x * sc, z * sc); }
      g.stroke();
      const [ex, ez] = G.pointAt(G.Lt * .94), [px, pz] = G.pointAt(G.Lt * .9);
      const ang = Math.atan2(ez - pz, ex - px);
      g.beginPath();
      g.moveTo(ex * sc, ez * sc); g.lineTo(ex * sc - Math.cos(ang - .5) * 8, ez * sc - Math.sin(ang - .5) * 8);
      g.moveTo(ex * sc, ez * sc); g.lineTo(ex * sc - Math.cos(ang + .5) * 8, ez * sc - Math.sin(ang + .5) * 8);
      g.stroke();
      g.globalAlpha = 1;
      g.restore();
      return;
    }
    if (def?.stairs) {
      // 계단: 디딤판 선과 오르는 방향 화살표 (앞 +y → 뒤 -y)
      g.globalAlpha = ghost ? .45 : 1;
      g.fillStyle = ghost ? 'rgba(120,150,200,.15)' : it.color + '99';
      g.strokeStyle = sel ? '#d9622b' : ghost ? 'rgba(70,110,170,.7)' : 'rgba(0,0,0,.6)';
      g.lineWidth = sel ? 2.5 : 1;
      g.fillRect(-w / 2, -d / 2, w, d); g.strokeRect(-w / 2, -d / 2, w, d);
      const n = Math.max(3, Math.round(it.h / .19));
      g.beginPath();
      for (let i = 1; i < n; i++) { const y = d / 2 - d * i / n; g.moveTo(-w / 2, y); g.lineTo(w / 2, y); }
      g.stroke();
      g.strokeStyle = ghost ? 'rgba(70,110,170,.9)' : '#c0392b'; g.lineWidth = 1.5;
      g.beginPath(); g.moveTo(0, d / 2 - 6); g.lineTo(0, -d / 2 + 8); g.lineTo(-5, -d / 2 + 15); g.moveTo(0, -d / 2 + 8); g.lineTo(5, -d / 2 + 15); g.stroke();
      g.globalAlpha = 1;
      g.restore();
      if (!ghost && sc * it.d > 50) {
        g.font = '11px Pretendard, "Malgun Gothic", sans-serif'; g.textAlign = 'center'; g.fillStyle = '#222';
        g.fillText('올라감 ↑', s.x, s.y + 4);
      }
      return;
    }
    if (ceiling || def?.light) {
      g.fillStyle = 'rgba(255,200,80,.25)';
      g.beginPath(); g.arc(0, 0, Math.max(6, w / 2), 0, 7); g.fill();
      g.strokeStyle = sel ? '#d9622b' : '#c8901a'; g.lineWidth = sel ? 2.5 : 1.5;
      g.setLineDash(ceiling ? [3, 3] : []); g.stroke(); g.setLineDash([]);
      g.beginPath(); g.moveTo(-4, 0); g.lineTo(4, 0); g.moveTo(0, -4); g.lineTo(0, 4); g.stroke();
    } else {
      g.fillStyle = (it.color || '#cccccc') + (it.kind.includes('ug') ? '66' : 'cc');
      g.strokeStyle = sel ? '#d9622b' : 'rgba(0,0,0,.55)';
      g.lineWidth = sel ? 2.5 : 1;
      g.fillRect(-w / 2, -d / 2, w, d);
      g.strokeRect(-w / 2, -d / 2, w, d);
      // 정면 표시
      g.fillStyle = 'rgba(0,0,0,.35)';
      g.fillRect(-w / 2, d / 2 - Math.min(3, d * .1), w, Math.min(3, d * .1));
    }
    g.restore();
    if (Math.min(it.w, it.d) * sc > 34 && !ceiling) {
      g.font = '11px Pretendard, "Malgun Gothic", sans-serif';
      g.textAlign = 'center';
      g.fillStyle = '#222';
      g.fillText(itemName(it), s.x, s.y + 4);
    }
  }

  // 가구의 네 변에서 가장 가까운 벽면까지 거리(mm) 표시
  _guides(it) {
    const g = this.g, walls = store.project.walls;
    const c = Math.abs(Math.cos(it.rot)), s = Math.abs(Math.sin(it.rot));
    const hx = (it.w * c + it.d * s) / 2, hy = (it.w * s + it.d * c) / 2;
    const dirs = [[1, 0, hx], [-1, 0, hx], [0, 1, hy], [0, -1, hy]];
    g.save();
    for (const [dx, dy, h] of dirs) {
      const o = { x: it.x + dx * h, y: it.y + dy * h };
      let best = Infinity;
      for (const w of walls) {
        const ex = w.b.x - w.a.x, ey = w.b.y - w.a.y;
        const den = dx * ey - dy * ex;
        if (Math.abs(den) < 1e-9) continue;
        const t = ((w.a.x - o.x) * ey - (w.a.y - o.y) * ex) / den;      // 광선 거리
        const u = ((w.a.x - o.x) * dy - (w.a.y - o.y) * dx) / den;      // 벽 위 위치
        if (t <= -.01 || u < -.02 || u > 1.02) continue;
        const L = Math.hypot(ex, ey), cos = Math.abs(dx * -ey / L + dy * ex / L) || 1;
        const face = t - w.thickness / 2 / cos;
        if (face > -.02 && face < best) best = face;
      }
      if (!isFinite(best) || best > 6) continue;
      const a = this.toScreen(o), b = this.toScreen({ x: o.x + dx * best, y: o.y + dy * best });
      const len = Math.hypot(b.x - a.x, b.y - a.y);
      g.strokeStyle = 'rgba(43,123,217,.85)'; g.fillStyle = 'rgba(43,123,217,.85)'; g.lineWidth = 1; g.setLineDash([3, 3]);
      g.beginPath(); g.moveTo(a.x, a.y); g.lineTo(b.x, b.y); g.stroke(); g.setLineDash([]);
      if (len < 18) continue;
      const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2, txt = `${Math.max(0, Math.round(best * 1000)).toLocaleString()}`;
      g.font = '600 11px Pretendard, "Malgun Gothic", sans-serif'; g.textAlign = 'center';
      const tw = g.measureText(txt).width + 8;
      g.fillStyle = 'rgba(255,255,255,.92)'; g.fillRect(mx - tw / 2, my - 8, tw, 16);
      g.fillStyle = '#2b7bd9'; g.fillText(txt, mx, my + 4);
    }
    g.restore();
  }

  // 고정된 가구 표시: 가구 한쪽 모서리의 자물쇠
  _lockIcon(it) {
    const g = this.g, s = this.toScreen(it), sc = this.view.scale;
    const r = Math.max(6, Math.min(10, Math.min(it.w, it.d) * sc * .18));
    const x = s.x + Math.min(it.w, it.d) * sc * .32, y = s.y - Math.min(it.w, it.d) * sc * .32;
    g.save();
    g.fillStyle = 'rgba(255,255,255,.92)'; g.strokeStyle = '#555'; g.lineWidth = 1;
    g.beginPath(); g.arc(x, y, r + 3, 0, 7); g.fill(); g.stroke();
    g.fillStyle = '#444';
    g.fillRect(x - r * .55, y - r * .1, r * 1.1, r * .8);
    g.strokeStyle = '#444'; g.lineWidth = Math.max(1.2, r * .18);
    g.beginPath(); g.arc(x, y - r * .1, r * .38, Math.PI, 0); g.stroke();
    g.restore();
  }

  _dim(a, b, off, color, strong = false) {
    const g = this.g;
    const dx = b.x - a.x, dy = b.y - a.y, L = Math.hypot(dx, dy);
    if (L < .2) return;
    const nx = -dy / L * off, ny = dx / L * off;
    const A = this.toScreen({ x: a.x + nx, y: a.y + ny }), B = this.toScreen({ x: b.x + nx, y: b.y + ny });
    if (!strong && Math.hypot(B.x - A.x, B.y - A.y) < 60) return;
    g.strokeStyle = color; g.lineWidth = 1;
    g.beginPath(); g.moveTo(A.x, A.y); g.lineTo(B.x, B.y); g.stroke();
    const txt = Math.round(L * 1000).toLocaleString();
    g.save();
    g.translate((A.x + B.x) / 2, (A.y + B.y) / 2);
    let ang = Math.atan2(B.y - A.y, B.x - A.x);
    if (ang > Math.PI / 2) ang -= Math.PI; if (ang < -Math.PI / 2) ang += Math.PI;
    g.rotate(ang);
    g.font = `${strong ? '600 ' : ''}11px Pretendard, "Malgun Gothic", sans-serif`;
    const tw = g.measureText(txt).width + 6;
    g.fillStyle = 'rgba(247,246,243,.9)'; g.fillRect(-tw / 2, -8, tw, 15);
    g.fillStyle = color; g.textAlign = 'center';
    g.fillText(txt, 0, 4);
    g.restore();
  }

  _label(txt, x, y, color) {
    const g = this.g;
    g.font = '600 12px Pretendard, "Malgun Gothic", sans-serif';
    const tw = g.measureText(txt).width + 12;
    g.fillStyle = color; g.beginPath(); g.roundRect(x - tw / 2, y - 11, tw, 20, 10); g.fill();
    g.fillStyle = '#fff'; g.textAlign = 'center'; g.fillText(txt, x, y + 3);
  }

  _scaleBar() {
    const g = this.g, sc = this.view.scale;
    const opts = [.5, 1, 2, 5, 10, 20];
    const m = opts.find(v => v * sc > 70) || 20;
    const x = 16, y = this.H - 18;
    g.strokeStyle = '#333'; g.lineWidth = 2;
    g.beginPath(); g.moveTo(x, y - 5); g.lineTo(x, y); g.lineTo(x + m * sc, y); g.lineTo(x + m * sc, y - 5); g.stroke();
    g.font = '11px Pretendard, "Malgun Gothic", sans-serif'; g.fillStyle = '#333'; g.textAlign = 'center';
    g.fillText(m >= 1 ? `${m} m` : `${m * 100} cm`, x + m * sc / 2, y - 6);
  }
}
