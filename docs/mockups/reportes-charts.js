/* Maquetas §REPORTES digeribles: datos DE EJEMPLO (no son cifras de la tienda) y dibujo de gráficas en SVG/HTML.
   Forma de los datos = lo que ya entrega el contrato (API_CONTRACT_REPORTES §2, §3, §3b; /admin/reports/sales). */
const INK = '#1a1a18', MUTED = '#6e695e', G2 = '#a8a294', G3 = '#d8d2c2', RED = '#b31217', WARM = '#9a6c57', RULE = 'rgba(26,26,24,.16)';
const MONO = 'JBM,ui-monospace,monospace';
const money = (n) => (n < 0 ? '−' : '') + '$' + Math.abs(Math.round(n)).toLocaleString('en-US');
const kmoney = (n) => (n < 0 ? '−' : '') + '$' + Math.abs(n / 1000).toLocaleString('en-US', { maximumFractionDigits: 0 }) + ' k';
const pct = (x) => (x < 0 ? '−' : '') + Math.abs(x).toFixed(1) + ' %';
const mobile = () => window.innerWidth <= 700;

const D = {
  // Diciembre a la fecha (1–10 dic 2026) contra el mismo tramo de noviembre. EJEMPLO.
  days: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10],
  cur: [14200, 12800, 16900, 21500, 31400, 33800, 15600, 17300, 18900, 21600],
  prev: [26000, 13100, 12400, 14000, 15200, 19800, 29500, 27900, 11600, 11800],
  lines: [
    { k: 'Cartas sueltas', net: 66400, contrib: 23520, prevContrib: 22170, margin: 40.0, color: INK },
    { k: 'Sellado', net: 90000, contrib: 10160, prevContrib: 10670, margin: 17.0, color: WARM },
    { k: 'Graduadas', net: 38300, contrib: 8615, prevContrib: 7905, margin: 25.0, color: MUTED },
    { k: 'Accesorios', net: 9300, contrib: 3640, prevContrib: 3560, margin: 45.0, color: G3 },
    { k: 'Sin línea', net: 0, contrib: -735, prevContrib: -405, margin: null, color: G2 },
  ],
  bridge: [
    ['Ventas brutas', 216400, 't'], ['Descuentos', -8000, 'd'], ['Reembolsos', -4400, 'd'],
    ['Ventas netas', 204000, 't'], ['Costo de lo vendido', -148380, 'd'],
    ['Ganancia bruta', 55620, 't'], ['Comisión de pago', -7500, 'd'], ['Envíos (resultado)', -2920, 'd'],
    ['Resultado antes de gastos fijos', 45200, 't final'],
  ],
  months: [
    { m: 'jun', net: 298000, res: 66000, mg: 28.4 }, { m: 'jul', net: 342000, res: 78000, mg: 29.0 },
    { m: 'ago', net: 365000, res: 85000, mg: 29.6 }, { m: 'sep', net: 331000, res: 71000, mg: 28.1 },
    { m: 'oct', net: 412000, res: 95000, mg: 29.3 }, { m: 'nov', net: 468000, res: 104000, mg: 28.6 },
    { m: 'dic*', net: 204000, res: 45200, mg: 27.3, partial: true },
  ],
  netByLine: { // miles, por mes (jun…dic*)
    'Cartas sueltas': [104, 118, 126, 120, 136, 150, 66.4], Sellado: [120, 140, 150, 128, 178, 212, 90],
    Graduadas: [60, 68, 72, 68, 80, 86, 38.3], Accesorios: [14, 16, 17, 15, 18, 20, 9.3],
  },
  resByLine: {
    'Cartas sueltas': [34, 40, 44, 38, 49, 53, 23.52], Sellado: [16, 19, 20, 15, 24, 27, 10.16],
    Graduadas: [12, 14, 16, 14, 17, 18.5, 8.615], Accesorios: [5, 6, 6.2, 5.2, 6.4, 7, 3.64],
    'Sin línea': [-1, -1, -1.2, -1.2, -1.4, -1.5, -0.735],
  },
  sets: [['Prismatic Evolutions', 48200], ['Surging Sparks', 31900], ['151', 24600], ['Destined Rivals', 19300], ['Evolving Skies', 14800]],
  goals: [['Usuarios activos', 1840, 2500], ['Ventas liquidadas', 1126, 1500], ['Compras pagadas', 214, 300], ['Retiros sin disputa', 96, 100]],
};

