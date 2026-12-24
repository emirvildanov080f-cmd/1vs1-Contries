import { describe, expect, it } from 'vitest';
import { applyAction, createGame, getPlayer, incomeOf, manpowerCap, tick } from './engine';
import type { CountryData, GameEvent, GameState } from './types';

const FIXTURE: CountryData[] = [
  { id: 'a', name: 'Aland', nameRu: 'Аландия', path: '', capital: { x: 0, y: 0 }, neighbors: ['b'], seaNeighbors: [] },
  { id: 'b', name: 'Bland', nameRu: 'Бландия', path: '', capital: { x: 5, y: 0 }, neighbors: ['a', 'c'], seaNeighbors: [] },
  { id: 'c', name: 'Cland', nameRu: 'Клания', path: '', capital: { x: 10, y: 0 }, neighbors: ['b'], seaNeighbors: [] },
];

function newGame(seed = 42): GameState {
  return createGame({
    countries: FIXTURE,
    humans: [{ id: 'human-1', name: 'Игрок', countryId: 'a' }],
    seed,
  });
}

function runSeconds(state: GameState, seconds: number): { state: GameState; events: GameEvent[] } {
  let s = state;
  const events: GameEvent[] = [];
  const steps = Math.round(seconds / 0.25);
  for (let i = 0; i < steps; i++) {
    const out = tick(s, 0.25);
    s = out.state;
    events.push(...out.events);
  }
  return { state: s, events };
}

describe('engine stage 2: economy, buildings, hiring', () => {
  it('creates game: human in chosen country, bots elsewhere', () => {
    const s = newGame();
    expect(s.regions['a']?.ownerId).toBe('human-1');
    expect(s.regions['b']?.ownerId).toBe('bot-b');
    expect(getPlayer(s, 'human-1')?.gold).toBeGreaterThan(0);
    expect(s.regions['a']?.army.infantry).toBe(4);
  });

  it('economy ticks gold and manpower, manpower respects cap', () => {
    const s0 = newGame();
    const { state: s1 } = runSeconds(s0, 8);
    const p0 = getPlayer(s0, 'human-1') as NonNullable<ReturnType<typeof getPlayer>>;
    const p1 = getPlayer(s1, 'human-1') as NonNullable<ReturnType<typeof getPlayer>>;
    expect(p1.gold).toBeGreaterThan(p0.gold);
    expect(p1.manpower).toBeLessThanOrEqual(manpowerCap(s1, 'human-1'));
    expect(s1.time).toBeCloseTo(8);
  });

  it('building completes, gives income and stats', () => {
    const s0 = newGame();
    const r = applyAction(s0, { kind: 'build', playerId: 'human-1', countryId: 'a', building: 'city' });
    expect(r.error).toBeNull();
    const before = incomeOf(r.state, 'human-1');
    const { state: s1, events } = runSeconds(r.state, 14);
    expect(s1.regions['a']?.buildings.some((b) => b.kind === 'city' && b.done)).toBe(true);
    expect(getPlayer(s1, 'human-1')?.stats.buildingsBuilt).toBe(1);
    expect(events.some((e) => e.kind === 'buildingReady')).toBe(true);
    const after = incomeOf(s1, 'human-1');
    expect(after.gold).toBeGreaterThan(before.gold);
    expect(after.pop).toBeGreaterThan(before.pop);
  });

  it('no income while under construction', () => {
    const s0 = newGame();
    const r = applyAction(s0, { kind: 'build', playerId: 'human-1', countryId: 'a', building: 'factory' });
    expect(r.error).toBeNull();
    const inc = incomeOf(r.state, 'human-1');
    expect(inc.gold).toBe(2); // только базовая доходность региона
  });

  it('hire infantry deducts gold/manpower and counts stats', () => {
    const s0 = newGame();
    const goldBefore = getPlayer(s0, 'human-1')?.gold ?? 0;
    const r = applyAction(s0, { kind: 'hire', playerId: 'human-1', countryId: 'a', unit: 'infantry', count: 2 });
    expect(r.error).toBeNull();
    expect((getPlayer(r.state, 'human-1')?.gold ?? 0)).toBe(goldBefore - 120);
    expect(r.state.regions['a']?.army.infantry).toBe(6);
    expect(getPlayer(r.state, 'human-1')?.stats.recruited.infantry).toBe(2);
  });

  it('hire tanks is locked until military industry is built', () => {
    const s0 = newGame();
    const r = applyAction(s0, { kind: 'hire', playerId: 'human-1', countryId: 'a', unit: 'tanks', count: 1 });
    expect(r.error).toMatch(/военпром|Военпром/i);
  });

  it('rejects build/hire in foreign region and without gold', () => {
    const s0 = newGame();
    const foreign = applyAction(s0, { kind: 'build', playerId: 'human-1', countryId: 'b', building: 'city' });
    expect(foreign.error).not.toBeNull();

    const broke = structuredClone(s0);
    (getPlayer(broke, 'human-1') as NonNullable<ReturnType<typeof getPlayer>>).gold = 1;
    const poor = applyAction(broke, { kind: 'build', playerId: 'human-1', countryId: 'a', building: 'city' });
    expect(poor.error).not.toBeNull();
  });

  it('enforces max 6 buildings per region', () => {
    const s0 = newGame();
    const rich = structuredClone(s0);
    (getPlayer(rich, 'human-1') as NonNullable<ReturnType<typeof getPlayer>>).gold = 100000;
    let s = rich;
    for (let i = 0; i < 6; i++) {
      const r = applyAction(s, { kind: 'build', playerId: 'human-1', countryId: 'a', building: 'city' });
      expect(r.error).toBeNull();
      s = r.state;
    }
    const seventh = applyAction(s, { kind: 'build', playerId: 'human-1', countryId: 'a', building: 'city' });
    expect(seventh.error).toMatch(/6 объектов/);
  });

  it('tick is immutable from the outside', () => {
    const s0 = newGame();
    const goldBefore = getPlayer(s0, 'human-1')?.gold;
    const { state: s1 } = runSeconds(s0, 4);
    expect(getPlayer(s0, 'human-1')?.gold).toBe(goldBefore);
    expect(s1).not.toBe(s0);
  });
});

