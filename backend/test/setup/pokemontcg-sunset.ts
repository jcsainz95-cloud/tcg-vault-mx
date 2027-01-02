/**
 * §MOTOR-CARTAS B2 — sin esto, toda prueba del camino pokemontcg.io cambiaría de conducta sola el día del apagón (2027-03-01).
 * Las pruebas del apagón (C6) fijan su propia fecha en el pasado.
 */
process.env.POKEMONTCG_SUNSET_DATE ??= '2999-01-01';