function spark(el, arr, color) {
  const w = el.clientWidth || 120, h = 26, max = Math.max(...arr), min = Math.min(...arr);
  const x = (i) => 1 + (i * (w - 8)) / (arr.length - 1), y = (v) => h - 3 - ((v - min) / (max - min || 1)) * (h - 6);
  const pts = arr.map((v, i) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' ');
  el.innerHTML = `<svg width="${w}" height="${h}" aria-hidden="true"><polyline points="${pts}" fill="none" stroke="${color || INK}" stroke-width="1.5"/><circle cx="${x(arr.length - 1)}" cy="${y(arr[arr.length - 1])}" r="2.5" fill="${color || INK}"/></svg>`;
}

/** Acumulado del periodo contra el mismo tramo anterior: responde «¿vamos adelante o atrás?». */
function lineCompare(el, curName, prevName) {
  const acc = (a) => a.reduce((r, v) => (r.push((r[r.length - 1] || 0) + v), r), []);
  const c = acc(D.cur), p = acc(D.prev), W = el.clientWidth, H = mobile() ? 200 : 240;
  const m = { l: 46, r: mobile() ? 92 : 112, t: 12, b: 24 }, max = 220000;
  const x = (i) => m.l + (i * (W - m.l - m.r)) / (c.length - 1), y = (v) => m.t + (1 - v / max) * (H - m.t - m.b);
  const path = (a) => a.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join('');
  let s = `<svg width="${W}" height="${H}" role="img" aria-label="Ventas netas acumuladas: ${curName} ${money(c[9])}, ${prevName} ${money(p[9])}">`;
  [0, 100000, 200000].forEach((g) => { s += `<line x1="${m.l}" x2="${W - m.r}" y1="${y(g)}" y2="${y(g)}" stroke="${RULE}"/><text x="${m.l - 6}" y="${y(g) + 4}" text-anchor="end" font-size="11" fill="${MUTED}" font-family="${MONO}">${g ? kmoney(g) : '$0'}</text>`; });
  D.days.forEach((d, i) => { s += `<text x="${x(i)}" y="${H - 6}" text-anchor="middle" font-size="11" fill="${MUTED}" font-family="${MONO}">${d}</text>`; });
  s += `<path d="${path(p)}" fill="none" stroke="${G2}" stroke-width="2" stroke-dasharray="5 4"/><path d="${path(c)}" fill="none" stroke="${INK}" stroke-width="2.5"/>`;
  s += `<circle cx="${x(9)}" cy="${y(c[9])}" r="4" fill="${INK}"/><circle cx="${x(9)}" cy="${y(p[9])}" r="3.5" fill="${G2}"/>`;
  s += `<text x="${x(9) + 9}" y="${y(c[9]) + 1}" font-size="12" font-weight="700" fill="${INK}">${curName}</text><text x="${x(9) + 9}" y="${y(c[9]) + 15}" font-size="11.5" fill="${INK}" font-family="${MONO}">${money(c[9])}</text>`;
  s += `<text x="${x(9) + 9}" y="${y(p[9]) + 24}" font-size="12" fill="${MUTED}">${prevName}</text><text x="${x(9) + 9}" y="${y(p[9]) + 38}" font-size="11.5" fill="${MUTED}" font-family="${MONO}">${money(p[9])}</text>`;
  // cruce: primer día en que el actual rebasa al anterior
  const k = c.findIndex((v, i) => v > p[i]);
  if (k > 0) s += `<line x1="${x(k)}" x2="${x(k)}" y1="${y(c[k]) - 6}" y2="${y(c[k]) - 30}" stroke="${INK}"/><text x="${x(k) - 4}" y="${y(c[k]) - 34}" text-anchor="end" font-size="11.5" fill="${INK}">día ${D.days[k]}: rebasa</text>`;
  el.innerHTML = s + '</svg>';
}

