// Генерация статических атласов карты из world-atlas (countries-110m.json, TopoJSON).
// Выход: src/data/world.json и src/data/europe.json —
//   {id, name, nameRu, path, capital, neighbors, seaNeighbors}
// Алгоритм (этап 3):
//  1) Упрощение полигонов Ramer–Douglas–Peucker (ε адаптивный по датасету).
//  2) Сгущение границ шагом ~0.3° + пространственный хеш (ячейка 0.35°):
//     страны с точками ближе ~0.42° — соседи (суша), зазор ≤3.2° — морские соседи.
//  3) Столица = центроид крупнейшего полигона.
// Соседство нигде не захардкожено. Европа = страны, у которых есть точки в bbox.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { feature } from 'topojson-client';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CANDIDATES = ['Poland', 'Germany', 'France', 'Turkey', 'Italy', 'Spain'];
const EUROPE_BBOX = { west: -28, east: 48, south: 36, north: 72 };

const RU_NAMES = {
  Poland: 'Польша', Germany: 'Германия', France: 'Франция', Turkey: 'Турция', Italy: 'Италия',
  Spain: 'Испания', Portugal: 'Португалия', Ukraine: 'Украина', Belarus: 'Белоруссия',
  Lithuania: 'Литва', Latvia: 'Латвия', Estonia: 'Эстония', Czechia: 'Чехия', Slovakia: 'Словакия',
  Austria: 'Австрия', Switzerland: 'Швейцария', Netherlands: 'Нидерланды', Belgium: 'Бельгия',
  Luxembourg: 'Люксембург', Denmark: 'Дания', Sweden: 'Швеция', Norway: 'Норвегия',
  Finland: 'Финляндия', Iceland: 'Исландия', Ireland: 'Ирландия', 'United Kingdom': 'Великобритания',
  Greece: 'Греция', Bulgaria: 'Болгария', Romania: 'Румыния', Hungary: 'Венгрия', Croatia: 'Хорватия',
  Slovenia: 'Словения', 'Bosnia and Herz.': 'Босния и Герцеговина', Serbia: 'Сербия',
  Montenegro: 'Черногория', Albania: 'Албания', Macedonia: 'Македония', Moldova: 'Молдавия',
  Russia: 'Россия', Georgia: 'Грузия', Armenia: 'Армения', Azerbaijan: 'Азербайджан',
  Cyprus: 'Кипр', Malta: 'Мальта', Monaco: 'Монако', Andorra: 'Андорра', Liechtenstein: 'Лихтенштейн',
  Morocco: 'Марокко', Algeria: 'Алжир', Tunisia: 'Тунис', Libya: 'Ливия', Egypt: 'Египет',
  Syria: 'Сирия', Iraq: 'Ирак', Iran: 'Иран', Israel: 'Израиль', Jordan: 'Иордания',
  Lebanon: 'Ливан', 'Saudi Arabia': 'Саудовская Аравия', Yemen: 'Йемен', Oman: 'Оман',
  Kazakhstan: 'Казахстан', Uzbekistan: 'Узбекистан', Turkmenistan: 'Туркменистан', Afghanistan: 'Афганистан',
  Pakistan: 'Пакистан', India: 'Индия', China: 'Китай', Mongolia: 'Монголия', Japan: 'Япония',
  'South Korea': 'Южная Корея', 'North Korea': 'Северная Корея', Vietnam: 'Вьетнам', Thailand: 'Таиланд',
  Myanmar: 'Мьянма', Malaysia: 'Малайзия', Indonesia: 'Индонезия', Philippines: 'Филиппины',
  Cambodia: 'Камбоджа', Laos: 'Лаос', Nepal: 'Непал', Bangladesh: 'Бангладеш', 'Sri Lanka': 'Шри-Ланка',
  Canada: 'Канада', 'United States of America': 'США', Mexico: 'Мексика', Guatemala: 'Гватемала',
  Cuba: 'Куба', Brazil: 'Бразилия', Argentina: 'Аргентина', Chile: 'Чили', Peru: 'Перу',
  Colombia: 'Колумбия', Venezuela: 'Венесуэла', Bolivia: 'Боливия', Paraguay: 'Парагвай',
  Uruguay: 'Уругвай', Ecuador: 'Эквадор', Guyana: 'Гайана', Suriname: 'Суринам',
  Nigeria: 'Нигерия', Ethiopia: 'Эфиопия', Kenya: 'Кения', Tanzania: 'Танзания', Uganda: 'Уганда',
  Sudan: 'Судан', 'South Sudan': 'Южный Судан', Chad: 'Чад', Niger: 'Нигер', Mali: 'Мали',
  Mauritania: 'Мавритания', 'Burkina Faso': 'Буркина-Фасо', Ghana: 'Гана', 'Ivory Coast': 'Кот-д’Ивуар',
  Guinea: 'Гвинея', Liberia: 'Либерия', 'Sierra Leone': 'Сьерра-Леоне', Senegal: 'Сенегал',
  Cameroon: 'Камерун', 'Central African Rep.': 'ЦАР', 'Dem. Rep. Congo': 'ДРК', Congo: 'Конго',
  Angola: 'Ангола', Zambia: 'Замбия', Zimbabwe: 'Зимбабве', Mozambique: 'Мозамбик', Madagascar: 'Мадагаскар',
  'South Africa': 'ЮАР', Namibia: 'Намибия', Botswana: 'Ботсвана', Somalia: 'Сомали', Eritrea: 'Эритрея',
  Djibouti: 'Джибути', Malawi: 'Малави', Rwanda: 'Руанда', Burundi: 'Бурунди', Gabon: 'Габон',
  'Eq. Guinea': 'Экваториальная Гвинея', 'Guinea-Bissau': 'Гвинея-Бисау', Gambia: 'Гамбия', Togo: 'Того',
  Benin: 'Бенин', Lesotho: 'Лесото', Eswatini: 'Эсватини', Australia: 'Австралия', 'New Zealand': 'Новая Зеландия',
  'Papua New Guinea': 'Папуа — Новая Гвинея', Fiji: 'Фиджи', 'Solomon Is.': 'Соломоновы Острова',
  Vanuatu: 'Вануату', 'New Caledonia': 'Новая Каледония', Bhutan: 'Бутан', Brunei: 'Бруней',
  'East Timor': 'Восточный Тимор', Qatar: 'Катар', Kuwait: 'Кувейт', 'United Arab Emirates': 'ОАЭ',
  Bahrain: 'Бахрейн', Kosovo: 'Косово', 'N. Cyprus': 'Северный Кипр', 'Dominican Rep.': 'Доминиканская Республика',
  Haiti: 'Гаити', Jamaica: 'Ямайка', Bahamas: 'Багамы', Belize: 'Белиз', Honduras: 'Гондурас',
  'El Salvador': 'Сальвадор', Nicaragua: 'Никарагуа', 'Costa Rica': 'Коста-Рика', Panama: 'Панама',
};

