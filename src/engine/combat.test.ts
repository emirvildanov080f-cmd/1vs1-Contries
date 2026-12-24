import { describe, expect, it } from 'vitest';
import {
  applyAction, createGame, emptyArmy, getPlayer, resolveBattle, tick,
} from './engine';
import type { CountryData, GameEvent, GameState } from './types';

// Линия a-b-c-d-e-f по суше; g — только морской сосед a
const FIXTURE: CountryData[] = [
  { id: 'a', name: 'Aland', nameRu: 'Аландия', path: '', capital: { x: 0, y: 0 }, neighbors: ['b'], seaNeighbors: ['g'] },
  { id: 'b', name: 'Bland', nameRu: 'Бландия', path: '', capital: { x: 5, y: 0 }, neighbors: ['a', 'c'], seaNeighbors: [] },
  { id: 'c', name: 'Cland', nameRu: 'Клания', path: '', capital: { x: 10, y: 0 }, neighbors: ['b', 'd'], seaNeighbors: [] },
  { id: 'd', name: 'Dland', nameRu: 'Дландия', path: '', capital: { x: 15, y: 0 }, neighbors: ['c', 'e'], seaNeighbors: [] },
  { id: 'e', name: 'Eland', nameRu: 'Еландия', path: '', capital: { x: 20, y: 0 }, neighbors: ['d', 'f'], seaNeighbors: [] },
  { id: 'f', name: 'Fland', nameRu: 'Фландия', path: '', capital: { x: 25, y: 0 }, neighbors: ['e'], seaNeighbors: [] },
  { id: 'g', name: 'Gland', nameRu: 'Гландия', path: '', capital: { x: 0, y: 5 }, neighbors: [], seaNeighbors: ['a'] },
];

function newGame(seed = 42): GameState {
  return createGame({
    countries: FIXTURE,
    humans: [{ id: 'human-1', name: 'Игрок', countryId: 'a' }],
    seed,
  });
}

function tweak(s: GameState, fn: (st: GameState) => void): GameState {
  const c = structuredClone(s);
  fn(c);
  // Заморозка ИИ ботов (этап 5): эти тесты проверяют чистую механику боя этапа 4
  c.lastBotThink = 1e9;
  return c;
}

function runUntil(
  s: GameState, pred: (st: GameState) => boolean, maxSec = 40,
): { state: GameState; events: GameEvent[] } {
  let state = s;
  const events: GameEvent[] = [];
  const steps = Math.ceil(maxSec / 0.25);
  for (let i = 0; i < steps; i++) {
    const out = tick(state, 0.25);
    state = out.state;
    events.push(...out.events);
    if (pred(state)) break;
  }
  return { state, events };
}

const move = (fromId: string, toId: string, unit: 'infantry' | 'tanks' | 'artillery' | 'aviation', count: number) =>
  ({ kind: 'move', playerId: 'human-1', fromId, toId, unit, count }) as const;

describe('resolveBattle', () => {
  it('weakest units die first', () => {
    const def = { ...emptyArmy(), artillery: 1, infantry: 5 };
    const out = resolveBattle('infantry', 3, def, 0);
    expect(out.attackerSurvivors).toBe(0);
    expect(out.defenderSurvivors.artillery).toBe(0);
    expect(out.defenderSurvivors.infantry).toBe(4);
  });

  it('defense bonus from buildings matters', () => {
    const def = { ...emptyArmy(), infantry: 2 };
    const plain = resolveBattle('infantry', 4, def, 0);
    expect(plain.defenderSurvivors.infantry).toBe(0);
    expect(plain.attackerSurvivors).toBe(2);
    const fortified = resolveBattle('infantry', 4, def, 1.0);
    expect(fortified.defenderSurvivors.infantry).toBe(0);
    expect(fortified.attackerSurvivors).toBe(0);
  });
});

