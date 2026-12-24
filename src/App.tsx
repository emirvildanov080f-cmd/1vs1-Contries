import { useMemo, useRef, useState } from 'react';
import MapBoard from './components/MapBoard';
import GameScreen from './components/GameScreen';
import OnlineScreen from './components/OnlineScreen';
import { byIdForScope, countriesForScope, type MapScope } from './data/datasets';


type Screen = 'pick' | 'game' | 'online';

export default function App() {
  const [scope, setScope] = useState<MapScope>('europe');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [screen, setScreen] = useState<Screen>('pick');
  const [session, setSession] = useState(0);
  const noticeTimer = useRef<number | undefined>(undefined);

  const countries = countriesForScope(scope);
  const byId = byIdForScope(scope);
  const unavailableIds = useMemo(
    () => new Set(countries.filter((c) => c.neighbors.length < 2).map((c) => c.id)),
    [countries],
  );
  const selected = selectedId ? byId.get(selectedId) : undefined;

  const showNotice = (text: string): void => {
    setNotice(text);
    window.clearTimeout(noticeTimer.current);
    noticeTimer.current = window.setTimeout(() => setNotice(null), 4000);
  };

  const onSelectCountry = (id: string): void => {
    const c = byId.get(id);
    if (!c) return;
    if (c.neighbors.length < 2) {
      showNotice(`🚫 ${c.nameRu} — островное государство без соседей, играть за него нельзя. Выберите другую страну.`);
      return;
    }
    setSelectedId(id);
    setNotice(null);
  };

  const changeScope = (next: MapScope): void => {
    if (next === scope) return;
    setScope(next);
    setSelectedId(null);
    setNotice(null);
  };

  if (screen === 'online') {
    return <OnlineScreen onExit={(): void => setScreen('pick')} />;
  }

  if (screen === 'game' && selected) {
    return (
      <GameScreen
        key={`${scope}-${selected.id}-${session}`}
        countries={countries}
        scope={scope}
        countryId={selected.id}
        onExit={(): void => setScreen('pick')}
        onRestart={(): void => setSession((n) => n + 1)}
      />
    );
  }

  return (
    <main className="picker-screen">
      <div className="picker-map">
        <MapBoard
          countries={countries}
          scope={scope}
          selectedId={selectedId}
          unavailableIds={unavailableIds}
          onSelectCountry={onSelectCountry}
        />
      </div>

      <header className="picker-head">
        <div className="picker-title">
          <span className="picker-shapes" aria-hidden="true">▭◼▲●◆✦</span>
          <b>1 VS 1 · СТРАНЫ</b>
          <span className="version-chip">v1.0.0</span>
        </div>
        <div className="scope-switch" role="group" aria-label="Масштаб карты">
          <button
            type="button"
            className={scope === 'europe' ? 'active' : ''}
            aria-pressed={scope === 'europe'}
            onClick={(): void => changeScope('europe')}
          >
            🇪🇺 Европа
          </button>
          <button
            type="button"
            className={scope === 'world' ? 'active' : ''}
            aria-pressed={scope === 'world'}
            onClick={(): void => changeScope('world')}
          >
            🌍 Весь мир
          </button>
        </div>
      </header>

      {notice && <div className="picker-notice" role="alert">{notice}</div>}

      <div className="picker-card">
        {selected ? (
          <>
            <div className="picker-card-text">
              <div className="picker-country">{selected.nameRu}</div>
              <div className="picker-sub">
                {selected.name} · соседей: {selected.neighbors.length}
                {selected.neighbors.length > 0
                  ? ` — ${selected.neighbors.map((id) => byId.get(id)?.nameRu).filter((n): n is string => Boolean(n)).join(', ')}`
                  : ''}
              </div>
            </div>
            <button type="button" className="btn-primary" onClick={(): void => { setSession((n) => n + 1); setScreen('game'); }}>
              ▶ Играть за {selected.nameRu}
            </button>
          </>
        ) : (
          <div className="picker-hint">
            👆 Нажмите страну на карте, чтобы выбрать её. Карта тянется пальцем, зум — пинч или кнопки +/−.
            Заштрихованные страны — без соседей, за них играть нельзя.
          </div>
        )}
        <button
          type="button"
          className="btn-ghost online-btn"
          onClick={(): void => setScreen('online')}
        >
          🌐 Играть онлайн с другом
        </button>
      </div>
    </main>
  );
}
