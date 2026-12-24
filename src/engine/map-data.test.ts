import { describe, expect, it } from 'vitest';
import { EUROPE_BY_ID, EUROPE_COUNTRIES, WORLD_BY_ID, WORLD_COUNTRIES } from '../data/datasets';
import type { CountryData } from './types';

const CANDIDATE_NAMES = ['Poland', 'Germany', 'France', 'Turkey', 'Italy', 'Spain'];

function checkDataset(name: string, countries: CountryData[], byId: Map<string, CountryData>, minCandidateNeighbors: number): void {
  describe(name, () => {
    it('has unique ids and valid capitals/paths', () => {
      const ids = countries.map((c) => c.id);
      expect(new Set(ids).size).toBe(ids.length);
      for (const c of countries) {
        expect(Number.isFinite(c.capital.x)).toBe(true);
        expect(Number.isFinite(c.capital.y)).toBe(true);
        expect(c.path.startsWith('M')).toBe(true);
      }
    });

    it('neighbors are symmetric and reference existing countries', () => {
      for (const c of countries) {
        for (const n of c.neighbors) {
          const other = byId.get(n);
          expect(other, `${c.name} -> ${n} missing`).toBeDefined();
          expect(other?.neighbors).toContain(c.id);
        }
      }
    });

    it('start candidates have enough neighbors', () => {
      for (const n of CANDIDATE_NAMES) {
        const c = countries.find((x) => x.name === n);
        expect(c, n).toBeDefined();
        expect(c?.neighbors.length ?? 0).toBeGreaterThanOrEqual(minCandidateNeighbors);
      }
    });
  });
}

checkDataset('world dataset', WORLD_COUNTRIES, WORLD_BY_ID, 3);
checkDataset('europe dataset', EUROPE_COUNTRIES, EUROPE_BY_ID, 2);

describe('dataset sizes (scope sanity)', () => {
  it('world has well over 150 countries, europe is a subset-sized map', () => {
    expect(WORLD_COUNTRIES.length).toBeGreaterThan(150);
    expect(EUROPE_COUNTRIES.length).toBeGreaterThan(35);
    expect(EUROPE_COUNTRIES.length).toBeLessThan(WORLD_COUNTRIES.length);
  });

  it('europe has playable countries (>=2 neighbors)', () => {
    const playable = EUROPE_COUNTRIES.filter((c) => c.neighbors.length >= 2).length;
    expect(playable).toBeGreaterThan(30);
  });
});
