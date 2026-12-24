import { describe, expect, it } from 'vitest';
import {
  applyAction, createGame, emptyArmy, getPlayer, incomeOf,
  relationOf, tick,
} from './engine';
import type { CountryData, GameEvent, GameState } from './types';

// Линия a-b-c-d-e-f по суше; g — морской сосед a
const FIXTURE: CountryData[] = [
  { id: 'a', name: 'Aland', nameRu: 'Аландия', path: '', capital: { x: 0, y: 0 }, neighbors: ['b'], seaNeighbors: ['g'] },
  { id: 'b', name: 'Bland', nameRu: 'Бландия', path: '', capital: { x: 5, y: 0 }, neighbors: ['a', 'c'], seaNeighbors: [] },
  { id: 'c', name: 'Cland', nameRu: 'Клания', path: '', capital: { x: 10, y: 0 }, neighbors: ['b', 'd'], seaNeighbors: [] },
  { id: 'd', name: 'Dland', nameRu: 'Дландия', path: '', capital: { x: 15, y: 0 }, neighbors: ['c', 'e'], seaNeighbors: [] },
  { id: 'e', name: 'Eland', nameRu: 'Еландия', path: '', capital: { x: 20, y: 0 }, neighbors: ['d', 'f'], seaNeighbors: [] },
  { id: 'f', name: 'Fland', nameRu: 'Фландия', path: '', capital: { x: 25, y: 0 }, neighbors: ['e'], seaNeighbors: [] },
  { id: 'g', name: 'Gland', nameRu: 'Гландия', path: '', capital: { x: 0, y: 5 }, neighbors: [], seaNeighbors: ['a'] },
];

function newGame(seed = 7): GameState {
  return createGame({
    countries: FIXTURE,
    humans: [{ id: 'human-1', name: 'Вы', countryId: 'a' }],
    seed,
  });
}

function tweak(s: GameState, fn: (st: GameState) => void): GameState {
  const c = structuredClone(s);
  fn(c);
  return c;
}

function botsPoor(s: GameState): void {
  for (const p of s.players) {
    if (p.isBot) {
      p.gold = 0;
      p.manpower = 0;
    }
  }
}

function runSeconds(s: GameState, seconds: number, onTick?: (st: GameState) => void): { state: GameState; events: GameEvent[] } {
  let state = s;
  const events: GameEvent[] = [];
  const steps = Math.round(seconds / 0.25);
  for (let i = 0; i < steps; i++) {
    const out = tick(state, 0.25);
    state = out.state;
    events.push(...out.events);
    onTick?.(state);
  }
  return { state, events };
}

function avgBotBuildingsDone(s: GameState): number {
  const bots = s.players.filter((p) => p.isBot && p.alive);
  if (bots.length === 0) return 0;
  let total = 0;
  let regions = 0;
  for (const b of bots) {
    for (const r of Object.values(s.regions)) {
      if (r.ownerId !== b.id) continue;
      regions += 1;
      total += r.buildings.filter((x) => x.done).length;
    }
  }
  return regions === 0 ? 0 : total / regions;
}

describe('stage 5: peaceful bots soak', () => {
  it('passive human survives 10 minutes; bots build infrastructure', () => {
    let state = newGame(11);
    let at300 = -1;
    const events: GameEvent[] = [];
    // 600 секунд шагами по 0.25 — как в критерии готовности BOTS.md
    for (let i = 0; i < 2400; i++) {
      const out = tick(state, 0.25);
      state = out.state;
      events.push(...out.events);
      if (state.time >= 300 && at300 < 0) at300 = avgBotBuildingsDone(state);
    }
    expect(state.regions['a']!.ownerId).toBe('human-1');
    expect(getPlayer(state, 'human-1')!.alive).toBe(true);
    expect(events.some((e) => e.kind === 'capture' && e.countryId === 'a')).toBe(false);
    expect(at300).toBeGreaterThanOrEqual(2); // ≥2 готовых здания на регион к 5-й минуте
  }, 30000);

  it('grace period: strong bot does not attack human before 90s, may after', () => {
    const base = tweak(newGame(3), (s) => {
      botsPoor(s);
      s.time = 85;
      s.lastBotThink = 84;
      s.regions['a']!.army = { ...emptyArmy(), infantry: 1 };
      s.regions['b']!.army = { ...emptyArmy(), infantry: 20 };
    });
    const early = runSeconds(base, 4); // до ~89 c
    expect(early.state.marches.some((m) => m.ownerId.startsWith('bot-'))).toBe(false);
    expect(early.state.regions['a']!.ownerId).toBe('human-1');
    const later = runSeconds(early.state, 90); // до ~179 c — экспансия при перевесе 15x неизбежна по сигну
    expect(later.state.marches.length + (later.state.regions['a']!.ownerId === 'bot-b' ? 1 : 0)).toBeGreaterThan(0);
  }, 30000);

  it('bot proposes alliance to neighboring peaceful human', () => {
    const { state } = runSeconds(newGame(5), 240);
    const offer = state.offers.find((o) => o.toId === 'human-1' && o.fromId.startsWith('bot-'));
    // предложение могли принять только мы (пассивно) — его либо нет (истекло/повторно), либо оно висит;
    // проверяем след: у какого-то соседа выставлен кулдаун предложений
    const neighbourOffered = state.players.some(
      (p) => p.isBot && p.nextBotOfferAt > 0,
    );
    expect(offer !== undefined || neighbourOffered).toBe(true);
  }, 30000);
});

