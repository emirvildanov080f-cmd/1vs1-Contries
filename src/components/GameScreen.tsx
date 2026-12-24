import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import MapBoard from './MapBoard';
import type { MapScope } from '../data/datasets';
import {
  applyAction, armyTotal, bfsDistances, createGame, defenseBonusOf,
  getPlayer, hasBuildingDone, incomeOf, isOilRegion, manpowerCap,
  playerRegions, relationOf, tick,
} from '../engine/engine';
import {
  ALLY_COST, BUILDING_ORDER, BUILDINGS, MAX_BUILDINGS_PER_REGION, MISSIONS, UNIT_ORDER, UNITS,
} from '../engine/content';
import type {
  CountryData, GameEvent, GameState, PlayerAction, UnitKind,
} from '../engine/types';

const ENEMY_SHADES = ['#8c4444', '#7c3a4a', '#93502f', '#6e3f63', '#86504f', '#5f4455'];
const NEUTRAL_SHADES = ['#5b6b7a', '#647686', '#52616e', '#6d5f6a'];
const STRONGEST_ORDER: UnitKind[] = ['tanks', 'artillery', 'aviation', 'infantry'];
const SPEED_LABELS: Record<number, string> = { 0: '⏸', 1: '▶', 2: '▶▶', 3: '▶▶▶' };

const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));
const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

function hashOf(s: string): number {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return h;
}

interface Toast {
  id: number;
  text: string;
  tone: 'ok' | 'warn' | 'bad';
}

interface Targeting {
  fromId: string;
  unit: UnitKind;
  mode: 'move' | 'shell';
  count: number;
}

export interface GameControl {
  /** Применить чужое действие без тостов этого экрана; ошибку возвращает автору действия */
  actSilent(a: PlayerAction): { ok: boolean; error: string | null };
}

export interface GameControlRef {
  current: GameControl | null;
}

export interface RemoteSnapshot {
  seq: number;
  state: GameState;
  events: GameEvent[];
}

interface GameScreenProps {
  countries: CountryData[];
  scope: MapScope;
  countryId: string;
  onExit(): void;
  onRestart(): void;
  /** solo — локальная симуляция; host — шаги 0.25 c + рассылка; guest — рендер снапшотов хоста */
  mode?: 'solo' | 'host' | 'guest';
  humanId?: string;
  /** готовое стартовое состояние (хост создал игру, гость получил первый снапшот) */
  initialState?: GameState | null;
  /** входящие снапшоты хоста (гость) */
  remoteSnapshot?: RemoteSnapshot | null;
  /** удалённые уведомления (ошибки действий, отключение соперника) */
  remoteNotice?: { seq: number; text: string; tone: Toast['tone'] } | null;
  /** гость: отправить действие хосту; false — нет связи */
  onAction?: (a: PlayerAction) => boolean;
  /** хост: после каждого коммита отправить снапшот гостю */
  onCommit?: (state: GameState, events: GameEvent[]) => void;
  /** хост: регистрация тихого применения действий гостя */
  controlRef?: GameControlRef;
}

