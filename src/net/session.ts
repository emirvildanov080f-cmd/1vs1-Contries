import { Peer, type DataConnection } from 'peerjs';
import type { GameEvent, GameState, PlayerAction } from '../engine/types';

export const HOST_PLAYER_ID = 'human-host';
export const GUEST_PLAYER_ID = 'human-guest';

export interface LobbyInfo {
  guestCountryId: string | null;
  guestName: string;
}

export interface SessionCallbacks {
  onLobby(info: LobbyInfo): void;
  onStart(state: GameState): void;
  onSnapshot(state: GameState): void;
  onEvents(events: GameEvent[]): void;
  onAction(action: PlayerAction): void;
  onActionError(message: string): void;
  onPeerGone(): void;
  onError(message: string): void;
}

export type NetMessage =
  | { type: 'hello'; name: string }
  | { type: 'pick'; countryId: string; name: string }
  | { type: 'lobby'; guestCountryId: string | null; guestName: string }
  | { type: 'start'; state: GameState }
  | { type: 'state'; state: GameState }
  | { type: 'events'; events: GameEvent[] }
  | { type: 'action'; action: PlayerAction }
  | { type: 'error'; message: string }
  | { type: 'bye' };

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null;
}

function parseMessage(data: unknown): NetMessage | null {
  if (!isRecord(data) || typeof data.type !== 'string') return null;
  const t = data.type;
  switch (t) {
    case 'hello': return { type: 'hello', name: String(data.name ?? '') };
    case 'pick': return typeof data.countryId === 'string'
      ? { type: 'pick', countryId: data.countryId, name: String(data.name ?? '') } : null;
    case 'lobby': return {
      type: 'lobby',
      guestCountryId: typeof data.guestCountryId === 'string' ? data.guestCountryId : null,
      guestName: String(data.guestName ?? ''),
    };
    case 'start': return isRecord(data.state) ? { type: 'start', state: data.state as unknown as GameState } : null;
    case 'state': return isRecord(data.state) ? { type: 'state', state: data.state as unknown as GameState } : null;
    case 'events': return Array.isArray(data.events)
      ? { type: 'events', events: data.events as GameEvent[] } : null;
    case 'action': return isRecord(data.action)
      ? { type: 'action', action: data.action as PlayerAction } : null;
    case 'error': return { type: 'error', message: String(data.message ?? 'Ошибка') };
    case 'bye': return { type: 'bye' };
    default: return null;
  }
}

export function peerIdForRoom(code: string): string {
  return `pwr1vs1-${code.toLowerCase()}`;
}

export function randomRoomCode(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 6; i++) code += alphabet[Math.floor(Math.random() * alphabet.length)];
  return code;
}

function waitOpen(peer: Peer, timeoutMs: number): Promise<void> {
  return new Promise((resolve, reject) => {
    const timer = window.setTimeout(() => reject(new Error('Не удалось подключиться к серверу комнат PeerJS. Проверьте интернет.')), timeoutMs);
    peer.on('open', () => { window.clearTimeout(timer); resolve(); });
    peer.on('error', (err: Error & { type?: string }) => {
      window.clearTimeout(timer);
      reject(new Error(err.message || 'Ошибка PeerJS'));
    });
  });
}

export class RoomSession {
  readonly role: 'host' | 'guest';
  private readonly peer: Peer;
  private conn: DataConnection | null = null;
  private readonly cb: SessionCallbacks;
  private lobby: LobbyInfo = { guestCountryId: null, guestName: '' };
  private destroyed = false;
  private outbox: NetMessage[] = [];

  private constructor(role: 'host' | 'guest', peer: Peer, cb: SessionCallbacks) {
    this.role = role;
    this.peer = peer;
    this.cb = cb;
  }

