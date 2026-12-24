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

export const START_GOLD = 900;
export const START_MANPOWER = 700;
export const BASE_GOLD_PER_REGION = 2;
export const BASE_POP_PER_REGION = 1;
export const MANPOWER_PER_REGION = 800;
