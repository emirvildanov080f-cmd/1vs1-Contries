// Генерация статического атласа карты из world-atlas (countries-110m.json, TopoJSON).
// Алгоритм (по ТЗ):
//  1) Упрощение полигонов алгоритмом Ramer–Douglas–Peucker.
//  2) Сгущение (densify) граничных точек с шагом ~0.3°.
//  3) Пространственный хеш с ячейкой 0.35°: пары стран, чьи граничные точки
//     оказались ближе ~0.42°, считаются соседями. Никакого хардкода соседства.
//  4) Отдельно — «морские соседи» (близость <= 2.2° через воду) для портов.
// Выход: src/data/countries.json — {id, name, nameRu, path, capital, neighbors, seaNeighbors}
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { feature } from 'topojson-client';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CANDIDATES = ['Poland', 'Germany', 'France', 'Turkey', 'Italy', 'Spain'];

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
  Bahrain: 'Бахрейн', 'Bosnia and Herz.': 'Босния и Герцеговина', Kosovo: 'Косово',
  'N. Cyprus': 'Северный Кипр', 'Dominican Rep.': 'Доминиканская Республика', Haiti: 'Гаити',
  Jamaica: 'Ямайка', Bahamas: 'Багамы', Belize: 'Белиз', Honduras: 'Гондурас', 'El Salvador': 'Сальвадор',
  Nicaragua: 'Никарагуа', 'Costa Rica': 'Коста-Рика', Panama: 'Панама', 'Fr. S. Antarctic Lands': 'Южные земли',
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
    const sx = ring.reduce((s, p) => s + p[0], 0) / ring.length;
    const sy = ring.reduce((s, p) => s + p[1], 0) / ring.length;
    return [sx, sy];
  }
  return [cx / (6 * a), cy / (6 * a)];
}

const fmt = (n) => {
  const v = Math.round(n * 100) / 100;
  return Object.is(v, -0) ? '0' : String(v);
};

function build(eps) {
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
    // Оставляем самое крупное кольцо каждого полигона + крупные острова.
    let largestRing = null, largestArea = 0;
    const rings = [];
    for (const poly of polys) {
      const ring = poly[0];
      const area = Math.abs(ringArea(ring));
      if (area > largestArea) { largestArea = area; largestRing = ring; }
      if (area >= 0.02) rings.push(ring);
    }
    if (largestRing && !rings.includes(largestRing)) rings.push(largestRing);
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
      _rings: simplified, _area: largestArea,
    });
  }
  // --- Граф смежности: densify + пространственный хеш ---
  const CELL = 0.35;
  const hash = new Map();
  const key = (x, y) => `${Math.floor(x / CELL)},${Math.floor(y / CELL)}`;
  for (const c of countries) {
    for (const ring of c._rings) {
      for (let i = 0; i < ring.length; i++) {
        const a = ring[i], b = ring[(i + 1) % ring.length];
        const segLen = Math.hypot(b[0] - a[0], b[1] - a[1]);
        const steps = Math.max(1, Math.ceil(segLen / 0.3));
        for (let s = 0; s < steps; s++) {
          const x = a[0] + ((b[0] - a[0]) * s) / steps;
          const y = a[1] + ((b[1] - a[1]) * s) / steps;
          const k = key(x, y);
          if (!hash.has(k)) hash.set(k, []);
          hash.get(k).push({ id: c.id, x, y });
        }
      }
    }
  }
  const landPairs = new Map(), seaPairs = new Map();
  const bump = (map, a, b) => {
    const k = a < b ? `${a}|${b}` : `${b}|${a}`;
    map.set(k, (map.get(k) ?? 0) + 1);
  };
  for (const c of countries) {
    const seen = new Set();
    for (const ring of c._rings) {
      for (let i = 0; i < ring.length; i++) {
        const a = ring[i], b = ring[(i + 1) % ring.length];
        const segLen = Math.hypot(b[0] - a[0], b[1] - a[1]);
        const steps = Math.max(1, Math.ceil(segLen / 0.3));
        for (let s = 0; s < steps; s++) {
          const x = a[0] + ((b[0] - a[0]) * s) / steps;
          const y = a[1] + ((b[1] - a[1]) * s) / steps;
          const cxk = Math.floor(x / CELL), cyk = Math.floor(y / CELL);
          for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
            const cell = hash.get(`${cxk + dx},${cyk + dy}`);
            if (!cell) continue;
            for (const p of cell) {
              if (p.id === c.id) continue;
              const d = Math.hypot(p.x - x, p.y - y);
              if (d <= 0.42) {
                const pk = c.id < p.id ? `${c.id}|${p.id}` : `${p.id}|${c.id}`;
                if (!seen.has(pk)) { seen.add(pk); bump(landPairs, c.id, p.id); }
              } else if (d <= 2.2) {
                bump(seaPairs, c.id, p.id);
              }
            }
          }
        }
      }
    }
  }
  const byId = new Map(countries.map((c) => [c.id, c]));
  for (const c of countries) { c.neighbors = []; c.seaNeighbors = []; }
  for (const k of landPairs.keys()) {
    const [a, b] = k.split('|');
    byId.get(a)?.neighbors.push(b); byId.get(b)?.neighbors.push(a);
  }
  for (const [k, cnt] of seaPairs.entries()) {
    const [a, b] = k.split('|');
    if (landPairs.has(k)) continue;
    const ca = byId.get(a), cb = byId.get(b);
    if (!ca || !cb) continue;
    // Морской переход — только для относительно близких стран.
    if (Math.hypot(ca.capital.x - cb.capital.x, ca.capital.y - cb.capital.y) > 18) continue;
    if (cnt >= 2) { ca.seaNeighbors.push(b); cb.seaNeighbors.push(a); }
  }
  for (const c of countries) {
    c.neighbors.sort(); c.seaNeighbors.sort();
    delete c._rings; delete c._area;
  }
  return countries;
}

