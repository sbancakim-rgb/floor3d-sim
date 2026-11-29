// 바닥재·벽지 재질: 캔버스로 직접 그린 텍스처 (외부 이미지 없이 오프라인 동작)
import * as THREE from '../vendor/three.module.js';

function canvas(w, h, draw) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d');
  draw(g, w, h);
  return c;
}

// 시드 고정 난수 (매번 같은 무늬)
function rng(seed) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}

function shade(hex, amt) {
  const n = parseInt(hex.slice(1), 16);
  let r = (n >> 16) + amt, g = ((n >> 8) & 255) + amt, b = (n & 255) + amt;
  r = Math.max(0, Math.min(255, r)); g = Math.max(0, Math.min(255, g)); b = Math.max(0, Math.min(255, b));
  return `rgb(${r|0},${g|0},${b|0})`;
}

function noise(g, w, h, alpha, seed = 1) {
  const r = rng(seed);
  for (let i = 0; i < w * h / 6; i++) {
    g.fillStyle = r() > .5 ? `rgba(255,255,255,${alpha})` : `rgba(0,0,0,${alpha})`;
    g.fillRect(r() * w, r() * h, 1 + r() * 2, 1);
  }
}

// 원목 마루: 판재 배치
function planks(base, opts = {}) {
  const { rows = 8, seed = 3, grain = true } = opts;
  return canvas(512, 512, (g, w, h) => {
    const r = rng(seed);
    const ph = h / rows;
    for (let i = 0; i < rows; i++) {
      let x = -r() * 300;
      while (x < w) {
        const len = 180 + r() * 220;
        g.fillStyle = shade(base, (r() - .5) * 34);
        g.fillRect(x, i * ph, len, ph);
        if (grain) {
          for (let k = 0; k < 9; k++) {
            g.strokeStyle = `rgba(60,30,10,${.05 + r() * .08})`;
            g.lineWidth = 1;
            g.beginPath();
            const yy = i * ph + r() * ph;
            g.moveTo(x, yy);
            g.bezierCurveTo(x + len * .3, yy + (r() - .5) * 6, x + len * .7, yy + (r() - .5) * 6, x + len, yy);
            g.stroke();
          }
        }
        g.fillStyle = 'rgba(40,20,5,.35)';
        g.fillRect(x, i * ph, 2, ph);
        x += len;
      }
      g.fillStyle = 'rgba(40,20,5,.3)';
      g.fillRect(0, i * ph, w, 2);
    }
  });
}

// 바스켓위브 파케이: 정사각 칸마다 판재 방향을 번갈아 배치
function parquet(base) {
  return canvas(512, 512, (g, w, h) => {
    const r = rng(9);
    const S = 128, n = 4, T = S / n;
    g.strokeStyle = 'rgba(40,20,5,.35)';
    for (let i = 0; i < w / S; i++) for (let j = 0; j < h / S; j++) {
      const vertical = (i + j) % 2 === 0;
      for (let k = 0; k < n; k++) {
        g.fillStyle = shade(base, (r() - .5) * 36);
        const x = i * S + (vertical ? k * T : 0), y = j * S + (vertical ? 0 : k * T);
        const ww = vertical ? T : S, hh = vertical ? S : T;
        g.fillRect(x, y, ww, hh);
        g.strokeRect(x + .5, y + .5, ww - 1, hh - 1);
      }
    }
  });
}

function tiles(base, grout, n = 4, seed = 5, marble = false) {
  return canvas(512, 512, (g, w, h) => {
    const r = rng(seed);
    g.fillStyle = grout; g.fillRect(0, 0, w, h);
    const s = w / n;
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
      g.fillStyle = shade(base, (r() - .5) * 10);
      g.fillRect(i * s + 2, j * s + 2, s - 4, s - 4);
      if (marble) {
        for (let k = 0; k < 4; k++) {
          g.strokeStyle = `rgba(120,120,130,${.12 + r() * .18})`;
          g.lineWidth = .6 + r() * 1.6;
          g.beginPath();
          let x = i * s + r() * s, y = j * s;
          g.moveTo(x, y);
          for (let q = 0; q < 6; q++) { x += (r() - .5) * 40; y += s / 6; g.lineTo(x, y); }
          g.stroke();
        }
      }
    }
    noise(g, w, h, .03, seed);
  });
}

function solid(color, grain = .025, seed = 2) {
  return canvas(256, 256, (g, w, h) => {
    g.fillStyle = color; g.fillRect(0, 0, w, h);
    noise(g, w, h, grain, seed);
  });
}

function stripes(a, b, n = 8) {
  return canvas(256, 256, (g, w, h) => {
    for (let i = 0; i < n; i++) { g.fillStyle = i % 2 ? b : a; g.fillRect(i * w / n, 0, w / n, h); }
    noise(g, w, h, .02);
  });
}

