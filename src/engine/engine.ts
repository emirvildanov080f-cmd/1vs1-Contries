import {
  BASE_GOLD_PER_REGION, BASE_POP_PER_REGION, BUILDINGS, MANPOWER_PER_REGION,
  MAX_BUILDINGS_PER_REGION, START_GOLD, START_MANPOWER, UNITS,
} from './content';
import type {
  ActionResult, Army, BuildingKind, CountryData, GameEvent, GameState,
  March, PlayerAction, PlayerState, RegionState, TickResult, UnitKind,
} from './types';

export const emptyArmy = (): Army => ({ infantry: 0, tanks: 0, artillery: 0, aviation: 0 });
export const armyTotal = (a: Army): number => a.infantry + a.tanks + a.artillery + a.aviation;
export const armyPower = (a: Army, mode: 'attack' | 'defense'): number =>
  (Object.keys(UNITS) as UnitKind[]).reduce((s, k) => s + a[k] * UNITS[k][mode], 0);

const UNIT_KINDS: UnitKind[] = ['infantry', 'tanks', 'artillery', 'aviation'];
/** Порядок гибели: сначала слабые (по показателю защиты) */
const WEAKEST_FIRST: UnitKind[] = [...UNIT_KINDS].sort((a, b) => UNITS[a].defense - UNITS[b].defense);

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

/** Суммарный бонус к обороне региона от готовых зданий (город +15%, авиабаза +20% — аддитивно). */
export function defenseBonusOf(region: RegionState): number {
  return region.buildings.reduce(
    (s, b) => (b.done ? s + BUILDINGS[b.kind].defenseBonus : s), 0,
  );
}

// ---------------- Граф соседства и BFS ----------------

export type GraphMode = 'land' | 'union' | 'march';

function hasDonePort(state: GameState, countryId: string, ownerId: string): boolean {
  const r = state.regions[countryId];
  return Boolean(r && r.ownerId === ownerId && r.buildings.some((b) => b.kind === 'port' && b.done));
}

function graphNeighbors(
  state: GameState, id: string, mode: GraphMode, ownerId: string | null, unit: UnitKind | null,
): string[] {
  const land = state.graph[id] ?? [];
  if (mode === 'land') return land;
  const sea = state.seaGraph[id] ?? [];
  if (mode === 'union') return [...land, ...sea];
  // march: сухопутные всегда; морские — авиация свободно, наземные — только из региона с готовым портом владельца армии
  const seaOk = unit === 'aviation' || (ownerId !== null && hasDonePort(state, id, ownerId));
  return seaOk ? [...land, ...sea] : land;
}

/** Расстояния BFS от fromId по графу нужного типа (для UI-подсветки целей и проверок дальности). */
export function bfsDistances(
  state: GameState, fromId: string, mode: GraphMode,
  ownerId: string | null = null, unit: UnitKind | null = null,
): Map<string, number> {
  const dist = new Map<string, number>([[fromId, 0]]);
  const queue: string[] = [fromId];
  for (let head = 0; head < queue.length; head++) {
    const cur = queue[head] as string;
    const d = dist.get(cur) as number;
    for (const n of graphNeighbors(state, cur, mode, ownerId, unit)) {
      if (!dist.has(n)) {
        dist.set(n, d + 1);
        queue.push(n);
      }
    }
  }
  return dist;
}

/** Кратчайший маршрут BFS (список id стран от fromId до toId включительно) или null. */
export function findPath(
  state: GameState, fromId: string, toId: string, mode: GraphMode,
  ownerId: string | null = null, unit: UnitKind | null = null,
): string[] | null {
  if (fromId === toId) return [fromId];
  const prev = new Map<string, string | null>([[fromId, null]]);
  const queue: string[] = [fromId];
  for (let head = 0; head < queue.length; head++) {
    const cur = queue[head] as string;
    for (const n of graphNeighbors(state, cur, mode, ownerId, unit)) {
      if (prev.has(n)) continue;
      prev.set(n, cur);
      if (n === toId) {
        const path: string[] = [toId];
        let at: string | null = cur;
        while (at !== null) {
          path.push(at);
          at = prev.get(at) ?? null;
        }
        return path.reverse();
      }
      queue.push(n);
    }
  }
  return null;
}

function isSeaHop(state: GameState, fromId: string, toId: string): boolean {
  return (state.seaGraph[fromId] ?? []).includes(toId) && !(state.graph[fromId] ?? []).includes(toId);
}

// ---------------- Бой ----------------

export interface BattleOutcome {
  attackerSurvivors: number;
  defenderSurvivors: Army;
}

