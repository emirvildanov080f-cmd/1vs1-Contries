export interface CountryData {
  id: string;
  name: string;
  nameRu: string;
  /** SVG-path в координатах lon / -lat (градусы). Заполняется генератором карты (этап 3). */
  path: string;
  capital: { x: number; y: number };
  neighbors: string[];
  seaNeighbors: string[];
}

export type UnitKind = 'infantry' | 'tanks' | 'artillery' | 'aviation';
export type BuildingKind = 'city' | 'factory' | 'warIndustry' | 'oil' | 'port' | 'airbase';

export type Army = Record<UnitKind, number>;

export interface BuildingInst {
  id: string;
  kind: BuildingKind;
  done: boolean;
  /** 0..1 прогресс строительства */
  progress: number;
}

export interface RegionState {
  countryId: string;
  ownerId: string;
  buildings: BuildingInst[];
  army: Army;
}

export interface PlayerStats {
  buildingsBuilt: number;
  recruited: Record<UnitKind, number>;
  regionsCaptured: number;
  battlesWon: number;
}

export interface PlayerState {
  id: string;
  name: string;
  countryId: string;
  gold: number;
  manpower: number;
  isBot: boolean;
  alive: boolean;
  stats: PlayerStats;
  /** индекс текущей миссии кампании (0..MISSIONS.length) у людей; у ботов 0 */
  missionIndex: number;
  /** время следующего возможного предложения союза от этого бота */
  nextBotOfferAt: number;
}

/** Висящее предложение союза (от бота человеку или между людьми в онлайне) */
export interface AllianceOffer {
  id: string;
  fromId: string;
  toId: string;
  sentAt: number;
}

export type GameEventKind = 'buildingReady' | 'battle' | 'capture' | 'alliance' | 'mission' | 'info';

/** Армия одного вида войск в пути между регионами. */
export interface March {
  id: string;
  ownerId: string;
  unit: UnitKind;
  /** живых юнитов сейчас в пути */
  count: number;
  /** маршрут: path[0] — старт, последний элемент — пункт назначения */
  path: string[];
  /** индекс региона, где армия находится сейчас */
  hopIndex: number;
  /** 0..1 прогресс текущего перехода path[hopIndex] -> path[hopIndex+1] */
  progress: number;
  /** ground — марш с боями и захватом; airstrike — авиаудар с возвратом домой */
  mode: 'ground' | 'airstrike';
  /** летит/идёт домой (авиация после удара или отступившая наземная армия) */
  returning: boolean;
}

export interface GameEvent {
  id: number;
  kind: GameEventKind;
  text: string;
  countryId: string | null;
  /** кому адресовано (для фильтрации тостов у гостя в онлайне) */
  playerId: string | null;
}

export interface GameState {
  time: number;
  tickCount: number;
  speed: number;
  seed: number;
  rngState: number;
  nextId: number;
  players: PlayerState[];
  regions: Record<string, RegionState>;
  /** армии в пути (этап 4) */
  marches: March[];
  /** сухопутный граф соседства: id страны -> id соседей */
  graph: Record<string, string[]>;
  /** морские соседи (проливы): id страны -> id соседей */
  seaGraph: Record<string, string[]>;
  /** явные союзы: ключ pairKey(a,b) -> 'ally'; отсутствие ключа = нейтралитет (или война по warUntil) */
  relations: Record<string, 'ally'>;
  /** пары в состоянии войны: ключ pairKey(a,b) -> время окончания перемирия */
  warUntil: Record<string, number>;
  /** обиды: ключ `${жертва}|${обидчик}` -> время, когда обида истечёт */
  grudges: Record<string, number>;
  /** висящие предложения союза */
  offers: AllianceOffer[];
  /** время последнего цикла ИИ ботов */
  lastBotThink: number;
  /** id страны -> русское название (для событий; движок не зависит от датасета) */
  countryNames: Record<string, string>;
}

export type PlayerAction =
  | { kind: 'build'; playerId: string; countryId: string; building: BuildingKind }
  | { kind: 'hire'; playerId: string; countryId: string; unit: UnitKind; count: number }
  | { kind: 'setSpeed'; playerId: string; speed: number }
  /** Отправить войска из региона в другой: наземные маршируют кратчайшим путём с боями и захватом; авиация бьёт и возвращается (дальность 4) */
  | { kind: 'move'; playerId: string; fromId: string; toId: string; unit: UnitKind; count: number }
  /** Артиллерийский обстрел цели на расстоянии ≤2 перехода, без перемещения и захвата */
  | { kind: 'shell'; playerId: string; fromId: string; toId: string; count: number }
  /** Предложить союз соседу (250💰; бот отвечает сразу по шансу от сил и обиды) */
  | { kind: 'proposeAlliance'; playerId: string; targetId: string }
  /** Ответить на висящее предложение союза */
  | { kind: 'respondAlliance'; playerId: string; offerId: string; accept: boolean }
  /** Разорвать союз (цель затаит обиду) */
  | { kind: 'breakAlliance'; playerId: string; targetId: string };

export interface ActionResult {
  state: GameState;
  events: GameEvent[];
  error: string | null;
}

export interface TickResult {
  state: GameState;
  events: GameEvent[];
}
