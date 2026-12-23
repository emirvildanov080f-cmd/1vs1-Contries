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
  /** секунд на один переход */
  hopTime: number;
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

export interface MissionDef {
  title: string;
  desc: string;
  reward: number;
}

export const MISSIONS: MissionDef[] = [
  { title: 'Стройка', desc: 'Построй 1 объект (фигуру на карте)', reward: 300 },
  { title: 'Армия', desc: 'Найми 3 пехоты', reward: 300 },
  { title: 'Казна', desc: 'Накопи 1200 золота', reward: 400 },
  { title: 'Захват', desc: 'Захвати 1 страну', reward: 600 },
  { title: 'Броня', desc: 'Построй военпром ▲ и собери 2 танка', reward: 800 },
  { title: 'Дипломатия', desc: 'Заключи союз', reward: 600 },
  { title: 'Доминация', desc: 'Контролируй 5 стран', reward: 1500 },
];

export interface CandidateDef {
  countryId: string;
  flag: string;
  blurb: string;
}

/** Стартовые страны из ТЗ (полигон ID world-atlas: PL, DE, FR, TR, IT, ES). */
export const CANDIDATES: CandidateDef[] = [
  { countryId: '616', flag: '🇵🇱', blurb: 'Центр Европы: 7 соседей, выход к морю на севере' },
  { countryId: '276', flag: '🇩🇪', blurb: 'Сильная экономика, много границ для экспансии' },
  { countryId: '250', flag: '🇫🇷', blurb: 'Море, Пиренеи и Альпы — удобно обороняться' },
  { countryId: '792', flag: '🇹🇷', blurb: 'Мост между Европой и Азией, тёплые воды' },
  { countryId: '380', flag: '🇮🇹', blurb: 'Сапог в Средиземноморье: Альпы прикрывают тыл' },
  { countryId: '724', flag: '🇪🇸', blurb: 'Пиренейский полуостров: мало удобных вторжений' },
];

export const START_GOLD = 900;
export const START_MANPOWER = 700;
export const BASE_GOLD_PER_REGION = 2;
export const BASE_POP_PER_REGION = 1;
export const MANPOWER_PER_REGION = 800;
export const ALLIANCE_COST = 250;
