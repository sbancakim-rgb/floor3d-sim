// 벽으로 둘러싸인 공간(방)을 자동으로 찾는다.
// 방법: 도면을 격자로 나눠 벽 칸을 칠하고, 바깥에서 채우기(flood fill) → 남은 빈 칸 덩어리 = 방
import { PYEONG } from './state.js';

export function detectRooms(project) {
  const walls = project.walls;
  if (!walls.length) return { rooms: [], labelAt: () => -1 };

  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const w of walls) for (const p of [w.a, w.b]) {
    minX = Math.min(minX, p.x); minY = Math.min(minY, p.y);
    maxX = Math.max(maxX, p.x); maxY = Math.max(maxY, p.y);
  }
  const pad = .6;
  minX -= pad; minY -= pad; maxX += pad; maxY += pad;
  const span = Math.max(maxX - minX, maxY - minY);
  const cell = Math.max(.04, span / 450);
  const W = Math.ceil((maxX - minX) / cell), H = Math.ceil((maxY - minY) / cell);
  const grid = new Int32Array(W * H); // 0 빈칸, -1 벽, -2 바깥, >0 방 번호

  // 벽 칠하기 (벽 사이 작은 틈은 메워지도록 살짝 두껍게)
  for (const w of walls) {
    const r = w.thickness / 2 + cell * .75;
    const x0 = Math.max(0, Math.floor((Math.min(w.a.x, w.b.x) - r - minX) / cell));
    const x1 = Math.min(W - 1, Math.ceil((Math.max(w.a.x, w.b.x) + r - minX) / cell));
    const y0 = Math.max(0, Math.floor((Math.min(w.a.y, w.b.y) - r - minY) / cell));
    const y1 = Math.min(H - 1, Math.ceil((Math.max(w.a.y, w.b.y) + r - minY) / cell));
    const dx = w.b.x - w.a.x, dy = w.b.y - w.a.y, L2 = dx * dx + dy * dy || 1e-9;
    for (let j = y0; j <= y1; j++) for (let i = x0; i <= x1; i++) {
      const px = minX + (i + .5) * cell, py = minY + (j + .5) * cell;
      let t = ((px - w.a.x) * dx + (py - w.a.y) * dy) / L2;
      t = t < 0 ? 0 : t > 1 ? 1 : t;
      const qx = w.a.x + dx * t - px, qy = w.a.y + dy * t - py;
      if (qx * qx + qy * qy <= r * r) grid[j * W + i] = -1;
    }
  }

  const fill = (sx, sy, label) => {
    const stack = [sy * W + sx];
    grid[sy * W + sx] = label;
    const cells = [];
    while (stack.length) {
      const k = stack.pop();
      cells.push(k);
      const x = k % W, y = (k / W) | 0;
      if (x > 0 && grid[k - 1] === 0) { grid[k - 1] = label; stack.push(k - 1); }
      if (x < W - 1 && grid[k + 1] === 0) { grid[k + 1] = label; stack.push(k + 1); }
      if (y > 0 && grid[k - W] === 0) { grid[k - W] = label; stack.push(k - W); }
      if (y < H - 1 && grid[k + W] === 0) { grid[k + W] = label; stack.push(k + W); }
    }
    return cells;
  };

  // 바깥 채우기
  for (let i = 0; i < W; i++) { if (!grid[i]) fill(i, 0, -2); if (!grid[(H - 1) * W + i]) fill(i, H - 1, -2); }
  for (let j = 0; j < H; j++) { if (!grid[j * W]) fill(0, j, -2); if (!grid[j * W + W - 1]) fill(W - 1, j, -2); }

  const rooms = [];
  let label = 1;
  for (let k = 0; k < W * H; k++) {
    if (grid[k] !== 0) continue;
    const cells = fill(k % W, (k / W) | 0, label);
    const area = cells.length * cell * cell;
    if (area < .4) { for (const c of cells) grid[c] = -3; continue; }
    let sx = 0, sy = 0, bx0 = Infinity, by0 = Infinity, bx1 = -Infinity, by1 = -Infinity;
    for (const c of cells) {
      const x = c % W, y = (c / W) | 0;
      sx += x; sy += y;
      if (x < bx0) bx0 = x; if (x > bx1) bx1 = x; if (y < by0) by0 = y; if (y > by1) by1 = y;
    }
    // 행 단위 구간 → 같은 구간이 이어지면 사각형으로 합침
    const rects = [];
    let open = new Map();
    for (let y = by0; y <= by1 + 1; y++) {
      const runs = [];
      if (y <= by1) {
        let x = bx0;
        while (x <= bx1) {
          if (grid[y * W + x] === label) {
            const s = x;
            while (x <= bx1 && grid[y * W + x] === label) x++;
            runs.push(s + ',' + (x - 1));
          } else x++;
        }
      }
      const next = new Map();
      for (const r of runs) {
        if (open.has(r)) { next.set(r, open.get(r)); open.delete(r); }
        else next.set(r, y);
      }
      for (const [r, y0] of open) {
        const [a, b] = r.split(',').map(Number);
        rects.push({ x0: minX + a * cell, x1: minX + (b + 1) * cell, y0: minY + y0 * cell, y1: minY + y * cell });
      }
      open = next;
    }
    // 방 라벨 위치: 무게중심이 방 안에 있으면 그대로, 아니면 가장 큰 사각형 중앙
    let cx = minX + (sx / cells.length + .5) * cell, cy = minY + (sy / cells.length + .5) * cell;
    const gi = Math.floor((cx - minX) / cell), gj = Math.floor((cy - minY) / cell);
    if (grid[gj * W + gi] !== label) {
      const big = rects.reduce((m, r) => ((r.x1 - r.x0) * (r.y1 - r.y0) > (m.x1 - m.x0) * (m.y1 - m.y0) ? r : m));
      cx = (big.x0 + big.x1) / 2; cy = (big.y0 + big.y1) / 2;
    }
    rooms.push({
      index: label, area, pyeong: area / PYEONG,
      center: { x: cx, y: cy },
      bbox: { x0: minX + bx0 * cell, y0: minY + by0 * cell, x1: minX + (bx1 + 1) * cell, y1: minY + (by1 + 1) * cell },
      rects,
      key: null,
    });
    label++;
  }

  const labelAt = (x, y) => {
    const i = Math.floor((x - minX) / cell), j = Math.floor((y - minY) / cell);
    if (i < 0 || j < 0 || i >= W || j >= H) return -2;
    return grid[j * W + i];
  };

  // 방 스타일(이름·바닥재) 연결: 저장된 키(좌표)와 가장 가까운 방에 붙인다
  const styles = project.roomStyles || {};
  const used = new Set();
  for (const r of rooms) {
    let best = null, bd = Infinity;
    for (const k of Object.keys(styles)) {
      if (used.has(k)) continue;
      const [x, y] = k.split(',').map(Number);
      if (labelAt(x, y) !== r.index) continue;
      const d = Math.hypot(x - r.center.x, y - r.center.y);
      if (d < bd) { bd = d; best = k; }
    }
    if (best) { used.add(best); r.key = best; }
    r.style = best ? styles[best] : {};
  }
  rooms.sort((a, b) => b.area - a.area);
  let n = 1;
  for (const r of rooms) r.name = r.style.name || `공간 ${n++}`;

  return { rooms, labelAt, roomByLabel: l => rooms.find(r => r.index === l) };
}

// 방 스타일 저장: 방 안의 한 점(중심)을 키로 사용
export function setRoomStyle(project, room, patch) {
  project.roomStyles = project.roomStyles || {};
  let key = room.key;
  if (!key) {
    key = `${room.center.x.toFixed(2)},${room.center.y.toFixed(2)}`;
    room.key = key;
  }
  project.roomStyles[key] = { ...(project.roomStyles[key] || {}), ...patch };
}

// 벽의 각 면(+/−)이 어느 방을 향하는지
export function wallSideRoom(roomInfo, w, side) {
  const dx = w.b.x - w.a.x, dy = w.b.y - w.a.y, L = Math.hypot(dx, dy) || 1;
  const nx = -dy / L, ny = dx / L, s = side === 'p' ? 1 : -1;
  const off = w.thickness / 2 + .12;
  for (const t of [.5, .25, .75]) {
    const x = w.a.x + dx * t + nx * off * s, y = w.a.y + dy * t + ny * off * s;
    const l = roomInfo.labelAt(x, y);
    if (l > 0) return l;
  }
  return -1;
}
