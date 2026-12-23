import { COUNTRIES, COUNTRY_BY_ID, countryName } from './data';
import {
  ALLIANCE_COST, BASE_GOLD_PER_REGION, BASE_POP_PER_REGION, BUILDINGS, MANPOWER_PER_REGION,
  MAX_BUILDINGS_PER_REGION, MISSIONS, START_GOLD, START_MANPOWER, UNITS,
} from './content';
import type {
  ActionResult, AllianceOffer, Army, Battle, BuildingKind, GameEvent, GameState,
  MovingArmy, PlayerAction, PlayerState, RegionState, TickResult, UnitKind,
} from './types';

export const emptyArmy = (): Army => ({ infantry: 0, tanks: 0, artillery: 0, aviation: 0 });
export const armyTotal = (a: Army): number => a.infantry + a.tanks + a.artillery + a.aviation;
export const armyPower = (a: Army, mode: 'attack' | 'defense'): number =>
  (Object.keys(UNITS) as UnitKind[]).reduce((s, k) => s + a[k] * UNITS[k][mode], 0);

const UNIT_KINDS: UnitKind[] = ['infantry', 'tanks', 'artillery', 'aviation'];
const WEAK_FIRST: UnitKind[] = [...UNIT_KINDS].sort(
  (x, y) => UNITS[x].attack + UNITS[x].defense - (UNITS[y].attack + UNITS[y].defense),
);