describe('stage 5: trade and synergies', () => {
  it('peaceful neighbor port/city give trade income; war stops it', () => {
    const base = tweak(newGame(), (s) => {
      s.regions['g']!.buildings = []; // у острова g стартовый порт — убираем для чистого расчёта
      s.regions['b']!.buildings = [
        { id: 'p', kind: 'port', done: true, progress: 1 },
        { id: 'c', kind: 'city', done: true, progress: 1 },
      ];
    });
    // база 2 + порт 1 + город 0.5
    expect(incomeOf(base, 'human-1').gold).toBeCloseTo(3.5);
    const atWar = tweak(base, (s) => {
      s.warUntil['bot-b|human-1'] = 9999;
    });
    expect(relationOf(atWar, 'human-1', 'bot-b')).toBe('war');
    expect(incomeOf(atWar, 'human-1').gold).toBeCloseTo(2);
  });

  it('factory synergy with ready oil boosts gold income', () => {
    const base = tweak(newGame(), (s) => {
      s.regions['g']!.buildings = []; // см. выше: стартовый порт острова не должен давать торговлю
      s.regions['a']!.buildings = [
        { id: 'o', kind: 'oil', done: true, progress: 1 },
        { id: 'f', kind: 'factory', done: true, progress: 1 },
      ];
    });
    // 2 база + 7 нефть + 5*1.2 завод
    expect(incomeOf(base, 'human-1').gold).toBeCloseTo(15);
  });

  it('tanks cost +20% gold without a ready factory anywhere', () => {
    const mk = (withFactory: boolean) => tweak(newGame(), (s) => {
      const me = getPlayer(s, 'human-1')!;
      me.gold = 100000;
      me.manpower = 100000;
      s.regions['a']!.buildings = [{ id: 'w', kind: 'warIndustry', done: true, progress: 1 }];
      if (withFactory) s.regions['a']!.buildings.push({ id: 'f', kind: 'factory', done: true, progress: 1 });
    });
    const noFactory = mk(false);
    const r1 = applyAction(noFactory, { kind: 'hire', playerId: 'human-1', countryId: 'a', unit: 'tanks', count: 1 });
    expect(r1.error).toBeNull();
    expect(getPlayer(noFactory, 'human-1')!.gold - getPlayer(r1.state, 'human-1')!.gold).toBe(264);
    const withFactory = mk(true);
    const r2 = applyAction(withFactory, { kind: 'hire', playerId: 'human-1', countryId: 'a', unit: 'tanks', count: 1 });
    expect(r2.error).toBeNull();
    expect(getPlayer(withFactory, 'human-1')!.gold - getPlayer(r2.state, 'human-1')!.gold).toBe(220);
  });
});