function candReport(countries) {
  const byName = new Map(countries.map((c) => [c.name, c]));
  return CANDIDATES.map((n) => {
    const c = byName.get(n);
    return `${n}: land=${c?.neighbors.length ?? 0} [${(c?.neighbors ?? []).map((id) => byIdName(countries, id)).join(', ')}] sea=${c?.seaNeighbors.length ?? 0}`;
  }).join('\n');
}
function byIdName(countries, id) {
  return countries.find((c) => c.id === id)?.name ?? id;
}

let best = null;
for (const eps of [0.15, 0.25, 0.4, 0.65, 0.9, 1.2]) {
  const countries = build(eps);
  const json = JSON.stringify(countries);
  const byName = new Map(countries.map((c) => [c.name, c]));
  const okCand = CANDIDATES.every((n) => (byName.get(n)?.neighbors.length ?? 0) >= 3);
  console.log(`eps=${eps} size=${(json.length / 1024).toFixed(1)}KB countries=${countries.length} candidatesOk=${okCand}`);
  if (!best || json.length < best.json.length) best = { eps, countries, json, okCand };
  if (json.length < 390 * 1024 && okCand) { best = { eps, countries, json, okCand }; break; }
}
if (!best.okCand) {
  console.error('WARNING: не все кандидаты имеют >=3 соседа:\n' + candReport(best.countries));
}
fs.mkdirSync(path.join(ROOT, 'src/data'), { recursive: true });
fs.writeFileSync(path.join(ROOT, 'src/data/countries.json'), best.json);
const uk = best.countries.find((c) => c.name === 'United Kingdom');
const fr = best.countries.find((c) => c.name === 'France');
console.log(`ИТОГО eps=${best.eps} ${(best.json.length / 1024).toFixed(1)}KB`);
console.log(candReport(best.countries));
console.log(`UK sea:[${(uk?.seaNeighbors ?? []).map((id) => byIdName(best.countries, id)).join(', ')}] France sea includes UK: ${fr?.seaNeighbors.includes(uk?.id ?? '')}`);