function rand(state: GameState): number {
  // mulberry32, состояние хранится в GameState — движок детерминирован извне сида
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

const pairKey = (a: string, b: string): [string, string] => (a < b ? [a, b] : [b, a]);

export function areAllied(state: GameState, a: string, b: string): boolean {
  if (a === b) return false;
  const [x, y] = pairKey(a, b);
  return state.alliances.some(([p, q]) => p === x && q === y);
}

export function areAtWar(state: GameState, a: string, b: string): boolean {
  if (a === b) return false;
  const [x, y] = pairKey(a, b);
  return state.wars.some(([p, q]) => p === x && q === y);
}

function addWar(state: GameState, a: string, b: string): void {
  if (a === b || areAtWar(state, a, b) || areAllied(state, a, b)) return;
  state.wars.push(pairKey(a, b));
}

function addAlliance(state: GameState, a: string, b: string): void {
  if (a === b || areAllied(state, a, b)) return;
  const [x, y] = pairKey(a, b);
  state.alliances.push([x, y]);
  state.wars = state.wars.filter(([p, q]) => !(p === x && q === y));
}

function removeAlliance(state: GameState, a: string, b: string): void {
  const [x, y] = pairKey(a, b);
  state.alliances = state.alliances.filter(([p, q]) => !(p === x && q === y));
}

export const getPlayer = (state: GameState, id: string): PlayerState | undefined =>
  state.players.find((p) => p.id === id);

export const playerRegions = (state: GameState, playerId: string): RegionState[] =>
  Object.values(state.regions).filter((r) => r.ownerId === playerId);

export function regionDefenseMultiplier(region: RegionState): number {
  let m = 1;
  for (const b of region.buildings) {
    if (b.done) m += BUILDINGS[b.kind].defenseBonus;
  }
  return m;
}

export function hasBuildingDone(state: GameState, playerId: string, kind: BuildingKind): boolean {
  return playerRegions(state, playerId).some((r) =>
    r.buildings.some((b) => b.kind === kind && b.done));
}

export function hasBuildingDoneInRegion(region: RegionState, kind: BuildingKind): boolean {
  return region.buildings.some((b) => b.kind === kind && b.done);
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

/** Суммарная «сила» игрока для дипломатии и ИИ. */
export function playerPower(state: GameState, playerId: string): number {
  let p = 0;
  for (const r of playerRegions(state, playerId)) p += armyPower(r.army, 'attack') + 2;
  for (const m of state.moving) if (m.ownerId === playerId) p += armyPower(m.units, 'attack');
  for (const b of state.battles) if (b.attackerId === playerId) p += armyPower(b.units, 'attack');
  const pl = getPlayer(state, playerId);
  if (pl) p += pl.gold / 20;
  return p;
}

export function countUnits(state: GameState, playerId: string): Army {
  const total = emptyArmy();
  const add = (a: Army): void => { for (const k of UNIT_KINDS) total[k] += a[k]; };
  for (const r of playerRegions(state, playerId)) add(r.army);
  for (const m of state.moving) if (m.ownerId === playerId) add(m.units);
  for (const b of state.battles) if (b.attackerId === playerId) add(b.units);
  return total;
}

/** Соседство поowned-регионам двух игроков (для дипломатии и ИИ). */
export function playersAdjacent(state: GameState, a: string, b: string): boolean {
  const bRegions = new Set(playerRegions(state, b).map((r) => r.countryId));
  for (const r of playerRegions(state, a)) {
    const c = COUNTRY_BY_ID.get(r.countryId);
    if (!c) continue;
    if (c.neighbors.some((n) => bRegions.has(n))) return true;
  }
  return false;
}

/**
 * Кратчайший путь (BFS) по графу смежности.
 * ground: промежуточные узлы — только свои/союзные; морской переход разрешён
 *         только первым шагом из региона с готовым портом.
 * air: игнорирует владельца, длина в переходах <= range.
 */
export function findPath(
  state: GameState, from: string, to: string, ownerId: string, mode: 'ground' | 'air',
): string[] | null {
  if (from === to) return [from];
  const visited = new Map<string, string | null>([[from, null]]);
  const queue: string[] = [from];
  const fromRegion = state.regions[from];
  const canSail = mode === 'ground' && !!fromRegion && hasBuildingDoneInRegion(fromRegion, 'port');
  while (queue.length) {
    const cur = queue.shift() as string;
    const c = COUNTRY_BY_ID.get(cur);
    if (!c) continue;
    const edges: string[] = [...c.neighbors];
    if (mode === 'air') edges.push(...c.seaNeighbors);
    if (mode === 'ground' && cur === from && canSail) edges.push(...c.seaNeighbors);
    for (const n of edges) {
      if (visited.has(n)) continue;
      const region = state.regions[n];
      if (!region) continue;
      const isTarget = n === to;
      if (mode === 'ground' && !isTarget) {
        if (region.ownerId !== ownerId && !areAllied(state, ownerId, region.ownerId)) continue;
      }
      visited.set(n, cur);
      if (isTarget) {
        const path: string[] = [];
        let node: string | null = to;
        while (node) { path.unshift(node); node = visited.get(node) ?? null; }
        return path;
      }
      queue.push(n);
    }
  }
  return null;
}

/** Расстояние в переходах (по суше, без учёта владельцев). */
export function graphDistance(from: string, to: string, extraSea = false): number {
  if (from === to) return 0;
  const dist = new Map<string, number>([[from, 0]]);
  const queue = [from];
  while (queue.length) {
    const cur = queue.shift() as string;
    const c = COUNTRY_BY_ID.get(cur);
    if (!c) continue;
    const edges = extraSea ? [...c.neighbors, ...c.seaNeighbors] : c.neighbors;
    for (const n of edges) {
      if (dist.has(n)) continue;
      const d = (dist.get(cur) as number) + 1;
      if (n === to) return d;
      dist.set(n, d);
      queue.push(n);
    }
  }
  return Number.POSITIVE_INFINITY;
}

/** Регионы, доступные как цель приказа из текущего выбора (для подсветки). */
export function reachableTargets(state: GameState, from: string, ownerId: string, units: Army): Set<string> {
  const out = new Set<string>();
  const pureAir = units.aviation > 0 && units.infantry + units.tanks + units.artillery === 0;
  const pureArty = units.artillery > 0 && units.infantry + units.tanks + units.aviation === 0;
  for (const c of COUNTRIES) {
    if (c.id === from) continue;
    const region = state.regions[c.id];
    if (!region) continue;
    // Союзные регионы не могут быть целью приказа
    if (areAllied(state, ownerId, region.ownerId)) continue;
    if (pureAir) {
      if (region.ownerId === ownerId) continue;
      if (graphDistance(from, c.id, true) <= UNITS.aviation.range) out.add(c.id);
    } else if (pureArty) {
      const d = graphDistance(from, c.id);
      if (d === 1 || d === 2) out.add(c.id);
    } else {
      if (findPath(state, from, c.id, ownerId, 'ground')) out.add(c.id);
    }
  }
  return out;
}

export type Relation = 'own' | 'ally' | 'enemy' | 'neutral';

export function relationOf(state: GameState, viewerId: string, countryId: string): Relation {
  const region = state.regions[countryId];
  if (!region) return 'neutral';
  if (region.ownerId === viewerId) return 'own';
  if (areAllied(state, viewerId, region.ownerId)) return 'ally';
  const battleHere = state.battles.some((b) => b.regionId === countryId);
  if (areAtWar(state, viewerId, region.ownerId) || battleHere) return 'enemy';
  // Соседи-бои: страны, граничащие с игроком и уже воевавшие с ним помечены выше;
  // остальные — нейтральные (серые), их можно захватывать.
  return 'neutral';
}

export interface CreateGameOptions {
  humans: { id: string; name: string; countryId: string }[];
  seed?: number;
}

export function createGame(opts: CreateGameOptions): GameState {
  const seed = opts.seed ?? Math.floor(Math.random() * 0xffffffff);
  const players: PlayerState[] = [];
  const regions: Record<string, RegionState> = {};
  const humanByCountry = new Map(opts.humans.map((h) => [h.countryId, h]));
  // Временный объект для rand(): считаем стартовые армии ботов честным RNG.
  const rngHolder: GameState = {
    time: 0, tickCount: 0, speed: 1, seed, rngState: seed >>> 0 || 1, nextId: 0,
    players: [], regions: {}, alliances: [], wars: [], offers: [], moving: [], battles: [],
    nextOfferAt: {}, aiTimer: 0, battleTimer: 0, winnerId: null, over: false,
  };
  for (const c of COUNTRIES) {
    const human = humanByCountry.get(c.id);
    let ownerId: string;
    let army = emptyArmy();
    if (human) {
      ownerId = human.id;
      army.infantry = 4;
      players.push({
        id: human.id, name: human.name, countryId: c.id,
        gold: START_GOLD, manpower: START_MANPOWER, isBot: false, alive: true,
        missionIndex: 0,
        stats: { buildingsBuilt: 0, recruited: emptyArmy(), regionsCaptured: 0 },
      });
    } else {
      ownerId = `bot-${c.id}`;
      army.infantry = 2 + Math.floor(rand(rngHolder) * 3);
      if (rand(rngHolder) < 0.18) army.artillery = 1;
      players.push({
        id: ownerId, name: c.nameRu, countryId: c.id,
        gold: 600 + Math.floor(rand(rngHolder) * 500), manpower: 600, isBot: true, alive: true,
        missionIndex: 0,
        stats: { buildingsBuilt: 0, recruited: emptyArmy(), regionsCaptured: 0 },
      });
    }
    regions[c.id] = { countryId: c.id, ownerId, buildings: [], army };
  }
  const nextOfferAt: Record<string, number> = {};
  for (const p of players) {
    if (p.isBot) nextOfferAt[p.id] = 25 + rand(rngHolder) * 30;
  }
  return { ...rngHolder, players, regions, rngState: rngHolder.rngState, nextOfferAt };
}

// ---------- Внутренние мутирующие помощники (работают с клоном состояния) ----------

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

function hopDuration(units: Army): number {
  let d = 0;
  for (const k of UNIT_KINDS) if (units[k] > 0) d = Math.max(d, UNITS[k].hopTime);
  return d || 1;
}

function makeMoving(
  state: GameState, ownerId: string, units: Army, path: string[],
  mode: MovingArmy['mode'], targetId: string, remoteTargetId: string | null,
): MovingArmy {
  return {
    id: `m${nextId(state)}`, ownerId, units, path, hopIndex: 0, hopT: 0,
    hopDur: hopDuration(units), mode, targetId, remoteTargetId,
  };
}

function captureRegion(
  state: GameState, events: GameEvent[], region: RegionState,
  attackerId: string, surviving: Army,
): void {
  const prevOwner = region.ownerId;
  region.ownerId = attackerId;
  // Часть зданий разрушается при захвате
  region.buildings = region.buildings.filter(() => rand(state) > 0.4);
  region.army = surviving;
  const attacker = getPlayer(state, attackerId);
  const defender = getPlayer(state, prevOwner);
  if (attacker && prevOwner !== attackerId) attacker.stats.regionsCaptured += 1;
  addWar(state, attackerId, prevOwner);
  const capName = countryName(region.countryId);
  if (attacker) {
    pushEvent(events, state, 'captured', `${attacker.name}: захвачена страна ${capName} 🚩`, region.countryId, attackerId);
  }
  if (defender) {
    pushEvent(events, state, 'lost', `${capName} потеряна! ⚠️`, region.countryId, prevOwner);
    if (playerRegions(state, prevOwner).length === 0) {
      defender.alive = false;
      pushEvent(events, state, 'eliminated', `${defender.name} выбыл из игры 💥`, region.countryId, null);
      if (!defender.isBot) {
        state.winnerId = attackerId;
        state.over = true;
        pushEvent(events, state, 'defeat', 'Все ваши регионы потеряны. Поражение.', null, prevOwner);
      }
    }
  }
}

function startBattle(
  state: GameState, events: GameEvent[], region: RegionState, attackerId: string,
  units: Army, fromRegionId: string, remote: boolean, continuation: string[],
): void {
  const existing = state.battles.find((b) => b.regionId === region.countryId);
  if (existing) {
    if (existing.attackerId === attackerId && !existing.remote) {
      for (const k of UNIT_KINDS) existing.units[k] += units[k];
    } else {
      const home = state.regions[fromRegionId];
      if (home && home.ownerId === attackerId) {
        for (const k of UNIT_KINDS) home.army[k] += units[k];
      }
      pushEvent(events, state, 'info', `⚔️ У ${countryName(region.countryId)} уже идёт бой — армия вернулась`, region.countryId, attackerId);
    }
    return;
  }
  addWar(state, attackerId, region.ownerId);
  state.battles.push({
    id: `bt${nextId(state)}`, regionId: region.countryId, attackerId,
    defenderId: region.ownerId, fromRegionId, units: { ...units },
    remote, continuation: [...continuation], dmgToDefender: 0, dmgToAttacker: 0,
  });
}

function arriveGroundHop(
  state: GameState, events: GameEvent[], army: MovingArmy,
): void {
  // hopIndex уже указывает на достигнутый узел (tick увеличил его перед вызовом)
  const fromId = (army.path[army.hopIndex - 1] ?? army.path[0]) as string;
  const toId = army.path[army.hopIndex] as string;
  const region = state.regions[toId];
  if (!region) return;
  const isLast = army.hopIndex >= army.path.length - 1;
  // Артиллерия достигла рубежа обстрела и цель — вражеский регион через один переход
  if (isLast && army.remoteTargetId) {
    const target = state.regions[army.remoteTargetId];
    if (target && target.ownerId !== army.ownerId && !areAllied(state, army.ownerId, target.ownerId)) {
      startBattle(state, events, target, army.ownerId, army.units, toId, true, []);
      return;
    }
    // Цель уже своя/союзная — высаживаемся обычным порядком ниже
  }
  if (region.ownerId === army.ownerId || areAllied(state, army.ownerId, region.ownerId)) {
    if (isLast) {
      if (region.ownerId === army.ownerId) {
        for (const k of UNIT_KINDS) region.army[k] += army.units[k];
      } else {
        const ally = getPlayer(state, region.ownerId);
        pushEvent(events, state, 'info', `Армия прибыла союзнику ${ally?.name ?? ''}`, toId, army.ownerId);
        for (const k of UNIT_KINDS) region.army[k] += army.units[k];
      }
    }
    return;
  }
  // Вражеский регион: пустой — захват, иначе бой
  if (armyTotal(region.army) === 0) {
    const rest = army.path.slice(army.hopIndex + 1);
    if (rest.length > 0) {
      captureRegion(state, events, region, army.ownerId, emptyArmy());
      const cont = makeMoving(state, army.ownerId, army.units, [toId, ...rest], 'ground', army.targetId, null);
      state.moving.push(cont);
    } else {
      captureRegion(state, events, region, army.ownerId, army.units);
    }
    return;
  }
  const continuation = army.path.slice(army.hopIndex + 1);
  startBattle(state, events, region, army.ownerId, army.units, fromId, false, continuation);
}

function arriveAir(
  state: GameState, events: GameEvent[], army: MovingArmy,
): void {
  const target = state.regions[army.targetId];
  if (target && target.ownerId !== army.ownerId && armyTotal(target.army) > 0) {
    // Удар: авиация наносит урон по защитникам и улетает (землю не захватывает)
    let dmg = army.units.aviation * 34;
    const defArmy = target.army;
    for (const k of WEAK_FIRST) {
      while (defArmy[k] > 0 && dmg >= UNITS[k].defense) {
        dmg -= UNITS[k].defense;
        defArmy[k] -= 1;
      }
    }
    // Потери от зенитной артиллерии защитника
    const art = defArmy.artillery;
    if (art > 0 && army.units.aviation > 0) {
      const losses = Math.min(
        army.units.aviation,
        Math.round((army.units.aviation * art) / (art * 2 + army.units.aviation)),
      );
      army.units.aviation -= losses;
    }
    const defName = countryName(target.countryId);
    pushEvent(events, state, 'info', `✈️ Авиаудар по ${defName} нанесён`, target.countryId, army.ownerId);
    if (armyTotal(target.army) === 0 && target.ownerId !== army.ownerId) {
      pushEvent(events, state, 'info', `Гарнизон ${defName} уничтожен с воздуха — регион пуст`, target.countryId, army.ownerId);
    }
  }
  const back = [...army.path].reverse();
  if (armyTotal(army.units) > 0 && back.length > 1) {
    const ret = makeMoving(state, army.ownerId, army.units, back, 'airBack', back[back.length - 1] as string, null);
    ret.hopDur = UNITS.aviation.hopTime;
    state.moving.push(ret);
  }
}

function killWeakest(compo: Army, dmgRef: { v: number }, stat: 'attack' | 'defense'): void {
  for (const k of WEAK_FIRST) {
    while (compo[k] > 0 && dmgRef.v >= UNITS[k][stat]) {
      dmgRef.v -= UNITS[k][stat];
      compo[k] -= 1;
    }
    if (dmgRef.v <= 0) break;
  }
}

function resolveBattles(state: GameState, events: GameEvent[]): void {
  const finished: Battle[] = [];
  for (const battle of state.battles) {
    const region = state.regions[battle.regionId];
    if (!region) { finished.push(battle); continue; }
    if (region.ownerId !== battle.defenderId) {
      // Регион успел сменить владельца другим путём — возвращаем армию домой
      const home = state.regions[battle.fromRegionId];
      if (home && home.ownerId === battle.attackerId) {
        for (const k of UNIT_KINDS) home.army[k] += battle.units[k];
      }
      finished.push(battle);
      continue;
    }
    const atkPower = armyPower(battle.units, 'attack');
    const defPower = armyPower(region.army, 'defense') * regionDefenseMultiplier(region);
    const dmgDef = { v: battle.dmgToDefender + atkPower * 0.22 };
    const dmgAtk = { v: battle.dmgToAttacker + defPower * 0.22 * (battle.remote ? 0.25 : 1) };
    killWeakest(region.army, dmgDef, 'defense');
    killWeakest(battle.units, dmgAtk, 'defense');
    battle.dmgToDefender = dmgDef.v;
    battle.dmgToAttacker = dmgAtk.v;

    if (armyTotal(region.army) === 0) {
      finished.push(battle);
      const atkName = getPlayer(state, battle.attackerId)?.name ?? battle.attackerId;
      if (battle.remote) {
        // Артиллерия выбила защитников, но регион не захватывает
        pushEvent(events, state, 'battleWon', `🎯 Артиллерия ${atkName} выбила гарнизон ${countryName(region.countryId)}`, region.countryId, battle.attackerId);
        const home = state.regions[battle.fromRegionId];
        if (home && home.ownerId === battle.attackerId) {
          for (const k of UNIT_KINDS) home.army[k] += battle.units[k];
        }
      } else {
        pushEvent(events, state, 'battleWon', `⚔️ Победа ${atkName} у ${countryName(region.countryId)}`, region.countryId, battle.attackerId);
        const cont = battle.continuation;
        const survivors = { ...battle.units };
        captureRegion(state, events, region, battle.attackerId, cont.length ? emptyArmy() : survivors);
        if (cont.length && armyTotal(survivors) > 0) {
          state.moving.push(makeMoving(state, battle.attackerId, survivors, [region.countryId, ...cont], 'ground', cont[cont.length - 1] as string, null));
        }
      }
    } else if (armyTotal(battle.units) === 0) {
      finished.push(battle);
      pushEvent(events, state, 'battleLost', `🛡️ Атака на ${countryName(region.countryId)} отражена`, region.countryId, battle.attackerId);
      pushEvent(events, state, 'battleWon', `🛡️ ${countryName(region.countryId)} удержан!`, region.countryId, battle.defenderId);
    }
  }
  if (finished.length) {
    const ids = new Set(finished.map((b) => b.id));
    state.battles = state.battles.filter((b) => !ids.has(b.id));
  }
}

// ---------- Миссии ----------

export interface MissionProgress {
  current: number;
  target: number;
}

export function missionProgress(state: GameState, playerId: string): MissionProgress {
  const p = getPlayer(state, playerId);
  if (!p) return { current: 0, target: 1 };
  switch (p.missionIndex) {
    case 0: return { current: Math.min(1, p.stats.buildingsBuilt), target: 1 };
    case 1: return { current: Math.min(3, p.stats.recruited.infantry), target: 3 };
    case 2: return { current: Math.min(1200, Math.floor(p.gold)), target: 1200 };
    case 3: return { current: Math.min(1, p.stats.regionsCaptured), target: 1 };
    case 4: {
      const tanks = Math.min(2, p.stats.recruited.tanks);
      const ind = hasBuildingDone(state, playerId, 'warIndustry') ? 1 : 0;
      return { current: ind === 1 && tanks >= 2 ? 2 : tanks, target: 2 };
    }
    case 5: return { current: Math.min(1, state.alliances.filter(([a, b]) => a === playerId || b === playerId).length), target: 1 };
    case 6: return { current: Math.min(5, playerRegions(state, playerId).length), target: 5 };
    default: return { current: 1, target: 1 };
  }
}

export function missionDone(state: GameState, playerId: string): boolean {
  const prog = missionProgress(state, playerId);
  const p = getPlayer(state, playerId);
  if (!p || p.missionIndex >= MISSIONS.length) return false;
  if (p.missionIndex === 4) {
    return hasBuildingDone(state, playerId, 'warIndustry') && p.stats.recruited.tanks >= 2;
  }
  return prog.current >= prog.target;
}

function checkMissions(state: GameState, events: GameEvent[]): void {
  for (const p of state.players) {
    if (p.isBot || !p.alive) continue;
    while (p.missionIndex < MISSIONS.length && missionDone(state, p.id)) {
      const def = MISSIONS[p.missionIndex] as (typeof MISSIONS)[number];
      p.gold += def.reward;
      p.missionIndex += 1;
      pushEvent(events, state, 'mission', `✅ Миссия «${def.title}» выполнена! +${def.reward} золота`, null, p.id);
      if (p.missionIndex >= MISSIONS.length && !state.over) {
        state.winnerId = p.id;
        state.over = true;
        pushEvent(events, state, 'victory', '🏆 Все миссии кампании выполнены — победа!', null, p.id);
      }
    }
  }
}

// ---------- ИИ ботов ----------

function botBorderRegions(state: GameState, botId: string): RegionState[] {
  return playerRegions(state, botId).filter((r) => {
    const c = COUNTRY_BY_ID.get(r.countryId);
    return c?.neighbors.some((n) => {
      const nr = state.regions[n];
      return nr && nr.ownerId !== botId && !areAllied(state, botId, nr.ownerId);
    });
  });
}

function tryBotMove(
  state: GameState, events: GameEvent[], botId: string,
  from: RegionState, targetId: string, fraction: number,
): boolean {
  const total = armyTotal(from.army);
  if (total < 3) return false;
  const units = emptyArmy();
  for (const k of UNIT_KINDS) units[k] = Math.floor(from.army[k] * fraction);
  // Авиацию боты наземно не гоняют
  units.aviation = 0;
  if (armyTotal(units) < 2) return false;
  const target = state.regions[targetId];
  if (!target || target.ownerId === botId || areAllied(state, botId, target.ownerId)) return false;
  const path = findPath(state, from.countryId, targetId, botId, 'ground');
  if (!path || path.length < 2) return false;
  for (const k of UNIT_KINDS) from.army[k] -= units[k];
  state.moving.push(makeMoving(state, botId, units, path, 'ground', targetId, null));
  addWar(state, botId, target.ownerId);
  void events;
  return true;
}

function runBotAI(state: GameState, events: GameEvent[]): void {
  for (const bot of state.players) {
    if (!bot.isBot || !bot.alive) continue;
    const regions = playerRegions(state, bot.id);
    if (!regions.length) continue;

    // Строительство: иногда возводит фигуры (предпочитает граничные регионы и столицу-свой регион)
    if (rand(state) < 0.16 && bot.gold > 450) {
      const hasWar = hasBuildingDone(state, bot.id, 'warIndustry');
      const kinds: BuildingKind[] = hasWar
        ? (rand(state) < 0.5 ? ['city', 'factory'] : ['oil', 'city'])
        : ['warIndustry', 'city'];
      const kind = kinds[Math.floor(rand(state) * kinds.length)] as BuildingKind;
      const shuffled = [...regions].sort(() => rand(state) - 0.5);
      for (const r of shuffled) {
        if (r.buildings.length < MAX_BUILDINGS_PER_REGION) { doBuild(state, bot.id, r.countryId, kind); break; }
      }
    }

    // Найм войск
    if (bot.gold > 520 && rand(state) < 0.5) {
      const border = botBorderRegions(state, bot.id);
      const pool = border.length ? border : regions;
      const region = pool[Math.floor(rand(state) * pool.length)] as RegionState;
      const roll = rand(state);
      let unit: UnitKind = 'infantry';
      if (roll > 0.82 && unitRequirementMet(state, bot.id, 'tanks')) unit = 'tanks';
      else if (roll > 0.62) unit = 'artillery';
      const count = unit === 'infantry' ? 1 + Math.floor(rand(state) * 2) : 1;
      doHire(state, bot.id, region.countryId, unit, count);
    }

    // Атака
    if (rand(state) < 0.4) {
      const border = botBorderRegions(state, bot.id);
      // Сначала — фронтовые регионы людей (ТЗ), иначе соседи-боты
      const humans = state.players.filter((p) => !p.isBot && p.alive);
      let acted = false;
      for (const human of humans) {
        // Первые 45 секунд — льготный период: боты не нападают на людей
      if (acted || state.time < 45 || areAllied(state, bot.id, human.id)) continue;
        const humanRegions = new Set(playerRegions(state, human.id).map((r) => r.countryId));
        for (const r of border) {
          if (armyTotal(r.army) < 4) continue;
          const c = COUNTRY_BY_ID.get(r.countryId);
          const targets = (c?.neighbors ?? []).filter((n) => humanRegions.has(n));
          if (!targets.length) continue;
          const targetId = targets[Math.floor(rand(state) * targets.length)] as string;
          const target = state.regions[targetId] as RegionState;
          const atk = armyPower(r.army, 'attack');
          const def = armyPower(target.army, 'defense') * regionDefenseMultiplier(target);
          if (atk > def * 1.4 + 8) {
            acted = tryBotMove(state, events, bot.id, r, targetId, 0.75);
            if (acted) break;
          }
        }
      }
      if (!acted) {
        // Время от времени воюют с соседними ботами
        for (const r of border) {
          if (armyTotal(r.army) < 6) continue;
          const c = COUNTRY_BY_ID.get(r.countryId);
          const targets = (c?.neighbors ?? []).filter((n) => {
            const nr = state.regions[n];
            return nr && nr.ownerId !== bot.id && getPlayer(state, nr.ownerId)?.isBot === true;
          });
          if (!targets.length || rand(state) > 0.35) continue;
          const targetId = targets[Math.floor(rand(state) * targets.length)] as string;
          const target = state.regions[targetId] as RegionState;
          const atk = armyPower(r.army, 'attack');
          const def = armyPower(target.army, 'defense') * regionDefenseMultiplier(target);
          if (atk > def * 1.5 + 6) { tryBotMove(state, events, bot.id, r, targetId, 0.7); break; }
        }
      }
    }

    // Предложение союза человеку раз в 25–55 секунд
    const nextOffer = state.nextOfferAt[bot.id] ?? Number.POSITIVE_INFINITY;
    if (state.time >= nextOffer) {
      state.nextOfferAt[bot.id] = state.time + 25 + rand(state) * 30;
      const humans = state.players.filter((p) =>
        !p.isBot && p.alive && !areAllied(state, bot.id, p.id) && playersAdjacent(state, bot.id, p.id));
      if (humans.length && !areAtWar(state, bot.id, (humans[0] as PlayerState).id)) {
        const human = humans[0] as PlayerState;
        const hasPending = state.offers.some((o) => o.fromId === bot.id && o.toId === human.id);
        if (!hasPending) {
          state.offers.push({
            id: `of${nextId(state)}`, fromId: bot.id, toId: human.id, expiresAt: state.time + 60,
          });
          pushEvent(events, state, 'allianceOffer', `🤝 ${bot.name} предлагает союз!`, null, human.id);
        }
      }
    }
  }
}

// ---------- Tick ----------

export function tick(prev: GameState, dt: number): TickResult {
  const state: GameState = structuredClone(prev);
  const events: GameEvent[] = [];
  if (state.over || state.speed === 0 || dt <= 0) return { state: prev, events };
  state.time += dt;
  state.tickCount += 1;

  // Экономика и строительство
  for (const p of state.players) {
    if (!p.alive) continue;
    const inc = incomeOf(state, p.id);
    p.gold += inc.gold * dt;
    p.manpower = Math.min(manpowerCap(state, p.id), p.manpower + inc.pop * dt);
  }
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
            `${def.shape} ${def.name} готов в регионе ${countryName(region.countryId)}`, region.countryId, region.ownerId);
        }
      }
    }
  }

  // Движение армий
  const arrived: MovingArmy[] = [];
  const remaining: MovingArmy[] = [];
  for (const army of state.moving) {
    army.hopT += dt;
    if (army.hopT >= army.hopDur) arrived.push(army);
    else remaining.push(army);
  }
  state.moving = remaining;
  for (const army of arrived) {
    if (army.mode === 'airOut') {
      arriveAir(state, events, army);
    } else if (army.mode === 'airBack') {
      const home = state.regions[army.targetId];
      if (home) for (const k of UNIT_KINDS) home.army[k] += army.units[k];
    } else {
      army.hopIndex += 1;
      const isLastHop = army.hopIndex >= army.path.length - 1;
      if (isLastHop) {
        arriveGroundHop(state, events, army);
      } else {
        // Промежуточный узел мог стать вражеским посреди марша
        const nodeId = army.path[army.hopIndex] as string;
        const node = state.regions[nodeId];
        if (node && node.ownerId !== army.ownerId && !areAllied(state, army.ownerId, node.ownerId)) {
          arriveGroundHop(state, events, army);
        } else {
          army.hopT = 0;
          state.moving.push(army);
        }
      }
    }
  }

  // Бои — раз в секунду
  state.battleTimer += dt;
  if (state.battleTimer >= 1) {
    state.battleTimer -= 1;
    resolveBattles(state, events);
  }

  // ИИ — раз в секунду
  state.aiTimer += dt;
  if (state.aiTimer >= 1) {
    state.aiTimer -= 1;
    runBotAI(state, events);
  }

  // Истекающие предложения союза
  state.offers = state.offers.filter((o) => o.expiresAt > state.time);

  checkMissions(state, events);
  return { state, events };
}