/** Barras por día con la marca del mismo día del tramo anterior (opción B). */
function dailyBars(el) {
  const W = el.clientWidth, H = mobile() ? 190 : 220, m = { l: 46, r: 4, t: 10, b: 24 }, max = 36000;
  const bw = (W - m.l - m.r) / D.cur.length, y = (v) => m.t + (1 - v / max) * (H - m.t - m.b);
  let s = `<svg width="${W}" height="${H}" role="img" aria-label="Ventas netas por día contra el mismo día del mes anterior">`;
  [0, 15000, 30000].forEach((g) => { s += `<line x1="${m.l}" x2="${W - m.r}" y1="${y(g)}" y2="${y(g)}" stroke="${RULE}"/><text x="${m.l - 6}" y="${y(g) + 4}" text-anchor="end" font-size="11" fill="${MUTED}" font-family="${MONO}">${g ? kmoney(g) : '$0'}</text>`; });
  D.cur.forEach((v, i) => {
    const x0 = m.l + i * bw + bw * 0.18, w = bw * 0.64;
    s += `<rect x="${x0}" y="${y(v)}" width="${w}" height="${y(0) - y(v)}" fill="${INK}"/>`;
    s += `<line x1="${x0 - 3}" x2="${x0 + w + 3}" y1="${y(D.prev[i])}" y2="${y(D.prev[i])}" stroke="${RED}" stroke-width="2"/>`;
    s += `<text x="${x0 + w / 2}" y="${H - 6}" text-anchor="middle" font-size="11" fill="${MUTED}" font-family="${MONO}">${D.days[i]}</text>`;
  });
  el.innerHTML = s + '</svg>';
}

/** Columnas por mes: venta neta (gris) y resultado (tinta); el mes en curso va rayado («a la fecha»). */
function monthCols(el) {
  const W = el.clientWidth, H = mobile() ? 220 : 250, m = { l: 4, r: 4, t: 20, b: 40 }, max = 480000, n = D.months.length;
  const gw = (W - m.l - m.r) / n, y = (v) => m.t + (1 - v / max) * (H - m.t - m.b);
  let s = `<svg width="${W}" height="${H}" role="img" aria-label="Ventas netas y resultado por mes"><defs><pattern id="hg" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="6" height="6" fill="${G3}"/><line x1="0" y1="0" x2="0" y2="6" stroke="${MUTED}" stroke-width="2"/></pattern><pattern id="hi" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="6" height="6" fill="#f4f1ea"/><line x1="0" y1="0" x2="0" y2="6" stroke="${INK}" stroke-width="3"/></pattern></defs>`;
  s += `<line x1="${m.l}" x2="${W - m.r}" y1="${y(0)}" y2="${y(0)}" stroke="${INK}"/>`;
  D.months.forEach((d, i) => {
    const x0 = m.l + i * gw + gw * 0.14, w = gw * 0.36;
    s += `<rect x="${x0}" y="${y(d.net)}" width="${w}" height="${y(0) - y(d.net)}" fill="${d.partial ? 'url(#hg)' : G3}"/>`;
    s += `<rect x="${x0 + w + 2}" y="${y(d.res)}" width="${w}" height="${y(0) - y(d.res)}" fill="${d.partial ? 'url(#hi)' : INK}"/>`;
    s += `<text x="${x0 + w / 2}" y="${y(d.net) - 5}" text-anchor="middle" font-size="${mobile() ? 10 : 11.5}" fill="${INK}" font-family="${MONO}">${Math.round(d.net / 1000)}</text>`;
    s += `<text x="${x0 + w * 1.5 + 2}" y="${y(d.res) - 5}" text-anchor="middle" font-size="${mobile() ? 10 : 11.5}" font-weight="700" fill="${INK}" font-family="${MONO}">${Math.round(d.res / 1000)}</text>`;
    s += `<text x="${x0 + w + 1}" y="${H - 24}" text-anchor="middle" font-size="12" fill="${INK}">${d.m}</text>`;
    s += `<text x="${x0 + w + 1}" y="${H - 8}" text-anchor="middle" font-size="${mobile() ? 10 : 11}" fill="${MUTED}" font-family="${MONO}">${d.mg.toFixed(1)}%</text>`;
  });
  el.innerHTML = s + '</svg>';
}

