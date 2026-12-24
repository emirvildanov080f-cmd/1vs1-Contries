import {
  ALLY_COST, ARCHETYPE_WEIGHTS, BASE_GOLD_PER_REGION, BASE_POP_PER_REGION, BOT_PARAMS,
  BUILDING_CAPS, BUILDING_ORDER, BUILDINGS, FACTORY_OIL_BONUS, MANPOWER_PER_REGION,
  MAX_BUILDINGS_PER_REGION, MISSIONS, START_GOLD, START_MANPOWER, TANKS_NO_FACTORY_MULT,
  TRADE_CITY_GOLD, TRADE_PORT_GOLD, UNITS,
  type BotArchetype,
} from './content';
import type {
  ActionResult, AllianceOffer, Army, BuildingKind, CountryData, GameEvent, GameState,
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
    const hasOil = r.buildings.some((b) => b.done && b.kind === 'oil');
    for (const b of r.buildings) {
      if (!b.done) continue;
      let g = BUILDINGS[b.kind].goldPerSec;
      if (b.kind === 'factory' && hasOil) g *= 1 + FACTORY_OIL_BONUS; // синергия нефть+завод
      gold += g;
      pop += BUILDINGS[b.kind].popPerSec;
    }
    // Торговля: мирные соседи с портом/городом дают доход на границу; война торговлю останавливает
    const neighbors = [...(state.graph[r.countryId] ?? []), ...(state.seaGraph[r.countryId] ?? [])];
    for (const nId of neighbors) {
      const n = state.regions[nId];
      if (!n || n.ownerId === playerId) continue;
      if (relationOf(state, playerId, n.ownerId) === 'war') continue;
      for (const b of n.buildings) {
        if (!b.done) continue;
        if (b.kind === 'port') gold += TRADE_PORT_GOLD;
        else if (b.kind === 'city') gold += TRADE_CITY_GOLD;
      }
    }
  }
  return { gold, pop };
}

// ---------------- Дипломатия ----------------

export const pairKey = (a: string, b: string): string => (a < b ? `${a}|${b}` : `${b}|${a}`);

export type RelationView = 'self' | 'ally' | 'war' | 'neutral';

export function relationOf(state: GameState, a: string, b: string): RelationView {
  if (a === b) return 'self';
  const key = pairKey(a, b);
  if (state.relations[key] === 'ally') return 'ally';
  if ((state.warUntil[key] ?? 0) > state.time) return 'war';
  return 'neutral';
}

function grudgeActive(state: GameState, targetId: string, offenderId: string): boolean {
  return (state.grudges[`${targetId}|${offenderId}`] ?? 0) > state.time;
}

function hashStr(v: string): number {
  let h = 0;
  for (let i = 0; i < v.length; i++) h = (h * 31 + v.charCodeAt(i)) >>> 0;
  return h;
}

/** «Нефтяной» регион по хэшу id страны: нефть там выгоднее для ботов (и в UI помечается) */
export function isOilRegion(countryId: string): boolean {
  return hashStr(countryId) % 3 === 0;
}

/** Фиксация враждебности: война между парой до истечения кулдауна + обида защитника на атакующего. */
function registerHostility(state: GameState, attackerId: string, defenderId: string): void {
  if (attackerId === defenderId) return;
  state.warUntil[pairKey(attackerId, defenderId)] = state.time + BOT_PARAMS.warCooldownSec;
  state.grudges[`${defenderId}|${attackerId}`] = state.time + BOT_PARAMS.grudgeDecaySec;
}

function clearPairHostility(state: GameState, a: string, b: string): void {
  delete state.warUntil[pairKey(a, b)];
  delete state.grudges[`${a}|${b}`];
  delete state.grudges[`${b}|${a}`];
}

