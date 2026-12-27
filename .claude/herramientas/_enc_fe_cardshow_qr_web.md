# Encargo `frontend` — boletos del Card Show: el QR de «mis boletos» se lee siempre (CSB-38)

Lee ENTERO `/home/user/tcg-vault-mx/.claude/herramientas/_reglas_constructores.md` (27 reglas) antes de tocar nada.

- **Copia y rama:** `/home/user/tcg-vault-mx/.claude/worktrees/cardshow-boletos`, rama `claude/cardshow-boletos`, cabeza `d20001d1` o posterior. Hay un `backend` VIVO en esa copia (sus rutas son `backend/`): no toques nada suyo ni te asustes si la cabeza avanza. No escribas en la copia principal.
- **Carpeta:** `/tmp/claude-0/s/336600705582/scratchpad/fe-cs8` (con su `tmp`). **Puertos:** solo 61500-61999. **Capturas:** `/tmp/claude-0/s/336600705582/scratchpad/cs8-capturas` (esa carpeta NO se borra).
- **Tus rutas:** `frontend/` y tu sección de `docs/STATUS.md`. El contrato y `docs/DECISIONES.md` son del arquitecto: se leen, no se editan.

## Por qué
El comprador abre «mis boletos» desde el 15 de enero y suele guardar una CAPTURA DE PANTALLA de su QR para enseñarla en la puerta en abril: esa imagen ya no cambia. Hoy `frontend/src/app/card-show/boletos/QrCode.tsx:15-18` dibuja siempre con nivel M y margen 4, sin probar que se lea. El servidor midió que, dibujado así, el lector no leyó 96 de 2000 códigos al primer intento y 0 de 2000 probando variantes (`backend/src/modules/card-show/eventos/card-show-qr.util.ts:25-33`, solo para leerlo).

## Contrato (léelo tú; manda lo que diga, no este resumen)
- `docs/API_CONTRACT_CARDSHOW_BOLETOS.md` línea 43 («La web lo dibuja igual, desde `code`») y línea 134, criterio **CSB-38**: el QR de «mis boletos» se decodifica a la URL de §4 en 2000 de 2000 códigos; **rojo: nivel M con margen 4 fijo**, QR remoto, o fragmento en la medición.
- `docs/DECISIONES.md`, entrada «E2b-2 · QR de «mis boletos» (CSB-38), antes de P1» (búscala con Grep): misma lista y MISMO ORDEN de variantes que el servidor; y junto a los QR el texto literal que ahí viene entre «» (cópialo de ahí).

## Qué hacer (dos etapas, un commit de código cada una)
1. **Variantes.** El QR que se dibuja es el de la primera variante de la lista que un lector de `@zxing/library` lee de vuelta a la URL exacta de ese boleto. Si ninguna se leyera, se dibuja igual (la primera) y el texto del punto 2 sigue visible: nunca una pantalla sin QR. Sin dependencias nuevas, sin imagen remota, sin mandar el código a ningún lado.
   - Prueba (vitest): 2000 códigos con forma real, generados con semilla fija ⇒ 2000 de 2000 se decodifican; y la misma prueba ROJA con M y margen 4 fijos (di k de 2000 que fallan). Si con tu forma de dibujar no falla ninguno con M/4, dilo tal cual: es un dato, no lo fuerces.
   - Mide cuánto tarda elegir variante para 6 boletos (ms, aquí) y dilo; en un celular real es NO MEDIDO.
2. **Texto junto a los QR**, en la pantalla donde se dibujan (`frontend/src/app/card-show/boletos/TicketsClient.tsx`), visible sin abrir nada y también al imprimir o capturar la pantalla del QR. Va en el archivo de textos del Card Show que ya usa esa pantalla. Prueba con rojo.

## Medir antes de informar
- vitest completo, `tsc`, lint: rc y k/N. 0 `skip`/`only`. Ninguna prueba existente se cambia para que pase (si una cambia por el contrato: `fichero:línea`, antes y después).
- Capturas de «mis boletos» a 390 y a 1280 con 2 boletos y con un pase (QR y texto a la vista). Una sola compilación de la tienda a la vez en la máquina (`pgrep -fc 'next/dist/bin/next'` debe dar 0 antes de la tuya). Si necesitas Playwright, usa las pruebas que ya existen; cada `mockOnly` NUEVA obliga a un paso de censo de otro rol: evítalas y, si no puedes, dime cuántas y cuáles.

## Tablero e informe
- `docs/STATUS.md` mide 150 de 150 líneas: SUSTITUYE dentro de tu sección; no borres ids abiertos de nadie. Commit propio `[skip ci]`; tu último commit, de código.
- Informe ≤ 12 líneas: commits, k/N, rojos vistos, tiempo medido, textos POR RATIFICAR (literales), pruebas previas tocadas, `mockOnly` nuevas, NO MEDIDO, rutas de las capturas y la limpieza (`ps` y `lsof` resumidos).
