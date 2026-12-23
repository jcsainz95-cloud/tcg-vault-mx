'use strict';
/**
 * E2E-MED-LOAD · registro DENTRO del proceso `next start` del E2E de medición `on`        · devops
 *
 * Lo carga scripts/measurement-e2e-run.sh con `NODE_OPTIONS=--require=…`. NODE_OPTIONS lo heredan
 * npx, `next build`, Playwright y el stub, pero el módulo solo se activa en `next start` (mira argv):
 * en los demás no instala nada. Solo OBSERVA: no responde, no cierra ni cambia tiempos de nada.
 * ⛔ Nunca registra cabeceras, cookies, cuerpos ni la query (solo si la había y si era `_rsc`).
 */
const { isMainThread } = require('node:worker_threads');

const dir = process.env.MKT_DIAG_DIR;
const esObjetivo =
  isMainThread &&
  !!dir &&
  /[\\/](\.bin[\\/]next|next[\\/]dist[\\/]bin[\\/]next)$/.test(process.argv[1] || '') &&
  process.argv[2] === 'start';

if (esObjetivo) {
  try {
    instalar();
  } catch (err) {
    process.stderr.write(`[mkt-diag] no se pudo instalar el registro: ${err && err.message}\n`);
  }
}

function instalar() {
  const fs = require('node:fs');
  const path = require('node:path');
  const http = require('node:http');
  const { monitorEventLoopDelay } = require('node:perf_hooks');

  fs.mkdirSync(dir, { recursive: true });
  const fd = fs.openSync(path.join(dir, 'requests.ndjson'), 'a');
  const escribe = (o) => {
    try {
      fs.writeSync(fd, `${JSON.stringify({ at: new Date().toISOString(), ...o })}\n`);
    } catch {
      /* el registro nunca tumba al servidor */
    }
  };

  // Informe de diagnóstico de Node a petición (SIGUSR2). Sin entorno ni red, y a una carpeta CRUDA
  // que NO se sube: watch.cjs copia solo los campos de una lista blanca.
  let informe = false;
  const crudo = process.env.MKT_DIAG_RAW_DIR;
  if (crudo && process.report && 'excludeEnv' in process.report) {
    process.report.excludeEnv = true;
    if ('excludeNetwork' in process.report) process.report.excludeNetwork = true;
    process.report.directory = crudo;
    process.report.signal = 'SIGUSR2';
    process.report.reportOnSignal = true;
    informe = true;
  }
  escribe({ t: 'start', pid: process.pid, node: process.version, informe });

  let sigConn = 0;
  let sigReq = 0;
  let abiertas = 0;
  const conexiones = new WeakMap();

  const conexion = (socket, server) => {
    let c = conexiones.get(socket);
    if (c) return c;
    c = { id: ++sigConn, reqs: 0, desde: Date.now(), ultimo: Date.now() };
    conexiones.set(socket, c);
    escribe({ t: 'conn', c: c.id, puertoCliente: socket.remotePort, keepAliveMs: server.keepAliveTimeout });
    const nota = (t, extra) =>
      escribe({ t, c: c.id, reqs: c.reqs, ociosaMs: Date.now() - c.ultimo, ...extra });
    socket.on('end', () => nota('conn-fin-cliente'));
    socket.on('timeout', () => nota('conn-timeout'));
    socket.on('error', (e) => nota('conn-error', { code: e && e.code }));
    socket.on('close', (conError) =>
      nota('conn-cerrada', { conError, vidaMs: Date.now() - c.desde, bytesEscritos: socket.bytesWritten }),
    );
    return c;
  };

  const peticion = (server, req, res) => {
    const c = conexion(req.socket, server);
    const id = ++sigReq;
    const t0 = process.hrtime.bigint();
    const ms = () => Number((process.hrtime.bigint() - t0) / 1000000n);
    const url = String(req.url || '');
    const corte = url.indexOf('?');
    c.reqs += 1;
    c.ultimo = Date.now();
    abiertas += 1;
    escribe({
      t: 'req',
      id,
      c: c.id,
      n: c.reqs,
      m: req.method,
      p: corte < 0 ? url : url.slice(0, corte),
      q: corte >= 0,
      rsc: corte >= 0 && /[?&]_rsc=/.test(url),
    });
    const writeHead = res.writeHead;
    res.writeHead = function (...args) {
      const r = writeHead.apply(this, args);
      escribe({ t: 'cabeceras', id, status: this.statusCode, ms: ms() });
      return r;
    };
    res.once('finish', () => escribe({ t: 'fin', id, ms: ms() }));
    res.once('close', () => {
      abiertas -= 1;
      c.ultimo = Date.now();
      escribe({ t: 'cierre', id, ms: ms(), completa: res.writableFinished });
    });
  };

  const emit = http.Server.prototype.emit;
  http.Server.prototype.emit = function (evento, ...args) {
    try {
      if (evento === 'connection') conexion(args[0], this);
      else if (evento === 'request') peticion(this, args[0], args[1]);
      else if (evento === 'clientError') escribe({ t: 'clientError', code: args[0] && args[0].code });
    } catch {
      /* observar, nunca romper */
    }
    return emit.call(this, evento, ...args);
  };

  // Latido: `retrasoMs` = cuánto tarde llegó este tic; `maxMs` = peor retraso del bucle en el intervalo.
  const retardo = monitorEventLoopDelay({ resolution: 20 });
  retardo.enable();
  let previsto = Date.now() + 1000;
  let cpu = process.cpuUsage();
  setInterval(() => {
    const ahora = Date.now();
    const d = process.cpuUsage(cpu);
    cpu = process.cpuUsage();
    escribe({
      t: 'latido',
      retrasoMs: Math.max(0, ahora - previsto),
      maxMs: Math.round(retardo.max / 1e6),
      abiertas,
      cpuMs: Math.round((d.user + d.system) / 1000),
      rssMB: Math.round(process.memoryUsage.rss() / 1048576),
    });
    retardo.reset();
    previsto = ahora + 1000;
  }, 1000).unref();
}
