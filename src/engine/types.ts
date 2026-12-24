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
}

export type GameEventKind = 'buildingReady' | 'info';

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
  /** id страны -> русское название (для событий; движок не зависит от датасета) */
  countryNames: Record<string, string>;
}

export type PlayerAction =
  | { kind: 'build'; playerId: string; countryId: string; building: BuildingKind }
  | { kind: 'hire'; playerId: string; countryId: string; unit: UnitKind; count: number }
  | { kind: 'setSpeed'; playerId: string; speed: number };

export interface ActionResult {
  state: GameState;
  events: GameEvent[];
  error: string | null;
}

export interface TickResult {
  state: GameState;
  events: GameEvent[];
}
