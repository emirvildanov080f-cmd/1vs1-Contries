import { BUILDING_ORDER, BUILDINGS, MISSIONS, MAX_BUILDINGS_PER_REGION, UNIT_ORDER, UNITS, ALLIANCE_COST } from '../engine/content';
import { COUNTRY_BY_ID } from '../engine/data';
import {
  areAllied, areAtWar, armyTotal, getPlayer, hasBuildingDone, incomeOf, manpowerCap,
  missionProgress, playerPower, playerRegions, playersAdjacent, regionDefenseMultiplier,
} from '../engine/engine';
import type { Army, GameState, PlayerAction, UnitKind } from '../engine/types';

export type PanelTab = 'front' | 'build' | 'diplomacy' | 'missions';

interface PanelProps {
  state: GameState;
  viewerId: string;
  selectedId: string | null;
  tab: PanelTab;
  setTab(tab: PanelTab): void;
  sheetOpen: boolean;
  setSheetOpen(open: boolean): void;
  draft: Army;
  setDraft(draft: Army): void;
  orderMode: 'march' | 'air' | null;
  onStartOrder(mode: 'march' | 'air'): void;
  onAction(action: PlayerAction): void;
  onToast(text: string): void;
}

const TABS: { id: PanelTab; label: string; icon: string }[] = [
  { id: 'front', label: 'Фронт', icon: '⚔️' },
  { id: 'build', label: 'Стройка', icon: '🔺' },
  { id: 'diplomacy', label: 'Дипломатия', icon: '🤝' },
  { id: 'missions', label: 'Миссии', icon: '🎖️' },
];

function armySummary(army: Army): string {
  return UNIT_ORDER.filter((k) => army[k] > 0)
    .map((k) => `${UNITS[k].emoji} ${army[k]}`)
    .join(' · ') || '—';
}

export default function Panels(props: PanelProps) {
  const { state, viewerId, selectedId, tab, setTab, sheetOpen, setSheetOpen } = props;
  const me = getPlayer(state, viewerId);
  const selectedCountry = selectedId ? COUNTRY_BY_ID.get(selectedId) : undefined;
  const region = selectedId ? state.regions[selectedId] : undefined;
  const owner = region ? getPlayer(state, region.ownerId) : undefined;
  const isMine = !!region && region.ownerId === viewerId;
  const inc = incomeOf(state, viewerId);

  const selectTab = (t: PanelTab): void => {
    if (t === tab && sheetOpen) setSheetOpen(false);
    else { setTab(t); setSheetOpen(true); }
  };

  return (
    <>
      <div className={`sheet${sheetOpen ? ' open' : ' closed'}`} aria-hidden={!sheetOpen}>
        <div className="sheet-body">
          <div className="sheet-head">
            {selectedCountry && region ? (
              <div>
                <div className="sheet-title">{selectedCountry.nameRu}</div>
                <div className="sheet-sub">
                  Владелец: <b>{owner?.name ?? '—'}</b>
                  {isMine ? ' (вы)' : areAllied(state, viewerId, region.ownerId) ? ' · союзник' : areAtWar(state, viewerId, region.ownerId) ? ' · война' : ' · нейтрал'}
                  {region.buildings.length ? ` · объектов: ${region.buildings.length}/${MAX_BUILDINGS_PER_REGION}` : ''}
                </div>
              </div>
            ) : (
              <div className="sheet-title">Страна не выбрана</div>
            )}
            <button type="button" className="icon-btn" aria-label="Свернуть" onClick={(): void => setSheetOpen(false)}>▾</button>
          </div>

          {tab === 'front' && (
            <FrontTab {...props} isMine={isMine} />
          )}
          {tab === 'build' && (
            <BuildTab {...props} isMine={isMine} />
          )}
          {tab === 'diplomacy' && <DiplomacyTab {...props} />}
          {tab === 'missions' && <MissionsTab {...props} />}

          {me && (
            <div className="sheet-footnote">
              💰 {Math.floor(me.gold)} (+{inc.gold.toFixed(1)}/с) · 👥 {Math.floor(me.manpower)}/{manpowerCap(state, viewerId)} (+{inc.pop.toFixed(1)}/с)
            </div>
          )}
        </div>
      </div>

      {!sheetOpen && (
        <button type="button" className="sheet-peek-floating" onClick={(): void => setSheetOpen(true)}>
          {selectedCountry ? `📍 ${selectedCountry.nameRu}` : 'Нажмите страну на карте'}
          {region ? ` · ${owner?.name ?? ''}` : ''} ▴
        </button>
      )}

      <nav className="rail" aria-label="Панели: фронт, стройка, дипломатия, миссии">
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            aria-pressed={tab === t.id && sheetOpen}
            aria-label={t.label}
            className={`rail-btn${tab === t.id && sheetOpen ? ' active' : ''}`}
            onClick={(): void => selectTab(t.id)}
          >
            <span className="rail-icon">{t.icon}</span>
            <span className="rail-label">{t.label}</span>
            {t.id === 'diplomacy' && state.offers.some((o) => o.toId === viewerId) && <span className="badge-dot">!</span>}
          </button>
        ))}
      </nav>
    </>
  );
}

