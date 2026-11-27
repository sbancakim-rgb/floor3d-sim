// 도면 이미지에서 벽 자동 인식 (가로·세로 벽 위주)
// 1) 어두운 픽셀 추출 → 2) 얇은 선·글자 제거(열림 연산) → 3) 가로/세로 띠 찾기 → 4) 끝점 정리

function otsu(gray) {
  const hist = new Array(256).fill(0);
  for (const v of gray) hist[v]++;
  const total = gray.length;
  let sum = 0;
  for (let i = 0; i < 256; i++) sum += i * hist[i];
  let sumB = 0, wB = 0, best = 0, th = 128;
  for (let i = 0; i < 256; i++) {
    wB += hist[i]; if (!wB) continue;
    const wF = total - wB; if (!wF) break;
    sumB += i * hist[i];
    const mB = sumB / wB, mF = (sum - sumB) / wF;
    const between = wB * wF * (mB - mF) ** 2;
    if (between > best) { best = between; th = i; }
  }
  return th;
}

// 1차원 최소/최대 필터(가로·세로 분리) — 정사각 커널 침식/팽창
function morph(mask, W, H, k, erode) {
  if (k <= 0) return mask;
  const tmp = new Uint8Array(W * H), out = new Uint8Array(W * H);
  const pass = (src, dst, horiz) => {
    const n = horiz ? W : H, m = horiz ? H : W;
    for (let j = 0; j < m; j++) {
      let count = 0;
      const at = i => (horiz ? src[j * W + i] : src[i * W + j]);
      const set = (i, v) => { if (horiz) dst[j * W + i] = v; else dst[i * W + j] = v; };
      // 창 [i-k, i+k] 안의 1 개수
      for (let i = -k; i <= k; i++) if (i >= 0 && i < n) count += at(i);
      for (let i = 0; i < n; i++) {
        const lo = i - k, hi = i + k;
        const win = Math.min(hi, n - 1) - Math.max(lo, 0) + 1;
        set(i, erode ? (count === win ? 1 : 0) : (count > 0 ? 1 : 0));
        if (lo >= 0) count -= at(lo);
        if (hi + 1 < n) count += at(hi + 1);
      }
    }
  };
  pass(mask, tmp, true);
  pass(tmp, out, false);
  return out;
}

function estimateThickness(mask, W, H) {
  const hist = new Array(80).fill(0);
  const scan = (horiz) => {
    const n = horiz ? W : H, m = horiz ? H : W;
    for (let j = 0; j < m; j += 2) {
      let run = 0;
      for (let i = 0; i <= n; i++) {
        const v = i < n ? (horiz ? mask[j * W + i] : mask[i * W + j]) : 0;
        if (v) run++;
        else { if (run >= 3 && run < 80) hist[run] += run; run = 0; }
      }
    }
  };
  scan(true); scan(false);
  // 1~2px 굵기 선이 많으므로 4px 이상에서 최빈값
  let best = 4, bv = 0;
  for (let i = 4; i < 80; i++) {
    const v = hist[i - 1] * .5 + hist[i] + hist[i + 1] * .5;
    if (v > bv) { bv = v; best = i; }
  }
  return best;
}

// 가로 띠(벽) 찾기. transpose=true 이면 세로 방향
function bands(mask, W, H, T, minLen, transpose) {
  const n = transpose ? H : W, m = transpose ? W : H;
  const at = (i, j) => (transpose ? mask[i * W + j] : mask[j * W + i]);
  const tol = Math.max(2, T * .8);
  let active = [];
  const done = [];
  for (let j = 0; j <= m; j++) {
    const runs = [];
    if (j < m) {
      let i = 0;
      while (i < n) {
        if (at(i, j)) {
          const s = i;
          while (i < n && at(i, j)) i++;
          if (i - s >= minLen) runs.push([s, i - 1]);
        } else i++;
      }
    }
    const next = [];
    for (const [s, e] of runs) {
      const b = active.find(b => !b.used && Math.abs(b.s - s) <= tol && Math.abs(b.e - e) <= tol);
      if (b) { b.used = true; b.s = Math.min(b.s, s); b.e = Math.max(b.e, e); b.j1 = j; b.ss.push(s); b.es.push(e); next.push(b); }
      else next.push({ s, e, j0: j, j1: j, ss: [s], es: [e] });
    }
    for (const b of active) if (!b.used) done.push(b);
    for (const b of next) b.used = false;
    active = next;
  }
  const med = a => { const c = [...a].sort((x, y) => x - y); return c[c.length >> 1]; };
  const out = [];
  for (const b of done) {
    const th = b.j1 - b.j0 + 1;
    if (th < Math.max(2, T * .35) || th > T * 3.2) continue;
    const s = med(b.ss), e = med(b.es) + 1;
    if (e - s < minLen) continue;
    const c = (b.j0 + b.j1 + 1) / 2;
    out.push(transpose
      ? { a: { x: c, y: s }, b: { x: c, y: e }, t: th, dir: 'v' }
      : { a: { x: s, y: c }, b: { x: e, y: c }, t: th, dir: 'h' });
  }
  return out;
}

