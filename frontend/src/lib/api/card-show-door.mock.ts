/**
 * Simulación de la puerta (solo `NEXT_PUBLIC_USE_MOCKS=true`, carga perezosa). Datos inventados. El código de un QR de
 * simulación dice el resultado: `demo-<resultado>-…` (22 caracteres), p. ej. `demo-already-000000000`.
 */
import { DOOR_RESULTS, DoorError } from './card-show-door';

const base = {
  kind: 'day',
  id: 'demo-ticket',
  attendee: 'Persona de Prueba',
  isMinor: false,
  number: 'CS-000123',
  tier: 'regular',
  date: '2027-04-17',
  arrivedAt: null,
  opensFor: null,
  used: null,
  entries: null,
};

export function mockDoor(path: string, body: unknown): unknown {
  if (path === '/summary') {
    return {
      event: { name: 'Card Show (simulación)' },
      day: { date: '2027-04-17', opensAt: '2027-04-17T16:00:00.000Z', closesAt: '2027-04-18T01:00:00.000Z' },
      sold: 40,
      arrived: 12,
      toArrive: 28,
      passArrived: 3,
    };
  }
  if (path.startsWith('/tickets')) {
    return { items: [{ kind: 'day', id: 'demo-ticket', attendee: base.attendee, isMinor: false, number: base.number, origin: 'online', date: base.date, arrivedAt: null, used: null, entries: null }] };
  }
  const code = (body as { code?: string }).code;
  if (code === undefined) return { ...base, result: 'ok', arrivedAt: '2027-04-17T16:05:00.000Z' };
  const result = DOOR_RESULTS.find((r) => code.startsWith(`demo-${r}-`)) ?? (code.startsWith('demo-pass-') ? 'ok' : null);
  if (!result) throw new DoorError('error');
  const pass = code.startsWith('demo-pass-');
  return {
    ...base,
    result,
    kind: pass ? 'pass' : 'day',
    date: pass ? null : base.date,
    arrivedAt: result === 'ok' || result === 'already' ? '2027-04-17T16:32:00.000Z' : null,
    opensFor: result === 'too_early' ? '2027-04-17T16:00:00.000Z' : null,
    used: pass ? 1 : null,
    entries: pass ? 3 : null,
  };
}
