import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { App as CapacitorApp } from '@capacitor/app';
import MapBoard from './components/MapBoard';
import Panels, { type PanelTab } from './components/Panels';
import { BUILDING_ORDER, BUILDINGS, CANDIDATES, MISSIONS } from './engine/content';
import { COUNTRY_BY_ID } from './engine/data';
import {
  applyAction, createGame, emptyArmy, getPlayer, incomeOf,
  reachableTargets, tick,
} from './engine/engine';
import type { Army, GameEvent, GameState, PlayerAction } from './engine/types';
import { GUEST_PLAYER_ID, HOST_PLAYER_ID, randomRoomCode, RoomSession, type LobbyInfo, type SessionCallbacks, type TransportKind } from './net/session';

type Screen = 'menu' | 'game';
type Role = 'solo' | 'host' | 'guest';

interface Toast {
  id: number;
  text: string;
  kind: GameEvent['kind'] | 'error' | 'info';
}

let toastSeq = 0;

export default function App() {
  const [screen, setScreen] = useState<Screen>('menu');
  const [gameState, setGameState] = useState<GameState | null>(null);
  const [myId, setMyId] = useState<string>('human-1');
  const [role, setRole] = useState<Role>('solo');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [tab, setTab] = useState<PanelTab>('front');
  const [sheetOpen, setSheetOpen] = useState(true);
  const [draft, setDraft] = useState<Army>(emptyArmy());
  const [orderMode, setOrderMode] = useState<'march' | 'air' | null>(null);
  const [orderFromId, setOrderFromId] = useState<string | null>(null);
  const [highlightIds, setHighlightIds] = useState<Set<string>>(new Set());
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [dismissEnd, setDismissEnd] = useState(false);
  const [peerGone, setPeerGone] = useState(false);

  // Меню / лобби
  const [playerName, setPlayerName] = useState('Командир');
  const [candidateId, setCandidateId] = useState<string | null>(null);
  const [roomCode, setRoomCode] = useState<string>(() => {
    const params = new URLSearchParams(window.location.search);
    return (params.get('room') ?? '').toUpperCase();
  });
  const [hosting, setHosting] = useState(false);
  const [joining, setJoining] = useState(false);
  const [busy, setBusy] = useState(false);
  const [lobby, setLobby] = useState<LobbyInfo>({ guestCountryId: null, guestName: '' });
  const [transport, setTransport] = useState<TransportKind | null>(null);

  const gameRef = useRef<GameState | null>(null);
  const myIdRef = useRef<string>('human-1');
  const roleRef = useRef<Role>('solo');
  const sessionRef = useRef<RoomSession | null>(null);
  const lastSnapRef = useRef<number>(0);
  const screenRef = useRef<Screen>('menu');
  screenRef.current = screen;

  // Deep-link из APK (onevs1://join?room=XXXX) и launch URL: подставляем код комнаты
  useEffect(() => {
    const applyUrl = (raw: string | null | undefined): void => {
      if (!raw) return;
      try {
        const room = new URL(raw).searchParams.get('room');
        if (room) setRoomCode(room.toUpperCase());
      } catch { /* не URL */ }
    };
    let handle: { remove(): Promise<void> } | undefined;
    CapacitorApp.getLaunchUrl().then((r) => applyUrl(r?.url)).catch(() => undefined);
    CapacitorApp.addListener('appUrlOpen', (e) => applyUrl(e.url))
      .then((h) => { handle = h; })
      .catch(() => undefined);
    return () => { void handle?.remove().catch(() => undefined); };
  }, []);

  const updateState = useCallback((s: GameState): void => {
    gameRef.current = s;
    setGameState(s);
  }, []);

  const pushToast = useCallback((text: string, kind: Toast['kind'] = 'info'): void => {
    toastSeq += 1;
    const id = toastSeq;
    setToasts((prev) => [...prev.slice(-3), { id, text, kind }]);
    window.setTimeout(() => setToasts((prev) => prev.filter((t) => t.id !== id)), 6500);
  }, []);

  const handleEvents = useCallback((events: GameEvent[]): void => {
    const me = myIdRef.current;
    for (const e of events) {
      if (e.playerId !== null && e.playerId !== me) continue;
      const kind: Toast['kind'] = e.kind;
      pushToast(e.text, kind);
      if (e.kind === 'allianceOffer') {
        setTab('diplomacy');
        setSheetOpen(true);
      }
    }
  }, [pushToast]);

  const resetGameUi = useCallback((state: GameState, playerId: string, newRole: Role): void => {
    myIdRef.current = playerId;
    roleRef.current = newRole;
    setMyId(playerId);
    setRole(newRole);
    updateState(state);
    const me = getPlayer(state, playerId);
    setSelectedId(me?.countryId ?? null);
    setDraft(emptyArmy());
    setOrderMode(null);
    setOrderFromId(null);
    setHighlightIds(new Set());
    setTab('front');
    setSheetOpen(true);
    setDismissEnd(false);
    setPeerGone(false);
    setScreen('game');
    lastSnapRef.current = 0;
  }, [updateState]);

  const makeCallbacks = useCallback((): SessionCallbacks => ({
    onTransport(kind) { setTransport(kind); },
    onLobby(info) { setLobby(info); },
    onStart(state) { resetGameUi(state, GUEST_PLAYER_ID, 'guest'); },
    onSnapshot(state) { updateState(state); },
    onEvents(events) { handleEvents(events); },
    onAction(action) {
      const cur = gameRef.current;
      const session = sessionRef.current;
      if (!cur || !session) return;
      if (action.kind === 'setSpeed') return;
      const safe = { ...action, playerId: GUEST_PLAYER_ID } as PlayerAction;
      const r = applyAction(cur, safe);
      if (r.error) { session.sendActionError(r.error); return; }
      updateState(r.state);
      session.sendEvents(r.events);
      session.sendSnapshot(r.state);
      lastSnapRef.current = performance.now();
      handleEvents(r.events);
    },
    onActionError(message) { pushToast(`⚠️ ${message}`, 'error'); },
    onPeerGone() {
      setLobby({ guestCountryId: null, guestName: '' });
      setPeerGone(true);
      pushToast('⚠️ Друг отключился от комнаты', 'error');
    },
    onError(message) { pushToast(message, 'error'); },
  }), [handleEvents, pushToast, resetGameUi, updateState]);

  // ---- Игровой цикл (соло и хост) ----
  useEffect(() => {
    if (screen !== 'game' || role === 'guest') return;
    let raf = 0;
    let last = performance.now();
    let acc = 0;
    const frame = (now: number): void => {
      const dtReal = Math.min(0.1, (now - last) / 1000);
      last = now;
      const cur = gameRef.current;
      if (cur && !cur.over && cur.speed > 0) {
        acc += dtReal * cur.speed;
        let s = cur;
        let evs: GameEvent[] = [];
        let guard = 0;
        while (acc >= 0.25 && guard < 16) {
          const out = tick(s, 0.25);
          s = out.state;
          if (out.events.length) evs = evs.concat(out.events);
          acc -= 0.25;
          guard += 1;
        }
        if (s !== cur) {
          updateState(s);
          if (evs.length) {
            handleEvents(evs);
            if (roleRef.current === 'host') sessionRef.current?.sendEvents(evs);
          }
          if (roleRef.current === 'host' && now - lastSnapRef.current > 400) {
            sessionRef.current?.sendSnapshot(s);
            lastSnapRef.current = now;
          }
        }
      } else {
        acc = 0;
      }
      raf = window.requestAnimationFrame(frame);
    };
    raf = window.requestAnimationFrame(frame);
    return () => window.cancelAnimationFrame(raf);
  }, [screen, role, updateState, handleEvents]);

  const dispatch = useCallback((action: PlayerAction): string | null => {
    const cur = gameRef.current;
    if (!cur) return 'Игра не запущена';
    if (roleRef.current === 'guest') {
      sessionRef.current?.guestSendAction(action);
      return null;
    }
    const r = applyAction(cur, action);
    if (r.error) {
      pushToast(`⚠️ ${r.error}`, 'error');
      return r.error;
    }
    updateState(r.state);
    handleEvents(r.events);
    if (roleRef.current === 'host') {
      sessionRef.current?.sendEvents(r.events);
      sessionRef.current?.sendSnapshot(r.state);
      lastSnapRef.current = performance.now();
    }
    return null;
  }, [handleEvents, pushToast, updateState]);

  const cancelOrder = useCallback((): void => {
    setOrderMode(null);
    setOrderFromId(null);
    setHighlightIds(new Set());
  }, []);

  const startOrder = useCallback((mode: 'march' | 'air'): void => {
    const cur = gameRef.current;
    if (!cur || !selectedId) return;
    const region = cur.regions[selectedId];
    if (!region || region.ownerId !== myIdRef.current) {
      pushToast('Выберите свой регион с армией', 'error');
      return;
    }
    const effective: Army = mode === 'air'
      ? { infantry: 0, tanks: 0, artillery: 0, aviation: draft.aviation }
      : draft;
    if (mode === 'air' && draft.aviation === 0) {
      pushToast('В выбранном наборе нет авиации ✈️', 'error');
      return;
    }
    if (mode === 'march' && effective.infantry + effective.tanks + effective.artillery + effective.aviation === 0) {
      pushToast('Выберите хотя бы один отряд в наборе армии', 'error');
      return;
    }
    const targets = reachableTargets(cur, selectedId, myIdRef.current, effective);
    if (!targets.size) {
      pushToast('Нет доступных целей: путь идёт через свои/созные регионы', 'error');
      return;
    }
    setOrderFromId(selectedId);
    setOrderMode(mode);
    setHighlightIds(targets);
    setSheetOpen(false);
    pushToast(mode === 'air' ? '✈️ Выберите цель авиаудара на карте' : '➡️ Выберите регион назначения на карте', 'info');
  }, [draft, pushToast, selectedId]);

  const onSelectCountry = useCallback((id: string): void => {
    const cur = gameRef.current;
    if (!cur) return;
    if (orderMode && orderFromId) {
      if (id === orderFromId) { cancelOrder(); return; }
      if (!highlightIds.has(id)) {
        pushToast('Эта страна недоступна для выбранного набора войск', 'error');
        return;
      }
      const err = orderMode === 'air'
        ? dispatch({ kind: 'airStrike', playerId: myIdRef.current, fromCountryId: orderFromId, targetCountryId: id, count: draft.aviation })
        : dispatch({ kind: 'move', playerId: myIdRef.current, fromCountryId: orderFromId, targetCountryId: id, units: draft });
      if (!err) {
        cancelOrder();
        setSelectedId(id);
        setSheetOpen(true);
        setTab('front');
      }
      return;
    }
    setSelectedId(id);
    const region = cur.regions[id];
    if (region && region.ownerId === myIdRef.current) setDraft({ ...region.army });
    else setDraft(emptyArmy());
    setSheetOpen(true);
  }, [cancelOrder, dispatch, draft, highlightIds, orderFromId, orderMode, pushToast]);

  const exitToMenu = useCallback((): void => {
    try { sessionRef.current?.destroy(); } catch { /* уже закрыто */ }
    sessionRef.current = null;
    gameRef.current = null;
    setGameState(null);
    setHosting(false);
    setJoining(false);
    setBusy(false);
    setLobby({ guestCountryId: null, guestName: '' });
    setTransport(null);
    setRoomCode('');
    cancelOrder();
    const url = new URL(window.location.href);
    url.searchParams.delete('room');
    window.history.replaceState({}, '', url.toString());
    setScreen('menu');
  }, [cancelOrder]);

  // ---- Меню: соло ----
  const startSolo = (): void => {
    if (!candidateId) { pushToast('Сначала выберите страну', 'error'); return; }
    const st = createGame({
      humans: [{ id: 'human-1', name: playerName.trim() || 'Командир', countryId: candidateId }],
    });
    resetGameUi(st, 'human-1', 'solo');
  };

  // ---- Меню: хост ----
  const createRoom = async (): Promise<void> => {
    if (hosting || busy) return;
    setBusy(true);
    const code = randomRoomCode();
    setRoomCode(code);
    const url = new URL(window.location.href);
    url.searchParams.set('room', code);
    window.history.replaceState({}, '', url.toString());
    try {
      const session = await RoomSession.createHost(code, makeCallbacks());
      sessionRef.current = session;
      setHosting(true);
      pushToast(`🔗 Комната ${code} создана — отправьте другу ссылку`, 'info');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Не удалось создать комнату', 'error');
    } finally {
      setBusy(false);
    }
  };

  const startHostMatch = (): void => {
    if (!candidateId || !lobby.guestCountryId || !sessionRef.current) return;
    const st = createGame({
      humans: [
        { id: HOST_PLAYER_ID, name: playerName.trim() || 'Хост', countryId: candidateId },
        { id: GUEST_PLAYER_ID, name: lobby.guestName || 'Друг', countryId: lobby.guestCountryId },
      ],
    });
    resetGameUi(st, HOST_PLAYER_ID, 'host');
    sessionRef.current.startMatch(st);
    sessionRef.current.sendSnapshot(st);
  };

  // ---- Меню: гость ----
  const joinRoom = async (): Promise<void> => {
    if (!roomCode.trim() || joining || busy) return;
    if (!candidateId) { pushToast('Выберите страну — в онлайн-матче нужны соседние страны', 'error'); return; }
    setBusy(true);
    try {
      const session = await RoomSession.createGuest(roomCode.trim().toUpperCase(), makeCallbacks());
      sessionRef.current = session;
      session.guestPick(candidateId, playerName.trim() || 'Друг');
      setJoining(true);
      pushToast('Вы в комнате! Хост увидит вашу страну. Ждите старта.', 'info');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Не удалось войти в комнату', 'error');
    } finally {
      setBusy(false);
    }
  };

  const pickCandidate = (id: string): void => {
    setCandidateId(id);
    if (joining && sessionRef.current) {
      sessionRef.current.guestPick(id, playerName.trim() || 'Друг');
    }
  };

  const roomLink = useMemo(() => {
    if (!roomCode) return '';
    const url = new URL(window.location.href);
    url.searchParams.set('room', roomCode);
    return url.toString();
  }, [roomCode]);

  const copyLink = async (): Promise<void> => {
    try {
      await navigator.clipboard.writeText(roomLink);
      pushToast('Ссылка скопирована 🔗', 'info');
    } catch {
      pushToast('Не удалось скопировать — скопируйте вручную из поля выше', 'error');
    }
  };

  const shareRoom = async (): Promise<void> => {
    const text = `Заходи играть в 1VS1 — Страны! Комната ${roomCode}. Открой ссылку: ${roomLink} — или в APK введи код ${roomCode} вручную.`;
    const nav = navigator as Navigator & {
      share?: (data: { title?: string; text?: string; url?: string }) => Promise<void>;
    };
    if (nav.share) {
      try { await nav.share({ title: '1VS1 — Страны', text, url: roomLink }); return; }
      catch { /* пользователь закрыл шаринг */ }
    }
    await copyLink();
  };

  const myPlayer = gameState ? getPlayer(gameState, myId) : undefined;
  const mission = myPlayer && myPlayer.missionIndex < MISSIONS.length ? MISSIONS[myPlayer.missionIndex] : undefined;
  const inc = gameState && myPlayer ? incomeOf(gameState, myId) : { gold: 0, pop: 0 };
  const incomingOffers = gameState ? gameState.offers.filter((o) => o.toId === myId) : [];

  const lobbyAdjacent = useMemo(() => {
    if (!candidateId || !lobby.guestCountryId) return false;
    if (candidateId === lobby.guestCountryId) return false;
    return (COUNTRY_BY_ID.get(candidateId)?.neighbors ?? []).includes(lobby.guestCountryId);
  }, [candidateId, lobby.guestCountryId]);

  const guestHint = useMemo(() => {
    if (!candidateId) return 'Выберите страну из списка ниже и нажмите «Войти».';
    return 'Выберите соседнюю с будущей страной хоста страну — если страны не соседние, старт заблокируется.';
  }, [candidateId]);

  if (screen === 'menu' || !gameState) {
    return (
      <div className="menu-screen">
        <header className="menu-hero">
          <div className="menu-shapes" aria-hidden="true"><span>▭</span><span>◼</span><span>▲</span><span>●</span><span>◆</span><span>✦</span></div>
          <h1>1 VS 1 · СТРАНЫ</h1>
          <p>Мобильная RTS: строй фигуры-здания, собирай армию, заключай союзы и завоёвывай Европу против ботов или с другом по ссылке.</p>
          <div className="menu-version">v1.1.0</div>
        </header>

        <section className="menu-card">
          <label className="field-label" htmlFor="player-name">Ваше имя</label>
          <input
            id="player-name"
            className="text-input"
            value={playerName}
            maxLength={24}
            onChange={(e): void => setPlayerName(e.target.value)}
            placeholder="Командир"
          />
          <h2>1. Выберите стартовую страну</h2>
          <div className="candidate-grid">
            {CANDIDATES.map((c) => {
              const country = COUNTRY_BY_ID.get(c.countryId);
              const active = candidateId === c.countryId;
              return (
                <button
                  key={c.countryId} type="button"
                  className={`candidate-card${active ? ' active' : ''}`}
                  onClick={(): void => pickCandidate(c.countryId)}
                >
                  <span className="candidate-flag">{c.flag}</span>
                  <span className="candidate-name">{country?.nameRu ?? c.countryId}</span>
                  <span className="candidate-blurb">{c.blurb}</span>
                  <span className="candidate-neighbors">
                    Соседей: {country?.neighbors.length ?? 0}
                    {country ? ` · ${(country.neighbors.slice(0, 4).map((n) => COUNTRY_BY_ID.get(n)?.nameRu ?? n).join(', '))}` : ''}
                  </span>
                </button>
              );
            })}
          </div>
        </section>

        <section className="menu-card">
          <h2>2. Режим игры</h2>
          <button type="button" className="btn primary big" onClick={startSolo}>⚔️ Соло против ботов</button>

          {!hosting && !joining && (
            <div className="btn-row">
              <button type="button" className="btn big grow" disabled={busy} onClick={(): void => { void createRoom(); }}>
                🔗 Создать комнату и пригласить друга
              </button>
            </div>
          )}

          {hosting && (
            <div className="room-panel">
              <p><b>Комната {roomCode}</b> — друг открывает ссылку (в браузере или в APK) либо вводит код <b>{roomCode}</b> вручную в приложении, и выбирает СОСЕДНЮЮ с вашей страну:</p>
              <div className="btn-row">
                <input className="text-input grow" readOnly value={roomLink} aria-label="Ссылка на комнату" />
                <button type="button" className="btn" onClick={(): void => { void copyLink(); }}>Копировать</button>
                <button type="button" className="btn primary" onClick={(): void => { void shareRoom(); }}>📤 Поделиться</button>
              </div>
              <ul className="lobby-status">
                <li>{candidateId ? `✅ Вы: ${COUNTRY_BY_ID.get(candidateId)?.nameRu ?? ''}` : '⬜ Вы ещё не выбрали страну выше'}</li>
                <li>{lobby.guestCountryId ? `✅ Друг${lobby.guestName ? ` (${lobby.guestName})` : ''}: ${COUNTRY_BY_ID.get(lobby.guestCountryId)?.nameRu ?? ''}` : '⏳ Ждём друга…'}</li>
                {transport && <li>{transport === 'direct' ? '🔗 P2P: прямое соединение устройство-устройство' : transport === 'relay' ? '🔗 P2P: соединение через реле (NAT)' : '🔗 P2P: устанавливаем соединение…'}</li>}
              </ul>
              {lobby.guestCountryId && !lobbyAdjacent && (
                <p className="hint warn">⛔ Матч начнётся только когда оба выберут соседние страны (взаимное соседство обязательно). Ваш выбор: {COUNTRY_BY_ID.get(candidateId ?? '')?.nameRu ?? '—'}.</p>
              )}
              <button type="button" className="btn primary big" disabled={!candidateId || !lobby.guestCountryId || !lobbyAdjacent} onClick={startHostMatch}>
                🚀 Начать общий матч
              </button>
            </div>
          )}

          {!hosting && (
            <div className="room-panel">
              <h3>Войти в комнату друга</h3>
              <label className="field-label" htmlFor="room-code">Код комнаты или ссылка</label>
              <input
                id="room-code" className="text-input" value={roomCode} maxLength={80}
                onChange={(e): void => {
                  const v = e.target.value.trim();
                  setRoomCode(v);
                  if (v.includes('room=')) {
                    try {
                      const u = new URL(v);
                      setRoomCode((u.searchParams.get('room') ?? '').toUpperCase());
                    } catch { /* не URL — оставляем как есть */ }
                  }
                }}
                placeholder="Например, K7QX2M"
              />
              <p className="hint">{guestHint}</p>
              {!joining ? (
                <button type="button" className="btn big grow" disabled={busy || !roomCode.trim()} onClick={(): void => { void joinRoom(); }}>
                  🚪 Войти в комнату
                </button>
              ) : (
                <ul className="lobby-status">
                  <li>✅ Вы в комнате как <b>{COUNTRY_BY_ID.get(candidateId ?? '')?.nameRu ?? '—'}</b></li>
                  <li>⏳ Хост запустит матч, когда оба выберут соседние страны. Не закрывайте вкладку.</li>
                  {transport && <li>{transport === 'direct' ? '🔗 P2P: прямое соединение устройство-устройство' : transport === 'relay' ? '🔗 P2P: соединение через реле (NAT)' : '🔗 P2P: устанавливаем соединение…'}</li>}
                </ul>
              )}
            </div>
          )}
        </section>

        <details className="menu-card howto">
          <summary>❓ Как играть</summary>
          <ul>
            <li>Нажмите страну — внизу появятся вкладки «Фронт», «Стройка», «Дипломатия», «Миссии».</li>
            <li>Ставьте фигуры на свои регионы: ▭ город, ◼ завод, ▲ военпром, ● нефть, ◆ порт, ✦ авиабаза (подробности — во вкладке «Стройка»).</li>
            <li>Нанимайте войска, выбирайте набор армии и жмите «Марш», затем кликайте подсвеченную страну-цель.</li>
            <li>Боты копят армию и атакуют фронт. Соседям можно предложить союз за 250💰 во вкладке «Дипломатия».</li>
            <li>Карта тянется пальцем, зум — пинч или кнопки +/−. Скорость времени — в верхней панели.</li>
            <li>Победа — пройти все 7 миссий кампании. Поражение — потерять все страны.</li>
          </ul>
          <div className="legend-grid">
            {BUILDING_ORDER.map((k) => (
              <div key={k} className="legend-item"><span>{BUILDINGS[k].shape}</span> {BUILDINGS[k].name} — {BUILDINGS[k].desc}</div>
            ))}
          </div>
        </details>

        <Toasts toasts={toasts} />
      </div>
    );
  }

  const winner = gameState.winnerId ? getPlayer(gameState, gameState.winnerId) : undefined;
  const iWon = gameState.winnerId === myId;
  const iLost = myPlayer !== undefined && !myPlayer.alive;

  return (
    <div className="game-screen">
      <header className="hud">
        <button type="button" className="hud-menu-btn" onClick={exitToMenu} aria-label="В меню">☰</button>
        <div className="hud-mission">
          <span className="hud-mission-label">{mission ? `🎯 ${mission.title}` : '🎖️ Кампания'}</span>
          {mission && <span className="hud-mission-desc">{mission.desc}</span>}
        </div>
        <div className="hud-resources">
          <span className="hud-res" title="Золото">💰 {myPlayer ? Math.floor(myPlayer.gold) : 0}<small>+{inc.gold.toFixed(1)}/с</small></span>
          <span className="hud-res" title="Население">👥 {myPlayer ? Math.floor(myPlayer.manpower) : 0}<small>+{inc.pop.toFixed(1)}/с</small></span>
        </div>
        {role !== 'solo' && transport && (
          <span
            className={`hud-transport${transport === 'relay' ? ' relay' : ''}`}
            title={transport === 'direct'
              ? 'Прямое P2P-соединение устройство-устройство (WebRTC)'
              : transport === 'relay'
                ? 'Соединение через реле (NAT не дал прямой путь), но игра идёт как обычно'
                : 'Устанавливаем P2P-соединение…'}
          >
            🔗<span>{transport === 'direct' ? 'P2P напрямую' : transport === 'relay' ? 'P2P · реле' : 'P2P…'}</span>
          </span>
        )}
        <div className="hud-speed" role="group" aria-label="Скорость игры">
          {[0, 1, 2, 3].map((s) => (
            <button
              key={s} type="button"
              className={`speed-btn${gameState.speed === s ? ' active' : ''}`}
              disabled={role === 'guest'}
              title={role === 'guest' ? 'Скорость задаёт хост' : undefined}
              onClick={(): void => { dispatch({ kind: 'setSpeed', playerId: myId, speed: s }); }}
            >
              {s === 0 ? '⏸' : `${s}×`}
            </button>
          ))}
        </div>
      </header>

      {orderMode && (
        <div className="order-banner">
          <span>{orderMode === 'air' ? '✈️ Выберите цель авиаудара' : `➡️ Выберите цель армии из страны ${COUNTRY_BY_ID.get(orderFromId ?? '')?.nameRu ?? ''}`}</span>
          <button type="button" className="btn small danger" onClick={cancelOrder}>Отмена</button>
        </div>
      )}

      {incomingOffers.length > 0 && !orderMode && (
        <div className="offer-strip">
          <span>🤝 Предложение союза!</span>
          <button type="button" className="btn small primary" onClick={(): void => {
            const offer = incomingOffers[0];
            if (offer) dispatch({ kind: 'respondOffer', playerId: myId, offerId: offer.id, accept: true });
          }}>Принять</button>
          <button type="button" className="btn small danger" onClick={(): void => {
            const offer = incomingOffers[0];
            if (offer) dispatch({ kind: 'respondOffer', playerId: myId, offerId: offer.id, accept: false });
          }}>Отклонить</button>
        </div>
      )}

      <MapBoard
        state={gameState}
        viewerId={myId}
        selectedId={selectedId}
        highlightIds={highlightIds}
        onSelectCountry={onSelectCountry}
      />

      <Panels
        state={gameState}
        viewerId={myId}
        selectedId={selectedId}
        tab={tab}
        setTab={setTab}
        sheetOpen={sheetOpen}
        setSheetOpen={setSheetOpen}
        draft={draft}
        setDraft={setDraft}
        orderMode={orderMode}
        onStartOrder={startOrder}
        onAction={dispatch}
        onToast={(text): void => pushToast(text, 'error')}
      />

      <Toasts toasts={toasts} />

      {peerGone && role !== 'solo' && (
        <div className="end-overlay">
          <div className="end-card">
            <h2>📡 Связь потеряна</h2>
            <p>Друг отключился от комнаты. Матч заморожен на последнем состоянии.</p>
            <button type="button" className="btn primary big" onClick={exitToMenu}>В меню</button>
          </div>
        </div>
      )}

      {gameState.over && !dismissEnd && !peerGone && (
        <div className="end-overlay">
          <div className="end-card">
            <h2>{iWon ? '🏆 Победа!' : iLost ? '💥 Поражение' : '🏁 Матч завершён'}</h2>
            <p>
              {iWon
                ? 'Все миссии кампании выполнены. Вы контролируете ход истории!'
                : winner ? `Победитель: ${winner.name}` : 'Игра окончена.'}
            </p>
            <p className="muted">
              Стран под контролем: {myPlayer ? gameState.regions && Object.values(gameState.regions).filter((r) => r.ownerId === myId).length : 0}
            </p>
            <div className="btn-row">
              <button type="button" className="btn primary grow" onClick={exitToMenu}>Новая игра</button>
              <button type="button" className="btn grow" onClick={(): void => setDismissEnd(true)}>Смотреть карту</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function Toasts({ toasts }: { toasts: Toast[] }) {
  return (
    <div className="toasts" aria-live="polite">
      {toasts.map((t) => (
        <div key={t.id} className={`toast toast-${t.kind}`}>{t.text}</div>
      ))}
    </div>
  );
}