function perpDist(p, a, b) {
  const dx = b[0] - a[0], dy = b[1] - a[1];
  const len2 = dx * dx + dy * dy;
  if (len2 === 0) return Math.hypot(p[0] - a[0], p[1] - a[1]);
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len2));
  return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy));
}

function rdp(points, eps) {
  if (points.length <= 2) return points;
  const keep = new Array(points.length).fill(false);
  keep[0] = keep[points.length - 1] = true;
  const stack = [[0, points.length - 1]];
  while (stack.length) {
    const [s, e] = stack.pop();
    let maxD = 0, idx = -1;
    for (let i = s + 1; i < e; i++) {
      const d = perpDist(points[i], points[s], points[e]);
      if (d > maxD) { maxD = d; idx = i; }
    }
    if (idx > 0 && maxD > eps) {
      keep[idx] = true;
      stack.push([s, idx], [idx, e]);
    }
  }
  return points.filter((_, i) => keep[i]);
}

function ringArea(ring) {
  let a = 0;
  for (let i = 0; i < ring.length; i++) {
    const [x1, y1] = ring[i], [x2, y2] = ring[(i + 1) % ring.length];
    a += x1 * y2 - x2 * y1;
  }
  return a / 2;
}

function ringCentroid(ring) {
  let cx = 0, cy = 0, a = 0;
  for (let i = 0; i < ring.length; i++) {
    const [x1, y1] = ring[i], [x2, y2] = ring[(i + 1) % ring.length];
    const cross = x1 * y2 - x2 * y1;
    a += cross; cx += (x1 + x2) * cross; cy += (y1 + y2) * cross;
  }
  a /= 2;
  if (Math.abs(a) < 1e-9) {
    return [
      ring.reduce((s, p) => s + p[0], 0) / ring.length,
      ring.reduce((s, p) => s + p[1], 0) / ring.length,
    ];
  }
  return [cx / (6 * a), cy / (6 * a)];
}

const fmt = (n) => {
  const v = Math.round(n * 100) / 100;
  return Object.is(v, -0) ? '0' : String(v);
};