/** Columnas apiladas por línea y mes: composición de la venta en el tiempo (opción B). */
function stackedCols(el) {
  const W = el.clientWidth, H = mobile() ? 200 : 230, m = { l: 4, r: 4, t: 18, b: 22 }, max = 480, n = 7;
  const gw = (W - m.l - m.r) / n, y = (v) => m.t + (1 - v / max) * (H - m.t - m.b);
  const order = ['Cartas sueltas', 'Sellado', 'Graduadas', 'Accesorios'];
  let s = `<svg width="${W}" height="${H}" role="img" aria-label="Ventas netas por línea y mes">`;
  for (let i = 0; i < n; i++) {
    let base = 0; const x0 = m.l + i * gw + gw * 0.2, w = gw * 0.6;
    order.forEach((k) => { const v = D.netByLine[k][i], c = D.lines.find((l) => l.k === k).color; s += `<rect x="${x0}" y="${y(base + v)}" width="${w}" height="${y(base) - y(base + v) - 1}" fill="${c}"${i === 6 ? ' opacity=".55"' : ''}/>`; base += v; });
    s += `<text x="${x0 + w / 2}" y="${y(base) - 5}" text-anchor="middle" font-size="11" fill="${INK}" font-family="${MONO}">${Math.round(base)}</text>`;
    s += `<text x="${x0 + w / 2}" y="${H - 6}" text-anchor="middle" font-size="12" fill="${INK}">${D.months[i].m}</text>`;
  }
  el.innerHTML = s + `<line x1="${m.l}" x2="${W - m.r}" y1="${y(0)}" y2="${y(0)}" stroke="${INK}"/></svg>`;
}

/** Mini columnas (múltiplos pequeños) de una línea, escala compartida. */
function miniCols(el, arr, max) {
  const W = el.clientWidth, H = 74, n = arr.length, gw = W / n, zero = H - 16 - 4, y = (v) => zero - (v / max) * (zero - 6);
  let s = `<svg width="${W}" height="${H}" aria-hidden="true">`;
  arr.forEach((v, i) => { const top = Math.min(y(v), zero), h = Math.max(Math.abs(y(v) - zero), 1); s += `<rect x="${i * gw + 2}" y="${top}" width="${gw - 4}" height="${h}" fill="${v < 0 ? G2 : i === n - 1 ? 'none' : INK}" ${i === n - 1 && v >= 0 ? `stroke="${INK}" stroke-dasharray="3 2"` : ''}/>`; });
  s += `<line x1="0" x2="${W}" y1="${zero}" y2="${zero}" stroke="${INK}"/><text x="2" y="${H - 2}" font-size="10.5" fill="${MUTED}" font-family="${MONO}">jun</text><text x="${W - 2}" y="${H - 2}" text-anchor="end" font-size="10.5" fill="${MUTED}" font-family="${MONO}">dic*</text>`;
  el.innerHTML = s + '</svg>';
}