// 가는 두 줄로 그린(속이 빈) 벽을 채운다.
// 간격 gap 이하로 나란히 달리는 두 선 사이를, 그 상태가 minRun 이상 이어질 때만 칠한다.
function fillDoubleLines(mask, W, H, maxGap, minRun) {
  const out = mask.slice();
  const pass = (vertical) => {
    // vertical=true: 세로로 달리는 두 줄(세로 벽) → 가로로 훑어서 짝을 찾는다
    const n = vertical ? W : H, m = vertical ? H : W;
    const at = (i, j) => (vertical ? mask[j * W + i] : mask[i * W + j]);
    const cand = new Uint8Array(W * H);
    const idx = (i, j) => (vertical ? j * W + i : i * W + j);
    for (let j = 0; j < m; j++) {
      let prevEnd = -1;
      for (let i = 0; i < n;) {
        if (!at(i, j)) { i++; continue; }
        const s0 = i; while (i < n && at(i, j)) i++;
        // 가는 선(4px 이하)끼리만 짝 짓는다
        if (i - s0 <= 4) {
          if (prevEnd >= 0 && s0 - prevEnd - 1 <= maxGap && s0 - prevEnd - 1 >= 1)
            for (let k = prevEnd + 1; k < s0; k++) cand[idx(k, j)] = 1;
          prevEnd = i - 1;
        } else prevEnd = -1;
      }
    }
    // 선 방향으로 충분히 이어진 후보만 채택
    for (let i = 0; i < n; i++) {
      for (let j = 0; j < m;) {
        if (!cand[idx(i, j)]) { j++; continue; }
        const s0 = j; while (j < m && cand[idx(i, j)]) j++;
        if (j - s0 >= minRun) for (let k = s0; k < j; k++) out[idx(i, k)] = 1;
      }
    }
  };
  pass(true); pass(false);
  return out;
}

// 글자·점선·치수 표시처럼 벽이 아닌 작은 덩어리를 지운다 (8방향 연결 요소 기준)
// 남기는 것: 큰 덩어리(벽 묶음) 또는 벽 한 토막처럼 꽉 찬 가늘고 긴 직사각형
function dropSmallBlobs(mask, W, H, T) {
  const lab = new Int32Array(W * H), out = new Uint8Array(W * H);
  const stack = new Int32Array(W * H);
  const big = T * 10;
  let id = 0;
  for (let start = 0; start < W * H; start++) {
    if (!mask[start] || lab[start]) continue;
    id++;
    let sp = 0, n = 0, x0 = W, y0 = H, x1 = 0, y1 = 0;
    stack[sp++] = start; lab[start] = id;
    const pix = [];
    while (sp) {
      const i = stack[--sp]; pix.push(i); n++;
      const x = i % W, y = (i / W) | 0;
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const xx = x + dx, yy = y + dy;
        if (xx < 0 || yy < 0 || xx >= W || yy >= H) continue;
        const j = yy * W + xx;
        if (mask[j] && !lab[j]) { lab[j] = id; stack[sp++] = j; }
      }
    }
    const bw = x1 - x0 + 1, bh = y1 - y0 + 1, mx = Math.max(bw, bh), mn = Math.min(bw, bh);
    // ㄱ자 모서리 토막: 두 변이 모두 어느 정도 길고, 픽셀 대부분이 테두리 가까이에 있다
    let corner = false;
    if (!(mx >= big) && mn >= T * 4) {
      let edge = 0; const e = T * 1.8;
      for (const i of pix) {
        const x = i % W, y = (i / W) | 0;
        if (x - x0 < e || x1 - x < e || y - y0 < e || y1 - y < e) edge++;
      }
      corner = edge / n >= .9 && n / (bw * bh) < .6;
    }
    const keep = mx >= big || corner || (n / (bw * bh) >= .75 && mn <= T * 1.8 && mx >= T * 3.5);
    if (keep) for (const i of pix) out[i] = 1;
  }
  return out;
}