function brick(color, mortar) {
  return canvas(512, 512, (g, w, h) => {
    const r = rng(11);
    g.fillStyle = mortar; g.fillRect(0, 0, w, h);
    const bh = 32, bw = 96;
    for (let row = 0; row < h / bh; row++) {
      const off = row % 2 ? bw / 2 : 0;
      for (let x = -bw; x < w + bw; x += bw) {
        g.fillStyle = shade(color, (r() - .5) * 40);
        g.fillRect(x + off + 3, row * bh + 3, bw - 6, bh - 6);
      }
    }
    noise(g, w, h, .05, 4);
  });
}

function damask(base, ink) {
  return canvas(256, 256, (g, w, h) => {
    g.fillStyle = base; g.fillRect(0, 0, w, h);
    g.fillStyle = ink;
    const motif = (cx, cy) => {
      g.beginPath();
      g.ellipse(cx, cy, 18, 34, 0, 0, Math.PI * 2); g.fill();
      g.beginPath();
      g.ellipse(cx, cy, 34, 12, 0, 0, Math.PI * 2); g.fill();
    };
    motif(64, 64); motif(192, 192); motif(192, -64); motif(-64, 192); motif(64, 320); motif(320, 64);
    noise(g, w, h, .02);
  });
}

function carpet(color) {
  return canvas(256, 256, (g, w, h) => {
    g.fillStyle = color; g.fillRect(0, 0, w, h);
    noise(g, w, h, .09, 7);
    noise(g, w, h, .06, 8);
  });
}

function concrete() {
  return canvas(512, 512, (g, w, h) => {
    g.fillStyle = '#9a9a96'; g.fillRect(0, 0, w, h);
    const r = rng(21);
    for (let i = 0; i < 400; i++) {
      g.fillStyle = `rgba(${r() > .5 ? 255 : 0},${r() > .5 ? 255 : 0},${r() > .5 ? 255 : 0},.025)`;
      g.beginPath(); g.arc(r() * w, r() * h, 4 + r() * 40, 0, 7); g.fill();
    }
    noise(g, w, h, .06, 22);
  });
}

// 강마루·강화마루: 폭이 좁고 결이 은은한 판재 (contrast 로 판재 간 색 차이)
function engineered(base, { rows = 10, seed = 5, contrast = 22, knots = false, bevel = .28 } = {}) {
  return canvas(512, 512, (g, w, h) => {
    const r = rng(seed), ph = h / rows;
    for (let i = 0; i < rows; i++) {
      let x = -r() * 400;
      while (x < w) {
        const len = 260 + r() * 260;
        g.fillStyle = shade(base, (r() - .5) * contrast);
        g.fillRect(x, i * ph, len, ph);
        // 나뭇결: 길고 부드러운 곡선 여러 개
        for (let k = 0; k < 14; k++) {
          g.strokeStyle = `rgba(70,40,15,${.03 + r() * .06})`;
          g.lineWidth = .6 + r();
          const yy = i * ph + r() * ph;
          g.beginPath(); g.moveTo(x, yy);
          g.bezierCurveTo(x + len * .33, yy + (r() - .5) * ph * .5, x + len * .66, yy + (r() - .5) * ph * .5, x + len, yy + (r() - .5) * 3);
          g.stroke();
        }
        if (knots && r() < .35) {
          const kx = x + r() * len, ky = i * ph + ph / 2;
          g.fillStyle = 'rgba(60,35,15,.35)';
          g.beginPath(); g.ellipse(kx, ky, 6 + r() * 6, 2.5 + r() * 2, 0, 0, 7); g.fill();
        }
        g.fillStyle = `rgba(30,15,5,${bevel})`;
        g.fillRect(x, i * ph, 1.5, ph);
        x += len;
      }
      g.fillStyle = `rgba(30,15,5,${bevel})`;
      g.fillRect(0, i * ph, w, 1.5);
    }
    noise(g, w, h, .015, seed);
  });
}

// 헤링본: 판재를 ㅅ자로 엇갈려 배치
function herringbone(base, { seed = 4, contrast = 30, line = .3 } = {}) {
  // 가로 판재(L×T)와 세로 판재(T×L)를 계단식으로 반복: 격자 벡터 (T,T), (L,-L) → 512px 에서 이음새 없음
  return canvas(512, 512, (g, w, h) => {
    const r = rng(seed);
    const L = 128, T = 32;
    g.fillStyle = base; g.fillRect(0, 0, w, h);
    const plank = (x, y, pw, ph, vertical) => {
      g.fillStyle = shade(base, (r() - .5) * contrast);
      g.fillRect(x, y, pw, ph);
      for (let k = 0; k < 4; k++) {
        g.strokeStyle = `rgba(70,40,15,${.04 + r() * .05})`; g.lineWidth = 1;
        g.beginPath();
        if (vertical) { const xx = x + r() * pw; g.moveTo(xx, y); g.lineTo(xx + (r() - .5) * 3, y + ph); }
        else { const yy = y + r() * ph; g.moveTo(x, yy); g.lineTo(x + pw, yy + (r() - .5) * 3); }
        g.stroke();
      }
      g.strokeStyle = `rgba(40,20,5,${line})`; g.strokeRect(x + .5, y + .5, pw - 1, ph - 1);
    };
    for (let a = -24; a < 24; a++) for (let b = -8; b < 8; b++) {
      const ox = a * T + b * L, oy = a * T - b * L;
      if (ox > w + L || oy > h + L || ox < -2 * L || oy < -2 * L) continue;
      plank(ox, oy, L, T, false);
      plank(ox, oy + T, T, L, true);
    }
    noise(g, w, h, .015, seed);
  });
}