/** Puente (cascada) horizontal del estado de resultados: de la venta bruta al resultado. */
function bridge(el) {
  const max = 216400; let run = 0, h = '';
  D.bridge.forEach(([name, v, type]) => {
    let left, width;
    if (type.includes('t')) { left = 0; width = v; run = v; } else { run += v; left = run; width = -v; }
    const share = name === 'Ventas brutas' || name === 'Ventas netas' ? '' : `<small class="d-only" style="color:${MUTED}">${pct((Math.abs(v) / 204000) * 100)} de la venta neta</small>`;
    h += `<div class="bar ${type.includes('t') ? 't' : ''} ${type.includes('final') ? 'final' : ''}"><div class="name">${name}</div><div class="track"><i class="${type === 'd' ? 'hatch' : ''}" style="left:${(left / max) * 100}%;width:${Math.max((width / max) * 100, 0.6)}%"></i></div><div class="v">${money(v)}${share}</div></div>`;
  });
  el.innerHTML = h;
}

/** Barras horizontales con eje cero (admite negativos). rows: [nombre, valor, sub, derechaHTML] */
function hbars(el, rows, opts = {}) {
  const max = Math.max(...rows.map((r) => r[1])), min = Math.min(0, ...rows.map((r) => r[1])), span = max - min, z = (-min / span) * 100;
  el.innerHTML = rows.map(([name, v, sub, right]) => `<div class="bar"><div class="name">${name}${sub ? `<small>${sub}</small>` : ''}</div><div class="track">${min < 0 ? `<span class="zero" style="left:${z}%"></span>` : ''}<i style="left:${v < 0 ? z - (-v / span) * 100 : z}%;width:${Math.max((Math.abs(v) / span) * 100, 0.5)}%;background:${v < 0 ? G2 : opts.color || INK}"></i></div><div class="v">${right || money(v)}</div></div>`).join('');
}

/** Dos barras por línea: % de la venta (gris) contra % del resultado (tinta). */
function shareBars(el) {
  const tn = 204000, tc = 45200;
  el.innerHTML = D.lines.filter((l) => l.net > 0).map((l) => {
    const a = (l.net / tn) * 100, b = (l.contrib / tc) * 100;
    const mob = mobile();
    return `<div class="bar"${mob ? ' style="grid-template-columns:96px 1fr"' : ''}><div class="name">${l.k}<small>margen ${pct(l.margin)}</small></div><div class="track two"><i style="left:0;width:${a * 0.9}%;background:${G2}"></i><i style="left:0;width:${b * 0.9}%"></i><span class="lab" style="left:${a * 0.9}%">${a.toFixed(0)} % de la venta</span><span class="lab b" style="left:${b * 0.9}%;font-weight:700">${b.toFixed(0)} % del resultado</span></div>${mob ? '' : `<div class="v">${money(l.contrib)}</div>`}</div>`;
  }).join('');
}

function goals(el) {
  el.innerHTML = D.goals.map(([name, n, goal]) => `<div class="bar goal"><div class="name">${name}</div><div class="track"><i style="left:0;width:${(n / goal) * 100}%"></i><b></b></div><div class="v">${n.toLocaleString('en-US')} <span style="color:${MUTED}">/ ${goal.toLocaleString('en-US')}</span><small>${pct((n / goal) * 100)}</small></div></div>`).join('');
}

function run(map) { const go = () => Object.entries(map).forEach(([id, fn]) => { const el = document.getElementById(id); if (el) fn(el); }); (document.fonts && document.fonts.ready ? document.fonts.ready : Promise.resolve()).then(go); }

