import { useEffect, useRef, useState } from 'react';
import { COUNTRIES, COUNTRY_BY_ID } from '../engine/data';
import { armyTotal, type Relation } from '../engine/engine';
import type { BuildingKind, GameState, RegionState, UnitKind } from '../engine/types';

interface Camera {
  k: number;
  x: number;
  y: number;
}

interface MapBoardProps {
  state: GameState;
  viewerId: string;
  selectedId: string | null;
  highlightIds: Set<string>;
  onSelectCountry(id: string): void;
}

function fillFor(relation: Relation, ownerIsHuman: boolean): string {
  switch (relation) {
    case 'own': return '#2e6fd8';
    case 'ally': return '#2fae6e';
    case 'enemy': return '#c23b2e';
    default: return ownerIsHuman ? '#7d5ba6' : '#5d6875';
  }
}

const SLOT_OFFSETS: [number, number][] = [
  [0, 0], [2.6, -1.5], [-2.6, -1.3], [2.4, 1.7], [-2.4, 1.9], [0, 3.0],
];

function starPoints(cx: number, cy: number, r: number): string {
  const pts: string[] = [];
  for (let i = 0; i < 10; i++) {
    const ang = (Math.PI / 5) * i - Math.PI / 2;
    const rad = i % 2 === 0 ? r : r * 0.45;
    pts.push(`${(cx + Math.cos(ang) * rad).toFixed(2)},${(cy + Math.sin(ang) * rad).toFixed(2)}`);
  }
  return pts.join(' ');
}

const BUILDING_COLORS: Record<BuildingKind, string> = {
  city: '#ffd75e', factory: '#9db4c8', warIndustry: '#ff8a5c',
  oil: '#3a3a3a', port: '#5cc8ff', airbase: '#c792ff',
};

function BuildingShape({ kind, x, y, s, done }: { kind: BuildingKind; x: number; y: number; s: number; done: boolean }) {
  const fill = BUILDING_COLORS[kind];
  const opacity = done ? 0.95 : 0.55;
  const common = { fill, stroke: '#0a0f16', strokeWidth: Math.max(0.06, s * 0.12), opacity };
  switch (kind) {
    case 'city':
      return <rect x={x - s} y={y - s * 0.55} width={2 * s} height={1.1 * s} {...common} />;
    case 'factory':
      return <rect x={x - s * 0.6} y={y - s * 0.6} width={1.2 * s} height={1.2 * s} {...common} />;
    case 'warIndustry':
      return <polygon points={`${x},${y - s * 0.8} ${x + s * 0.85},${y + s * 0.65} ${x - s * 0.85},${y + s * 0.65}`} {...common} />;
    case 'oil':
      return <circle cx={x} cy={y} r={s * 0.62} {...common} stroke="#888" />;
    case 'port':
      return <polygon points={`${x},${y - s * 0.8} ${x + s * 0.8},${y} ${x},${y + s * 0.8} ${x - s * 0.8},${y}`} {...common} />;
    case 'airbase':
      return <polygon points={starPoints(x, y, s * 0.85)} {...common} />;
  }
}

interface PointerInfo { x: number; y: number }

const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));