// 가로 벽 찾기 (transpose=true 면 세로 벽).
// 가로로 minLen 이상 이어진 픽셀만 모은 뒤 연결된 덩어리 하나를 벽 하나로 본다.
// 문 자리처럼 굵기가 중간에 바뀌는 벽도 한 덩어리로 잡힌다.
function bands2(mask, W, H, T, minLen, transpose) {
  const n = transpose ? H : W, m = transpose ? W : H;
  const idx = (i, j) => (transpose ? i * W + j : j * W + i);
  const sel = new Uint8Array(W * H);
  for (let j = 0; j < m; j++) {
    for (let i = 0; i < n;) {
      if (!mask[idx(i, j)]) { i++; continue; }
      const s0 = i; while (i < n && mask[idx(i, j)]) i++;
      if (i - s0 >= minLen) for (let k = s0; k < i; k++) sel[idx(k, j)] = 1;
    }
  }
  const seen = new Uint8Array(W * H), stack = [];
  const out = [];
  for (let j = 0; j < m; j++) for (let i = 0; i < n; i++) {
    const st = idx(i, j);
    if (!sel[st] || seen[st]) continue;
    seen[st] = 1; stack.push(i, j);
    let cnt = 0, sumJ = 0, i0 = n, i1 = 0;
    const perCol = new Map();
    while (stack.length) {
      const jj = stack.pop(), ii = stack.pop();
      cnt++; sumJ += jj; if (ii < i0) i0 = ii; if (ii > i1) i1 = ii;
      perCol.set(ii, (perCol.get(ii) || 0) + 1);
      for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const a = ii + di, b = jj + dj;
        if (a < 0 || b < 0 || a >= n || b >= m) continue;
        const q = idx(a, b);
        if (sel[q] && !seen[q]) { seen[q] = 1; stack.push(a, b); }
      }
    }
    const len = i1 - i0 + 1;
    if (len < minLen) continue;
    // 굵기: 열마다 세로 픽셀 수의 중앙값 (굵기가 바뀌어도 대표값)
    const th = [...perCol.values()].sort((x, y) => x - y)[perCol.size >> 1];
    if (th < Math.max(2, T * .35) || th > T * 3.2) continue;
    // 덩어리가 너무 뭉툭하면(넓은 칠 영역) 벽이 아니다
    if (cnt / len > T * 3.2) continue;
    const c = sumJ / cnt + .5;
    out.push(transpose
      ? { a: { x: c, y: i0 }, b: { x: c, y: i1 + 1 }, t: th, dir: 'v' }
      : { a: { x: i0, y: c }, b: { x: i1 + 1, y: c }, t: th, dir: 'h' });
  }
  return out;
}

function mergeCollinear(list, T) {
  const res = [];
  const key = w => (w.dir === 'h' ? w.a.y : w.a.x);
  const lo = w => (w.dir === 'h' ? w.a.x : w.a.y);
  const hi = w => (w.dir === 'h' ? w.b.x : w.b.y);
  list.sort((p, q) => key(p) - key(q) || lo(p) - lo(q));
  for (const w of list) {
    const m = res.find(r => r.dir === w.dir && Math.abs(key(r) - key(w)) < T * .6 && lo(w) <= hi(r) + T * .6 && hi(w) >= lo(r) - T * .6);
    if (m) {
      const l = Math.min(lo(m), lo(w)), h = Math.max(hi(m), hi(w));
      if (m.dir === 'h') { m.a.x = l; m.b.x = h; } else { m.a.y = l; m.b.y = h; }
      m.t = Math.max(m.t, w.t);
    } else res.push({ ...w, a: { ...w.a }, b: { ...w.b } });
  }
  return res;
}

// 끝점을 근처 수직 벽의 중심선까지 늘리거나 줄인다
function snapEnds(walls, T) {
  const H = walls.filter(w => w.dir === 'h'), V = walls.filter(w => w.dir === 'v');
  const reach = T * 1.6;
  for (const h of H) {
    for (const end of ['a', 'b']) {
      const p = h[end];
      let best = null, bd = Infinity;
      for (const v of V) {
        if (p.y < v.a.y - reach || p.y > v.b.y + reach) continue;
        const d = Math.abs(v.a.x - p.x);
        if (d < reach + v.t / 2 && d < bd) { bd = d; best = v; }
      }
      if (best) p.x = best.a.x;
    }
  }
  for (const v of V) {
    for (const end of ['a', 'b']) {
      const p = v[end];
      let best = null, bd = Infinity;
      for (const h of H) {
        if (p.x < h.a.x - reach || p.x > h.b.x + reach) continue;
        const d = Math.abs(h.a.y - p.y);
        if (d < reach + h.t / 2 && d < bd) { bd = d; best = h; }
      }
      if (best) p.y = best.a.y;
    }
  }
  return walls.filter(w => Math.hypot(w.b.x - w.a.x, w.b.y - w.a.y) > T * 1.5);
}

/**
 * @param {HTMLImageElement} img
 * @param {{sensitivity?:number}} opts  sensitivity 0~1 (높을수록 옅은 선도 벽으로 봄)
 * @returns {{walls: Array, thicknessPx:number}} 좌표는 원본 이미지 픽셀 기준
 */
