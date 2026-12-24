import { describe, expect, it } from 'vitest';
import { localizeEngineText, makeT } from './i18n';
import { isPlayableCountry } from './data/datasets';
import type { CountryData } from './engine/types';

const country = (partial: Partial<CountryData>): CountryData => ({
  id: 'x', name: 'X', nameRu: 'Х', path: '', capital: { x: 0, y: 0 },
  neighbors: [], seaNeighbors: [], ...partial,
});

describe('makeT', () => {
  it('substitutes params in RU and EN', () => {
    expect(makeT('ru')('hud.regions', { n: 3 })).toBe('3 рег.');
    expect(makeT('en')('hud.regions', { n: 3 })).toBe('3 reg.');
    expect(makeT('en')('picker.playFor', { name: 'France' })).toBe('▶ Play as France');
  });
});

describe('localizeEngineText', () => {
  const swap = new Map([['Франция', 'France']]);

  it('passes Russian through unchanged', () => {
    const s = '⚔️ Франция: гарнизон уничтожен';
    expect(localizeEngineText(s, 'ru', swap)).toBe(s);
  });

  it('translates exact engine errors', () => {
    expect(localizeEngineText('Игрок выбыл', 'en')).toBe('Player is eliminated');
    expect(localizeEngineText('Количество должно быть больше нуля', 'en')).toBe('Amount must be above zero');
  });

  it('translates numeric templates', () => {
    expect(localizeEngineText('Не хватает золота: нужно 220', 'en')).toBe('Not enough gold: need 220');
    expect(localizeEngineText('Авиация долетает только на 4 перехода (нужно 7)', 'en'))
      .toBe('Aviation only reaches 4 hops away (needs 7)');
  });

  it('translates battle events with country name swap', () => {
    expect(localizeEngineText('⚔️ Франция: гарнизон уничтожен', 'en', swap))
      .toBe('⚔️ France: garrison wiped');
    expect(localizeEngineText('⚠️ Франция: гарнизон уничтожен!', 'en', swap))
      .toBe('⚠️ France: garrison wiped!');
    expect(localizeEngineText('✈️ Авиаудар по Франция: авиаудар отбит', 'en', swap))
      .toBe('✈️ Air strike on France: air strike repelled');
  });

  it('translates building-ready and mission events', () => {
    expect(localizeEngineText('▭ Город готов: Франция', 'en', swap)).toBe('▭ City is ready: France');
    const mission = localizeEngineText(
      '✅ Миссия выполнена: Строительство. Следующая: Экономика — Доход золота не ниже 12/с', 'en',
    );
    expect(mission).toContain('✅ Mission complete: Construction. Next: Economy');
  });

  it('translates the online lobby adjacency error', () => {
    const names = new Map([['Куба', 'Cuba'], ['США', 'United States']]);
    const out = localizeEngineText(
      '«Куба» не соседствует с «США». Старт возможен только соседними странами — выберите другую.',
      'en', names,
    );
    expect(out).toBe('“Cuba” is not adjacent to “United States”. Matches can only start between neighbouring countries — pick another.');
  });

  it('translates hire requirement errors', () => {
    const out = localizeEngineText('Танки требует готовое здание: Военпром ▲', 'en');
    expect(out).toBe('Tanks requires a ready building: Military Industry ▲');
  });
});

describe('isPlayableCountry', () => {
  it('landlocked/land neighbours are playable', () => {
    expect(isPlayableCountry(country({ neighbors: ['y'] }))).toBe(true);
  });

  it('island nations with sea neighbours are playable (fleet start)', () => {
    expect(isPlayableCountry(country({ neighbors: [], seaNeighbors: ['y'] }))).toBe(true);
  });

  it('fully isolated countries are not playable', () => {
    expect(isPlayableCountry(country({ neighbors: [], seaNeighbors: [] }))).toBe(false);
  });
});