function FrontTab(props: PanelProps & { isMine: boolean }) {
  const { state, viewerId, selectedId, isMine, draft, setDraft, onStartOrder, onAction, onToast } = props;
  const region = selectedId ? state.regions[selectedId] : undefined;
  const me = getPlayer(state, viewerId);
  if (!region || !selectedId) return <p className="hint">Нажмите на страну на карте, чтобы увидеть фронт.</p>;
  const battle = state.battles.find((b) => b.regionId === selectedId);
  const defMult = regionDefenseMultiplier(region);
  const incoming = state.moving.filter((m) => m.path[m.path.length - 1] === selectedId || m.targetId === selectedId);

  const bump = (unit: UnitKind, delta: number): void => {
    const max = region.army[unit];
    const next = Math.max(0, Math.min(max, draft[unit] + delta));
    setDraft({ ...draft, [unit]: next });
  };

  const hire = (unit: UnitKind, count: number): void => {
    onAction({ kind: 'hire', playerId: viewerId, countryId: selectedId, unit, count });
  };

  return (
    <div>
      <div className="army-line">
        <span>Армия региона: <b>{armySummary(region.army)}</b></span>
        {defMult > 1 && <span className="chip">🛡️ оборона ×{defMult.toFixed(2)}</span>}
      </div>
      {battle && (
        <p className="hint warn">
          ⚔️ Бой! Атакует {getPlayer(state, battle.attackerId)?.name ?? ''}: {armySummary(battle.units)}
          {battle.remote ? ' (артиллерия через регион)' : ''}
        </p>
      )}
      {incoming.length > 0 && (
        <p className="hint">➡️ Сюда идут: {incoming.map((m) => `${getPlayer(state, m.ownerId)?.name ?? ''} (${armySummary(m.units)})`).join(', ')}</p>
      )}

      {isMine && me ? (
        <>
          <h4>Нанять войска</h4>
          <div className="unit-list">
            {UNIT_ORDER.map((k) => {
              const def = UNITS[k];
              const locked = def.requiresBuilding !== null && !hasBuildingDone(state, viewerId, def.requiresBuilding);
              const afford1 = !locked && me.gold >= def.costGold && me.manpower >= def.costPop;
              return (
                <div key={k} className="unit-row">
                  <div className="unit-row-main">
                    <span className="unit-emoji">{def.emoji}</span>
                    <div>
                      <div><b>{def.name}</b> <span className="muted">атака {def.attack} · оборона {def.defense}</span></div>
                      <div className="muted small">{def.desc}</div>
                      <div className="muted small">💰 {def.costGold} · 👥 {def.costPop} · ход {def.hopTime}с</div>
                    </div>
                  </div>
                  <div className="row-btns">
                    <button type="button" className="btn" disabled={!afford1} onClick={(): void => hire(k, 1)}>+1</button>
                    <button type="button" className="btn" disabled={!afford1 || me.gold < def.costGold * 5 || me.manpower < def.costPop * 5} onClick={(): void => hire(k, 5)}>+5</button>
                  </div>
                  {locked && <div className="unit-lock">🔒 нужно: {BUILDINGS[def.requiresBuilding as keyof typeof BUILDINGS].name}</div>}
                </div>
              );
            })}
          </div>

          <h4>Отправить армию</h4>
          {UNIT_ORDER.map((k) => (
            <div key={k} className="draft-row">
              <span>{UNITS[k].emoji} {UNITS[k].name}: <b>{draft[k]}</b><span className="muted"> / {region.army[k]}</span></span>
              <span className="row-btns">
                <button type="button" className="btn small" onClick={(): void => bump(k, -1)}>−</button>
                <button type="button" className="btn small" onClick={(): void => bump(k, 1)}>+</button>
              </span>
            </div>
          ))}
          <div className="btn-row wrap">
            <button type="button" className="btn ghost" onClick={(): void => setDraft({ ...region.army })}>Вся армия</button>
            <button type="button" className="btn ghost" onClick={(): void => setDraft({
              infantry: Math.floor(region.army.infantry / 2), tanks: Math.floor(region.army.tanks / 2),
              artillery: Math.floor(region.army.artillery / 2), aviation: Math.floor(region.army.aviation / 2),
            })}>Половина</button>
            <button type="button" className="btn ghost" onClick={(): void => setDraft({ infantry: 0, tanks: 0, artillery: 0, aviation: 0 })}>Сбросить</button>
          </div>
          <div className="btn-row">
            <button
              type="button" className="btn primary grow"
              disabled={armyTotal(draft) === 0 && draft.aviation === 0}
              onClick={(): void => {
                if (armyTotal(draft) === 0) { onToast('Выберите хотя бы один отряд'); return; }
                onStartOrder('march');
              }}
            >➡️ Марш…</button>
            <button
              type="button" className="btn grow"
              disabled={draft.aviation === 0}
              onClick={(): void => onStartOrder('air')}
            >✈️ Авиаудар…</button>
          </div>
          <p className="hint">Марш идёт по своим/созным регионам; враг — только цель. Чистая артиллерия бьёт на 2 перехода, авиация — на 4 и возвращается.</p>
        </>
      ) : (
        <p className="hint">
          {areAllied(state, viewerId, region.ownerId)
            ? 'Это территория союзника. Атаковать нельзя, пока не разорвёте союз во вкладке «Дипломатия».'
            : 'Чужая территория. Выберите свою армию во вкладке «Фронт» своего региона, нажмите «Марш» и укажите эту страну как цель.'}
        </p>
      )}
    </div>
  );
}