export function detectWalls(img, opts = {}) {
  const maxDim = 1400;
  const s = Math.min(1, maxDim / Math.max(img.naturalWidth, img.naturalHeight));
  const W = Math.round(img.naturalWidth * s), H = Math.round(img.naturalHeight * s);
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const g = c.getContext('2d', { willReadFrequently: true });
  g.fillStyle = '#fff'; g.fillRect(0, 0, W, H);
  g.drawImage(img, 0, 0, W, H);
  const data = g.getImageData(0, 0, W, H).data;
  const gray = new Uint8Array(W * H);
  for (let i = 0; i < W * H; i++) {
    const r = data[i * 4], gg = data[i * 4 + 1], b = data[i * 4 + 2];
    gray[i] = (r * .299 + gg * .587 + b * .114) | 0;
  }
  const sens = opts.sensitivity ?? .5;
  const th = Math.min(230, otsu(gray) * (.55 + sens * .6));
  let mask = new Uint8Array(W * H);
  for (let i = 0; i < W * H; i++) mask[i] = gray[i] < th ? 1 : 0;

  // 해칭(빗금) 벽을 메우기 위해 살짝 닫기 연산
  mask = morph(morph(mask, W, H, 1, false), W, H, 1, true);

  const T = estimateThickness(mask, W, H);
  const k = Math.max(1, Math.floor(T * .3));
  const openUp = m => dropSmallBlobs(morph(morph(m, W, H, k, true), W, H, k, false), W, H, T);
  // 꽉 찬 벽만 남긴 것(solid)과, 가는 두 줄로 그린 벽·창까지 채운 것(opened)
  const solid = openUp(mask);
  const opened = openUp(fillDoubleLines(mask, W, H, Math.round(T * 1.8), Math.round(T * 5)));

  const minLen = Math.max(T * 1.6, 10);
  let walls = [...bands2(opened, W, H, T, minLen, false), ...bands2(opened, W, H, T, minLen, true)];
  walls = mergeCollinear(walls, T);
  walls = snapEnds(walls, T);

  if (opts.debug) opts.debug({ W, H, gray, mask, opened, solid, T });
  const inv = 1 / s;
  // 얇은 선(문 호, 창문 선)까지 살아 있는 마스크로 픽셀을 조회한다 (원본 이미지 px 좌표)
  // 조회용 선 마스크: 진한 픽셀 + 주변보다 확실히 어두운 흐린 가는 선(문 호·창문 선)
  // 색이 고르게 칠해진 바닥은 주변과 차이가 없으므로 걸리지 않는다
  const line = new Uint8Array(W * H);
  {
    const R = 3, tmp = new Uint8Array(W * H), mx = new Uint8Array(W * H);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      let m = 0; for (let i = Math.max(0, x - R); i <= Math.min(W - 1, x + R); i++) if (gray[y * W + i] > m) m = gray[y * W + i];
      tmp[y * W + x] = m;
    }
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      let m = 0; for (let j = Math.max(0, y - R); j <= Math.min(H - 1, y + R); j++) if (tmp[j * W + x] > m) m = tmp[j * W + x];
      mx[y * W + x] = m;
    }
    for (let i = 0; i < W * H; i++) line[i] = mask[i] || (gray[i] < 235 && mx[i] - gray[i] > 40) ? 1 : 0;
  }
  // r: 주변 몇 px 까지 볼지 (기본 1 → 3×3, 0 → 그 픽셀만)
  const dark = (x, y, r = 1) => {
    const X = Math.round(x * s), Y = Math.round(y * s);
    for (let j = -r; j <= r; j++) for (let i = -r; i <= r; i++) {
      const xx = X + i, yy = Y + j;
      if (xx >= 0 && yy >= 0 && xx < W && yy < H && line[yy * W + xx]) return true;
    }
    return false;
  };
  const isSolid = (x, y) => {
    const X = Math.round(x * s), Y = Math.round(y * s);
    for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
      const xx = X + i, yy = Y + j;
      if (xx >= 0 && yy >= 0 && xx < W && yy < H && solid[yy * W + xx]) return true;
    }
    return false;
  };
  return {
    dark,
    solid: isSolid,
    pxStep: inv,
    thicknessPx: T * inv,
    walls: walls.map(w => ({
      a: { x: w.a.x * inv, y: w.a.y * inv },
      b: { x: w.b.x * inv, y: w.b.y * inv },
      t: w.t * inv,
    })),
  };
}

// ── 틈 분류 (미터 단위) ──────────────────────────────

const segDist = (p, w) => {
  const dx = w.b.x - w.a.x, dy = w.b.y - w.a.y, L2 = dx * dx + dy * dy || 1e-9;
  let t = ((p.x - w.a.x) * dx + (p.y - w.a.y) * dy) / L2;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(w.a.x + dx * t - p.x, w.a.y + dy * t - p.y);
};

// 중심 c, 반지름 r, 0°=방향 d0, 90°=방향 d1 인 1/4 호 위에 어두운 픽셀이 얼마나 있는지 (0~1)
function arcScore(dark, c, r, d0, d1) {
  const ring = (R) => {
    let hit = 0, n = 0;
    for (let deg = 12; deg <= 78; deg += 6) {
      const a = deg * Math.PI / 180, ca = Math.cos(a), sa = Math.sin(a);
      n++;
      if (dark(c.x + R * (ca * d0.x + sa * d1.x), c.y + R * (ca * d0.y + sa * d1.y))) hit++;
    }
    return hit / n;
  };
  // 호 주변이 선으로 빽빽하면(타일·해칭·치수선) 우연히 맞을 수 있으므로 안팎 대비를 본다
  const off = Math.max(ring(r * .72), ring(r * 1.28));
  let best = 0;
  for (const f of [.88, .95, 1, 1.06]) best = Math.max(best, ring(r * f));
  return best - off * .8;
}