/** Урон пулом по армии: гибнут сначала слабые юниты, каждый поглощает урон по своей защите. */
function applyDamage(army: Army, pool: number): Army {
  const out: Army = { ...army };
  let left = pool;
  for (const k of WEAKEST_FIRST) {
    const absorb = UNITS[k].defense;
    while (out[k] > 0 && left >= absorb) {
      out[k] -= 1;
      left -= absorb;
    }
  }
  return out;
}

/**
 * Пошаговая битва: атакующий — один вид войск, обороняющийся — гарнизон целиком.
 * Каждый раунд обе стороны одновременно наносят урон пулом силы (атака / защита×бонус),
 * сначала гибнут слабые. Детерминированно, без RNG.
 */
export function resolveBattle(
  attackerKind: UnitKind, attackerCount: number, defender: Army, bonus: number,
): BattleOutcome {
  let attackers = attackerCount;
  let defenders: Army = { ...defender };
  for (let round = 0; round < 1000; round++) {
    if (attackers <= 0 || armyTotal(defenders) <= 0) break;
    const atkPool = attackers * UNITS[attackerKind].attack;
    const defPool = armyPower(defenders, 'defense') * (1 + bonus);
    const nextDefenders = applyDamage(defenders, atkPool);
    let nextAttackers = attackers;
    let lossPool = defPool;
    const absorb = UNITS[attackerKind].defense;
    while (nextAttackers > 0 && lossPool >= absorb) {
      nextAttackers -= 1;
      lossPool -= absorb;
    }
    const changed = nextAttackers !== attackers || armyTotal(nextDefenders) !== armyTotal(defenders);
    attackers = nextAttackers;
    defenders = nextDefenders;
    if (!changed) break; // пат: никто не может пробить защиту слабейших
  }
  return { attackerSurvivors: attackers, defenderSurvivors: defenders };
}

// ---------------- Создание игры ----------------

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
    players: [], regions: {}, marches: [], graph: {}, seaGraph: {}, countryNames: {},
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
  const graph: Record<string, string[]> = {};
  const seaGraph: Record<string, string[]> = {};
  for (const c of opts.countries) {
    countryNames[c.id] = c.nameRu;
    graph[c.id] = [...c.neighbors];
    seaGraph[c.id] = [...c.seaNeighbors];
  }
  return {
    ...rngHolder, players, regions, countryNames, graph, seaGraph,
    marches: [], rngState: rngHolder.rngState,
  };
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

// ---------------- Марши, бои, захват ----------------

const CAPTURE_DESTROY_CHANCE = 0.3;

function countryName(state: GameState, id: string): string {
  return state.countryNames[id] ?? id;
}

function removeMarch(state: GameState, march: March): void {
  state.marches = state.marches.filter((m) => m.id !== march.id);
}

/** Отдать выживших в гарнизон: предпочитаемый регион, иначе столица игрока, иначе первый свой регион. */
function deliverSurvivors(state: GameState, ownerId: string, preferredId: string, unit: UnitKind, count: number): void {
  if (count <= 0) return;
  const preferred = state.regions[preferredId];
  if (preferred && preferred.ownerId === ownerId) {
    preferred.army[unit] += count;
    return;
  }
  const player = getPlayer(state, ownerId);
  const home = player ? state.regions[player.countryId] : undefined;
  if (home && home.ownerId === ownerId) {
    home.army[unit] += count;
    return;
  }
  const any = playerRegions(state, ownerId)[0];
  if (any) any.army[unit] += count;
}

function checkPlayerDeath(state: GameState, events: GameEvent[], playerId: string): void {
  const player = getPlayer(state, playerId);
  if (!player || !player.alive) return;
  if (playerRegions(state, playerId).length > 0) return;
  player.alive = false;
  state.marches = state.marches.filter((m) => m.ownerId !== playerId);
  pushEvent(events, state, 'info', `💀 ${player.name} уничтожен!`, player.countryId, playerId);
}

/** Захват региона наземной армией: смена владельца и частичное разрушение зданий. */
function captureRegion(state: GameState, events: GameEvent[], region: RegionState, newOwnerId: string): void {
  const oldOwnerId = region.ownerId;
  region.ownerId = newOwnerId;
  region.buildings = region.buildings.filter(() => rand(state) >= CAPTURE_DESTROY_CHANCE);
  const name = countryName(state, region.countryId);
  pushEvent(events, state, 'capture', `🏴 Захвачена страна ${name}!`, region.countryId, newOwnerId);
  if (oldOwnerId !== newOwnerId) {
    pushEvent(events, state, 'capture', `🚨 ${name} захвачена врагом!`, region.countryId, oldOwnerId);
  }
  checkPlayerDeath(state, events, oldOwnerId);
}