// 쉐브론: 끝이 사선으로 맞물리는 V자 판재
function chevron(base, { seed = 6, contrast = 26 } = {}) {
  return canvas(512, 512, (g, w, h) => {
    const r = rng(seed);
    const cw = 128, rh = 32;
    for (let c = 0; c < w / cw; c++) for (let j = -2; j < h / rh + 2; j++) {
      const x0 = c * cw, y0 = j * rh;
      for (const side of [0, 1]) {
        g.fillStyle = shade(base, (r() - .5) * contrast);
        g.beginPath();
        if (!side) { g.moveTo(x0, y0); g.lineTo(x0 + cw / 2, y0 + rh); g.lineTo(x0 + cw / 2, y0 + rh * 2); g.lineTo(x0, y0 + rh); }
        else { g.moveTo(x0 + cw / 2, y0 + rh); g.lineTo(x0 + cw, y0); g.lineTo(x0 + cw, y0 + rh); g.lineTo(x0 + cw / 2, y0 + rh * 2); }
        g.closePath(); g.fill();
        g.strokeStyle = 'rgba(40,20,5,.3)'; g.stroke();
      }
    }
    noise(g, w, h, .015, seed);
  });
}

// 테라조: 바탕에 크고 작은 돌 조각
function terrazzo(base, chips = ['#8a8f96', '#c9b8a0', '#e8e2d6', '#6b6f75', '#b07a5a']) {
  return canvas(512, 512, (g, w, h) => {
    const r = rng(17);
    g.fillStyle = base; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 900; i++) {
      g.fillStyle = chips[(r() * chips.length) | 0];
      const x = r() * w, y = r() * h, s = 1.5 + r() * (r() < .1 ? 12 : 5);
      g.beginPath();
      for (let k = 0; k < 5; k++) { const a = k / 5 * Math.PI * 2 + r(); const rr = s * (.6 + r() * .5); k ? g.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr) : g.moveTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr); }
      g.closePath(); g.fill();
    }
    noise(g, w, h, .02, 18);
  });
}

// 큰 판 타일(포세린·폴리싱): 줄눈이 얇고 은은한 결
function bigTile(base, grout, { cols = 1, rows = 2, veins = 0, seed = 12 } = {}) {
  return canvas(512, 512, (g, w, h) => {
    const r = rng(seed);
    g.fillStyle = grout; g.fillRect(0, 0, w, h);
    const tw = w / cols, th = h / rows;
    for (let i = 0; i < cols; i++) for (let j = 0; j < rows; j++) {
      g.fillStyle = shade(base, (r() - .5) * 6);
      g.fillRect(i * tw + 1, j * th + 1, tw - 2, th - 2);
      for (let k = 0; k < veins; k++) {
        g.strokeStyle = `rgba(110,110,120,${.1 + r() * .2})`;
        g.lineWidth = .5 + r() * 2;
        g.beginPath();
        let x = i * tw + r() * tw, y = j * th;
        g.moveTo(x, y);
        for (let q = 0; q < 10; q++) { x += (r() - .5) * 50; y += th / 10; g.lineTo(x, y); }
        g.stroke();
      }
    }
    noise(g, w, h, .02, seed);
  });
}

// 헥사곤(육각) 타일
function hexTile(base, grout) {
  return canvas(512, 512, (g, w, h) => {
    const r = rng(23);
    g.fillStyle = grout; g.fillRect(0, 0, w, h);
    const R = 32, dx = R * Math.sqrt(3), dy = R * 1.5;
    for (let j = -1; j < h / dy + 1; j++) for (let i = -1; i < w / dx + 1; i++) {
      const cx = i * dx + (j % 2 ? dx / 2 : 0), cy = j * dy;
      g.fillStyle = shade(base, (r() - .5) * 10);
      g.beginPath();
      for (let k = 0; k < 6; k++) { const a = Math.PI / 6 + k * Math.PI / 3; const px = cx + Math.cos(a) * (R - 2), py = cy + Math.sin(a) * (R - 2); k ? g.lineTo(px, py) : g.moveTo(px, py); }
      g.closePath(); g.fill();
    }
  });
}