describe('stage 4: marches, battles, capture', () => {
  it('ground march captures weak region, survivors garrison, victim dies', () => {
    const base = tweak(newGame(), (s) => {
      s.regions['a']!.army.infantry = 10;
      s.regions['b']!.army = { ...emptyArmy(), infantry: 1 };
      s.regions['b']!.buildings = [
        { id: 'x1', kind: 'city', done: true, progress: 1 },
        { id: 'x2', kind: 'factory', done: true, progress: 1 },
      ];
    });
    const sent = applyAction(base, move('a', 'b', 'infantry', 5));
    expect(sent.error).toBeNull();
    expect(sent.state.regions['a']!.army.infantry).toBe(5);
    const { state, events } = runUntil(sent.state, (s) => s.regions['b']!.ownerId === 'human-1', 10);
    expect(state.regions['b']!.ownerId).toBe('human-1');
    expect(state.regions['b']!.army.infantry).toBeGreaterThan(0); // выжившие остались гарнизоном
    expect(state.regions['b']!.buildings.length).toBeLessThanOrEqual(2); // часть зданий разрушена при захвате
    expect(getPlayer(state, 'bot-b')!.alive).toBe(false); // у бота b больше нет регионов
    expect(events.some((e) => e.kind === 'capture' && e.playerId === 'human-1')).toBe(true);
  });

  it('failed attack: attackers wiped, defender keeps region and survivors', () => {
    const base = tweak(newGame(), (s) => {
      s.regions['a']!.army.infantry = 10;
      s.regions['b']!.army = { ...emptyArmy(), infantry: 10 };
    });
    const sent = applyAction(base, move('a', 'b', 'infantry', 2));
    expect(sent.error).toBeNull();
    const { state, events } = runUntil(sent.state, (s) => s.marches.length === 0 && s.time > 5, 12);
    expect(state.regions['b']!.ownerId).toBe('bot-b');
    expect(state.regions['b']!.army.infantry).toBe(9);
    expect(state.regions['a']!.army.infantry).toBe(8); // отправленные не вернулись
    expect(events.some((e) => e.kind === 'battle' && e.playerId === 'human-1')).toBe(true);
  });

  it('multi-hop march passes through own region without merging, captures at the end', () => {
    const base = tweak(newGame(), (s) => {
      s.regions['a']!.army.infantry = 6;
      s.regions['b']!.ownerId = 'human-1';
      s.regions['b']!.army = { ...emptyArmy(), infantry: 1 };
      s.regions['c']!.army = emptyArmy();
    });
    const sent = applyAction(base, move('a', 'c', 'infantry', 3));
    expect(sent.error).toBeNull();
    const { state } = runUntil(sent.state, (s) => s.regions['c']!.ownerId === 'human-1', 14);
    expect(state.regions['c']!.ownerId).toBe('human-1');
    expect(state.regions['b']!.army.infantry).toBe(1); // прошли транзитом, не остались
    expect(state.regions['a']!.army.infantry).toBe(3);
  });

  it('maritime hop requires a done port in the departure region', () => {
    const base = tweak(newGame(), (s) => {
      s.regions['a']!.army.infantry = 5;
      s.regions['g']!.army = emptyArmy();
    });
    const noPort = applyAction(base, move('a', 'g', 'infantry', 1));
    expect(noPort.error).toMatch(/порт ◆/);

    const withPort = tweak(base, (s) => {
      s.regions['a']!.buildings.push({ id: 'p1', kind: 'port', done: true, progress: 1 });
    });
    const sent = applyAction(withPort, move('a', 'g', 'infantry', 2));
    expect(sent.error).toBeNull();
    const { state } = runUntil(sent.state, (s) => s.regions['g']!.ownerId === 'human-1', 10);
    expect(state.regions['g']!.ownerId).toBe('human-1');
  });
});

describe('stage 4: artillery shell and aviation strike', () => {
  it('shell (range 2) wipes garrison but does not capture and costs artillery', () => {
    const base = tweak(newGame(), (s) => {
      s.regions['a']!.army.artillery = 3;
      s.regions['c']!.army = { ...emptyArmy(), infantry: 2 };
    });
    const r = applyAction(base, { kind: 'shell', playerId: 'human-1', fromId: 'a', toId: 'c', count: 3 });
    expect(r.error).toBeNull();
    expect(r.state.regions['c']!.army.infantry).toBe(0);
    expect(r.state.regions['c']!.ownerId).toBe('bot-c'); // обстрел не захватывает
    expect(r.state.regions['a']!.army.artillery).toBe(0); // ответный огонь уничтожил расчёты
    expect(r.events.some((e) => e.kind === 'battle')).toBe(true);
  });

  it('shell rejects targets beyond 2 hops and own regions', () => {
    const base = tweak(newGame(), (s) => {
      s.regions['a']!.army.artillery = 2;
      s.regions['b']!.ownerId = 'human-1';
    });
    const far = applyAction(base, { kind: 'shell', playerId: 'human-1', fromId: 'a', toId: 'd', count: 1 });
    expect(far.error).toMatch(/2 перехода/);
    const own = applyAction(base, { kind: 'shell', playerId: 'human-1', fromId: 'a', toId: 'b', count: 1 });
    expect(own.error).toMatch(/свои/);
  });

  it('aviation strikes, does not capture, survivors fly home', () => {
    const base = tweak(newGame(), (s) => {
      s.regions['a']!.army.aviation = 4;
      s.regions['e']!.army = { ...emptyArmy(), infantry: 2 };
    });
    const sent = applyAction(base, move('a', 'e', 'aviation', 3));
    expect(sent.error).toBeNull();
    const { state } = runUntil(sent.state, (s) => s.marches.length === 0 && s.time > 7, 25);
    expect(state.regions['e']!.ownerId).toBe('bot-e'); // авиация землю не захватывает
    expect(state.regions['e']!.army.infantry).toBe(0);
    expect(state.regions['a']!.army.aviation).toBe(2); // 1 отправили из 4 осталось дома + 1 вернулся (4-3+1)
  });

  it('aviation rejects targets beyond 4 hops and own regions', () => {
    const base = tweak(newGame(), (s) => {
      s.regions['a']!.army.aviation = 2;
      s.regions['b']!.ownerId = 'human-1';
    });
    const far = applyAction(base, move('a', 'f', 'aviation', 1));
    expect(far.error).toMatch(/4 перехода/);
    const own = applyAction(base, move('a', 'b', 'aviation', 1));
    expect(own.error).toMatch(/своим/);
  });

  it('move validates ownership and available troops', () => {
    const base = newGame();
    const foreign = applyAction(base, move('b', 'a', 'infantry', 1));
    expect(foreign.error).not.toBeNull();
    const tooMany = applyAction(base, move('a', 'b', 'infantry', 999));
    expect(tooMany.error).not.toBeNull();
  });
});