/**
 * 벽 중심선 위의 틈 P1→P2 가 무엇인지 원본 도면을 보고 판단한다.
 * - 경첩에서 그린 1/4 호가 보이면 → 여닫이 문 (경첩 위치·여는 쪽까지)
 * - 벽 두께 안에 틈 전체를 가로지르는 가는 선이 있으면 → 창문
 * - 선이 있지만 끊겨 있으면(겹친 미닫이 문짝) → 미닫이 문
 *   (선 모양만으로는 창과 미닫이가 헷갈리므로 lines:true 로 표시해 두고, 호출한 쪽에서 바깥벽 여부로 최종 판단)
 * - 비어 있으면 → 문 없는 출입구(문으로 처리)
 * @returns {{type:'door'|'window'|'empty', hinge?:1|2, side?:1|-1}}
 */
export function classifyGap(P1, P2, thick, dark, step, arcOnly = false) {
  const L = Math.hypot(P2.x - P1.x, P2.y - P1.y);
  if (!dark || L < .1) return { type: 'empty' };
  const u = { x: (P2.x - P1.x) / L, y: (P2.y - P1.y) / L }, n = { x: -u.y, y: u.x };
  const neg = v => ({ x: -v.x, y: -v.y });

  // 1) 문 호
  let door = null;
  for (const hinge of [1, 2]) {
    const H0 = hinge === 1 ? P1 : P2, d0 = hinge === 1 ? u : neg(u);
    for (const side of [1, -1]) {
      const d1 = side > 0 ? n : neg(n);
      const c = { x: H0.x + d1.x * thick / 2, y: H0.y + d1.y * thick / 2 };
      const sc = arcScore(dark, c, L, d0, d1);
      if (sc >= .5 && (!door || sc > door.score)) door = { type: 'door', hinge, side, score: sc };
    }
  }
  if (door) return door;
  if (arcOnly) return { type: 'empty' };

  // 2) 벽 두께 안의 선
  const st = Math.max(step, .01);
  const half = thick * .45; // 벽 두께 안쪽만 (바닥 무늬 경계가 섞이지 않게)
  const rows = [];
  for (let o = -half; o <= half + 1e-9; o += st) rows.push(o);
  const rowHit = new Array(rows.length).fill(0), rowOn = new Array(rows.length).fill(false), rowBreak = new Array(rows.length).fill(0);
  let any = 0, cnt = 0, anyOn = false, anyBreak = 0;
  for (let s = L * .12; s <= L * .88; s += st) {
    cnt++;
    let hitAny = false;
    rows.forEach((o, k) => {
      // 선 하나하나를 따로 봐야 하므로 주변 픽셀은 보지 않는다
      const on = dark(P1.x + u.x * s + n.x * o, P1.y + u.y * s + n.y * o, 0);
      if (on) { rowHit[k]++; hitAny = true; }
      if (rowOn[k] && !on) rowBreak[k]++;
      rowOn[k] = on;
    });
    if (hitAny) any++;
    if (anyOn && !hitAny) anyBreak++;
    anyOn = hitAny;
  }
  if (!cnt) return { type: 'empty' };
  // 점선: 미터당 1.8번 넘게 끊기면 창문·문짝 선이 아니라 점선(확장선·숨은선)으로 본다
  const span = L * .76, dashy = b => b >= 4 && b / span > 1.8;
  const best = rowHit.indexOf(Math.max(...rowHit));
  const dashedRow = rowHit.some((h, k) => h / cnt >= .4 && dashy(rowBreak[k]));
  if (dashy(rowBreak[best]) || dashy(anyBreak) || dashedRow) return { type: 'empty', dashed: true };
  const maxRow = Math.max(...rowHit) / cnt, cover = any / cnt;
  if (maxRow >= .8) return { type: 'window', lines: true };
  if (cover >= .6) return { type: 'door', sliding: true, lines: true };
  return { type: 'empty' };
}

/**
 * 문짝(문을 열어 둔 모양으로 그린 굵은 선)이 짧은 벽으로 잘못 잡힌 것을 지운다.
 * 한쪽 끝만 다른 벽에 붙어 있고, 붙은 끝을 중심으로 문 호가 그려져 있으면 문짝으로 본다.
 */
export function removeDoorLeaves(walls, dark) {
  let removed = 0;
  // 점선(발코니 확장선 등) 조각: 0.5m 미만이고 어느 벽에도 닿지 않은 토막은 지운다
  for (let i = walls.length - 1; i >= 0; i--) {
    const w = walls[i];
    if (Math.hypot(w.b.x - w.a.x, w.b.y - w.a.y) >= .5) continue;
    const touch = p => walls.some(o => o !== w && segDist(p, o) < o.thickness / 2 + w.thickness / 2 + .02);
    if (!touch(w.a) && !touch(w.b)) { walls.splice(i, 1); removed++; }
  }
  if (!dark) return removed;
  for (let i = walls.length - 1; i >= 0; i--) {
    const w = walls[i];
    const L = Math.hypot(w.b.x - w.a.x, w.b.y - w.a.y);
    if (L < .45 || L > 1.3) continue;
    const touch = e => walls.find(o => o !== w && segDist(w[e], o) < o.thickness / 2 + w.thickness);
    for (const [e, f] of [['a', 'b'], ['b', 'a']]) {
      const o = touch(e);
      if (!o || touch(f)) continue;
      const A = w[e], v = { x: (w[f].x - A.x) / L, y: (w[f].y - A.y) / L };
      const oL = Math.hypot(o.b.x - o.a.x, o.b.y - o.a.y) || 1;
      const od = { x: (o.b.x - o.a.x) / oL, y: (o.b.y - o.a.y) / oL };
      // 문짝이 벽과 거의 평행하면 문짝이 아니다
      if (Math.abs(v.x * od.x + v.y * od.y) > .5) continue;
      const sc = Math.max(arcScore(dark, A, L, od, v), arcScore(dark, A, L, { x: -od.x, y: -od.y }, v));
      if (sc >= .5) { walls.splice(i, 1); removed++; break; }
    }
  }
  return removed;
}