/** Развёрнутый (обратно к старту) маршрут для возвращающейся авиации: hopIndex сейчас указывает на цель. */
function turnHome(march: March): void {
  const back: string[] = [];
  for (let i = march.hopIndex; i >= 0; i--) back.push(march.path[i] as string);
  march.path = back;
  march.hopIndex = 0;
  march.returning = true;
}

function battleText(prefix: string, name: string, attackerWon: boolean, attackerWiped: boolean): string {
  if (attackerWon) return `${prefix} ${name}: гарнизон уничтожен`;
  if (attackerWiped) return `${prefix} ${name}: армия разбита`;
  return `${prefix} ${name}: оборона устояла, армия отступила`;
}

/**
 * Проверка следующего перехода наземного марша: морской переход требует готовый порт
 * в регионе отправления (порт мог разрушиться при захвате). Возвращает false, если марш завершён.
 */
function checkNextHop(state: GameState, events: GameEvent[], march: March): boolean {
  const curId = march.path[march.hopIndex] as string;
  const nextId = march.path[march.hopIndex + 1];
  if (!nextId || march.mode !== 'ground') return true;
  if (isSeaHop(state, curId, nextId) && !hasDonePort(state, curId, march.ownerId)) {
    deliverSurvivors(state, march.ownerId, curId, march.unit, march.count);
    removeMarch(state, march);
    pushEvent(events, state, 'info',
      `⛵ Марш остановлен в ${countryName(state, curId)}: для морского перехода нужен порт ◆`,
      curId, march.ownerId);
    return false;
  }
  return true;
}

/** Прибытие на следующий регион пути. Возвращает true, если марш продолжается. */
function arriveNext(state: GameState, events: GameEvent[], march: March): boolean {
  const curIdx = march.hopIndex;
  const curId = march.path[curIdx] as string;
  const destId = march.path[curIdx + 1] as string;
  const dest = state.regions[destId];
  if (!dest) {
    removeMarch(state, march);
    return false;
  }
  const isFinal = curIdx + 1 === march.path.length - 1;
  const name = countryName(state, destId);

  // Авиация в пути туда: промежуточные регионы игнорируются, на цели — удар и разворот домой
  if (march.mode === 'airstrike' && !march.returning) {
    if (isFinal) {
      if (dest.ownerId !== march.ownerId) {
        const outcome = resolveBattle(march.unit, march.count, dest.army, defenseBonusOf(dest));
        dest.army = outcome.defenderSurvivors;
        const defWiped = armyTotal(dest.army) === 0;
        pushEvent(events, state, 'battle',
          battleText('✈️ Авиаудар по', name, defWiped && outcome.attackerSurvivors > 0, outcome.attackerSurvivors === 0),
          destId, march.ownerId);
        pushEvent(events, state, 'battle',
          defWiped ? `⚠️ ${name}: гарнизон уничтожен с воздуха!` : `🛡️ ${name}: авиаудар отбит`,
          destId, dest.ownerId);
        march.count = outcome.attackerSurvivors;
        if (march.count <= 0) {
          removeMarch(state, march);
          return false;
        }
      }
      march.hopIndex = curIdx + 1;
      turnHome(march);
      return true;
    }
    march.hopIndex = curIdx + 1;
    return true;
  }

  // Возвращающиеся (авиация домой / отступившая наземная армия): без боёв, сразу в гарнизон
  if (march.returning) {
    deliverSurvivors(state, march.ownerId, destId, march.unit, march.count);
    removeMarch(state, march);
    return false;
  }

  // Наземный марш
  if (dest.ownerId === march.ownerId) {
    if (isFinal) {
      dest.army[march.unit] += march.count;
      removeMarch(state, march);
      return false;
    }
    march.hopIndex = curIdx + 1;
    return checkNextHop(state, events, march);
  }

  const outcome = resolveBattle(march.unit, march.count, dest.army, defenseBonusOf(dest));
  dest.army = outcome.defenderSurvivors;
  const defWiped = armyTotal(dest.army) === 0;
  const atkSurvivors = outcome.attackerSurvivors;
  pushEvent(events, state, 'battle',
    battleText('⚔️', name, defWiped && atkSurvivors > 0, atkSurvivors === 0),
    destId, march.ownerId);
  pushEvent(events, state, 'battle',
    defWiped ? `⚠️ ${name}: гарнизон уничтожен!` : `🛡️ ${name}: оборона устояла`,
    destId, dest.ownerId);

  if (defWiped && atkSurvivors > 0) {
    captureRegion(state, events, dest, march.ownerId);
    march.count = atkSurvivors;
    if (isFinal) {
      dest.army[march.unit] += march.count;
      removeMarch(state, march);
      return false;
    }
    march.hopIndex = curIdx + 1;
    return checkNextHop(state, events, march);
  }
  if (atkSurvivors <= 0) {
    removeMarch(state, march);
    return false;
  }
  // Оборона устояла, но атакующие уцелели — отход на предыдущий регион пути
  march.count = atkSurvivors;
  march.path = [destId, curId];
  march.hopIndex = 0;
  march.returning = true;
  return true;
}