function cleanupDiplomacy(state: GameState): void {
  for (const k of Object.keys(state.warUntil)) {
    if ((state.warUntil[k] ?? 0) <= state.time) delete state.warUntil[k];
  }
  for (const k of Object.keys(state.grudges)) {
    if ((state.grudges[k] ?? 0) <= state.time) delete state.grudges[k];
  }
  state.offers = state.offers.filter((o) => state.time - o.sentAt <= BOT_PARAMS.offerLifetimeSec);
}

function totalPower(state: GameState, playerId: string, mode: 'attack' | 'defense'): number {
  return playerRegions(state, playerId).reduce((sum, r) => sum + armyPower(r.army, mode), 0);
}

function shareBorder(state: GameState, a: string, b: string): boolean {
  const bRegions = new Set(playerRegions(state, b).map((r) => r.countryId));
  for (const r of playerRegions(state, a)) {
    const neighbors = [...(state.graph[r.countryId] ?? []), ...(state.seaGraph[r.countryId] ?? [])];
    if (neighbors.some((n) => bRegions.has(n))) return true;
  }
  return false;
}

function formAlliance(state: GameState, events: GameEvent[], a: string, b: string): void {
  state.relations[pairKey(a, b)] = 'ally';
  clearPairHostility(state, a, b);
  state.offers = state.offers.filter(
    (o) => !((o.fromId === a && o.toId === b) || (o.fromId === b && o.toId === a)),
  );
  const pa = getPlayer(state, a);
  const pb = getPlayer(state, b);
  const text = `🤝 Союз заключён: ${pa?.name ?? a} + ${pb?.name ?? b}!`;
  pushEvent(events, state, 'alliance', text, pa?.countryId ?? null, a);
  pushEvent(events, state, 'alliance', text, pb?.countryId ?? null, b);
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
    relations: {}, warUntil: {}, grudges: {}, offers: [], lastBotThink: 0,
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
        stats: { buildingsBuilt: 0, recruited: emptyArmy(), regionsCaptured: 0, battlesWon: 0 },
        missionIndex: 0, nextBotOfferAt: 0,
      });
    } else {
      ownerId = `bot-${c.id}`;
      army.infantry = 2 + Math.floor(rand(rngHolder) * 3);
      if (rand(rngHolder) < 0.18) army.artillery = 1;
      players.push({
        id: ownerId, name: c.nameRu, countryId: c.id,
        gold: 600 + Math.floor(rand(rngHolder) * 500), manpower: 600, isBot: true, alive: true,
        stats: { buildingsBuilt: 0, recruited: emptyArmy(), regionsCaptured: 0, battlesWon: 0 },
        missionIndex: 0, nextBotOfferAt: 0,
      });
    }
    regions[c.id] = { countryId: c.id, ownerId, buildings: [], army };
    // Островная держава без сухопутных соседей: развитый флот с старта — готовый порт,
    // усиленная армия и запас золота (иначе морская игра не стартует)
    if (c.neighbors.length === 0 && c.seaNeighbors.length > 0) {
      regions[c.id]!.buildings.push({ id: `b${nextId(rngHolder)}`, kind: 'port', done: true, progress: 1 });
      regions[c.id]!.army.infantry += 4;
      const pl = players[players.length - 1] as PlayerState;
      pl.gold += 400;
    }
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
  const goldCost = unit === 'tanks' && !hasBuildingDone(state, playerId, 'factory')
    ? Math.round(def.costGold * count * TANKS_NO_FACTORY_MULT)
    : def.costGold * count;
  if (player.gold < goldCost) return `Не хватает золота: нужно ${goldCost}`;
  if (player.manpower < def.costPop * count) return `Не хватает населения: нужно ${def.costPop * count}`;
  player.gold -= goldCost;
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

function noteBattleWon(state: GameState, playerId: string): void {
  const pl = getPlayer(state, playerId);
  if (pl) pl.stats.battlesWon += 1;
}