/**
 * 자동 인식된 벽(미터 단위)의 틈을 정리한다.
 * - 벽 끝이 다른 벽에 닿지 않고 근처에 다른 벽이 있으면 이어 붙인다
 * - 원본 도면을 보고 그 틈이 문인지 창문인지 판단한다 (classifyGap)
 * - 1.3m 보다 넓은 틈은 창문이나 문 그림이 확인될 때만 잇는다 (최대 4m)
 * @param {Array<{a,b,thickness}>} walls  (직접 수정됨)
 * @param {{dark?:(x:number,y:number)=>boolean, step?:number}} probe  미터 좌표로 원본 도면 조회
 * @returns {Array<{wall, x, y, width, type, hinge?, flip?}>} 개구부 후보
 */
export function closeGaps(walls, probe = {}) {
  const found = [];
  const MAX = 1.3, MAX_WIDE = 4, OPEN_MIN = .55;
  const { dark, step = .02 } = probe;
  for (const w of walls) {
    for (const e of ['a', 'b']) {
      const p = w[e], q = e === 'a' ? w.b : w.a;
      const L = Math.hypot(p.x - q.x, p.y - q.y);
      if (L < .05) continue;
      const dx = (p.x - q.x) / L, dy = (p.y - q.y) / L;
      const touching = walls.filter(o => o !== w && segDist(p, o) < o.thickness / 2 + .03);
      // 다른 벽의 '끝'에만 닿은 모서리라면, 바로 앞(0.45m 이내)에 있는 벽까지 이어서 좁은 틈을 막는다
      let cornerOnly = false;
      if (touching.length) {
        cornerOnly = touching.every(o => {
          const oL = Math.hypot(o.b.x - o.a.x, o.b.y - o.a.y) || 1;
          const u = ((p.x - o.a.x) * (o.b.x - o.a.x) + (p.y - o.a.y) * (o.b.y - o.a.y)) / oL;
          return u < w.thickness + .05 || u > oL - w.thickness - .05;
        });
        if (!cornerOnly) continue;
      }
      let best = null;
      for (const o of walls) {
        if (o === w || touching.includes(o)) continue;
        if (cornerOnly) {
          const ox = o.b.x - o.a.x, oy = o.b.y - o.a.y, oL = Math.hypot(ox, oy) || 1;
          if (Math.abs(dx * oy / oL - dy * ox / oL) < .05) continue; // 모서리에서는 가로지르는 벽만
        }
        const ox = o.b.x - o.a.x, oy = o.b.y - o.a.y, oL = Math.hypot(ox, oy) || 1;
        const cross = dx * oy / oL - dy * ox / oL;
        if (Math.abs(cross) < .05) {
          // 같은 선 위의 벽: 가까운 끝점
          for (const r of [o.a, o.b]) {
            const s = (r.x - p.x) * dx + (r.y - p.y) * dy;
            const off = Math.abs(-(r.x - p.x) * dy + (r.y - p.y) * dx);
            if (s > 0 && off < Math.max(.06, w.thickness * .6) && (!best || s < best.s)) best = { s, point: { x: r.x, y: r.y }, gap: s };
          }
        } else {
          // 가로지르는 벽의 중심선과 만나는 점
          const den = dx * oy - dy * ox;
          const s = ((o.a.x - p.x) * oy - (o.a.y - p.y) * ox) / den;
          const u = ((o.a.x - p.x) * dy - (o.a.y - p.y) * dx) / den;
          if (s > 0 && u > -.02 && u < 1.02 && (!best || s < best.s))
            best = { s, point: { x: p.x + dx * s, y: p.y + dy * s }, gap: s - o.thickness / 2 / Math.abs(cross) };
        }
      }
      if (!best || best.s > MAX_WIDE) continue;
      if (cornerOnly) {
        if (best.s <= .45) w[e] = best.point;
        continue;
      }
      if (best.gap >= OPEN_MIN) {
        const P2 = { x: p.x + dx * best.gap, y: p.y + dy * best.gap };
        const cls = classifyGap(p, P2, w.thickness, dark, step);
        // 넓은 틈은 확실한 그림이 있을 때만 잇는다 (관계없는 벽끼리 붙는 것 방지)
        if (best.s > MAX && cls.type === 'empty') continue;
        if (cls.type === 'door' && cls.sliding && best.s > MAX && best.gap > 3.2) continue;
        const type = cls.type === 'window' ? 'window' : 'door';
        // 벽 방향 기준으로 경첩·여는 쪽 환산 (e==='b' 이면 틈 방향 = 벽 방향)
        const same = e === 'b';
        const hingeNearA = cls.hinge ? ((cls.hinge === 1) === same) : true;
        found.push({
          wall: w, x: p.x + dx * best.gap / 2, y: p.y + dy * best.gap / 2,
          width: type === 'door' && !cls.sliding ? Math.min(1.2, best.gap - .02) : best.gap - .02,
          type, hinge: hingeNearA ? 'a' : 'b', flip: cls.side ? (cls.side * (same ? 1 : -1)) < 0 : false,
          sliding: !!cls.sliding, lines: !!cls.lines, swing: !!cls.hinge,
        });
      } else if (best.s > MAX) continue;
      w[e] = best.point;
    }
  }
  return found;
}

