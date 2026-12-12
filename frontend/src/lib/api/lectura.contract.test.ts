import { describe, expect, it } from 'vitest';
import type { LecturaAccess } from './lectura';
import { mockLecturaAccesses } from './lectura-mock';

/** Forma EXACTA de `LecturaTokenAdminService.accesses()` (backend/src/modules/lectura/lectura-token-admin.service.ts:122-127). */
const backendResponse = {
  items: [
    { tokenId: 'cl9tok0001', label: 'Asistente', route: 'ventas', period: '2026-12-01..2026-12-11', ip: '203.0.113.x', createdAt: '2026-12-11T18:00:00.000Z' },
    { tokenId: null, label: null, route: null, period: null, ip: null, createdAt: '2026-12-10T09:00:00.000Z' },
  ],
} satisfies { items: LecturaAccess[] };

const KEYS = ['createdAt', 'ip', 'label', 'period', 'route', 'tokenId'];

describe('contrato GET /admin/lectura/accesos', () => {
  it('el DTO del front admite la respuesta del backend (satisfies) y no trae claves ajenas', () => {
    for (const row of backendResponse.items) expect(Object.keys(row).sort()).toEqual(KEYS);
  });
  it('el mock tiene exactamente las mismas claves y rutas cortas', () => {
    for (const row of mockLecturaAccesses(5).items) {
      expect(Object.keys(row).sort()).toEqual(KEYS);
      expect(row.route).not.toMatch(/\//);
    }
  });
});
