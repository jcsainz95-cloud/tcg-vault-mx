# Curva medida del seguro de Skydropx (§SEGURO-DIN, M-SD-1..7) — medido 2026-12-20

Sonda `scripts/skydropx/run-prod-probe.sh run --only M-SD --height-base 6` (solo token + cotizaciones; cero compras).
Ruta 14210→44100, caja 25×18×h (h = 7..36, +1 cm por punto), 1 kg, `package_protected:true`. 78 peticiones; saldo 2,073.30 antes y después
(`balanceUnchanged:true`, rc 0). N = 1 cotización por punto (la API devuelve un solo seguro por cotización; igual en las 11-15 tarifas de cada una).
Una corrida previa abortada por mí (alto base 60 distorsionaba el transporte por peso volumétrico) hizo 9 cotizaciones más y se descartó.

| Valor declarado | Seguro cobrado | | Valor declarado | Seguro cobrado |
|---|---|---|---|---|
| 500 / 1,000 / 2,000 | 5 / 10 / 20 | | 6,500 / 7,000 / 7,500 | 135 / 140 / 145 |
| 2,500 / 2,600 | 25 / 26 | | 7,777 | 147.77 |
| 3,000 / 3,500 / 4,000 / 4,500 | 30 / 35 / 40 / 45 | | 8,000 … 10,000 (de 500) | 150 / 155 / 160 / 165 / 170 (170 en 10,000) |
| 4,123 | 41.23 | | 9,999 / 10,001 | 169.99 / 170.01 |
| 5,000 | 50 | | 15,000 / 25,000 | 220 / 320 |
| 5,500 / 6,000 | 125 / 130 | | | |

- **Fórmula aparente:** `seguro = 1 % × valor` hasta 5,000; desde 5,500 `seguro = 1 % × valor + 70` (salto de +70 entre 5,000 y 5,500; el punto exacto del salto es NO MEDIDO). Ajusta los 35 puntos medidos al centavo. Continua por tramos, no plana, sin escalones propios; acepta no redondos al centavo, sin redondear.
- **Bajo el mínimo (M-SD-3):** 500 → 5, 1,000 → 10, 2,000 → 20 (sí cobra menos de 25: el piso puede bajar). **Sobre el tope (M-SD-4):** 10,001, 15,000 y 25,000 se aceptan y cobran (no hay rechazo; 13 tarifas en vez de 14 a partir de 15,000). Tope real NO MEDIDO.
- **Independencia (M-SD-5):** 5,000 → 50 y 10,000 → 170 hacia 06600, 64000 y 44100; sobre (alto 2 y 1) igual que caja. El seguro depende solo del valor. Transporte: `ninetynineminutes` no cambia con el valor (154.57 en los 16 puntos de la curva); la primera tarifa de `paquetexpress` salta entre servicios, NO atribuible al valor (medición confundida por el alto).
- **IVA (M-SD-7):** `total_value_with_protection = total + protection_value_total` en todas las tarifas exitosas de los 32 puntos (tolerancia 0.011); no se añade IVA al seguro. Si el seguro ya lleva IVA dentro es NO MEDIDO.
- **Eco:** `packages[0].declared_value`, `package_protected` y `protection_value` coinciden con lo pedido en 32/32 cotizaciones nuevas (alto distinto); el seguro por tarifa = el del paquete en 32/32.
- **Reutilización (M-SD-6):** mismas medidas con 2,500 → 5,000 → 2,500: mismo `id` 3/3, eco clavado en 2,500 (el 5,000 se ignora: 0/3) en t=0, +1 y +5 min. +15 y +60 min: NO MEDIDO; estado listo en el scratchpad (`--followup --state …/seguro/state.json`).
