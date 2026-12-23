import raw from '../data/countries.json';
import type { CountryData } from './types';

export const COUNTRIES: CountryData[] = raw as unknown as CountryData[];

export const COUNTRY_BY_ID: Map<string, CountryData> = new Map(COUNTRIES.map((c) => [c.id, c]));

export function countryName(id: string): string {
  return COUNTRY_BY_ID.get(id)?.nameRu ?? id;
}
