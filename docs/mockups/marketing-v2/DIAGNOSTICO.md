# Marketing v2 — diagnóstico y propuesta (2026-12-13)

Encargo del dueño (2026-12-13): «que los datos de marketing le den una vuelta a toda esa sección con sus pestañas… que también mueva a datos diarios… desde las métricas generales más importantes a lo más granular… al día de hoy no sé si tengo más gente en la página o no, de dónde vienen… Reporte de marketing lo veo muy raro y confuso».

Alcance: solo diagnóstico, propuesta y maquetas. No se tocó código. No se levantó la app ni la base: **toda cifra de producción es NO MEDIDA**; las cifras de las maquetas son de EJEMPLO. Rutas abreviadas: `MKT/` = `frontend/src/app/[locale]/(admin)/admin/marketing/`, `SVC` = `backend/src/modules/marketing/marketing-analytics.service.ts`, `es.json` = `frontend/messages/es.json`.

## 0. La respuesta corta

La prueba de los 10 segundos («¿hoy vino más gente que ayer o que la semana pasada?, ¿de dónde?, ¿cuántos compraron?») **falla en las tres preguntas**, y no por diseño de pantalla sino por una regla de datos: el panel solo acepta **semanas o meses ya cerrados** (`backend/src/modules/marketing/marketing-period.ts:5-8`: «NUNCA rango libre ni detalle por día»; `from/to/day/preset` se rechazan, `:36-40`). Hoy, domingo 13 dic, lo más reciente que puede enseñar es la semana 30 nov–6 dic: el dato más nuevo tiene 7 días. «Hoy» y «ayer» no existen en ninguna pestaña.

«Reporte de marketing» **es** esta misma sección: en el menú cuelga de Reportes (`frontend/src/components/layout/AdminSidebar.tsx:105`) y su pestaña «Resumen» sigue el esqueleto de informe de Reportes (`docs/DESIGN_SYSTEM.md:72,77`). No hay otra pantalla con ese nombre (Grep de «Reporte de marketing» en el repo: 0 resultados). Sus otras dos caras son el Excel semanal (`MKT/DownloadBar.tsx:89`) y el correo del lunes (`docs/specs/MKT_PANEL_V2.md` §3).

## 1. Diagnóstico por pestaña

Hoy son **10 pestañas** (`MKT/url-state.ts:12` + «Acceso del analista», `MKT/MarketingView.tsx:108`; nombres en `es.json:10237-10246`). En celular se vuelven un desplegable (`MarketingView.tsx:221`).

| Pestaña | Qué muestra | Qué confunde |
|---|---|---|
| **Resumen** (`r`) | Titular, 12 tarjetas, «embudo», avisos, gráfica diaria, estados, páginas en Google | (1) Las 12 tarjetas mezclan personas, sesiones, eventos, pedidos, pesos y un porcentaje (`SVC:1818-1831`); la primera se llama «Visitantes reales (que aceptaron cookies)». (2) El «embudo» pinta como barras **todas** las filas principales con número (`MKT/ResumenScreen.tsx:167`): entre Visitantes y Pedidos aparecen «Sesiones desde Instagram», «Google: clics» y «Aceptación de cookies (%)», que no son pasos de compra; por eso el propio texto aclara «no son una tasa de conversión» (`es.json:10334`). (3) Medio panel cuenta solo a quien aceptó cookies (Google Analytics) y la otra mitad a todos (pedidos de la base) (`SVC:1846`): puede haber más pedidos que carritos. (4) El día por día existe (`r3`) pero va al fondo, solo de la semana cerrada, y solo trae visitantes y sesiones: sin carrito, pedidos ni ventas por día (`ResumenScreen.tsx:200-222`, `SVC:1980-2013`). |
| **Ventas** (`a`) | Pedidos y MX$, ticket, pagos iniciados→pagados, «Visitas y de dónde (5 grupos)», «Embudo sesiones → compra», cotizaciones | Repite Reportes › Ventas (`SVC:552,572`) y esconde aquí el origen de visitas (`SVC:625`) y un **segundo** embudo distinto al del Resumen (`SVC:647`). |
| **Origen** (`b`) | «Origen por utm_*», «Instagram por puerta», «Por pieza (utm_content)», Google/directo/IA, preregistros del Card Show | Títulos en jerga (`SVC:1438-1440`). Cuenta **pedidos** con origen, no visitantes; quien lo lee cree que es tráfico. Mezcla el Card Show (`SVC:139-140`). |
| **Comportamiento** (`c`) | Páginas más vistas, tiempo, aterrizaje, botón Comprar visible, dispositivo, búsquedas sin resultado, pedidos por estado, estados | 9 tablas sin orden de importancia; «Dispositivo y navegador de Instagram» lleva nota de «no verificado» (`SVC:1221,1234`). |
| **Catálogo** (`d`) | Vistas vs vendidas, vistas sin venta, agotado con demanda, buylist | Útil, pero separado de «Comportamiento» sin razón para el dueño: ambas responden «qué mira la gente». |
| **Buscadores e IA** (`e`) | Consultas de Google, páginas en Google, referencias de IA | Es otra vez «de dónde viene», en una tercera pestaña. |
| **Cookies** (`f`) | Aceptación del banner, % de pedidos con origen | Es fontanería de medición, no negocio. |
| **Promociones** (`g`) | «Compras atribuidas a promociones (utm_medium=paid)» (`SVC:1720`) | Una sola tabla; no hay anuncios pagados (decisión del dueño). Pestaña casi vacía. |
| **Anotaciones** (`h`) | Alta de notas de fecha | Es una herramienta; su valor es verse **junto** al día, no en pestaña aparte. |
| **Acceso del analista** | Llaves de lectura, evento de prueba de Meta | Ajuste técnico al mismo nivel que las cifras. |