/** Захват региона наземной армией: смена владельца и частичное разрушение зданий. */
function captureRegion(state: GameState, events: GameEvent[], region: RegionState, newOwnerId: string): void {
  const oldOwnerId = region.ownerId;
  region.ownerId = newOwnerId;
  region.buildings = region.buildings.filter(() => rand(state) >= CAPTURE_DESTROY_CHANCE);
  const conqueror = getPlayer(state, newOwnerId);
  if (conqueror) conqueror.stats.regionsCaptured += 1;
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
      if (dest.ownerId !== march.ownerId && relationOf(state, march.ownerId, dest.ownerId) !== 'ally') {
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
        registerHostility(state, march.ownerId, dest.ownerId);
        if (defWiped && outcome.attackerSurvivors > 0) noteBattleWon(state, march.ownerId);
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

  // Наземный марш: свои и союзные регионы — свободный проход (финал — гарнизоном хозяину)
  if (dest.ownerId === march.ownerId || relationOf(state, march.ownerId, dest.ownerId) === 'ally') {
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
  registerHostility(state, march.ownerId, dest.ownerId);
  if (defWiped && atkSurvivors > 0) noteBattleWon(state, march.ownerId);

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
    if (relationOf(state, playerId, to.ownerId) === 'ally') return 'Авиация не бьёт по союзникам';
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
  if (relationOf(state, playerId, to.ownerId) === 'ally') return 'Нельзя обстреливать союзника — он под защитой договора';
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
  registerHostility(state, playerId, to.ownerId);
  if (defWiped && outcome.attackerSurvivors > 0) noteBattleWon(state, playerId);
  return null;
}

// ---------------- Дипломатические действия ----------------

function doProposeAlliance(state: GameState, events: GameEvent[], playerId: string, targetId: string): string | null {
  const me = getPlayer(state, playerId);
  const target = getPlayer(state, targetId);
  if (!me || !target) return 'Игрок не найден';
  if (!me.alive || !target.alive) return 'Игрок выбыл';
  if (playerId === targetId) return 'Нельзя заключить союз с самим собой';
  if (relationOf(state, playerId, targetId) === 'ally') return 'Вы уже союзники';
  if (!shareBorder(state, playerId, targetId)) return 'Союз возможен только с соседней страной';
  if (state.offers.some((o) => o.fromId === playerId && o.toId === targetId)) {
    return 'Предложение уже отправлено — ждите ответа';
  }
  if (state.offers.some((o) => o.fromId === targetId && o.toId === playerId)) {
    return 'Вам уже предложен союз — ответьте на него выше на карте';
  }
  if (me.gold < ALLY_COST) return `Нужно ${ALLY_COST}💰 на предложение союза`;
  me.gold -= ALLY_COST;

  if (!target.isBot) {
    // Человек-получатель (онлайн, этап 6): висящее предложение
    state.offers.push({ id: `o${nextId(state)}`, fromId: playerId, toId: targetId, sentAt: state.time });
    pushEvent(events, state, 'alliance', `🤝 Предложение союза отправлено: ${target.name}`, target.countryId, playerId);
    return null;
  }
  // Бот решает сразу: шанс от относительной силы, при обиде — почти отказ
  const myPow = totalPower(state, playerId, 'attack');
  const theirPow = totalPower(state, targetId, 'attack');
  const base = 0.45 + 0.55 * (myPow / (myPow + theirPow + 1));
  const chance = grudgeActive(state, targetId, playerId) ? 0.05 : Math.min(base, 0.92);
  if (rand(state) < chance) {
    formAlliance(state, events, playerId, targetId);
  } else {
    pushEvent(events, state, 'alliance', `💼 ${target.name} отклонил предложение союза`, target.countryId, playerId);
  }
  return null;
}

function doRespondAlliance(state: GameState, events: GameEvent[], playerId: string, offerId: string, accept: boolean): string | null {
  const idx = state.offers.findIndex((o) => o.id === offerId && o.toId === playerId);
  if (idx < 0) return 'Предложение не найдено — оно истекло или уже обработано';
  const offer = state.offers[idx] as AllianceOffer;
  state.offers.splice(idx, 1);
  if (accept) {
    formAlliance(state, events, offer.fromId, playerId);
  } else {
    const me = getPlayer(state, playerId);
    pushEvent(events, state, 'alliance',
      `💼 ${me?.name ?? playerId} отклонил ваше предложение союза`, me?.countryId ?? null, offer.fromId);
  }
  return null;
}

function doBreakAlliance(state: GameState, events: GameEvent[], playerId: string, targetId: string): string | null {
  const me = getPlayer(state, playerId);
  const target = getPlayer(state, targetId);
  if (!me || !target) return 'Игрок не найден';
  if (relationOf(state, playerId, targetId) !== 'ally') return 'У вас нет союза с этим игроком';
  delete state.relations[pairKey(playerId, targetId)];
  state.grudges[`${targetId}|${playerId}`] = state.time + BOT_PARAMS.grudgeDecaySec; // предательство запоминают надолго
  const text = `💔 ${me.name} разорвал союз с ${target.name}`;
  pushEvent(events, state, 'alliance', text, me.countryId, playerId);
  pushEvent(events, state, 'alliance', text, target.countryId, targetId);
  return null;
}

// ---------------- Кампания: 7 миссий ----------------

function missionComplete(state: GameState, player: PlayerState, idx: number): boolean {
  switch (idx) {
    case 0: return player.stats.buildingsBuilt >= 1;
    case 1: return incomeOf(state, player.id).gold >= 12;
    case 2: return playerRegions(state, player.id).reduce((s, r) => s + armyTotal(r.army), 0) >= 20;
    case 3: return playerRegions(state, player.id).length >= 3;
    case 4: return hasBuildingDone(state, player.id, 'port') && hasBuildingDone(state, player.id, 'airbase');
    case 5: return player.stats.battlesWon >= 1;
    case 6: return playerRegions(state, player.id).length >= 6;
    default: return true;
  }
}

function checkMissions(state: GameState, events: GameEvent[]): void {
  for (const p of state.players) {
    if (p.isBot || !p.alive) continue;
    while (p.missionIndex < MISSIONS.length && missionComplete(state, p, p.missionIndex)) {
      const doneIdx = p.missionIndex;
      p.missionIndex += 1;
      if (p.missionIndex >= MISSIONS.length) {
        pushEvent(events, state, 'mission', '🏆 Кампания пройдена! Все 7 миссий выполнены.', p.countryId, p.id);
      } else {
        const done = MISSIONS[doneIdx] as { title: string };
        const next = MISSIONS[p.missionIndex] as { title: string; desc: string };
        pushEvent(events, state, 'mission',
          `✅ Миссия выполнена: ${done.title}. Следующая: ${next.title} — ${next.desc}`, p.countryId, p.id);
      }
    }
  }
}

// ---------------- ИИ ботов (этап 5, спецификация BOTS.md) ----------------

function botArchetype(countryId: string): BotArchetype {
  const list: BotArchetype[] = ['industrial', 'resource', 'coastal', 'agrarian'];
  return list[hashStr(countryId) % list.length] as BotArchetype;
}

function allNeighbors(state: GameState, countryId: string): string[] {
  return [...(state.graph[countryId] ?? []), ...(state.seaGraph[countryId] ?? [])];
}

function isBorderRegion(state: GameState, region: RegionState, ownerId: string): boolean {
  return allNeighbors(state, region.countryId).some((nId) => {
    const n = state.regions[nId];
    return Boolean(n && n.ownerId !== ownerId && relationOf(state, ownerId, n.ownerId) !== 'ally');
  });
}

function tryBotBuild(state: GameState, bot: PlayerState): void {
  const regions = playerRegions(state, bot.id);
  if (regions.length === 0) return;
  const weights = ARCHETYPE_WEIGHTS[botArchetype(bot.countryId)];
  const region = regions.reduce(
    (best, r) => (r.buildings.length < best.buildings.length ? r : best),
    regions[0] as RegionState,
  );
  if (region.buildings.length >= MAX_BUILDINGS_PER_REGION) return;
  const hasSea = (state.seaGraph[region.countryId] ?? []).length > 0;
  let bestKind: BuildingKind | null = null;
  let bestScore = 0;
  for (const k of BUILDING_ORDER) {
    const present = region.buildings.filter((b) => b.kind === k).length;
    if (present >= BUILDING_CAPS[k]) continue;
    if (k === 'port' && !hasSea) continue;
    if (bot.gold < BUILDINGS[k].cost) continue;
    let score = weights[k];
    if (k === 'oil') score *= isOilRegion(region.countryId) ? 1.6 : 0.45;
    if (k === 'factory' && region.buildings.some((b) => b.kind === 'oil' && b.done)) score *= 1.2;
    if (k === 'warIndustry' && region.buildings.some((b) => b.kind === 'factory' && b.done)) score *= 1.15;
    if (k === 'city') score *= present === 0 ? 1.2 : 0.8;
    if (score > bestScore) {
      bestScore = score;
      bestKind = k;
    }
  }
  if (bestKind) doBuild(state, bot.id, region.countryId, bestKind);
}

function tryBotDefense(state: GameState, bot: PlayerState): void {
  const threshold = botArchetype(bot.countryId) === 'agrarian'
    ? BOT_PARAMS.defenseThresholdAgrarian
    : BOT_PARAMS.defenseThreshold;
  const regions = playerRegions(state, bot.id);
  const ordered = [
    ...regions.filter((r) => isBorderRegion(state, r, bot.id)),
    ...regions.filter((r) => !isBorderRegion(state, r, bot.id)),
  ];
  for (const region of ordered) {
    let guard = 0;
    while (armyTotal(region.army) < threshold && guard < 3) {
      guard += 1;
      if (doHire(state, bot.id, region.countryId, 'infantry', 1) !== null) break;
    }
    if (region.army.artillery === 0 && rand(state) < 0.2) {
      doHire(state, bot.id, region.countryId, 'artillery', 1);
    }
  }
}

function tryBotDiplomacy(state: GameState, events: GameEvent[], bot: PlayerState): void {
  if (state.time < 10) return;
  for (const human of state.players) {
    if (human.isBot || !human.alive) continue;
    if (relationOf(state, bot.id, human.id) !== 'neutral') continue;
    if (grudgeActive(state, bot.id, human.id)) continue;
    if (!shareBorder(state, bot.id, human.id)) continue;
    if (state.offers.some((o) => o.fromId === bot.id && o.toId === human.id)) continue;
    if (state.time < bot.nextBotOfferAt) continue;
    state.offers.push({ id: `o${nextId(state)}`, fromId: bot.id, toId: human.id, sentAt: state.time });
    bot.nextBotOfferAt = state.time + BOT_PARAMS.offerCooldownMinSec + rand(state) * BOT_PARAMS.offerCooldownVarSec;
    pushEvent(events, state, 'alliance', `🤝 ${bot.name} предлагает союз!`, bot.countryId, human.id);
    return;
  }
}

function tryBotExpand(state: GameState, bot: PlayerState): void {
  const offensive = state.marches.filter(
    (m) => m.ownerId === bot.id && !m.returning && m.mode === 'ground',
  ).length;
  if (offensive >= BOT_PARAMS.maxConcurrentOffensiveWars) return;
  let best: { fromId: string; toId: string; kind: UnitKind; count: number; ratio: number } | null = null;
  for (const from of playerRegions(state, bot.id)) {
    const atkPow = armyPower(from.army, 'attack');
    if (atkPow <= 0) continue;
    for (const nId of allNeighbors(state, from.countryId)) {
      const target = state.regions[nId];
      if (!target || target.ownerId === bot.id) continue;
      const tOwner = getPlayer(state, target.ownerId);
      if (!tOwner || !tOwner.alive) continue;
      if (relationOf(state, bot.id, tOwner.id) === 'ally') continue;
      let need: number;
      if (!tOwner.isBot) {
        if (state.time < BOT_PARAMS.gracePeriodSec) continue;
        need = grudgeActive(state, bot.id, tOwner.id)
          ? BOT_PARAMS.provokedWarRatio
          : BOT_PARAMS.unprovokedWarRatioVsHuman;
      } else {
        need = BOT_PARAMS.botVsBotWarRatio;
      }
      const defPow = armyPower(target.army, 'defense') * (1 + defenseBonusOf(target));
      const ratio = defPow > 0 ? atkPow / defPow : Number.POSITIVE_INFINITY;
      if (ratio < need) continue;
      const path = findPath(state, from.countryId, target.countryId, 'march', bot.id, 'infantry');
      if (!path) continue;
      const throughHuman = path.some((id) => {
        if (id === target.countryId) return false;
        const o = state.regions[id]?.ownerId;
        const op = o ? getPlayer(state, o) : undefined;
        return Boolean(op && !op.isBot);
      });
      if (throughHuman) continue;
      let kind: UnitKind = 'infantry';
      let kindPower = -1;
      for (const k of ['infantry', 'tanks', 'artillery'] as UnitKind[]) {
        const p = from.army[k] * UNITS[k].attack;
        if (p > kindPower) {
          kindPower = p;
          kind = k;
        }
      }
      if (from.army[kind] <= 0) continue;
      if (!best || ratio > best.ratio) {
        best = { fromId: from.countryId, toId: target.countryId, kind, count: from.army[kind], ratio };
      }
    }
  }
  if (best) doMove(state, bot.id, best.fromId, best.toId, best.kind, best.count);
}

function thinkBot(state: GameState, events: GameEvent[], bot: PlayerState): void {
  if (playerRegions(state, bot.id).length === 0) return;
  const resent = Object.keys(state.grudges).some(
    (k) => k.startsWith(`${bot.id}|`) && grudgeActive(state, bot.id, k.slice(bot.id.length + 1)),
  );
  if (resent) {
    tryBotDefense(state, bot);
    tryBotExpand(state, bot);
    return;
  }
  const roll = rand(state);
  if (roll < BOT_PARAMS.infraWeight) tryBotBuild(state, bot);
  else if (roll < BOT_PARAMS.infraWeight + BOT_PARAMS.diplomacyWeight) tryBotDiplomacy(state, events, bot);
  else if (roll < BOT_PARAMS.infraWeight + BOT_PARAMS.diplomacyWeight + BOT_PARAMS.defenseWeight) {
    tryBotDefense(state, bot);
  } else {
    tryBotExpand(state, bot);
  }
}

function runBotAi(state: GameState, events: GameEvent[]): void {
  if (state.time - state.lastBotThink < BOT_PARAMS.thinkIntervalSec) return;
  state.lastBotThink = state.time;
  for (const p of state.players) {
    if (p.isBot && p.alive) thinkBot(state, events, p);
  }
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

  // Дипломатия (истечения), ИИ ботов, миссии кампании
  cleanupDiplomacy(state);
  runBotAi(state, events);
  checkMissions(state, events);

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
    case 'proposeAlliance':
      error = doProposeAlliance(state, events, action.playerId, action.targetId);
      break;
    case 'respondAlliance':
      error = doRespondAlliance(state, events, action.playerId, action.offerId, action.accept);
      break;
    case 'breakAlliance':
      error = doBreakAlliance(state, events, action.playerId, action.targetId);
      break;
  }

  return { state: error ? prev : state, events: error ? [] : events, error };
}
