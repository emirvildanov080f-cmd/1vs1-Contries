import { describe, expect, it } from 'vitest';
import { RelayClient, type RelayCallbacks, type WsLike } from './relay';
import {
  areAdjacentCountries, generateRoomCode, normalizeRelayUrl,
} from './session';
import type { CountryData } from '../engine/types';

class FakeWs implements WsLike {
  static last: FakeWs | null = null;
  sent: string[] = [];
  onopen: (() => void) | null = null;
  onmessage: ((ev: { data: unknown }) => void) | null = null;
  onclose: ((ev?: { reason?: string }) => void) | null = null;
  onerror: (() => void) | null = null;

  constructor(readonly url: string) {
    FakeWs.last = this;
  }

  send(data: string): void {
    this.sent.push(data);
  }

  close(): void {
    this.onclose?.({});
  }

  open(): void {
    this.onopen?.();
  }

  receive(obj: unknown): void {
    this.onmessage?.({ data: JSON.stringify(obj) });
  }

  parsedSent(): unknown[] {
    return this.sent.map((s) => JSON.parse(s) as unknown);
  }
}

function makeClient() {
  const calls: Record<string, unknown[]> = {
    open: [], close: [], error: [], hosted: [], joined: [], peerJoined: [], peerLeft: [], message: [],
  };
  const cb: RelayCallbacks = {
    onOpen: () => calls.open?.push(true),
    onClose: (r) => calls.close?.push(r),
    onError: (t) => calls.error?.push(t),
    onHosted: () => calls.hosted?.push(true),
    onJoined: () => calls.joined?.push(true),
    onPeerJoined: () => calls.peerJoined?.push(true),
    onPeerLeft: () => calls.peerLeft?.push(true),
    onMessage: (d) => calls.message?.push(d),
  };
  const client = new RelayClient(cb, (url) => new FakeWs(url));
  return { client, calls, ws: () => FakeWs.last as FakeWs };
}

describe('normalizeRelayUrl', () => {
  it('converts https/http and bare hosts', () => {
    expect(normalizeRelayUrl('https://1vs1-relay.onrender.com/')).toBe('wss://1vs1-relay.onrender.com');
    expect(normalizeRelayUrl('http://192.168.1.5:8787/')).toBe('ws://192.168.1.5:8787');
    expect(normalizeRelayUrl('  my-relay.example.org  ')).toBe('wss://my-relay.example.org');
    expect(normalizeRelayUrl('ws://localhost:8787')).toBe('ws://localhost:8787');
  });

  it('rejects empty and malformed addresses with a human text', () => {
    expect(() => normalizeRelayUrl('   ')).toThrowError(/Введите адрес/);
    expect(() => normalizeRelayUrl('://плохой адрес')).toThrowError(/Некорректный адрес/);
  });
});

describe('generateRoomCode', () => {
  it('makes 6-char codes from the safe alphabet', () => {
    for (let i = 0; i < 100; i++) {
      const code = generateRoomCode();
      expect(code).toMatch(/^[A-HJ-NP-Z2-9]{6}$/);
    }
  });
});

describe('RelayClient', () => {
  it('queues host() before open and flushes on open; hosted callback fires', () => {
    const { client, calls, ws } = makeClient();
    client.connect('wss://relay.example');
    client.host('abc123');
    expect(ws().sent).toEqual([]);
    ws().open();
    expect(ws().parsedSent()).toEqual([{ t: 'host', code: 'ABC123' }]);
    ws().receive({ t: 'hosted' });
    expect(calls.hosted).toHaveLength(1);
    expect(calls.open).toHaveLength(1);
    client.close();
  });

  it('join sends code, joined/guest-joined callbacks fire', () => {
    const { client, calls, ws } = makeClient();
    client.connect('wss://relay.example');
    ws().open();
    client.join(' code7 ');
    expect(ws().parsedSent()).toEqual([{ t: 'join', code: 'CODE7' }]);
    ws().receive({ t: 'joined' });
    ws().receive({ t: 'guest-joined' });
    expect(calls.joined).toHaveLength(1);
    expect(calls.peerJoined).toHaveLength(1);
    client.close();
  });

  it('send wraps payload into msg envelope and inbound msg is unwrapped', () => {
    const { client, calls, ws } = makeClient();
    client.connect('wss://relay.example');
    ws().open();
    client.send({ t: 'hello', countryId: '276' });
    expect(ws().parsedSent()).toEqual([{ t: 'msg', data: { t: 'hello', countryId: '276' } }]);
    ws().receive({ t: 'msg', data: { t: 'snapshot', n: 1 } });
    expect(calls.message).toEqual([{ t: 'snapshot', n: 1 }]);
    client.close();
  });

  it('server error and peer-left are surfaced; user close does not fire onClose', () => {
    const { client, calls, ws } = makeClient();
    client.connect('wss://relay.example');
    ws().open();
    ws().receive({ t: 'error', message: 'Комната не найдена' });
    expect(calls.error).toEqual(['Комната не найдена']);
    ws().receive({ t: 'peer-left' });
    expect(calls.peerLeft).toHaveLength(1);
    client.close();
    expect(calls.close).toHaveLength(0);
  });

  it('unexpected socket close fires onClose with a reason', () => {
    const { client, calls, ws } = makeClient();
    client.connect('wss://relay.example');
    ws().open();
    ws().onclose?.({ reason: 'gone away' });
    expect(calls.close).toEqual(['Соединение с сервером закрыто: gone away']);
    client.close();
  });
});

describe('areAdjacentCountries', () => {
  const countries: CountryData[] = [
    { id: 'a', name: 'A', nameRu: 'А', path: '', capital: { x: 0, y: 0 }, neighbors: ['b'], seaNeighbors: ['g'] },
    { id: 'b', name: 'B', nameRu: 'Б', path: '', capital: { x: 1, y: 0 }, neighbors: ['a'], seaNeighbors: [] },
    { id: 'g', name: 'G', nameRu: 'Г', path: '', capital: { x: 0, y: 1 }, neighbors: [], seaNeighbors: ['a'] },
  ];

  it('accepts land and sea neighbours, rejects others', () => {
    expect(areAdjacentCountries(countries, 'a', 'b')).toBe(true);
    expect(areAdjacentCountries(countries, 'a', 'g')).toBe(true);
    expect(areAdjacentCountries(countries, 'b', 'g')).toBe(false);
    expect(areAdjacentCountries(countries, 'missing', 'b')).toBe(false);
  });
});
