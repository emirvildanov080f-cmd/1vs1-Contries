// 1VS1 — Страны: релей-сервер онлайн-комнат (WebSocket). СПЕЦИАЛЬНЫЙ СЕРВЕРНЫЙ РЕЛИЗ.
//
// Тонкий сервер: держит комнаты по кодам и пересылает сообщения между хостом и гостем.
// Игровую логику считает ХОСТ (авторитетный клиент), сервер только ретранслирует JSON:
//   {t:'host'|'join', code}            — регистрация в комнате
//   {t:'msg', data}                   — игровое сообщение (NetMessage из src/net/session.ts)
//   {t:'guest-joined'} / {t:'peer-left'} / {t:'joined'} / {t:'error', message} — контроль
//
// Запуск локально:  cd server && npm install && npm start
// Проверка:         GET /health -> {"ok":true,"rooms":N,...}
// Деплой: см. SERVER.md в корне репозитория (Render free / Docker / VPS).
import http from 'node:http';
import { WebSocketServer, WebSocket } from 'ws';

const PORT = Number(process.env.PORT ?? 8787);
const HOST = '0.0.0.0';
const MAX_PAYLOAD = 256 * 1024;

/** @type {Map<string, {host: import('ws').WebSocket|null, guest: import('ws').WebSocket|null}>} */
const rooms = new Map();

const CODE_RE = /^[A-Z0-9]{4,12}$/i;

function normalizeCode(raw) {
  if (typeof raw !== 'string') return null;
  const code = raw.trim().toUpperCase();
  return CODE_RE.test(code) ? code : null;
}

function send(ws, obj) {
  if (ws && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(obj));
}

function log(...args) {
  console.log(new Date().toISOString(), ...args);
}

const httpServer = http.createServer((req, res) => {
  if (req.url === '/health' || req.url === '/') {
    res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ ok: true, service: '1vs1-relay', rooms: rooms.size, time: Date.now() }));
    return;
  }
  res.writeHead(404, { 'content-type': 'application/json' });
  res.end(JSON.stringify({ ok: false, error: 'not found' }));
});

const wss = new WebSocketServer({ server: httpServer, maxPayload: MAX_PAYLOAD });

wss.on('connection', (ws) => {
  let myCode = null;
  let myRole = null; // 'host' | 'guest'
  ws.isAlive = true;
  ws.on('pong', () => { ws.isAlive = true; });

  ws.on('message', (raw) => {
    let msg;
    try { msg = JSON.parse(raw.toString()); } catch { return; }
    if (!msg || typeof msg !== 'object') return;

    if (msg.t === 'host' || msg.t === 'join') {
      const code = normalizeCode(msg.code);
      if (!code) { send(ws, { t: 'error', message: 'Неверный код комнаты' }); return; }
      let room = rooms.get(code);
      if (msg.t === 'host') {
        if (room?.host && room.host.readyState === WebSocket.OPEN) {
          send(ws, { t: 'error', message: 'Комната уже создана на другом устройстве' });
          return;
        }
        if (!room) { room = { host: null, guest: null }; rooms.set(code, room); }
        room.host = ws; myCode = code; myRole = 'host';
        send(ws, { t: 'hosted' });
        log(`host room ${code}`);
        if (room.guest) send(ws, { t: 'guest-joined' });
      } else {
        if (!room?.host || room.host.readyState !== WebSocket.OPEN) {
          send(ws, { t: 'error', message: 'Комната не найдена: хост ещё не создал её или сервер перезапущен' });
          return;
        }
        if (room.guest && room.guest.readyState === WebSocket.OPEN) {
          send(ws, { t: 'error', message: 'В комнате уже есть второй игрок' });
          return;
        }
        room.guest = ws; myCode = code; myRole = 'guest';
        send(ws, { t: 'joined' });
        send(room.host, { t: 'guest-joined' });
        log(`guest joined room ${code}`);
      }
      return;
    }

    if (msg.t === 'msg' && myCode) {
      const room = rooms.get(myCode);
      const target = myRole === 'host' ? room?.guest : room?.host;
      if (target) send(target, { t: 'msg', data: msg.data });
    }
  });

  ws.on('close', () => {
    if (!myCode) return;
    const room = rooms.get(myCode);
    if (!room) return;
    if (myRole === 'host' && room.host === ws) {
      room.host = null;
      if (room.guest) {
        send(room.guest, { t: 'peer-left' });
        try { room.guest.close(); } catch { /* уже закрыт */ }
      }
      rooms.delete(myCode);
      log(`host left room ${myCode}`);
    } else if (myRole === 'guest' && room.guest === ws) {
      room.guest = null;
      if (room.host) send(room.host, { t: 'peer-left' });
      else rooms.delete(myCode);
      log(`guest left room ${myCode}`);
    }
  });

  ws.on('error', () => { /* close подберёт очистку */ });
});

// Keepalive: пингуем клиентов, мёртвых выкидываем
const pingTimer = setInterval(() => {
  for (const client of wss.clients) {
    if (client.isAlive === false) { client.terminate(); continue; }
    client.isAlive = false;
    try { client.ping(); } catch { /* закрылся между проверками */ }
  }
}, 25000);
wss.on('close', () => clearInterval(pingTimer));

httpServer.listen(PORT, HOST, () => {
  log(`1vs1 relay listening on ws://${HOST}:${PORT} (health: http://${HOST}:${PORT}/health)`);
});

// Корректное завершение (деплой-платформы шлют SIGTERM)
for (const sig of ['SIGTERM', 'SIGINT']) {
  process.on(sig, () => {
    log(`got ${sig}, shutting down`);
    clearInterval(pingTimer);
    wss.close(() => httpServer.close(() => process.exit(0)));
    setTimeout(() => process.exit(0), 3000).unref();
  });
}
