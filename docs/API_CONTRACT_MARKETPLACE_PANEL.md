# API_CONTRACT_MARKETPLACE_PANEL · Catálogo de pantallas y correos del vendedor (§MARKETPLACE-PROV; 2026-12-20)

Especificación para la maqueta (HECHOS:584 «ver todo los correos las pantallas que ven»). Solo diseño: rige «Todavía no arranques». Ids: **P##** = pantalla, **E##** = correo. Columna D/P: **D** = decidido por el dueño (fila de HECHOS); **P** = propuesta a confirmar; **P\*** = diseño firme (DECISIONES) sin fila propia del dueño. Base: INVENTARIO §3-§5, DECISIONES:569-572, contrato §1b y §2. Rutas bajo `/supplier/market`. Mobile-first (D, HECHOS:342-344).

**Reglas de texto (HECHOS:577):** nada dice ni sugiere que TCG HUNT revise, verifique, inspeccione o autentique piezas del vendedor; el estado `pending_review` se rotula **«En espera»** con su motivo (P: no «en revisión», para que no suene a revisión física); el precio nunca lleva «IVA incluido»; el vendedor no muestra teléfono, enlaces ni WhatsApp (se rechazan al guardar). Ninguna pantalla ni correo muestra nombre, correo, teléfono o pedido del cliente (la guía PDF es la excepción inevitable, HECHOS:346). Todo dinero lleva el desglose comisión / costo de cobro / neto (D, HECHOS:340; contrato §0).

