import type { BuildingKind, UnitKind } from './types';

export interface BuildingDef {
  kind: BuildingKind;
  name: string;
  shape: string;
  cost: number;
  buildTime: number;
  goldPerSec: number;
  popPerSec: number;
  defenseBonus: number;
  desc: string;
}

export const BUILDINGS: Record<BuildingKind, BuildingDef> = {
  city: {
    kind: 'city', name: 'Город', shape: '▭', cost: 150, buildTime: 12,
    goldPerSec: 3, popPerSec: 3, defenseBonus: 0.15,
    desc: '+3 золота/с, +3 населения/с, +15% к обороне',
  },
  factory: {
    kind: 'factory', name: 'Завод', shape: '◼', cost: 200, buildTime: 16,
    goldPerSec: 5, popPerSec: 0, defenseBonus: 0,
    desc: '+5 золота/с',
  },
  warIndustry: {
    kind: 'warIndustry', name: 'Военпром', shape: '▲', cost: 300, buildTime: 20,
    goldPerSec: 0, popPerSec: 6, defenseBonus: 0,
    desc: '+6 населения/с, открывает танки',
  },
  oil: {
    kind: 'oil', name: 'Нефть', shape: '●', cost: 250, buildTime: 15,
    goldPerSec: 7, popPerSec: 0, defenseBonus: 0,
    desc: '+7 золота/с',
  },
  port: {
    kind: 'port', name: 'Порт', shape: '◆', cost: 180, buildTime: 12,
    goldPerSec: 2, popPerSec: 0, defenseBonus: 0,
    desc: '+2 золота/с, морские переходы через проливы',
  },
  airbase: {
    kind: 'airbase', name: 'Авиабаза', shape: '✦', cost: 350, buildTime: 24,
    goldPerSec: 0, popPerSec: 0, defenseBonus: 0.2,
    desc: '+20% к обороне, открывает авиацию',
  },
};

export const BUILDING_ORDER: BuildingKind[] = ['city', 'factory', 'warIndustry', 'oil', 'port', 'airbase'];
export const MAX_BUILDINGS_PER_REGION = 6;

export interface UnitDef {
  kind: UnitKind;
  name: string;
  emoji: string;
  costGold: number;
  costPop: number;
  attack: number;
  defense: number;
  /** секунд на один переход (используется с этапа 4) */
  hopTime: number;
  /** дальность в переходах (используется с этапа 4) */
  range: number;
  requiresBuilding: BuildingKind | null;
  desc: string;
}

export const UNITS: Record<UnitKind, UnitDef> = {
  infantry: {
    kind: 'infantry', name: 'Пехота', emoji: '🪖', costGold: 60, costPop: 120,
    attack: 3, defense: 4, hopTime: 4, range: 1, requiresBuilding: null,
    desc: 'Дешёвая, сильна в обороне',
  },
  tanks: {
    kind: 'tanks', name: 'Танки', emoji: '🛡️', costGold: 220, costPop: 60,
    attack: 10, defense: 6, hopTime: 5, range: 1, requiresBuilding: 'warIndustry',
    desc: 'Дорогие, ломают фронт. Нужен военпром ▲',
  },
  artillery: {
    kind: 'artillery', name: 'Артиллерия', emoji: '🎯', costGold: 180, costPop: 70,
    attack: 8, defense: 2, hopTime: 6, range: 2, requiresBuilding: null,
    desc: 'Бьёт через регион (2 перехода), слаба в обороне',
  },
  aviation: {
    kind: 'aviation', name: 'Авиация', emoji: '✈️', costGold: 320, costPop: 40,
    attack: 12, defense: 3, hopTime: 1.5, range: 4, requiresBuilding: 'airbase',
    desc: 'Удар с воздуха и возврат. Нужна авиабаза ✦',
  },
};

export const UNIT_ORDER: UnitKind[] = ['infantry', 'tanks', 'artillery', 'aviation'];

export const ALLY_COST = 250;
/** Торговля: сосед с готовым портом даёт +1💰/с за границу, с городом +0.5💰/с (этап 5) */
export const TRADE_PORT_GOLD = 1;
export const TRADE_CITY_GOLD = 0.5;
/** Синергии: завод +20% золота при готовой нефти в регионе; танки +20% дороже без завода */
export const FACTORY_OIL_BONUS = 0.2;
export const TANKS_NO_FACTORY_MULT = 1.2;

/** Архетипы ботов по BOTS.md: задают приоритеты стройки */
export type BotArchetype = 'industrial' | 'resource' | 'coastal' | 'agrarian';
export const ARCHETYPE_WEIGHTS: Record<BotArchetype, Record<BuildingKind, number>> = {
  industrial: { city: 0.7, factory: 1.0, warIndustry: 0.5, oil: 0.4, port: 0.3, airbase: 0.5 },
  resource: { city: 0.6, factory: 0.8, warIndustry: 0.4, oil: 1.0, port: 0.3, airbase: 0.3 },
  coastal: { city: 0.8, factory: 0.6, warIndustry: 0.3, oil: 0.4, port: 1.0, airbase: 0.5 },
  agrarian: { city: 1.0, factory: 0.5, warIndustry: 0.2, oil: 0.3, port: 0.3, airbase: 0.2 },
};
/** Сколько зданий одного вида держит зрелый регион бота */
export const BUILDING_CAPS: Record<BuildingKind, number> = {
  city: 2, factory: 2, warIndustry: 1, oil: 1, port: 1, airbase: 1,
};

/** Параметры миролюбия ботов (BOTS.md) */
export const BOT_PARAMS = {
  gracePeriodSec: 90,
  unprovokedWarRatioVsHuman: 2.2,
  botVsBotWarRatio: 2.5,
  provokedWarRatio: 1.3,
  grudgeDecaySec: 240,
  warCooldownSec: 240,
  maxConcurrentOffensiveWars: 1,
  offerCooldownMinSec: 40,
  offerCooldownVarSec: 40,
  offerLifetimeSec: 90,
  defenseThreshold: 6,
  defenseThresholdAgrarian: 4,
  thinkIntervalSec: 1,
  infraWeight: 0.55,
  diplomacyWeight: 0.2,
  defenseWeight: 0.2,
};

/** Кампания из 7 миссий (проверки — в engine.checkMissions) */
export interface MissionDef {
  title: string;
  desc: string;
}
export const MISSIONS: MissionDef[] = [
  { title: 'Строительство', desc: 'Постройте любое здание до готовности' },
  { title: 'Экономика', desc: 'Доход золота не ниже 12/с' },
  { title: 'Армия', desc: 'Соберите 20 войск суммарно' },
  { title: 'Экспансия', desc: 'Владейте 3 регионами' },
  { title: 'Инфраструктура', desc: 'Постройте порт ◆ и авиабазу ✦' },
  { title: 'Первая победа', desc: 'Выиграйте битву: захватите регион или уничтожьте гарнизон' },
  { title: 'Региональная держава', desc: 'Владейте 6 регионами' },
];

export const START_GOLD = 900;
export const START_MANPOWER = 700;
export const BASE_GOLD_PER_REGION = 2;
export const BASE_POP_PER_REGION = 1;
export const MANPOWER_PER_REGION = 800;
