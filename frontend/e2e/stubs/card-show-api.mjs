// Servidor mínimo para el E2E de medición `on`: `GET /api/v1/card-show/page` ⇒ etapa `before` con
// «Avísame del próximo» abierto (notifyOpen). `/card-show` es Server Component y su fetch sale del servidor
// de Next, así que `page.route` no lo alcanza. Todo lo demás ⇒ 404 (igual que sin backend). Sin red externa.
import { createServer } from 'node:http';

const port = Number(process.argv[2] ?? 3017);
createServer((req, res) => {
  if (req.method === 'GET' && (req.url ?? '').split('?')[0] === '/api/v1/card-show/page') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ stage: 'before', notifyOpen: true, headerTab: false, event: null, sections: [] }));
    return;
  }
  res.writeHead(404).end();
}).listen(port, '127.0.0.1');
