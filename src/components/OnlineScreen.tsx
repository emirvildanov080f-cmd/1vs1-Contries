import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import MapBoard from './MapBoard';
import GameScreen, { type GameControlRef, type RemoteSnapshot } from './GameScreen';
import { countriesForScope, isPlayableCountry, type MapScope } from '../data/datasets';
import {
  countryDisplayName, countryNameSwapMap, loadLang, localizeEngineText,
  makeT, saveLang, type Lang, type TKey,
} from '../i18n';
import SettingsModal from './SettingsModal';
import { createGame } from '../engine/engine';
import type { CountryData, GameEvent, GameState, PlayerAction } from '../engine/types';
import {
  areAdjacentCountries, DEFAULT_RELAY_URL, generateRoomCode, normalizeRelayUrl,
  RELAY_URL_STORAGE_KEY, type NetMessage,
} from '../net/session';
import { RelayClient, type RelayCallbacks } from '../net/relay';

type Phase = 'setup' | 'waitingGuest' | 'guestPick' | 'waitingStart' | 'playing';
type ConnState = 'off' | 'connecting' | 'on';

/** Текст статуса/баннера: ключ словаря (локализуется при рендере) или сырая строка релея/хоста (переводится движком) */
type UiText = { key: TKey; params?: Record<string, string | number> } | { text: string };

interface PlayingInfo {
  mode: 'host' | 'guest';
  humanId: string;
  scope: MapScope;
  initialState: GameState;
}

interface GuestLobby {
  scope: MapScope;
  hostCountryId: string;
}

interface OnlineScreenProps {
  onExit(): void;
  lang?: Lang;
  onLangChange?: (lang: Lang) => void;
}

function readStoredUrl(): string {
  try {
    return window.localStorage.getItem(RELAY_URL_STORAGE_KEY) || DEFAULT_RELAY_URL;
  } catch {
    return DEFAULT_RELAY_URL;
  }
}

