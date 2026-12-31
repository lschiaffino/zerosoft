/**
 * Crew: el portero de la vista previa adentro de la VM. Texto puro (lo prueba tests/unit/crew-preview.test.ts).
 *
 * Vercel Sandbox publica un puerto de la VM en una dirección *.vercel.run que no pide nada para entrar. Por eso el
 * puerto publicado nunca es el del dev server: es el de este portero, un proxy chico de Node que solo deja pasar
 * pedidos con la clave de la VM en el header x-zs-gate (que solo conoce el servidor de zerosoft, lib/crew/preview-auth.ts)
 * y los manda al dev server en localhost. Sin la clave responde 404 y nada más, así la dirección de la VM no
 * muestra nada aunque alguien la consiga.
 *
 * - El dev server ve Host y Origin de localhost (como si lo abrieras en tu máquina): no hace falta --host 0.0.0.0 ni
 *   permitir otros hosts en Vite.
 * - Pasa WebSockets (el HMR de Vite y Next) tal cual.
 * - GET /__zs_gate/status (con la clave) dice a qué puerto apunta.
 * - Sus respuestas llevan x-zs-gate (1, o down si el dev server no contesta), para distinguirlas de las de la
 *   plataforma cuando el portero no corre (la VM se detuvo y volvió).
 */
import { CREW_DIR } from './runner-scripts';

export const GATE_SCRIPT_PATH = `${CREW_DIR}/preview-gate.cjs`;
export const GATE_PORT_FILE = `${CREW_DIR}/preview-port`;
export const GATE_PID_FILE = `${CREW_DIR}/preview-gate.pid`;

export const GATE_SCRIPT = `'use strict';
const http = require('http');
const net = require('net');
const crypto = require('crypto');
const fs = require('fs');
const KEY = Buffer.from(process.env.CREW_GATE_KEY || '');
const PORT = Number(process.env.CREW_GATE_PORT);
const TARGET = Number(process.env.CREW_GATE_TARGET);
delete process.env.CREW_GATE_KEY;
if (KEY.length < 32 || !PORT || !TARGET) process.exit(2);
const HOP = ['connection', 'keep-alive', 'proxy-connection', 'te', 'trailer', 'transfer-encoding', 'x-zs-gate'];
function allowed(req) {
  const k = req.headers['x-zs-gate'];
  if (typeof k !== 'string') return false;
  const got = Buffer.from(k);
  return got.length === KEY.length && crypto.timingSafeEqual(got, KEY);
}
function headers(req, upgrade) {
  const h = {};
  for (const [k, v] of Object.entries(req.headers)) if (!HOP.includes(k)) h[k] = v;
  h.host = 'localhost:' + TARGET;
  if (h.origin) h.origin = 'http://localhost:' + TARGET;
  if (upgrade) { h.connection = 'Upgrade'; h.upgrade = req.headers.upgrade; }
  return h;
}
const server = http.createServer((req, res) => {
  if (!allowed(req)) { res.writeHead(404, { 'content-length': '0' }); return res.end(); }
  if (req.url === '/__zs_gate/status') {
    res.writeHead(200, { 'content-type': 'application/json', 'x-zs-gate': '1', 'cache-control': 'no-store' });
    return res.end(JSON.stringify({ target: TARGET }));
  }
  const up = http.request({ host: 'localhost', port: TARGET, method: req.method, path: req.url, headers: headers(req, false) }, (r) => {
    const h = Object.assign({}, r.headers, { 'x-zs-gate': '1' });
    res.writeHead(r.statusCode || 502, h);
    r.pipe(res);
  });
  up.on('error', () => {
    if (!res.headersSent) res.writeHead(502, { 'x-zs-gate': 'down', 'content-type': 'text/plain', 'cache-control': 'no-store' });
    res.end();
  });
  req.pipe(up);
});
server.on('upgrade', (req, sock, head) => {
  if (!allowed(req)) return sock.destroy();
  const up = net.connect({ host: 'localhost', port: TARGET }, () => {
    let out = req.method + ' ' + req.url + ' HTTP/1.1\\r\\n';
    for (const [k, v] of Object.entries(headers(req, true))) for (const one of [].concat(v)) out += k + ': ' + one + '\\r\\n';
    up.write(out + '\\r\\n');
    if (head && head.length) up.write(head);
    sock.pipe(up);
    up.pipe(sock);
  });
  up.on('error', () => sock.destroy());
  sock.on('error', () => up.destroy());
});
let tries = 0;
server.on('error', (e) => {
  if (e && e.code === 'EADDRINUSE' && tries++ < 25) return setTimeout(() => server.listen(PORT, '0.0.0.0'), 200);
  process.exit(1);
});
server.listen(PORT, '0.0.0.0', () => { try { fs.writeFileSync(${JSON.stringify(GATE_PID_FILE)}, String(process.pid)); } catch {} });
`;

/** Para el portero que hubiera (por su pid) y, con puerto, guarda el puerto elegido. Sale 0 siempre. */
export function gateStopScript(): string {
  return `set -u
if [ -f ${GATE_PID_FILE} ]; then kill "$(cat ${GATE_PID_FILE})" 2>/dev/null || true; rm -f ${GATE_PID_FILE}; fi
exit 0
`;
}
