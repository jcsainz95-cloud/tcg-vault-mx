# DESIGN_SYSTEM.md — TCG HUNT (dirección «5a»: papel, tinta y bermellón)

> **Estado vigente** (tokens: `tailwind.config.ts`, `globals.css`, `breakpoints.ts`). Anterior: `docs/archive/DESIGN_SYSTEM.md` (`grep "§NN"`). **Si este documento y `globals.css` discrepan, manda `globals.css`.** Propiedad: **frontend**.

## 1. Principios
1. **Confianza visible**: todo estado de propiedad o dinero lleva badge claro (titularidad `pending/settled`, condición
   NM o empresa+grado+certificado, fecha y fuente del precio). Nunca se esconde un cargo.
2. **Claridad sobre decoración**: jerarquía tipográfica fuerte, aire, cifras siempre etiquetadas; el dinero desglosado (subtotal + envío + descuento; la comisión va DENTRO del precio, sin renglón). Cada línea se nombra por lo que es para quien paga.
3. **Coleccionismo serio**: la **carta es el héroe** (imagen grande de catálogo) sobre base editorial de papel; un solo
   acento bermellón usado con avaricia. ⛔ Sin degradados arcoíris, tipografías de juguete ni emojis en la UI.
4. **Operable con una mano**: «Pedidos por preparar» funciona en celular; el resto del panel es de computadora. Objetivos táctiles grandes, acción primaria siempre visible.
5. **Bilingüe**: ES por defecto, EN a un clic; el layout aguanta ES ~30 % más largo.
Tono: claro, directo, tranquilizador. Precio: lleva el IVA dentro y **no se rotula** «IVA incluido» (dueño, 2026-11-03).

## 2. Color (tokens en `:root` de `globals.css`; clases Tailwind entre paréntesis)
| Token | Valor | Uso |
|---|---|---|
| `--color-bg`, `--color-surface` (`bg`, `surface`) | `#f4f1ea` | Papel: fondo y superficies |
| `--color-surface-2` (`surface-2`) | `#efebe2` | Superficie hundida |
| `--color-text` (`text`) / `--color-ink` (`ink`) | `#1a1a18` | Tinta: texto y bloques oscuros |
| `--color-text-muted`, `--color-text-subtle` (`muted`, `subtle`) | `#6e695e` | Texto secundario |
| `--color-border` / `-strong` / `-control` | tinta al 16 % / 32 % / 55 % | Reglas, bordes, bordes de control |
| `--color-primary` (`primary`) | `#1a1a18` (hover `#000`; fg `#f4f1ea`) | Botón primario = tinta |
| `--color-accent` = `--hunt-red` (`accent`) | `#b31217` (hover `#8f0e12`; fg `#f4f1ea`) | Bermellón de marca, CTA de acento, foco |
| `--hunt-wine` / `--hunt-wine-up` | `#4a0d0d` / `#6e1013` | Bloques de marca oscuros |
| `--hunt-red-up` / `--hunt-red-deep` | `#f0685f` / `#d0362c` | Subidas en gráficas / acento intenso |
| `--hunt-tint` | bermellón al 6 % | Fondo de resalte |
| `--hunt-red-on-ink` (`hunt-red-on-ink`) | `#e0353b` | Rojo legible sobre tinta |
| `--color-on-ink` / `-muted` / `-nav` / `-rule` | `#f4f1ea` / `#8a857a` / `#a39d91` / papel 14 % | Texto y reglas sobre tinta |
| `--color-success` (`success`) | `#4a7345` | Éxito (sin fondo; lleno solo en `card-show`: boleto y puerta) |
| `--color-warning`, `--color-danger` | `#b31217` | Aviso y error usan el bermellón (fondo transparente) |
| `--color-info` / `--color-quote` | `#6e695e` / `#7a4f00` | Información / ámbar SOLO del modo «Cotizar» (6.3:1 sobre papel) |
| `--color-neutral-warm` / `--color-photo-mat` | `#9a6c57` / `#ffffff` | Neutro cálido / miniatura de sellado del panel (`SealedPhoto compact`) |
| `--color-finish-reverse` / `--color-finish-holo` | bermellón / `#1f5c8f` | Badges de acabado (holo sin ratificar) |
| `--color-focus-ring` | `#b31217` | Anillo de foco (`shadow-focus`: 2 px) |
| `--color-data` / `-soft`, `-hatch`, `-tint` | `--color-finish-holo` / `#8fb0c9`, `#a9c1d4`, `#e8eef3` | Dato en tableros |
| `--color-data-prev` / `-ghost` | `#bdb6a7` / `#d9d3c6` | Periodo anterior / fuera de selección |
| `--color-data-up` / `-good`; `--color-panel` / `-rule` | `#3f6e3a` / `#eef3ec`; `#fff` / `#dcd7cb` | Variación buena (mala: bermellón); tarjeta |
Reglas: contraste **WCAG AA** mínimo en todo texto (4.5:1; 3:1 para texto grande y bordes de control). Un color nuevo entra primero aquí y en `globals.css`; ⛔ fuera de la tabla.