function processMarches(state: GameState, events: GameEvent[], dt: number): void {
  for (const march of [...state.marches]) {
    if (!state.marches.includes(march)) continue;
    march.progress += dt / UNITS[march.unit].hopTime;
    let guard = 0;
    while (march.progress >= 1 && guard < 16 && state.marches.includes(march)) {
      guard += 1;
      march.progress -= 1; // остаток перехода переносится на следующий хоп (в т.ч. обратный)
      arriveNext(state, events, march);
    }
  }
}

function doMove(
  state: GameState, playerId: string,
  fromId: string, toId: string, unit: UnitKind, count: number,
): string | null {
  const player = getPlayer(state, playerId);
  const from = state.regions[fromId];
  const to = state.regions[toId];
  if (!player || !from || !to) return 'Игрок или регион не найден';
  if (!player.alive) return 'Игрок выбыл';
  if (from.ownerId !== playerId) return 'Отправлять войска можно только из своего региона';
  if (fromId === toId) return 'Выберите другую страну назначения';
  if (count <= 0) return 'Количество должно быть больше нуля';
  if (from.army[unit] < count) return `В регионе нет ${count} ед. войск этого вида`;

  let path: string[];
  let mode: March['mode'];
  if (unit === 'aviation') {
    if (to.ownerId === playerId) return 'Авиация не бьёт по своим регионам — выберите вражескую страну';
    const p = findPath(state, fromId, toId, 'union');
    if (!p) return 'Не найти маршрут для авиации';
    const maxRange = UNITS.aviation.range;
    if (p.length - 1 > maxRange) {
      return `Авиация долетает только на ${maxRange} перехода (нужно ${p.length - 1})`;
    }
    path = p;
    mode = 'airstrike';
  } else {
    const p = findPath(state, fromId, toId, 'march', playerId, unit);
    if (!p) {
      return findPath(state, fromId, toId, 'union')
        ? 'Нет пути: морской переход требует готовый порт ◆ в регионе отправления'
        : 'Не найти путь к выбранной стране';
    }
    path = p;
    mode = 'ground';
  }

  from.army[unit] -= count;
  state.marches.push({
    id: `m${nextId(state)}`, ownerId: playerId, unit, count,
    path, hopIndex: 0, progress: 0, mode, returning: false,
  });
  return null;
}

function doShell(
  state: GameState, events: GameEvent[], playerId: string,
  fromId: string, toId: string, count: number,
): string | null {
  const player = getPlayer(state, playerId);
  const from = state.regions[fromId];
  const to = state.regions[toId];
  if (!player || !from || !to) return 'Игрок или регион не найден';
  if (!player.alive) return 'Игрок выбыл';
  if (from.ownerId !== playerId) return 'Обстрел можно вести только из своего региона';
  if (fromId === toId) return 'Выберите другую страну для обстрела';
  if (count <= 0) return 'Количество должно быть больше нуля';
  if (from.army.artillery < count) return 'Не хватает артиллерии в этом регионе';
  if (to.ownerId === playerId) return 'Нельзя обстреливать свои регионы';
  const dist = bfsDistances(state, fromId, 'land').get(toId);
  const maxRange = UNITS.artillery.range;
  if (dist === undefined || dist > maxRange) {
    return `Артиллерия бьёт максимум на ${maxRange} перехода`;
  }
  const outcome = resolveBattle('artillery', count, to.army, defenseBonusOf(to));
  from.army.artillery = from.army.artillery - count + outcome.attackerSurvivors;
  to.army = outcome.defenderSurvivors;
  const defWiped = armyTotal(to.army) === 0;
  const name = countryName(state, toId);
  pushEvent(events, state, 'battle',
    battleText('🎯 Обстрел', name, defWiped && outcome.attackerSurvivors > 0, outcome.attackerSurvivors === 0),
    toId, playerId);
  pushEvent(events, state, 'battle',
    defWiped ? `⚠️ ${name}: гарнизон обстрелян и уничтожен!` : `🛡️ ${name}: обстрел отбит`,
    toId, to.ownerId);
  return null;
}

// ---------------- tick / applyAction ----------------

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

  // Марши, бои и захваты
  processMarches(state, events, dt);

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
    case 'move':
      error = doMove(state, action.playerId, action.fromId, action.toId, action.unit, action.count);
      break;
    case 'shell':
      error = doShell(state, events, action.playerId, action.fromId, action.toId, action.count);
      break;
  }

  return { state: error ? prev : state, events: error ? [] : events, error };
}
