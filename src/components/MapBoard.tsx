import { memo, useCallback, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import type { CountryData } from '../engine/types';
import type { MapScope } from '../data/datasets';
import { makeT, type TFn } from '../i18n';

interface Camera {
  k: number;
  x: number;
  y: number;
}

export interface MapBoardProps {
  countries: CountryData[];
  scope: MapScope;
  selectedId: string | null;
  /** страны, которые нельзя выбрать (без соседей) */
  unavailableIds: ReadonlySet<string>;
  onSelectCountry(id: string): void;
  /** переопределение заливок по владельцам (игровой режим); null — расцветка выбора страны */
  fills?: Readonly<Record<string, string>> | null;
  /** слой поверх карты внутри камеры (армии, марши); получает текущий масштаб uiK */
  overlay?: ((uiK: number, lonScale: number) => ReactNode) | null;
  /** переводчик aria-подписей (по умолчанию RU) */
  t?: TFn;
  /** локализованное название страны для подписи выбранной (по умолчанию nameRu) */
  countryName?: (c: CountryData) => string;
}

const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));

interface CountryPathsProps {
  countries: CountryData[];
  selectedId: string | null;
  unavailableIds: ReadonlySet<string>;
  fills: Readonly<Record<string, string>> | null;
  onSelect(id: string): void;
}

function fillsEqual(a: Readonly<Record<string, string>> | null | undefined,
                    b: Readonly<Record<string, string>> | null | undefined): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  const ka = Object.keys(a);
  if (ka.length !== Object.keys(b).length) return false;
  return ka.every((k) => a[k] === b[k]);
}

/**
 * Тяжёлый слой SVG-путей: memo — перерисовка только при смене датасета/выбора.
 * Камера двигается снаружи (DOM-трансформ), поэтому панорама/зум не вызывают ре-рендеров.
 */
const CountryPaths = memo(
  function CountryPaths({ countries, selectedId, unavailableIds, fills, onSelect }: CountryPathsProps) {
    return (
      <g>
        {countries.map((c) => {
          const selected = c.id === selectedId;
          const unavailable = unavailableIds.has(c.id);
          return (
            <path
              key={c.id}
              d={c.path}
              data-country={c.id}
              fill={fills?.[c.id] ?? (unavailable ? 'url(#unavail-pattern)' : selected ? '#2e6fd8' : '#47617f')}
              fillOpacity={fills?.[c.id] ? 0.94 : unavailable ? 0.85 : selected ? 0.95 : 0.88}
              stroke={selected ? '#ffd75e' : '#0c1219'}
              strokeWidth={selected ? 2.4 : 0.7}
              vectorEffect="non-scaling-stroke"
              className={`country-path${unavailable || fills ? '' : ' selectable'}`}
              onClick={(): void => onSelect(c.id)}
            />
          );
        })}
      </g>
    );
  },
  (prev, next) =>
    prev.countries === next.countries &&
    prev.selectedId === next.selectedId &&
    prev.unavailableIds === next.unavailableIds &&
    fillsEqual(prev.fills, next.fills),
);

interface PointerInfo { x: number; y: number }

// lonScale — поправка на широту (cos): без неё страны выглядят растянутыми по горизонтали,
// особенно в Европе. Камера: screenX = cam.x + lon * k * lonScale, screenY = cam.y + (-lat) * k.
const SCOPE_VIEW: Record<MapScope, { centerLon: number; centerLat: number; spanLon: number; spanLat: number; lonScale: number }> = {
  europe: { centerLon: 12, centerLat: 52, spanLon: 78, spanLat: 40, lonScale: 0.62 },
  world: { centerLon: 8, centerLat: 20, spanLon: 385, spanLat: 195, lonScale: 0.94 },
};

const RU_T: TFn = makeT('ru');

