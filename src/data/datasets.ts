import type { CountryData } from '../engine/types';
import europeRaw from './europe.json';
import worldRaw from './world.json';

export type MapScope = 'world' | 'europe';

export const WORLD_COUNTRIES: CountryData[] = worldRaw as unknown as CountryData[];
export const EUROPE_COUNTRIES: CountryData[] = europeRaw as unknown as CountryData[];

export const WORLD_BY_ID: Map<string, CountryData> = new Map(WORLD_COUNTRIES.map((c) => [c.id, c]));
export const EUROPE_BY_ID: Map<string, CountryData> = new Map(EUROPE_COUNTRIES.map((c) => [c.id, c]));

export function countriesForScope(scope: MapScope): CountryData[] {
  return scope === 'europe' ? EUROPE_COUNTRIES : WORLD_COUNTRIES;
}

export function byIdForScope(scope: MapScope): Map<string, CountryData> {
  return scope === 'europe' ? EUROPE_BY_ID : WORLD_BY_ID;
}

/** Играбельна любая страна с сухопутными или морскими соседями (островные — с флотом с старта). */
export function isPlayableCountry(c: CountryData): boolean {
  return c.neighbors.length > 0 || c.seaNeighbors.length > 0;
}