function BuildTab(props: PanelProps & { isMine: boolean }) {
  const { state, viewerId, selectedId, isMine, onAction } = props;
  const region = selectedId ? state.regions[selectedId] : undefined;
  const me = getPlayer(state, viewerId);
  if (!region || !selectedId) return <p className="hint">Нажмите на страну на карте.</p>;
  return (
    <div>
      {region.buildings.length > 0 && (
        <div className="army-line">
          {region.buildings.map((b) => (
            <span key={b.id} className="chip" title={BUILDINGS[b.kind].desc}>
              {BUILDINGS[b.kind].shape} {BUILDINGS[b.kind].name}
              {!b.done ? ` · ${Math.round(b.progress * 100)}%` : ''}
            </span>
          ))}
        </div>
      )}
      {isMine && me ? (
        <>
          <p className="hint">В регионе максимум {MAX_BUILDINGS_PER_REGION} объектов. Фигура ставится у столицы; до готовности дохода нет.</p>
          <div className="build-grid">
            {BUILDING_ORDER.map((kind) => {
              const def = BUILDINGS[kind];
              const afford = me.gold >= def.cost && region.buildings.length < MAX_BUILDINGS_PER_REGION;
              return (
                <button
                  key={kind} type="button" className="build-card" disabled={!afford}
                  onClick={(): void => onAction({ kind: 'build', playerId: viewerId, countryId: selectedId, building: kind })}
                >
                  <span className="build-shape" style={{ color: '#ffd75e' }}>{def.shape}</span>
                  <span className="build-name">{def.name}</span>
                  <span className="build-desc">{def.desc}</span>
                  <span className="build-meta">💰 {def.cost} · ⏱ {def.buildTime}с</span>
                </button>
              );
            })}
          </div>
        </>
      ) : (
        <p className="hint">Строить фигуры можно только в своих регионах.</p>
      )}
    </div>
  );
}