describe('island nations start with a developed fleet', () => {
  const ISLANDS: CountryData[] = [
    { id: 'isl', name: 'Isle', nameRu: 'Остров', path: '', capital: { x: 0, y: 0 }, neighbors: [], seaNeighbors: ['main'] },
    { id: 'main', name: 'Mainland', nameRu: 'Материк', path: '', capital: { x: 5, y: 0 }, neighbors: [], seaNeighbors: ['isl'] },
    { id: 'land', name: 'Landia', nameRu: 'Земля', path: '', capital: { x: 9, y: 0 }, neighbors: ['main'], seaNeighbors: [] },
  ];

  it('sea-only countries get a ready port, +4 infantry and +400 gold', () => {
    const s = createGame({
      countries: ISLANDS,
      humans: [{ id: 'human-1', name: 'Игрок', countryId: 'isl' }],
      seed: 5,
    });
    expect(s.regions['isl']!.buildings.some((b) => b.kind === 'port' && b.done)).toBe(true);
    expect(s.regions['isl']!.army.infantry).toBe(8); // 4 стартовых + 4 флотских
    expect(getPlayer(s, 'human-1')!.gold).toBe(1300); // 900 + 400
    // бот-остров — тоже с портом и запасом
    expect(s.regions['main']!.buildings.some((b) => b.kind === 'port' && b.done)).toBe(true);
    expect((getPlayer(s, 'bot-main')!.gold ?? 0)).toBeGreaterThanOrEqual(1000);
    // сухопутная страна без моря флот не получает
    expect(s.regions['land']!.buildings).toHaveLength(0);
  });
});
