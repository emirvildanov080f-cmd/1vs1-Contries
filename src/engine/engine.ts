import {
  BASE_GOLD_PER_REGION, BASE_POP_PER_REGION, BUILDINGS, MANPOWER_PER_REGION,
  MAX_BUILDINGS_PER_REGION, START_GOLD, START_MANPOWER, UNITS,
} from './content';
import type {
  ActionResult, Army, BuildingKind, CountryData, GameEvent, GameState,
  PlayerAction, PlayerState, RegionState, TickResult, UnitKind,
} from './types';

export const emptyArmy = (): Army => ({ infantry: 0, tanks: 0, artillery: 0, aviation: 0 });
export const armyTotal = (a: Army): number => a.infantry + a.tanks + a.artillery + a.aviation;
export const armyPower = (a: Army, mode: 'attack' | 'defense'): number =>
  (Object.keys(UNITS) as UnitKind[]).reduce((s, k) => s + a[k] * UNITS[k][mode], 0);

function rand(state: GameState): number {
  // mulberry32: состояние RNG в GameState, движок детерминирован от сида
  state.rngState = (state.rngState + 0x6d2b79f5) >>> 0;
  let t = state.rngState;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

function nextId(state: GameState): number {
  state.nextId += 1;
  return state.nextId;
}

function pushEvent(
  events: GameEvent[], state: GameState, kind: GameEvent['kind'], text: string,
  countryId: string | null = null, playerId: string | null = null,
): void {
  events.push({ id: nextId(state), kind, text, countryId, playerId });
}

export const getPlayer = (state: GameState, id: string): PlayerState | undefined =>
  state.players.find((p) => p.id === id);

export const playerRegions = (state: GameState, playerId: string): RegionState[] =>
  Object.values(state.regions).filter((r) => r.ownerId === playerId);

export function hasBuildingDone(state: GameState, playerId: string, kind: BuildingKind): boolean {
  return playerRegions(state, playerId).some((r) =>
    r.buildings.some((b) => b.kind === kind && b.done));
}

export function manpowerCap(state: GameState, playerId: string): number {
  return 500 + playerRegions(state, playerId).length * MANPOWER_PER_REGION;
}

export function incomeOf(state: GameState, playerId: string): { gold: number; pop: number } {
  let gold = 0, pop = 0;
  for (const r of playerRegions(state, playerId)) {
    gold += BASE_GOLD_PER_REGION;
    pop += BASE_POP_PER_REGION;
    for (const b of r.buildings) {
      if (!b.done) continue;
      gold += BUILDINGS[b.kind].goldPerSec;
      pop += BUILDINGS[b.kind].popPerSec;
    }
  }
  return { gold, pop };
}

export interface CreateGameOptions {
  countries: CountryData[];
  humans: { id: string; name: string; countryId: string }[];
  seed?: number;
}

export function createGame(opts: CreateGameOptions): GameState {
  const seed = opts.seed ?? Math.floor(Math.random() * 0xffffffff);
  const players: PlayerState[] = [];
  const regions: Record<string, RegionState> = {};
  const humanByCountry = new Map(opts.humans.map((h) => [h.countryId, h]));
  // Временный носитель RNG для стартовых армий ботов
  const rngHolder: GameState = {
    time: 0, tickCount: 0, speed: 1, seed, rngState: seed >>> 0 || 1, nextId: 0,
    players: [], regions: {}, countryNames: {},
  };
  for (const c of opts.countries) {
    const human = humanByCountry.get(c.id);
    const army = emptyArmy();
    let ownerId: string;
    if (human) {
      ownerId = human.id;
      army.infantry = 4;
      players.push({
        id: human.id, name: human.name, countryId: c.id,
        gold: START_GOLD, manpower: START_MANPOWER, isBot: false, alive: true,
        stats: { buildingsBuilt: 0, recruited: emptyArmy() },
      });
    } else {
      ownerId = `bot-${c.id}`;
      army.infantry = 2 + Math.floor(rand(rngHolder) * 3);
      if (rand(rngHolder) < 0.18) army.artillery = 1;
      players.push({
        id: ownerId, name: c.nameRu, countryId: c.id,
        gold: 600 + Math.floor(rand(rngHolder) * 500), manpower: 600, isBot: true, alive: true,
        stats: { buildingsBuilt: 0, recruited: emptyArmy() },
      });
    }
    regions[c.id] = { countryId: c.id, ownerId, buildings: [], army };
  }
  const countryNames: Record<string, string> = {};
  for (const c of opts.countries) countryNames[c.id] = c.nameRu;
  return { ...rngHolder, players, regions, countryNames, rngState: rngHolder.rngState };
}

/** Мутирующий помощник: работает с клоном состояния внутри tick/applyAction. */
function doBuild(state: GameState, playerId: string, countryId: string, kind: BuildingKind): string | null {
  const player = getPlayer(state, playerId);
  const region = state.regions[countryId];
  if (!player || !region) return 'Игрок или регион не найден';
  if (!player.alive) return 'Игрок выбыл';
  if (region.ownerId !== playerId) return 'Строить можно только в своём регионе';
  if (region.buildings.length >= MAX_BUILDINGS_PER_REGION) return 'В регионе уже 6 объектов';
  const def = BUILDINGS[kind];
  if (player.gold < def.cost) return `Не хватает золота: нужно ${def.cost}`;
  player.gold -= def.cost;
  region.buildings.push({ id: `b${nextId(state)}`, kind, done: false, progress: 0 });
  return null;
}

function unitRequirementMet(state: GameState, playerId: string, unit: UnitKind): boolean {
  const req = UNITS[unit].requiresBuilding;
  return req === null || hasBuildingDone(state, playerId, req);
}

function doHire(state: GameState, playerId: string, countryId: string, unit: UnitKind, count: number): string | null {
  const player = getPlayer(state, playerId);
  const region = state.regions[countryId];
  if (!player || !region) return 'Игрок или регион не найден';
  if (!player.alive) return 'Игрок выбыл';
  if (region.ownerId !== playerId) return 'Нанимать войска можно только у себя';
  if (count <= 0) return 'Количество должно быть больше нуля';
  if (!unitRequirementMet(state, playerId, unit)) {
    const req = UNITS[unit].requiresBuilding as BuildingKind;
    return `${UNITS[unit].name} требует готовое здание: ${BUILDINGS[req].name} ${BUILDINGS[req].shape}`;
  }
  const def = UNITS[unit];
  if (player.gold < def.costGold * count) return `Не хватает золота: нужно ${def.costGold * count}`;
  if (player.manpower < def.costPop * count) return `Не хватает населения: нужно ${def.costPop * count}`;
  player.gold -= def.costGold * count;
  player.manpower -= def.costPop * count;
  region.army[unit] += count;
  player.stats.recruited[unit] += count;
  return null;
}

export function tick(prev: GameState, dt: number): TickResult {
  const state: GameState = structuredClone(prev);
  const events: GameEvent[] = [];
  if (state.speed === 0 || dt <= 0) return { state: prev, events };
  state.time += dt;
  state.tickCount += 1;

  // Экономика
  for (const p of state.players) {
    if (!p.alive) continue;
    const inc = incomeOf(state, p.id);
    p.gold += inc.gold * dt;
    p.manpower = Math.min(manpowerCap(state, p.id), p.manpower + inc.pop * dt);
  }

  // Строительство
  for (const region of Object.values(state.regions)) {
    for (const b of region.buildings) {
      if (b.done) continue;
      b.progress += dt / BUILDINGS[b.kind].buildTime;
      if (b.progress >= 1) {
        b.progress = 1;
        b.done = true;
        const owner = getPlayer(state, region.ownerId);
        if (owner) {
          owner.stats.buildingsBuilt += 1;
          const def = BUILDINGS[b.kind];
          pushEvent(events, state, 'buildingReady',
            `${def.shape} ${def.name} готов: ${state.countryNames[region.countryId] ?? region.countryId}`, region.countryId, region.ownerId);
        }
      }
    }
  }

  return { state, events };
}

export function applyAction(prev: GameState, action: PlayerAction): ActionResult {
  const state: GameState = structuredClone(prev);
  const events: GameEvent[] = [];
  let error: string | null = null;

  switch (action.kind) {
    case 'build':
      error = doBuild(state, action.playerId, action.countryId, action.building);
      break;
    case 'hire':
      error = doHire(state, action.playerId, action.countryId, action.unit, action.count);
      break;
    case 'setSpeed':
      state.speed = Math.max(0, Math.min(3, Math.round(action.speed)));
      break;
  }

  return { state: error ? prev : state, events: error ? [] : events, error };
}
