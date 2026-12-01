// =============================================================================
// staging-api-loopback.js — reenviador TCP del stack efímero (devops)
// =============================================================================
// Se PRECARGA en el proceso del frontend de docker-compose.staging.yml
// (`node --require /opt/staging/api-loopback.js server.js`). Escucha en el
// loopback DEL CONTENEDOR frontend el puerto del backend publicado en el host
// (3011 por defecto) y reenvía cada conexión a `backend:3001` por la red de
// compose.
//
// Por qué: el frontend horneado usa NEXT_PUBLIC_API_BASE_URL
// (http://localhost:3011/api/v1) TAMBIÉN en las llamadas del servidor de Next
// (frontend/src/lib/config.ts). Desde el navegador del DAST/E2E esa URL es el
// host; desde el contenedor frontend era el propio contenedor ⇒ ECONNREFUSED
// en fichas, metadata, feed y sitemap (diagnóstico de qa, 2026-12-01). Con
// esto la MISMA URL vale en ambos lados sin tocar código de la app.
//
// Por qué precarga y no un contenedor aparte con `network_mode: service:frontend`:
// medido, si el frontend se reinicia (restart: unless-stopped) el contenedor
// aparte se queda en la red vieja, sigue «healthy» y el servidor de Next vuelve
// a ECONNREFUSED en silencio. En el mismo proceso, caen y vuelven juntos.
//
// Sin dependencias (solo `node:net`), sin secretos, solo loopback ⇒ no expone
// nada nuevo. NO se usa en producción (Vercel); solo en este compose.
// =============================================================================
'use strict';

// Solo el proceso principal: un hijo de Next heredaría `--require` (execArgv)
// y chocaría con el puerto. El marcador viaja en el entorno a los hijos.
if (!process.env.STAGING_API_LOOPBACK_ACTIVE) {
  process.env.STAGING_API_LOOPBACK_ACTIVE = String(process.pid);

  const net = require('node:net');
  const LISTEN_PORT = Number(process.env.LOOPBACK_LISTEN_PORT || 3011);
  const UPSTREAM_HOST = process.env.LOOPBACK_UPSTREAM_HOST || 'backend';
  const UPSTREAM_PORT = Number(process.env.LOOPBACK_UPSTREAM_PORT || 3001);

  const relay = (client) => {
    const upstream = net.connect(UPSTREAM_PORT, UPSTREAM_HOST);
    const close = () => {
      client.destroy();
      upstream.destroy();
    };
    upstream.on('error', close);
    client.on('error', close);
    client.pipe(upstream).pipe(client);
  };

  for (const host of ['127.0.0.1', '::1']) {
    net
      .createServer(relay)
      .on('error', (e) => {
        console.error(`[api-loopback] ${host}:${LISTEN_PORT} no disponible (${e.code})`);
        // ::1 puede no existir (contenedor sin IPv6): no es fatal. Sin
        // 127.0.0.1 el servidor de Next no llega al backend: falla ruidoso.
        if (host === '127.0.0.1') process.exit(1);
      })
      .listen(LISTEN_PORT, host, () => {
        console.log(`[api-loopback] ${host}:${LISTEN_PORT} -> ${UPSTREAM_HOST}:${UPSTREAM_PORT}`);
      });
  }
}