## 1. Pantallas (24)
| Id | Pantalla · ruta | Lote | Enseña | Puede hacer | Estados | D/P |
|---|---|---|---|---|---|---|
| P00 | Entrar · `/login` | L1 | Correo y contraseña | Entrar, recuperar contraseña | error de datos; cuenta suspendida (403 con texto y contacto de la tienda); **baja por 8 faltas** (solo lectura de estado de cuenta) | P |
| P01 | Aceptar invitación · `/invite/:token` | L1 | Su comisión pactada (default 10 %, mínimo 7.4 %), términos | Crear contraseña, aceptar términos | válida; **vencida (14 d)**; usada; error de red | D :339 |
| P02 | Datos de pago · `/invite/:token/pago` | L1 | Titular y CLABE de 18 dígitos | Guardar | CLABE inválida (dígito verificador) y titular que no coincide: error en el campo, no avanza | P* |
| P03 | Inicio · `/` | L1 | Aviso principal según el caso y accesos | Ir a publicar, ventas, ofertas | **vacío** «Tu cuenta está lista; falta publicar»; con avisos (términos nuevos, CLABE en espera, pausa, vitrina); venta apagada (`marketSalesEnabled=false`): «Tus piezas se mostrarán cuando abramos» | P |
| P04 | Aceptar términos nuevos · `/terms` | L1 | Qué cambió y texto completo | Aceptar | **bloquea** todo el panel hasta aceptar (403 `TERMS_REACCEPT`) | D :349 |
| P05 | Cómo trabajamos · `/como-trabajamos` | L1 | Versión vigente y la que aceptó (siempre disponible, sin importar estado) | Leer, descargar | sin estados | D :349 |
| P06 | Mi cuenta · `/account` | L1 | Comisión efectiva, últimos 4 dígitos de CLABE, titular | Cambiar CLABE | **CLABE en espera 72 h** (aviso al correo anterior; pagos pasan al siguiente lote); error de validación | P* |
| P10 | Mis piezas · `/listings` | L2 | Lista con estado, precio, mercado, neto y vista | Publicar, pausar, cambiar precio, retirar; filtros | **vacío**; **En espera** (motivo); en vivo; pausada; **No se pudo publicar** (motivo); vendida; apartada (cliente pagando); **pausa/bloqueo por faltas** (publicar desactivado con causa y fecha) | D :585 |
| P11 | Publicar pieza · `/listings/new` | L2 | Pasos: tipo (slab o suelta NM) → carta → cert → 2 fotos (slab) o imagen de catálogo (suelta) → **precio** con comisión, «Tú recibes» y mercado de referencia (contrato §1b) | Guardar y publicar | **cert repetido**; foto ausente o mala; suelta: casilla «Es Near Mint» obligatoria; precio bajo el mínimo (slab MX$1,500; suelta NM MX$150); error de red | D :344,345,585; mínimos P |
| P12 | Confirmar precio · ventana en P11/P14 | L2 | «Tu precio está N % arriba/abajo del mercado» o «sin referencia de mercado» | Confirmar o corregir | arriba del doble; abajo de la mitad; sin referencia. **No bloquea** | P |
| P13 | Detalle de pieza · `/listings/:id` | L2 | Estado, motivo, fotos, precio, cambios de precio restantes hoy, oferta vigente | Cambiar precio, pausar, retirar | En espera (a 7 días se rechaza sola); apartada (precio bloqueado); con oferta vigente | P |
| P14 | Cambiar precio · ventana en P10/P13 | L2 | Precio actual, nuevo neto, mercado | Guardar | límite de 3 cambios al día; pieza apartada o vendida (409) | P |
| P20 | Ventas por enviar · `/sales` | L5 | Piezas vendidas sin datos del cliente, cuenta regresiva (12 h confirmar, 2 días hábiles enviar) | Abrir venta | **vacío**; urgentes (< 3 h); pausa/retención por faltas (aviso fijo) | D :340 |
| P21 | Detalle de venta · `/sales/:id` | L5 | Pieza, neto, plazos, estado | Confirmar; descargar guía PDF; subir foto del paquete con la guía pegada; marcar enviado | por confirmar; por enviar; enviada; entregada y en ventana de 7 días; liberable; **cancelada** (sin confirmar / sin enviar / paquetería retrasada sin falta); reclamo abierto | D :340,346 |
| P22 | Reclamo · `/claims/:id` | L5 | Motivo y fotos del cliente (sin sus datos), plazo de 72 h | Responder con texto y fotos | abierto; **sin respuesta 72 h ⇒ reembolso y falta**; resuelto a favor; reembolsado; pieza de regreso con guía nueva | D :340,346 |
| P23 | Faltas · `/strikes` | L5 | Puntos vigentes, causa, fecha, caducidad (180 d), consecuencia | Leer | **0 faltas**; **3 pausa**; **5 retención de pago**; **8 baja**; falta marcada «fuerza mayor» | D :339 |
| P30 | Estado de cuenta · `/statement` | L6 | Retenido, disponible, liquidado; por venta: precio, comisión, costo de cobro, neto | Filtrar fechas, descargar | **vacío**; pago retenido por CLABE nueva; descuento por contracargo (P*) | D :340 |
| P31 | Lote de pago · `/statement/:batch` | L6 | Quincena (15 y último), referencia SPEI, fecha, desglose | Leer | pendiente; pagado; fallido | D :340,341 |
| P40 | Ofertas · `/offers` | L7 | Oferta de la tienda contra lo que ganaría vendiendo a su precio, vigencia 72 h | Aceptar o rechazar (opcional, sin falta) | **vacío**; vigente; vencida; vendida antes; retirada por la tienda; compra garantizada (tipo auto) | D :340,348 |
| P41 | Enviar a la tienda · `/offers/:id` | L7 | Guía pagada por la tienda, plazo de 5 días hábiles, pago SPEI | Descargar guía, subir foto del paquete | aceptada; enviada; **cancelada por no enviar (falta de 1 punto)**; pagada | D :341 |
| P50 | Esto buscan tus clientes · `/demand` | L8 | Cartas con búsquedas y listas de deseos (agregados) | Ir a publicar esa carta | **vacío** (menos de 5 personas por carta, no se muestra) | D :344 |
| P51 | Modo evento · botón fijo en P10 | L8 | Interruptor y fecha de reanudación | Pausar todo / reanudar | encendido (se reanuda solo a 7 días); ventas apartadas siguen | D :342 |
| P52 | Invitación a evento · `/events/:id` | L8 | Pack de información del evento | «Me interesa esta edición» | sin responder; registrado. Nada más (sin cupos ni pagos) | D :343 |
| P60 | Mi vitrina · `/brand` | L9 | Nombre, texto corto, logo, color, tipo de letra, enlace público y vista previa | Encender/apagar, guardar | **apagada** (comisión normal); encendida (11.5 %); sin indexar / indexable (≥ 5 piezas y 0 reportes); **devuelta al tema neutro por 3 reportes**; **bloqueada por faltas graves**; error: texto con enlace o teléfono se rechaza | D :573; detalles P |