  static async createHost(code: string, cb: SessionCallbacks): Promise<RoomSession> {
    const peer = new Peer(peerIdForRoom(code));
    const session = new RoomSession('host', peer, cb);
    peer.on('connection', (conn: DataConnection) => {
      session.attach(conn);
    });
    peer.on('error', (err: Error & { type?: string }) => {
      if (!session.destroyed) cb.onError(`Комната: ${err.message || 'ошибка соединения'}`);
    });
    await waitOpen(peer, 15000);
    return session;
  }

  static async createGuest(code: string, cb: SessionCallbacks): Promise<RoomSession> {
    const peer = new Peer();
    const session = new RoomSession('guest', peer, cb);
    peer.on('error', (err: Error & { type?: string }) => {
      if (!session.destroyed) cb.onError(`Подключение: ${err.message || 'ошибка соединения'}`);
    });
    await waitOpen(peer, 15000);
    const conn = peer.connect(peerIdForRoom(code), { reliable: true });
    session.attach(conn);
    return session;
  }

  private attach(conn: DataConnection): void {
    this.conn = conn;
    conn.on('open', () => {
      if (this.role === 'guest') this.send({ type: 'hello', name: '' });
      const queued = this.outbox;
      this.outbox = [];
      for (const m of queued) this.send(m);
    });
    conn.on('data', (data: unknown) => {
      const msg = parseMessage(data);
      if (msg) this.handle(msg);
    });
    conn.on('close', () => {
      if (!this.destroyed) this.cb.onPeerGone();
    });
    conn.on('error', (err: Error) => {
      if (!this.destroyed) this.cb.onError(`Соединение: ${err.message}`);
    });
  }

  private handle(msg: NetMessage): void {
    if (this.role === 'host') {
      switch (msg.type) {
        case 'hello':
          this.lobby = { ...this.lobby, guestName: msg.name || this.lobby.guestName };
          this.pushLobby();
          break;
        case 'pick':
          this.lobby = { guestCountryId: msg.countryId, guestName: msg.name };
          this.pushLobby();
          break;
        case 'action':
          this.cb.onAction(msg.action);
          break;
        default:
          break;
      }
      return;
    }
    switch (msg.type) {
      case 'lobby':
        this.lobby = { guestCountryId: msg.guestCountryId, guestName: msg.guestName };
        this.cb.onLobby(this.lobby);
        break;
      case 'start':
        this.cb.onStart(msg.state);
        break;
      case 'state':
        this.cb.onSnapshot(msg.state);
        break;
      case 'events':
        this.cb.onEvents(msg.events);
        break;
      case 'error':
        this.cb.onActionError(msg.message);
        break;
      case 'bye':
        this.cb.onPeerGone();
        break;
      default:
        break;
    }
  }

  private pushLobby(): void {
    this.cb.onLobby(this.lobby);
    this.send({ type: 'lobby', guestCountryId: this.lobby.guestCountryId, guestName: this.lobby.guestName });
  }

  private send(msg: NetMessage): void {
    if (this.conn?.open) this.conn.send(msg);
    else if (this.outbox.length < 80) this.outbox.push(msg);
  }

  /** Гость выбирает страну в лобби. */
  guestPick(countryId: string, name: string): void {
    if (this.role === 'guest') this.send({ type: 'pick', countryId, name });
  }

  /** Хост запускает матч и раздаёт стартовое состояние. */
  startMatch(state: GameState): void {
    if (this.role === 'host') this.send({ type: 'start', state });
  }

  sendSnapshot(state: GameState): void {
    if (this.role === 'host') this.send({ type: 'state', state });
  }

  sendEvents(events: GameEvent[]): void {
    if (this.role === 'host' && events.length) this.send({ type: 'events', events });
  }

  sendActionError(message: string): void {
    if (this.role === 'host') this.send({ type: 'error', message });
  }

  guestSendAction(action: PlayerAction): void {
    if (this.role === 'guest') this.send({ type: 'action', action });
  }

  destroy(): void {
    this.destroyed = true;
    try { this.send({ type: 'bye' }); } catch { /* соединение уже закрыто */ }
    this.conn?.close();
    this.peer.destroy();
  }
}
