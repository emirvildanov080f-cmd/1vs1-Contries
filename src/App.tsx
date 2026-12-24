import { useMemo, useRef, useState } from 'react';
import MapBoard from './components/MapBoard';
import { byIdForScope, countriesForScope, type MapScope } from './data/datasets';

const STAGES: { title: string; status: string }[] = [
  { title: 'Скелет: Vite + React + Capacitor + CI APK', status: '✅ этап 1' },
  { title: 'Движок: экономика, здания-фигуры, войска', status: '✅ этап 2' },
  { title: 'Карта: Европа / Весь мир, выбор страны на карте', status: '✅ этап 3' },
  { title: 'Фронт: марши и бои', status: '⏳ этап 4' },
  { title: 'Боты (мирные), дипломатия, миссии', status: '⏳ этап 5' },
  { title: 'Онлайн: свой релей-сервер (бесплатный хостинг)', status: '⏳ этап 6' },
  { title: 'UI-полировка и релиз v1.0.0', status: '⏳ этапы 7–8' },
];

type Screen = 'pick' | 'chosen';

export default function App() {
  const [scope, setScope] = useState<MapScope>('europe');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [screen, setScreen] = useState<Screen>('pick');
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

  if (screen === 'chosen' && selected) {
    const neighborNames = selected.neighbors
      .map((id) => byId.get(id)?.nameRu)
      .filter((n): n is string => Boolean(n))
      .join(', ');
    return (
      <main className="shell">
        <div className="shapes" aria-hidden="true">▭ ◼ ▲ ● ◆ ✦</div>
        <h1>{selected.nameRu}</h1>
        <p className="sub">
          Страна выбрана на карте ({scope === 'europe' ? 'Европа' : 'Весь мир'}).
          Соседей: {selected.neighbors.length}{neighborNames ? ` — ${neighborNames}` : ''}.
        </p>
        <p className="chosen-next">Дальше по плану — этап 4: фронт, марши армий и бои.</p>
        <button type="button" className="btn-primary chosen-btn" onClick={(): void => setScreen('pick')}>
          🗺️ Выбрать другую страну
        </button>
        <section className="card">
          <h2>План разработки</h2>
          <ul className="stages">
            {STAGES.map((s) => (
              <li key={s.title}>
                <span>{s.title}</span>
                <b>{s.status}</b>
              </li>
            ))}
          </ul>
          <p className="note">Подробности: docs/planning/ROADMAP.md</p>
        </section>
      </main>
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
            <button type="button" className="btn-primary" onClick={(): void => setScreen('chosen')}>
              ▶ Играть за {selected.nameRu}
            </button>
          </>
        ) : (
          <div className="picker-hint">
            👆 Нажмите страну на карте, чтобы выбрать её. Карта тянется пальцем, зум — пинч или кнопки +/−.
            Заштрихованные страны — без соседей, за них играть нельзя.
          </div>
        )}
      </div>
    </main>
  );
}
