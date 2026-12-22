/**
 * §BITACORA (`docs/API_CONTRACT_BITACORA.md` §2) — `GET /admin/reports/inventory-log.csv` (solo súper-admin). Se pide
 * como blob, no como texto: `res.text()` se comería el BOM y Excel rompería los acentos (BI-7).
 */
import { asApiError, requestBlob, type BlobResponse } from '../api-client';
import { config } from '../config';
import { downloadBlobFile } from '../download';
import { todayMx } from '../reports/period';

export interface InventoryLogParams {
  card?: string;
  folio?: string;
  from?: string;
  to?: string;
}

const MOCKS_BUILD = process.env.NEXT_PUBLIC_USE_MOCKS === 'true';
/** MOCK: solo encabezados (lo que el servidor contesta sin resultados), en el orden del §3. */
const MOCK_HEADERS =
  'Folio de la pieza,Carta,Número,Set,Acabado,Idioma,Condición,Dueño,Estado actual,Ubicación actual,Fecha de alta,Cómo se dio de alta,Dada de alta por,Folio de la compra,Dónde está la compra,Pedidos,Envíos,Fecha,Hora (CDMX),Movimiento,Estado anterior,Estado nuevo,Ubicación anterior,Ubicación nueva,Quién,Rol';

/** §2 «Un turno»: el servidor atiende una descarga a la vez (`429 EXPORT_BUSY` + `Retry-After`). */
const BUSY_RETRIES = 3;
const BUSY_DEFAULT_WAIT_S = 10;

/** Solo `EXPORT_BUSY` se reintenta; el 429 del límite por minuto y lo demás salen tal cual. */
async function requestWhenFree(query: InventoryLogParams): Promise<BlobResponse> {
  for (let retry = 0; ; retry += 1) {
    try {
      return await requestBlob('/admin/reports/inventory-log.csv', { query: { ...query } });
    } catch (e) {
      const err = asApiError(e);
      if (err?.status !== 429 || err.code !== 'EXPORT_BUSY' || retry >= BUSY_RETRIES) throw e;
      const seconds = Number(err.retryAfter);
      await new Promise((resolve) => setTimeout(resolve, (seconds > 0 ? Math.min(seconds, 60) : BUSY_DEFAULT_WAIT_S) * 1000));
    }
  }
}

export async function downloadInventoryLog({ card, folio, from, to }: InventoryLogParams): Promise<void> {
  const { blob, filename } =
    MOCKS_BUILD && config.useMocks
      ? { blob: new Blob([`\uFEFF${MOCK_HEADERS}\r\n`], { type: 'text/csv;charset=utf-8' }), filename: null }
      : await requestWhenFree({ card, folio, from, to });
  downloadBlobFile(filename ?? `historial-piezas_${from ?? 'inicio'}_${to ?? todayMx()}.csv`, blob);
}
