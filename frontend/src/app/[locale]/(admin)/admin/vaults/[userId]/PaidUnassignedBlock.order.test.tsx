import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { paidUnassignedLines } from '@/lib/api/vault-unassigned';
import { orderedBySet } from './PaidUnassignedBlock';

/**
 * §ORDEN-SET B-2: payload REAL de `physical-inventory` (fixture de backend; `unassignedLines` ya viene en el orden del
 * servidor). Pasa por `paidUnassignedLines` + el comparador del cliente y debe dar el mismo orden, sin derivar nada.
 */
const FILE = join(__dirname, '../../../../../../../../backend/test/fixtures/physical-inventory-unassigned.sample.json');
const payload = JSON.parse(readFileSync(FILE, 'utf8')) as Parameters<typeof paidUnassignedLines>[0];
const serverOrder = (payload!.unassignedLines ?? []).map((l) => l.orderItemId);

describe('pagadas sin asignar: payload real del servidor', () => {
  it('el comparador reproduce el orden del servidor desde cualquier orden de entrada', () => {
    const lines = paidUnassignedLines(payload);
    expect(lines.length).toBeGreaterThan(3);
    expect(orderedBySet(lines).map((r) => r.inventoryItemId)).toEqual(serverOrder);
    expect(orderedBySet(lines.slice().reverse()).map((r) => r.inventoryItemId)).toEqual(serverOrder);
  });
  it('lee fecha, número y prefijo de `card` (no null) y set más nuevo primero', () => {
    const rows = orderedBySet(paidUnassignedLines(payload));
    // Leídos de `card` (no del primer nivel): el set fechado más nuevo abre y ninguna fecha/número fechado es null.
    expect(rows.filter((r) => r.card.setReleaseDate === null).length).toBeLessThan(rows.length);
    expect(rows[0]!.card.setReleaseDate).toBe('2025/07/18');
    expect(rows[0]!.card.numberSort).toBe(1000001);
    const dates = rows.map((r) => r.card.setReleaseDate).filter((d): d is string => d !== null);
    expect(dates).toEqual(dates.slice().sort().reverse());
  });
  it('a1 y B1 quedan en el orden del servidor', () => {
    const ids = orderedBySet(paidUnassignedLines(payload)).map((r) => `${r.card.setKey}:${r.card.number}`);
    const server = (payload!.unassignedLines ?? []).map((l) => `${(l.card as Record<string, unknown>).setKey}:${(l.card as Record<string, unknown>).number}`);
    expect(ids.indexOf('zsv10pt5:a1')).toBe(server.indexOf('zsv10pt5:a1'));
    expect(ids.indexOf('xx9:B1')).toBe(server.indexOf('xx9:B1'));
  });
});