function DiplomacyTab(props: PanelProps) {
  const { state, viewerId, onAction } = props;
  const me = getPlayer(state, viewerId);
  const myOffers = state.offers.filter((o) => o.toId === viewerId);
  const others = state.players.filter((p) => p.id !== viewerId && p.alive);
  const mine = others.filter((p) => !p.isBot);
  const bots = others.filter((p) => p.isBot).sort((a, b) => playerPower(state, b.id) - playerPower(state, a.id)).slice(0, 14);
  const list = [...mine, ...bots];

  const row = (p: typeof others[number]): JSX.Element => {
    const allied = areAllied(state, viewerId, p.id);
    const war = areAtWar(state, viewerId, p.id);
    const adjacent = playersAdjacent(state, viewerId, p.id);
    return (
      <div key={p.id} className="diplo-row">
        <div>
          <b>{p.name}</b>
          <span className="muted"> ({COUNTRY_BY_ID.get(p.countryId)?.nameRu ?? p.countryId})</span>
          <div className="muted small">
            {allied ? '🟢 союзник' : war ? '🔴 война' : adjacent ? `⚪ сосед · сила ~${Math.round(playerPower(state, p.id))}` : `сила ~${Math.round(playerPower(state, p.id))}`}
            {playerRegions(state, p.id).length > 1 ? ` · стран: ${playerRegions(state, p.id).length}` : ''}
          </div>
        </div>
        <div className="row-btns">
          {allied ? (
            <button type="button" className="btn danger" onClick={(): void => onAction({ kind: 'breakAlliance', playerId: viewerId, targetId: p.id })}>Разорвать</button>
          ) : (
            <button
              type="button" className="btn" disabled={!adjacent || !me || me.gold < ALLIANCE_COST}
              onClick={(): void => onAction({ kind: 'proposeAlliance', playerId: viewerId, targetId: p.id })}
            >Союз · {ALLIANCE_COST}💰</button>
          )}
        </div>
      </div>
    );
  };

  return (
    <div>
      {myOffers.map((o) => (
        <div key={o.id} className="offer-banner">
          <span>🤝 {getPlayer(state, o.fromId)?.name ?? 'Игрок'} предлагает союз!</span>
          <span className="row-btns">
            <button type="button" className="btn primary" onClick={(): void => onAction({ kind: 'respondOffer', playerId: viewerId, offerId: o.id, accept: true })}>Принять</button>
            <button type="button" className="btn danger" onClick={(): void => onAction({ kind: 'respondOffer', playerId: viewerId, offerId: o.id, accept: false })}>Отклонить</button>
          </span>
        </div>
      ))}
      <p className="hint">Союз — только соседу. Цена предложения: {ALLIANCE_COST} золота. Сильный противник соглашается охотнее. Союзник не атакует и защищён от ваших атак.</p>
      <div className="diplo-list">{list.map(row)}</div>
      {list.length === 0 && <p className="hint">Соперников не осталось.</p>}
    </div>
  );
}

function MissionsTab(props: PanelProps) {
  const { state, viewerId } = props;
  const me = getPlayer(state, viewerId);
  if (!me) return <p className="hint">Нет данных.</p>;
  const current = me.missionIndex < MISSIONS.length ? MISSIONS[me.missionIndex] : undefined;
  const prog = missionProgress(state, viewerId);
  return (
    <div>
      {current ? (
        <div className="mission-current">
          <div><b>🎯 {me.missionIndex + 1}. {current.title}</b></div>
          <div>{current.desc} · награда {current.reward}💰</div>
          <div className="progress"><span style={{ width: `${Math.min(100, (prog.current / Math.max(1, prog.target)) * 100)}%` }} /></div>
          <div className="muted small">Прогресс: {prog.current} / {prog.target}</div>
        </div>
      ) : (
        <p className="hint">🏆 Все миссии выполнены!</p>
      )}
      <div className="mission-list">
        {MISSIONS.map((m, i) => (
          <div key={m.title} className={`mission-item${i < me.missionIndex ? ' done' : i === me.missionIndex ? ' current' : ''}`}>
            <span>{i < me.missionIndex ? '✅' : i === me.missionIndex ? '🎯' : '🔒'} {i + 1}. {m.title}</span>
            <span className="muted small">{m.desc}</span>
            <span className="muted small">+{m.reward}💰</span>
          </div>
        ))}
      </div>
      <p className="hint">Стран под контролем: {playerRegions(state, viewerId).length} · захвачено: {me.stats.regionsCaptured}</p>
    </div>
  );
}