/**
 * 가는 선으로만 그려진 벽 구간(꽉 찬 벽이 아닌 곳)을 살펴 문 호가 있으면 문, 바깥에 면하면 창문으로 본다.
 * 속이 빈 칸막이벽과 창문은 그림이 비슷하므로, 한쪽이 바깥(방이 아님)일 때만 창문으로 바꾼다.
 * @param walls  미터 단위 벽
 * @param openings  이미 넣은 개구부 [{wallId, t, width}] (겹치지 않게)
 * @param {{solid:(x,y)=>boolean, step:number}} probe
 * @param {(x,y)=>boolean} isRoom  그 점이 방 안인지
 * @returns {Array<{wall, x, y, width, type, hinge?, flip?}>}
 */
export function lineOpenings(walls, openings, probe, isRoom) {
  const out = [];
  const { solid, step } = probe;
  if (!solid) return out;
  const st = Math.max(step, .01);
  for (const w of walls) {
    const L = Math.hypot(w.b.x - w.a.x, w.b.y - w.a.y);
    if (L < .6) continue;
    const ux = (w.b.x - w.a.x) / L, uy = (w.b.y - w.a.y) / L, nx = -uy, ny = ux;
    const taken = openings.filter(o => o.wallId === w.id).map(o => [o.t * L - o.width / 2 - .05, o.t * L + o.width / 2 + .05]);
    const runs = [];
    let s0 = -1;
    const edge = w.thickness * .8; // 모서리(다른 벽과 겹치는 곳)는 건너뛴다
    for (let s = edge; s <= L - edge + 1e-9; s += st) {
      const thin = !solid(w.a.x + ux * s, w.a.y + uy * s) && !taken.some(([a, b]) => s >= a && s <= b);
      if (thin && s0 < 0) s0 = s;
      if (!thin && s0 >= 0) { runs.push([s0, s]); s0 = -1; }
    }
    if (s0 >= 0) runs.push([s0, L - edge]);
    // 아주 짧게 끊긴 곳(창틀 기호 등)은 이어서 본다
    const merged = [];
    for (const r of runs) {
      const last = merged[merged.length - 1];
      if (last && r[0] - last[1] < .15) last[1] = r[1]; else merged.push([...r]);
    }
    for (const [a, b] of merged) {
      const len = b - a;
      if (len < .45) continue;
      const m = (a + b) / 2, cx = w.a.x + ux * m, cy = w.a.y + uy * m, off = w.thickness / 2 + .15;
      const width = Math.min(len, L - .1);
      // 문틀을 두 줄로 그린 문: 구간 끝에서 그린 문 호가 보이면 문
      if (probe.dark && len <= 1.3) {
        const P1 = { x: w.a.x + ux * a, y: w.a.y + uy * a }, P2 = { x: w.a.x + ux * b, y: w.a.y + uy * b };
        const cls = classifyGap(P1, P2, w.thickness, probe.dark, step, true);
        if (cls.hinge) {
          out.push({ wall: w, x: cx, y: cy, width, type: 'door', hinge: cls.hinge === 1 ? 'a' : 'b', flip: cls.side < 0 });
          continue;
        }
      }
      const inP = isRoom(cx + nx * off, cy + ny * off), inN = isRoom(cx - nx * off, cy - ny * off);
      if (inP === inN) continue; // 양쪽 다 방(칸막이) 또는 양쪽 다 바깥
      out.push({ wall: w, x: cx, y: cy, width, type: 'window' });
    }
  }
  return out;
}

/**
 * 벽을 따라가며 문 호(1/4 원)를 직접 찾는다.
 * 문 자리를 벽과 같은 굵은 선(문틀·문턱)으로 그린 도면에서도 문을 찾기 위한 단계.
 * 호가 보이고, 그 구간의 벽이 다른 곳보다 얇거나 비어 있을 때만 문으로 본다
 * (문짝이 열려 붙는 옆 벽에 같은 호가 걸려 잘못 잡히는 것을 막기 위해).
 * @param walls  미터 단위 벽
 * @param openings  이미 넣은 개구부 [{wallId, t, width}]
 * @param {{dark, step}} probe
 * @returns {Array<{wall, x, y, width, hinge:'a'|'b', flip:boolean}>}
 */
