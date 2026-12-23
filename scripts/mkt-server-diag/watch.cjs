'use strict';
/**
 * E2E-MED-LOAD · vigilante externo del `next start` del E2E de medición `on`              · devops
 *
 * Por qué vive fuera y corre DURANTE la prueba: Playwright mata el servidor al salir, así que un
 * volcado «cuando el paso ya falló» no vería nada. Lee el registro de hook.cjs y, si ve un atasco,
 * toma una foto (ss, /proc, informe de Node). El paso que termina verde borra todo sin subirlo.
 * Disparos: petición abierta > ABIERTA_S · latido parado > LATIDO_S · silencio > SILENCIO_S.
 * ⛔ No lee cmdline ni environ de ningún proceso.
 *
 *     node watch.cjs <carpeta que se sube> <carpeta cruda> <puerto> [más puertos para `ss`…]
 */
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const [dir, crudo, ...puertos] = process.argv.slice(2);
const de = new Set(puertos.map(Number));
const num = (v, d) => (Number(v) > 0 ? Number(v) : d);
const ABIERTA_S = num(process.env.MKT_DIAG_STALL_OPEN_S, 20);
const LATIDO_S = num(process.env.MKT_DIAG_STALL_HB_S, 10);
const SILENCIO_S = num(process.env.MKT_DIAG_STALL_SILENCE_S, 20);
const ENTRE_FOTOS_S = num(process.env.MKT_DIAG_COOLDOWN_S, 15);
const MAX_FOTOS = 8;

const log = path.join(dir, 'requests.ndjson');
const abiertas = new Map();
const salientes = new Map();
let vivos = null;
let leido = 0;
let resto = '';
let pid = null;
let informe = false;
let ultimoLatido = 0;
let ultimaPeticion = 0;
let ultimaFoto = 0;
let fotos = 0;
let ocupado = false;

function leeRegistro() {
  let tam;
  try {
    tam = fs.statSync(log).size;
  } catch {
    return;
  }
  if (tam <= leido) return;
  const buf = Buffer.alloc(tam - leido);
  const fd = fs.openSync(log, 'r');
  fs.readSync(fd, buf, 0, buf.length, leido);
  fs.closeSync(fd);
  leido = tam;
  const lineas = (resto + buf.toString('utf8')).split('\n');
  resto = lineas.pop();
  for (const l of lineas) {
    let o;
    try {
      o = JSON.parse(l);
    } catch {
      continue;
    }
    const t = Date.parse(o.at);
    if (o.t === 'start') {
      pid = o.pid;
      informe = o.informe === true;
      ultimoLatido = t;
      abiertas.clear();
      salientes.clear();
    } else if (o.t === 'latido') ultimoLatido = t;
    else if (o.t === 'req') {
      ultimaPeticion = t;
      abiertas.set(o.id, { id: o.id, c: o.c, m: o.m, p: o.p, desde: o.at });
    } else if (o.t === 'cierre') abiertas.delete(o.id);
    else if (o.t === 'sockets') vivos = { at: o.at, vivos: o.vivos };
    else if (o.t === 'sal-inicio') salientes.set(o.s, { s: o.s, via: o.via, destino: o.destino, m: o.m, p: o.p, desde: o.at });
    else if (o.t === 'sal-enviada' && salientes.has(o.s)) salientes.get(o.s).enviada = true;
    else if (o.t === 'sal-cabeceras' && salientes.has(o.s)) salientes.get(o.s).status = o.status;
    else if (o.t === 'sal-fin' || o.t === 'sal-error') salientes.delete(o.s);
  }
}

const lee = (f) => {
  try {
    return fs.readFileSync(f, 'utf8').trim();
  } catch {
    return null;
  }
};
const lineasDe = (f, re) => (lee(f) || '').split('\n').filter((l) => re.test(l));
const duerme = (ms) => new Promise((r) => setTimeout(r, ms));

