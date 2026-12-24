import type { Lang, TFn } from '../i18n';

interface SettingsModalProps {
  t: TFn;
  lang: Lang;
  onLangChange(lang: Lang): void;
  onClose(): void;
}

/** Модальные настройки: выбор языка интерфейса (сохраняется в localStorage). */
export default function SettingsModal({ t, lang, onLangChange, onClose }: SettingsModalProps) {
  return (
    <div className="settings-backdrop" onClick={onClose}>
      <div
        className="settings-card"
        role="dialog"
        aria-modal="true"
        aria-label={t('settings.title')}
        onClick={(e): void => e.stopPropagation()}
      >
        <h2>{t('settings.title')}</h2>
        <p className="settings-label">{t('settings.language')}</p>
        <div className="lang-switch" role="group" aria-label={t('settings.language')}>
          <button
            type="button"
            className={lang === 'ru' ? 'active' : ''}
            aria-pressed={lang === 'ru'}
            onClick={(): void => onLangChange('ru')}
          >
            🇷🇺 Русский
          </button>
          <button
            type="button"
            className={lang === 'en' ? 'active' : ''}
            aria-pressed={lang === 'en'}
            onClick={(): void => onLangChange('en')}
          >
            🇬🇧 English
          </button>
        </div>
        <button type="button" className="btn-primary" onClick={onClose}>
          {t('settings.close')}
        </button>
      </div>
    </div>
  );
}