export default function MapBoard({ countries, scope, selectedId, unavailableIds, onSelectCountry, fills = null, overlay = null, t, countryName }: MapBoardProps) {
  const tLocal: TFn = t ?? RU_T;
  const nameOf = (c: CountryData): string => (countryName ? countryName(c) : c.nameRu);
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const camGRef = useRef<SVGGElement | null>(null);
  const pointersRef = useRef<Map<number, PointerInfo>>(new Map());
  const lastMidRef = useRef<PointerInfo | null>(null);
  const lastDistRef = useRef<number>(0);
  const movedRef = useRef<number>(0);
  const onSelectRef = useRef(onSelectCountry);
  onSelectRef.current = onSelectCountry;
  const stableSelect = useCallback((id: string): void => {
    if (movedRef.current > 10) return;
    onSelectRef.current(id);
  }, []);

  const camRef = useRef<Camera>(((): Camera => {
    const w = typeof window !== 'undefined' ? window.innerWidth : 400;
    const h = typeof window !== 'undefined' ? window.innerHeight : 700;
    const view = SCOPE_VIEW.europe;
    const k = clamp(Math.min(w / (view.spanLon * view.lonScale), h / view.spanLat), 0.6, 30);
    return { k, x: w / 2 - view.centerLon * view.lonScale * k, y: h / 2 + view.centerLat * k };
  })());
  const [uiK, setUiK] = useState<number>(camRef.current.k);
  const uiKRef = useRef<number>(camRef.current.k);
  const zoomAnimRef = useRef<number>(0);

  const clampCam = (c: Camera, w: number, h: number): Camera => {
    const k = clamp(c.k, 0.5, 60);
    const ls = SCOPE_VIEW[scope].lonScale;
    const x = clamp(c.x, w - 60 - 180 * k * ls, 60 + 180 * k * ls);
    const y = clamp(c.y, h - 60 - 90 * k, 60 + 90 * k);
    return { k, x, y };
  };

  const applyCam = useCallback((c: Camera): void => {
    camRef.current = c;
    const g = camGRef.current;
    if (g) g.style.transform = `translate(${c.x}px, ${c.y}px) scale(${c.k * SCOPE_VIEW[scope].lonScale}, ${c.k})`;
    const bucket = Math.pow(2, Math.round(Math.log2(Math.max(c.k, 0.01)) * 2) / 2);
    if (Math.abs(bucket - uiKRef.current) / uiKRef.current > 0.01) {
      uiKRef.current = bucket;
      setUiK(bucket);
    }
  }, [scope]);

  const animateCameraTo = useCallback((target: Camera): void => {
    const el = wrapRef.current;
    if (!el) return;
    cancelAnimationFrame(zoomAnimRef.current);
    const rect = el.getBoundingClientRect();
    const from = { ...camRef.current };
    const to = clampCam(target, rect.width, rect.height);
    const start = performance.now();
    const dur = 280;
    const step = (now: number): void => {
      const t = clamp((now - start) / dur, 0, 1);
      const e = 1 - Math.pow(1 - t, 3);
      applyCam({
        k: from.k + (to.k - from.k) * e,
        x: from.x + (to.x - from.x) * e,
        y: from.y + (to.y - from.y) * e,
      });
      if (t < 1) zoomAnimRef.current = requestAnimationFrame(step);
    };
    zoomAnimRef.current = requestAnimationFrame(step);
  }, [applyCam]);

  const fitScope = useCallback((): void => {
    const el = wrapRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const view = SCOPE_VIEW[scope];
    const k = clamp(Math.min(rect.width / (view.spanLon * view.lonScale), rect.height / view.spanLat), 0.5, 30);
    applyCam({ k, x: rect.width / 2 - view.centerLon * view.lonScale * k, y: rect.height / 2 + view.centerLat * k });
  }, [applyCam, scope]);

  useLayoutEffect(() => {
    fitScope();
    return () => cancelAnimationFrame(zoomAnimRef.current);
  }, [fitScope]);

  const zoomAt = useCallback((sx: number, sy: number, factor: number, animate = false): void => {
    const el = wrapRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const c = camRef.current;
    const nk = clamp(c.k * factor, 0.5, 60);
    const ls = SCOPE_VIEW[scope].lonScale;
    const wx = (sx - c.x) / (c.k * ls);
    const wy = (sy - c.y) / c.k;
    const target = { k: nk, x: sx - wx * nk * ls, y: sy - wy * nk };
    if (animate) animateCameraTo(target);
    else applyCam(clampCam(target, rect.width, rect.height));
  }, [animateCameraTo, applyCam]);

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>): void => {
    cancelAnimationFrame(zoomAnimRef.current);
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
        applyCam(clampCam({ ...c, x: c.x + dx, y: c.y + dy }, rect.width, rect.height));
      }
      lastMidRef.current = p;
    } else if (pts.length >= 2) {
      const [a, b] = pts as [PointerInfo, PointerInfo];
      const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      const dist = Math.hypot(a.x - b.x, a.y - b.y);
      const lastMid = lastMidRef.current;
      if (lastMid && lastDistRef.current > 0) {
        const c = camRef.current;
        const nk = clamp(c.k * (dist / lastDistRef.current), 0.5, 60);
        const ls = SCOPE_VIEW[scope].lonScale;
        const wx = (lastMid.x - c.x) / (c.k * ls);
        const wy = (lastMid.y - c.y) / c.k;
        applyCam(clampCam({ k: nk, x: mid.x - wx * nk * ls, y: mid.y - wy * nk }, rect.width, rect.height));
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
    cancelAnimationFrame(zoomAnimRef.current);
    zoomAt(e.clientX - rect.left, e.clientY - rect.top, Math.exp(-e.deltaY * 0.0012));
  };

  const selectedCountry = selectedId ? countries.find((c) => c.id === selectedId) : undefined;
  const dotR = clamp(3.2 / uiK, 0.18, 1.1);
  const fontSize = clamp(15 / uiK, 0.45, 2.1);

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
      <svg className="map-svg" width="100%" height="100%" aria-label={tLocal('map.label')}>
        <defs>
          <pattern id="unavail-pattern" width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
            <rect width="5" height="5" fill="#2c3540" />
            <line x1="0" y1="0" x2="0" y2="5" stroke="#4a5766" strokeWidth="1.6" />
          </pattern>
        </defs>
        <rect x={-1000} y={-1000} width={3000} height={3000} fill="#0a1420" />
        <g ref={camGRef} className="camera-g">
          <CountryPaths
            countries={countries}
            selectedId={selectedId}
            unavailableIds={unavailableIds}
            fills={fills}
            onSelect={stableSelect}
          />
          {/* Столицы — маленькие точки, помогают попадать по мелким странам */}
          <g pointerEvents="none">
            {countries.map((c) => (
              <circle key={`cap-${c.id}`} cx={c.capital.x} cy={c.capital.y} r={dotR} fill="#0a0f16" opacity={0.45} />
            ))}
          </g>
          {overlay ? overlay(uiK, SCOPE_VIEW[scope].lonScale) : null}
          {selectedCountry && !fills && (
            <g
              pointerEvents="none"
              transform={`translate(${selectedCountry.capital.x} ${selectedCountry.capital.y}) scale(${1 / SCOPE_VIEW[scope].lonScale} 1) translate(${-selectedCountry.capital.x} ${-selectedCountry.capital.y})`}
            >
              <circle cx={selectedCountry.capital.x} cy={selectedCountry.capital.y} r={dotR * 1.6} fill="#ffd75e" stroke="#0a0f16" strokeWidth={0.14} />
              <text
                x={selectedCountry.capital.x}
                y={selectedCountry.capital.y - dotR * 3.4}
                textAnchor="middle"
                fontSize={fontSize}
                fill="#fff"
                stroke="#0a0f16"
                strokeWidth={fontSize * 0.16}
                paintOrder="stroke"
                className="map-label"
              >
                {nameOf(selectedCountry)}
              </text>
            </g>
          )}
        </g>
      </svg>
      <div className="map-controls">
        <button type="button" className="map-ctrl-btn" aria-label={tLocal('map.zoomIn')} onClick={(): void => {
          const el = wrapRef.current; if (!el) return;
          const r = el.getBoundingClientRect(); zoomAt(r.width / 2, r.height / 2, 1.4, true);
        }}>+</button>
        <button type="button" className="map-ctrl-btn" aria-label={tLocal('map.zoomOut')} onClick={(): void => {
          const el = wrapRef.current; if (!el) return;
          const r = el.getBoundingClientRect(); zoomAt(r.width / 2, r.height / 2, 1 / 1.4, true);
        }}>−</button>
        <button type="button" className="map-ctrl-btn" aria-label={tLocal('map.home')} onClick={(): void => {
          const el = wrapRef.current; if (!el) return;
          const rect = el.getBoundingClientRect();
          const view = SCOPE_VIEW[scope];
          const k = clamp(Math.min(rect.width / (view.spanLon * view.lonScale), rect.height / view.spanLat), 0.5, 30);
          animateCameraTo({ k, x: rect.width / 2 - view.centerLon * view.lonScale * k, y: rect.height / 2 + view.centerLat * k });
        }}>⌂</button>
      </div>
    </div>
  );
}
