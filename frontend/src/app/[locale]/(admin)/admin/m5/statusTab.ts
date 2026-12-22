import type { SellRequestStatus } from '@/types/contract';

export type M5OpTab = 'por_ofertar' | 'con_vendedor' | 'verificando' | 'por_pagar';
/**
 * `piezas_rechazadas` (no `rechazadas`): esa pestaña **no contiene solicitudes**, contiene
 * **ítems** que no llegaron en NM (`GET /admin/buylist/rejected-items`). Pero `rechazada` es
 * **también** un estado de solicitud —el del vendedor que no respondió la oferta— y ése vive en
 * «Cerradas». Con el nombre a secas, quien buscaba *«las solicitudes que rechacé»* pulsaba aquí y
 * encontraba cartas: misnavegación garantizada, no hipotética (§23.8ac). **«Piezas»** y no
 * «cartas» porque cubre raw, **sellado y gradeadas**.
 */
export type M5TabAll = M5OpTab | 'cerradas' | 'piezas_rechazadas';

/**
 * ⚠️ **ASIGNACIÓN TOTAL estado → pestaña. Es el candado de esta pantalla, no una tabla de
 * conveniencia.**
 *
 * El filtro de las pestañas operativas es `filtered.filter(r => activeStatuses.includes(r.status))`:
 * **un status que no esté en ninguna pestaña no sale en ninguna vista y nadie lo ve nunca.** No
 * falla, no avisa, no rompe un test — simplemente desaparece del back-office. Eso ya pasó: al
 * crecer el enum en cuatro valores (M-46), `ofertada`, `aceptada`, `en_transito` y `expirada`
 * quedaron sin casa mientras las listas de abajo seguían siendo las de tres pestañas.
 *
 * `Record<SellRequestStatus, M5TabAll>` convierte esa desaparición silenciosa en un **error de
 * compilación**: añadir un valor al enum del contrato deja de compilar esta pantalla hasta que
 * alguien decida en qué pestaña vive. Las listas de abajo se DERIVAN de aquí; no se escriben
 * dos veces.
 *
 * ⚠️ Esto NO es una copia del set terminal: es dónde se PINTA cada estado (decisión de UI). Qué
 * solicitudes admiten acciones lo dice el servidor con `isTerminal` — ver `canRejectRequest`.
 *
 * Vive aparte de `M5View` porque también lo lee la ficha de «Buscar por folio» (§FOLIO-FICHA §3) para decir en qué pestaña
 * está una compra, sin arrastrar la pantalla entera de M5.
 */
export const M5_STATUS_TAB: Record<SellRequestStatus, M5TabAll> = {
  // El pendiente es NUESTRO, y con el reloj de caducidad de 7 días hábiles (D33) corriendo en
  // contra: al vencer, la solicitud caduca sola y al vendedor le llega un «no procederemos» que
  // NADIE decidió. Por eso NO se llama «Por recibir»: ese rótulo describía el modelo viejo —el
  // vendedor mandaba el paquete primero— e inducía a ESPERAR, que es literalmente la conducta
  // que hace que ese correo salga. Aquí no hay nada que recibir (§23.1a, §23.8aa).
  cotizada: 'por_ofertar',
  // v1.51 (M-46): el tramo en que el pendiente NO es nuestro. Los tres son MONITOREO desde esta
  // cola (su respuesta, su decisión de enviar, su paquete); las colas con acción propia —por
  // autorizar, por confirmar envío, guías por cancelar— son vistas aparte (§23.8).
  // ⚠️ `aceptada` NUNCA bajo un rótulo que diga «en camino»: aceptar no mueve nada (criterio 156)
  // y el único estado que significa «un paquete viaja» es `en_transito`. «Con el vendedor» no se
  // puede leer como «hay cartas llegando», que era el riesgo real.
  // ⚠️ Concesión consciente (§23.8ab): en `en_transito` el paquete lo tiene la PAQUETERÍA, no el
  // vendedor. Se acepta porque el fallo caro es el contrario —creer que hay cartas en casa cuando
  // no las hay— y porque la fila desambigua sola: la pestaña agrupa, el BADGE precisa.
  ofertada: 'con_vendedor',
  aceptada: 'con_vendedor',
  en_transito: 'con_vendedor',
  recibida: 'verificando',
  verificacion: 'verificando',
  aprobada: 'por_pagar',
  // Los CUATRO terminales viven en «Cerradas». `expirada` es el cuarto (criterio 113): sin esta
  // línea una solicitud expirada no aparecía en ninguna pestaña de M5.
  // ⚠️ Aquí es donde vive la solicitud `rechazada` — NO en «Piezas rechazadas» (§23.8ac). El
  // MOTIVO lo pinta la fila con su badge (`RECHAZADA`/`SIN ENVÍO`/`NO PROCEDIÓ`), no la pestaña.
  pagada: 'cerradas',
  rechazada: 'cerradas',
  abandonada: 'cerradas',
  expirada: 'cerradas',
};