/* ---- Formato A en todas las áreas (2026-12-10) ---- */
/** Columnas simples (p. ej. promedio por día de la semana). hi = índices resaltados en tinta. */
function cols(el, labels, vals, hi = []) {
  const W = el.clientWidth, H = mobile() ? 180 : 210, m = { t: 20, b: 22 }, max = Math.max(...vals) * 1.05, gw = W / vals.length, y = (v) => m.t + (1 - v / max) * (H - m.t - m.b);
  let s = `<svg width="${W}" height="${H}" role="img" aria-label="${labels.map((l, i) => l + ' ' + money(vals[i])).join(', ')}">`;
  vals.forEach((v, i) => { const x0 = i * gw + gw * 0.18, w = gw * 0.64; s += `<rect x="${x0}" y="${y(v)}" width="${w}" height="${y(0) - y(v)}" fill="${hi.includes(i) ? INK : G2}"/><text x="${x0 + w / 2}" y="${y(v) - 5}" text-anchor="middle" font-size="11" fill="${INK}" font-family="${MONO}" ${hi.includes(i) ? 'font-weight="700"' : ''}>${kmoney(v)}</text><text x="${x0 + w / 2}" y="${H - 6}" text-anchor="middle" font-size="12" fill="${INK}">${labels[i]}</text>`; });
  el.innerHTML = s + `<line x1="0" x2="${W}" y1="${y(0)}" y2="${y(0)}" stroke="${INK}"/></svg>`;
}
/** Una barra partida en dos (100 %): [[nombre, n], [nombre, n]] por fila, con título. */
function splits(el, rows) {
  el.innerHTML = rows.map(([title, a, b]) => { const t = a[1] + b[1], pa = (a[1] / t) * 100; return `<div style="margin-bottom:14px"><div class="lbl" style="margin-bottom:4px">${title}</div><div style="display:flex;height:18px"><i style="width:${pa}%;background:${INK}"></i><i style="flex:1;background:${G3}"></i></div><div style="display:flex;justify-content:space-between;font-size:12.5px;margin-top:3px"><span><b>${a[0]}</b> ${a[1].toLocaleString('en-US')} · ${pa.toFixed(0)} %</span><span style="color:${MUTED}">${b[0]} ${b[1].toLocaleString('en-US')} · ${(100 - pa).toFixed(0)} %</span></div></div>`; }).join('');
}
/** Barras horizontales de conteos o importes con formato propio. rows: [nombre, valor, sub, textoDerecha, clase] */
function nbars(el, rows) {
  const max = Math.max(...rows.map((r) => r[1]));
  el.innerHTML = rows.map(([name, v, sub, right, cls]) => `<div class="bar"><div class="name">${name}${sub ? `<small>${sub}</small>` : ''}</div><div class="track"><i class="${cls || ''}" style="left:0;width:${Math.max((v / max) * 100, 0.6)}%"></i></div><div class="v">${right}</div></div>`).join('');
}
/** Dos series apiladas por día (nuevos / recurrentes). */
function stack2(el, labels, a, b) {
  const W = el.clientWidth, H = mobile() ? 180 : 210, m = { t: 18, b: 22 }, max = Math.max(...a.map((v, i) => v + b[i])) * 1.05, gw = W / a.length, y = (v) => m.t + (1 - v / max) * (H - m.t - m.b);
  let s = `<svg width="${W}" height="${H}" role="img" aria-label="Visitantes por día: recurrentes y nuevos">`;
  a.forEach((v, i) => { const x0 = i * gw + gw * 0.18, w = gw * 0.64; s += `<rect x="${x0}" y="${y(v)}" width="${w}" height="${y(0) - y(v)}" fill="${INK}"/><rect x="${x0}" y="${y(v + b[i])}" width="${w}" height="${y(v) - y(v + b[i]) - 1}" fill="${G2}"/><text x="${x0 + w / 2}" y="${y(v + b[i]) - 5}" text-anchor="middle" font-size="11" fill="${INK}" font-family="${MONO}">${v + b[i]}</text><text x="${x0 + w / 2}" y="${H - 6}" text-anchor="middle" font-size="12" fill="${INK}">${labels[i]}</text>`; });
  el.innerHTML = s + `<line x1="0" x2="${W}" y1="${y(0)}" y2="${y(0)}" stroke="${INK}"/></svg>`;
}