// 실크·디아망 스타일: 은은한 엠보 무늬 + 펄 광택 (pattern: sand | weave | diamond | wave)
function silk(base, pattern = 'sand', seed = 30) {
  return canvas(256, 256, (g, w, h) => {
    const r = rng(seed);
    g.fillStyle = base; g.fillRect(0, 0, w, h);
    if (pattern === 'weave') {
      for (let y = 0; y < h; y += 2) { g.fillStyle = `rgba(0,0,0,${.015 + r() * .02})`; g.fillRect(0, y, w, 1); }
      for (let x = 0; x < w; x += 3) { g.fillStyle = `rgba(255,255,255,${.02 + r() * .03})`; g.fillRect(x, 0, 1, h); }
    } else if (pattern === 'diamond') {
      g.strokeStyle = 'rgba(255,255,255,.22)'; g.lineWidth = 1;
      for (let i = -h; i < w + h; i += 16) { g.beginPath(); g.moveTo(i, 0); g.lineTo(i + h, h); g.stroke(); g.beginPath(); g.moveTo(i + h, 0); g.lineTo(i, h); g.stroke(); }
      g.strokeStyle = 'rgba(0,0,0,.05)';
      for (let i = -h + 1; i < w + h; i += 16) { g.beginPath(); g.moveTo(i, 0); g.lineTo(i + h, h); g.stroke(); }
    } else if (pattern === 'wave') {
      for (let y = 0; y < h; y += 6) {
        g.strokeStyle = `rgba(255,255,255,${.12 + r() * .08})`; g.lineWidth = 1;
        g.beginPath();
        for (let x = 0; x <= w; x += 4) { const yy = y + Math.sin(x / 18 + y / 7) * 2; x ? g.lineTo(x, yy) : g.moveTo(x, yy); }
        g.stroke();
      }
    }
    // 펄 반짝임
    for (let i = 0; i < 900; i++) { g.fillStyle = `rgba(255,255,255,${.05 + r() * .12})`; g.fillRect(r() * w, r() * h, 1, 1); }
    noise(g, w, h, .02, seed);
  });
}

// 린넨·패브릭 벽지
function linen(base, seed = 40) {
  return canvas(256, 256, (g, w, h) => {
    const r = rng(seed);
    g.fillStyle = base; g.fillRect(0, 0, w, h);
    for (let y = 0; y < h; y++) { g.fillStyle = `rgba(${r() > .5 ? '255,255,255' : '0,0,0'},${r() * .05})`; g.fillRect(0, y, w, 1); }
    for (let x = 0; x < w; x++) { g.fillStyle = `rgba(${r() > .5 ? '255,255,255' : '0,0,0'},${r() * .04})`; g.fillRect(x, 0, 1, h); }
    for (let i = 0; i < 60; i++) { g.fillStyle = 'rgba(0,0,0,.06)'; g.fillRect(r() * w, r() * h, 6 + r() * 20, 1); }
  });
}

// 규조토·석회 미장: 얼룩진 질감
function plaster(base, seed = 50) {
  return canvas(512, 512, (g, w, h) => {
    const r = rng(seed);
    g.fillStyle = base; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 260; i++) {
      g.fillStyle = `rgba(${r() > .5 ? '255,255,255' : '90,80,70'},${.02 + r() * .035})`;
      g.beginPath(); g.ellipse(r() * w, r() * h, 10 + r() * 60, 6 + r() * 30, r() * 3, 0, 7); g.fill();
    }
    noise(g, w, h, .04, seed);
  });
}

// 한지: 섬유 결
function hanji(base) {
  return canvas(256, 256, (g, w, h) => {
    const r = rng(61);
    g.fillStyle = base; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 220; i++) {
      g.strokeStyle = `rgba(150,130,100,${.08 + r() * .12})`; g.lineWidth = .5;
      g.beginPath(); const x = r() * w, y = r() * h; g.moveTo(x, y);
      g.bezierCurveTo(x + (r() - .5) * 30, y + (r() - .5) * 30, x + (r() - .5) * 30, y + (r() - .5) * 30, x + (r() - .5) * 40, y + (r() - .5) * 40);
      g.stroke();
    }
    noise(g, w, h, .02, 62);
  });
}

// 템바보드(둥근 세로 홈) / 우드 루버(슬랫)
function fluted(base, { n = 16, slat = false, seed = 70 } = {}) {
  return canvas(256, 256, (g, w, h) => {
    const r = rng(seed);
    const sw = w / n;
    if (slat) { g.fillStyle = '#1e1a17'; g.fillRect(0, 0, w, h); }
    for (let i = 0; i < n; i++) {
      if (slat) {
        g.fillStyle = shade(base, (r() - .5) * 24);
        g.fillRect(i * sw + 2, 0, sw - 4, h);
        for (let k = 0; k < 3; k++) { g.fillStyle = 'rgba(60,35,15,.08)'; g.fillRect(i * sw + 2 + r() * (sw - 6), 0, 1, h); }
      } else {
        const grd = g.createLinearGradient(i * sw, 0, (i + 1) * sw, 0);
        grd.addColorStop(0, shade(base, -26)); grd.addColorStop(.45, shade(base, 10)); grd.addColorStop(1, shade(base, -18));
        g.fillStyle = grd; g.fillRect(i * sw, 0, sw, h);
      }
    }
    noise(g, w, h, .015, seed);
  });
}

