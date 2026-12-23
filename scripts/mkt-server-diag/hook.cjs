'use strict';
/**
 * E2E-MED-LOAD · registro DENTRO del proceso `next start` del E2E de medición `on`        · devops
 *
 * Lo carga scripts/measurement-e2e-run.sh con `NODE_OPTIONS=--require=…`. NODE_OPTIONS lo heredan
 * npx, `next build`, Playwright y el stub, pero el módulo solo se activa en `next start` (mira argv):
 * en los demás no instala nada. Solo OBSERVA: no responde, no cierra ni cambia tiempos de nada.
 * ⛔ Nunca registra cabeceras, cookies, cuerpos ni la query (solo si la había y si era `_rsc`). De las
 * rutas recorta los segmentos con forma de token (rutas.cjs).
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
  const dc = require('node:diagnostics_channel');
  const { monitorEventLoopDelay } = require('node:perf_hooks');
  const limpiaRuta = require('./rutas.cjs');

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
  const sinEntorno = informe && process.report.excludeEnv === true;
  escribe({ t: 'start', pid: process.pid, node: process.version, informe, sinEntorno });

  let sigConn = 0;
  let sigReq = 0;
  let abiertas = 0;
  const conexiones = new WeakMap();
  const vivas = new Set();
  // Contadores del kernel/libuv por socket: si llegan bytes que no acaban en una `req`, se ve aquí.
  const bytes = (socket) => ({ bytesRead: socket.bytesRead, bytesWritten: socket.bytesWritten });

  const conexion = (socket, server) => {
    let c = conexiones.get(socket);
    if (c) return c;
    c = { id: ++sigConn, reqs: 0, desde: Date.now(), ultimo: Date.now() };
    conexiones.set(socket, c);
    vivas.add(socket);
    escribe({ t: 'conn', c: c.id, puertoCliente: socket.remotePort, keepAliveMs: server.keepAliveTimeout });
    const nota = (t, extra) =>
      escribe({ t, c: c.id, reqs: c.reqs, ociosaMs: Date.now() - c.ultimo, ...extra });
    socket.on('end', () => nota('conn-fin-cliente'));
    socket.on('timeout', () => nota('conn-timeout'));
    socket.on('error', (e) => nota('conn-error', { code: e && e.code }));
    socket.on('close', (conError) => {
      vivas.delete(socket);
      // `bytesSinPeticion`: leídos después de la última petición registrada en este socket.
      nota('conn-cerrada', {
        conError,
        vidaMs: Date.now() - c.desde,
        ...bytes(socket),
        bytesSinPeticion: socket.bytesRead - (c.leidos || 0),
      });
    });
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
      p: limpiaRuta(url),
      q: corte >= 0,
      rsc: corte >= 0 && /[?&]_rsc=/.test(url),
      ...bytes(req.socket),
    });
    c.leidos = req.socket.bytesRead;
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

  salientes(dc, escribe, limpiaRuta);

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
    if (vivas.size) {
      escribe({
        t: 'sockets',
        vivos: [...vivas].map((s) => {
          const c = conexiones.get(s);
          return { c: c.id, puertoCliente: s.remotePort, reqs: c.reqs, ociosaMs: ahora - c.ultimo, ...bytes(s) };
        }),
      });
    }
    retardo.reset();
    previsto = ahora + 1000;
  }, 1000).unref();
}

/**
 * Peticiones SALIENTES de este proceso (la SSR que espera datos). Solo canales de diagnóstico: observar
 * no cambia nada. `fetch` (undici) y `http`/`https`. Se apunta destino, método, ruta, estado y duración.
 */
function salientes(dc, escribe, limpiaRuta) {
  let sig = 0;
  const vivas = new WeakMap();
  const abre = (req, via, destino, metodo, ruta) => {
    const s = { id: ++sig, t0: Date.now() };
    vivas.set(req, s);
    escribe({ t: 'sal-inicio', s: s.id, via, destino, m: metodo, p: limpiaRuta(String(ruta || '')) });
  };
  const nota = (req, t, extra) => {
    const s = vivas.get(req);
    if (!s) return;
    escribe({ t, s: s.id, ms: Date.now() - s.t0, ...extra });
    if (t === 'sal-fin' || t === 'sal-error') vivas.delete(req);
  };
  const codigo = (e) => (e && (e.code || (e.cause && e.cause.code) || e.name)) || 'desconocido';
  const escucha = (canal, fn) =>
    dc.subscribe(canal, (m) => {
      try {
        fn(m);
      } catch {
        /* observar, nunca romper */
      }
    });

  escucha('undici:request:create', ({ request }) =>
    abre(request, 'fetch', new URL(String(request.origin)).host, request.method, request.path),
  );
  escucha('undici:client:sendHeaders', ({ request }) => nota(request, 'sal-enviada'));
  escucha('undici:request:headers', ({ request, response }) =>
    nota(request, 'sal-cabeceras', { status: response.statusCode }),
  );
  escucha('undici:request:trailers', ({ request }) => nota(request, 'sal-fin', { completa: true }));
  escucha('undici:request:error', ({ request, error }) => nota(request, 'sal-error', { code: codigo(error) }));

  escucha('http.client.request.start', ({ request }) => {
    abre(request, 'http', String(request.getHeader('host') || request.host), request.method, request.path);
    // Solo `close`: escuchar `error` se tragaría un error que hoy tumbaría la petición.
    request.once('close', () => {
      const res = request.res;
      if (res && res.complete) nota(request, 'sal-fin', { completa: true });
      else nota(request, 'sal-error', { code: codigo(request.errored) });
    });
  });
  escucha('http.client.request.error', ({ request, error }) => nota(request, 'sal-error', { code: codigo(error) }));
  escucha('http.client.response.finish', ({ request, response }) =>
    nota(request, 'sal-cabeceras', { status: response.statusCode }),
  );
}