export default function OnlineScreen({ onExit, lang: langProp, onLangChange: onLangChangeProp }: OnlineScreenProps) {
  const [innerLang, setInnerLang] = useState<Lang>(() => loadLang());
  const lang: Lang = langProp ?? innerLang;
  const changeLang = useCallback((next: Lang): void => {
    if (onLangChangeProp) onLangChangeProp(next);
    else {
      setInnerLang(next);
      saveLang(next);
    }
  }, [onLangChangeProp]);
  const t = useMemo(() => makeT(lang), [lang]);
  const cName = useCallback((c: CountryData): string => countryDisplayName(c, lang), [lang]);
  const allSwap = useMemo(
    () => countryNameSwapMap([...countriesForScope('europe'), ...countriesForScope('world')]),
    [],
  );
  const renderUi = (x: UiText | null): string => {
    if (!x) return '';
    return 'key' in x ? t(x.key, x.params) : localizeEngineText(x.text, lang, allSwap);
  };
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [tab, setTab] = useState<'host' | 'guest'>('host');
  const [serverUrl, setServerUrl] = useState<string>(readStoredUrl);
  const [scope, setScope] = useState<MapScope>('europe');
  const [hostCountryId, setHostCountryId] = useState<string | null>(null);
  const [codeInput, setCodeInput] = useState('');
  const [myCode, setMyCode] = useState('');
  const [phase, setPhase] = useState<Phase>('setup');
  const [connState, setConnState] = useState<ConnState>('off');
  const [status, setStatus] = useState<UiText | null>(null);
  const [banner, setBanner] = useState<UiText | null>(null);
  const [guestLobby, setGuestLobby] = useState<GuestLobby | null>(null);
  const [guestCountryId, setGuestCountryId] = useState<string | null>(null);
  const [playing, setPlaying] = useState<PlayingInfo | null>(null);
  const [remoteSnapshot, setRemoteSnapshot] = useState<RemoteSnapshot | null>(null);
  const [remoteNotice, setRemoteNotice] = useState<{ seq: number; text: string; tone: 'ok' | 'warn' | 'bad' } | null>(null);

  const clientRef = useRef<RelayClient | null>(null);
  const controlRef = useRef<GameControlRef['current']>(null) as GameControlRef;
  const seqRef = useRef(0);
  const noticeSeqRef = useRef(0);
  const pendingRef = useRef<'host' | 'join' | null>(null);
  const myCodeRef = useRef('');
  const joinCodeRef = useRef('');
  const guestPlayerIdRef = useRef('guest');
  const playingRef = useRef<PlayingInfo | null>(null);

  // Актуальный контекст для колбэков клиента (создаются один раз)
  const ctxRef = useRef({ scope: 'europe' as MapScope, hostCountryId: '' });
  useEffect(() => {
    ctxRef.current = { scope, hostCountryId: hostCountryId ?? '' };
  });

  const notice = useCallback((text: string, tone: 'ok' | 'warn' | 'bad') => {
    noticeSeqRef.current += 1;
    setRemoteNotice({ seq: noticeSeqRef.current, text, tone });
  }, []);

  const callbacksRef = useRef<RelayCallbacks | null>(null);
  if (!callbacksRef.current) {
    callbacksRef.current = {
      onOpen: () => {
        setConnState('on');
        setStatus({ key: 'st.connected' });
        const client = clientRef.current;
        if (!client) return;
        if (pendingRef.current === 'host') client.host(myCodeRef.current);
        else if (pendingRef.current === 'join') client.join(joinCodeRef.current);
        pendingRef.current = null;
      },
      onHosted: () => {
        setPhase('waitingGuest');
        setBanner(null);
        setStatus({ key: 'st.hosted' });
      },
      onJoined: () => {
        setBanner(null);
        setStatus({ key: 'st.joined' });
      },
      onPeerJoined: () => {
        const client = clientRef.current;
        if (!client) return;
        client.send({
          t: 'lobby',
          scope: ctxRef.current.scope,
          hostCountryId: ctxRef.current.hostCountryId,
        } satisfies NetMessage);
        setStatus({ key: 'st.peerJoined' });
      },
      onPeerLeft: () => {
        notice('⚠️ Второй игрок отключился', 'warn');
        setStatus({ key: 'st.peerLeft' });
      },
      onError: (text) => {
        if (playingRef.current) notice(text, 'bad');
        else setBanner({ text });
      },
      onClose: (reason) => {
        setConnState('off');
        if (playingRef.current) notice(reason, 'warn');
        else setBanner({ text: reason });
      },
      onMessage: (data) => {
        if (!data || typeof data !== 'object' || !('t' in data)) return;
        const msg = data as NetMessage;
        const client = clientRef.current;
        switch (msg.t) {
          case 'lobby':
            setGuestLobby({ scope: msg.scope, hostCountryId: msg.hostCountryId });
            setGuestCountryId(null);
            setBanner(null);
            setPhase('guestPick');
            setStatus({ key: 'st.lobbySent' });
            break;
          case 'lobbyError':
            setBanner({ text: msg.text });
            setPhase('guestPick');
            setGuestCountryId(null);
            break;
          case 'hello': {
            // Хост: проверяем соседство и стартуем матч (авторитетная симуляция — на хосте)
            if (!client) break;
            const myScope = ctxRef.current.scope;
            const myCountry = ctxRef.current.hostCountryId;
            const countries = countriesForScope(myScope);
            if (!myCountry || !areAdjacentCountries(countries, myCountry, msg.countryId)) {
              const target = countries.find((c) => c.id === msg.countryId);
              const mine = countries.find((c) => c.id === myCountry);
              client.send({
                t: 'lobbyError',
                text: `«${target?.nameRu ?? msg.countryId}» не соседствует с «${mine?.nameRu ?? myCountry}». Старт возможен только соседними странами — выберите другую.`,
              } satisfies NetMessage);
              break;
            }
            const game = createGame({
              countries,
              humans: [
                { id: 'host', name: 'Вы (хост)', countryId: myCountry },
                { id: 'guest', name: 'Гость', countryId: msg.countryId },
              ],
            });
            client.send({
              t: 'start', scope: myScope, yourCountryId: msg.countryId, yourPlayerId: 'guest',
            } satisfies NetMessage);
            client.send({ t: 'snapshot', state: game, events: [] } satisfies NetMessage);
            const info: PlayingInfo = { mode: 'host', humanId: 'host', scope: myScope, initialState: game };
            playingRef.current = info;
            setPlaying(info);
            setPhase('playing');
            setStatus({ key: 'st.matchStarted' });
            break;
          }
          case 'start':
            guestPlayerIdRef.current = msg.yourPlayerId;
            break;
          case 'snapshot': {
            seqRef.current += 1;
            setRemoteSnapshot({ seq: seqRef.current, state: msg.state, events: msg.events });
            if (!playingRef.current) {
              const info: PlayingInfo = {
                mode: 'guest',
                humanId: guestPlayerIdRef.current,
                scope: ctxRef.current.scope,
                initialState: msg.state,
              };
              playingRef.current = info;
              setPlaying(info);
              setPhase('playing');
              setStatus({ key: 'st.matchStarted' });
            }
            break;
          }
          case 'action': {
            // Хост: подменяем авторство на гостя и применяем молча; ошибку возвращаем гостю
            if (!client) break;
            const forced = { ...msg.action, playerId: 'guest' } as PlayerAction;
            const res = controlRef.current?.actSilent(forced);
            if (!res) {
              client.send({ t: 'actionError', text: 'Хост ещё не готов принять действие' } satisfies NetMessage);
            } else if (!res.ok) {
              client.send({ t: 'actionError', text: res.error ?? 'Действие отклонено хостом' } satisfies NetMessage);
            }
            break;
          }
          case 'actionError':
            notice(msg.text, 'bad');
            break;
          case 'bye':
            notice('⚠️ Второй игрок вышел из матча', 'warn');
            break;
          default:
            break;
        }
      },
    };
  }

  useEffect(() => () => {
    clientRef.current?.close();
    clientRef.current = null;
  }, []);

  const connectAnd = useCallback((after: 'host' | 'join') => {
    let url: string;
    try {
      url = normalizeRelayUrl(serverUrl);
    } catch (e) {
      setBanner({ text: e instanceof Error ? e.message : 'Некорректный адрес сервера' });
      return;
    }
    try {
      window.localStorage.setItem(RELAY_URL_STORAGE_KEY, url);
    } catch {
      /* приватный режим — просто пропускаем */
    }
    setServerUrl(url);
    setBanner(null);
    pendingRef.current = after;
    if (!clientRef.current) {
      clientRef.current = new RelayClient(callbacksRef.current as RelayCallbacks);
    }
    const client = clientRef.current;
    if (client.isOpen) {
      if (after === 'host') client.host(myCodeRef.current);
      else client.join(joinCodeRef.current);
      pendingRef.current = null;
      return;
    }
    setConnState('connecting');
    setStatus({ key: 'st.connecting' });
    client.connect(url);
  }, [serverUrl]);

  const startHosting = useCallback(() => {
    const code = generateRoomCode();
    myCodeRef.current = code;
    setMyCode(code);
    connectAnd('host');
  }, [connectAnd]);

  const joinByCode = useCallback(() => {
    const code = codeInput.trim().toUpperCase();
    if (code.length < 4) {
      setBanner({ key: 'err.enterCode' });
      return;
    }
    joinCodeRef.current = code;
    connectAnd('join');
  }, [codeInput, connectAnd]);

  const confirmGuestCountry = useCallback(() => {
    if (!guestCountryId) return;
    clientRef.current?.send({ t: 'hello', countryId: guestCountryId, name: 'Вы' } satisfies NetMessage);
    setBanner(null);
    setPhase('waitingStart');
    setStatus({ key: 'st.waitingStart' });
  }, [guestCountryId]);

  const hostBroadcast = useCallback((state: GameState, events: GameEvent[]) => {
    clientRef.current?.send({ t: 'snapshot', state, events } satisfies NetMessage);
  }, []);

  const guestAction = useCallback((a: PlayerAction): boolean => {
    const client = clientRef.current;
    if (!client || !client.isOpen) return false;
    client.send({ t: 'action', action: a } satisfies NetMessage);
    return true;
  }, []);

  const leaveMatch = useCallback(() => {
    const client = clientRef.current;
    if (client && client.isOpen) {
      client.send({ t: 'bye' } satisfies NetMessage);
    }
    client?.close();
    clientRef.current = null;
    playingRef.current = null;
    setPlaying(null);
    setRemoteSnapshot(null);
    setGuestLobby(null);
    setMyCode('');
    setCodeInput('');
    setConnState('off');
    setBanner(null);
    setPhase('setup');
    setStatus(null);
  }, []);

  // --- Подбор стран на картах лобби ---
  const hostCountries = useMemo(() => countriesForScope(scope), [scope]);
  const hostUnavailable = useMemo(
    () => new Set(hostCountries.filter((c) => !isPlayableCountry(c)).map((c) => c.id)),
    [hostCountries],
  );

  const guestCountries = useMemo(
    () => (guestLobby ? countriesForScope(guestLobby.scope) : []),
    [guestLobby],
  );
  const guestUnavailable = useMemo(() => {
    if (!guestLobby) return new Set<string>();
    const host = guestCountries.find((c) => c.id === guestLobby.hostCountryId);
    const allowed = new Set([...(host?.neighbors ?? []), ...(host?.seaNeighbors ?? [])]);
    return new Set(guestCountries.filter((c) => !allowed.has(c.id)).map((c) => c.id));
  }, [guestLobby, guestCountries]);
  const guestHostCountry = guestLobby
    ? guestCountries.find((c) => c.id === guestLobby.hostCountryId)
    : undefined;
  const guestPicked = guestCountryId
    ? guestCountries.find((c) => c.id === guestCountryId)
    : undefined;
  const hostPicked = hostCountryId
    ? hostCountries.find((c) => c.id === hostCountryId)
    : undefined;

  if (phase === 'playing' && playing) {
    return (
      <GameScreen
        key={`${playing.mode}-${playing.humanId}`}
        countries={countriesForScope(playing.scope)}
        scope={playing.scope}
        countryId={playing.initialState.players.find((p) => p.id === playing.humanId)?.countryId ?? ''}
        onExit={leaveMatch}
        onRestart={leaveMatch}
        mode={playing.mode}
        humanId={playing.humanId}
        initialState={playing.initialState}
        remoteSnapshot={playing.mode === 'guest' ? remoteSnapshot : null}
        remoteNotice={remoteNotice}
        onAction={playing.mode === 'guest' ? guestAction : undefined}
        onCommit={playing.mode === 'host' ? hostBroadcast : undefined}
        controlRef={playing.mode === 'host' ? controlRef : undefined}
        lang={lang}
        onLangChange={changeLang}
      />
    );
  }

  return (
    <main className="online-screen">
      <header className="online-head">
        <button type="button" className="hud-icon-btn" aria-label={t('online.back')} onClick={onExit}>🏠</button>
        <div className="online-title">
          <b>{t('online.title')}</b>
          <span className={`conn-chip ${connState}`}>
            {connState === 'on' ? t('conn.on') : connState === 'connecting' ? t('conn.connecting') : t('conn.off')}
          </span>
        </div>
        <button
          type="button"
          className="hud-icon-btn"
          style={{ marginLeft: 'auto' }}
          aria-label={t('settings.title')}
          onClick={(): void => setSettingsOpen(true)}
        >
          ⚙️
        </button>
      </header>

      <div className="online-server">
        <label className="online-label" htmlFor="relay-url">{t('online.serverLabel')}</label>
        <input
          id="relay-url"
          className="online-input"
          type="text"
          inputMode="url"
          autoCapitalize="off"
          autoCorrect="off"
          value={serverUrl}
          onChange={(e): void => setServerUrl(e.target.value)}
          placeholder="wss://1vs1-relay.onrender.com"
        />
        <p className="online-hint">{t('online.hint')}</p>
      </div>

      {banner && <div className="online-banner" role="alert">{renderUi(banner)}</div>}
      {status && <div className="online-status">{renderUi(status)}</div>}

      {phase === 'setup' && (
        <>
          <div className="lobby-tabs" role="tablist" aria-label={t('online.modeAria')}>
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'host'}
              className={tab === 'host' ? 'active' : ''}
              onClick={(): void => setTab('host')}
            >
              {t('online.tabHost')}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'guest'}
              className={tab === 'guest' ? 'active' : ''}
              onClick={(): void => setTab('guest')}
            >
              {t('online.tabGuest')}
            </button>
          </div>

          {tab === 'host' ? (
            <>
              <div className="online-map">
                <div className="picker-map">
                  <MapBoard
                    countries={hostCountries}
                    scope={scope}
                    selectedId={hostCountryId}
                    unavailableIds={hostUnavailable}
                    onSelectCountry={(id): void => setHostCountryId(id)}
                    t={t}
                    countryName={cName}
                  />
                </div>
              </div>
              <div className="scope-switch online-scope" role="group" aria-label={t('online.scopeAria')}>
                <button
                  type="button"
                  className={scope === 'europe' ? 'active' : ''}
                  aria-pressed={scope === 'europe'}
                  onClick={(): void => { setScope('europe'); setHostCountryId(null); }}
                >
                  {t('scope.europe')}
                </button>
                <button
                  type="button"
                  className={scope === 'world' ? 'active' : ''}
                  aria-pressed={scope === 'world'}
                  onClick={(): void => { setScope('world'); setHostCountryId(null); }}
                >
                  {t('scope.world')}
                </button>
              </div>
              <div className="online-actions">
                <p className="online-note">
                  {hostPicked
                    ? t('online.hostYour', { name: cName(hostPicked) })
                    : t('online.hostPick')}
                </p>
                <button
                  type="button"
                  className="btn-primary"
                  disabled={!hostCountryId}
                  onClick={startHosting}
                >
                  {t('online.createRoom')}
                </button>
              </div>
            </>
          ) : (
            <div className="online-join">
              <label className="online-label" htmlFor="room-code">{t('online.codeLabel')}</label>
              <input
                id="room-code"
                className="online-input code-input"
                type="text"
                inputMode="text"
                autoCapitalize="characters"
                autoCorrect="off"
                maxLength={12}
                value={codeInput}
                onChange={(e): void => setCodeInput(e.target.value.toUpperCase())}
                placeholder="ABC123"
              />
              <p className="online-note">{t('online.joinNote')}</p>
              <button type="button" className="btn-primary" onClick={joinByCode}>
                {t('online.join')}
              </button>
            </div>
          )}
        </>
      )}

      {phase === 'waitingGuest' && (
        <div className="online-wait">
          <p className="online-note">{t('online.waitShare')}</p>
          <div className="big-code">{myCode}</div>
          <p className="online-note">{t('online.waitGuest')}</p>
          <button type="button" className="btn-ghost" onClick={leaveMatch}>{t('online.cancelRoom')}</button>
        </div>
      )}

      {phase === 'guestPick' && guestLobby && (
        <>
          <p className="online-note center">
            {t('online.guestPickHead', { name: guestHostCountry ? cName(guestHostCountry) : '—' })}
          </p>
          <div className="online-map">
            <div className="picker-map">
              <MapBoard
                countries={guestCountries}
                scope={guestLobby.scope}
                selectedId={guestCountryId}
                unavailableIds={guestUnavailable}
                onSelectCountry={(id): void => setGuestCountryId(id)}
                t={t}
                countryName={cName}
              />
            </div>
          </div>
          <div className="online-actions">
            <button
              type="button"
              className="btn-primary"
              disabled={!guestCountryId}
              onClick={confirmGuestCountry}
            >
              {guestPicked ? t('online.playFor', { name: cName(guestPicked) }) : t('online.chooseCountry')}
            </button>
            <button type="button" className="btn-ghost" onClick={leaveMatch}>{t('online.exit')}</button>
          </div>
        </>
      )}

      {phase === 'waitingStart' && (
        <div className="online-wait">
          <p className="online-note">{t('online.waitStart')}</p>
          <button type="button" className="btn-ghost" onClick={leaveMatch}>{t('online.cancel')}</button>
        </div>
      )}

      {settingsOpen && (
        <SettingsModal
          t={t}
          lang={lang}
          onLangChange={changeLang}
          onClose={(): void => setSettingsOpen(false)}
        />
      )}
    </main>
  );
}
