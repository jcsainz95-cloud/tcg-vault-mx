# Anexo — Buscar carta directo en el primer buscador de Compra (§BUSCAR-CARTA)

Origen: dueño 2026-12-18 (HECHOS): «En el primer buscador solo deja buscar sets, debería de también buscar cartas directo, así son menos clicks». Módulo de dinero: `buylist` (gates qa + seguridad-lead).
Sin cambio de `schema.prisma`. Sin endpoint nuevo: se reutiliza `GET /buylist/cards` (público, solo lectura, 60/min por IP, `pageSize` ≤ 100; `q` ≤ 60 caracteres y 6 palabras; con `q` sin `setId`, `page × pageSize` ≤ 1000; §BUSCADOR-CARTAS). Forma de respuesta ya vigente (`API_CONTRACT.md` índice; `toCardDTO`).

## Reglas

- **BC-1 Un solo campo.** El campo de `MasterSetIndex` en modo `quoter` (etiqueta «Buscar set o carta») filtra sets como hoy y, además, muestra un grupo «Cartas» sobre la cuadrícula de sets. Sin pestañas. Los otros modos (`platform`, bóveda, admin) NO cambian.
- **BC-2 Cuándo busca.** Sets: igual que hoy (cliente, al teclear). Cartas: desde 3 caracteres (tras `trim`), con espera de 350 ms sin teclear, cancelando la petición anterior; con menos, solo sets. Se envía `q` tal cual (≤ 60 car.; el campo corta en 60).
- **BC-3 Cuántos.** Se pide `pageSize=8, page=1`; se muestran hasta 8 cartas. Si `total` > 8: texto «Hay más; escribe más del nombre o el número» (sin «ver más», sin paginar). Con `q` vacía o < 3 car. no se llama al endpoint.
- **BC-4 Qué muestra cada carta (móvil, una columna, fila de ≥ 44 px de alto):** miniatura (`imageSmallUrl`, o marcador si es `null`), nombre, número, nombre del set y su clave (`setPtcgoCode`). **No muestra precio de Compra** (evita una segunda fuente de precio y respeta que el precio se calcula solo por set/acabado/condición).
- **BC-5 Al tocar.** Abre el binder del set de esa carta (mismo `onOpenSet` que la cuadrícula) con «Buscar carta» del binder ya rellenado con `número` de la carta (si hay; si no, su nombre), de modo que se ve la carta con su selector de condición/acabado/idioma y botón de añadir existentes. El cliente añade con la lógica actual (`addFromMasterSet`). **Prohibido** añadir a la lista desde el resultado, calcular precio en el resultado o duplicar `variant.quote`. Dos toques hasta poder añadir (escribir → tocar carta).
- **BC-6 Resolver el set.** El resultado trae `setId`; el resumen del set se toma de `GET /buylist/sets` (ya cacheado por el índice del cotizador). Si el `setId` no está en esa lista ⇒ la carta no se muestra (no se inventa resumen).
- **BC-7 Sin filtro por cotizable (decisión 2026-12-18).** Salen todas las cartas que casan con `q`; el servidor NO filtra por precio y `total`/paginación quedan como hoy. El DTO no distingue «cotizable» (`displayFinishes` nunca queda vacío: sin precio sale `[normal]`), así que el resultado ni lo intenta ni lo marca. Si al entrar al binder la carta está en «precio pendiente», el binder lo dice como hoy (no se toca). Prohibido en el panel filtrar u ocultar por `displayFinishes`/`availableFinishes`, y calcular cotización en el resultado.
- **BC-8 Vacío y error.** Sin cartas ni sets ⇒ el estado vacío actual. Cartas con error o 429 ⇒ el grupo «Cartas» muestra un texto breve y reintenta solo con la espera de `Retry-After` (mismo `useRateLimitWaitUntil`/§BUYLIST-429); los sets siguen funcionando. Nunca bloquea la cuadrícula.
- **BC-9 Reutilización.** Misma caché `react-query` por `q` (staleTime 10 min); el término de búsqueda de cartas no se guarda en el servidor ni en `localStorage`.
- **BC-10 AUTO.** Sin job, sin botón ni captura del dueño; crece sola con el catálogo (la búsqueda y el set salen de las tablas sincronizadas); datos dudosos (sin set en `/buylist/sets`) ⇒ la carta no sale; sin precio ⇒ sale y el binder dice «precio pendiente» (se resuelve solo cuando llega el precio), sin lista de pendientes.
- **BC-11 Textos.** ES por defecto y EN: `masterSet.searchSet` pasa a «Buscar set o carta»; placeholder «Nombre del set o de la carta»; grupo «Cartas»; texto de «hay más». Etiqueta accesible = la visible (los tests actuales buscan «Buscar set»: actualizarlos).

## Qué construye cada rol

- **backend:** nada obligatorio (endpoint existente). Verificar con prueba que `GET /buylist/cards?q=<nombre>&pageSize=8` devuelve `setId`, `number`, `imageSmallUrl`, nombre y `displayFinishes` (nunca vacío), que una carta sin precio SÍ aparece (corrige `buylist-buscar-carta.e2e-spec.ts`: no debe esperar filtro por cotizable), y que `q` de 1-2 letras y > 60 car. se acota (BUS). Si falta `setPtcgoCode` o el acabado cotizable, avisar al arquitecto (no inventar campos).
- **frontend:** BC-1..9, 11 en `MasterSetIndex.tsx` (modo `quoter`) y apertura con filtro inicial en `MasterSetPanel`/`MasterSetBinder` (prop de filtro inicial para `nameFilter`); tests de componente (3 car., espera, 8 máx., toque abre set con filtro, sin precio en resultado, 429 no rompe sets).

## Criterios de aceptación

- **BCA-1** Escribir «Charizard» (≥ 3 car.) en el primer buscador ⇒ ≤ 8 filas de carta con foto, nombre, número y set, en una sola petición tras 350 ms sin teclear (teclear 9 letras seguidas ⇒ 1 petición, medido).
- **BCA-2** Con 1-2 letras: 0 peticiones a `/buylist/cards`; los sets se filtran como antes.
- **BCA-3** Tocar una carta ⇒ binder de su set con esa carta visible y añadible en ≤ 2 toques desde el resultado; la línea añadida es idéntica (precio, acabado, condición NM, idioma) a la añadida entrando por el set (misma función, comparar `sell-cart` guardado).
- **BCA-4 (qa, dinero)** Para 10 cartas muestreadas: el precio de Compra que muestra el binder tras tocar el resultado = el que muestra entrando por «set → carta» (centavos iguales, `k/10`); el resultado no muestra ningún importe.
- **BCA-5 (qa)** Carta sin precio SÍ aparece, y al tocarla el binder muestra «precio pendiente» sin romper; carta de set ausente de `/buylist/sets` no aparece; `total` = nº de cartas que casan (sin filtro de precio).
- **BCA-6 (seguridad-lead, abuso)** Un cliente que escribe sin parar queda por debajo de 60/min/IP por la espera y la cancelación; superar el límite ⇒ 429 con `Retry-After` y el front espera (no martillea); `q` > 60 car. o con inyección (`%`, `_`, comillas, `<script>`) ⇒ tratada como texto, 0 errores 500; sin datos nuevos en la respuesta (no costo, no inventario, no PII); prueba de que paginar `q` sin set no pasa de 1000 filas.
- **BCA-7** Los otros modos de `MasterSetIndex` quedan idénticos (pruebas existentes verdes).
