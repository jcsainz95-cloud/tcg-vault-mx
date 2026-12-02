/** §IMAGENES-REPARA — `POST /admin/catalog/image-repair` (super_admin). 429 `RATE_LIMITED` con `details.retryAfterSeconds`. */
import { apiRequest } from '../api-client';

export type ImageRepairRunResult = { skipped: 'disabled' | 'running' | 'upstream' } | { skipped?: undefined; [k: string]: unknown };

export function runImageRepair(): Promise<ImageRepairRunResult> {
  return apiRequest<ImageRepairRunResult>('/admin/catalog/image-repair', { method: 'POST' });
}