function inEurope(rings) {
  const b = EUROPE_BBOX;
  for (const ring of rings) {
    for (const [x, y] of ring) {
      if (x >= b.west && x <= b.east && y >= b.south && y <= b.north) return true;
    }
  }
  return false;
}

function build(eps, scope) {
  const topo = JSON.parse(fs.readFileSync(path.join(ROOT, 'node_modules/world-atlas/countries-110m.json'), 'utf8'));
  const fc = feature(topo, topo.objects.countries);
  const countries = [];
  const usedIds = new Set();
  for (const f of fc.features) {
    const name = f.properties.name;
    if (name === 'Antarctica') continue;
    let id = String(f.id ?? '').trim();
    if (!id || id === '-99' || usedIds.has(id)) id = name.toLowerCase().replace(/[^a-z0-9]+/g, '-');
    usedIds.add(id);
    const polys = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates;
    let largestRing = null, largestArea = 0;
    const rings = [];
    for (const poly of polys) {
      const ring = poly[0];
      const area = Math.abs(ringArea(ring));
      if (area > largestArea) { largestArea = area; largestRing = ring; }
      if (area >= 0.02) rings.push(ring);
    }
    if (largestRing && !rings.includes(largestRing)) rings.push(largestRing);
    if (scope === 'europe' && !inEurope(rings)) continue;
    const simplified = rings.map((r) => {
      const pts = r.slice();
      if (pts.length > 1 && pts[0][0] === pts[pts.length - 1][0] && pts[0][1] === pts[pts.length - 1][1]) pts.pop();
      return rdp(pts, eps);
    }).filter((r) => r.length >= 3);
    if (!simplified.length) continue;
    const pathStr = simplified
      .map((r) => 'M' + r.map(([x, y]) => `${fmt(x)} ${fmt(-y)}`).join('L') + 'Z')
      .join('');
    const [cx, cy] = ringCentroid(largestRing);
    countries.push({
      id, name, nameRu: RU_NAMES[name] ?? name, path: pathStr,
      capital: { x: Math.round(cx * 100) / 100, y: Math.round(-cy * 100) / 100 },
      _rings: simplified,
    });
  }

  // Граф смежности: densify + пространственный хеш (внутри датасета)
  const densify = (ring, step) => {
    const pts = [];
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i], b = ring[(i + 1) % ring.length];
      const segLen = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const steps = Math.max(1, Math.ceil(segLen / step));
      for (let s2 = 0; s2 < steps; s2++) {
        pts.push([a[0] + ((b[0] - a[0]) * s2) / steps, a[1] + ((b[1] - a[1]) * s2) / steps]);
      }
    }
    return pts;
  };
  const pairKeyOf = (a, b) => (a < b ? `${a}|${b}` : `${b}|${a}`);
  // Суша: мелкий хеш 0.35°, поиск ±2 ячейки, порог 0.42°
  const CELL = 0.35;
  const hash = new Map();
  const key = (x, y) => `${Math.floor(x / CELL)},${Math.floor(y / CELL)}`;
  for (const c of countries) {
    c._landPts = [];
    for (const ring of c._rings) c._landPts.push(...densify(ring, 0.3));
    for (const [x, y] of c._landPts) {
      const k = key(x, y);
      if (!hash.has(k)) hash.set(k, []);
      hash.get(k).push({ id: c.id, x, y });
    }
  }
  const landPairs = new Set();
  for (const c of countries) {
    for (const [x, y] of c._landPts) {
      const cxk = Math.floor(x / CELL), cyk = Math.floor(y / CELL);
      for (let dx = -2; dx <= 2; dx++) for (let dy = -2; dy <= 2; dy++) {
        const cell = hash.get(`${cxk + dx},${cyk + dy}`);
        if (!cell) continue;
        for (const p of cell) {
          if (p.id === c.id) continue;
          if (Math.hypot(p.x - x, p.y - y) <= 0.42) landPairs.add(pairKeyOf(c.id, p.id));
        }
      }
    }
  }
  // Море: грубый хеш 1.5° (иначе соседи-1 ячейки физически не дотягиваются до порога 2.2°),
  // минимальная дистанция границ в (0.42°, 3.2°] и дистанция столиц ≤30° — морские соседи.
  const SEA_CELL = 1.5, SEA_RANGE = 3, SEA_MAX = 3.2;
  const seaHash = new Map();
  const seaKey = (x, y) => `${Math.floor(x / SEA_CELL)},${Math.floor(y / SEA_CELL)}`;
  for (const c of countries) {
    c._seaPts = [];
    for (const ring of c._rings) c._seaPts.push(...densify(ring, 0.75));
    for (const [x, y] of c._seaPts) {
      const k = seaKey(x, y);
      if (!seaHash.has(k)) seaHash.set(k, []);
      seaHash.get(k).push({ id: c.id, x, y });
    }
  }
  const seaBest = new Map(); // пара -> {min, cnt}
  for (const c of countries) {
    for (const [x, y] of c._seaPts) {
      const cxk = Math.floor(x / SEA_CELL), cyk = Math.floor(y / SEA_CELL);
      for (let dx = -SEA_RANGE; dx <= SEA_RANGE; dx++) for (let dy = -SEA_RANGE; dy <= SEA_RANGE; dy++) {
        const cell = seaHash.get(`${cxk + dx},${cyk + dy}`);
        if (!cell) continue;
        for (const p of cell) {
          if (p.id === c.id) continue;
          const d = Math.hypot(p.x - x, p.y - y);
          if (d > SEA_MAX) continue;
          const pk = pairKeyOf(c.id, p.id);
          const cur = seaBest.get(pk);
          if (!cur) seaBest.set(pk, { min: d, cnt: 1 });
          else { if (d < cur.min) cur.min = d; cur.cnt += 1; }
        }
      }
    }
  }
  const byId = new Map(countries.map((c) => [c.id, c]));
  for (const c of countries) { c.neighbors = []; c.seaNeighbors = []; }
  for (const k of landPairs) {
    const [a, b] = k.split('|');
    byId.get(a)?.neighbors.push(b); byId.get(b)?.neighbors.push(a);
  }
  // Анклавы (столица страны внутри полигона соседа, напр. Лесото в ЮАР) — это суша, не море
  const pointInRing = (x, y, ring) => {
    let inside = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [xi, yi] = ring[i], [xj, yj] = ring[j];
      if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
    }
    return inside;
  };
  const capitalLonLat = (c) => [c.capital.x, -c.capital.y];
  for (const [k, info] of seaBest.entries()) {
    if (landPairs.has(k)) continue;
    {
      const [a, b] = k.split('|');
      const ca = byId.get(a), cb = byId.get(b);
      if (ca && cb) {
        const [ax, ay] = capitalLonLat(ca), [bx, by] = capitalLonLat(cb);
        const enclave = cb._rings.some((r) => pointInRing(ax, ay, r)) || ca._rings.some((r) => pointInRing(bx, by, r));
        if (enclave) {
          landPairs.add(k);
          ca.neighbors.push(b); cb.neighbors.push(a);
          continue;
        }
      }
    }
    if (info.min <= 0.42 || info.cnt < 2) continue;
    const [a, b] = k.split('|');
    const ca = byId.get(a), cb = byId.get(b);
    if (!ca || !cb) continue;
    if (Math.hypot(ca.capital.x - cb.capital.x, ca.capital.y - cb.capital.y) > 30) continue;
    ca.seaNeighbors.push(b); cb.seaNeighbors.push(a);
  }
  for (const c of countries) {
    c.neighbors.sort(); c.seaNeighbors.sort();
    delete c._rings; delete c._landPts; delete c._seaPts;
  }
  return countries;
}