// 패턴 벽지: 체크·기하학·작은 꽃
function pattern(kind, base, ink) {
  return canvas(256, 256, (g, w, h) => {
    g.fillStyle = base; g.fillRect(0, 0, w, h);
    g.strokeStyle = ink; g.fillStyle = ink;
    if (kind === 'check') {
      g.globalAlpha = .35;
      for (let i = 0; i < 4; i++) { g.fillRect(i * 64 + 20, 0, 24, h); g.fillRect(0, i * 64 + 20, w, 24); }
      g.globalAlpha = .6; g.lineWidth = 1;
      for (let i = 0; i < 4; i++) { g.beginPath(); g.moveTo(i * 64 + 5, 0); g.lineTo(i * 64 + 5, h); g.moveTo(0, i * 64 + 5); g.lineTo(w, i * 64 + 5); g.stroke(); }
    } else if (kind === 'geo') {
      g.lineWidth = 1.2; g.globalAlpha = .55;
      for (let j = 0; j < 5; j++) for (let i = 0; i < 5; i++) {
        const cx = i * 64 + (j % 2 ? 32 : 0), cy = j * 64 * .87;
        g.beginPath();
        for (let k = 0; k < 6; k++) { const a = k * Math.PI / 3; k ? g.lineTo(cx + Math.cos(a) * 30, cy + Math.sin(a) * 30) : g.moveTo(cx + 30, cy); }
        g.closePath(); g.stroke();
      }
    } else if (kind === 'floral') {
      const r = rng(81); g.globalAlpha = .55;
      for (let i = 0; i < 14; i++) {
        const cx = r() * w, cy = r() * h;
        for (let k = 0; k < 5; k++) { const a = k / 5 * Math.PI * 2; g.beginPath(); g.ellipse(cx + Math.cos(a) * 6, cy + Math.sin(a) * 6, 5, 3, a, 0, 7); g.fill(); }
        g.globalAlpha = .3; g.beginPath(); g.moveTo(cx, cy + 8); g.quadraticCurveTo(cx + 8, cy + 18, cx + 2, cy + 28); g.stroke(); g.globalAlpha = .55;
      }
    } else if (kind === 'herring') {
      g.globalAlpha = .25; g.lineWidth = 1.5;
      for (let y = 0; y < h; y += 16) for (let x = 0; x < w; x += 32) { g.beginPath(); g.moveTo(x, y + 16); g.lineTo(x + 16, y); g.lineTo(x + 32, y + 16); g.stroke(); }
    }
    g.globalAlpha = 1;
    noise(g, w, h, .02);
  });
}