## 2. Correos al vendedor (39; todos con la cola de correo existente y reintento)
Pie fijo: «Cómo trabajamos» (P05). Botón = ruta de §1.
| Id | Asunto | Lo dispara | Dice | Botón → | Lote | D/P |
|---|---|---|---|---|---|---|
| E00 | Restablece tu contraseña | pide recuperarla | enlace de un uso; caduca | P00 | L1 | existente |
| E01 | Te invitamos a vender en TCG HUNT | el dueño invita (único acto humano) | comisión pactada; enlace válido 14 días; términos | P01 | L1 | D :339 |
| E02 | Tu cuenta ya está lista | termina P02 | ya puedes publicar; mínimos por tipo; Cómo trabajamos | P03 | L1 | P |
| E03 | Actualizamos las condiciones: acéptalas para seguir vendiendo | versión nueva de términos | qué cambió; tus piezas quedan en pausa hasta aceptar | P04 | L1 | D :349 |
| E04 | Se cambió la cuenta de pago de tu tienda (al correo anterior) | cambio de CLABE | cuenta terminada en NNNN; aplica en 72 h; si no fuiste tú, avísanos | P06 | L1 | P* |
| E05 | Tu nueva cuenta de pago se activa en 72 horas | cambio de CLABE (al correo nuevo) | fecha de activación; tus pagos de esa quincena pasan al siguiente lote | P06 | L1 | P* |
| E06 | Tu pieza está en espera: falta un dato | duda que no es de precio (cert repetido, fotos, NM) | motivo; corrígelo y se publica sola; a los 7 días se cierra | P13 | L2 | P |
| E07 | Tu pieza ya está publicada | pasa a en vivo | precio, neto, enlace; «Sale en ≤ N días» | P13 | L2 | P |
| E08 | No pudimos publicar tu pieza | rechazada o vencida la espera | motivo; puedes volver a subirla | P11 | L2 | P |
| E09 | Tus piezas volvieron a publicarse | modo evento termina (7 días) | se reanudó solo; ventas apartadas siguieron | P10 | L8 | P |
| E10 | Vendiste una pieza: confírmala en 12 horas | venta pagada | pieza y neto; sin confirmar se cancela y cuenta como falta | P21 | L5 | D :340 |
| E11 | Te quedan 3 horas para confirmar tu venta | faltan 3 h | única señal; después se cancela | P21 | L5 | P |
| E12 | Tu guía está lista: envía en 2 días hábiles | confirma | descarga la guía; foto del paquete con la guía pegada; plazo | P21 | L5 | D :340,346 |
| E13 | Te quedan 4 horas para enviar tu venta | faltan 4 h para el plazo de envío | descarga, empaca, sube foto | P21 | L5 | P |
| E14 | Venta cancelada: no se confirmó a tiempo | 12 h sin confirmar | reembolso al cliente; falta de 1 punto; tus puntos | P23 | L5 | D :339,340 |
| E15 | Venta cancelada: no se envió a tiempo | 2 días hábiles sin envío | reembolso; falta de 1 punto | P23 | L5 | D :339,340 |
| E16 | Venta cancelada sin falta | paquetería retrasada, o cancelación nuestra | no suma falta; pieza vuelve a en vivo o se retira | P20 | L5 | P |
| E17 | Entregamos tu venta: el pago queda liberable en 7 días | entrega por rastreo | ventana de reclamo; luego entra a la quincena | P21 | L5 | D :340 |
| E18 | El cliente abrió un reclamo: responde en 72 horas | reclamo | motivo y fotos; sin respuesta se reembolsa y cuenta falta | P22 | L5 | D :340,346 |
| E19 | Resolvimos el reclamo de tu venta | resolución | a favor (pago sigue) o reembolso y falta; pieza regresa con guía nueva | P22 | L5 | D :346 |
| E20 | Contracargo en una venta: se descuenta de tu próximo pago | contracargo pagado ya al vendedor | monto, venta, ventas en pausa hasta saldar | P30 | L5-L6 | P (INVENTARIO §7-6) |
| E21 | Registramos una falta en tu cuenta | cualquier falta | causa, puntos, caduca a 180 días | P23 | L5 | D :339 |
| E22 | Tus publicaciones nuevas están en pausa 14 días | llega a 3 puntos | por qué; qué se reanuda y cuándo | P23 | L5 | D :339 |
| E23 | Retuvimos tus pagos 21 días | llega a 5 puntos | pausa de 30 días; fecha de liberación | P23 | L5 | D :339 |
| E24 | Cerramos tu cuenta de vendedor | llega a 8 puntos | piezas retiradas; ventas abiertas se cumplen o cancelan; estado de cuenta sigue disponible | P23 | L5 | D :339 |
| E25 | Tu pausa terminó | caduca pausa o falta | ya puedes publicar | P10 | L5 | P |
| E26 | Te pagamos tu quincena: MX$ X | marca pagado el lote | por venta: precio, comisión, costo de cobro, neto; referencia SPEI | P31 | L6 | D :340,341 |
| E27 | Tu pago pasa al siguiente lote | CLABE en espera de 72 h al corte | por qué y cuándo | P30 | L6 | P* |
| E28 | La tienda te ofrece MX$ X por tu pieza | oferta manual | 72 h; opcional; contra lo que ganas vendiendo a tu precio; rechazar no tiene consecuencia | P40 | L7 | D :340,341 |
| E29 | Tu pieza se vendió antes de tu respuesta | oferta cancelada por venta | se vendió a tu precio; sin falta | P40 | L7 | P |
| E30 | La tienda retiró su oferta | admin retira | sin efecto en tu cuenta | P40 | L7 | P |
| E31 | Aceptaste la oferta: envía tu pieza en 5 días hábiles | acepta | guía pagada por la tienda; plazo; pago por SPEI | P41 | L7 | D :341 |
| E32 | Oferta cancelada: no se envió a tiempo | 5 días hábiles | falta de 1 punto; pieza vuelve a en vivo | P41 | L7 | D :340 |
| E33 | Te pagamos MX$ X por tu pieza | pago SPEI de la oferta | monto y referencia | P41 | L7 | D :341 |
| E34 | Compra garantizada: te compramos tu pieza | lleva N días en vivo sin vender (60, a confirmar) | monto (tope 100 % del mercado), 72 h, opcional | P40 | L7 | D :348 |
| E35 | Evento: reserva tu lugar en la próxima edición | el admin invita | pack de información; botón de interés | P52 | L8 | D :343 |
| E36 | Tu vitrina está encendida | enciende | enlace, 11.5 % en todas tus ventas nuevas, sin teléfono ni enlaces | P60 | L9 | D :573; texto P |
| E37 | Tu vitrina se apagó | tú o por falta grave | tus ventas nuevas vuelven a tu comisión normal; las anteriores no cambian | P60 | L9 | P |
| E38 | Tu vitrina volvió al estilo neutro | 3 reportes distintos | motivo; queda como evidencia de falta; cómo corregirlo | P60 | L9 | P |

Sin correo a propósito (P, un solo aviso por oferta, contrato §2): oferta vencida (solo panel), cambio de precio, interés en evento registrado. Corrige INVENTARIO §3 L7 («vencida»).

## 3. Apéndice: correos que cambian para otros por una pieza de vendedor (solo nombrarlos)
- **Cliente:** confirmación de pedido con varios paquetes y «Sale en ≤ N días»; guía y rastreo por paquete (remitente TCG HUNT, sin vendedor); pedido entregado; cancelación y reembolso (el vendedor no confirmó o no envió); reclamo recibido y resuelto; aviso de lista de deseos al pasar a en vivo (sin vendedor). «Vendido por» solo en catálogo y ficha, nunca en correos (INVENTARIO §7-2b).
- **Dueño:** resumen diario `marketDigestEnabled`; alertas de reclamo urgente y de lote de la quincena (recordatorio a 3 días); aviso de venta de tercero (ingreso = comisión, con desglose); oferta aceptada y recibida; contracargo de pieza de vendedor.