/** utime+stime en ticks (USER_HZ=100) y estado, de un /proc/…/stat. */
function stat(f) {
  const s = lee(f);
  if (!s) return null;
  const campos = s.slice(s.lastIndexOf(')') + 2).split(' ');
  return {
    nombre: s.slice(s.indexOf('(') + 1, s.lastIndexOf(')')),
    estado: campos[0],
    ticks: Number(campos[11]) + Number(campos[12]),
  };
}

async function proceso() {
  if (!pid) return { pid: null, nota: 'el registro no trae el arranque del servidor' };
  const antes = stat(`/proc/${pid}/stat`);
  if (!antes) return { pid, nota: 'el proceso del servidor ya no existe' };
  await duerme(500);
  const despues = stat(`/proc/${pid}/stat`) || antes;
  let hilos = [];
  try {
    hilos = fs.readdirSync(`/proc/${pid}/task`).map((tid) => {
      const s = stat(`/proc/${pid}/task/${tid}/stat`) || {};
      return { tid, nombre: s.nombre, estado: s.estado, ticks: s.ticks, wchan: lee(`/proc/${pid}/task/${tid}/wchan`) };
    });
  } catch {
    /* murió entre medias */
  }
  return {
    pid,
    estado: despues.estado,
    cpuPct: (despues.ticks - antes.ticks) * 2,
    status: lineasDe(`/proc/${pid}/status`, /^(State|VmRSS|VmSize|VmSwap|Threads|SigCgt|voluntary_ctxt|nonvoluntary_ctxt)/),
    hilos,
  };
}

/** Sin `ss` (p. ej. en un contenedor): lo mismo desde /proc/net, sin nombres de proceso. */
function procNet() {
  const estados = { '01': 'ESTAB', '02': 'SYN-SENT', '03': 'SYN-RECV', '04': 'FIN-WAIT-1', '05': 'FIN-WAIT-2', '06': 'TIME-WAIT', '08': 'CLOSE-WAIT', '09': 'LAST-ACK', '0A': 'LISTEN', '0B': 'CLOSING' };
  const salida = ['(sin ss) estado recv-q send-q puerto-local puerto-remoto'];
  for (const f of ['/proc/net/tcp', '/proc/net/tcp6']) {
    for (const l of (lee(f) || '').split('\n').slice(1)) {
      const c = l.trim().split(/\s+/);
      if (c.length < 5) continue;
      const [local, remoto] = [c[1], c[2]].map((x) => parseInt(x.split(':')[1], 16));
      if (!de.has(local) && !de.has(remoto)) continue;
      const [tx, rx] = c[4].split(':').map((x) => parseInt(x, 16));
      salida.push(`${estados[c[3]] || c[3]} ${rx} ${tx} :${local} :${remoto}`);
    }
  }
  return salida;
}

function sockets() {
  const delPuerto = new RegExp(`:(${[...de].join('|')})(\\s|$)`);
  // Con `-i -O` cada socket trae en su línea los bytes recibidos/enviados según el kernel.
  for (const args of [['-tanpoiO'], ['-tanpo']]) {
    try {
      const salida = execFileSync('ss', args, { encoding: 'utf8', timeout: 5000 }).split('\n');
      return [salida[0], ...salida.filter((l) => delPuerto.test(l))];
    } catch {
      /* `ss` sin esa opción, o sin `ss` */
    }
  }
  return procNet();
}

/** Lista blanca: del informe de Node solo sale esto (nunca entorno, línea de comandos ni red). */
function filtra(r) {
  const toma = (o, claves) =>
    o ? Object.fromEntries(claves.filter((k) => k in o).map((k) => [k, o[k]])) : undefined;
  return {
    header: toma(r.header, ['event', 'trigger', 'dumpEventTime', 'dumpEventTimeStamp', 'processId', 'nodejsVersion', 'platform']),
    javascriptStack: toma(r.javascriptStack, ['message', 'stack']),
    nativeStack: r.nativeStack,
    javascriptHeap: toma(r.javascriptHeap, ['totalMemory', 'usedMemory', 'availableMemory', 'memoryLimit']),
    resourceUsage: r.resourceUsage,
    uvthreadResourceUsage: r.uvthreadResourceUsage,
    libuv: (r.libuv || []).map((h) =>
      toma(h, ['type', 'is_active', 'is_referenced', 'fd', 'localEndpoint', 'remoteEndpoint', 'sendQueueSize',
        'recvQueueSize', 'writeQueueSize', 'readable', 'writable', 'firesInMsFromNow', 'expired', 'repeat', 'loopIdleTimeSeconds']),
    ),
  };
}

