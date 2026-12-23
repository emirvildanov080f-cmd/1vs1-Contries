export interface CountryData {
  id: string;
  name: string;
  nameRu: string;
  /** SVG-path в координатах lon / -lat (градусы). */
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
}

export interface PlayerState {
  id: string;
  name: string;
  countryId: string;
  gold: number;
  manpower: number;
  isBot: boolean;
  alive: boolean;
  missionIndex: number;
  stats: PlayerStats;
}

export interface MovingArmy {
  id: string;
  ownerId: string;
  units: Army;
  path: string[];
  hopIndex: number;
  hopT: number;
  hopDur: number;
  mode: 'ground' | 'airOut' | 'airBack';
  targetId: string;
  /** для артиллерии: цель обстрела на расстоянии 2 */
  remoteTargetId: string | null;
}

export interface Battle {
  id: string;
  regionId: string;
  attackerId: string;
  defenderId: string;
  /** откуда пришла армия атакующего (для remote-боя и возврата при сбое) */
  fromRegionId: string;
  units: Army;
  remote: boolean;
  continuation: string[];
  dmgToDefender: number;
  dmgToAttacker: number;
}

export interface AllianceOffer {
  id: string;
  fromId: string;
  toId: string;
  expiresAt: number;
}

export type GameEventKind =
  | 'captured' | 'lost' | 'buildingReady' | 'battleWon' | 'battleLost'
  | 'allianceOffer' | 'allianceAccepted' | 'allianceRefused' | 'allianceBroken'
  | 'mission' | 'victory' | 'defeat' | 'eliminated' | 'info';

export interface GameEvent {
  id: number;
  kind: GameEventKind;
  text: string;
  countryId: string | null;
  /** кому адресовано (для фильтрации тостов у гостя) */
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
  alliances: [string, string][];
  wars: [string, string][];
  offers: AllianceOffer[];
  moving: MovingArmy[];
  battles: Battle[];
  nextOfferAt: Record<string, number>;
  aiTimer: number;
  battleTimer: number;
  winnerId: string | null;
  over: boolean;
}

export type PlayerAction =
  | { kind: 'build'; playerId: string; countryId: string; building: BuildingKind }
  | { kind: 'hire'; playerId: string; countryId: string; unit: UnitKind; count: number }
  | { kind: 'move'; playerId: string; fromCountryId: string; targetCountryId: string; units: Army }
  | { kind: 'airStrike'; playerId: string; fromCountryId: string; targetCountryId: string; count: number }
  | { kind: 'proposeAlliance'; playerId: string; targetId: string }
  | { kind: 'respondOffer'; playerId: string; offerId: string; accept: boolean }
  | { kind: 'breakAlliance'; playerId: string; targetId: string }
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
