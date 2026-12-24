# Encargo: `backend`, vuelta de cierre de §BAJA-ACEPTADA (DINERO; módulo `buylist`)

Eres un agente nuevo: no conoces el lote. Rol `backend`: tus rutas son `backend/` (incluidas sus pruebas) y tu sección `## Backend` de `docs/STATUS.md`. Nada fuera de ahí.

## Dónde
Copia `/home/user/tcg-vault-mx/.claude/worktrees/baja-aceptada`, rama `claude/baja-aceptada`; la CABEZA de partida te la doy en el mensaje de arranque. Editas y commiteas en esa copia (nadie más la usa ahora). Todo lo que EJECUTES (Postgres, Redis, pruebas, `migrate deploy`) usa TU carpeta `/tmp/claude-0/s/336600705582/scratchpad/be-baja7`, datos de Postgres en `/var/tmp/be-baja7-pg` y puertos SOLO 62000-62499. No dejes nada sin versionar en la copia (ni `node_modules`, ni `dist`).

## Lee primero
- ENTERO: `docs/API_CONTRACT_BAJA_ACEPTADA.md` (52 líneas). Lo NUEVO de esta vuelta: regla 6 (las sentencias `SET`/`RESET` y el `INSERT` diferido en bloque propio), regla 8, BA-15, BA-16 y BA-17.
- ENTERA: `backend/prisma/migrations/20270116000000_baja_aceptada_restore_price/migration.sql` (≈91 líneas).
- De `docs/STATUS.md`: tu sección `## Backend` (cómo midió el constructor anterior) y las líneas de `## Seguridad` y `## QA` que nombran BA-S7, BA-S8, BA-Q6 y la diferida (BA-Q7).
- `backend/test/integration/baja-aceptada.e2e-spec.ts` por partes (Grep y Read con offset/limit): el bloque «BA-12 / BA-13» y el ayudante que ejecuta el SQL de la migración. FS-12 está en `backend/test/integration/photo-stock.e2e-spec.ts:412-413`.

## Por qué hay otra vuelta
1. La tercera pasada de seguridad (aprobada con observaciones) midió: BA-S7, con `statement_timeout` de 10 s o 3 s en la base o el rol y una línea retenida, `migrate deploy` aborta `57014` y queda `P3009` hasta `migrate resolve`; BA-S8, el `INSERT` de los `_deferred` queda fuera del `EXCEPTION` y con `AuditLog` bloqueado aborta `55P03`. Una migración ya aplicada en producción no se puede cambiar: entra ahora o nunca.
2. `qa` halló un caso de dinero (BA-Q7): en el diálogo «Pagar por SPEI» el dueño TRANSFIERE EN SU BANCO ANTES de confirmar (pega la clave de rastreo y pulsa «Confirmar pago de …»). En una fila que la migración no pudo corregir el diálogo enseñaba 320 y el `409 PAYOUT_CHANGED` llegaba después de transferir. Regla 8 nueva: lo que se lee es lo que se sella.

## Paso 0 — MIDE antes de construir, y PARA si algo no se cumple
a) Rojo previo de BA-16: conexión con `statement_timeout` 3 s por defecto y una línea retenida ⇒ la migración de HOY aborta `57014`. Confirma que `SET statement_timeout = 0;` como sentencia antes del `DO` lo evita, también por `prisma migrate deploy` real; mide cómo ejecuta Prisma el archivo (¿una sola consulta con varias sentencias?) y que tras `RESET` la sesión vuelve a su valor por defecto.
b) Rojo previo de BA-15: con `AuditLog` en `LOCK … IN SHARE MODE` retenido por otra transacción, la de HOY aborta `55P03`.
c) Regla 8. El supuesto del arquitecto es «basta una función, porque el panel suma las líneas» (`buylist-payout.ts:54` y `:174`). Antes de escribir, ENUMERA todas las lecturas que publican `items[].approvedPriceCents`, `approvedTotalCents` o el neto (`payout`, vista previa, `netIfAcceptedCents`): detalle admin, LISTA admin (las pestañas de «Solicitudes de venta»), detalle y lista del vendedor, y cualquier otra (exportaciones, correos, conector de lectura). PARA y dímelo si: alguna lectura no pasa por un punto donde aplicar la función única; o publicar lo aceptado hace que algo que ESCRIBE (`approve`, `pay-spei`, convertir a inventario, el recálculo del total) lea el dato normalizado en vez de la fila guardada. Leer no escribe: las reglas 4, 5 y 7 siguen corrigiendo y asentando sobre la fila guardada.
d) Rojo previo de BA-17: hoy la fila mal sin corregir se publica a 50000 (detalle y lista admin, DTO del vendedor) y `pay-spei` con la cifra leída da `409`.

## Qué construyes
1. Migración: `SET statement_timeout = 0;` antes del `DO` y `RESET statement_timeout;` después; el `INSERT` de los `_deferred` en su propio bloque (`BEGIN … EXCEPTION WHEN deadlock_detected OR lock_not_available THEN NULL; END;`: si no puede, termina sin rastro); comentario de cabecera fiel a lo que hace. NADA MÁS cambia en el SQL.
2. El ayudante de la suite que corre el SQL: las 3 sentencias una a una si hace falta (di qué mediste).
3. BA-15 y BA-16, rojo primero, con los rojos que nombra el anexo.
4. Regla 8, UNA función. El lote hermano §NETO-VENDEDOR (rama aparte, se unirá después) ya movió `isAboveAcceptedPrice` a `backend/src/modules/buylist/buylist-payout.ts`. Para que la unión no choque, haz EXACTAMENTE el mismo movimiento: quita el `private static isAboveAcceptedPrice` de `buylist.service.ts` (con su comentario), añade `isAboveAcceptedPrice,` a la importación de `./buylist-payout`, cambia las dos llamadas `BuylistService.isAboveAcceptedPrice(` por `isAboveAcceptedPrice(` y pon este bloque, tal cual, justo después de `projectPayoutNetCents` en `buylist-payout.ts`:

```ts
/**
 * §BAJA-ACEPTADA regla 4 — «FILA MAL» (una definición para 4, 5 y 6, y para §NETO-VENDEDOR): baja aceptada que guarda
 * MÁS que lo aceptado. Lo que guarda menos no se toca: nunca se sube un precio sin una persona.
 */
export function isAboveAcceptedPrice(i: {
  revisionState?: string | null;
  approvedPriceCents?: number | null;
  revisedPriceCents?: number | null;
}): boolean {
  return (
    i.revisionState === 'accepted' &&
    i.approvedPriceCents != null &&
    i.revisedPriceCents != null &&
    i.approvedPriceCents > i.revisedPriceCents
  );
}
```

   Sobre esa función, la normalización de LECTURA con las condiciones de la regla 4 (solicitud viva y `paidAt` nulo; lo pagado publica lo guardado): en `projectPayoutNetCents` y en los DTO que enumeraste en 0c.
5. BA-17, rojo primero, con sus tres rojos (publicar lo guardado; corregir solo `payout`; sin filtro de `paidAt`).
6. FS-12: solo la constante `FROZEN_MIGRATIONS_SHA`. Dime la huella vieja y la nueva.

## Lo que NO cambia
- `frontend/`, `schema.prisma`, el contrato y cualquier archivo fuera de tus rutas.
- Ninguna prueba EXISTENTE (salvo el ayudante del punto 2 y la constante de FS-12). Si una aserción existente se pone roja: NO la cambies. Si es porque leía por HTTP el importe guardado (50000) de una fila mal sin corregir —justo lo que la regla 8 cambia—, déjala roja, sigue con lo demás y repórtala con `fichero:línea`, qué esperaba y qué recibe ahora: la decide el arquitecto. Si es por cualquier otra causa: PARA y dímelo.
- BA-5 sigue valiendo: quien manda el neto viejo recibe `409 PAYOUT_CHANGED` y no se paga.

## Mide al final (k/N)
Suite `baja-aceptada` en tres órdenes; BA-12 5/5 y 30/30; `photo-stock` (FS-12); unitarias de `buylist`; las suites de integración de `buylist` que tocan pago y mesa (lístalas); `tsc --noEmit` (`NODE_OPTIONS=--max-old-space-size=4096`); eslint; mutaciones (los rojos de BA-15, BA-16 y BA-17 más los de antes); `prisma migrate deploy` en base vacía, con filas mal, por segunda vez y SIN la carpeta (con `migrate status`); peor caso de duración con una línea retenida.

## Reglas duras
- Entorno PROPIO limpio: `env -i PATH="$PATH" HOME="$HOME" …` más un archivo tuyo con valores inventados. ⛔ copiar el entorno de la sesión o de otros procesos; ⛔ usar, listar o imprimir llaves del entorno de la sesión (las hay reales). ⛔ proveedores externos reales: si arrancas la API, ANTES veta la salida a proveedores (URLs locales y llaves inventadas). Stripe: solo el doble local de la suite.
- ⛔ `npm ci` / `npm install`: copia `node_modules` con `cp -a` desde `/home/user/tcg-vault-mx/backend/node_modules`; `npx prisma generate` con entorno limpio.
- Postgres propio con `ulimit -v 3000000`. No detengas procesos que no arrancaste; los tuyos, por PID.
- ⛔ `rev` en tuberías; ⛔ `grep -rn` sobre todo el árbol; ⛔ Read completo de archivos de más de 120 líneas (`buylist.service.ts` es enorme: Grep y Read con offset/limit).
- Datos de prueba inventados; ningún nombre ni correo real.
- Git en la copia: `git commit -m "…" -- <rutas>` (archivo nuevo: antes `git add <ruta exacta>`). ⛔ `--amend`, `add .` / `-A`, `commit -a`, `reset`, `stash`, `rebase`, `push`. DOS commits: (1) código (`backend/…`), mensaje que describa el diff, SIN `[skip ci]`; (2) tu sección de `docs/STATUS.md` (hoy 146 líneas; tope 150: SUSTITUYE tu parte, no añadas líneas; `bash scripts/check-doc-size.sh` rc=0), con `[skip ci]`. Firma con la línea `Co-Authored-By` de tu propio modelo y `Claude-Session: https://claude.ai/code/session_01S6V7FxVDCBhLduwdp4Jv4R`.
- No afirmes nada que no mediste: comando o `fichero:línea`, o NO MEDIDO; lo repetido como k/N.
- Al terminar: procesos detenidos, carpeta y datos borrados (`rm -rf` con ruta literal y sin barra final), comprobado con `ls`; `git status --ignored` limpio en la copia.

## Informe (≤14 líneas)
Paso 0 (a, b, c con la lista de lecturas, d); qué cambiaste (archivos); rojos previos; k/N de todo lo medido; mutaciones; huella de FS-12 vieja → nueva; aserciones existentes que quedaron rojas por la regla 8 (con `fichero:línea`), si las hay; POR RATIFICAR; lo NO MEDIDO; los dos SHA; limpieza hecha.