// size: 텍스처 한 장이 덮는 실제 크기(m)
export const FLOORS = [
  // 마루
  { group: '마루', id: 'oak', name: '오크 원목마루', make: () => planks('#c49a6c'), size: 1.6, rough: .65 },
  { group: '마루', id: 'eng-whiteoak', name: '강마루 화이트오크', make: () => engineered('#d9c4a4', { seed: 3 }), size: 1.9, rough: .55 },
  { group: '마루', id: 'eng-natural', name: '강마루 내추럴오크', make: () => engineered('#c39a6b', { seed: 8, knots: true }), size: 1.9, rough: .55 },
  { group: '마루', id: 'eng-gray', name: '강마루 그레이오크', make: () => engineered('#a9a39a', { seed: 11, contrast: 16 }), size: 1.9, rough: .55 },
  { group: '마루', id: 'eng-smoke', name: '강마루 스모크오크', make: () => engineered('#8a6f58', { seed: 14, knots: true }), size: 1.9, rough: .55 },
  { group: '마루', id: 'eng-teak', name: '강마루 티크', make: () => engineered('#9a6a3e', { seed: 19, contrast: 30 }), size: 1.9, rough: .5 },
  { group: '마루', id: 'eng-white', name: '강마루 화이트워시', make: () => engineered('#e7e0d4', { seed: 22, contrast: 12, bevel: .15 }), size: 1.9, rough: .55 },
  { group: '마루', id: 'laminate', name: '강화마루 메이플', make: () => engineered('#d8b98d', { seed: 25, rows: 8, contrast: 14 }), size: 1.8, rough: .45 },
  { group: '마루', id: 'wide-oak', name: '광폭 원목마루', make: () => engineered('#b98d5f', { seed: 28, rows: 5, knots: true }), size: 2.2, rough: .6 },
  { group: '마루', id: 'walnut', name: '월넛 마루', make: () => planks('#6e4a32', { seed: 7 }), size: 1.6, rough: .6 },
  { group: '마루', id: 'ash', name: '화이트 애쉬', make: () => planks('#ddd0bd', { seed: 13 }), size: 1.6, rough: .7 },
  { group: '마루', id: 'herringbone', name: '헤링본 마루(오크)', make: () => herringbone('#c49a6c'), size: 1.2, rough: .55 },
  { group: '마루', id: 'herringbone-w', name: '헤링본 마루(화이트)', make: () => herringbone('#e0d4c0', { contrast: 18, line: .18 }), size: 1.2, rough: .55 },
  { group: '마루', id: 'chevron', name: '쉐브론 마루', make: () => chevron('#b98a5e'), size: 1.2, rough: .55 },
  { group: '마루', id: 'parquet', name: '파케이 마루', make: () => parquet('#b98a5e'), size: 1.4, rough: .6 },
  // 타일·석재
  { group: '타일·석재', id: 'porcelain-600', name: '포세린 600×1200 라이트', make: () => bigTile('#e6e2db', '#d2cdc4', { cols: 2, rows: 2 }), size: 2.4, rough: .35 },
  { group: '타일·석재', id: 'polish', name: '폴리싱 타일(유광)', make: () => bigTile('#f3f1ec', '#dcd8cf', { cols: 2, rows: 2 }), size: 1.6, rough: .08 },
  { group: '타일·석재', id: 'bianco', name: '비앙코 대리석', make: () => bigTile('#f2f0eb', '#e0dcd4', { cols: 1, rows: 1, veins: 7 }), size: 1.2, rough: .12 },
  { group: '타일·석재', id: 'nero', name: '네로 마퀴나(블랙)', make: () => bigTile('#202124', '#141416', { cols: 1, rows: 1, veins: 0, seed: 2 }), size: 1.2, rough: .15 },
  { group: '타일·석재', id: 'marble', name: '대리석 타일', make: () => tiles('#f1efe9', '#d8d4cc', 2, 8, true), size: 1.6, rough: .15 },
  { group: '타일·석재', id: 'terrazzo', name: '테라조', make: () => terrazzo('#e4ded3'), size: 1.2, rough: .3 },
  { group: '타일·석재', id: 'tile-white', name: '화이트 타일', make: () => tiles('#eeeeea', '#cfcfca', 4), size: 2.4, rough: .3 },
  { group: '타일·석재', id: 'tile-gray', name: '그레이 포세린', make: () => tiles('#8c8c88', '#6e6e6a', 2, 3), size: 1.2, rough: .4 },
  { group: '타일·석재', id: 'hex', name: '헥사곤 타일', make: () => hexTile('#efefec', '#c8c6c0'), size: .9, rough: .3 },
  // 장판·기타
  { group: '장판·기타', id: 'vinyl-oak', name: '장판(우드 무늬)', make: () => engineered('#cfae84', { seed: 33, contrast: 10, bevel: .08 }), size: 1.8, rough: .35 },
  { group: '장판·기타', id: 'vinyl-plain', name: '장판(베이지 무지)', make: () => solid('#d8cbb3', .03, 5), size: 2, rough: .35 },
  { group: '장판·기타', id: 'deco', name: '데코타일(베이지)', make: () => tiles('#d9c7a8', '#c4b190', 2, 4), size: .9, rough: .55 },
  { group: '장판·기타', id: 'concrete', name: '폴리싱 콘크리트', make: concrete, size: 3, rough: .5 },
  { group: '장판·기타', id: 'epoxy', name: '에폭시(라이트 그레이)', make: () => solid('#c9cacb', .015, 9), size: 3, rough: .12 },
  { group: '장판·기타', id: 'carpet', name: '카펫(그레이)', make: () => carpet('#8d8f94'), size: 1, rough: .95 },
  { group: '장판·기타', id: 'carpet-tile', name: '카펫 타일', make: () => tiles('#6f747c', '#5d6168', 4, 6), size: 2, rough: .95 },
  // 실제 집 사진에서 뽑은 재질 (REAL 탭에서 자동으로 입힘)
  { group: '우리집 실제', id: 'real-floor', name: '우리집 오크 마루(사진)', custom: true, src: 'textures/real-floor.jpg', size: 1.75, rough: .42 },
];