Transversal: (a) «¿de dónde viene la gente?» está repartido en **5 lugares** (Resumen `r3`, Ventas `a4`, Origen `b1-b4`, Buscadores `e3`, Promociones `g1`). (b) Antes de cualquier cifra hay avisos de cobertura, retraso de Google y una leyenda de 5 estados de celda («cero», «< 5», «oculto», «no medido», «—»; `es.json:10341-10348`, `MarketingView.tsx:460-513`). (c) Tres botones de descarga y un aviso de que el Excel «puede no coincidir con la pantalla» (`es.json:10360`).

## 2. Inventario de datos

**Ya existe y se muestra** (siempre por semana o mes cerrado, `GET /admin/marketing/panel`):

| Métrica | Fuente | Límite |
|---|---|---|
| Visitantes, nuevos/recurrentes | Google Analytics (`totalUsers`, `SVC:1819`) | Solo quien aceptó cookies. Tasa de aceptación real: **NO MEDIDA** aquí; indicio: 2/10 pedidos de noviembre tenían origen por depender de esas cookies (`HECHOS.md:372`, N=10, medido por marketing). |
| Sesiones por fuente (Instagram orgánico/pagado, Google, IA, directo/otros) | Google Analytics, 5 grupos (`marketing-ga4.ts:62`) | Igual. Por día solo en `r3`, semana cerrada. |
| Fichas vistas, carritos, inicios de pago | Google Analytics, eventos | Igual. Cuenta eventos, no personas. |
| Pedidos pagados y MX$ | Base de datos (`SVC:552`) | Cuenta a todos. |
| Origen de cada **pedido** | Base: `visit*` y `firstUtm*` (`schema.prisma:1798-1809`; `docs/API_CONTRACT_ORIGEN.md:5-7`) | Solo de quien inicia un pedido o venta; no de quien solo visita. |
| Clics e impresiones en Google, por página y consulta | Search Console | 2–3 días de retraso. |
| Búsquedas sin resultado, cotizaciones de buylist | Contadores anónimos propios por día (`schema.prisma:3623,3637`) | — |

**Existe pero no se muestra (o no se pide):**
- Pedidos y ventas **por día**: `GET /admin/reports/sales` con `groupBy=day` (`docs/API_CONTRACT_REPORTES.md:22`). Marketing no lo usa.
- Pedidos por día **y por origen**: las columnas ya están en cada pedido; hoy solo se agregan por semana.
- Hoy, ayer y cualquier día suelto de Google Analytics (visitantes, fuente, vistas, carrito por fecha): la fuente lo entrega; el panel lo bloquea por la regla de periodo cerrado. Caché actual de 6 h (`MKT_PANEL_V2.md` §5), demasiado para «hoy».
- Pagos iniciados→pagados desde la base (`SVC:596-605`): está en «Ventas», no en el embudo.
- Search Console por día: no se consulta.
- Respuestas al banner: solo por semana (`schema.prisma:3548`).

**NO existe; habría que empezar a medir:**
- **Visitantes totales por día y por fuente, incluidos quienes rechazan cookies.** No hay contador propio de visitas: el origen de la visita vive en el navegador y solo viaja al servidor al crear un pedido (`API_CONTRACT_ORIGEN.md:3`).
- Carritos sin depender de cookies: no hay modelo de carrito en la base (Grep `^model .*Cart` en `schema.prisma`: 0).
- «Gente en la página ahora mismo».
- Alcance y seguidores de Instagram dentro del panel (viven en el repo de marketing): **NO MEDIDO** si conviene traerlos.

## 3. Propuesta de rediseño

De 10 pestañas a **5** (opción A) — maquetas en esta carpeta:

1. **Hoy** (nueva, por defecto; `a-una-pagina-*.png`). En orden: frase titular que elige el servidor → 6 cifras de hoy, cada una contra ayer a esta hora, el mismo día de la semana pasada y los últimos 7 días (Visitantes, Vieron una carta, Agregaron al carrito, Pedidos pagados, Ventas, De dónde llegan) → embudo de 7 días con un solo tipo de unidad (personas) y el paso donde más se cae marcado → fuentes con visitantes, cambio, pedidos y ventas → tabla día por día de 14 días, con la anotación del día en la misma fila → detalle (páginas de entrada, cartas, publicaciones) → qué hacer. Selector: Hoy · Ayer · 7 días · 28 días · Este mes.
2. **Fuentes** = Origen + Buscadores e IA + Promociones + las tablas de Instagram de Comportamiento. Una sola respuesta a «de dónde».
3. **Páginas y cartas** = Comportamiento + Catálogo.
4. **Reporte semanal** (`reporte-semanal-*.png`) = el «Resumen» de hoy, depurado: frase, 5 cifras contra la semana anterior, qué hacer, fuentes y los 7 días. Es la misma hoja que el correo del lunes y el Excel; un solo botón de descarga y una sola nota al pie.
5. **Ajustes de medición** = Cookies + Anotaciones (gestión) + Acceso del analista + evento de prueba de Meta.

Se elimina la pestaña **Ventas** (duplica Reportes › Ventas; queda un enlace) y **Promociones** como pestaña. Textos sin jerga: «Publicaciones y campañas» en vez de «utm_content»; «Directo (escriben tcghunt.mx)»; «13 de cada 100 siguen» en vez de porcentajes sueltos.

Marca (`docs/DESIGN_SYSTEM.md:16-36,72-73`): papel, tinta y bermellón; radios 0, sin sombras; titular en Zen Old Mincho, cifras de tabla en JetBrains Mono; verde/rojo siempre con flecha y texto, nunca solo color; bermellón reservado a «hoy», al último paso del embudo y a los avisos de prioridad alta. Sin colores fuera de la tabla de tokens. El frontend no calcula nada: cifras, cambios y «de cada 100» llegan del servidor.

### Decisiones del dueño

- **D1 · Forma de la sección.** A (`a-una-pagina`): todo en una página, de lo general al detalle, 5 pestañas. B (`b-por-preguntas`): arriba lo mismo, y embudo, fuentes, día por día y detalle cada uno en su pestaña (7 pestañas). **Recomiendo A**: es lo que pidió («de lo general a lo más granular») y en celular basta con deslizar.
- **D2 · Cómo contar visitantes** (`conteo-a-b`). Opción 1: solo Google Analytics, como hoy (ve una parte, con retraso). Opción 2: contador propio y anónimo de la tienda (ve a todos, al momento, por fuente; arranca sin historia; pide revisión de seguridad y una línea en el aviso de privacidad). **Recomiendo 2**, dejando Google Analytics como detalle.
- **D3 · Por dónde empezar.** Se puede publicar primero «Hoy» con lo que ya hay (pedidos y ventas por día son exactos desde ya; visitantes con la salvedad de cookies) y sumar el contador propio después. **Recomiendo ese orden.**

## 4. Reparto (cuando el dueño apruebe)

| Rol | Qué | Tamaño |
|---|---|---|
| **arquitecto** | Contrato de la vista diaria: endpoint de solo dueño (cifras exactas) con hoy/ayer/7/28 días/mes; forma de «cifra + 3 comparaciones», embudo en personas, fuentes y tabla diaria. Decidir con `seguridad-lead` la excepción a la regla de periodo cerrado: ya hay precedente (el día por día `r3` solo existe para el dueño, `MKT_PANEL_V2.md` D2); llaves de analista, Excel y correo **siguen** en semana cerrada. Nuevo mapa de pestañas y redirección de las URLs viejas (`?pantalla=a…h`). | Mediano |
| **arquitecto + seguridad-lead** (solo si D2 = opción 2) | Contador anónimo de visitas por día y fuente, con el patrón ya aprobado de las búsquedas sin resultado (huella del día que se borra al cierre, `schema.prisma:3651`); texto del aviso de privacidad; retención. | Mediano |
| **backend** | (1) Consultas a Google Analytics y Search Console por fecha para días abiertos, con caché corta y vigilancia de cuota (cuota real: NO MEDIDA). (2) Pedidos y ventas por día y por origen desde la base. (3) Embudo en una sola unidad. (4) Regla del titular «hoy contra ayer». (5) Si D2 = 2: ruta pública del contador, tabla diaria, cierre y limpieza. Módulo `marketing`; no toca `orders`/`payments` (solo lectura). | Grande (mediano sin el contador) |
| **frontend** | Pestaña «Hoy» y fusión de pestañas, reutilizando las gráficas de Reportes (`components/reports/charts`), tabla diaria con anotaciones, versión celular, textos ES/EN, redirecciones, pruebas. Limpieza de «Reporte semanal». | Grande |
| **qa + seguridad-lead** | Paridad de cifras entre «Hoy», «Reporte semanal», Excel y correo; que el detalle diario no salga por llaves ni exportaciones; accesibilidad AA. | Mediano |

## 5. Archivos de esta carpeta

`a-una-pagina.html`, `b-por-preguntas.html`, `conteo-a-b.html`, `reporte-semanal.html`, `base.css`; capturas `*-1366.png` (página completa a 1366 px de ancho), `*-1366x768.png` (lo que se ve sin deslizar) y `*-390.png` (celular).