## 3. Tipografía (self-hosted con `next/font/local`, `frontend/src/app/[locale]/layout.tsx`)
| Familia | Variable | Uso |
|---|---|---|
| **Zen Old Mincho** 400/500/600 | `--font-serif` (`font-serif`) | Display, títulos, cifras grandes |
| **Archivo** 400–700 | `--font-sans` (`font-sans`) | Texto, UI, formularios |
| **JetBrains Mono** 400/500 | `--font-mono` (`font-mono`) | Folios `INV-000123`, certificados, claves de rastreo |
| marca | `--font-brand` (`font-brand`) | Wordmark TCG HUNT |
Escala: `display` 2.5rem · `h1` 2rem · `h2` 1.5rem · `h3` 1.25rem (peso 400 en serif).
Tracking: `label` 0.14em · `eyebrow` 0.18em · `wordmark` 0.2em.

## 4. Forma, espacio y movimiento
- **Radios 0** en todo (`rounded-*` = 0px); la única excepción es `rounded-pill` (999px) para chips/píldoras.
- **Sombras: ninguna** (`shadow-*` = none). La profundidad se da con reglas finas y `surface-2`. Solo `shadow-focus`.
- Espaciado: escala por defecto de Tailwind (múltiplos de 4 px); generoso en tienda, denso en el panel.
- Breakpoints (`lib/breakpoints.ts`): `sm` 640 · `md` 768 · `lg` 1024 · `xl` 1280 · `2xl` 1536. Móvil primero.
- `prefers-reduced-motion: reduce` desactiva animaciones (`globals.css`). Animación sobria.
- Iconos: `lucide-react`, trazo fino, con texto o `aria-label`.
- **Foto de producto** (sellado y accesorios; `photo-stage.ts`): 1:1 `surface-2` sin marco, paspartú 7 %, `mix-blend-multiply`, sin agrandar. Sellado: tejas 2/3/4 columnas.

## 5. Componentes base (`frontend/src/components/ui/`)
`Button` (primario tinta, acento bermellón, secundario con borde, fantasma; estados hover/foco/deshabilitado/cargando;
clases en `button-classes.ts`) · `Input`, `Select`, `Textarea` (borde `border-control`, anillo de foco visible siempre) ·
`Modal`, `BodyPortal` · `Banner`, `Toast`, `VerdictNotice` · `Badge`, `StatusBadge` (estado → texto + color, nunca solo color) ·
`PriceTag`, `AmountBreakdown`, `IvaLabel` (el frontend no multiplica) · `CardImage` (imagen de catálogo
optimizada; hosts permitidos en `lib/image-optimizer-hosts.mjs`) · `GradedCertChip`, `CertNumberField` · `DataTable`,
`StatCard`, `PipelineStepper`, `Skeleton`, `EmptyState`, `QueryState` (carga/error/vacío uniformes) · `PhotoUploader`
(solo INE y accesorios) · `LocaleToggle`.