export default function GameScreen({
  countries, scope, countryId, onExit, onRestart,
  mode = 'solo', humanId = 'human-1', initialState = null,
  remoteSnapshot = null, remoteNotice = null, onAction, onCommit, controlRef,
}: GameScreenProps) {
  const HUMAN = humanId;
  const byId = useMemo(() => new Map(countries.map((c) => [c.id, c])), [countries]);
  const [game, setGame] = useState<GameState>(() =>
    initialState ?? createGame({ countries, humans: [{ id: HUMAN, name: 'Вы', countryId }] }));
  const gameRef = useRef(game);
  const [selectedId, setSelectedId] = useState<string | null>(countryId);
  const [targeting, setTargeting] = useState<Targeting | null>(null);
  const [hireQty, setHireQty] = useState<number>(1);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [victorySeen, setVictorySeen] = useState(false);
  const [panelTab, setPanelTab] = useState<'army' | 'hire' | 'build'>('army');
  const [railPanel, setRailPanel] = useState<'missions' | 'stats' | 'help' | null>(null);
  useEffect(() => {
    setPanelTab('army');
  }, [selectedId]);
  const toastSeq = useRef(0);
  const emptyUnavailable = useMemo(() => new Set<string>(), []);

  const pushToast = useCallback((text: string, tone: Toast['tone']) => {
    toastSeq.current += 1;
    const id = toastSeq.current;
    setToasts((prev) => [...prev.slice(-3), { id, text, tone }]);
    window.setTimeout(() => setToasts((prev) => prev.filter((t) => t.id !== id)), 5600);
  }, []);

  const handleEvents = useCallback((events: GameEvent[]) => {
    for (const e of events) {
      if (e.playerId !== HUMAN) continue;
      let tone: Toast['tone'] = 'ok';
      if (e.kind === 'capture') tone = 'ok';
      else if (e.kind === 'battle') tone = e.text.includes('разбита') ? 'bad' : 'warn';
      else if (e.kind === 'info' && e.text.includes('⛵')) tone = 'warn';
      pushToast(e.text, tone);
    }
  }, [pushToast]);

  const commit = useCallback((next: GameState, events: GameEvent[]) => {
    gameRef.current = next;
    setGame(next);
    handleEvents(events);
    if (mode === 'host') onCommit?.(next, events);
  }, [handleEvents, mode, onCommit]);

  const act = useCallback((a: PlayerAction): boolean => {
    if (mode === 'guest') {
      const ok = onAction ? onAction(a) : false;
      if (!ok) pushToast('📡 Нет связи с хостом — действие не отправлено', 'bad');
      return ok;
    }
    const r = applyAction(gameRef.current, a);
    if (r.error) {
      pushToast(r.error, 'bad');
      return false;
    }
    commit(r.state, r.events);
    return true;
  }, [commit, pushToast, mode, onAction]);

  // Хост: тихое применение действий гостя (ошибку хост вернёт автору, а не покажет себе)
  useEffect(() => {
    if (!controlRef) return;
    controlRef.current = {
      actSilent: (a: PlayerAction) => {
        const r = applyAction(gameRef.current, a);
        if (r.error) return { ok: false, error: r.error };
        commit(r.state, r.events);
        return { ok: true, error: null };
      },
    };
    return () => {
      controlRef.current = null;
    };
  }, [controlRef, commit]);

  // Игровой цикл: соло — плавный dt×speed; хост — фиксированные шаги 0.25 c с рассылкой снапшотов
  useEffect(() => {
    if (mode === 'guest') return;
    let raf = 0;
    let last = performance.now();
    let acc = 0;
    const loop = (now: number): void => {
      raf = requestAnimationFrame(loop);
      const dtReal = Math.min(0.5, (now - last) / 1000);
      last = now;
      const cur = gameRef.current;
      if (cur.speed === 0 || dtReal <= 0) return;
      const me = getPlayer(cur, HUMAN);
      if (me && !me.alive) return;
      if (mode === 'host') {
        acc += dtReal * cur.speed;
        let guard = 0;
        while (acc >= 0.25 && guard < 8) {
          guard += 1;
          acc -= 0.25;
          const r = tick(gameRef.current, 0.25);
          if (r.state !== gameRef.current) commit(r.state, r.events);
        }
        if (acc > 1) acc = 0; // отставание не накапливаем
        return;
      }
      const r = tick(cur, Math.min(0.1, dtReal) * cur.speed);
      if (r.state !== cur) commit(r.state, r.events);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [commit, mode, HUMAN]);

  // Гость: применяем снапшоты хоста по seq, события показываем тостами
  const lastSeqRef = useRef(0);
  useEffect(() => {
    if (mode !== 'guest' || !remoteSnapshot) return;
    if (remoteSnapshot.seq <= lastSeqRef.current) return;
    lastSeqRef.current = remoteSnapshot.seq;
    gameRef.current = remoteSnapshot.state;
    setGame(remoteSnapshot.state);
    handleEvents(remoteSnapshot.events);
  }, [mode, remoteSnapshot, handleEvents]);

  useEffect(() => {
    if (remoteNotice) pushToast(remoteNotice.text, remoteNotice.tone);
  }, [remoteNotice, pushToast]);

  const me = getPlayer(game, HUMAN);
  const humanAlive = Boolean(me?.alive);
  const myRegionCount = playerRegions(game, HUMAN).length;
  const missionIdx = me?.missionIndex ?? 0;
  const campaignDone = missionIdx >= MISSIONS.length;
  const missionLabel = campaignDone
    ? '🏆 Кампания пройдена'
    : `🎯 ${missionIdx + 1}/${MISSIONS.length} ${MISSIONS[missionIdx]?.title ?? ''}`;
  const victory = humanAlive && (myRegionCount === countries.length || campaignDone);
  const inc = incomeOf(game, HUMAN);
  const cap = manpowerCap(game, HUMAN);
  const homeName = byId.get(countryId)?.nameRu ?? countryId;

  // Достижимые цели в режиме прицеливания
  const reachable = useMemo(() => {
    if (!targeting) return null;
    let dist: Map<string, number>;
    if (targeting.mode === 'shell') dist = bfsDistances(game, targeting.fromId, 'land');
    else if (targeting.unit === 'aviation') dist = bfsDistances(game, targeting.fromId, 'union');
    else dist = bfsDistances(game, targeting.fromId, 'march', HUMAN, targeting.unit);
    const maxD = targeting.mode === 'shell'
      ? UNITS.artillery.range
      : targeting.unit === 'aviation' ? UNITS.aviation.range : Number.POSITIVE_INFINITY;
    const set = new Set<string>();
    for (const [id, d] of dist) {
      if (d === 0 || d > maxD) continue;
      const owner = game.regions[id]?.ownerId;
      if ((targeting.mode === 'shell' || targeting.unit === 'aviation') && owner
        && (owner === HUMAN || relationOf(game, HUMAN, owner) === 'ally')) continue;
      set.add(id);
    }
    return set;
  }, [game, targeting]);

  const fills = useMemo(() => {
    const out: Record<string, string> = {};
    for (const c of countries) {
      const r = game.regions[c.id];
      if (!r) continue;
      if (reachable && !reachable.has(c.id) && c.id !== targeting?.fromId) {
        out[c.id] = '#1b2735';
      } else if (r.ownerId === HUMAN) {
        out[c.id] = '#2e6fd8';
      } else {
        const rel = relationOf(game, HUMAN, r.ownerId);
        if (rel === 'ally') out[c.id] = '#2fae6e';
        else if (rel === 'war') out[c.id] = ENEMY_SHADES[hashOf(c.id) % ENEMY_SHADES.length] as string;
        else out[c.id] = NEUTRAL_SHADES[hashOf(c.id) % NEUTRAL_SHADES.length] as string;
      }
    }
    return out;
  }, [game, countries, reachable, targeting?.fromId]);

  // Бейджи армий гарнизонов и марши поверх карты (в координатах камеры)
  const renderOverlay = (uiK: number) => {
    const font = clamp(15 / uiK, 0.45, 2.0);
    const badgeR = clamp(7.5 / uiK, 0.3, 1.35);
    const elements: React.ReactNode[] = [];

    for (const c of countries) {
      const region = game.regions[c.id];
      if (!region) continue;
      const total = armyTotal(region.army);
      const shapes = region.buildings.map((b) => BUILDINGS[b.kind].shape).join('');
      if (total <= 0 && !shapes) continue;
      let strongest: UnitKind | null = null;
      for (const k of STRONGEST_ORDER) {
        if (region.army[k] > 0) { strongest = k; break; }
      }
      elements.push(
        <g key={`b-${c.id}`}>
          {total > 0 && strongest && (
            <>
              <circle cx={c.capital.x} cy={c.capital.y} r={badgeR} fill="#0d1622" opacity={0.85} stroke="#000" strokeWidth={0.08} />
              <text x={c.capital.x} y={c.capital.y + badgeR * 0.42} textAnchor="middle" fontSize={badgeR * 1.25}>
                {UNITS[strongest].emoji}
              </text>
              <text
                x={c.capital.x + badgeR * 0.95} y={c.capital.y + badgeR * 0.55}
                fontSize={font * 0.72} fill="#fff" stroke="#0a0f16" strokeWidth={font * 0.16}
                paintOrder="stroke" fontWeight={700}
              >
                {total}
              </text>
            </>
          )}
          {shapes && (
            <text
              x={c.capital.x} y={c.capital.y + (total > 0 ? badgeR + font * 0.85 : font * 0.4)}
              textAnchor="middle" fontSize={font * 0.78} fill="#ffd75e"
              stroke="#0a0f16" strokeWidth={font * 0.18} paintOrder="stroke" fontWeight={700}
            >
              {shapes}
            </text>
          )}
        </g>,
      );
    }

    for (const m of game.marches) {
      const from = byId.get(m.path[m.hopIndex] ?? '');
      const to = byId.get(m.path[m.hopIndex + 1] ?? '');
      if (!from || !to) continue;
      const x = lerp(from.capital.x, to.capital.x, clamp(m.progress, 0, 1));
      const y = lerp(from.capital.y, to.capital.y, clamp(m.progress, 0, 1));
      const isMine = m.ownerId === HUMAN;
      elements.push(
        <g
          key={`m-${m.id}`}
          style={{
            transform: `translate(${x}px, ${y}px)`,
            transition: mode === 'guest' ? 'transform 280ms linear' : 'none',
          }}
        >
          {m.mode === 'airstrike' && (
            <line
              x1={from.capital.x - x} y1={from.capital.y - y} x2={0} y2={0}
              stroke={isMine ? '#ffd75e' : '#ff8a7a'} strokeWidth={font * 0.22}
              strokeDasharray={`${font * 0.7} ${font * 0.5}`} opacity={0.85}
            />
          )}
          <circle cx={0} cy={0} r={badgeR * 1.05} fill={isMine ? '#ffd75e' : '#ff8a7a'} stroke="#0a0f16" strokeWidth={0.1} />
          <text x={0} y={badgeR * 0.45} textAnchor="middle" fontSize={badgeR * 1.3}>
            {UNITS[m.unit].emoji}
          </text>
          <text
            x={badgeR * 1.1} y={badgeR * 0.6} fontSize={font * 0.72}
            fill="#fff" stroke="#0a0f16" strokeWidth={font * 0.16} paintOrder="stroke" fontWeight={700}
          >
            {m.count}
          </text>
        </g>,
      );
    }

    return <g pointerEvents="none">{elements}</g>;
  };

  const onCountryClick = (id: string): void => {
    if (targeting) {
      if (id === targeting.fromId) {
        setTargeting(null);
        setSelectedId(id);
        return;
      }
      if (reachable && !reachable.has(id)) {
        pushToast('🎯 Эта страна сейчас недостижима для выбранных войск.', 'bad');
        return;
      }
      const ok = targeting.mode === 'shell'
        ? act({ kind: 'shell', playerId: HUMAN, fromId: targeting.fromId, toId: id, count: targeting.count })
        : act({ kind: 'move', playerId: HUMAN, fromId: targeting.fromId, toId: id, unit: targeting.unit, count: targeting.count });
      if (ok) {
        setTargeting(null);
        setSelectedId(id);
      }
      return;
    }
    setSelectedId(id);
  };

  const startTargeting = (fromId: string, unit: UnitKind, mode: 'move' | 'shell'): void => {
    const region = game.regions[fromId];
    if (!region) return;
    const avail = region.army[unit];
    if (avail <= 0) return;
    setTargeting({ fromId, unit, mode, count: avail });
    setSelectedId(fromId);
  };

  const adjustCount = (fn: (cur: number, avail: number) => number): void => {
    setTargeting((t) => {
      if (!t) return t;
      const avail = gameRef.current.regions[t.fromId]?.army[t.unit] ?? 0;
      if (avail <= 0) return t;
      return { ...t, count: clamp(fn(t.count, avail), 1, avail) };
    });
  };

  const selectedCountry = selectedId ? byId.get(selectedId) : undefined;
  const selRegion = selectedId ? game.regions[selectedId] : undefined;
  const selOwner = selRegion ? getPlayer(game, selRegion.ownerId) : undefined;
  const isMine = Boolean(selRegion && selRegion.ownerId === HUMAN);
  const selRel = selRegion ? relationOf(game, HUMAN, selRegion.ownerId) : 'neutral';
  const myRegionIds = new Set(playerRegions(game, HUMAN).map((r) => r.countryId));
  const adjacentToMe = Boolean(
    selectedCountry
    && [...selectedCountry.neighbors, ...selectedCountry.seaNeighbors].some((n) => myRegionIds.has(n)),
  );

  return (
    <main className="game-screen">
      <div className="picker-map">
        <MapBoard
          countries={countries}
          scope={scope}
          selectedId={targeting ? targeting.fromId : selectedId}
          unavailableIds={emptyUnavailable}
          onSelectCountry={onCountryClick}
          fills={fills}
          overlay={renderOverlay}
        />
      </div>

      <header className="hud">
        <div className="hud-strip">
          <span className="hud-flag">🏴 {homeName}</span>
          <span className="hud-chip">{myRegionCount} рег.</span>
          <span className="hud-chip mission-chip">{missionLabel}</span>
          <span className="hud-spacer" />
          {mode !== 'guest' && (
            <button type="button" className="hud-icon-btn" aria-label="Новая игра" onClick={onRestart}>↺</button>
          )}
          <button type="button" className="hud-icon-btn" aria-label="В меню выбора страны" onClick={onExit}>🏠</button>
        </div>
        <div className="hud-strip">
          <span className="hud-res">💰 {Math.floor(me?.gold ?? 0)}<small> +{inc.gold.toFixed(1)}/с</small></span>
          <span className="hud-res">👥 {Math.floor(me?.manpower ?? 0)}/{cap}<small> +{inc.pop.toFixed(1)}/с</small></span>
          <span className="hud-spacer" />
          {mode === 'guest' ? (
            <span className="hud-chip" title="Скорость игры задаёт хост">⏩ ×{game.speed}</span>
          ) : (
            <div className="speed-switch" role="group" aria-label="Скорость игры">
              {[0, 1, 2, 3].map((s) => (
                <button
                  key={s}
                  type="button"
                  className={game.speed === s ? 'active' : ''}
                  onClick={(): void => { act({ kind: 'setSpeed', playerId: HUMAN, speed: s }); }}
                >
                  {SPEED_LABELS[s] ?? '▶'}
                </button>
              ))}
            </div>
          )}
        </div>
      </header>

      <div className="toasts">
        {toasts.map((t) => (
          <div key={t.id} className={`toast ${t.tone}`}>{t.text}</div>
        ))}
      </div>

      <div className="offers">
        {game.offers.filter((o) => o.toId === HUMAN).map((o) => {
          const from = getPlayer(game, o.fromId);
          return (
            <div key={o.id} className="offer-card">
              <div className="offer-text">🤝 <b>{from?.name}</b> предлагает союз!</div>
              <div className="offer-btns">
                <button
                  type="button"
                  className="mini-btn"
                  onClick={(): void => { act({ kind: 'respondAlliance', playerId: HUMAN, offerId: o.id, accept: true }); }}
                >
                  Принять
                </button>
                <button
                  type="button"
                  className="mini-btn alt"
                  onClick={(): void => { act({ kind: 'respondAlliance', playerId: HUMAN, offerId: o.id, accept: false }); }}
                >
                  Отклонить
                </button>
              </div>
            </div>
          );
        })}
      </div>

      <div className="game-rail">
        <button
          type="button"
          className={railPanel === 'missions' ? 'active' : ''}
          aria-label="Миссии кампании"
          aria-pressed={railPanel === 'missions'}
          onClick={(): void => setRailPanel((r) => (r === 'missions' ? null : 'missions'))}
        >
          🎯
        </button>
        <button
          type="button"
          className={railPanel === 'stats' ? 'active' : ''}
          aria-label="Статистика"
          aria-pressed={railPanel === 'stats'}
          onClick={(): void => setRailPanel((r) => (r === 'stats' ? null : 'stats'))}
        >
          📊
        </button>
        <button
          type="button"
          className={railPanel === 'help' ? 'active' : ''}
          aria-label="Как играть"
          aria-pressed={railPanel === 'help'}
          onClick={(): void => setRailPanel((r) => (r === 'help' ? null : 'help'))}
        >
          ❓
        </button>
      </div>

      {railPanel && (
        <aside className="rail-popover">
          <div className="rail-pop-head">
            <b>{railPanel === 'missions' ? '🎯 Кампания' : railPanel === 'stats' ? '📊 Статистика' : '❓ Как играть'}</b>
            <button type="button" aria-label="Закрыть" onClick={(): void => setRailPanel(null)}>✕</button>
          </div>
          {railPanel === 'missions' && (
            <ul className="mission-list">
              {MISSIONS.map((m, i) => (
                <li key={m.title} className={i < missionIdx ? 'done' : i === missionIdx ? 'current' : ''}>
                  {i < missionIdx ? '✅' : i === missionIdx ? '▶️' : '🔒'} <b>{m.title}</b> — {m.desc}
                </li>
              ))}
            </ul>
          )}
          {railPanel === 'stats' && (
            <ul className="stats-list">
              <li>🏴 Регионов: <b>{myRegionCount}</b></li>
              <li>💰 Доход: <b>{inc.gold.toFixed(1)}/с</b> · 👥 <b>{inc.pop.toFixed(1)}/с</b></li>
              <li>🏗 Зданий построено: <b>{me?.stats.buildingsBuilt ?? 0}</b></li>
              <li>⚔️ Выиграно боёв: <b>{me?.stats.battlesWon ?? 0}</b></li>
              <li>🏴 Захвачено регионов: <b>{me?.stats.regionsCaptured ?? 0}</b></li>
              <li>🎖 Всего нанято: <b>{me ? UNIT_ORDER.reduce((sum, k) => sum + me.stats.recruited[k], 0) : 0}</b></li>
            </ul>
          )}
          {railPanel === 'help' && (
            <div>
              <p className="help-text"><b>Цель:</b> выполняйте миссии кампании (🎯 в HUD) и не дайте захватить все свои регионы.</p>
              <p className="help-text"><b>Свой регион:</b> вкладки «Найм» и «Стройка». Нефтяной регион помечен 🛢 — нефть + завод дают синергию.</p>
              <p className="help-text"><b>Атака:</b> «➜ Отправить» у войск и тап по цели. Артиллерия 🎯 бьёт на 2 перехода без захвата, авиация ✈️ — на 4 и возвращается.</p>
              <p className="help-text"><b>Море:</b> переход через пролив — только из региона с портом ◆.</p>
              <p className="help-text"><b>Союз:</b> 250💰 соседу в его панели. Союзники зелёные: через них можно маршировать. Торговля с мирными соседями даёт золото.</p>
              <p className="help-text"><b>Скорость:</b> кнопки ⏸ ▶ ▶▶ ▶▶▶ вверху. В онлайне скоростью рулит хост.</p>
            </div>
          )}
        </aside>
      )}

      {targeting && (
        <div className="target-bar">
          <div className="target-text">
            {targeting.mode === 'shell'
              ? `🎯 Обстрел из «${byId.get(targeting.fromId)?.nameRu ?? ''}»`
              : targeting.unit === 'aviation'
                ? `✈️ Авиаудар из «${byId.get(targeting.fromId)?.nameRu ?? ''}»`
                : `➜ Марш из «${byId.get(targeting.fromId)?.nameRu ?? ''}»`}
            {' · '}{UNITS[targeting.unit].emoji}×{targeting.count}
            <div className="target-hint">Нажмите страну-цель на карте (подсвечены достижимые)</div>
          </div>
          <div className="target-row">
            <div className="stepper">
              <button type="button" onClick={(): void => adjustCount((c) => c - 1)}>−1</button>
              <button type="button" onClick={(): void => adjustCount((c) => c + 1)}>+1</button>
              <button type="button" onClick={(): void => adjustCount((c) => c * 5)}>×5</button>
              <button type="button" onClick={(): void => adjustCount((_c, avail) => avail)}>Все</button>
            </div>
            <button
              type="button"
              className="target-cancel"
              onClick={(): void => { setTargeting(null); setSelectedId(targeting.fromId); }}
            >
              ✕ Отмена
            </button>
          </div>
        </div>
      )}

      {!targeting && selectedCountry && selRegion && (
        <section className="region-panel">
          <div className="panel-head">
            <div>
              <div className="panel-title">{selectedCountry.nameRu}</div>
              <div className="panel-sub">
                {isMine
                  ? 'Ваш регион'
                  : selRel === 'ally'
                    ? `Союзник 🤝 · ${selOwner?.name ?? '—'}`
                    : selRel === 'war'
                      ? `⚔️ Война · ${selOwner?.name ?? '—'}`
                      : `Нейтрал · ${selOwner?.name ?? '—'}`}
                {selRegion.buildings.length > 0
                  ? ` · объектов: ${selRegion.buildings.length}`
                  : ''}
              </div>
            </div>
            <button
              type="button"
              className="panel-close"
              aria-label="Закрыть панель"
              onClick={(): void => setSelectedId(null)}
            >
              ✕
            </button>
          </div>

          <div className="panel-body">
          {selRegion.buildings.length > 0 && (
            <div className="panel-buildings">
              {selRegion.buildings.map((b) => (
                <span key={b.id} className={`bld-chip${b.done ? '' : ' building'}`}>
                  {BUILDINGS[b.kind].shape} {BUILDINGS[b.kind].name}
                  {!b.done && ` · ${Math.floor(b.progress * 100)}%`}
                </span>
              ))}
            </div>
          )}

          {selectedId && isOilRegion(selectedId) && (
            <p className="panel-note">🛢 Нефтяной регион: нефть ● здесь особенно выгодна, а завод ◼ с ней даёт +20% золота.</p>
          )}

          {isMine ? (
            <>
              <div className="panel-tabs" role="tablist" aria-label="Разделы региона">
                <button type="button" role="tab" aria-selected={panelTab === 'army'} className={panelTab === 'army' ? 'active' : ''} onClick={(): void => setPanelTab('army')}>🎖 Армия</button>
                <button type="button" role="tab" aria-selected={panelTab === 'hire'} className={panelTab === 'hire' ? 'active' : ''} onClick={(): void => setPanelTab('hire')}>➕ Найм</button>
                <button type="button" role="tab" aria-selected={panelTab === 'build'} className={panelTab === 'build' ? 'active' : ''} onClick={(): void => setPanelTab('build')}>🏗 Стройка</button>
              </div>

              {panelTab === 'army' && (
                <>
              <h3>Армия</h3>
              <div className="unit-rows">
                {UNIT_ORDER.map((k) => {
                  const count = selRegion.army[k];
                  const def = UNITS[k];
                  return (
                    <div key={k} className={`unit-row${count === 0 ? ' empty' : ''}`}>
                      <span className="unit-ico">{def.emoji}</span>
                      <span className="unit-main">
                        <b>{def.name} ×{count}</b>
                        <small>атака {def.attack} · защита {def.defense}</small>
                      </span>
                      {count > 0 && (
                        <span className="unit-actions">
                          <button
                            type="button"
                            className="mini-btn"
                            onClick={(): void => startTargeting(selectedCountry.id, k, 'move')}
                          >
                            {k === 'aviation' ? '✈️ Удар' : '➜ Отправить'}
                          </button>
                          {k === 'artillery' && (
                            <button
                              type="button"
                              className="mini-btn alt"
                              onClick={(): void => startTargeting(selectedCountry.id, k, 'shell')}
                            >
                              🎯 Обстрел
                            </button>
                          )}
                        </span>
                      )}
                    </div>
                  );
                })}
              </div>
                </>
              )}

              {panelTab === 'hire' && (
                <>
              <h3>Найм</h3>
              <div className="qty-switch" role="group" aria-label="Количество найма">
                {[1, 5, 10].map((q) => (
                  <button
                    key={q}
                    type="button"
                    className={hireQty === q ? 'active' : ''}
                    onClick={(): void => setHireQty(q)}
                  >
                    ×{q}
                  </button>
                ))}
              </div>
              <div className="unit-rows">
                {UNIT_ORDER.map((k) => {
                  const def = UNITS[k];
                  const locked = def.requiresBuilding !== null && !hasBuildingDone(game, HUMAN, def.requiresBuilding);
                  return (
                    <div key={`h-${k}`} className="unit-row">
                      <span className="unit-ico">{def.emoji}</span>
                      <span className="unit-main">
                        <b>{def.name}{locked ? ' 🔒' : ''}</b>
                        <small>
                          {def.costGold}💰 {def.costPop}👥
                          {locked && def.requiresBuilding
                            ? ` · нужен ${BUILDINGS[def.requiresBuilding].name} ${BUILDINGS[def.requiresBuilding].shape}`
                            : ` · ${def.desc}`}
                        </small>
                      </span>
                      <button
                        type="button"
                        className="mini-btn"
                        onClick={(): void => { act({ kind: 'hire', playerId: HUMAN, countryId: selectedCountry.id, unit: k, count: hireQty }); }}
                      >
                        Нанять
                      </button>
                    </div>
                  );
                })}
              </div>
                </>
              )}

              {panelTab === 'build' && (
                <>
              <h3>Строительство</h3>
              <div className="build-grid">
                {BUILDING_ORDER.map((k) => {
                  const def = BUILDINGS[k];
                  const constructing = selRegion.buildings.find((b) => b.kind === k && !b.done);
                  const doneCount = selRegion.buildings.filter((b) => b.kind === k && b.done).length;
                  const full = selRegion.buildings.length >= MAX_BUILDINGS_PER_REGION;
                  return (
                    <button
                      key={k}
                      type="button"
                      className="build-btn"
                      disabled={Boolean(constructing) || full}
                      title={def.desc}
                      onClick={(): void => { act({ kind: 'build', playerId: HUMAN, countryId: selectedCountry.id, building: k }); }}
                    >
                      <span className="build-shape">{def.shape}</span>
                      <span className="build-name">{def.name}{doneCount > 0 ? ` ×${doneCount}` : ''}</span>
                      <span className="build-cost">
                        {constructing ? `строится ${Math.floor(constructing.progress * 100)}%` : `${def.cost}💰`}
                      </span>
                      {constructing && (
                        <span className="build-prog"><i style={{ width: `${Math.round(constructing.progress * 100)}%` }} /></span>
                      )}
                    </button>
                  );
                })}
              </div>
              {selRegion.buildings.length >= MAX_BUILDINGS_PER_REGION && (
                <p className="panel-note">Максимум 6 объектов в регионе.</p>
              )}
                </>
              )}
            </>
          ) : (
            <>
              <h3>{selRel === 'ally' ? 'Гарнизон союзника' : selRel === 'war' ? 'Гарнизон врага' : 'Гарнизон'}</h3>
              {armyTotal(selRegion.army) === 0 ? (
                <p className="panel-note">🎉 Гарнизон пуст — регион легко захватить.</p>
              ) : (
                <div className="unit-rows">
                  {UNIT_ORDER.filter((k) => selRegion.army[k] > 0).map((k) => (
                    <div key={k} className="unit-row">
                      <span className="unit-ico">{UNITS[k].emoji}</span>
                      <span className="unit-main">
                        <b>{UNITS[k].name} ×{selRegion.army[k]}</b>
                        <small>атака {UNITS[k].attack} · защита {UNITS[k].defense}</small>
                      </span>
                    </div>
                  ))}
                </div>
              )}
              {defenseBonusOf(selRegion) > 0 && (
                <p className="panel-note">🛡️ Оборона усилена зданиями на {Math.round(defenseBonusOf(selRegion) * 100)}%.</p>
              )}
              <p className="panel-note">
                Выберите свой регион с армией, нажмите «➜ Отправить» или «✈️ Удар», затем эту страну.
                Артиллерию можно оставить дома и нажать «🎯 Обстрел» (2 перехода).
              </p>
              {selOwner?.isBot && selRel === 'neutral' && (
                <button
                  type="button"
                  className="btn-ghost panel-wide"
                  onClick={(): void => { act({ kind: 'proposeAlliance', playerId: HUMAN, targetId: selRegion.ownerId }); }}
                >
                  🤝 Предложить союз · {ALLY_COST}💰
                </button>
              )}
              {selOwner?.isBot && selRel === 'ally' && (
                <button
                  type="button"
                  className="btn-ghost panel-wide danger"
                  onClick={(): void => { act({ kind: 'breakAlliance', playerId: HUMAN, targetId: selRegion.ownerId }); }}
                >
                  💔 Разорвать союз (бот затаит обиду)
                </button>
              )}
              {selRel === 'neutral' && !adjacentToMe && (
                <p className="panel-note">Союз предлагается только соседним странам — сначала приблизьтесь к границе.</p>
              )}
              {selRel === 'ally' && (
                <p className="panel-note">Союзник: ваши армии свободно проходят через его регионы и могут остаться гарнизоном, торговля продолжается.</p>
              )}
            </>
          )}
          </div>
        </section>
      )}

      {!humanAlive && (
        <div className="game-overlay">
          <div className="overlay-card">
            <h2>💀 Поражение</h2>
            <p>Все ваши регионы захвачены врагом.</p>
            <button type="button" className="btn-primary" onClick={onRestart}>↺ Играть ещё раз</button>
            <button type="button" className="btn-ghost" onClick={onExit}>🗺️ Другая страна</button>
          </div>
        </div>
      )}

      {humanAlive && victory && !victorySeen && (
        <div className="game-overlay">
          <div className="overlay-card">
            <h2>🏆 Победа!</h2>
            <p>{campaignDone
              ? 'Кампания из 7 миссий пройдена — вы стали региональной державой!'
              : 'Вы захватили все страны на этой карте!'}</p>
            <button type="button" className="btn-primary" onClick={(): void => setVictorySeen(true)}>Продолжить</button>
            <button type="button" className="btn-ghost" onClick={onRestart}>↺ Новая игра</button>
            <button type="button" className="btn-ghost" onClick={onExit}>🗺️ Другая страна</button>
          </div>
        </div>
      )}
    </main>
  );
}