// ---------- Действия игрока ----------

function applyProposeAlliance(state: GameState, events: GameEvent[], playerId: string, targetId: string): string | null {
  const me = getPlayer(state, playerId);
  const target = getPlayer(state, targetId);
  if (!me || !target) return 'Игрок не найден';
  if (!me.alive) return 'Вы выбыли из игры';
  if (targetId === playerId) return 'Нельзя предложить союз себе';
  if (!target.alive) return 'Страна уничтожена';
  if (areAllied(state, playerId, targetId)) return 'Союз уже действует';
  if (!playersAdjacent(state, playerId, targetId)) return 'Союз можно предложить только соседу';
  if (me.gold < ALLIANCE_COST) return `Нужно ${ALLIANCE_COST} золота на дипломатию`;
  me.gold -= ALLIANCE_COST;
  if (!target.isBot) {
    // Человеку-игроку (онлайн) уходит предложение; решает он сам
    state.offers.push({
      id: `of${nextId(state)}`, fromId: playerId, toId: targetId, expiresAt: state.time + 60,
    });
    pushEvent(events, state, 'allianceOffer', `🤝 ${me.name} предлагает вам союз!`, null, targetId);
    pushEvent(events, state, 'info', `Предложение союза отправлено (${countryName(target.countryId)})`, null, playerId);
    return null;
  }
  const myPow = playerPower(state, playerId);
  const theirPow = playerPower(state, targetId);
  let chance = 0.15 + 0.75 * (myPow / (myPow + theirPow + 1));
  if (areAtWar(state, playerId, targetId)) chance -= 0.35;
  chance = Math.max(0.05, Math.min(0.9, chance));
  if (rand(state) < chance) {
    addAlliance(state, playerId, targetId);
    pushEvent(events, state, 'allianceAccepted', `🤝 ${target.name} принял союз!`, null, playerId);
  } else {
    pushEvent(events, state, 'allianceRefused', `❌ ${target.name} отклонил союз`, null, playerId);
  }
  return null;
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
    case 'move': {
      const region = state.regions[action.fromCountryId];
      const target = state.regions[action.targetCountryId];
      const player = getPlayer(state, action.playerId);
      if (!region || !target || !player) error = 'Регион не найден';
      else if (!player.alive) error = 'Вы выбыли из игры';
      else if (region.ownerId !== action.playerId) error = 'Армию можно вести только из своего региона';
      else if (action.fromCountryId === action.targetCountryId) error = 'Выберите другой регион';
      else if (areAllied(state, action.playerId, target.ownerId)) error = 'Нельзя атаковать союзника. Разорвите союз в дипломатии';
      else {
        for (const k of UNIT_KINDS) {
          if (action.units[k] < 0 || action.units[k] > region.army[k]) {
            error = `В регионе нет такого количества: ${UNITS[k].name}`;
            break;
          }
        }
        if (!error && armyTotal(action.units) === 0) error = 'Выберите хотя бы один отряд';
      }
      if (!error && region && target && player) {
        const units = action.units;
        const pureAir = units.aviation > 0 && units.infantry + units.tanks + units.artillery === 0;
        const pureArty = units.artillery > 0 && units.infantry + units.tanks + units.aviation === 0;
        if (pureAir) {
          const path = findPath(state, action.fromCountryId, action.targetCountryId, action.playerId, 'air');
          const dist = graphDistance(action.fromCountryId, action.targetCountryId, true);
          if (!path || dist > UNITS.aviation.range) {
            error = `Авиация не долетит: цель дальше ${UNITS.aviation.range} переходов`;
          } else {
            for (const k of UNIT_KINDS) region.army[k] -= units[k];
            state.moving.push(makeMoving(state, action.playerId, units, path, 'airOut', action.targetCountryId, null));
          }
        } else if (pureArty && target.ownerId !== action.playerId && !areAllied(state, action.playerId, target.ownerId)) {
          const dist = graphDistance(action.fromCountryId, action.targetCountryId);
          const path = findPath(state, action.fromCountryId, action.targetCountryId, action.playerId, 'ground');
          // findPath для цели-врага идёт через свои регионы до финального перехода;
          // артиллерия встаёт на пределе досягаемости (на 1 переход ближе к цели)
          if (!path || dist > UNITS.artillery.range) {
            error = `Артиллерия бьёт максимум на ${UNITS.artillery.range} перехода`;
          } else if (dist === 1) {
            // Уже на рубеже: сразу открываем дистанционный бой из текущего региона
            for (const k of UNIT_KINDS) region.army[k] -= units[k];
            startBattle(state, events, target, action.playerId, units, action.fromCountryId, true, []);
          } else {
            const stopPath = path.slice(0, path.length - 1);
            for (const k of UNIT_KINDS) region.army[k] -= units[k];
            state.moving.push(makeMoving(state, action.playerId, units, stopPath, 'ground', action.targetCountryId, action.targetCountryId));
          }
        } else {
          const path = findPath(state, action.fromCountryId, action.targetCountryId, action.playerId, 'ground');
          if (!path) {
            error = 'Нет пути: марш идёт через свои и союзные регионы, враг допустим только как цель';
          } else {
            for (const k of UNIT_KINDS) region.army[k] -= units[k];
            state.moving.push(makeMoving(state, action.playerId, units, path, 'ground', action.targetCountryId, null));
          }
        }
      }
      break;
    }
    case 'airStrike': {
      const region = state.regions[action.fromCountryId];
      const target = state.regions[action.targetCountryId];
      if (!region || !target) error = 'Регион не найден';
      else if (region.ownerId !== action.playerId) error = 'Авиация стартует из вашего региона';
      else if (action.count <= 0 || action.count > region.army.aviation) error = 'Нет столько авиации в регионе';
      else if (areAllied(state, action.playerId, target.ownerId)) error = 'Нельзя бомбить союзника';
      else if (target.ownerId === action.playerId) error = 'Цель уже ваша';
      else {
        const dist = graphDistance(action.fromCountryId, action.targetCountryId, true);
        if (dist > UNITS.aviation.range) error = `Цель дальше ${UNITS.aviation.range} переходов — авиация не долетит`;
        else {
          const path = findPath(state, action.fromCountryId, action.targetCountryId, action.playerId, 'air');
          if (!path) error = 'Нет воздушного маршрута';
          else {
            region.army.aviation -= action.count;
            const units = emptyArmy();
            units.aviation = action.count;
            state.moving.push(makeMoving(state, action.playerId, units, path, 'airOut', action.targetCountryId, null));
          }
        }
      }
      break;
    }
    case 'proposeAlliance':
      error = applyProposeAlliance(state, events, action.playerId, action.targetId);
      break;
    case 'respondOffer': {
      const offer = state.offers.find((o) => o.id === action.offerId && o.toId === action.playerId);
      if (!offer) error = 'Предложение устарело';
      else {
        state.offers = state.offers.filter((o) => o.id !== offer.id);
        if (action.accept) {
          addAlliance(state, offer.fromId, offer.toId);
          const from = getPlayer(state, offer.fromId);
          pushEvent(events, state, 'allianceAccepted', `🤝 Союз с ${from?.name ?? ''} заключён!`, null, offer.toId);
          pushEvent(events, state, 'allianceAccepted', `🤝 ${getPlayer(state, offer.toId)?.name ?? ''} принял ваш союз`, null, offer.fromId);
        } else {
          pushEvent(events, state, 'allianceRefused', `❌ ${getPlayer(state, offer.toId)?.name ?? ''} отклонил союз`, null, offer.fromId);
        }
      }
      break;
    }
    case 'breakAlliance': {
      if (!areAllied(state, action.playerId, action.targetId)) error = 'Союза нет';
      else {
        removeAlliance(state, action.playerId, action.targetId);
        const target = getPlayer(state, action.targetId);
        pushEvent(events, state, 'allianceBroken', `💔 Союз с ${target?.name ?? ''} разорван`, null, action.playerId);
        pushEvent(events, state, 'allianceBroken', `💔 ${getPlayer(state, action.playerId)?.name ?? ''} разорвал ваш союз!`, null, action.targetId);
      }
      break;
    }
    case 'setSpeed':
      state.speed = Math.max(0, Math.min(3, Math.round(action.speed)));
      break;
  }

  if (!error) checkMissions(state, events);
  return { state: error ? prev : state, events: error ? [] : events, error };
}

export function offerText(state: GameState, offer: AllianceOffer): string {
  const from = getPlayer(state, offer.fromId);
  return `${from?.name ?? 'Игрок'} предлагает союз`;
}
