// 예시 도면: 약 25평(실내 약 80㎡) 3룸 아파트
import { emptyProject, newId } from './state.js';
import { catalogEntry } from './catalog.js';

export function samplePlan() {
  const p = emptyProject();
  p.name = '예시 아파트';
  const W = {};
  const wall = (key, ax, ay, bx, by, t = .12) => {
    const w = { id: newId('w'), a: { x: ax, y: ay }, b: { x: bx, y: by }, thickness: t, height: p.wallHeight };
    p.walls.push(w); W[key] = w;
  };
  // 외벽
  wall('e1', 0, 0, 11, 0, .25);
  wall('e2', 11, 0, 11, 8, .25);
  wall('e3', 11, 8, 0, 8, .25);
  wall('e4', 0, 8, 0, 0, .25);
  // 내벽
  wall('i1', 0, 4, 3.2, 4);
  wall('i2', 3.2, 0, 3.2, 4);
  wall('i3', 3.2, 4, 3.2, 8);
  wall('i4', 7.6, 0, 7.6, 4);
  wall('i5', 7.6, 4, 11, 4);
  wall('i6', 3.2, 5.6, 5.2, 5.6);
  wall('i7', 5.2, 5.6, 5.2, 8);
  wall('i8', 8.4, 4, 8.4, 8);
  wall('i9', 8.4, 5.6, 11, 5.6);

  const len = w => Math.hypot(w.b.x - w.a.x, w.b.y - w.a.y);
  const open = (key, at, type, width, extra = {}) => {
    const w = W[key];
    p.openings.push({ id: newId('o'), wallId: w.id, t: at / len(w), width, type,
      height: type === 'door' ? 2.1 : 1.2, sill: type === 'door' ? 0 : .9, flip: false, ...extra });
  };
  open('i2', 3.4, 'door', .9);
  open('i3', .7, 'door', .9);
  open('i4', 3.4, 'door', .9);
  open('i6', 1.2, 'door', .8);
  open('i5', 2.1, 'door', .8);
  open('i9', 1.3, 'door', .8);
  open('e3', 5.2, 'door', 1.0, { color: '#6b5544' });
  open('e1', 1.6, 'window', 1.6);
  open('e1', 5.4, 'window', 3.2, { sill: .1, height: 2.1 });
  open('e1', 9.3, 'window', 1.8, { sill: .5, height: 1.5 });
  open('e4', 2.0, 'window', 1.4);
  open('e3', 3.4, 'window', 1.2, { sill: 1.1, height: 1.0 });
  open('e3', 1.3, 'window', .6, { sill: 1.4, height: .6 });
  open('e2', 2.0, 'window', 1.2);

  const PI = Math.PI;
  const item = (kind, x, y, rot = 0, extra = {}) => {
    const d = catalogEntry(kind);
    p.items.push({ id: newId('i'), kind, x, y, rot, w: d.w, d: d.d, h: d.h, color: d.color, elev: d.elev || 0, ...extra });
  };
  // 거실
  item('rug', 5.55, 1.9, PI / 2);
  item('tvStand', 3.5, 1.9, -PI / 2);
  item('tv65', 3.5, 1.9, -PI / 2);
  item('sofa3', 7.08, 1.9, PI / 2);
  item('coffeeTable', 5.6, 1.9, PI / 2);
  item('plant', 3.65, .5);
  item('floorLamp', 7.25, .45);
  item('ceilingLight', 5.4, 2);
  // 주방·식당
  item('kitchenBase', 8.04, 4.45, PI / 2, { w: .8 });
  item('kitchenSink', 8.04, 5.45, PI / 2);
  item('cooktop', 8.04, 6.5, PI / 2);
  item('fridge', 7.88, 7.4, PI / 2);
  item('diningTable', 6.9, 5.9);
  item('chair', 6.55, 5.25); item('chair', 7.25, 5.25);
  item('chair', 6.55, 6.55, PI); item('chair', 7.25, 6.55, PI);
  item('pendant', 6.9, 5.9);
  // 안방
  item('bedQ', 9.3, 1.19);
  item('nightstand', 8.25, .4); item('nightstand', 10.35, .4);
  item('dresser', 7.9, 1.6, -PI / 2);
  item('ceilingLight', 9.3, 2.3);
  // 침실3
  item('bedS', .75, 1.15);
  item('desk', 1.2, 3.59, PI);
  item('officeChair', 1.2, 3.0, PI);
  item('ceilingLight', 1.6, 2);
  // 침실2
  item('bedS', 1.16, 6.6, -PI / 2);
  item('wardrobe', 1.3, 4.36);
  item('ceilingLight', 1.9, 6);
  // 욕실1
  item('toilet', 4.8, 7.52, PI);
  item('washbasin', 3.7, 7.63, PI);
  item('downlight', 4.2, 6.8);
  // 드레스룸
  item('wardrobe', 10.575, 4.8, PI / 2, { w: 1.4 });
  // 욕실2
  item('bathtub', 10.0, 7.45);
  item('toilet', 8.81, 6.3, -PI / 2);
  item('washbasin', 10.63, 6.1, PI / 2);
  item('downlight', 9.7, 6.6);

  p.roomStyles = {
    '5.40,2.00': { name: '거실·주방' },
    '9.30,2.00': { name: '안방' },
    '1.60,2.00': { name: '침실3', floor: 'ash' },
    '1.60,6.00': { name: '침실2', floor: 'ash' },
    '4.20,6.80': { name: '욕실1', floor: 'tile-white' },
    '9.70,4.80': { name: '드레스룸' },
    '9.70,6.80': { name: '욕실2', floor: 'marble' },
  };
  // 욕실 벽은 타일 느낌으로
  return p;
}