## 6. Patrones de UX
- Dinero: importe final antes de confirmar y resultado visible. M5: una lista de cartas por solicitud, no compradas plegadas.
- Errores: mensaje humano (`lib/error-audience.ts`), sin código crudo. Vacíos con siguiente paso; `Skeleton`. Textos en `messages/{es,en}.json` (paridad vigilada).
- Formularios: etiqueta siempre visible, error bajo el campo, teléfono MX `+52`, colonia sugerida por CP. Puerta del celular (§CELULAR B; `PhoneGateForm.tsx`): modal `role=dialog` `aria-modal` si `phoneRequired`; único escape «Cerrar sesión»; no en `/login` ni `/register`.
- Panel: filtros en la URL; tablas con orden y paginación del servidor. Menú: Inicio · Pedidos, Día a día, Reportes (Resumen, Finanzas, Ventas, Compras, Inventario, Operación, Marketing), Existencias.
- **Reportes = tablero** (§REPORTES-TABLERO; `components/reports/dashboard/`, CSS `.dash*`). 390 px primero. Fijo arriba: nav de 7 reportes y **tira de meses** (tocar = mes, arrastrar = rango, flechas, 1/3/6/12/Todo) que redibuja todo. Orden: filtros (chips), **conclusión** serif elegida por el servidor (`ruleId`+`vars`), cifras tocables con variación, tarjetas cuyo título ya es la conclusión, tabla plegada. Gráficas: barras con cambio debajo, puente, matriz 12 meses tocable, cuadrante, múltiplos pequeños; mes en curso rayado; `role=img`, valor escrito. Un solo color de dato; gris = anterior; verde/rojo SOLO variación. «Exportar»: hoja con periodo propio (no cambia la pantalla). Lo de antes va plegado debajo. Objetivos ≥ 44 px (excepción: meses de la tira, 30 px de ancho × 54 de alto). Operador: sin dinero. ⛔ El navegador no calcula dinero, % ni conclusiones.
- Informes plegados (`components/reports/`): `QuestionSection`, `KeyFigure`, gráficas `charts/`; umbrales y ranking salen de los datos o de `reports/settings`; ⛔ constantes. Finanzas: pestañas Informe · Gastos fijos (súper-admin).
- «Promos de la colección» (`MasterSetBinder.tsx`): sección tras el Master Set, `border-t`, `h3` + avance mono «x de y promos». Alta rápida (§ALTA-LIGA-2): «Versión» si `canAddManual`, con «+ Versión de liga» en línea (`border-l-2 border-accent`).
- Estado del catálogo (M2): `text-xs text-muted` «Última actualización automática…». Alta «compra» (`CostCaptureField.tsx`): importe por pieza + casilla «regalo o promo (costo $0)»; «Piezas sin costo» (súper-admin): captura por fila.
- Marketing › «Resumen» (`ResumenScreen.tsx`): titular, cifras con flecha + texto, embudo «cifras de la semana» (no «tasa de conversión»), avisos (bermellón = alta), diaria solo con `privacy: 'exact'`.
- **Foto** (§FOTO; `/admin/foto`, `app/[locale]/(admin)/admin/foto/`): celular primero, una columna. Selector fijo arriba con DOS pantallas distinguibles por color y por título: «Dar de alta» (bermellón; sube a inventario) y «Cotizar» (ámbar `--color-quote`; «Solo calculadora — no sube inventario»; ⛔ botón de compra, vendedor, lote). Cámara en ráfaga con respaldo `input capture`; una tarjeta por foto, borde izquierdo 4 px del color del modo, estado SIEMPRE en texto; «Se movió, repite» antes de subir; botones ≥ 44 px; sin red, Confirmar/oferta en gris «Sin señal». ⛔ El cliente no calcula oferta; operador sin dinero. Patrón (§BALL): fila propia con su nombre (`PatternBadge`, borde tinta, sin color nuevo); alta y cotizador exigen elegir (`PatternField`).
- Puerta Card Show (`card-show/mostrador`): veredicto a pantalla completa; ✓ `success` entra (pase: ★, doble marco) · ! tinta revisa hora/día · ✕ bermellón no entra · ⚠ papel sin red. Hasta «Siguiente». Cobro: «Pagado» ✓ `success` lleno · «Por pagar» borde 4 px a trazos · «No pagado» ✕ bermellón
- Portal de proveedores (§PROV F1, `/{locale}/proveedores/*`, privado, `noindex`): una columna `max-w-3xl`, cabecera de tinta, filas `divide-y`; ⛔ solo pesos por pieza, nunca mercado, % ni margen.
