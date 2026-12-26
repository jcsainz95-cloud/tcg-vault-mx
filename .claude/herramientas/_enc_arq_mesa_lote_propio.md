# Encargo: `arquitecto` — §MESA-VERSION pasa a ser un lote propio, antes de §CONSOLAS-ANCLA (toca dinero: `buylist`)

Eres un agente nuevo. Rol `arquitecto` (sin Bash). Copia: `/home/user/tcg-vault-mx/.claude/worktrees/consolas-ancla` (rama `claude/consolas-ancla`, cabeza `625da74a75319293443059c70ce9a87ce2e3dc6e`). Escribes SOLO estos cuatro archivos: `docs/API_CONTRACT_MESA_VERSION.md`, `docs/API_CONTRACT_CONSOLAS_ANCLA.md`, `docs/API_CONTRACT_NO_LLEGO_APROBADA.md` y, al FINAL del archivo, una entrada corta en `docs/DECISIONES.md` (≈420 KB: solo `Grep` + `Edit`, jamás entero). Yo (orquestador) mido, compruebo y commiteo.

## Por qué
El dueño trabaja con «lotes chicos, una cosa por publicación» (`HECHOS.md:537`). Hoy el contrato dice que §MESA-VERSION «se construye en el lote §CONSOLAS-ANCLA». Con la regla 8 (L4-Q5) añadida esta mañana, juntos son demasiado para una publicación y para una revisión de dinero. Decisión del orquestador (coordinación, no cambia ninguna regla): **dos lotes**. Primero §MESA-VERSION (reglas 1 a 8; `buylist` y la pantalla de la mesa); después §CONSOLAS-ANCLA (lo demás).

Lee ENTEROS `docs/API_CONTRACT_MESA_VERSION.md` (57 líneas), `docs/API_CONTRACT_CONSOLAS_ANCLA.md` (58) y `docs/API_CONTRACT_NO_LLEGO_APROBADA.md` (38).

## Qué te pido
1. **Comprobar que se puede partir (lo primero; si no se puede, PARA y dímelo sin editar nada).** ¿§MESA-VERSION, reglas 1 a 8 y criterios 1 a 16, se puede construir y publicar ANTES que §CONSOLAS-ANCLA sin depender de nada que solo exista cuando se construya ese otro? Mira en especial: la regla 4 de MESA («En pausa no paga»), la marca `manualPriceAllowed`, lo que `evidenceBuyRef` ya devuelve hoy (`backend/src/modules/buylist/buylist.service.ts:1078`) y la fila «Mesa» de la tabla de superficies de CONSOLAS (`BS:5122`, `BuylistDecisionDesk.tsx:214`). Di con `fichero:línea` de qué depende cada cosa. Y al revés: ¿algo de CONSOLAS depende de que MESA esté publicado antes?
2. **Si se puede partir, anotarlo** (cambios mínimos, sin tocar ninguna regla):
   - `API_CONTRACT_MESA_VERSION.md`, línea 2: que es un lote propio y va ANTES de §CONSOLAS-ANCLA (sigue siendo condición para «Activa» y antes de 2027-01-31).
   - `API_CONTRACT_CONSOLAS_ANCLA.md`: su sección «Salida de la mesa» deja de decir «entra en este lote»: remite al lote anterior. Y su primera línea o encabezado debe dejar claro que es DISEÑO de un lote que aún no se construye (este archivo viajará en la publicación de §MESA-VERSION sin su código).
   - Si al partir alguna fila de la tabla de superficies o algún criterio de CONSOLAS pasa a ser de MESA (o al revés), muévelo y dilo.
3. **Quitar la contradicción entre anexos.** La regla 8 de MESA enmienda la última frase de la regla 4 de `API_CONTRACT_NO_LLEGO_APROBADA.md` («Sin esa rebaja, versión que vale menos: `409 ITEM_FINAL` (`422 OVER_VERSION_CAP` con baja retirada).») solo para la línea reaparecida. Anótalo en ESE anexo, en su regla 4, en una frase: qué cambia, para qué línea, dónde está la regla nueva y que vale desde que se publique §MESA-VERSION. No toques sus otras reglas ni sus criterios.
4. **Una entrada de una o dos líneas** al final de `docs/DECISIONES.md`: la partición en dos lotes y por qué.

## Reglas
- No añadas alcance. No cambies ninguna regla de dinero: esto es solo ordenar y anotar. Si al comprobar el punto 1 ves un caso de dinero, dímelo en el informe como hallazgo, no lo arregles aquí.
- Cada nombre de código que cites tiene que existir, con `fichero:línea` (lo compruebo antes de commitear).
- Prohibido leer enteros archivos de más de 120 líneas: `Grep` y `Read` con `offset`/`limit` (`buylist.service.ts` pasa de 12,000 líneas).
- Repo público: sin nombres de personas ni correos.

## Informe (≤ 8 líneas)
Se puede partir: sí o no, y de qué depende cada lado (`fichero:línea`); qué líneas cambiaste en cada archivo; líneas de cada anexo antes y después; lo NO MEDIDO.