export const WALLS = [
  // 페인트
  { group: '페인트', id: 'white', name: '화이트 페인트', make: () => solid('#f4f2ee'), size: 2, rough: .9 },
  { group: '페인트', id: 'ivory', name: '아이보리', make: () => solid('#efe6d2'), size: 2, rough: .9 },
  { group: '페인트', id: 'greige', name: '그레이지', make: () => solid('#cfc7bb'), size: 2, rough: .9 },
  { group: '페인트', id: 'sage', name: '세이지 그린', make: () => solid('#b4bfa6'), size: 2, rough: .9 },
  { group: '페인트', id: 'sky', name: '페일 블루', make: () => solid('#c9d6e0'), size: 2, rough: .9 },
  { group: '페인트', id: 'terra', name: '테라코타', make: () => solid('#c98b6b'), size: 2, rough: .9 },
  { group: '페인트', id: 'navy', name: '딥 네이비', make: () => solid('#2f3b52'), size: 2, rough: .85 },
  { group: '페인트', id: 'charcoal', name: '차콜', make: () => solid('#46474a'), size: 2, rough: .85 },
  // 실크·디아망 스타일 (펄 광택이 있는 실크 벽지)
  { group: '실크·디아망', id: 'silk-white', name: '실크 화이트', make: () => silk('#f3f1ec', 'sand', 31), size: .6, rough: .55, metal: .05 },
  { group: '실크·디아망', id: 'diamant-white', name: '디아망 스타일 펄화이트', make: () => silk('#f1eee8', 'diamond', 32), size: .5, rough: .42, metal: .12 },
  { group: '실크·디아망', id: 'diamant-beige', name: '디아망 스타일 베이지', make: () => silk('#e6dccb', 'weave', 33), size: .5, rough: .45, metal: .1 },
  { group: '실크·디아망', id: 'diamant-gray', name: '디아망 스타일 웜그레이', make: () => silk('#cfcac2', 'weave', 34), size: .5, rough: .45, metal: .1 },
  { group: '실크·디아망', id: 'diamant-blue', name: '디아망 스타일 블루그레이', make: () => silk('#bfc8cf', 'wave', 35), size: .5, rough: .45, metal: .1 },
  { group: '실크·디아망', id: 'silk-wave', name: '실크 웨이브 아이보리', make: () => silk('#eee5d4', 'wave', 36), size: .5, rough: .5, metal: .06 },
  { group: '실크·디아망', id: 'linen', name: '린넨 패브릭', make: () => linen('#e4ddd0'), size: .5, rough: .85 },
  { group: '실크·디아망', id: 'linen-gray', name: '린넨 그레이', make: () => linen('#b9b6b0', 41), size: .5, rough: .85 },
  // 패턴 벽지
  { group: '패턴 벽지', id: 'stripe', name: '스트라이프', make: () => stripes('#eee8dc', '#e2d8c6'), size: .8, rough: .9 },
  { group: '패턴 벽지', id: 'damask', name: '다마스크', make: () => damask('#e9e3d6', '#ddd3c0'), size: .6, rough: .9 },
  { group: '패턴 벽지', id: 'check', name: '체크', make: () => pattern('check', '#efe9de', '#b7a88f'), size: .6, rough: .9 },
  { group: '패턴 벽지', id: 'geo', name: '기하학 라인', make: () => pattern('geo', '#f1eee8', '#b9a98c'), size: .6, rough: .85 },
  { group: '패턴 벽지', id: 'floral', name: '잔꽃 무늬', make: () => pattern('floral', '#f3eee6', '#c7a6a0'), size: .5, rough: .9 },
  { group: '패턴 벽지', id: 'herring-wall', name: '헤링본 패턴', make: () => pattern('herring', '#ece8e1', '#8f8a80'), size: .4, rough: .9 },
  { group: '패턴 벽지', id: 'terrazzo-wall', name: '테라조 패턴', make: () => terrazzo('#efebe4'), size: 1, rough: .8 },
  { group: '패턴 벽지', id: 'hanji', name: '한지', make: () => hanji('#efe7d6'), size: .6, rough: .95 },
  // 포인트·아트월
  { group: '포인트·아트월', id: 'tembo', name: '템바보드(화이트)', make: () => fluted('#ece8e1'), size: .5, rough: .7, rotate: false },
  { group: '포인트·아트월', id: 'tembo-wood', name: '템바보드(우드)', make: () => fluted('#b98a5e', { seed: 71 }), size: .5, rough: .65 },
  { group: '포인트·아트월', id: 'louver', name: '우드 루버(슬랫)', make: () => fluted('#a77b55', { n: 10, slat: true }), size: .6, rough: .6 },
  { group: '포인트·아트월', id: 'artwall-marble', name: '대리석 아트월', make: () => bigTile('#f0ede7', '#dcd8d0', { cols: 1, rows: 2, veins: 6 }), size: 1.2, rough: .15 },
  { group: '포인트·아트월', id: 'artwall-porcelain', name: '포세린 아트월(그레이)', make: () => bigTile('#8f8d89', '#7a7874', { cols: 1, rows: 2, veins: 2 }), size: 1.2, rough: .3 },
  { group: '포인트·아트월', id: 'diatom', name: '규조토 미장', make: () => plaster('#e2d9c8'), size: 1.5, rough: .95 },
  { group: '포인트·아트월', id: 'lime', name: '석회 미장(그레이)', make: () => plaster('#b8b4ac', 52), size: 1.5, rough: .9 },
  { group: '포인트·아트월', id: 'brick', name: '화이트 벽돌', make: () => brick('#e9e5df', '#cfcac2'), size: 1.6, rough: .95 },
  { group: '포인트·아트월', id: 'redbrick', name: '레드 벽돌', make: () => brick('#a3553d', '#c9bba9'), size: 1.6, rough: .95 },
  { group: '포인트·아트월', id: 'wood-wall', name: '우드 패널', make: () => planks('#a77b55', { rows: 1, seed: 31 }), size: 2.4, rough: .7, rotate: true },
  { group: '포인트·아트월', id: 'concrete-wall', name: '노출 콘크리트', make: concrete, size: 3, rough: .8 },
  { group: '우리집 실제', id: 'real-wall-living', name: '우리집 거실 벽지(사진)', custom: true, src: 'textures/real-wall-living.jpg', size: .6, rough: .85 },
  { group: '우리집 실제', id: 'real-wall-room', name: '우리집 방 벽지(사진)', custom: true, src: 'textures/real-wall-room.jpg', size: .6, rough: .85 },
];

