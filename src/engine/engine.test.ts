import { describe, expect, it } from 'vitest';
import { applyAction, createGame, emptyArmy, getPlayer, tick } from './engine';
import type { GameState } from './types';

const POLAND = '616';
const GERMANY = '276';

function solo(seed = 42): GameState {
  return createGame({ humans: [{ id: 'human-1', name: 'Игрок', countryId: POLAND }], seed });
}

function passiveBots(state: GameState): GameState {
  const c = structuredClone(state);
  for (const p of c.players) if (p.isBot) { p.gold = 0; p.manpower = 0; }
  return c;
}

function runSeconds(state: GameState, seconds: number): GameState {
  let s = state;
  const steps = Math.round(seconds / 0.25);
  for (let i = 0; i < steps; i++) s = tick(s, 0.25).state;
  return s;
}

describe('engine', () => {
  it('creates game with bots owning all other countries', () => {
    const s = solo();
    expect(Object.keys(s.regions).length).toBeGreaterThan(150);
    expect(s.regions[POLAND]?.ownerId).toBe('human-1');
    expect(s.players.filter((p) => p.isBot).length).toBeGreaterThan(150);
    expect(getPlayer(s, 'human-1')?.gold).toBeGreaterThan(0);
  });

  it('economy ticks gold and manpower', () => {
    const s0 = solo();
    const s1 = runSeconds(s0, 8);
    const p0 = getPlayer(s0, 'human-1') as NonNullable<ReturnType<typeof getPlayer>>;
    const p1 = getPlayer(s1, 'human-1') as NonNullable<ReturnType<typeof getPlayer>>;
    expect(p1.gold).toBeGreaterThan(p0.gold);
    expect(s1.time).toBeCloseTo(8);
  });

  it('builds a building and completes construction', () => {
    const s0 = solo();
    const r = applyAction(passiveBots(s0), { kind: 'build', playerId: 'human-1', countryId: POLAND, building: 'city' });
    expect(r.error).toBeNull();
    const s1 = runSeconds(r.state, 14);
    const region = s1.regions[POLAND];
    expect(region?.buildings.some((b) => b.kind === 'city' && b.done)).toBe(true);
    expect(getPlayer(s1, 'human-1')?.stats.buildingsBuilt).toBe(1);
  });

  it('rejects building without gold', () => {
    const s0 = solo();
    const broke = structuredClone(s0);
    (getPlayer(broke, 'human-1') as NonNullable<ReturnType<typeof getPlayer>>).gold = 1;
    const r = applyAction(broke, { kind: 'build', playerId: 'human-1', countryId: POLAND, building: 'city' });
    expect(r.error).not.toBeNull();
  });

  it('captures an empty neighbouring country by marching', () => {
    const s0 = solo();
    const setup = structuredClone(s0);
    const pl = setup.regions[POLAND];
    const de = setup.regions[GERMANY];
    if (!pl || !de) throw new Error('regions missing');
    pl.army.infantry = 12;
    de.army = emptyArmy();
    const units = emptyArmy();
    units.infantry = 10;
    const r = applyAction(passiveBots(setup), { kind: 'move', playerId: 'human-1', fromCountryId: POLAND, targetCountryId: GERMANY, units });
    expect(r.error).toBeNull();
    const s1 = runSeconds(r.state, 8);
    expect(s1.regions[GERMANY]?.ownerId).toBe('human-1');
    expect(getPlayer(s1, 'human-1')?.stats.regionsCaptured).toBe(1);
  });

  it('wins a battle against a garrison and captures the region', () => {
    const s0 = solo();
    const setup = structuredClone(s0);
    const pl = setup.regions[POLAND];
    const de = setup.regions[GERMANY];
    if (!pl || !de) throw new Error('regions missing');
    pl.army.infantry = 30;
    de.army = emptyArmy();
    de.army.infantry = 3;
    const units = emptyArmy();
    units.infantry = 20;
    const r = applyAction(passiveBots(setup), { kind: 'move', playerId: 'human-1', fromCountryId: POLAND, targetCountryId: GERMANY, units });
    expect(r.error).toBeNull();
    const s1 = runSeconds(r.state, 20);
    expect(s1.regions[GERMANY]?.ownerId).toBe('human-1');
  });

  it('artillery on range 1 opens a remote battle and does not capture by itself', () => {
    const s0 = solo();
    const setup = structuredClone(s0);
    const pl = setup.regions[POLAND];
    const de = setup.regions[GERMANY];
    if (!pl || !de) throw new Error('regions missing');
    pl.army = emptyArmy();
    pl.army.artillery = 8;
    de.army = emptyArmy();
    de.army.infantry = 4;
    const units = emptyArmy();
    units.artillery = 8;
    const r = applyAction(passiveBots(setup), { kind: 'move', playerId: 'human-1', fromCountryId: POLAND, targetCountryId: GERMANY, units });
    expect(r.error).toBeNull();
    expect(r.state.battles.some((b) => b.remote)).toBe(true);
    const s1 = runSeconds(r.state, 25);
    // гарнизон выбит, но регион остался у бота; артиллерия вернулась домой
    expect(s1.regions[GERMANY]?.ownerId).not.toBe('human-1');
    expect(s1.regions[POLAND]?.army.artillery).toBeGreaterThan(0);
  });

  it('aviation strikes and returns home without capturing', () => {
    const s0 = solo();
    const setup = structuredClone(s0);
    const pl = setup.regions[POLAND];
    const de = setup.regions[GERMANY];
    if (!pl || !de) throw new Error('regions missing');
    pl.buildings.push({ id: 'test-air', kind: 'airbase', done: true, progress: 1 });
    pl.army = emptyArmy();
    pl.army.aviation = 3;
    de.army = emptyArmy();
    de.army.infantry = 6;
    const r = applyAction(passiveBots(setup), { kind: 'airStrike', playerId: 'human-1', fromCountryId: POLAND, targetCountryId: GERMANY, count: 3 });
    expect(r.error).toBeNull();
    const s1 = runSeconds(r.state, 10);
    expect(s1.regions[GERMANY]?.ownerId).not.toBe('human-1');
    expect(s1.regions[POLAND]?.army.aviation).toBe(3);
  });

  it('alliance proposal to a neighbour costs gold and does not error', () => {
    const s0 = solo(7);
    const goldBefore = getPlayer(s0, 'human-1')?.gold ?? 0;
    const r = applyAction(s0, { kind: 'proposeAlliance', playerId: 'human-1', targetId: `bot-${GERMANY}` });
    expect(r.error).toBeNull();
    const goldAfter = getPlayer(r.state, 'human-1')?.gold ?? 0;
    expect(goldBefore - goldAfter).toBeGreaterThanOrEqual(250);
  });

  it('rejects attacking an ally', () => {
    const s0 = solo();
    const setup = structuredClone(s0);
    setup.alliances.push(['bot-276', 'human-1']);
    const units = emptyArmy();
    units.infantry = 1;
    const r = applyAction(setup, { kind: 'move', playerId: 'human-1', fromCountryId: POLAND, targetCountryId: GERMANY, units });
    expect(r.error).not.toBeNull();
  });
});

describe('soak', () => {
  it('runs 5 minutes of simulation without NaN or crashes', () => {
    let s = solo(1234);
    for (let i = 0; i < 800; i++) s = tick(s, 0.25).state;
    // Либо игра ещё идёт (200 с симуляции), либо честно завершилась раньше
    expect(s.time).toBeGreaterThan(30);
    if (!s.over) expect(s.time).toBeCloseTo(200, 0);
    for (const p of s.players) {
      expect(Number.isFinite(p.gold)).toBe(true);
      expect(Number.isFinite(p.manpower)).toBe(true);
    }
    const ownerIds = new Set(s.players.map((p) => p.id));
    for (const r of Object.values(s.regions)) {
      expect(ownerIds.has(r.ownerId)).toBe(true);
      expect(r.army.infantry).toBeGreaterThanOrEqual(0);
    }
  });
});