async function informeNode(n) {
  if (!pid || !informe) return 'sin informe: el servidor no lo ofrece';
  // SIGUSR2 MATA a un proceso que no lo atienda: se comprueba la máscara antes de mandarlo.
  const mascara = lineasDe(`/proc/${pid}/status`, /^SigCgt/)[0];
  if (!mascara || !(BigInt(`0x${mascara.split(/\s+/)[1]}`) & (1n << 11n))) return 'sin informe: proceso ausente o sin manejador';
  const antes = new Set(fs.readdirSync(crudo));
  process.kill(pid, 'SIGUSR2');
  for (let i = 0; i < 30; i += 1) {
    await duerme(100);
    for (const f of fs.readdirSync(crudo).filter((x) => !antes.has(x))) {
      let r;
      try {
        r = JSON.parse(fs.readFileSync(path.join(crudo, f), 'utf8'));
      } catch {
        continue; // a medio escribir
      }
      const nombre = `snapshot-${n}-node-report.json`;
      fs.writeFileSync(path.join(dir, nombre), JSON.stringify(filtra(r), null, 1));
      fs.rmSync(path.join(crudo, f), { force: true });
      return nombre;
    }
  }
  return 'sin informe: el proceso no respondió en 3 s (¿detenido o congelado?)';
}

async function foto(motivos) {
  const n = String((fotos += 1)).padStart(2, '0');
  const datos = {
    at: new Date().toISOString(),
    motivos,
    peticionesAbiertas: [...abiertas.values()],
    salientesAbiertas: [...salientes.values()],
    socketsDelServidor: vivos,
    loadavg: lee('/proc/loadavg'),
    presion: Object.fromEntries(['cpu', 'memory', 'io'].map((k) => [k, lee(`/proc/pressure/${k}`)])),
    memoria: lineasDe('/proc/meminfo', /^(MemTotal|MemFree|MemAvailable|SwapTotal|SwapFree)/),
    servidor: await proceso(),
    ss: sockets(),
  };
  datos.informeNode = await informeNode(n);
  fs.writeFileSync(path.join(dir, `snapshot-${n}.json`), JSON.stringify(datos, null, 1));
  process.stdout.write(`[mkt-diag] foto ${n}: ${motivos.join(' · ')}\n`);
}

async function tic() {
  if (ocupado) return;
  ocupado = true;
  try {
    leeRegistro();
    const ahora = Date.now();
    const motivos = [];
    if (pid) {
      const viejas = [...abiertas.values()].filter((r) => ahora - Date.parse(r.desde) > ABIERTA_S * 1000);
      if (viejas.length) motivos.push(`${viejas.length} petición(es) abierta(s) > ${ABIERTA_S} s`);
      const fuera = [...salientes.values()].filter((r) => ahora - Date.parse(r.desde) > ABIERTA_S * 1000);
      if (fuera.length) motivos.push(`${fuera.length} saliente(s) sin terminar > ${ABIERTA_S} s`);
      if (ahora - ultimoLatido > LATIDO_S * 1000) motivos.push(`latido parado > ${LATIDO_S} s`);
      if (ultimaPeticion && ahora - ultimaPeticion > SILENCIO_S * 1000) motivos.push(`sin peticiones nuevas > ${SILENCIO_S} s`);
    }
    if (motivos.length && fotos < MAX_FOTOS && ahora - ultimaFoto > ENTRE_FOTOS_S * 1000) {
      ultimaFoto = ahora;
      await foto(motivos);
    }
  } catch (e) {
    process.stderr.write(`[mkt-diag] vigilante: ${e.message}\n`);
  } finally {
    ocupado = false;
  }
}

setInterval(tic, 500);