describe('stage 5: diplomacy', () => {
  it('proposeAlliance: accept and reject both happen across seeds, 250g paid', () => {
    let sawAccept = false;
    let sawReject = false;
    for (let seed = 1; seed <= 300 && !(sawAccept && sawReject); seed++) {
      const base = tweak(newGame(seed), (s) => {
        getPlayer(s, 'human-1')!.gold = 10000;
      });
      const r = applyAction(base, { kind: 'proposeAlliance', playerId: 'human-1', targetId: 'bot-b' });
      expect(r.error).toBeNull();
      expect(getPlayer(r.state, 'human-1')!.gold).toBe(9750);
      if (relationOf(r.state, 'human-1', 'bot-b') === 'ally') sawAccept = true;
      else sawReject = true;
    }
    expect(sawAccept).toBe(true);
    expect(sawReject).toBe(true);
  });

  it('attack creates war and a pointwise grudge only against the victim', () => {
    const base = tweak(newGame(9), (s) => {
      botsPoor(s);
      s.regions['a']!.army.infantry = 12;
      s.regions['b']!.army = { ...emptyArmy(), infantry: 1 };
    });
    const sent = applyAction(base, { kind: 'move', playerId: 'human-1', fromId: 'a', toId: 'b', unit: 'infantry', count: 10 });
    expect(sent.error).toBeNull();
    const { state } = runSeconds(sent.state, 8);
    expect(state.regions['b']!.ownerId).toBe('human-1');
    expect(relationOf(state, 'human-1', 'bot-b')).toBe('war');
    expect(state.grudges['bot-b|human-1']).toBeGreaterThan(state.time);
    expect(state.grudges['bot-c|human-1']).toBeUndefined(); // мировая война не начинается
  });

  it('grudged bot punishes the offender when strong enough (after grace)', () => {
    const base = tweak(newGame(4), (s) => {
      botsPoor(s);
      s.time = 120;
      s.lastBotThink = 119;
      s.regions['a']!.army = { ...emptyArmy(), infantry: 1 };
      s.regions['b']!.army = { ...emptyArmy(), infantry: 25 };
      s.grudges['bot-b|human-1'] = 400;
      s.warUntil['bot-b|human-1'] = 400;
    });
    const { state } = runSeconds(base, 6);
    // марш мог уже дойти и захватить столицу за 4 секунды перехода — засчитываем любой исход наказания
    expect(state.marches.some((m) => m.ownerId === 'bot-b') || state.regions['a']!.ownerId === 'bot-b').toBe(true);
  });

  it('allies: march passes through ally region without battle', () => {
    const base = tweak(newGame(6), (s) => {
      botsPoor(s);
      s.relations['bot-b|human-1'] = 'ally';
      s.regions['a']!.army.infantry = 6;
      s.regions['b']!.army = { ...emptyArmy(), infantry: 3 };
      s.regions['c']!.army = emptyArmy();
    });
    const sent = applyAction(base, { kind: 'move', playerId: 'human-1', fromId: 'a', toId: 'c', unit: 'infantry', count: 3 });
    expect(sent.error).toBeNull();
    const { state, events } = runSeconds(sent.state, 12);
    expect(state.regions['c']!.ownerId).toBe('human-1');
    expect(state.regions['b']!.ownerId).toBe('bot-b');
    expect(state.regions['b']!.army.infantry).toBe(3);
    expect(events.some((e) => e.kind === 'battle' && e.countryId === 'b')).toBe(false);
  });

  it('breaking an alliance is remembered as a grudge', () => {
    const base = tweak(newGame(8), (s) => {
      s.relations['bot-b|human-1'] = 'ally';
    });
    const r = applyAction(base, { kind: 'breakAlliance', playerId: 'human-1', targetId: 'bot-b' });
    expect(r.error).toBeNull();
    expect(relationOf(r.state, 'human-1', 'bot-b')).toBe('neutral');
    expect(r.state.grudges['bot-b|human-1']).toBeGreaterThan(r.state.time);
  });
});

describe('stage 5: campaign missions', () => {
  it('missions advance in order and finish the campaign', () => {
    const base = tweak(newGame(2), (s) => {
      const me = getPlayer(s, 'human-1')!;
      me.stats.buildingsBuilt = 5;
      me.stats.battlesWon = 1;
      botsPoor(s);
      s.lastBotThink = 1e9;
      for (const id of ['b', 'c', 'd', 'e', 'f']) s.regions[id]!.ownerId = 'human-1';
      s.regions['a']!.buildings = [
        { id: 'p', kind: 'port', done: true, progress: 1 },
        { id: 'ab', kind: 'airbase', done: true, progress: 1 },
        { id: 'ct', kind: 'city', done: true, progress: 1 },
      ];
      s.regions['a']!.army.infantry = 25;
    });
    const { state, events } = runSeconds(base, 1);
    const me = getPlayer(state, 'human-1')!;
    expect(me.missionIndex).toBe(7);
    expect(events.some((e) => e.kind === 'mission' && e.playerId === 'human-1')).toBe(true);
  });

  it('first mission completes when the first building is ready', () => {
    const base = tweak(newGame(12), (s) => {
      s.lastBotThink = 1e9;
      getPlayer(s, 'human-1')!.stats.buildingsBuilt = 1;
    });
    const { state } = runSeconds(base, 0.5);
    expect(getPlayer(state, 'human-1')!.missionIndex).toBeGreaterThanOrEqual(1);
  });
});