export function scanDoorArcs(walls, openings, probe) {
  const { dark, step = .02 } = probe;
  if (!dark) return [];
  const st = Math.max(step, .01);
  const cands = [];
  // 벽 단면에서 어두운 두께(m)
  const crossThick = (w, ux, uy, nx, ny, s0, s1) => {
    let sum = 0, n = 0;
    const lim = w.thickness * .75;
    for (let s = s0; s <= s1; s += st * 2) {
      let c = 0;
      for (let o = -lim; o <= lim; o += st) if (dark(w.a.x + ux * s + nx * o, w.a.y + uy * s + ny * o, 0)) c++;
      sum += c * st; n++;
    }
    return n ? sum / n : 0;
  };
  for (const w of walls) {
    const L = Math.hypot(w.b.x - w.a.x, w.b.y - w.a.y);
    if (L < .6) continue;
    const ux = (w.b.x - w.a.x) / L, uy = (w.b.y - w.a.y) / L, nx = -uy, ny = ux;
    const taken = openings.filter(o => o.wallId === w.id).map(o => [o.t * L - o.width / 2, o.t * L + o.width / 2]);
    // 이 벽의 평소 두께(문이 없는 곳 기준): 전체 단면 두께의 상위값
    const ref = Math.min(w.thickness, crossThick(w, ux, uy, nx, ny, 0, L) * 1.1) || w.thickness;
    for (let s = 0; s <= L; s += st * 2) {
      for (const dir of [1, -1]) {
        for (const side of [1, -1]) {
          const d0 = { x: ux * dir, y: uy * dir }, d1 = { x: nx * side, y: ny * side };
          const c = { x: w.a.x + ux * s + d1.x * w.thickness / 2, y: w.a.y + uy * s + d1.y * w.thickness / 2 };
          for (let r = .6; r <= 1.15; r += .04) {
            const e = s + dir * r;
            if (e < -.05 || e > L + .05) continue;
            // 빠른 1차 검사: 호 위 7점
            let q = 0;
            for (let deg = 15; deg <= 75; deg += 10) {
              const a = deg * Math.PI / 180;
              if (dark(c.x + r * (Math.cos(a) * d0.x + Math.sin(a) * d1.x), c.y + r * (Math.cos(a) * d0.y + Math.sin(a) * d1.y))) q++;
            }
            if (q < 5) continue;
            const sc = arcScore(dark, c, r, d0, d1);
            if (sc < .55) continue;
            // 문이 쓸고 지나가는 부채꼴 안쪽은 비어 있어야 한다 (기호 상자·글자·설비 제외)
            let sweep = 0, sweepN = 0;
            for (const f of [.4, .55, .7]) for (let deg = 20; deg <= 70; deg += 10) {
              const a = deg * Math.PI / 180; sweepN++;
              if (dark(c.x + r * f * (Math.cos(a) * d0.x + Math.sin(a) * d1.x), c.y + r * f * (Math.cos(a) * d0.y + Math.sin(a) * d1.y), 0)) sweep++;
            }
            if (sweep / sweepN > .35) continue; // 욕실 타일 줄 정도는 허용
            const lo = Math.min(s, e), hi = Math.max(s, e);
            if (taken.some(([a, b]) => hi > a + .05 && lo < b - .05)) continue;
            // 문 구간의 벽은 바로 옆 벽보다 확실히 얇거나 비어 있어야 한다
            const inner = crossThick(w, ux, uy, nx, ny, lo + r * .15, hi - r * .15);
            const near = [];
            if (lo - .35 >= 0) near.push(crossThick(w, ux, uy, nx, ny, lo - .35, lo - .08));
            if (hi + .35 <= L) near.push(crossThick(w, ux, uy, nx, ny, hi + .08, hi + .35));
            const beside = near.length ? Math.max(...near) : ref;
            if (inner > beside * .82) continue;
            cands.push({ w, s, e, lo, hi, dir, side, r, sc });
          }
        }
      }
    }
  }
  cands.sort((p, q) => q.sc - p.sc);
  const out = [], used = [];
  for (const k of cands) {
    if (used.some(u => u.w === k.w && k.hi > u.lo + .05 && k.lo < u.hi - .05)) continue;
    // 다른 벽에 이미 잡은 같은 호(경첩이 같은 자리)면 건너뛴다
    const hx = k.w.a.x + (k.w.b.x - k.w.a.x) * (k.s / Math.hypot(k.w.b.x - k.w.a.x, k.w.b.y - k.w.a.y));
    const hy = k.w.a.y + (k.w.b.y - k.w.a.y) * (k.s / Math.hypot(k.w.b.x - k.w.a.x, k.w.b.y - k.w.a.y));
    if (used.some(u => Math.hypot(u.hx - hx, u.hy - hy) < .25 && Math.abs(u.r - k.r) < .2)) continue;
    used.push({ ...k, hx, hy });
    const L = Math.hypot(k.w.b.x - k.w.a.x, k.w.b.y - k.w.a.y), m = (k.lo + k.hi) / 2;
    out.push({
      wall: k.w, x: k.w.a.x + (k.w.b.x - k.w.a.x) * m / L, y: k.w.a.y + (k.w.b.y - k.w.a.y) * m / L,
      width: k.r, hinge: k.dir > 0 ? 'a' : 'b', flip: k.side < 0,
    });
  }
  return out;
}