const texCache = new Map();
const custom = new Map(); // 사용자가 올린 텍스처: id → {name, src, size}

export function registerCustom(kind, id, name, src, size = 1) {
  const entry = { group: '내 사진', id, name, size, rough: .7, custom: true, src, make: null };
  custom.set(id, { kind, entry });
  (kind === 'floor' ? FLOORS : WALLS).push(entry);
  return entry;
}

export function findMaterial(kind, id) {
  const list = kind === 'floor' ? FLOORS : WALLS;
  return list.find(m => m.id === id) || list[0];
}

export function thumb(def) {
  if (def.custom) return def.src;
  if (!def._thumb) {
    const src = def.make();
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    c.getContext('2d').drawImage(src, 0, 0, 64, 64);
    def._thumb = c.toDataURL();
  }
  return def._thumb;
}

function texture(def) {
  if (texCache.has(def.id)) return texCache.get(def.id);
  let tex;
  if (def.custom) {
    tex = new THREE.TextureLoader().load(def.src);
  } else {
    tex = new THREE.CanvasTexture(def.make());
  }
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  if (def.rotate) tex.rotation = Math.PI / 2;
  texCache.set(def.id, tex);
  return tex;
}

// UV는 미터 단위로 만들고, repeat = 1/size 로 실제 크기 반영
const matCache = new Map();
export function material(kind, id) {
  const def = findMaterial(kind, id);
  const key = kind + ':' + def.id;
  if (matCache.has(key)) return matCache.get(key);
  const map = texture(def).clone();
  map.needsUpdate = true;
  map.repeat.set(1 / def.size, 1 / def.size);
  const m = new THREE.MeshStandardMaterial({ map, roughness: def.rough, metalness: def.metal || 0 });
  m.bumpMap = map;
  m.bumpScale = kind === 'floor' ? (def.custom ? .5 : 1.2) : .12;
  matCache.set(key, m);
  return m;
}

// 문·창틀 인테리어 필름 (wood: 나뭇결 텍스처를 쓰는 필름)
export const FILMS = [
  { id: 'white', name: '솔리드 화이트', color: '#f3f2ee' },
  { id: 'ivory', name: '아이보리', color: '#ece4d3' },
  { id: 'lightgray', name: '라이트 그레이', color: '#cfcfcc' },
  { id: 'warmgray', name: '웜 그레이', color: '#a59f96' },
  { id: 'charcoal', name: '차콜', color: '#3c3d40' },
  { id: 'black', name: '매트 블랙', color: '#1c1c1e' },
  { id: 'navy', name: '네이비', color: '#2f3b52' },
  { id: 'sage', name: '세이지', color: '#9aa68d' },
  { id: 'f-whiteoak', name: '화이트오크 필름', wood: '#d9c4a4', seed: 41 },
  { id: 'f-oak', name: '내추럴오크 필름', wood: '#c39a6b', seed: 42 },
  { id: 'f-walnut', name: '월넛 필름', wood: '#6b4a33', seed: 43 },
  { id: 'f-teak', name: '티크 필름', wood: '#9a6a3e', seed: 44 },
  { id: 'f-ash', name: '애쉬 그레이 필름', wood: '#a9a39a', seed: 45 },
  { id: 'f-ebony', name: '다크 에보니 필름', wood: '#3a2b22', seed: 46 },
  { id: 'f-realdoor', name: '우리집 문(브라운 우드)', wood: '#6a4a33', seed: 47 },
  { id: 'f-realframe', name: '우리집 창틀(다크 브라운)', color: '#4b3a2f' },
];

function filmCanvas(f) {
  // 문짝은 세로결: 판재 한 줄을 길게 그린 뒤 90° 돌려 쓴다
  return engineered(f.wood, { rows: 3, seed: f.seed, contrast: 10, bevel: 0 });
}
export function filmThumb(f) {
  if (!f.wood) return null;
  if (!f._thumb) {
    const c = document.createElement('canvas'); c.width = c.height = 48;
    c.getContext('2d').drawImage(filmCanvas(f), 0, 0, 48, 48);
    f._thumb = c.toDataURL();
  }
  return f._thumb;
}
const filmCache = new Map();
// id 가 필름 목록에 없으면 색상값(#rrggbb)으로 본다
export function filmMaterial(id, fallback = '#efe9df', rough = .5) {
  const f = FILMS.find(x => x.id === id);
  const key = (f ? f.id : (id || fallback)) + ':' + rough;
  if (filmCache.has(key)) return filmCache.get(key);
  let m;
  if (f?.wood) {
    const tex = new THREE.CanvasTexture(filmCanvas(f));
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.rotation = Math.PI / 2;
    tex.repeat.set(1.2, 1.2);
    m = new THREE.MeshStandardMaterial({ map: tex, roughness: .55 });
  } else {
    m = new THREE.MeshStandardMaterial({ color: f ? f.color : (id || fallback), roughness: rough });
  }
  filmCache.set(key, m);
  return m;
}
export const filmName = id => FILMS.find(x => x.id === id)?.name || id || '기본';
