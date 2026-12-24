/** Тонкий WebSocket-клиент к собственному релею (server/server.mjs). Без игровой логики. */

export interface WsLike {
  send(data: string): void;
  close(): void;
  onopen: (() => void) | null;
  onmessage: ((ev: { data: unknown }) => void) | null;
  onclose: ((ev?: { reason?: string }) => void) | null;
  onerror: (() => void) | null;
}

export type WsFactory = (url: string) => WsLike;

export interface RelayCallbacks {
  onOpen?(): void;
  onClose?(reason: string): void;
  onError?(text: string): void;
  onHosted?(): void;
  onJoined?(): void;
  onPeerJoined?(): void;
  onPeerLeft?(): void;
  onMessage?(data: unknown): void;
}

const CONNECT_TIMEOUT_MS = 12000;

export class RelayClient {
  private ws: WsLike | null = null;
  private queue: string[] = [];
  private open = false;
  private closedByUser = false;
  private timeoutId: ReturnType<typeof setTimeout> | undefined;

  constructor(
    private readonly cb: RelayCallbacks,
    private readonly wsFactory: WsFactory = (url) => new WebSocket(url) as unknown as WsLike,
  ) {}

  get isOpen(): boolean {
    return this.open;
  }

  connect(url: string): void {
    this.teardown();
    this.closedByUser = false;
    this.queue = [];
    let ws: WsLike;
    try {
      ws = this.wsFactory(url);
    } catch {
      this.cb.onError?.(`Не удалось открыть соединение с сервером ${url}. Проверьте адрес и интернет.`);
      return;
    }
    this.ws = ws;
    this.timeoutId = setTimeout(() => {
      if (!this.open) {
        this.cb.onError?.(
          `Таймаут подключения к серверу ${url} (12 с). Проверьте адрес и интернет. `
          + 'Бесплатный Render засыпает: первый заход может ждать до 60 секунд — попробуйте ещё раз. '
          + 'Локально сервер запускается командой npm run server.',
        );
        this.close();
      }
    }, CONNECT_TIMEOUT_MS);

    ws.onopen = () => {
      this.open = true;
      if (this.timeoutId !== undefined) clearTimeout(this.timeoutId);
      const pending = this.queue;
      this.queue = [];
      for (const m of pending) ws.send(m);
      this.cb.onOpen?.();
    };
    ws.onmessage = (ev) => this.handleRaw(ev.data);
    ws.onclose = (ev) => {
      this.open = false;
      if (this.timeoutId !== undefined) clearTimeout(this.timeoutId);
      if (!this.closedByUser) {
        this.cb.onClose?.(
          ev?.reason ? `Соединение с сервером закрыто: ${ev.reason}` : 'Соединение с сервером закрыто',
        );
      }
    };
    ws.onerror = () => {
      this.cb.onError?.(
        `Ошибка соединения с сервером ${url}. Проверьте адрес (wss://… для интернета, ws://… для локальной сети) и что сервер запущен.`,
      );
    };
  }

  /** Создать комнату с кодом, придуманным клиентом (сервер принимает {t:'host', code}). */
  host(code: string): void {
    this.sendRaw(JSON.stringify({ t: 'host', code: code.trim().toUpperCase() }));
  }

  join(code: string): void {
    this.sendRaw(JSON.stringify({ t: 'join', code: code.trim().toUpperCase() }));
  }

  /** Игровое сообщение пиру (NetMessage). */
  send(data: unknown): void {
    this.sendRaw(JSON.stringify({ t: 'msg', data }));
  }

  close(): void {
    this.closedByUser = true;
    this.teardown();
    this.queue = [];
  }

  private teardown(): void {
    if (this.timeoutId !== undefined) clearTimeout(this.timeoutId);
    this.timeoutId = undefined;
    this.open = false;
    const ws = this.ws;
    this.ws = null;
    try {
      ws?.close();
    } catch {
      /* уже закрыт */
    }
  }

  private sendRaw(s: string): void {
    if (this.open && this.ws) this.ws.send(s);
    else this.queue.push(s);
  }

  private handleRaw(data: unknown): void {
    if (typeof data !== 'string') return; // наш сервер шлёт только текст
    let parsed: unknown;
    try {
      parsed = JSON.parse(data);
    } catch {
      return;
    }
    if (!parsed || typeof parsed !== 'object') return;
    const msg = parsed as { t?: string; message?: string; data?: unknown };
    switch (msg.t) {
      case 'hosted':
        this.cb.onHosted?.();
        break;
      case 'joined':
        this.cb.onJoined?.();
        break;
      case 'guest-joined':
        this.cb.onPeerJoined?.();
        break;
      case 'peer-left':
        this.cb.onPeerLeft?.();
        break;
      case 'error':
        this.cb.onError?.(msg.message ?? 'Ошибка релея');
        break;
      case 'msg':
        this.cb.onMessage?.(msg.data);
        break;
      default:
        break;
    }
  }
}
