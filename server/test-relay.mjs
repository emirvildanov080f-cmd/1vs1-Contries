// Автотест релей-сервера: поднимает server.mjs и проверяет протокол
// двумя клиентами (хост + гость): ошибки, hosted/joined, релей в обе стороны, peer-left.
import { spawn } from 'node:child_process';
import WebSocket from 'ws';

const PORT = 8799;
const BASE = `ws://127.0.0.1:${PORT}`;
let failures = 0;

function check(name, cond) {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}`);
  if (!cond) failures += 1;
}

function connectClient() {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(BASE);
    const messages = [];
    const waiters = [];
    ws.on('message', (raw) => {
      const msg = JSON.parse(raw.toString());
      messages.push(msg);
      for (let i = waiters.length - 1; i >= 0; i--) {
        if (waiters[i].pred(msg)) {
          const w = waiters.splice(i, 1)[0];
          w.resolve(msg);
        }
      }
    });
    ws.on('error', reject);
    ws.on('open', () => resolve({
      ws,
      messages,
      send: (obj) => ws.send(JSON.stringify(obj)),
      waitFor: (pred, label) => new Promise((res, rej) => {
        const hit = messages.find(pred);
        if (hit) return res(hit);
        const timer = setTimeout(() => rej(new Error(`timeout: ${label}`)), 4000);
        waiters.push({ pred, resolve: (m) => { clearTimeout(timer); res(m); } });
      }),
      close: () => { try { ws.close(); } catch { /* noop */ } },
    }));
  });
}

async function waitHealth() {
  for (let i = 0; i < 50; i++) {
    try {
      const r = await fetch(`http://127.0.0.1:${PORT}/health`);
      if (r.ok) return true;
    } catch { /* ещё не поднялся */ }
    await new Promise((r) => setTimeout(r, 200));
  }
  return false;
}

const server = spawn('node', ['server.mjs'], {
  cwd: new URL('.', import.meta.url).pathname,
  env: { ...process.env, PORT: String(PORT) },
  stdio: ['ignore', 'pipe', 'pipe'],
});
let serverLog = '';
server.stdout.on('data', (d) => { serverLog += d.toString(); });
server.stderr.on('data', (d) => { serverLog += d.toString(); });

try {
  check('server starts and /health responds', await waitHealth());

  const earlyGuest = await connectClient();
  earlyGuest.send({ t: 'join', code: 'NOPE42' });
  const errMsg = await earlyGuest.waitFor((m) => m.t === 'error', 'join error');
  check('join unknown room -> error', /не найдена/i.test(errMsg.message ?? ''));
  earlyGuest.close();

  const host = await connectClient();
  host.send({ t: 'host', code: 'TEST42' });
  await host.waitFor((m) => m.t === 'hosted', 'hosted');
  check('host creates room', true);

  const guest = await connectClient();
  guest.send({ t: 'join', code: 'TEST42' });
  await guest.waitFor((m) => m.t === 'joined', 'joined');
  check('guest joins room', true);
  await host.waitFor((m) => m.t === 'guest-joined', 'guest-joined');
  check('host notified about guest', true);

  host.send({ t: 'msg', data: { type: 'lobby', guestCountryId: '616', guestName: 'Тест' } });
  const relay1 = await guest.waitFor((m) => m.t === 'msg' && m.data?.type === 'lobby', 'host->guest lobby');
  check('relay host->guest', relay1.data.guestCountryId === '616');

  guest.send({ t: 'msg', data: { type: 'pick', countryId: '276', name: 'Друг' } });
  const relay2 = await host.waitFor((m) => m.t === 'msg' && m.data?.type === 'pick', 'guest->host pick');
  check('relay guest->host', relay2.data.countryId === '276');

  const third = await connectClient();
  third.send({ t: 'join', code: 'TEST42' });
  const err2 = await third.waitFor((m) => m.t === 'error', 'third guest error');
  check('third player rejected', /уже есть второй игрок/i.test(err2.message ?? ''));
  third.close();

  guest.close();
  await host.waitFor((m) => m.t === 'peer-left', 'peer-left');
  check('host notified when guest leaves', true);
  host.close();
} catch (e) {
  failures += 1;
  console.log('FAIL  exception:', e instanceof Error ? e.message : e);
  console.log('--- server log ---\n', serverLog);
} finally {
  server.kill('SIGTERM');
}

console.log(failures === 0 ? '\nRELAY TEST: ALL PASS' : `\nRELAY TEST: ${failures} FAILURES`);
process.exit(failures === 0 ? 0 : 1);