function generate(scope) {
  let best = null;
  for (const eps of [0.12, 0.18, 0.3, 0.45, 0.65, 0.9]) {
    const countries = build(eps, scope);
    const json = JSON.stringify(countries);
    const byName = new Map(countries.map((c) => [c.name, c]));
    // Мир: кандидаты с >=3 соседей. Европа: Испания без Марокко имеет 2 — для датасета достаточно >=2.
    const minNeighbors = scope === 'world' ? 3 : 2;
    const okCand = CANDIDATES.every((n) => (byName.get(n)?.neighbors.length ?? 0) >= minNeighbors);
    console.log(`${scope}: eps=${eps} size=${(json.length / 1024).toFixed(1)}KB countries=${countries.length} candidatesOk=${okCand}`);
    if (!best || json.length < best.json.length) best = { eps, countries, json, okCand };
    if (json.length < 390 * 1024 && okCand) { best = { eps, countries, json, okCand }; break; }
  }
  if (!best.okCand) {
    const byName = new Map(best.countries.map((c) => [c.name, c]));
    for (const n of CANDIDATES) {
      console.log(`  WARN ${n}: neighbors=${byName.get(n)?.neighbors.length ?? 0}`);
    }
  }
  const out = path.join(ROOT, `src/data/${scope}.json`);
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, best.json);
  console.log(`${scope}: ИТОГО eps=${best.eps} ${(best.json.length / 1024).toFixed(1)}KB -> ${path.relative(ROOT, out)}`);
  return best.countries;
}

generate('world');
generate('europe');
