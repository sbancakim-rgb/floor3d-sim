// 벽 자석: 가구를 벽 가까이 끌면 벽을 뚫지 않고 벽면에 딱 붙인다 (모서리에서는 옆 벽에도 붙음)
import { itemDef } from './catalog.js';

const KEY = 'floorsim.magnet';
export const magnet = {
  on: localStorage.getItem(KEY) !== 'off',
  last: null, // 마지막으로 붙은 벽 id들 (2D 표시용)
  set(v) { this.on = v; localStorage.setItem(KEY, v ? 'on' : 'off'); },
};

// 가구가 방향 n 으로 차지하는 반폭 (회전 rot 기준)
function halfExtent(it, rot, nx, ny) {
  const ax = Math.cos(rot), ay = Math.sin(rot);      // 가구 가로축
  const bx = -Math.sin(rot), by = Math.cos(rot);     // 가구 깊이축(정면 방향)
  return it.w / 2 * Math.abs(ax * nx + ay * ny) + it.d / 2 * Math.abs(bx * nx + by * ny);
}

// 자석이 필요 없는 가구 (천장 조명, 러그)
function skip(it) {
  const def = itemDef(it);
  return def.ceiling || def.b === 'rug' || def.b === 'roundRug';
}

/**
 * it.x, it.y 를 끌고 있는 위치로 보고, 가까운 벽이 있으면 위치와 방향을 고친다.
 * 방향: 등을 벽에 댄다 (R 키로 it.magOff 를 바꾸면 옆면·앞면을 대는 방향으로 돈다).
 * 계단은 지금 방향을 유지한 채 벽과 나란하게만 맞춘다.
 * @returns 붙었으면 { wall } 아니면 null
 */
export function magnetSnap(it, walls, items = [], tol = .35) {
  magnet.last = null;
  if (!magnet.on || skip(it)) return null;
  // 벽과 옆 가구가 둘 다 가까우면 더 가까운 쪽을 따른다
  const wGap = wallSnap(it, walls, tol, true);
  const iGap = itemSnap(it, items, null, .1, true);
  const res = wGap !== null && (iGap === null || wGap <= iGap) ? wallSnap(it, walls, tol) : null;
  const near = itemSnap(it, items, res?.n);
  if (near) magnet.last = { walls: res?.walls || [], items: near };
  return magnet.last;
}

function wallSnap(it, walls, tol, dry = false) {
  const stairs = !!itemDef(it).stairs;
  let best = null;
  for (const w of walls) {
    const dx = w.b.x - w.a.x, dy = w.b.y - w.a.y, L = Math.hypot(dx, dy);
    if (L < .2) continue;
    const ux = dx / L, uy = dy / L;
    const t = (it.x - w.a.x) * ux + (it.y - w.a.y) * uy;
    if (t < -.2 || t > L + .2) continue;
    let nx = -uy, ny = ux;
    let sd = (it.x - w.a.x) * nx + (it.y - w.a.y) * ny;
    if (sd < 0) { nx = -nx; ny = -ny; sd = -sd; }
    const back = Math.atan2(-nx, ny); // 정면이 벽 반대쪽을 보는 회전
    let rot;
    if (stairs) rot = back + Math.round((it.rot - back) / (Math.PI / 2)) * Math.PI / 2;
    else rot = back + (it.magOff || 0) * Math.PI / 2;
    const ext = halfExtent(it, rot, nx, ny);
    const gap = sd - w.thickness / 2 - ext;
    if (gap < tol && (!best || gap < best.gap)) best = { w, nx, ny, ux, uy, t, rot, ext, gap };
  }
  if (!best) return null;
  if (dry) return Math.max(0, best.gap);
  const { w, nx, ny, ux, uy, t, rot, ext } = best;
  it.rot = Math.atan2(Math.sin(rot), Math.cos(rot));
  const off = w.thickness / 2 + ext + .003;
  it.x = w.a.x + ux * t + nx * off;
  it.y = w.a.y + uy * t + ny * off;
  const hit = [w.id];

  // 모서리: 첫 벽과 거의 직각인 벽이 옆에 가까우면 그쪽에도 붙인다
  let corner = null;
  for (const w2 of walls) {
    if (w2 === w) continue;
    const dx = w2.b.x - w2.a.x, dy = w2.b.y - w2.a.y, L2 = Math.hypot(dx, dy);
    if (L2 < .2) continue;
    let mx = -dy / L2, my = dx / L2;
    if (Math.abs(mx * ux + my * uy) < .9) continue; // 직각인 벽만
    const t2 = (it.x - w2.a.x) * dx / L2 + (it.y - w2.a.y) * dy / L2;
    if (t2 < -.2 || t2 > L2 + .2) continue;
    let sd2 = (it.x - w2.a.x) * mx + (it.y - w2.a.y) * my;
    if (sd2 < 0) { mx = -mx; my = -my; sd2 = -sd2; }
    const ext2 = halfExtent(it, it.rot, mx, my);
    const gap2 = sd2 - w2.thickness / 2 - ext2;
    if (gap2 < tol && gap2 > -ext2 && (!corner || gap2 < corner.gap2)) corner = { w2, mx, my, gap2 };
  }
  if (corner) {
    // 첫 벽을 따라(ux 방향)만 움직여 옆 벽에 닿게 한다
    const along = corner.mx * ux + corner.my * uy;
    const move = (corner.gap2 - .003) / along;
    it.x -= ux * move; it.y -= uy * move;
    hit.push(corner.w2.id);
  }
  magnet.last = { walls: hit };
  return { walls: hit, n: { x: nx, y: ny } };
}

