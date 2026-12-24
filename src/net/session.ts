import type { MapScope } from '../data/datasets';
import type { CountryData, GameEvent, GameState, PlayerAction } from '../engine/types';

/** Игровые сообщения хост ↔ гость (пересылает релей как есть, см. ONLINE.md). */
export type NetMessage =
  | { t: 'lobby'; scope: MapScope; hostCountryId: string }
  | { t: 'hello'; countryId: string; name: string }
  | { t: 'lobbyError'; text: string }
  | { t: 'start'; scope: MapScope; yourCountryId: string; yourPlayerId: string }
  | { t: 'snapshot'; state: GameState; events: GameEvent[] }
  | { t: 'action'; action: PlayerAction }
  | { t: 'actionError'; text: string }
  | { t: 'bye' };

export const DEFAULT_RELAY_URL = 'wss://1vs1-relay.onrender.com';
export const RELAY_URL_STORAGE_KEY = '1vs1-relay-url';

/** Нормализация адреса релея: https://→wss://, http://→ws://, голый хост→wss://хост. */
export function normalizeRelayUrl(input: string): string {
  const trimmed = input.trim();
  if (!trimmed) {
    throw new Error('Введите адрес релей-сервера, например wss://1vs1-relay.onrender.com');
  }
  let candidate = trimmed;
  if (/^https:\/\//i.test(candidate)) candidate = `wss://${candidate.slice(8)}`;
  else if (/^http:\/\//i.test(candidate)) candidate = `ws://${candidate.slice(7)}`;
  else if (!/^wss?:\/\//i.test(candidate)) candidate = `wss://${candidate}`;
  candidate = candidate.replace(/\/+$/, '');
  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    throw new Error('Некорректный адрес сервера — проверьте запись, например wss://my-relay.onrender.com');
  }
  if (!parsed.hostname) {
    throw new Error('Некорректный адрес сервера: не указан хост');
  }
  return candidate;
}

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

/** Код комнаты: 6 символов без похожих букв (O/I) и единицы. */
export function generateRoomCode(): string {
  let code = '';
  for (let i = 0; i < 6; i++) {
    code += CODE_ALPHABET[Math.floor(Math.random() * CODE_ALPHABET.length)] as string;
  }
  return code;
}

/** Старт матча разрешён только соседним странам (суша или море через пролив). */
export function areAdjacentCountries(countries: CountryData[], aId: string, bId: string): boolean {
  const a = countries.find((c) => c.id === aId);
  if (!a) return false;
  return a.neighbors.includes(bId) || a.seaNeighbors.includes(bId);
}
