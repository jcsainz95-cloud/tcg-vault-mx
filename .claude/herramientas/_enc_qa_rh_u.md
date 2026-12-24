# Encargo: `qa` — §REFERENCIA-HERMANA, pasada corta sobre la UNIÓN con lo publicado

Lee ENTERO `/home/user/tcg-vault-mx/.claude/herramientas/_reglas_compuertas.md` y cúmplelo, con DOS CAMBIOS para esta pasada:
1. **NO escribas `docs/STATUS.md` ni hagas ningún commit.** La cabeza de la rama no debe moverse (su revisión automática ya corre y será la cabeza de la publicación). Me informas a mí y nada más.
2. **El veto de salida a proveedores va ANTES del primer arranque de cualquier API y TAMBIÉN antes de cualquier suite de integración** (la pasada anterior corrió una tanda sin él: no lo repitas).

## Dónde
- Copia compartida (solo para `git archive`): `/home/user/tcg-vault-mx/.claude/worktrees/referencia-hermana`, rama `claude/referencia-hermana`.
- **CABEZA a medir: `585d9162`** = unión de la rama (`4c228139`) con lo publicado hoy (`production` `924d919c`, que trae §EVIDENCIA-L3 y toca `backend/src/modules/pricing/listing-price.service.ts`, `sale-decision.service.ts` y `retired-row.ts`).
- «Antes» (servidor viejo) = `924d919c`: una segunda instancia SOLO del backend.
- Tu carpeta: `/tmp/claude-0/s/336600705582/scratchpad/qa-rh-u`; Postgres en `/var/tmp/qa-rh-u-pg`; puertos SOLO 60000-60499. UNA pila (Postgres, Redis, API y tienda compilada sin simulados; proveedor y Stripe: dobles locales).
- Hay otro agente (`seguridad-lead`, puerto 61000) trabajando en la máquina: no es tuyo.

## Por qué existe esta pasada
Las dos compuertas aprobaron `0f7227ae`, que NO traía lo publicado el 24: §EVIDENCIA-L3 toca el mismo archivo que recalcula los precios publicados. La publicación le pide al dueño un paso OBLIGATORIO («Actualizar precios ahora») y todo el plan descansa en que ese botón corrige las piezas que quedaron publicadas a precio de otra versión. Eso se midió ANTES de la unión (3 de 3). Necesito la misma medida SOBRE LA UNIÓN, y una lectura del texto final para el dueño.
Contrato: `docs/API_CONTRACT_REFERENCIA_HERMANA.md` (56 líneas, léelo entero; «Publicación (texto para el dueño)» trae los pasos 0 a 4).

## Qué mides, por PRIORIDAD (k/N y textos LITERALES de pantalla; español; 1280 px basta)
1. **EL PASO OBLIGATORIO, con «Precios con evidencia» en «Apagada».** Con el servidor viejo deja 3 piezas normales `listed` publicadas a precio de otra versión («Aceptar» de un caso con cifra de hermana; 2 con cotización normal disponible en tu doble y 1 sin ninguna). `prisma migrate deploy` con la unión y arranca la unión. ANTES del botón: precio en ficha y en carrito; ¿se puede comprar? Con la cuenta del dueño: «Catálogo y precios» → «Actualizar precios ahora»: textos literales y cuánto tarda. DESPUÉS: ¿corrige k/3?; ¿qué ve el cliente?; ¿se puede comprar y a cuánto?
2. **EL RELEVO.** Vuelve a dejar las 3 piezas mal. Pulsa «Actualizar precios ahora» en el servidor VIEJO y, con «Actualizando precios…» en pantalla, detén el viejo y arranca la unión (como en un despliegue). ¿Qué muestra la pantalla ya en el servidor nuevo? ¿Los precios publicados se recalculan alguna vez sin volver a pulsar? (Se espera que no: es la razón del paso «espera mi aviso».) Vuelve a pulsar: ¿corrige k/3?
3. **Regresión sobre la unión:** `sibling-reference*`, `price-evidence-l3`, `price-evidence-falla`, `photo-stock` (FS-12) y la unitaria `dyn.listing-price`: k/N. RH-1, RH-3 y RH-6 por HTTP (la normal nunca toma la cifra de la hermana): k/N.
4. **EL TEXTO PARA EL DUEÑO.** Al FINAL de tu pasada lee ENTERO `/home/user/tcg-vault-mx/.claude/borradores-pr/body_referencia_hermana.md` (es el cuerpo de la publicación) y sigue en pantalla, con la cuenta del dueño, los pasos 1 y 5 a 8 de «Lo que te toca a ti». Por CADA frase que no cuadre con lo que mediste tú o con lo que dicen en `docs/STATUS.md` las dos compuertas (Grep `RH-S1` y `RH-Q1`): FALSA, IMPRECISA o NO COMPROBABLE, con la frase literal y qué pondrías tú. Las dos marcas «AL ABRIR» del final son esperadas. ¿Lo puede seguir alguien que no es programador?
5. Si te alcanza: lo del punto 1 con «Vigilando (no cambia precios)»: k/3; y sin botón, la corrida diaria (día siguiente simulado): k/3.
6. Si te alcanza (tope de 15 minutos de preparación; si no, NO MEDIDO): con «Precios con evidencia» en «Activa» y el acabado de una de las piezas congelado (`sin_verificar` o sin señal creíble), ¿el botón o la diaria la corrigen? (Por lectura: NO; función `frozenWithRow` de `listing-price.service.ts`.)

## Conocido y ajeno (no es hallazgo de esta pasada)
IDS-B7 (`ids-stamped-ingest`), DYN-B27 en corrida larga, «E2E real» con rojos iguales en la base, y los hallazgos ya anotados RH-S1 a RH-S3 y RH-Q1 a RH-Q4.

## Informe (≤14 líneas)
Línea 1: ¿el botón corrige sobre la unión? (k/N por modo). Después: relevo, regresión, diaria, congelado y la lista de frases del texto. Lo NO MEDIDO dicho como tal. Limpieza hecha (procesos por PID; carpeta y datos borrados con ruta literal, comprobado con `ls`).
