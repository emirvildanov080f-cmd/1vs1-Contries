import { useCallback, useMemo, useRef, useState } from 'react';
import MapBoard from './components/MapBoard';
import GameScreen from './components/GameScreen';
import OnlineScreen from './components/OnlineScreen';
import SettingsModal from './components/SettingsModal';
import { byIdForScope, countriesForScope, isPlayableCountry, type MapScope } from './data/datasets';
import {
  countryDisplayName, loadLang, makeT, saveLang, type Lang,
} from './i18n';
import type { CountryData } from './engine/types';

type Screen = 'pick' | 'game' | 'online';

export default function App() {
  const [scope, setScope] = useState<MapScope>('europe');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [screen, setScreen] = useState<Screen>('pick');
  const [session, setSession] = useState(0);
  const [lang, setLang] = useState<Lang>(() => loadLang());
  const [settingsOpen, setSettingsOpen] = useState(false);
  const noticeTimer = useRef<number | undefined>(undefined);

  const t = useMemo(() => makeT(lang), [lang]);
  const changeLang = useCallback((next: Lang): void => {
    setLang(next);
    saveLang(next);
  }, []);
  const nameOf = useCallback((c: CountryData): string => countryDisplayName(c, lang), [lang]);

  const countries = countriesForScope(scope);
  const byId = byIdForScope(scope);
  const unavailableIds = useMemo(
    () => new Set(countries.filter((c) => !isPlayableCountry(c)).map((c) => c.id)),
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
    if (!isPlayableCountry(c)) {
      showNotice(t('picker.islandToast', { name: nameOf(c) }));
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

  const namesOf = (ids: string[]): string =>
    ids.map((id) => byId.get(id)).filter((c): c is CountryData => Boolean(c)).map(nameOf).join(', ');

  if (screen === 'online') {
    return <OnlineScreen lang={lang} onLangChange={changeLang} onExit={(): void => setScreen('pick')} />;
  }

  if (screen === 'game' && selected) {
    return (
      <GameScreen
        key={`${scope}-${selected.id}-${session}`}
        countries={countries}
        scope={scope}
        countryId={selected.id}
        lang={lang}
        onLangChange={changeLang}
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
          t={t}
          countryName={nameOf}
        />
      </div>

      <header className="picker-head">
        <div className="picker-title">
          <span className="picker-shapes" aria-hidden="true">▭◼▲●◆✦</span>
          <b>{t('app.title')}</b>
          <span className="version-chip">v1.0.0</span>
        </div>
        <div className="picker-right">
          <div className="scope-switch" role="group" aria-label={t('online.scopeAria')}>
            <button
              type="button"
              className={scope === 'europe' ? 'active' : ''}
              aria-pressed={scope === 'europe'}
              onClick={(): void => changeScope('europe')}
            >
              {t('scope.europe')}
            </button>
            <button
              type="button"
              className={scope === 'world' ? 'active' : ''}
              aria-pressed={scope === 'world'}
              onClick={(): void => changeScope('world')}
            >
              {t('scope.world')}
            </button>
          </div>
          <button
            type="button"
            className="settings-gear"
            aria-label={t('settings.title')}
            onClick={(): void => setSettingsOpen(true)}
          >
            ⚙️
          </button>
        </div>
      </header>

      {notice && <div className="picker-notice" role="alert">{notice}</div>}

      <div className="picker-card">
        {selected ? (
          <>
            <div className="picker-card-text">
              <div className="picker-country">{nameOf(selected)}</div>
              <div className="picker-sub">
                {selected.name} · {t('picker.neighbors')}: {selected.neighbors.length}
                {selected.seaNeighbors.length > 0 ? ` ⛵ ${selected.seaNeighbors.length}` : ''}
                {selected.neighbors.length > 0
                  ? ` — ${namesOf(selected.neighbors)}`
                  : selected.seaNeighbors.length > 0
                    ? ` — ${namesOf(selected.seaNeighbors)}`
                    : ''}
              </div>
            </div>
            <button type="button" className="btn-primary" onClick={(): void => { setSession((n) => n + 1); setScreen('game'); }}>
              {t('picker.playFor', { name: nameOf(selected) })}
            </button>
          </>
        ) : (
          <div className="picker-hint">{t('picker.hint')}</div>
        )}
        <button
          type="button"
          className="btn-ghost online-btn"
          onClick={(): void => setScreen('online')}
        >
          {t('picker.online')}
        </button>
      </div>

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
