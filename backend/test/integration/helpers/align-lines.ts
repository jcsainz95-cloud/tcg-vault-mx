/**
 * `GET /admin/buylist/:id` NO ordena las líneas (`items: { include: … }` sin `orderBy`): salen en el orden físico de Postgres, que tras los
 * DELETE/UPDATE de otras specs de la misma base ya no es el de inserción (una solicitud que cruza una página de heap puede leerse al revés).
 * Una spec que toma `ids[0]` como «la primera que pedí» depende entonces del orden de las demás. Esto alinea los ids con las líneas PEDIDAS
 * por (cardId, idioma, productId); las líneas idénticas son intercambiables, así que el reparto entre ellas es indiferente.
 */
export function alignLineIds(
  rows: { id: string; cardId: string; language?: string | null; stamp?: { productId: number } | null }[],
  wanted: Record<string, unknown>[],
): string[] {
  const pool = [...rows];
  return wanted.map((w) => {
    const same = (r: (typeof rows)[number]) => r.cardId === w.cardId && (r.language ?? 'en') === ((w.language as string | undefined) ?? 'en');
    // `stamp` solo describe ligas: una promo/deck_exclusive pedida con `productId` no lo trae, así que si no hay casa exacta se cae a (cardId, idioma).
    let k = pool.findIndex((r) => same(r) && (r.stamp?.productId ?? null) === ((w.productId as number | undefined) ?? null));
    if (k < 0) k = pool.findIndex(same);
    if (k < 0) throw new Error(`alignLineIds: ninguna línea de la solicitud casa con ${JSON.stringify(w)}`);
    return pool.splice(k, 1)[0].id;
  });
}