// ---- 가구끼리 붙기: 옆 가구와 10cm 안으로 가까워지면 면을 맞대고, 앞·뒤 선을 맞춘다 ----
const aligned = r => Math.abs(Math.sin(2 * r)) < .03; // 0°·90°·180°·270° 근처
function box(it) {
  const c = Math.abs(Math.cos(it.rot)), s = Math.abs(Math.sin(it.rot));
  const hx = (it.w * c + it.d * s) / 2, hy = (it.w * s + it.d * c) / 2;
  return { x0: it.x - hx, x1: it.x + hx, y0: it.y - hy, y1: it.y + hy };
}
// wallN: 벽에 붙어 있으면 그 벽에서 떨어지는 방향으로는 움직이지 않는다
export function itemSnap(it, items, wallN, tol = .1, dry = false) {
  if (!aligned(it.rot) || !items?.length) return null;
  const others = items.filter(o => o !== it && o.id !== it.id && !skip(o) && aligned(o.rot) && !itemDef(o).stairs && !itemDef(o).ceiling);
  if (!others.length) return null;
  let A = box(it), bx = null, by = null;
  for (const o of others) {
    const B = box(o);
    // 가로로 이웃 (세로 범위가 겹침)
    if (Math.min(A.y1, B.y1) - Math.max(A.y0, B.y0) > .02)
      for (const d of [B.x0 - A.x1, B.x1 - A.x0]) if (Math.abs(d) < tol && (!bx || Math.abs(d) < Math.abs(bx.d))) bx = { d, o };
    // 세로로 이웃 (가로 범위가 겹침)
    if (Math.min(A.x1, B.x1) - Math.max(A.x0, B.x0) > .02)
      for (const d of [B.y0 - A.y1, B.y1 - A.y0]) if (Math.abs(d) < tol && (!by || Math.abs(d) < Math.abs(by.d))) by = { d, o };
  }
  if (dry) return bx || by ? Math.min(bx ? Math.abs(bx.d) : 9, by ? Math.abs(by.d) : 9) : null;
  let dx = bx ? bx.d : 0, dy = by ? by.d : 0;
  // 맞댄 이웃과 앞선(또는 옆선) 맞추기
  if (bx && !by) { const B = box(bx.o); const c = [B.y0 - A.y0, B.y1 - A.y1].filter(v => Math.abs(v) < tol).sort((a, b) => Math.abs(a) - Math.abs(b))[0]; if (c !== undefined) dy = c; }
  if (by && !bx) { const B = box(by.o); const c = [B.x0 - A.x0, B.x1 - A.x1].filter(v => Math.abs(v) < tol).sort((a, b) => Math.abs(a) - Math.abs(b))[0]; if (c !== undefined) dx = c; }
  if (wallN) { const k = dx * wallN.x + dy * wallN.y; dx -= k * wallN.x; dy -= k * wallN.y; }
  if (Math.abs(dx) < 1e-6 && Math.abs(dy) < 1e-6) return bx || by ? [bx?.o.id, by?.o.id].filter(Boolean) : null;
  it.x += dx; it.y += dy;
  return [bx?.o.id, by?.o.id].filter(Boolean);
}