export default function MapBoard({ state, viewerId, selectedId, highlightIds, onSelectCountry }: MapBoardProps) {
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const pointersRef = useRef<Map<number, PointerInfo>>(new Map());
  const lastMidRef = useRef<PointerInfo | null>(null);
  const lastDistRef = useRef<number>(0);
  const movedRef = useRef<number>(0);
  const [cam, setCam] = useState<Camera>({ k: 7, x: 0, y: 0 });
  const camRef = useRef<Camera>(cam);
  camRef.current = cam;

  const clampCam = (c: Camera, w: number, h: number): Camera => {
    const k = clamp(c.k, 1.1, 60);
    const x = clamp(c.x, w - 60 - 180 * k, 60 + 180 * k);
    const y = clamp(c.y, h - 60 - 84 * k, 60 + 90 * k);
    return { k, x, y };
  };

  const fitEurope = (): void => {
    const el = wrapRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const k = clamp(Math.min(rect.width / 46, rect.height / 24), 2, 30);
    // центр: lon=13 -> x=-13, lat=49 -> y=-49
    setCam({ k, x: rect.width / 2 + 13 * k, y: rect.height / 2 + 49 * k });
  };

  useEffect(() => { fitEurope(); }, []);

  const zoomAt = (sx: number, sy: number, factor: number): void => {
    const el = wrapRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const c = camRef.current;
    const nk = clamp(c.k * factor, 1.1, 60);
    const wx = (sx - c.x) / c.k;
    const wy = (sy - c.y) / c.k;
    const nc = clampCam({ k: nk, x: sx - wx * nk, y: sy - wy * nk }, rect.width, rect.height);
    setCam(nc);
  };

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>): void => {
    (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
    const rect = wrapRef.current?.getBoundingClientRect();
    if (!rect) return;
    pointersRef.current.set(e.pointerId, { x: e.clientX - rect.left, y: e.clientY - rect.top });
    movedRef.current = 0;
    lastMidRef.current = null;
    lastDistRef.current = 0;
  };

  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>): void => {
    const map = pointersRef.current;
    if (!map.has(e.pointerId)) return;
    const rect = wrapRef.current?.getBoundingClientRect();
    if (!rect) return;
    map.set(e.pointerId, { x: e.clientX - rect.left, y: e.clientY - rect.top });
    const pts = [...map.values()];
    if (pts.length === 1) {
      const p = pts[0] as PointerInfo;
      const last = lastMidRef.current;
      if (last) {
        const dx = p.x - last.x, dy = p.y - last.y;
        movedRef.current += Math.abs(dx) + Math.abs(dy);
        const c = camRef.current;
        setCam(clampCam({ ...c, x: c.x + dx, y: c.y + dy }, rect.width, rect.height));
      }
      lastMidRef.current = p;
    } else if (pts.length >= 2) {
      const [a, b] = pts as [PointerInfo, PointerInfo];
      const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      const dist = Math.hypot(a.x - b.x, a.y - b.y);
      const lastMid = lastMidRef.current;
      if (lastMid && lastDistRef.current > 0) {
        const c = camRef.current;
        const nk = clamp(c.k * (dist / lastDistRef.current), 1.1, 60);
        const wx = (lastMid.x - c.x) / c.k;
        const wy = (lastMid.y - c.y) / c.k;
        const nc = clampCam(
          { k: nk, x: mid.x - wx * nk, y: mid.y - wy * nk },
          rect.width, rect.height,
        );
        setCam(nc);
        movedRef.current += Math.abs(mid.x - lastMid.x) + Math.abs(mid.y - lastMid.y) + Math.abs(dist - lastDistRef.current);
      }
      lastMidRef.current = mid;
      lastDistRef.current = dist;
    }
  };

  const endPointer = (e: React.PointerEvent<HTMLDivElement>): void => {
    pointersRef.current.delete(e.pointerId);
    if (pointersRef.current.size < 2) lastDistRef.current = 0;
    if (pointersRef.current.size === 0) lastMidRef.current = null;
  };

  const onWheel = (e: React.WheelEvent<HTMLDivElement>): void => {
    const rect = wrapRef.current?.getBoundingClientRect();
    if (!rect) return;
    zoomAt(e.clientX - rect.left, e.clientY - rect.top, Math.exp(-e.deltaY * 0.0012));
  };

  const handleCountryClick = (id: string): void => {
    if (movedRef.current > 10) return;
    onSelectCountry(id);
  };

  const battleRegions = new Set(state.battles.map((b) => b.regionId));
  const sizeForUi = clamp(11 / cam.k, 0.3, 1.7);
  const fontForUi = clamp(17 / cam.k, 0.45, 2.4);

  return (
    <div
      ref={wrapRef}
      className="map-wrap"
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={endPointer}
      onPointerCancel={endPointer}
      onWheel={onWheel}
    >
      <svg className="map-svg" width="100%" height="100%" preserveAspectRatio="none" aria-label="Карта мира">
        <rect x={-1000} y={-1000} width={3000} height={3000} fill="#0a1420" />
        <g transform={`translate(${cam.x},${cam.y}) scale(${cam.k})`}>
          {COUNTRIES.map((c) => {
            const region: RegionState | undefined = state.regions[c.id];
            const ownerId = region?.ownerId ?? '';
            const owner = state.players.find((p) => p.id === ownerId);
            const isOwn = ownerId === viewerId;
            const allied = state.alliances.some(([a, b]) =>
              (a === viewerId && b === ownerId) || (b === viewerId && a === ownerId));
            const atWar = state.wars.some(([a, b]) =>
              (a === viewerId && b === ownerId) || (b === viewerId && a === ownerId));
            const inBattle = battleRegions.has(c.id);
            const relation: Relation = isOwn ? 'own' : allied ? 'ally' : (atWar || inBattle) ? 'enemy' : 'neutral';
            const fill = fillFor(relation, owner?.isBot === false);
            const selected = c.id === selectedId;
            const targeted = highlightIds.has(c.id);
            return (
              <path
                key={c.id}
                d={c.path}
                data-country={c.id}
                fill={fill}
                fillOpacity={selected ? 0.95 : 0.82}
                stroke={selected ? '#ffd75e' : targeted ? '#ffe98a' : '#0c1219'}
                strokeWidth={selected ? 2.4 : targeted ? 1.8 : 0.7}
                vectorEffect="non-scaling-stroke"
                strokeDasharray={targeted && !selected ? '5 3' : undefined}
                className={`country-path${targeted ? ' targetable' : ''}${inBattle ? ' in-battle' : ''}`}
                onClick={(): void => handleCountryClick(c.id)}
              />
            );
          })}

          {/* Здания-фигуры на регионах */}
          {Object.values(state.regions).map((region) => {
            if (!region.buildings.length) return null;
            const country = COUNTRY_BY_ID.get(region.countryId);
            if (!country) return null;
            return (
              <g key={`b-${region.countryId}`}>
                {region.buildings.map((b, i) => {
                  const off = SLOT_OFFSETS[i % SLOT_OFFSETS.length] as [number, number];
                  const x = country.capital.x + off[0];
                  const y = country.capital.y + off[1];
                  return (
                    <g key={b.id}>
                      <BuildingShape kind={b.kind} x={x} y={y} s={sizeForUi} done={b.done} />
                      {!b.done && (
                        <g>
                          <rect x={x - sizeForUi} y={y + sizeForUi * 0.95} width={2 * sizeForUi} height={sizeForUi * 0.32} fill="#0a0f16" opacity={0.75} />
                          <rect x={x - sizeForUi} y={y + sizeForUi * 0.95} width={2 * sizeForUi * b.progress} height={sizeForUi * 0.32} fill="#ffd75e" />
                        </g>
                      )}
                    </g>
                  );
                })}
              </g>
            );
          })}

          {/* Столицы выбранного региона + маркеры боёв */}
          {selectedId && ((): JSX.Element | null => {
            const c = COUNTRY_BY_ID.get(selectedId);
            if (!c) return null;
            return (
              <g>
                <circle cx={c.capital.x} cy={c.capital.y} r={sizeForUi * 0.5} fill="#ffd75e" stroke="#0a0f16" strokeWidth={0.12} />
                <text
                  x={c.capital.x}
                  y={c.capital.y - sizeForUi * 1.7}
                  textAnchor="middle"
                  fontSize={fontForUi}
                  fill="#fff"
                  stroke="#0a0f16"
                  strokeWidth={fontForUi * 0.16}
                  paintOrder="stroke"
                  className="map-label"
                >
                  {c.nameRu}
                </text>
              </g>
            );
          })()}

          {state.battles.map((b) => {
            const c = COUNTRY_BY_ID.get(b.regionId);
            if (!c) return null;
            return (
              <text
                key={`bt-${b.id}`}
                x={c.capital.x}
                y={c.capital.y - sizeForUi * 0.9}
                textAnchor="middle"
                fontSize={fontForUi * 1.5}
                className="battle-marker"
              >
                ⚔️
              </text>
            );
          })}

          {/* Движущиеся армии */}
          {state.moving.map((army) => {
            const fromId = army.path[army.hopIndex];
            const toId = army.path[Math.min(army.hopIndex + 1, army.path.length - 1)];
            const from = fromId ? COUNTRY_BY_ID.get(fromId) : undefined;
            const to = toId ? COUNTRY_BY_ID.get(toId) : undefined;
            if (!from || !to) return null;
            const t = army.hopDur > 0 ? clamp(army.hopT / army.hopDur, 0, 1) : 0;
            const x = from.capital.x + (to.capital.x - from.capital.x) * t;
            const y = from.capital.y + (to.capital.y - from.capital.y) * t;
            const isMine = army.ownerId === viewerId;
            const dominant = (Object.keys(army.units) as UnitKind[])
              .reduce((best, k) => (army.units[k] > army.units[best] ? k : best), 'infantry' as UnitKind);
            const emoji = army.mode !== 'ground' ? '✈️' : dominant === 'tanks' ? '🛡️' : dominant === 'artillery' ? '🎯' : dominant === 'aviation' ? '✈️' : '🪖';
            return (
              <g key={army.id} opacity={isMine ? 1 : 0.85}>
                <circle cx={x} cy={y} r={sizeForUi * 1.05} fill={isMine ? '#ffd75e' : '#ff6b5c'} stroke="#0a0f16" strokeWidth={sizeForUi * 0.18} />
                <text x={x} y={y + fontForUi * 0.38} textAnchor="middle" fontSize={fontForUi * 0.95}>{emoji}</text>
                <text
                  x={x}
                  y={y - sizeForUi * 1.25}
                  textAnchor="middle"
                  fontSize={fontForUi * 0.8}
                  fill="#fff"
                  stroke="#0a0f16"
                  strokeWidth={fontForUi * 0.18}
                  paintOrder="stroke"
                >
                  {armyTotal(army.units)}
                </text>
              </g>
            );
          })}
        </g>
      </svg>
      <div className="map-controls">
        <button type="button" className="map-ctrl-btn" aria-label="Приблизить" onClick={(): void => {
          const el = wrapRef.current; if (!el) return;
          const r = el.getBoundingClientRect(); zoomAt(r.width / 2, r.height / 2, 1.35);
        }}>+</button>
        <button type="button" className="map-ctrl-btn" aria-label="Отдалить" onClick={(): void => {
          const el = wrapRef.current; if (!el) return;
          const r = el.getBoundingClientRect(); zoomAt(r.width / 2, r.height / 2, 1 / 1.35);
        }}>−</button>
        <button type="button" className="map-ctrl-btn" aria-label="Вся Европа" onClick={fitEurope}>⌂</button>
      </div>
    </div>
  );
}
